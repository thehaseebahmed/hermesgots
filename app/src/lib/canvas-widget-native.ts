/**
 * Android Capacitor bridge for pinning live Canvas home-screen widgets (`CanvasWidgetPlugin.kt`).
 *
 * Sibling to `canvas-shortcut.ts`: on web/PWA or an APK built before `CanvasWidgetPlugin`,
 * `canPinCanvasWidget()` returns `false` so no dead menu row is ever drawn.
 */
import { Capacitor, registerPlugin } from "@capacitor/core"

import { WIDGET_SIZES, type CanvasMode, type CanvasWidgetSize } from "./canvas-document.ts"
import { clampWidgetRefresh } from "./canvas-widget.ts"
import type { Canvas } from "./canvases.ts"
import type { Profile } from "./db.ts"
import { pluginRoot } from "./host-url.ts"
import { isNative } from "./platform.ts"
import { quietly } from "./report.ts"

const PLUGIN = "CanvasWidget"

export interface PinCanvasWidgetOptions {
  canvasId: string
  botId: string
  title: string
  botRoot: string
  apiKey: string
  size: CanvasWidgetSize
  sizes: CanvasWidgetSize[]
  refreshMinutes: number
  previewPng?: string
  previewMode?: CanvasMode
}

export interface SyncCanvasWidgetBotOptions {
  botId: string
  botRoot: string
  apiKey: string
}

export interface SyncCanvasWidgetConfigOptions {
  canvasId: string
  title?: string
  refreshMinutes?: number
}

export interface SyncCanvasWidgetCatalogItem {
  canvasId: string
  title: string
  defaultSize: CanvasWidgetSize
  sizes: CanvasWidgetSize[]
  refreshMinutes: number
}

export interface SyncCanvasWidgetCatalogOptions {
  botId: string
  botName: string
  botRoot: string
  apiKey: string
  canvases: SyncCanvasWidgetCatalogItem[]
}

interface CanvasWidgetBridge {
  pinWidget(options: PinCanvasWidgetOptions): Promise<void>
  syncBotCredentials(options: SyncCanvasWidgetBotOptions): Promise<{ updated: number }>
  syncCanvasWidget(options: SyncCanvasWidgetConfigOptions): Promise<{ updated: number }>
  syncCatalog(options: SyncCanvasWidgetCatalogOptions): Promise<{ count: number }>
  removeBotCatalog(options: { botId: string }): Promise<void>
}

const CanvasWidget = registerPlugin<CanvasWidgetBridge>(PLUGIN)

/**
 * Whether this build can pin a live Android home-screen widget: the Android APK whose native
 * bridge carries `CanvasWidget`. Web/PWA and older APKs omit the menu row cleanly.
 */
export function canPinCanvasWidget(): boolean {
  return isNative() && Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable(PLUGIN)
}

function widgetItemOf(
  canvas: Pick<Canvas, "id" | "title" | "widget">,
): SyncCanvasWidgetCatalogItem {
  const sizes = canvas.widget?.sizes?.length ? [...canvas.widget.sizes] : [...WIDGET_SIZES]
  const rawDefault = canvas.widget?.defaultSize
  return {
    canvasId: canvas.id,
    title: canvas.title.trim() || "Canvas",
    defaultSize: rawDefault && sizes.includes(rawDefault) ? rawDefault : sizes[0],
    sizes,
    refreshMinutes: clampWidgetRefresh(canvas.widget?.refreshMinutes ?? 30),
  }
}

/** Builds the native pin payload from a profile, canvas, and chosen size/preview. */
export function buildPinWidgetPayload(
  profile: Pick<Profile, "id" | "baseUrl" | "apiKey">,
  canvas: Pick<Canvas, "id" | "title" | "widget">,
  options: {
    size: CanvasWidgetSize
    previewPng?: string
    previewMode?: CanvasMode
  },
): PinCanvasWidgetOptions {
  const item = widgetItemOf(canvas)
  return {
    canvasId: item.canvasId,
    botId: profile.id,
    title: item.title,
    botRoot: pluginRoot(profile.baseUrl),
    apiKey: profile.apiKey,
    size: options.size,
    sizes: item.sizes,
    refreshMinutes: item.refreshMinutes,
    ...(options.previewPng ? { previewPng: options.previewPng } : {}),
    ...(options.previewMode ? { previewMode: options.previewMode } : {}),
  }
}

/** Throws when `canPinCanvasWidget()` is false. */
export async function pinCanvasWidget(
  profile: Pick<Profile, "id" | "baseUrl" | "apiKey">,
  canvas: Pick<Canvas, "id" | "title" | "widget">,
  options: {
    size: CanvasWidgetSize
    previewPng?: string
    previewMode?: CanvasMode
  },
): Promise<void> {
  if (!canPinCanvasWidget()) {
    throw new Error("Home-screen widgets are only available in the Android app.")
  }
  await CanvasWidget.pinWidget(buildPinWidgetPayload(profile, canvas, options))
}

/** Mirrors a bot's updated host URL or API key to any pinned Android widgets belonging to it. */
export async function syncCanvasWidgetBot(
  profile: Pick<Profile, "id" | "baseUrl" | "apiKey">,
): Promise<void> {
  if (!canPinCanvasWidget()) return
  await CanvasWidget.syncBotCredentials({
    botId: profile.id,
    botRoot: pluginRoot(profile.baseUrl),
    apiKey: profile.apiKey,
  }).catch(quietly("syncing a canvas widget"))
}

/** Mirrors a canvas rename or refresh-interval change to any pinned Android widgets for it. */
export async function syncCanvasWidgetConfig(
  canvasId: string,
  changes: { title?: string; refreshMinutes?: number },
): Promise<void> {
  if (!canPinCanvasWidget()) return
  if (changes.title === undefined && changes.refreshMinutes === undefined) return
  await CanvasWidget.syncCanvasWidget({
    canvasId,
    ...(changes.title !== undefined ? { title: changes.title } : {}),
    ...(changes.refreshMinutes !== undefined
      ? { refreshMinutes: clampWidgetRefresh(changes.refreshMinutes) }
      : {}),
  }).catch(quietly("syncing a canvas widget"))
}

/** Builds the catalog payload of active widget-capable canvases for Android's widget picker. */
export function buildWidgetCatalogPayload(
  profile: Pick<Profile, "id" | "name" | "baseUrl" | "apiKey">,
  canvases: readonly Pick<Canvas, "id" | "title" | "archived" | "widget">[],
): SyncCanvasWidgetCatalogOptions {
  return {
    botId: profile.id,
    botName: profile.name.trim(),
    botRoot: pluginRoot(profile.baseUrl),
    apiKey: profile.apiKey,
    canvases: canvases.filter((canvas) => !canvas.archived && canvas.widget).map(widgetItemOf),
  }
}

/** Mirrors a bot's widget-capable canvases to Android so the launcher's widget picker can list them. */
export async function syncCanvasWidgetCatalog(
  profile: Pick<Profile, "id" | "name" | "baseUrl" | "apiKey">,
  canvases: readonly Pick<Canvas, "id" | "title" | "archived" | "widget">[],
): Promise<void> {
  if (!canPinCanvasWidget()) return
  await CanvasWidget.syncCatalog(buildWidgetCatalogPayload(profile, canvases)).catch(
    quietly("syncing canvas widget catalog"),
  )
}

/** Removes a deleted bot's mirrored canvases from Android's launcher widget picker. */
export async function removeCanvasWidgetCatalog(botId: string): Promise<void> {
  if (!canPinCanvasWidget() || !botId) return
  await CanvasWidget.removeBotCatalog({ botId }).catch(quietly("clearing canvas widget catalog"))
}
