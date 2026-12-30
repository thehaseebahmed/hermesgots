import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useLiveQuery } from "dexie-react-hooks"

import { wireContent } from "@/lib/attachments"
import {
  answerRead,
  hostVerdict,
  mergeGrants,
  type BridgeDataCall,
  type BridgeHostCall,
  type BridgeQueryCall,
  type BridgeToolCall,
  type BridgeWriteCall,
  type CanvasCopy,
  type CanvasGrant,
  type CanvasReadShape,
} from "@/lib/canvas-bridge"
import {
  cachedCanvas,
  cachedList,
  forgetCanvas,
  keepCanvas,
  keepList,
  keepRecord,
  keptBot,
  recordOf,
  upsert,
} from "@/lib/canvas-cache"
import {
  cachedCount,
  cachedDoc,
  cachedDocs,
  forgetDoc,
  keepAnswer,
  keepWrite,
  noteOpened,
  pageDocs,
  sweptWhole,
  sweepMark,
  sweepMarks,
} from "@/lib/canvas-docs"
import { syncCanvasWidgetCatalog, syncCanvasWidgetConfig } from "@/lib/canvas-widget-native"
import {
  clearCooldown,
  cooling,
  drainCanvas,
  drainOutbox,
  dropQueued,
  enqueueWrite,
  sendWrite,
  serialWrite,
  startCooldown,
} from "@/lib/canvas-outbox"
import { sweepCanvas } from "@/lib/canvas-sweep"
import { connectionKey, hostTargets, serverConfig } from "@/lib/connection"
import { hasPluginFeature } from "@/lib/hermes"
import {
  db,
  getSettings,
  listEnabledProfiles,
  type Attachment,
  type ModelChoice,
  type Profile,
} from "@/lib/db"
import { equal } from "@/lib/equal"
import { missesAway, readPace } from "@/lib/away"
import { CANVAS_MISS_CAP, canvasPaces, LIST_MS, SAFETY_MS } from "@/lib/freshness"
import {
  callCanvas,
  canvasExportSummary,
  createCanvas,
  exportCanvas as exportCanvasOnHost,
  importCanvas as importCanvasOnHost,
  installGalleryCanvas,
  checkCanvasUpdate,
  updateCanvasFromGallery,
  type CanvasUpdateCheck,
  listGallery,
  type GalleryEntry,
  deleteCanvas as deleteCanvasOnHost,
  getCanvas,
  getCanvasBuilds,
  getPluginFeatures,
  grantCanvasTool as grantCanvasToolOnHost,
  HermesError,
  hostAnswered,
  listCanvases,
  runRequest,
  undoCanvas as undoCanvasOnHost,
  updateCanvas as updateCanvasOnHost,
  approveCanvasBuild as approveCanvasBuildOnHost,
  stopCanvasBuild as stopCanvasBuildOnHost,
  type CanvasChanges,
  type CanvasExportSummary,
  type CanvasFile,
} from "@/lib/hermes"
import { onChanges, useAllLive, useAnyChange, useChanges, useLive } from "@/lib/live"
import { onlineNow } from "@/lib/online"
import { usePoll } from "@/lib/poll"
import { quietly } from "@/lib/report"
import { AppWords } from "@/lib/refusal"
import { formatBytes, MAX_FILE_BYTES } from "@/lib/attachment-caps"
import { fileName } from "@/lib/canvas-transfer"
import { widgetMetaOf, type CanvasWidgetMeta } from "@/lib/canvas-widget"
import { composerModelPickerShown } from "@/lib/composer-model-picker"
import { saveBlob } from "@/lib/save-file"
import { uploadAttachments } from "@/lib/send-turn"
import { createStore } from "@/lib/store"
import { tell } from "@/lib/tell"
import { randomId } from "@/lib/utils"

/**
 * Canvases live on each bot's Gots plugin (`canvases.py`, ADR 0113), which keeps the record, the
 * versions and the session that changes them — so a canvas is built, kept and edited with the app
 * closed. The app is the view: it lists what the host holds and draws the version its record points
 * at.
 */

export interface Canvas {
  id: string
  /** The bot whose plugin holds it. */
  profileId: string
  title: string
  /** The version the record points at: an undo moves it back, and a read answers that one. */
  version: number
  pinned: boolean
  archived: boolean
  /**
   * Whether this canvas's data is copied into its bot's OKF vault — the canvas's own switch, kept on
   * its record so every device draws the same answer, and off unless the user turned it on
   * (`canvas_vault.py`).
   */
  vault: boolean
  /**
   * The picture the list's tile draws, as the host keeps it: one inline image the bot wrote with a
   * version, or nothing, which the tile draws as the canvas's own mark.
   */
  image?: string
  /**
   * The mark this canvas's pinned row draws (#1065): one lucide icon's name, or one emoji, as its
   * user chose it in the canvas's options. Empty or absent is the app's own frame mark.
   */
  mark?: string
  /** The record's change clock. */
  at: number
  createdAt: number
  /** The Hermes session the canvas is edited in. */
  sessionId: string
  /** The chat record that session belongs to, which no list draws. */
  chatId: string
  /** Whether a version sits under this one, which is what Undo has to walk back to. */
  canUndo: boolean
  /**
   * The oldest version the host still keeps, as its own answer says (ADR 0177); absent from a host
   * that does not say, where a version is taken to be kept until the host is asked for it.
   */
  keptFrom?: number
  /**
   * How fresh the canvas's data is, as its host's record says: the newest clock among its documents.
   * A data write moves neither the record's own clock nor its version, so this is the one thing that
   * says a canvas a device already swept has moved — the list's poll reads it, and nothing else does.
   */
  docsAt?: number
  /** That version's document. Only the canvas on screen is kept with one. */
  html?: string
  /** The host tools that version's page declared. */
  tools?: string[]
  /** The user's answers about those tools, one per tool; a missing tool was never asked. */
  grants?: CanvasGrant[]
  /**
   * Whether this canvas's requests are builds on their own sessions (ADR 0170): a canvas made by
   * an app that knows the `canvas_builds` feature queues each request on the plugin, which hands it
   * to the canvas's open build — or opens one. A canvas made before builds keeps the one-session
   * path, where its own session writes versions.
   */
  builds?: boolean
  /**
   * Whether this canvas's page came from outside its bot — imported from a file, installed from the
   * gallery — and so is drawn under the tighter policy: no `https` images, its reads of the bot's own
   * asked about first, and links opened from a tap alone. It stays on after the bot edits the page,
   * until the reader trusts the canvas (`updateCanvas(id, { foreign: false })`).
   */
  foreign?: boolean
  /** Where a canvas installed from the Gallery came from. Absent for every other canvas. */
  source?: CanvasSource
  /**
   * The build this canvas has open, where it has one: its session, whose transcript is the work the
   * reader asked for, its phase and the requests it has taken. Absent for a canvas on the
   * one-session path, and for one with no build going.
   */
  build?: CanvasBuild
  /** Widget sizes, default size, and refresh interval when this canvas's current version carries a widget. */
  widget?: CanvasWidgetMeta
}

/** What a canvas's open build says of itself, as the host's read answers it (`builds.py`). */
export interface CanvasBuild {
  id: string
  /** The Hermes session the build runs on, drawn in the canvas's lane while it works. */
  session: string
  phase: string
  /**
   * What the build is doing now, in one line: `Planning the change`, `Checking the rendered page`.
   * Absent on a finished build, whose summary is the lane's line instead.
   */
  activity?: string
  /** The requests this build has taken, in the order they came. */
  requests: string[]
  /**
   * The plan the build filed, where one waits: what will change, drawn in the composer's place
   * with Approve and Stop beside it (G6). Absent until a plan is filed.
   */
  plan?: string
  /**
   * Whether the filed plan waits for the reader's Approve before anything is written. A message
   * sent while it waits revises the plan; Approve builds it.
   */
  wait?: boolean
}

/**
 * One visit a build made to a phase (`builds.py`'s `canvas_build_steps`): a row a visit, appended
 * when the build entered the phase and closed when it left.
 */
export interface CanvasBuildStep {
  phase: string
  startedAt: number
  /** When the build left the phase; absent while this is the build's current step. */
  endedAt?: number
  /** `passing`, `failing` or `unchecked`, on a checking visit the version's check stamped. */
  flag?: string
}

/**
 * One build the lane draws (G10): the request it took, the summary it ended on, what its checks
 * said and the version it published. A build still working has its phase and activity line.
 */
export interface CanvasBuildRow {
  kind: "build"
  id: string
  session: string
  phase: string
  /** What it is doing now; absent once it has finished. */
  activity?: string
  requests: string[]
  summary?: string
  /** `passing`, `failing` or `unchecked`, as the version it published says. */
  flag?: string
  /** The version it published, where it published one. */
  version?: number
  /**
   * Every visit it made to a phase, in the order it made them. Absent for a build the record
   * predates — never an empty list, since a build that visited nothing is not one that was never
   * recorded (I6).
   */
  steps?: CanvasBuildStep[]
  at: number
}

/**
 * A restore in the lane (ADR 0177): the version it made and the one it copied forward. It took no
 * request and ran no session, so it is no build, and nothing that reads a build can be handed one.
 */
export interface CanvasRestoreRow {
  kind: "restore"
  id: string
  version: number
  restoredFrom: number
  at: number
}

export interface CanvasUpdateRow {
  kind: "update"
  id: string
  version: number
  updatedTo: string
  at: number
}

export type CanvasLaneRow = CanvasBuildRow | CanvasRestoreRow | CanvasUpdateRow

function stepsOf(raw: unknown): CanvasBuildStep[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const kept: CanvasBuildStep[] = []
  for (const row of raw) {
    if (!row || typeof row !== "object") continue
    const { phase, start, end, flag } = row as Record<string, unknown>
    if (typeof phase !== "string" || !phase || typeof start !== "number") continue
    kept.push({
      phase,
      startedAt: start,
      ...(typeof end === "number" ? { endedAt: end } : {}),
      ...(typeof flag === "string" && flag ? { flag } : {}),
    })
  }
  return kept.length ? kept : undefined
}

/** A canvas's builds read from the host, as the lane's rows (`builds.py`'s `listing`). */
function buildRowOf(raw: Record<string, unknown>): CanvasLaneRow | undefined {
  const id = typeof raw.id === "string" ? raw.id : ""
  if (!id) return undefined
  const at = typeof raw.at === "number" ? raw.at : 0
  const number = typeof raw.version === "number" ? raw.version : undefined
  if (number !== undefined && typeof raw.restored_from === "number") {
    return { kind: "restore", id, version: number, restoredFrom: raw.restored_from, at }
  }
  if (number !== undefined && typeof raw.updated_to === "string") {
    return { kind: "update", id, version: number, updatedTo: raw.updated_to, at }
  }
  const session = typeof raw.session === "string" ? raw.session : ""
  if (!session) return undefined
  const steps = stepsOf(raw.steps)
  return {
    kind: "build",
    id,
    session,
    phase: typeof raw.phase === "string" ? raw.phase : "building",
    ...(typeof raw.activity === "string" && raw.activity ? { activity: raw.activity } : {}),
    requests: Array.isArray(raw.requests)
      ? raw.requests.filter((one): one is string => typeof one === "string")
      : [],
    ...(typeof raw.summary === "string" && raw.summary ? { summary: raw.summary } : {}),
    ...(typeof raw.flag === "string" ? { flag: raw.flag } : {}),
    ...(number !== undefined ? { version: number } : {}),
    ...(steps ? { steps } : {}),
    at,
  }
}

/** A canvas as a list keeps it, and as the cache's list row keeps it (`canvas-cache.ts`). */
export type CanvasRecord = Omit<Canvas, "html" | "tools">

/**
 * Whether a canvas has a page to draw: the first version is what makes there be one, so it is also
 * what the header's `v{n}` line, both screens' corners and the phone's own default are read from.
 * One derivation, so no screen can disagree about a canvas that has no page yet.
 */
export const hasVersion = (canvas: Canvas | undefined) => (canvas?.version ?? 0) >= 1

/** What a canvas's own record may change, as the host's route takes it (`hermes.ts`). */
export type { CanvasChanges }

/**
 * Why a canvas is gone. `elsewhere` is another device's deletion — what a sweep says when its answer
 * leaves out a canvas this device was drawing — so a screen drawing it can tell the reader. A read
 * that came back 404 names no cause, so it drops the canvas with nothing said; a canvas this device
 * deleted itself, or one no bot ever held, has no reason either.
 */
type Gone = { elsewhere?: true }

interface CanvasState {
  lists: Record<string, Canvas[]>
  /** The canvas on screen, with its document. */
  details: Record<string, Canvas>
  /** Ids no bot holds: a canvas deleted since, or a link to one that never existed. */
  missing: Record<string, Gone>
  /**
   * Ids this device has looked at once since they went: the retry policy itself, so `mayRead` reads
   * whether a look has been made rather than why the canvas went. A canvas another device deleted is
   * owed one look — the chat it was made in names its bot, so that is one read — and a look that
   * finds nothing settles it (`gone`).
   */
  rechecked: Record<string, true>
  loaded: boolean
  /** By bot: why it can't be read — a plugin from before canvases, or one that didn't answer. */
  unsupported: Record<string, string>
  /**
   * By canvas: requests in a row its host never answered — a read, a write, a page's call — up to
   * `CANVAS_MISS_CAP`. It is what `missesAway` says the header from, and how soon to ask again.
   */
  misses: Record<string, number>
  /**
   * By canvas: whether the head is drawing a mark for a read that has been out long enough to mean
   * it. The reads themselves are counted beside this module (`markReading`), so what is written here
   * is the drawn state and nothing else — a read that answers inside the delay writes none of it.
   */
  reading: Record<string, true>
}

const store = createStore<CanvasState>({
  lists: {},
  details: {},
  missing: {},
  rechecked: {},
  loaded: false,
  unsupported: {},
  misses: {},
  reading: {},
})

/**
 * Puts this device's copy where the screen draws from, before the host is asked, so a canvas opens at
 * once and its page reads its own data with the host away. A canvas the store already draws
 * is left alone: every read and write keeps the copy from it, so the copy is never the fresher of two.
 */
async function drawCopy(profile: Profile, id: string) {
  if (store.get().details[id]?.html !== undefined) return
  const copy = await cachedCanvas(profile, id)
  if (!copy) return
  // One page at a time, as a read's answer keeps it: a page can be 256 KB, and the canvas drawn
  // before this one is no longer on screen.
  store.set({ ...store.get(), details: { [id]: copy } })
}

function markAway(id: string) {
  const state = store.get()
  const misses = state.misses[id] ?? 0
  // Past the cap nothing a screen draws or waits for moves, so a page failing at its own pace
  // writes the store once rather than once a tick.
  if (misses >= CANVAS_MISS_CAP) return
  store.set({ ...state, misses: { ...state.misses, [id]: misses + 1 } })
}

/** The misses kept for every other canvas: an answer from the host, or the canvas gone, ends them. */
function withoutAway(state: CanvasState, id: string) {
  const misses = { ...state.misses }
  delete misses[id]
  return misses
}

/**
 * How many times the store's mark record has been written this run — the one way a test can say a
 * read cost the store nothing, since a screen that never drew a mark looks the same either way.
 */
let markWrites = 0
export const canvasMarkWrites = () => markWrites

/**
 * How long a read must be out before the head marks it: a read that answers at once is no news, and
 * a mark that flashed on every poll would say the canvas was busy when it never was.
 */
const READ_MARK_MS = 400

/**
 * How many reads of a canvas are out, counted rather than named, since a screen's poll and an Undo
 * can be out together: the mark is owed until the last of them settles, and each read settles the
 * one it made and no other. This count and the timers are this module's own, so what the store holds
 * is only whether the reader is shown a mark — a read that answers inside the delay writes nothing.
 */
const reads = new Map<string, number>()
const marksDue = new Map<string, number>()

/**
 * Says a read for a canvas has gone out, or that one has settled. The first read out arms the delay;
 * it marks the canvas only if a read is still out when the delay passes, so a wait shorter than that
 * is never drawn, and the mark goes when the last read of the canvas is in.
 */
function markReading(id: string, out: boolean) {
  const held = (reads.get(id) ?? 0) + (out ? 1 : -1)
  if (held > 0) reads.set(id, held)
  else reads.delete(id)
  if (held > 0) {
    if (held === 1) armMark(id)
    return
  }
  const due = marksDue.get(id)
  if (due !== undefined) window.clearTimeout(due)
  marksDue.delete(id)
  showMark(id, false)
}

/** The delay the first read of a canvas is owed: when it passes, the mark is owed if one is out. */
function armMark(id: string) {
  const fire = () => fireMark(id)
  marksDue.set(id, window.setTimeout(fire, READ_MARK_MS))
}

/** The delay passing with a read still out: the mark is owed, and is said once. */
function fireMark(id: string) {
  marksDue.delete(id)
  if ((reads.get(id) ?? 0) > 0) showMark(id, true)
}

/** Whether the head marks this canvas, written only when that is news to the screen. */
function showMark(id: string, marked: boolean) {
  const state = store.get()
  if (Boolean(state.reading[id]) === marked) return
  const reading = { ...state.reading }
  if (marked) reading[id] = true
  else delete reading[id]
  markWrites += 1
  store.set({ ...state, reading })
}

/** How long a canvas's documents must sit still after a noted write before its screen sweeps them. */
const DOCS_SETTLE_MS = 500

/**
 * Sweeps the documents of a canvas on screen, marked in its head as any read of it is: a sweep of a
 * big canvas is pages of reads, and the reader is owed the same "syncing" a slow GET shows them.
 */
function sweepShown(profile: Profile, id: string, again = false) {
  markReading(id, true)
  return sweepCanvas(profile, id, again)
    .catch(quietly("Sweeping a canvas's documents"))
    .finally(() => markReading(id, false))
}

/**
 * Sweeps a canvas on screen whose record says its documents moved since this device last swept them:
 * a screen's own read never carries documents, so without this an open canvas on a phone — which shows
 * no list to sweep it — kept the rows it opened with until it was opened again.
 */
async function sweepIfMoved(profile: Profile, id: string, docsAt: number | undefined) {
  // A host whose record carries no `docs_at` says nothing about its documents: the open, a change and
  // a return to the app sweep it, and a screen's poll must not turn into a whole read each time.
  if (docsAt === undefined) return
  const mark = await sweepMark(profile, id)
  if (mark?.completeAt && (mark.docsAt ?? 0) === docsAt) return
  await sweepShown(profile, id)
}

function clearAway(id: string) {
  const state = store.get()
  if (!state.misses[id]) return
  store.set({ ...state, misses: withoutAway(state, id) })
}

/**
 * The one rule for a canvas being gone, and the one for its coming back. Every writer of `missing`
 * goes through this pair — a delete, a read's 404, a sweep's answer, a bot that never named it, a
 * listing that names it again — so a new one has a single place to read what each way leaves behind:
 *
 * - `deleted`: this device deleted it. Final, and no look is owed it again.
 * - `elsewhere`: a bot's answer left it out, which is the reason a screen says. The one look this
 *   device is still owed at the address it left.
 * - `unfound`: a look that found nothing — a read's 404, a link no bot ever held. Final, and it
 *   settles an `elsewhere` mark to plain gone, since the reader who opens the address again is owed
 *   the plain sentence rather than another device's.
 *
 * A reason that arrived first is the one kept, so an answer landing after a departure never renames
 * it. `rechecked` is what `mayRead` reads and is set by a final mark and by the look itself, so no
 * reason a canvas went can widen the retry policy.
 */
type GoneBy = "deleted" | "elsewhere" | "unfound"

/** The two records the rule owns: what the store says of a gone canvas, and the look it is owed. */
type GoneMarks = Pick<CanvasState, "missing" | "rechecked">

function gone(held: GoneMarks, id: string, why: GoneBy): GoneMarks {
  const missing = { ...held.missing }
  const rechecked = { ...held.rechecked }
  if (why === "elsewhere") {
    if (!held.missing[id]) missing[id] = { elsewhere: true }
  } else {
    missing[id] = {}
    rechecked[id] = true
  }
  return { missing, rechecked }
}

/** A listing, a read or a delete's failure named it alive again: the mark and the look go together. */
function revived(held: GoneMarks, id: string): GoneMarks {
  const missing = { ...held.missing }
  const rechecked = { ...held.rechecked }
  delete missing[id]
  delete rechecked[id]
  return { missing, rechecked }
}

/** A canvas a look found nothing of: the link no bot ever held, and the sweep that named nothing. */
function markGone(id: string) {
  const state = store.get()
  if (state.missing[id]) return
  store.set({ ...state, ...gone(state, id, "unfound") })
}

/** A delete this device made, said before the host is asked: final, so nothing looks for it again —
 * and a reason already kept is not renamed, as anywhere else. */
function markDeleted(id: string) {
  const state = store.get()
  if (state.missing[id]) return
  store.set({ ...state, ...gone(state, id, "deleted") })
}

/** Takes a gone mark back: the canvas a delete marked before it asked is still the host's. */
function unmarkGone(id: string) {
  const state = store.get()
  if (!state.missing[id]) return
  store.set({ ...state, ...revived(state, id) })
}

// One rule for every way a canvas is found gone (`gone` above), so they can't disagree about what
// "gone" leaves behind.
async function dropCanvas(profile: Profile, id: string, why: GoneBy = "unfound") {
  const state = store.get()
  const details = { ...state.details }
  delete details[id]
  const rows = state.lists[profile.id] ?? []
  store.set({
    ...state,
    lists: { ...state.lists, [profile.id]: rows.filter((canvas) => canvas.id !== id) },
    details,
    ...gone(state, id, why),
    misses: withoutAway(state, id),
  })
  await forgetCanvas(profile, id)
}

/** What the list says of a bot that didn't answer: the copy this device holds is what is drawn. */
const AWAY_BOT = "This bot didn't answer."

/**
 * What the reader's toast says when a page's write waits for a bot that is away: the write is kept on
 * this device as a Pending write and sent when the bot returns, so it is no refusal (ADR 0149).
 */
export const CANVAS_AWAY = "Saved on this phone. It will be sent when the bot is back."

/**
 * What a page's host read or tool call is told with its bot away, and what the reader's toast
 * says. Neither is a save, so neither is refused in the words a write is.
 */
export const CANVAS_UNREACHABLE = "This canvas can't reach its bot right now."

/**
 * The one way a page's promise hears that the host couldn't be reached: the reader is told in the
 * same words the page gets, and the failure rides along as the cause.
 *
 * `quiet` is for a caller that draws those words itself, beside the control the reader pressed: the
 * refusal is still thrown, so the caller's own state answers it, and it is not also toasted — a
 * sentence said in passing is gone before the reader looking at the press finds it
 * (`confirm-destructive.tsx`'s reason).
 */
function refuse(
  message: string,
  { cause, quiet }: { cause?: unknown; quiet?: boolean } = {},
): never {
  if (!quiet) tell.error(message)
  throw new Error(message, { cause })
}

/**
 * The answers the host holds about a canvas's declared tools: one row per tool, `allowed` saying
 * which way it went and `at` when it was given. A tool with no row was never asked, which is how the
 * options tell "not asked" from "not allowed".
 */
function grantsOf(raw: unknown): CanvasGrant[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const kept: CanvasGrant[] = []
  for (const row of raw) {
    if (!row || typeof row !== "object") continue
    const { tool, allowed, at } = row as Record<string, unknown>
    if (
      typeof tool === "string" &&
      tool &&
      typeof allowed === "boolean" &&
      typeof at === "number"
    ) {
      kept.push({ tool, allowed, at })
    }
  }
  return kept
}

function toCanvas(raw: Record<string, unknown>, profileId: string): Canvas {
  const grants = grantsOf(raw.grants)
  const build = buildOf(raw.build)
  const source = sourceOf(raw.source)
  const widget = raw.has_widget ? widgetMetaOf(raw.widget) : undefined
  return {
    id: String(raw.id ?? ""),
    profileId,
    title: typeof raw.title === "string" && raw.title ? raw.title : "Canvas",
    version: Number(raw.version) || 0,
    pinned: Boolean(raw.pinned),
    archived: Boolean(raw.archived),
    vault: Boolean(raw.vault),
    at: Number(raw.at) || 0,
    createdAt: Number(raw.created_at) || 0,
    sessionId: String(raw.session_id ?? ""),
    chatId: String(raw.chat_id ?? ""),
    canUndo: Boolean(raw.can_undo),
    ...(typeof raw.kept_from === "number" ? { keptFrom: raw.kept_from } : {}),
    ...(typeof raw.image === "string" && raw.image ? { image: raw.image } : {}),
    ...(typeof raw.mark === "string" && raw.mark ? { mark: raw.mark } : {}),
    ...(typeof raw.docs_at === "number" ? { docsAt: raw.docs_at } : {}),
    ...(grants ? { grants } : {}),
    ...(typeof raw.html === "string" ? { html: raw.html } : {}),
    ...(Array.isArray(raw.tools)
      ? { tools: raw.tools.filter((t): t is string => typeof t === "string") }
      : {}),
    ...(raw.builds ? { builds: true } : {}),
    foreign: Boolean(raw.foreign),
    ...(source ? { source } : {}),
    ...(build ? { build } : {}),
    ...(widget ? { widget } : {}),
  }
}

/** A Gallery canvas's provenance as the host keeps it: the store it came from, its entry's slug and
 * version, and the commit those bytes were checked at. */
export interface CanvasSource {
  store: string
  slug: string
  version: string
  /** The commit the package was checked at. Provenance, not a rule: a host that omits it still
   * says where the canvas came from. */
  commit?: string
}

function sourceOf(raw: unknown): CanvasSource | undefined {
  if (!raw || typeof raw !== "object") return undefined
  const { store, slug, version, commit } = raw as Record<string, unknown>
  if (typeof store !== "string" || typeof slug !== "string" || typeof version !== "string")
    return undefined
  return { store, slug, version, ...(typeof commit === "string" ? { commit } : {}) }
}

/** The open build a host's read answers, or nothing for a canvas with no build going. */
function buildOf(raw: unknown): CanvasBuild | undefined {
  if (!raw || typeof raw !== "object") return undefined
  const build = raw as Record<string, unknown>
  const session = typeof build.session === "string" ? build.session : ""
  if (!session) return undefined
  return {
    id: String(build.id ?? ""),
    session,
    phase: typeof build.phase === "string" ? build.phase : "open",
    ...(typeof build.activity === "string" && build.activity ? { activity: build.activity } : {}),
    requests: Array.isArray(build.requests)
      ? build.requests.filter((one): one is string => typeof one === "string")
      : [],
    ...(typeof build.plan === "string" && build.plan ? { plan: build.plan } : {}),
    ...(build.wait === true ? { wait: true } : {}),
  }
}

/**
 * Keeps a canvas as the app now has it. A listing answers records and no documents, so only the
 * canvas being drawn keeps its `html`, and it replaces the last one drawn: a page can be 256 KB, and
 * holding one for every canvas ever opened is a phone's memory for nothing.
 *
 * A read's answer never carries the canvas's documents: they are rows of their own, filled by a sweep
 * (`canvas-sweep.ts`) and by a write's answer (`writeCanvasData`), so a read landing can neither
 * reinstate a page the user just changed nor lose one — the rows' own clocks decide what a document is.
 */
function put(profile: Profile, canvas: Canvas) {
  const state = store.get()
  const { html } = canvas
  // A read served before an undo can land after the undo's own answer: the record's clock is what
  // says which of the two the host wrote last, so an older document never replaces a newer one — and
  // its record is no more the canvas's than its document is, so the list keeps the held one.
  const held = state.details[canvas.id]
  const stale = html !== undefined && held !== undefined && held.at > canvas.at
  // The reader's answers are merged rather than replaced: a read that began before a grant landed
  // answers without it, and that answer must not walk the reader's own answer back.
  const grants = mergeGrants(held?.grants, canvas.grants)
  const current: Canvas = stale && held ? held : { ...canvas, grants }
  const record = recordOf(current)
  const next = upsert(state.lists[canvas.profileId] ?? [], record)
  // A bot naming it is the newer evidence than any mark it went by, and it takes the look owed it
  // with the mark (`revived`).
  const alive = revived(state, canvas.id)
  // A record with no document is no page: a canvas the bot has written no version of yet answers an
  // empty one, and holding that as the canvas's drawn copy is what goes stale — the first version
  // lands on the list, and the copy read before it still says there is nothing to draw. The record
  // and the device's copy are kept either way; a page already held for it stays as it is.
  const drawn = html === undefined || html === "" || stale ? undefined : current
  store.set({
    ...state,
    lists: { ...state.lists, [canvas.profileId]: next },
    details: drawn ? { [canvas.id]: drawn } : state.details,
    ...alive,
    misses: withoutAway(state, canvas.id),
  })
  keepRecord(profile, current)
  if (drawn) keepCanvas(profile, drawn)
}

/**
 * The reader a canvas's page asks its data of: the one rule for what a read answers (`answerRead`),
 * applied to the rows this device holds for that canvas as the call arrives — read at call time, so a
 * write landing never replaces the reader under a running page. The rule is the bridge's and the rows
 * are this device's, so a different place to keep a document changes `canvasCopy` and nothing above it.
 */
export function canvasReader(id: string): (call: BridgeDataCall) => Promise<unknown> {
  return async (call) => answerRead(call, await canvasCopy(id))
}

/**
 * One canvas's rows as a read sees them, resolved for the one call that asks: the bot the canvas
 * belongs to, read once, then the read that call is — a collection's documents, one document, one page,
 * their count, the sweep's mark — each read when the call needs it, so a count never carries five
 * thousand documents to answer a number and a get never carries a collection to answer one. A canvas
 * this device holds no bot for has no rows and no completed sweep, so a read of it is partial rather
 * than empty.
 */
async function canvasCopy(id: string): Promise<CanvasCopy> {
  const profileId = profileOf(id)
  const profile = profileId ? await db.profiles.get(profileId) : undefined
  if (!profile)
    return {
      docs: async () => [],
      get: async () => undefined,
      page: async () => ({ rows: [], next: null }),
      count: async () => 0,
      whole: async () => false,
    }
  return {
    docs: (collection) => cachedDocs(profile, id, collection),
    get: (collection, docId) => cachedDoc(profile, id, collection, docId),
    page: (collection, after, limit) => pageDocs(profile, id, collection, after, limit),
    count: (collection) => cachedCount(profile, id, collection),
    whole: () => sweptWhole(profile, id),
  }
}

/** The bot a canvas belongs to, from what this device already holds. */
function profileOf(id: string) {
  const state = store.get()
  return (
    state.details[id]?.profileId ??
    Object.values(state.lists)
      .flat()
      .find((canvas) => canvas.id === id)?.profileId
  )
}

/**
 * What one sweep answers: whether every bot answered, and which of them did — the second is what a
 * screen reading only a canvas's record needs, since its bot's answer is the whole of what it knows.
 */
interface Sweep {
  complete: boolean
  answered: Set<string>
}

/**
 * Paints every bot's list from the copy this device kept, before any bot is asked: the sidebar's pins
 * and the Canvas list's tiles draw at once, with a host that is away, slow or never answering.
 *
 * Records and no pages, since a list draws records. `loaded` is left alone — it says a sweep answered,
 * and a painted row is a copy rather than an answer. Only a bot whose list the store has never held is
 * painted, so an answer that already landed stands and a sweep's answer still replaces a bot's rows
 * whole; a bot that doesn't answer keeps the rows painted for it. A device that already holds every
 * list reads none of them, which is what keeps this one IndexedDB read in front of a sweep.
 */
async function paintKeptLists() {
  // The rule the sweep resolves bots by, so a bot on one server and profile is read once.
  const profiles = await hostTargets(await listEnabledProfiles())
  const unpainted = profiles.filter((profile) => !Object.hasOwn(store.get().lists, profile.id))
  if (!unpainted.length) return
  const kept = await Promise.all(unpainted.map((profile) => cachedList(profile)))
  const state = store.get()
  const lists = { ...state.lists }
  unpainted.forEach((profile, at) => {
    // A sweep that answered while the copy was read is the newer of the two, and an empty copy is
    // nothing to paint: a bot's list the store does not hold yet is what says it has no rows.
    if (Object.hasOwn(lists, profile.id) || !kept[at].length) return
    lists[profile.id] = kept[at]
  })
  if (!equal(lists, state.lists)) store.set({ ...state, lists })
}

/**
 * The canvases this device is drawing for a bot: the rows it lists and the canvas on screen. What a
 * sweep's answer is checked against, since a canvas no answer names can only be called gone where
 * something of it was here to be named. Read when the sweep asks rather than when an answer lands:
 * a canvas opened while an answer is out is no part of what that answer failed to name.
 */
function drawnBy(profileId: string) {
  const state = store.get()
  return [...(state.lists[profileId] ?? []), ...Object.values(state.details)].filter(
    (canvas) => canvas.profileId === profileId,
  )
}

/**
 * Reads every bot's list. A sweep one bot couldn't answer is no evidence about a canvas it didn't
 * name, which is what `botHolding` needs before it calls one gone, and what an edit screen needs
 * before it says its bot is away.
 */
async function readAll(): Promise<Sweep> {
  // Bots on one server and profile share one list, and the first of them keeps it.
  const profiles = await hostTargets(await listEnabledProfiles())
  // What this device draws for each bot, read before a single list is asked for: an answer is
  // judged against the ask that made it, so a canvas that lands while it is out — a canvas just
  // made, opened at once — is no part of what an older answer failed to name.
  const drawing = new Map(profiles.map((profile) => [profile.id, drawnBy(profile.id)]))
  const lists: Record<string, Canvas[]> = {}
  const unsupported = { ...store.get().unsupported }
  const answered = new Set<string>()
  // A canvas this device was drawing that a bot's answer leaves out: it went somewhere else, which
  // is dropped through the same rule a 404 runs once this sweep's lists are in the store. One entry
  // per canvas, since a canvas is one row even where it is both listed and on screen.
  const vanished = new Map<string, { profile: Profile; id: string }>()
  // The canvases a bot named: an id called gone before that a bot still lists is one it holds, so
  // the answer is newer evidence than the sweep that called it gone.
  const namedIds = new Set<string>()
  let complete = true
  await Promise.all(
    profiles.map(async (profile) => {
      try {
        // Asked fresh rather than through the remembered list: a host that answered and refused is a
        // different sentence from one that didn't answer, and the remembered view flattens the two.
        const features = await getPluginFeatures(profile)
        answered.add(profile.id)
        if (!features.includes("canvas")) {
          unsupported[profile.id] = "This bot's plugin can't hold canvases yet."
          lists[profile.id] = []
          return
        }
        delete unsupported[profile.id]
        const rows = (await listCanvases(profile)).map((raw) => toCanvas(raw, profile.id))
        // A bot that answered with canvases is the whole of what it holds, so a canvas this device
        // was drawing that it doesn't name was deleted somewhere else. A plugin from before canvases
        // never gets here: its empty list is a bot that can't hold them, not one that has none.
        const named = new Set(rows.map((row) => row.id))
        for (const canvas of drawing.get(profile.id) ?? [])
          if (!named.has(canvas.id) && !vanished.has(canvas.id))
            vanished.set(canvas.id, { profile, id: canvas.id })
        for (const id of named) namedIds.add(id)
        lists[profile.id] = rows
        keepList(profile, rows)
        void syncCanvasWidgetCatalog(profile, rows)
        // A canvas whose documents moved since this device swept it is swept again. The rows are the
        // device's own, so this is the one thing a listing does about them.
        void sweepMoved(profile, rows).catch(quietly("Reading a canvas's documents"))
      } catch (failure) {
        // A bot that couldn't answer keeps the list it last gave rather than looking empty, and says
        // so: an empty list is a bot with no canvases, which is a different thing to tell a reader.
        complete = false
        unsupported[profile.id] = hostAnswered(failure) ? failure.message : AWAY_BOT
        lists[profile.id] = store.get().lists[profile.id] ?? (await cachedList(profile))
      }
    }),
  )
  const state = store.get()
  // The two records the gone rule owns, and nothing else: `revived` is folded over them, so the
  // spread below can't carry an older copy of any field back over this answer.
  let live: GoneMarks = { missing: state.missing, rechecked: state.rechecked }
  // The canvases a bot named: an id called gone before that a bot still lists is one it holds, so
  // the answer is newer evidence than the sweep that called it gone.
  for (const id of namedIds) live = revived(live, id)
  if (
    !state.loaded ||
    !equal(state.lists, lists) ||
    !equal(state.unsupported, unsupported) ||
    !equal(state.missing, live.missing) ||
    !equal(state.rechecked, live.rechecked)
  ) {
    store.set({ ...state, lists, unsupported, ...live, loaded: true })
  }
  // Said after the lists land, so a screen drawing the canvas reads the same answer that called it
  // gone: the row, the kept copy and the queued writes go together, as they do for a 404. The store
  // is told before `dropCanvas` awaits anything, so the sweep's own answer is already in when it
  // returns and only the copy's removal lands after it.
  for (const gone of vanished.values())
    void dropCanvas(gone.profile, gone.id, "elsewhere").catch(
      quietly("Forgetting a canvas another device deleted"),
    )
  return { complete, answered }
}

/**
 * Sweeps the canvases whose documents the host says moved, by a device that already holds them: a data
 * write moves neither a canvas's own clock nor its version, so the record's `docs_at` is the one thing
 * that says a canvas which is not on screen has changed. A canvas this device has never swept is not
 * one of them — it is swept when it is first opened, since a listing is no reason to read 5000 rows.
 *
 * Fired and not awaited: a listing is a read of names, and a sweep of one canvas is a whole canvas.
 */
async function sweepMoved(profile: Profile, rows: CanvasRecord[]) {
  const marks = await sweepMarks(
    profile,
    rows.map((row) => row.id),
  )
  for (const row of rows) {
    const mark = marks.get(row.id)
    if (!mark || (mark.docsAt ?? 0) === (row.docsAt ?? 0)) continue
    void sweepCanvas(profile, row.id).catch(quietly("Sweeping a canvas's documents"))
  }
}

// One sweep at a time: the list's poll and a screen's own read would otherwise run the whole per-bot
// fan-out twice and race each other's answer into the store.
let listing: Promise<Sweep> | null = null

/** One sweep, joined to the one already out rather than run beside it. */
function sweep() {
  listing ??= readAll().finally(() => {
    listing = null
  })
  return listing
}

/**
 * Reads every bot's canvases, and answers whether every one of them answered. This is the one entry
 * point for the lists: it paints the copy this device kept first, so a screen's first read draws rows
 * at once with no bot asked, and sweeps after it. The list's poll is also the queue's: a bot that has
 * just answered is the one the writes kept for it are waiting on, so the kept writes go once the list
 * has been read (`canvas-outbox.ts`).
 */
export async function refreshCanvases() {
  // Painted before the sweep and never in its way: a copy that can't be read is no answer about any
  // bot, so the sweep goes out either way.
  await paintKeptLists().catch(quietly("Painting the canvases this device kept"))
  const complete = (await sweep()).complete
  await drainOutbox().catch(quietly("Sending a canvas's saved writes"))
  return complete
}

async function configOf(profileId: string): Promise<Profile> {
  const profile = await db.profiles.get(profileId)
  if (!profile) throw new Error("The bot holding this canvas is gone.")
  return profile
}

/**
 * The bot holding a canvas, as this device knows it. An id it has never seen is looked for by one
 * sweep, and a canvas no bot holds is remembered rather than looked for again — a stale link costs
 * one read rather than a fan-out on every tick. Only a sweep every bot answered says that, though: a
 * host that was away is no evidence the canvas is gone, and a canvas called gone stays gone until the
 * app is opened again.
 */
async function botHolding(id: string): Promise<string | null> {
  const known = profileOf(id)
  if (known) return known
  // A canvas this device read before names its bot in the copy it kept, so an open with the host away
  // finds the bot without a sweep that a host which isn't answering could never finish.
  const kept = await keptBot(id)
  if (kept) return kept
  // A canvas this device never read may still be one it holds the chat of: the chat names the canvas
  // and the bot that holds it, so a phone opening one from a notification finds the bot here rather
  // than by sweeping every bot — the sweep that used to call it gone before its own read was made.
  const chat = await db.conversations.where("canvasId").equals(id).first()
  if (chat?.profileId && (await db.profiles.get(chat.profileId))) return chat.profileId
  const complete = await refreshCanvases()
  const found = profileOf(id)
  if (found) return found
  // Only a sweep every bot answered can say no bot holds it. One that didn't is no evidence about a
  // canvas nobody has read: saying its bot isn't answering would put a list's failure in a page's
  // mouth, and the screen says "Loading…" until a read of the canvas itself settles it.
  if (complete) markGone(id)
  return null
}

/**
 * Whether a canvas may be read, and what a look at one already called gone begins. A canvas another
 * device deleted is remembered as the reason its row left, not as a lock on its address: the next
 * look at it asks once — the chat it was made in names its bot, so that is one read — and the look is
 * recorded as it begins, so a look that answers nothing (a bot that can't be reached) is still the
 * look. A canvas the reader deleted from its own options was never owed one, and `rechecked` says so
 * the same way. No reason a canvas went is read here, so no reason can widen the policy.
 */
function mayRead(id: string) {
  const state = store.get()
  if (!state.missing[id]) return true
  if (state.rechecked[id]) return false
  store.set({ ...state, rechecked: { ...state.rechecked, [id]: true } })
  return true
}

async function readInto(
  id: string,
  read: (profile: Profile, id: string) => Promise<Record<string, unknown> | null | undefined>,
) {
  if (!mayRead(id)) return
  const profileId = await botHolding(id)
  if (!profileId) return
  const profile = await configOf(profileId)
  // The host is asked and the copy is drawn while that answer is out, so the page is on screen at
  // once and reads its own rows with the host away — and the request is not held behind a
  // read of this device's own database. The answer is taken as a value either way, so a request that
  // fails while the copy is being read is no unhandled rejection.
  markReading(id, true)
  try {
    const answer = read(profile, id).then(
      (raw) => ({ raw, failure: undefined }),
      (failure: unknown) => ({ raw: undefined, failure }),
    )
    await drawCopy(profile, id)
    const { raw, failure } = await answer
    if (failure) {
      if (failure instanceof HermesError && failure.status === 404) {
        // A 404 says the canvas is not this host's and nothing about how it left: it drops the
        // canvas with no cause, so a stale link reads as gone rather than as another device's doing.
        await dropCanvas(profile, id)
        throw failure
      }
      // A host that answered and refused — an undo past the first version, a key it won't take — said
      // what it thinks of this request; only one that never landed leaves the canvas read-only.
      if (hostVerdict(failure) === "away") markAway(id)
      throw failure
    }
    // A host that answered and named no canvas still answered, so the away words go either way.
    if (raw) {
      const canvas = toCanvas(raw, profileId)
      put(profile, canvas)
      void sweepIfMoved(profile, id, canvas.docsAt).catch(quietly("Sweeping a canvas's documents"))
    } else clearAway(id)
  } finally {
    markReading(id, false)
  }
}

// One read in flight per canvas, and one more owed to whatever asked while it ran: a screen's poll,
// a turn's end and a change heard together cost one GET, and a change that lands mid-read still ends
// with a read that saw it — the same rule the list's sweep keeps below.
const inFlight = new Map<string, Promise<void>>()
const owed = new Set<string>()

/** Reads one canvas with the document its record points at, which is what its screen draws. */
export function refreshCanvas(id: string) {
  const running = inFlight.get(id)
  if (running) {
    owed.add(id)
    return running
  }
  const read = readInto(id, (profile, canvasId) => getCanvas(profile, canvasId)).finally(() => {
    inFlight.delete(id)
    if (owed.delete(id)) void refreshCanvas(id).catch(() => undefined)
  })
  inFlight.set(id, read)
  return read
}

/**
 * Reads a canvas through its bot's list, and never its page: the edit screen draws no document, so a
 * title, a version and the chat are all it needs, and a page can be 256 KB. A sweep every bot
 * answered is what lets a canvas no list names be called gone — one where its bot didn't answer is
 * what the header's away words are.
 */
async function readRecord(id: string) {
  if (!mayRead(id)) return
  // A sweep is this canvas's own read only while nothing here names its bot: one whose bot is known
  // is read by its own GET, which marks that read itself. A sweep of every list is no read of one
  // canvas, so a bot whose list is slow must not put a mark in this screen's head for it.
  const mine = !profileOf(id)
  if (mine) markReading(id, true)
  try {
    const { complete, answered } = await sweep()
    const profileId = profileOf(id)
    if (!profileId) {
      // A canvas no list names is gone only when every bot answered: a bot that was away is no
      // evidence about a canvas it didn't name.
      if (complete) markGone(id)
      else markAway(id)
      return
    }
    if (answered.has(profileId)) clearAway(id)
    else markAway(id)
  } finally {
    if (mine) markReading(id, false)
  }
}

/**
 * Undo: the host restores the version before the one drawn, copying it forward as a new version
 * (ADR 0177), and answers the canvas as it now is, which replaces what the screen draws. A canvas
 * with nothing kept under its version, or with a build working on it, is refused with a 409 and
 * nothing is drawn differently.
 */
export async function undoCanvas(id: string) {
  return readInto(id, (profile, canvasId) => undoCanvasOnHost(profile, canvasId))
}

/**
 * What the Gallery holds for an installed canvas, from the index the host keeps: refused quietly
 * where the bot is away, since nothing on screen asked for it.
 */
export async function checkGalleryUpdate(
  id: string,
  signal: AbortSignal,
): Promise<CanvasUpdateCheck> {
  const { value } = await withHost(
    id,
    (bot) => checkCanvasUpdate(bot, id, signal),
    CANVAS_UNREACHABLE,
    {
      quiet: true,
    },
  )
  return value
}

/**
 * Update an installed canvas from the Gallery: the host writes the store's newer page as the next
 * version and answers the canvas as it now is, which replaces what the screen draws, as a restore
 * does — so Undo takes the page back. Refused in the host's words while a build is working.
 */
export async function updateFromGallery(id: string) {
  return readInto(id, (profile, canvasId) => updateCanvasFromGallery(profile, canvasId))
}

/**
 * Whether a refused update says the store has nothing to offer any more — this canvas is already
 * that version, or the store no longer lists it — rather than something that may clear: a build
 * working, another device mid-press, a host that didn't answer. The plugin names both with a code,
 * so the screen reads the word rather than the sentence.
 */
export function updateClosed(failure: unknown) {
  return (
    failure instanceof HermesError &&
    (failure.code === "canvas_update_latest" || failure.code === "canvas_update_unlisted")
  )
}

/**
 * Approve the canvas's waiting build plan (G6): the host clears the wait, queues the approval turn
 * on the build's own session, and answers the build as it now is — which is folded over the copy
 * this device draws, so the lane takes the plan card away at once rather than at the host's next
 * change event. A canvas with no build open, and a build whose plan is not waiting, are refused in
 * the host's own words.
 */
export async function approveBuild(id: string) {
  return actOnBuild(id, (bot, canvasId) => approveCanvasBuildOnHost(bot, canvasId))
}

/**
 * Stop the canvas's build (G6): nothing is published and the draft is kept for the next request. The
 * host answers the build as it ended — stopped, which is no open build at all — so the copy it is
 * folded over keeps none, exactly as the host's next read answers it.
 */
export async function stopBuild(id: string) {
  return actOnBuild(id, (bot, canvasId) => stopCanvasBuildOnHost(bot, canvasId))
}

/**
 * One write on a canvas's open build, answered with the build as it now is and folded over the copy
 * this device draws. A build that is no longer open leaves the copy holding none; one still open is
 * taken as it was answered. The host's own refusal is thrown as every other canvas write throws it.
 */
async function actOnBuild(
  id: string,
  call: (bot: Profile, canvasId: string) => Promise<Record<string, unknown> | undefined>,
) {
  const { profile, value } = await withHost(id, (bot) => call(bot, id), CANVAS_UNREACHABLE)
  const build = (value ?? undefined) as CanvasBuild | undefined
  const state = store.get()
  const held = state.details[id]
  if (held) {
    const { build: _was, ...rest } = held
    const next = build && build.phase === "open" ? { ...rest, build } : rest
    store.set({ ...state, details: { ...state.details, [id]: next } })
    keepCanvas(profile, next)
  }
  return build
}

/**
 * The canvas's own record changed: its title, whether it is pinned to the sidebar, whether it is
 * archived out of the list. Kept on the host, so the shape of every device's list is the same one, and
 * the record the host answers is folded over the copy this device already draws — the host answers
 * the record and not the page, so the document on screen stays the one it had.
 *
 * `quiet` is the caller's: a caller that draws a refusal itself — the sidebar's mode beside the row
 * the press was made in — asks for it, and the host's words are thrown there rather than toasted as
 * well. Every other caller keeps today's toast.
 */
export async function updateCanvas(
  id: string,
  changes: CanvasChanges,
  { quiet = false }: { quiet?: boolean } = {},
) {
  const { profile, value } = await withHost(
    id,
    (bot) => updateCanvasOnHost(bot, id, changes),
    CANVAS_UNREACHABLE,
    { quiet },
  )
  if (!value) throw new Error("The host answered a change the app couldn't read.")
  const held = store.get().details[id]
  const record = toCanvas(value, profile.id)
  // A field the host holds nothing in — a picture or a mark its reader cleared — is no field on the
  // record it answers, and the copy this device draws still carries the old one. Folding alone would
  // leave it there until the next read, so a change that named the field empty takes it off.
  const folded = held ? { ...held, ...record } : record
  for (const cleared of ["image", "mark"] as const)
    if (changes[cleared] === "") delete folded[cleared]
  put(profile, folded)
  void syncCanvasWidgetConfig(id, {
    title: changes.title,
    refreshMinutes: changes.widget_refresh_minutes,
  })
}

/**
 * The canvas deleted on the host, so no device lists it again: its row leaves the list, the copy the
 * screen draws goes, and the id is remembered as gone rather than looked for — a stale link then says
 * the canvas is gone instead of fanning out for one no bot holds. The device's own copy goes with it,
 * which is what keeps a deleted canvas from being drawn offline after the next open.
 *
 * A host that answers 404 is no failure: the canvas is already gone, which is what the delete asked
 * for, so the row and the copy go the same way and nothing is said about it.
 */
export async function deleteCanvas(id: string) {
  // The plugin notes a canvas change inside its own delete, so the read that change sends can come
  // back 404 while this delete is still out. The canvas is called gone here, before the host is
  // asked and with nothing said about why, so that read is no first word on it: the reason that
  // arrives first is the one kept, and the reader's own delete says its own words.
  const before = store.get().missing[id]
  if (!before) markDeleted(id)
  let profile: Profile | undefined
  try {
    profile = (await withHost(id, (bot) => deleteCanvasOnHost(bot, id), CANVAS_UNREACHABLE)).profile
  } catch (failure) {
    if (!(failure instanceof HermesError && failure.status === 404)) {
      // The canvas is still the host's, so the mark this delete made goes with the failure, and its
      // next read keeps the copy again.
      if (!before) unmarkGone(id)
      throw failure
    }
  }
  if (!profile) {
    const profileId = await botHolding(id).catch(() => null)
    if (!profileId) return
    profile = await configOf(profileId).catch(() => undefined)
  }
  if (profile) await dropCanvas(profile, id)
}

/**
 * A page's write: one at a time per canvas, through the host's one route. The host stores (or
 * removes) the document and its answer is folded into this device's rows, so the page reads back what
 * the host kept rather than what it sent — including the host's own clock.
 *
 * A host that can't be reached is no refusal: the write is applied to the rows at once, marked
 * pending, and queued for the bot's return (`canvas-outbox.ts`), so a page's tick taken on a train is
 * read back now and delivered later (ADR 0149). A host that answered and refused is still the page's
 * own refusal, in the host's words, and is never queued — it said no, not "not now". A host that has
 * just failed a write is not asked again for fifteen seconds (`WRITE_COOLDOWN_MS`), so a tick inside
 * that window is kept without a round-trip and the reader is told once a window rather than on every
 * tick; a queue with no room left refuses the write instead of growing past the device's budget, and
 * leaves this device's copy as the host last answered it.
 *
 * One write at a time per canvas matters more now than it did: the host handles them in the order it
 * is asked, and two in flight could queue a remove before a put the host handled first. The queue is
 * the same canvas's writes, so it takes the same turn (`serialWrite`), and a page's write and a
 * queued one cannot overtake each other.
 */
export async function writeCanvasData(id: string, call: BridgeWriteCall) {
  return serialWrite(id, () => takeWrite(id, call))
}

/** The write itself: the host's answer where it can be reached, and a Pending write where it can't. */
async function takeWrite(id: string, call: BridgeWriteCall): Promise<unknown> {
  const profile = await hosting(id)
  if (!onlineNow()) {
    // No network at all: the host is not asked, and the write is kept where the page reads it back.
    markAway(id)
    const kept = await keepOnDevice(profile, id, call)
    tell.info(CANVAS_AWAY)
    return kept
  }
  // This canvas's host failed a write a moment ago: asking again inside the window is the same
  // round-trip and, at a page's pace, the same note on every tick, so the write is kept without
  // asking. The reader was told when the window opened.
  if (cooling(profile, id)) {
    markAway(id)
    return keepOnDevice(profile, id, call)
  }
  let value: unknown
  try {
    value = await sendWrite(profile, id, call)
  } catch (failure) {
    // A host that refused said what it thinks of this write: that is the page's own answer, in its
    // words, and it is also the host being there, so a window an earlier failure opened is spent. A
    // bot that isn't answering — a 5xx, a 429, a timeout — has said nothing, and the write is one this
    // device keeps for later, behind a window the next write inside it doesn't ask through.
    // `hostVerdict` is the one rule, here and in the queue.
    if (hostVerdict(failure) === "refused") {
      clearCooldown(profile, id)
      throw failure
    }
    markAway(id)
    const opened = startCooldown(profile, id)
    // Kept first, said second: a queue with no room refuses this write, and a note saying it was saved
    // would be a promise nothing is going to keep.
    const kept = await keepOnDevice(profile, id, call)
    if (opened) tell.info(CANVAS_AWAY)
    return kept
  }
  // An answer the bridge can't read applied nothing: the page's promise is refused rather than told a
  // write landed that this device holds no evidence of.
  if (!(await keepAnswer(profile, id, call, value)))
    throw new Error("The host answered a write the app couldn't read.")
  // The host has answered this document, so anything still queued for it is older and has nothing left
  // to say.
  await dropQueued(profile, id, call.collection, call.id)
  // A write the host answered is an answer: the words saying its bot is away go, as a read's would,
  // and nothing waits on a window for this canvas.
  clearAway(id)
  clearCooldown(profile, id)
  return value
}

/**
 * The write kept on this device, which is what the page's promise is answered with: the document as
 * this device now holds it — the page's own value, the clock this device stamped it with, and the
 * `pending` that says the host has not answered it. The queue row holds the call as the page made it,
 * so the bot is sent exactly what was written once it is back.
 *
 * The queue takes the write first, since it is what says whether the write can be kept at all: past the
 * queue's bound a write is refused with the page's own promise, and this device's copy stays the one the
 * host last answered — a Pending row for a write no drain will ever send would read back as saved.
 */
async function keepOnDevice(profile: Profile, id: string, call: BridgeWriteCall) {
  const at = Date.now()
  await enqueueWrite(profile, id, call)
  if (call.method === "remove") await forgetDoc(profile, id, call.collection, call.id)
  else
    await keepWrite(profile, id, {
      collection: call.collection,
      id: call.id,
      doc: call.doc,
      at,
      pending: true,
    })
  return call.method === "put"
    ? { collection: call.collection, id: call.id, doc: call.doc, at, pending: true }
    : { collection: call.collection, id: call.id, removed: true, pending: true }
}

/**
 * The canvases this device holds, read from the store alone, and the two lists placement makes of
 * them. The rule lives here rather than in each view: an archived canvas is folded out of `/canvas`'s
 * list, and it loses its sidebar row too — a reader who put a page away asked for neither.
 */
export function useCanvasStore() {
  const state = store.use()
  return useMemo(() => {
    const canvases = Object.values(state.lists)
      .flat()
      // What a reader pinned stands first, whatever its clock: a pin is the reader saying this one
      // matters more than what moved last. Inside each group the newest change leads.
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.at - a.at)
    return {
      canvases,
      /** What `/canvas` draws among the rest. */
      visible: canvases.filter((canvas) => canvas.archived !== true),
      /** What the sidebar gives a row of its own; archived wins over pinned. */
      pinned: canvases.filter((canvas) => canvas.pinned && canvas.archived !== true),
      archived: canvases.filter((canvas) => canvas.archived === true),
      loaded: state.loaded,
      unsupported: state.unsupported,
    }
  }, [state])
}

/** Every bot's canvases, newest first, kept fresh while a screen draws them. */
export function useCanvases() {
  const held = useCanvasStore()
  const profiles = useLiveQuery(listEnabledProfiles, [])
  // The one read of the lists paints this device's copy first and sweeps after it. It is asked here
  // rather than left to the poll, since a phone opened with no network still has rows to draw.
  useEffect(() => {
    void refreshCanvases().catch(quietly("Reading canvases"))
  }, [])
  // The plugin notes a `canvas` change on every write, so a connected stream is what keeps the list
  // fresh; the poll is the fallback for a host whose stream isn't up.
  const live = useAllLive(profiles)
  const changes = useAnyChange("canvas")
  usePoll(() => void refreshCanvases(), live ? SAFETY_MS : LIST_MS, [
    changes,
    profiles?.length,
    live,
  ])
  return held
}

/**
 * The pinned canvases, for a screen that isn't Canvas — the sidebar, on every route. It reads the
 * store and asks for a read of the lists on every mount and again whenever a canvas changes, so the
 * pins paint from this device's copy and then from the bot's answer. Canvas has no switch anywhere
 * (ADR 0199), so nothing takes a pin away — not even a store that has already loaded, since a
 * device that opened with its bot unreachable must read a pin again once it is back.
 */
export function usePinnedCanvases() {
  const { pinned } = useCanvasStore()
  const changes = useAnyChange("canvas")
  useEffect(() => {
    void refreshCanvases().catch(quietly("Reading canvases"))
  }, [changes])
  return pinned
}

/**
 * Whether the canvas's host is away, and an ask after each miss that comes before the screen's own
 * timer would (`canvasPaces`). It keeps `usePoll`'s rule: no ask while the page is hidden or the
 * device has no network, since the poll reads again the moment either comes back.
 */
function useMissesAway(misses: number, live: boolean, read: () => Promise<void>) {
  const latest = useRef(read)
  useEffect(() => {
    latest.current = read
  })
  useEffect(() => {
    if (misses <= 0) return
    const wait = readPace({ busy: false, misses, streamOpen: live }, canvasPaces(live))
    const timer = window.setTimeout(() => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return
      void latest.current().catch(quietly("Reading a canvas again after a miss"))
    }, wait)
    return () => window.clearTimeout(timer)
  }, [misses, live])
  return missesAway(misses, live)
}

/**
 * What both of a canvas's screens read of it from the store — whether no bot holds it, whether it
 * went because another device deleted it, and whether a read of it is out — so the two screens can
 * never disagree about any of them.
 */
function goneAndReading(state: CanvasState, id: string) {
  return {
    missing: Boolean(state.missing[id]),
    /** Whether it is gone because another device deleted it, which is what takes the reader out. */
    elsewhere: state.missing[id]?.elsewhere === true,
    /** A read for this canvas is out, which the head marks once it has been out a moment. */
    reading: state.reading[id] === true,
  }
}

/** One canvas, the document its record points at read and kept fresh while it is on screen. */
export function useCanvas(id: string) {
  const state = store.use()
  // A held copy is served only while it is at least as new as the record the lists hold: a sweep
  // that reports a version this device read before it landed is the newer of the two, and a copy
  // read earlier must not shadow it — a canvas whose first version just landed would otherwise
  // still read as one with nothing to draw, and its preview would replace its own address with the
  // edit screen's. No copy at all is the list's record, which is all a sweep has answered.
  const held = state.details[id]
  const listed = Object.values(state.lists)
    .flat()
    .find((row) => row.id === id)
  const canvas = held && (!listed || held.at >= listed.at) ? held : listed
  const profile = useLiveQuery(
    () => (canvas ? db.profiles.get(canvas.profileId) : undefined),
    [canvas?.profileId],
  )
  // The copy draws whether or not the host can be asked: the poll pauses on a device with no network,
  // and the page it holds is still what the screen opens on.
  useEffect(() => {
    if (profile) void drawCopy(profile, id).catch(quietly("Drawing a canvas's copy"))
  }, [profile, id])
  // Opening a canvas sweeps its documents: the page's list reads from the rows whatever the host says
  // later, so the read that fills them is the one its open asks for. A sweep that fails leaves the rows
  // the device already holds and nothing pruned (`canvas-sweep.ts`). The open is also one of the three
  // moments the queue is sent at: a bot answering this canvas is a bot that can take what was kept for
  // it while it was away.
  useEffect(() => {
    if (!profile) return
    void noteOpened(profile, id).catch(quietly("Noting a canvas's open"))
    void sweepShown(profile, id)
    void drainCanvas(profile, id).catch(quietly("Sending a canvas's saved writes"))
  }, [profile, id])
  // A change the host noted for this canvas's session is a write that may have landed after the pages a
  // running sweep already read, so one more is owed. The host's remove leaves no clock behind, so the
  // record's `docs_at` cannot say a document went: the change is what does. One with no session is this
  // device having missed what the server said, so anything may have moved, and one more is owed too.
  // A run of writes is one sweep, a moment after the last.
  const sessionId = canvas?.sessionId
  useEffect(() => {
    if (!profile) return
    const connection = connectionKey(profile)
    let due: number | undefined
    const stop = onChanges("canvas_docs", (key, session) => {
      if (key !== connection) return
      if (session && sessionId && session !== sessionId) return
      window.clearTimeout(due)
      due = window.setTimeout(() => void sweepShown(profile, id, true), DOCS_SETTLE_MS)
    })
    return () => {
      stop()
      window.clearTimeout(due)
    }
  }, [profile, id, sessionId])
  // Coming back to the app is the other moment the rows may be behind: whatever moved while the
  // device slept was heard by no stream, and removes leave nothing a record shows.
  usePoll(() => void (profile && sweepShown(profile, id, true)), false, [profile, id], {
    immediate: false,
  })
  const live = useLive(profile)
  const changes = useChanges("canvas", profile)
  usePoll(() => void refreshCanvas(id).catch(() => undefined), canvasPaces(live).idleMs, [
    id,
    changes,
    live,
  ])
  const away = useMissesAway(state.misses[id] ?? 0, live, () => refreshCanvas(id))
  /** Reads the canvas and sweeps its documents now, for a reader who asked. */
  const sync = useCallback(() => {
    void refreshCanvas(id).catch(() => undefined)
    if (profile) void sweepShown(profile, id, true)
  }, [profile, id])
  return {
    canvas,
    /** The bot holding it, read here so neither screen reads the same profile a second time. */
    profile,
    ...goneAndReading(state, id),
    /** What is drawn is this device's copy and nothing can be saved (`missesAway` says when). */
    away,
    loaded: state.loaded || Boolean(canvas),
    sync,
  }
}

/**
 * One canvas's record — its title, version, chat and bot — kept fresh by the list's sweep and never
 * by reading the page: the edit screen draws no document, so the read that keeps its version right
 * is the sweep every list already runs, and the document is read only for a screen that draws it
 * (`useCanvas`).
 */
export function useCanvasRecord(id: string) {
  const state = store.use()
  const listed = Object.values(state.lists)
    .flat()
    .find((row) => row.id === id)
  // A record this device kept answers before a sweep has landed: it is the row a list answers, kept
  // without the page it was kept with.
  const kept = useLiveQuery(async () => {
    if (listed) return undefined
    for (const profile of await listEnabledProfiles()) {
      const row = (await cachedList(profile)).find((one) => one.id === id)
      if (row) return row
    }
    return undefined
  }, [id, listed?.id])
  const canvas = listed ?? kept
  const profile = useLiveQuery(
    () => (canvas ? db.profiles.get(canvas.profileId) : undefined),
    [canvas?.profileId],
  )
  const live = useLive(profile)
  const changes = useChanges("canvas", profile)
  usePoll(() => void readRecord(id).catch(() => undefined), canvasPaces(live).idleMs, [
    id,
    changes,
    live,
  ])
  const away = useMissesAway(state.misses[id] ?? 0, live, () => readRecord(id))
  return {
    canvas,
    /** The bot holding it, read here so neither screen reads the same profile a second time. */
    profile,
    ...goneAndReading(state, id),
    /** What is drawn is this device's record and nothing can be saved (`missesAway` says when). */
    away,
    loaded: state.loaded || Boolean(canvas),
  }
}

/**
 * The builds of one canvas, newest first, kept fresh while a screen draws it (G10).
 *
 * A build is the lane's row: the request it took, the summary it ended on, its check flag and the
 * version it published. A canvas made before builds has none and `enabled` is false there: its lane
 * draws its own chat instead, exactly as it did before builds existed.
 */
export function useCanvasBuilds(id: string, bot: Profile | undefined, enabled: boolean) {
  const [rows, setRows] = useState<CanvasLaneRow[]>([])
  const live = useLive(bot)
  const changes = useChanges("canvas", bot)
  usePoll(
    (signal) => {
      if (!enabled || !bot) return
      void getCanvasBuilds(serverConfig(bot), id, signal)
        .then((raw) => setRows(raw.flatMap((one) => buildRowOf(one) ?? [])))
        .catch(quietly("Reading a canvas's builds"))
    },
    live ? SAFETY_MS : LIST_MS,
    [id, enabled, bot?.id, changes, live],
    { active: enabled && Boolean(bot) },
  )
  useEffect(() => {
    // A canvas whose requests stop being builds — another bot's row under the same id, or a canvas
    // that never had them — must not keep the last canvas's rows on screen.
    if (!enabled) setRows([])
  }, [enabled, id])
  return rows
}

/** The bot holding a canvas and the connection to call it with, or the refusal a page hears. */
async function hosting(id: string) {
  const profileId = await botHolding(id)
  if (!profileId) throw new Error("There is no such canvas.")
  return configOf(profileId)
}

/**
 * The host's answer to anything a page asked it for, and the bot it came from, or the refusal the
 * page's promise gets.
 *
 * One rule for reaching the bot, so a data write, a read, a tool call and a grant all fail the
 * same way: with no network at all the call is refused without asking, and a request that never
 * landed leaves the canvas unreachable. A host that answered keeps its own words — that is the
 * page's own answer, and the bridge reads a consent hold off it — and is never toasted as the bot
 * being away. `hostVerdict` is the judgement: only `away` is no answer, so a read answered with a
 * 5xx still says what the host said rather than calling the bot gone. The bot comes back with the
 * answer because some answers are kept against it: a write leaves a copy to keep, a grant a row.
 *
 * `quiet` is the caller's, and only a caller that draws the refusal itself asks for it: the away
 * branch throws the same words either way, and only the toast is left off.
 */
async function withHost<T>(
  id: string,
  task: (profile: Profile) => Promise<T>,
  refusal: string,
  { quiet = false }: { quiet?: boolean } = {},
): Promise<{ profile: Profile; value: T }> {
  if (!onlineNow()) refuse(refusal, { quiet })
  const profile = await hosting(id)
  const value = await withBot(profile, task, refusal, { quiet, onAway: () => markAway(id) })
  return { profile, value }
}

/**
 * `withHost`'s rule for a call that names its bot rather than a canvas — an import, whose canvas
 * doesn't exist yet: refused without asking with no network, refused in `refusal`'s words where the
 * request never landed, and the host's own words wherever it answered.
 */
async function withBot<T>(
  profile: Profile,
  task: (profile: Profile) => Promise<T>,
  refusal: string,
  { quiet = false, onAway }: { quiet?: boolean; onAway?: () => void } = {},
): Promise<T> {
  if (!onlineNow()) refuse(refusal, { quiet })
  try {
    return await task(profile)
  } catch (failure) {
    if (hostVerdict(failure) !== "away") throw failure
    onAway?.()
    refuse(refusal, { cause: failure, quiet })
  }
}

/**
 * How long a declared tool is given. The host runs the call on its own MCP client with a 30 s budget
 * (`plugin/mcp_call.py`'s `TIMEOUT`), so a phone that gave up sooner would report a call that landed
 * as unreachable, and the header would say the bot was away.
 */
const TOOL_TIMEOUT_MS = 45_000

/** One of the host's four free reads, straight to its route. */
export async function callCanvasRead(
  id: string,
  shape: CanvasReadShape,
  args: Record<string, unknown>,
) {
  const answer = await withHost(
    id,
    (profile) => callCanvas(profile, id, shape, args),
    CANVAS_UNREACHABLE,
  )
  return answer.value
}

/** A declared tool the page called, as `write` so two calls on one server are taken one at a time. */
export async function callCanvasTool(id: string, call: BridgeToolCall) {
  const answer = await withHost(
    id,
    (profile) =>
      callCanvas(profile, id, call.tool, call.args, { write: true, timeout: TOOL_TIMEOUT_MS }),
    CANVAS_UNREACHABLE,
  )
  return answer.value
}

/**
 * What a query sends the host: the spec and no document — the page's own ask, which is what makes the
 * host's one statement the thing that filters, sorts and pages. The number the page's reply names the
 * call by is the bridge's, and stays here.
 */
function queryArgs(call: BridgeQueryCall) {
  return {
    collection: call.collection,
    where: call.where,
    order: call.order,
    limit: call.limit,
    offset: call.offset,
  }
}

/**
 * A page's query of one collection, answered by its host — the one data read that goes there.
 *
 * A phone's copy is there to be read offline, not to be filtered: five thousand rows searched by a
 * page is why the host keeps one statement for it (`canvas_docs.query`). With the bot away there is
 * nothing to answer it, so the refusal is the one every host read gives (`CANVAS_UNREACHABLE`), and a
 * page that wants rows without it asks `page` of what the device holds.
 */
export async function callCanvasQuery(id: string, call: BridgeQueryCall) {
  const answer = await withHost(
    id,
    (profile) => callCanvas(profile, id, "data.query", queryArgs(call)),
    CANVAS_UNREACHABLE,
  )
  return answer.value
}

/** Whatever a page asked its host for: a free read, a query of its own data, or a tool it may call. */
export function callCanvasCall(id: string, call: BridgeHostCall) {
  if (call.method === "read") return callCanvasRead(id, call.shape, call.args)
  if (call.method === "query") return callCanvasQuery(id, call)
  return callCanvasTool(id, call)
}

/**
 * The reader's answer about one declared tool, kept on the host. The host answers the row it wrote
 * and the canvas's answers after it, and those replace the copy the options draw. An answer that
 * carries no list this device can read moves nothing: a row stamped with this device's clock would
 * outrank every answer the host gives afterwards, since the merge keeps the later clock.
 */
export async function grantCanvasTool(id: string, tool: string, allow: boolean) {
  const { profile, value } = await withHost(
    id,
    (bot) => grantCanvasToolOnHost(bot, id, tool, allow),
    CANVAS_UNREACHABLE,
  )
  const answer = value as Record<string, unknown> | undefined
  const state = store.get()
  const held = state.details[id]
  if (!held) return answer
  const answered = grantsOf(answer?.grants)
  if (!answered) return answer
  // Merged, not replaced: an answer that named only this tool still leaves the rest as they were,
  // and the clock keeps the newer of two answers to the same tool.
  const grants = mergeGrants(held.grants, answered)
  const next = { ...held, grants }
  store.set({ ...state, details: { ...state.details, [id]: next } })
  keepCanvas(profile, next)
  return answer
}

/**
 * A canvas from a prompt and the files staged with it: the app mints the chat the canvas will be
 * built in and saves each file under the session that chat names (`gots-<chat id>`, the pair the
 * host itself uses), because the first turn can only carry files already on the host — and the
 * session a file belongs under is named by a chat that has to exist first (ADR 0131).
 *
 * The saving is the house's own (`uploadAttachments`), so a start takes the files a chat takes: a
 * photo the model reads inline needs no save, a document with no part has no other road and its
 * refusal is fatal in the same sentence a send's is, and `uploads` is the host's own answer about
 * whether it has an attachments route at all.
 *
 * The prompt stays the reader's own words: the host titles a canvas, and the chat that carries it,
 * from them, so the markers naming the saved files ride only the run body. The record the host
 * answers is the canvas the screen opens — a plugin older than the chat id mints its own chat, and
 * its record is the one that exists.
 *
 * Where the host advertises `canvas_builds` the start says so, and this canvas's requests are builds
 * on their own sessions (ADR 0170): each one is queued on the plugin, which hands it to the canvas's
 * open build or opens one, and the lane draws that build's session while it works. A host that
 * advertises nothing keeps the one-session path, where the canvas's own session writes versions.
 */
export async function startCanvas(
  profile: Profile,
  prompt: string,
  {
    choice,
    attachments,
    uploads,
  }: { choice?: ModelChoice; attachments?: Attachment[]; uploads?: boolean } = {},
) {
  const chatId = randomId()
  const session = `gots-${chatId}`
  // A start runs whatever its caller asked for, but only while the composer's picker is offered:
  // off, the run names nothing and Hermes runs the model it is configured with, so a screen cannot
  // smuggle a pick past a switch the reader turned off (ADR 0193).
  const pick = choice && composerModelPickerShown(await getSettings()) ? choice : undefined
  const saved = await uploadAttachments(
    serverConfig(profile),
    session,
    attachments ?? [],
    Boolean(uploads),
  )
  const files: CanvasFile[] = saved.flatMap((one) =>
    one.path ? [{ name: one.name, type: one.type, size: one.size, path: one.path }] : [],
  )
  const body = runRequest(profile, {
    messages: [{ role: "user", content: await wireContent(prompt, saved) }],
    ...(pick ? { model: pick.model, provider: pick.provider } : {}),
  })
  // Asked before anything is written, so a host that can't hold a build spends nothing on one.
  const builds = await hasPluginFeature(serverConfig(profile), "canvas_builds")
  const raw = await createCanvas(profile, {
    prompt,
    profileId: profile.id,
    body,
    start: { chatId, files },
    ...(builds ? { builds: true } : {}),
  })
  if (!raw) throw new AppWords("The bot didn't make the canvas.")
  const canvas = toCanvas(raw, profile.id)
  put(profile, canvas)
  return canvas
}

/** The largest canvas file an import takes: one request body, as an attachment's is. */
export const IMPORT_MAX_BYTES = MAX_FILE_BYTES

/**
 * What a canvas's data weighs, read for the Export sheet before the reader picks. Quiet, since the
 * sheet says it couldn't read it in its own line.
 */
export async function exportSummary(id: string): Promise<CanvasExportSummary> {
  const answer = await withHost(id, (bot) => canvasExportSummary(bot, id), CANVAS_UNREACHABLE, {
    quiet: true,
  })
  return answer.value
}

/**
 * A canvas as one file (`canvas_transfer.py`), handed to the reader as a download: the page they
 * see, its memory and tests, and its data only where they asked for it — the host's bytes as they
 * came, named from the canvas's title.
 */
export async function exportCanvasFile(id: string, title: string, data: boolean) {
  const { value } = await withHost(
    id,
    (bot) => exportCanvasOnHost(bot, id, data),
    CANVAS_UNREACHABLE,
  )
  const name = fileName(title)
  saveBlob(value, name)
  return name
}

/**
 * A canvas read from a file the reader picked and made on one bot: the host checks the whole file
 * and makes a foreign canvas at version 1 (ADR 0178), or refuses it in words. A file too big for the
 * host to read is refused here first, with the same number, rather than sent to be refused there.
 */
export async function importCanvasFile(profile: Profile, file: File) {
  if (file.size > IMPORT_MAX_BYTES)
    throw new AppWords(
      `A canvas file can be at most ${formatBytes(IMPORT_MAX_BYTES)}; this one is ${formatBytes(file.size)}.`,
    )
  let pkg: unknown
  try {
    pkg = JSON.parse(await file.text())
  } catch {
    throw new AppWords("This file isn't a Gots canvas.")
  }
  const { canvas, unmetTools } = await withBot(
    profile,
    (bot) => importCanvasOnHost(serverConfig(bot), bot.id, pkg),
    CANVAS_UNREACHABLE,
  )
  if (!canvas) throw new AppWords("The bot didn't make the canvas.")
  const made = toCanvas(canvas, profile.id)
  put(profile, made)
  return { canvas: made, unmetTools }
}

export function readGallery(profile: Profile, signal: AbortSignal): Promise<GalleryEntry[]> {
  return listGallery(serverConfig(profile), signal)
}

/** The host fetches the canvas at the commit the store's index pins and checks its hash (ADR 0180). */
export async function installFromGallery(profile: Profile, slug: string) {
  const canvas = await withBot(
    profile,
    (bot) => installGalleryCanvas(serverConfig(bot), bot.id, slug),
    CANVAS_UNREACHABLE,
  )
  if (!canvas) throw new AppWords("The bot didn't make the canvas.")
  const made = toCanvas(canvas, profile.id)
  put(profile, made)
  return made
}
