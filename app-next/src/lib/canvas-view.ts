/**
 * The host's canvases in the shapes the Canvas screens draw (`components/canvas-data.ts`): a
 * record as a card or a page's header, its open build as the changes say it, and its builds as the
 * versions to go back to. Nothing here reads the wire; `lib/canvas-host.ts` did that.
 */
import { hueOf, type BuildView, type CanvasView, type Phase } from "@/components/canvas-data"
import type { HostBuild, HostCanvas, HostLaneRow } from "@/lib/canvas-host"
import { dateWords } from "./format.ts"

const WORKING: readonly Phase[] = ["planning", "waiting", "building", "checking", "publishing"]

/** A build still under way, waiting on its plan's OK included. */
export const isWorking = (b: HostBuild | undefined): b is HostBuild & { phase: Phase } =>
  Boolean(b && (WORKING as readonly string[]).includes(b.phase))

/** How long ago something changed, as a card says it. */
export function ageWords(at: number, now: number) {
  if (!at) return ""
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 1) return "Just now"
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  if (days === 1) return "Yesterday"
  if (days < 7) return `${days} days ago`
  return dateWords(at, undefined, { month: "short", day: "numeric" })
}

/** How long a working build has been in its step, once that is a minute or more. */
function stepAge(since: number | undefined, now: number) {
  if (!since) return ""
  const minutes = Math.floor((now - since) / 60_000)
  return minutes < 1 ? "" : `${minutes} min`
}

/** A request that asks for a widget, so the steps say Drawing the widget. */
const WIDGET_ASK = /\bwidget\b/i

/** The open build as the changes draw it, or none where nothing is under way. */
export function buildView(b: HostBuild | undefined): BuildView | undefined {
  if (!isWorking(b)) return undefined
  const ask = b.requests.at(-1)
  return {
    phase: b.phase,
    ...(b.plan ? { plan: b.plan } : {}),
    ...(ask ? { ask } : {}),
    ...(ask && WIDGET_ASK.test(ask) ? { widget: true } : {}),
  }
}

/**
 * A record as the cards and the header draw it. The board size is the widget's own default here;
 * the board keeps its own per tile.
 */
export function canvasView(c: HostCanvas, bot: string, now: number): CanvasView {
  const build = buildView(c.build)
  const w = c.widget
  return {
    id: c.id,
    bot,
    title: c.title,
    ...(c.mark ? { mark: c.mark } : {}),
    hue: hueOf(c.id),
    version: c.version,
    // A tick or a routine's new rows are as much an update to its reader as a new version.
    age: ageWords(Math.max(c.at, c.docsAt), now),
    ...(c.pinned ? { pinned: true } : {}),
    ...(c.archived ? { archived: true } : {}),
    ...(c.foreign ? { foreign: true } : {}),
    widget: w
      ? {
          sizes: w.sizes,
          size: w.defaultSize,
          refresh: w.refreshMinutes,
        }
      : null,
    ...(build ? { build } : {}),
  }
}

/** What a published build's line says: its summary, what was asked, or the version it went back to. */
function versionLine(row: HostLaneRow) {
  if (row.restoredFrom !== undefined) return `Back to v${row.restoredFrom}`
  if (row.updatedTo) return `Updated from the Gallery`
  return row.summary || row.requests.at(-1) || "A change"
}

/** One row of a canvas's History: a build, the version it made or how it ended, and its run. */
export interface HistoryRow {
  id: string
  kind: "working" | "version" | "failed" | "stopped"
  /** The version it made, or the one its row brings back. */
  version?: number
  /** Its line: what it made, or what was asked. */
  line: string
  /** Under the line: when, Live, the phase it is in, or why it made no version. */
  sub: string
  /** The build's own session on the host, where its run can be read. */
  session?: string
  live?: boolean
  /** The phase a working build is in. */
  phase?: Phase
  /** What was asked, every request the build took. */
  asks: string[]
}

/**
 * A canvas's History, newest first: the build working now, then every build the host still lists —
 * the version each published, or how it ended without one — and the versions the host keeps with no
 * build behind them, by their number alone.
 */
export function historyOf(
  rows: HostLaneRow[],
  build: HostBuild | undefined,
  keptFrom: number,
  now: number,
  current: number,
): HistoryRow[] {
  const out: HistoryRow[] = []
  if (isWorking(build))
    out.push({
      id: build.id,
      kind: "working",
      line: build.requests.at(-1) || "A change",
      sub:
        build.phase === "waiting"
          ? "Waiting for your OK"
          : [build.activity ?? "Working", stepAge(build.since, now)].filter(Boolean).join(" · "),
      phase: build.phase,
      asks: build.requests,
      ...(build.session ? { session: build.session } : {}),
    })
  const seen = new Set<number>()
  for (const r of [...rows].sort((a, b) => b.at - a.at)) {
    if (isWorking(r as HostBuild) || (build && r.id === build.id)) continue
    const session = r.session ? { session: r.session } : {}
    if (r.phase === "published" && typeof r.version === "number") {
      if (r.version < keptFrom || seen.has(r.version)) continue
      seen.add(r.version)
      const live = r.version === current
      out.push({
        id: r.id,
        kind: "version",
        version: r.version,
        line: versionLine(r),
        sub: [ageWords(r.at, now), live ? "Live" : undefined].filter(Boolean).join(" · "),
        asks: r.requests,
        ...(live ? { live: true } : {}),
        ...session,
      })
    } else if (r.phase === "failed" || r.phase === "stopped") {
      const why = r.phase === "failed" ? r.summary || r.activity : undefined
      out.push({
        id: r.id,
        kind: r.phase,
        line: r.requests.at(-1) || "A change",
        sub: [
          r.phase === "failed" ? (why ? `Not changed · ${why}` : "Not changed") : "Stopped",
          ageWords(r.at, now),
        ].join(" · "),
        asks: r.requests,
        ...session,
      })
    }
  }
  // A host that doesn't say which it keeps (no kept_from) gets no guesses.
  if (keptFrom > 0)
    for (let v = current; v >= keptFrom; v -= 1)
      if (!seen.has(v)) {
        // In among the built ones by its number, so the list still reads newest first.
        const before = out.findIndex((row) => row.version !== undefined && row.version < v)
        out.splice(before < 0 ? out.length : before, 0, {
          id: `kept-${v}`,
          kind: "version",
          version: v,
          line: "A kept version",
          sub: v === current ? "Live" : "",
          asks: [],
          ...(v === current ? { live: true } : {}),
        })
      }
  return out
}
