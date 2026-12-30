/**
 * The Android app's home screen widgets for canvases (`CanvasWidgetPlugin.kt`): pin one, and keep
 * the launcher's picker and pinned widgets in step with each bot's canvases. The phone reads and
 * draws a widget on its own clock, at the launcher's own cell and in the app's palette, with the app
 * closed (ADR 0317), so all the app hands over is where the host is, its key, the canvas's sizes and
 * refresh, and the theme (`syncCanvasWidgetTheme`).
 *
 * On the web, or an older Android build without the bridge, `canPinCanvasWidget()` is false and
 * nothing here does anything.
 */
import { Capacitor, registerPlugin } from "@capacitor/core"

import { WIDGET_SIZES, type WidgetSize } from "@/lib/widget-sizes"
import type { HostCanvas } from "@/lib/canvas-host"
import {
  WIDGET_DEFAULT_REFRESH_MINUTES,
  WIDGET_DEFAULT_SIZE,
  clampWidgetRefresh,
} from "@/lib/canvas-widget"
import { hueOf, isEmoji } from "@/components/canvas-data"
import { accentForHue } from "@/components/coin"
import { pluginRoot } from "@/lib/host-url"
import { isNative } from "@/lib/platform"
import { subscribeTheme } from "@/lib/theme"
import { widgetPalette } from "@/lib/widget-palette"

const PLUGIN = "CanvasWidget"

interface CatalogItem {
  canvasId: string
  title: string
  defaultSize: WidgetSize
  sizes: WidgetSize[]
  refreshMinutes: number
  /** The canvas's mark where it is an emoji; the picker draws a named icon as the title's initial. */
  mark?: string
  /** Its mark's hue in Latte and Mocha, so the picker's plate wears the board's colour. */
  hueLight: number
  hueDark: number
}

interface CanvasWidgetBridge {
  pinWidget(options: {
    canvasId: string
    botId: string
    title: string
    botRoot: string
    apiKey: string
    size: WidgetSize
    sizes: WidgetSize[]
    refreshMinutes: number
  }): Promise<void>
  syncCanvasWidget(options: {
    canvasId: string
    title?: string
    refreshMinutes?: number
    refreshNow?: boolean
  }): Promise<{ updated: number }>
  syncBotCredentials(options: {
    botId: string
    botRoot: string
    apiKey: string
  }): Promise<{ updated: number }>
  removeBotCatalog(options: { botId: string }): Promise<void>
  syncTheme(options: {
    light: Record<string, string>
    dark: Record<string, string>
  }): Promise<{ changed: boolean }>
  syncCatalog(options: {
    botId: string
    botName: string
    botRoot: string
    apiKey: string
    canvases: CatalogItem[]
    knownWidgetIds?: string[]
  }): Promise<{ count: number }>
}

const CanvasWidget = registerPlugin<CanvasWidgetBridge>(PLUGIN)

/** The bot a widget belongs to: its id, name, and how to reach its host. */
export interface WidgetBot {
  id: string
  name: string
  baseUrl: string
  apiKey: string
}

type WidgetCanvas = Pick<HostCanvas, "id" | "title" | "archived" | "widget" | "mark">

/** Whether this is the Android app with the widget bridge in it. */
export function canPinCanvasWidget(): boolean {
  return isNative() && Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable(PLUGIN)
}

/** A canvas as the launcher's picker lists it, its widget as `widgetMetaOf` read it. */
export function catalogItem(canvas: WidgetCanvas): CatalogItem {
  const w = canvas.widget
  const hue = hueOf(canvas.id)
  return {
    canvasId: canvas.id,
    title: canvas.title.trim() || "Canvas",
    defaultSize: w?.defaultSize ?? WIDGET_DEFAULT_SIZE,
    sizes: w ? [...w.sizes] : [...WIDGET_SIZES],
    refreshMinutes: w?.refreshMinutes ?? WIDGET_DEFAULT_REFRESH_MINUTES,
    ...(isEmoji(canvas.mark) ? { mark: canvas.mark } : {}),
    hueLight: accentForHue(hue).h,
    hueDark: accentForHue(hue, true).h,
  }
}

/** Asks the launcher to put a canvas's widget on the home screen, at the size picked. */
export async function pinCanvasWidget(
  bot: WidgetBot,
  canvas: WidgetCanvas,
  options: { size: WidgetSize },
) {
  if (!canPinCanvasWidget()) throw new Error("Home screen widgets are in the Android app.")
  const item = catalogItem(canvas)
  await CanvasWidget.pinWidget({
    canvasId: item.canvasId,
    botId: bot.id,
    title: item.title,
    botRoot: pluginRoot(bot.baseUrl),
    apiKey: bot.apiKey,
    size: options.size,
    sizes: item.sizes,
    refreshMinutes: item.refreshMinutes,
  })
}

/** Tells pinned widgets of a canvas its new title or refresh. */
export async function syncCanvasWidgetConfig(
  canvasId: string,
  changes: { title?: string; refreshMinutes?: number; refreshNow?: boolean },
) {
  if (!canPinCanvasWidget()) return
  if (changes.title === undefined && changes.refreshMinutes === undefined && !changes.refreshNow)
    return
  await CanvasWidget.syncCanvasWidget({
    canvasId,
    ...(changes.refreshNow ? { refreshNow: true } : {}),
    ...(changes.title !== undefined ? { title: changes.title } : {}),
    ...(changes.refreshMinutes !== undefined
      ? { refreshMinutes: clampWidgetRefresh(changes.refreshMinutes) }
      : {}),
  }).catch(() => undefined)
}

/** Hands the launcher's picker a bot's canvases that have a widget, so it can list them. */
export async function syncCanvasWidgetCatalog(
  bot: WidgetBot,
  canvases: readonly WidgetCanvas[],
  knownWidgetIds?: string[],
) {
  if (!canPinCanvasWidget()) return
  await CanvasWidget.syncCatalog({
    botId: bot.id,
    botName: bot.name.trim(),
    botRoot: pluginRoot(bot.baseUrl),
    apiKey: bot.apiKey,
    canvases: canvases.filter((c) => !c.archived && c.widget).map(catalogItem),
    ...(knownWidgetIds ? { knownWidgetIds } : {}),
  }).catch(() => undefined)
}

/** Tells a bot's pinned widgets where its host now is and its key, after the bot is changed. */
export async function syncCanvasWidgetBot(bot: Pick<WidgetBot, "id" | "baseUrl" | "apiKey">) {
  if (!canPinCanvasWidget()) return
  await CanvasWidget.syncBotCredentials({
    botId: bot.id,
    botRoot: pluginRoot(bot.baseUrl),
    apiKey: bot.apiKey,
  }).catch(() => undefined)
}

/** Takes a removed bot's canvases out of the launcher's picker. */
export async function removeCanvasWidgetBot(botId: string) {
  if (!canPinCanvasWidget() || !botId) return
  await CanvasWidget.removeBotCatalog({ botId }).catch(() => undefined)
}

/** Hands the launcher the theme's tokens for both modes, so a widget's picture wears the app's theme. */
export async function syncCanvasWidgetTheme() {
  if (!canPinCanvasWidget()) return
  await CanvasWidget.syncTheme({
    light: widgetPalette("light"),
    dark: widgetPalette("dark"),
  }).catch(() => undefined)
}

/** Mirrors the theme now and on every change; the launcher redraws only when the palette moved. */
export function watchCanvasWidgetTheme() {
  if (!canPinCanvasWidget()) return
  void syncCanvasWidgetTheme()
  subscribeTheme(() => {
    void syncCanvasWidgetTheme()
  })
}
