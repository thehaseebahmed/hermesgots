/**
 * A bot's canvases on its host: the plugin's `canvases` routes (`plugin/canvases.py`, `builds.py`,
 * `canvas_transfer.py`, `gallery.py`). The host keeps the record, the versions,
 * the data and the builds; the app lists them, draws the version a record
 * points at, and asks for changes. A change is a request on the canvas's own queue, which the host
 * hands to the canvas's build, so it runs with the app closed.
 *
 * Every answer is read here into the app's own shape, so a screen never reads a wire field.
 */
import { widgetMetaOf, type CanvasWidgetMeta } from "@/lib/canvas-widget"
import type { CanvasDoc, CanvasGrant } from "@/lib/canvas-bridge"
import { READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from "@/lib/freshness"
import { readAnswer } from "@/lib/host-answers"
import { PluginRefused, pluginBlob, pluginCall, type HostConnection } from "@/lib/plugin-info"
import { saveFile, type Staged } from "@/chat-next/attach"
import { attachmentsText } from "@/lib/attachment-text"
import { randomId } from "@/lib/utils"

/** The features each part of Canvas needs from the host's `/info`. */
export const CANVAS_FEATURES = {
  canvas: "canvas",
  /** A canvas's own data read a page at a time. */
  data: "canvas_data",
  /** The backup switch on a canvas's options. */
  vault: "canvas_vault",
  /** The mark picker. */
  mark: "canvas_mark",
  /** Requests are builds with a plan to approve. */
  builds: "canvas_builds",
  /** Kept versions to look at and go back to. */
  versions: "canvas_versions",
  /** Export and import as one file. */
  transfer: "canvas_transfer",
  /** A newer Gallery version of an installed canvas, offered and taken. */
  galleryUpdates: "canvas_gallery_updates",
  /** Widgets, whose source a device reads and draws. */
  widgets: "canvas_widget_local",
} as const

/** Where a build is (`builds.py`): working, then one of the three it never comes back from. */
export type HostPhase =
  | "planning"
  | "waiting"
  | "building"
  | "checking"
  | "publishing"
  | "published"
  | "failed"
  | "stopped"

const PHASES: readonly HostPhase[] = [
  "planning",
  "waiting",
  "building",
  "checking",
  "publishing",
  "published",
  "failed",
  "stopped",
]

/** A canvas's open build, as the record carries it. */
export interface HostBuild {
  id: string
  phase: HostPhase
  /** What it is doing now, in the host's words. */
  activity?: string
  /** The plan it filed, waiting for an OK. */
  plan?: string
  requests: string[]
  /** The build's own session on the host: its run, read as a chat is. */
  session?: string
  /** When it entered the step it is in, in ms. */
  since?: number
}

/** A canvas's record, as the list carries it: no page. */
export interface HostCanvas {
  id: string
  title: string
  sessionId: string
  chatId: string
  /** The version the record points at; 0 before the first one is published. */
  version: number
  pinned: boolean
  archived: boolean
  vault: boolean
  /** The tile's picture, as the host keeps it. */
  image?: string
  /** One lucide icon's name or one emoji. */
  mark?: string
  /** Whether its requests are builds with a plan. */
  builds: boolean
  /** It came from a file or the Gallery, and runs locked down until trusted. */
  foreign: boolean
  /** The Gallery version it was installed at, for a canvas from the Gallery. */
  galleryVersion?: string
  /** The record's clock, and the newest clock of its data. */
  at: number
  docsAt: number
  widget: CanvasWidgetMeta | null
  build?: HostBuild
}

/** One canvas as its page draws it: the record, the version's document, its tools and grants. */
export interface HostPage extends HostCanvas {
  html: string
  /** The host tools the version's page declared, as `<server>.<tool>`. */
  tools: string[]
  grants: CanvasGrant[]
  canUndo: boolean
  /** The oldest version the host still keeps. */
  keptFrom: number
}

/** One build of a canvas, finished or not, as the changes list draws it. */
export interface HostLaneRow {
  id: string
  phase: HostPhase
  activity?: string
  requests: string[]
  summary?: string
  /** What its checks said: passing, failing or unchecked. */
  flag?: string
  /** The version it published. */
  version?: number
  at: number
  /** A restore: the version it brought back. */
  restoredFrom?: number
  /** A Gallery update: the store version it took. */
  updatedTo?: string
  /** The build's own session on the host: its run, read as a chat is. */
  session?: string
}

const text = (v: unknown) => (typeof v === "string" ? v : "")
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0)
const strings = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []
const object = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
const phaseOf = (v: unknown): HostPhase | undefined =>
  PHASES.includes(v as HostPhase) ? (v as HostPhase) : undefined

function buildOf(raw: unknown): HostBuild | undefined {
  const b = object(raw)
  const phase = phaseOf(b?.phase)
  if (!b || !phase || !text(b.id)) return undefined
  return {
    id: text(b.id),
    phase,
    ...(text(b.activity) ? { activity: text(b.activity) } : {}),
    ...(text(b.plan) ? { plan: text(b.plan) } : {}),
    requests: strings(b.requests),
    ...(text(b.session) ? { session: text(b.session) } : {}),
    ...(typeof b.since === "number" && b.since > 0 ? { since: b.since } : {}),
  }
}

/** One record off the host, or undefined for an answer that isn't one. */
export function canvasOf(raw: unknown): HostCanvas | undefined {
  const r = object(raw)
  if (!r || !text(r.id)) return undefined
  const build = buildOf(r.build)
  return {
    id: text(r.id),
    title: text(r.title) || "Untitled",
    sessionId: text(r.session_id),
    chatId: text(r.chat_id),
    version: num(r.version),
    pinned: r.pinned === true,
    archived: r.archived === true,
    vault: r.vault === true,
    ...(text(r.image) ? { image: text(r.image) } : {}),
    ...(text(r.mark) ? { mark: text(r.mark) } : {}),
    builds: r.builds === true,
    foreign: r.foreign === true,
    ...(text(object(r.source)?.version) ? { galleryVersion: text(object(r.source)?.version) } : {}),
    at: num(r.at),
    docsAt: num(r.docs_at),
    widget: r.has_widget === true ? (widgetMetaOf(r.widget) ?? null) : null,
    ...(build ? { build } : {}),
  }
}

function grantsOf(raw: unknown): CanvasGrant[] {
  return Array.isArray(raw)
    ? raw.flatMap((g) => {
        const o = object(g)
        return o && text(o.tool)
          ? [{ tool: text(o.tool), allowed: o.allowed === true, at: num(o.at) }]
          : []
      })
    : []
}

/** One canvas with its page off the host. */
export function pageOf(raw: unknown): HostPage | undefined {
  const r = object(raw)
  const record = canvasOf(raw)
  if (!r || !record) return undefined
  return {
    ...record,
    html: text(r.html),
    tools: strings(r.tools),
    grants: grantsOf(r.grants),
    canUndo: r.can_undo === true,
    keptFrom: num(r.kept_from),
  }
}

function laneRowOf(raw: unknown): HostLaneRow | undefined {
  const r = object(raw)
  const phase = phaseOf(r?.phase)
  if (!r || !phase || !text(r.id)) return undefined
  return {
    id: text(r.id),
    phase,
    ...(text(r.activity) ? { activity: text(r.activity) } : {}),
    requests: strings(r.requests),
    ...(text(r.summary) ? { summary: text(r.summary) } : {}),
    ...(text(r.flag) ? { flag: text(r.flag) } : {}),
    ...(typeof r.version === "number" ? { version: r.version } : {}),
    at: num(r.at),
    ...(typeof r.restored_from === "number" ? { restoredFrom: r.restored_from } : {}),
    ...(text(r.updated_to) ? { updatedTo: text(r.updated_to) } : {}),
    ...(text(r.session) ? { session: text(r.session) } : {}),
  }
}

const root = (id = "", route = "") => `/canvases${id ? `/${encodeURIComponent(id)}` : ""}${route}`
const write = () => AbortSignal.timeout(WRITE_TIMEOUT_MS)

function mustBe<T>(value: T | undefined): T {
  if (!value) throw new PluginRefused("The host's answer couldn't be read.", 502)
  return value
}

/** Every canvas this bot has. An answer without the list is refused, not read as none. */
export async function listCanvases(host: HostConnection, signal?: AbortSignal) {
  const body = object(await pluginCall(host, root(), { signal }))
  if (!Array.isArray(body?.canvases))
    throw new PluginRefused("The host answered without its canvases.", 502)
  return body.canvases.flatMap((c) => {
    const one = canvasOf(c)
    return one ? [one] : []
  })
}

/**
 * One canvas with the version its record points at, without its data. The page last read stands
 * in where the host doesn't answer — busy checking a build, or away — so a page once drawn is never
 * taken off the screen by a read that didn't land (ADR 0292).
 */
export async function readCanvas(host: HostConnection, id: string, signal?: AbortSignal) {
  const { value } = await readAnswer(host.baseUrl, "canvas-page", id, async () =>
    mustBe(pageOf(object(await pluginCall(host, root(id, "?docs=none"), { signal }))?.canvas)),
  )
  return value
}

/** Every build this canvas has had, newest first; the list last read where the host doesn't answer. */
export async function readBuilds(host: HostConnection, id: string, signal?: AbortSignal) {
  const { value } = await readAnswer(host.baseUrl, "canvas-builds", id, async () => {
    const body = object(await pluginCall(host, root(id, "/builds"), { signal }))
    return Array.isArray(body?.builds)
      ? body.builds.flatMap((b) => {
          const row = laneRowOf(b)
          return row ? [row] : []
        })
      : []
  })
  return value
}

/**
 * A canvas from what was asked: the host writes the record and queues the build that makes it. On a
 * host with builds (`canvas_builds`) that build plans first and waits for an OK; on one without, it
 * just runs. Files a start carries are saved first under the session the minted chat names, and
 * that chat id, the records and the marked body go with the create (ADR 0131).
 */
export async function makeCanvas(
  host: HostConnection,
  botId: string,
  prompt: string,
  { builds = true, files = [] }: { builds?: boolean; files?: Staged[] } = {},
) {
  const chatId = files.length ? randomId() : undefined
  const saved = chatId ? await saveAll(host, `gots-${chatId}`, files) : []
  const answer = await pluginCall(host, root(), {
    body: {
      prompt,
      profile_id: botId,
      body: { input: [{ role: "user", content: attachmentsText(prompt, saved) }] },
      ...(chatId
        ? {
            chat_id: chatId,
            files: saved.flatMap((one) =>
              one.path ? [{ name: one.name, type: one.type, size: one.size, path: one.path }] : [],
            ),
          }
        : {}),
      ...(builds ? { builds: true } : {}),
    },
    signal: write(),
  })
  return mustBe(canvasOf(object(answer)?.canvas))
}

/** Saves an ask's images and files beside the session it goes to, the way a chat's are. */
const saveAll = (host: HostConnection, session: string, files: Staged[]) =>
  Promise.all(
    files.map((one) => saveFile({ server: host.baseUrl, key: host.apiKey }, session, one)),
  )

/**
 * A change asked for: queued on the canvas's own session, which the host hands to its build, or
 * opens one with. Its images and files are saved beside that session first. The plan comes back
 * for an OK.
 */
export async function askChange(
  host: HostConnection,
  canvas: HostCanvas,
  words: string,
  files: Staged[] = [],
) {
  const session = canvas.sessionId
  if (!session) throw new PluginRefused("This canvas has no chat to ask in.", 409)
  const saved = await saveAll(host, session, files)
  const text = saved.length ? attachmentsText(words, saved) : words
  await pluginCall(host, `/sessions/${encodeURIComponent(session)}/queue`, {
    body: { text, body: { input: [{ role: "user", content: text }] } },
    signal: write(),
  })
}

export type CanvasChanges = {
  title?: string
  pinned?: boolean
  archived?: boolean
  vault?: boolean
  mark?: string
  /** Trusting a foreign canvas: the host takes `false` alone. */
  foreign?: false
  widget_refresh_minutes?: number
}

/** The record's own fields changed on the host, so every device agrees. */
export async function changeCanvas(host: HostConnection, id: string, changes: CanvasChanges) {
  return mustBe(
    canvasOf(object(await pluginCall(host, root(id), { body: changes, signal: write() }))?.canvas),
  )
}

export async function deleteCanvas(host: HostConnection, id: string) {
  await pluginCall(host, root(id), { method: "DELETE", signal: write() })
}

/** Approves the plan waiting on its build. */
export async function approveBuild(host: HostConnection, id: string) {
  await pluginCall(host, root(id, "/build/approve"), { body: {}, signal: write() })
}

/** Stops the build: nothing is published and the draft is kept. */
export async function stopBuild(host: HostConnection, id: string) {
  await pluginCall(host, root(id, "/build/stop"), { body: {}, signal: write() })
}

/** A kept version copied forward as the next one. */
export async function restoreVersion(host: HostConnection, id: string, version: number) {
  return mustBe(
    pageOf(
      object(
        await pluginCall(host, root(id, `/versions/${version}/restore?docs=none`), {
          body: {},
          signal: write(),
        }),
      )?.canvas,
    ),
  )
}

/** The reader's answer about one tool the page declared. */
export async function grantTool(host: HostConnection, id: string, tool: string, allow: boolean) {
  const body = object(
    await pluginCall(host, root(id, "/grants"), { body: { tool, allow }, signal: write() }),
  )
  return grantsOf(body?.grants)
}

/** A call the page makes: a host read, a query, a tool, or a put or remove of its own data. */
export async function callCanvas(
  host: HostConnection,
  id: string,
  shape: string,
  args: Record<string, unknown>,
  { write: writes = false, timeout }: { write?: boolean; timeout?: number } = {},
) {
  const body = object(
    await pluginCall(host, root(id, "/call"), {
      body: writes ? { shape, args, write: true } : { shape, args },
      signal: AbortSignal.timeout(timeout ?? (writes ? WRITE_TIMEOUT_MS : READ_TIMEOUT_MS)),
    }),
  )
  return body?.result
}

/** One page of one collection of the canvas's own data. */
export async function dataPage(
  host: HostConnection,
  id: string,
  collection: string,
  after: string | null,
  limit: number,
  signal?: AbortSignal,
): Promise<{ docs: CanvasDoc[]; next: string | null; count: number }> {
  const query = new URLSearchParams({ limit: String(limit) })
  if (after) query.set("after", after)
  return documentsOf(
    await pluginCall(host, root(id, `/data/${encodeURIComponent(collection)}?${query}`), {
      signal,
    }),
    collection,
  )
}

/** The documents route's one answer: a page of a collection, or one document of it. */
function documentsOf(raw: unknown, collection: string) {
  const body = object(raw)
  const docs: CanvasDoc[] = Array.isArray(body?.documents)
    ? body.documents.flatMap((d) => {
        const o = object(d)
        return o && text(o.id)
          ? [
              {
                collection: text(o.collection) || collection,
                id: text(o.id),
                doc: o.doc,
                at: num(o.at),
              },
            ]
          : []
      })
    : []
  return { docs, next: text(body?.next) || null, count: num(body?.count) }
}

/** One document of the canvas's own data, off a host whose catalogue weighs each collection. */
export async function dataDoc(
  host: HostConnection,
  id: string,
  collection: string,
  docId: string,
  signal?: AbortSignal,
): Promise<CanvasDoc | undefined> {
  const query = new URLSearchParams({ id: docId })
  const { docs } = documentsOf(
    await pluginCall(host, root(id, `/data/${encodeURIComponent(collection)}?${query}`), {
      signal,
    }),
    collection,
  )
  return docs.find((d) => d.id === docId)
}

/** What the Gallery holds past an installed canvas: a newer version, the plugin it needs, or that the store no longer lists it. */
export interface GalleryUpdate {
  latest?: string
  needs?: string
  listed: boolean
}

/** Whether the Gallery holds a newer version of an installed canvas (`canvas_gallery_updates`). */
export async function checkGalleryUpdate(
  host: HostConnection,
  id: string,
  signal?: AbortSignal,
): Promise<GalleryUpdate> {
  const body = object(
    await pluginCall(host, root(id, "/update"), { signal: signal ?? AbortSignal.timeout(30_000) }),
  )
  return {
    ...(text(body?.latest) ? { latest: text(body?.latest) } : {}),
    ...(text(body?.needs) ? { needs: text(body?.needs) } : {}),
    listed: body?.listed !== false,
  }
}

/** Takes the Gallery's newer page as the canvas's next version; Undo takes it back. */
export async function updateFromGallery(host: HostConnection, id: string) {
  await pluginCall(host, root(id, "/update"), { body: {}, signal: AbortSignal.timeout(60_000) })
}

/** A canvas as one file, its data with it where asked. */
export async function exportCanvas(host: HostConnection, id: string, data: boolean) {
  return pluginBlob(host, root(id, `/export${data ? "?data=1" : ""}`), write())
}

/** A canvas from a file: a foreign canvas, and the tools it names that this host has no server for. */
export async function importCanvas(host: HostConnection, botId: string, pkg: unknown) {
  const body = object(
    await pluginCall(host, root("", "/import"), {
      body: { profile_id: botId, package: pkg },
      signal: write(),
    }),
  )
  return {
    canvas: mustBe(canvasOf(body?.canvas)),
    unmet: Array.isArray(body?.unmet_tools) ? strings(body.unmet_tools) : null,
  }
}
