/**
 * A bot's meetings as its host holds them (`meetings.py`), read field by field, and the shapes the
 * Meetings place draws: a written-up meeting with its topics and moments, a meeting still on its
 * way, the words for when it happened, and its notes as Markdown. Import-free but for its siblings,
 * so a unit test reads it.
 */
import { DAY_MS, daysBefore, startOfDay } from "./days.ts"
import { stampSeconds } from "./meeting-text.ts"
import { dateWords, timeWords } from "./format.ts"

export type HostStage = "uploading" | "transcribing" | "writing" | "ready"

/** One bullet of the notes; `cites` are the seconds it rests on, empty when it has no source. */
export interface NoteItem {
  text: string
  cites: number[]
  /** A to-do's owner, as the meeting named them; empty where nobody was named. */
  owner?: string
}

export interface HostTopic {
  title: string
  start: number
  end: number
  summary: string
  quote?: { text: string; at: number }
}

export interface HostNotes {
  summary: string
  keyPoints: NoteItem[]
  decisions: NoteItem[]
  actionItems: NoteItem[]
  openQuestions: NoteItem[]
  topics: HostTopic[]
}

export interface ChatLine {
  id: string
  from: "user" | "bot"
  text: string
  cites: number[]
}

export interface HostMeeting {
  id: string
  title: string
  projectId: string
  /** `audio` for a recording, `transcript` for one the app sent as text. */
  kind: "audio" | "transcript"
  stage: HostStage
  parts: number
  partsStored: number
  partsDone: number
  /** What stopped it, in the host's words; it waits for Try again while set. */
  error: string
  /** Seconds, once it's transcribed. */
  duration: number
  createdAt: number
  updatedAt: number
  /** The action items marked done, by their place in the notes. */
  doneItems: number[]
  /** Whether the host kept the recording to play back. */
  audio: boolean
  /** Only on a meeting read on its own. */
  transcript?: { at: number; text: string }[]
  notes?: HostNotes | null
  chat?: ChatLine[]
}

/** What the host says when it gives no owner. */
export const NO_OWNER = "Owner not stated"

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "")
const num = (v: unknown, or = 0) => (typeof v === "number" && Number.isFinite(v) ? v : or)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const obj = (v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined

/** A cited time: the host's stamp (`12:04`) or a second. */
function citeOf(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v) && v >= 0) return Math.floor(v)
  if (typeof v === "string") return stampSeconds(v)
  return undefined
}

const citesOf = (v: unknown) =>
  list(v)
    .map(citeOf)
    .filter((at): at is number => at !== undefined)

function itemOf(v: unknown, owned: boolean): NoteItem | undefined {
  const raw = obj(v)
  const t = text(raw?.text)
  if (!raw || !t) return undefined
  const owner = text(raw.owner)
  return {
    text: t,
    cites: citesOf(raw.cites),
    ...(owned ? { owner: owner === NO_OWNER ? "" : owner } : {}),
  }
}

const itemsOf = (v: unknown, owned = false) =>
  list(v)
    .map((x) => itemOf(x, owned))
    .filter((x): x is NoteItem => !!x)

function topicOf(v: unknown): HostTopic | undefined {
  const raw = obj(v)
  const title = text(raw?.title)
  if (!raw || !title || typeof raw.start !== "number") return undefined
  const quote = obj(raw.quote)
  const said = text(quote?.text)
  return {
    title,
    start: Math.max(0, raw.start),
    end: Math.max(raw.start, num(raw.end, raw.start)),
    summary: text(raw.summary),
    ...(said ? { quote: { text: said, at: num(quote?.at, raw.start) } } : {}),
  }
}

export function notesOf(v: unknown): HostNotes | null {
  const raw = obj(v)
  if (!raw) return null
  return {
    summary: text(raw.summary),
    keyPoints: itemsOf(raw.key_points),
    decisions: itemsOf(raw.decisions),
    actionItems: itemsOf(raw.action_items, true),
    openQuestions: itemsOf(raw.open_questions),
    topics: list(raw.topics)
      .map(topicOf)
      .filter((x): x is HostTopic => !!x)
      .sort((a, b) => a.start - b.start),
  }
}

const STAGES: HostStage[] = ["uploading", "transcribing", "writing", "ready"]

/** One meeting row as the host sent it, or undefined when it can't be read. */
export function meetingOf(v: unknown): HostMeeting | undefined {
  const raw = obj(v)
  const id = text(raw?.id)
  if (!raw || !id) return undefined
  const stage = STAGES.includes(raw.stage as HostStage) ? (raw.stage as HostStage) : "uploading"
  const meeting: HostMeeting = {
    id,
    title: text(raw.title) || "Meeting",
    projectId: text(raw.project_id),
    kind: raw.kind === "transcript" ? "transcript" : "audio",
    stage,
    parts: num(raw.parts),
    partsStored: num(raw.parts_stored),
    partsDone: num(raw.parts_done),
    error: text(raw.error),
    duration: num(raw.duration),
    createdAt: num(raw.created_at),
    updatedAt: num(raw.updated_at),
    doneItems: list(raw.done_items).filter((n): n is number => typeof n === "number"),
    audio: raw.audio === true,
  }
  if (Array.isArray(raw.transcript))
    meeting.transcript = list(raw.transcript)
      .map((line) => obj(line))
      .filter((line): line is Record<string, unknown> => !!line && !!text(line.text))
      .map((line) => ({ at: num(line.at), text: text(line.text) }))
  if ("notes" in raw) meeting.notes = notesOf(raw.notes)
  if (Array.isArray(raw.chat))
    meeting.chat = list(raw.chat)
      .map((line) => obj(line))
      .filter((line): line is Record<string, unknown> => !!line)
      .map((line, i) => ({
        id: text(line.id) || `c${i}`,
        from: line.from === "user" ? ("user" as const) : ("bot" as const),
        text: text(line.text),
        cites: citesOf(line.cites),
      }))
  return meeting
}

/** The host's list: its meetings, and why it can't transcribe audio, when it can't. */
export function meetingsOf(body: unknown): { meetings: HostMeeting[]; unavailable: string } {
  const raw = obj(body)
  return {
    meetings: list(raw?.meetings)
      .map(meetingOf)
      .filter((m): m is HostMeeting => !!m),
    unavailable: text(raw?.unavailable),
  }
}

/** The meeting inside a `{ meeting }` answer. */
export const oneMeeting = (body: unknown) => meetingOf(obj(body)?.meeting)

/** Whether it's done and written up. A failed step keeps its stage, with the error set. */
export const isReady = (m: HostMeeting) => m.stage === "ready" && !m.error

/** Whether the host is still writing the answer to the last question. */
export const isAsking = (m: HostMeeting) => m.chat?.at(-1)?.from === "user"

// --- what the place draws ---------------------------------------------------------------------

export type MomentKind = "decision" | "todo" | "open"

export interface PlanMoment {
  k: MomentKind
  t: string
  /** The first second it was said, or -1 when the host found no source for it. */
  at: number
  owner?: string
  /** A to-do's place in the notes' action items, which a done mark names. */
  item?: number
}

export interface PlanTopic {
  t: string
  s: number
  e: number
  summary: string
  quote: string
  lines: [number, string][]
}

/** A topic's span runs to the next one's start, and the last one to the meeting's end. */
export function topicsOf(m: HostMeeting): PlanTopic[] {
  const lines = m.transcript ?? []
  const end = Math.max(m.duration, lines.at(-1)?.at ?? 0) + 1
  const found = m.notes?.topics ?? []
  const spans: Omit<PlanTopic, "lines">[] = found.length
    ? found.map((tp, i) => ({
        t: tp.title,
        s: i === 0 ? 0 : tp.start,
        e: found[i + 1]?.start ?? Math.max(end, tp.end + 1),
        summary: tp.summary,
        quote: tp.quote?.text ?? "",
      }))
    : [{ t: "The whole meeting", s: 0, e: end, summary: "", quote: "" }]
  return spans.map((tp) => ({
    ...tp,
    lines: lines
      .filter((line) => line.at >= tp.s && line.at < tp.e)
      .map((line) => [line.at, line.text] as [number, string]),
  }))
}

const firstCite = (item: NoteItem) => (item.cites.length ? Math.min(...item.cites) : -1)

/** Every decision, to-do and open question, each at the first second it was said. */
export function momentsOf(m: HostMeeting): PlanMoment[] {
  const n = m.notes
  if (!n) return []
  return [
    ...n.decisions.map((x) => ({ k: "decision" as const, t: x.text, at: firstCite(x) })),
    ...n.actionItems.map((x, item) => ({
      k: "todo" as const,
      t: x.text,
      at: firstCite(x),
      owner: x.owner ?? "",
      item,
    })),
    ...n.openQuestions.map((x) => ({ k: "open" as const, t: x.text, at: firstCite(x) })),
  ]
}

export type Group = "week" | "last" | "earlier"

/** The Monday a day's week starts on. */
const weekStart = (at: number) => {
  const day = startOfDay(at)
  const back = (new Date(day).getDay() + 6) % 7
  return day - back * DAY_MS
}

/** This week, last week or earlier, by calendar weeks that start on Monday. */
export function groupOf(at: number, now: number): Group {
  const weeks = Math.round((weekStart(now) - weekStart(at)) / (7 * DAY_MS))
  return weeks <= 0 ? "week" : weeks === 1 ? "last" : "earlier"
}

/** A clock in the device's own style: 16:05, or 4:05 PM. */
const clockOf = (at: number) => timeWords(at, undefined, { hour: "numeric", minute: "2-digit" })

/** "Today at 16:00", "Yesterday at 9:15", "Friday at 11:00", "Dec 2 at 14:00". */
export function dayWords(at: number, now: number) {
  const days = daysBefore(at, now)
  const day =
    days === 0
      ? "Today"
      : days === 1
        ? "Yesterday"
        : days < 7
          ? dateWords(at, undefined, { weekday: "long" })
          : dateWords(at, undefined, {
              month: "short",
              day: "numeric",
              ...(new Date(at).getFullYear() === new Date(now).getFullYear()
                ? {}
                : { year: "numeric" }),
            })
  return `${day} at ${clockOf(at)}`
}

export type WorkStage = "upload" | "transcribe" | "write"

/** Where a meeting on its way stands, as the in-progress card and its page draw it. */
export interface PlanWork {
  stage: WorkStage
  /** The part being transcribed, from 1. */
  part: number
  parts: number
  failed: boolean
  /** Whether it starts from audio, with three steps, rather than a transcript's two. */
  audio: boolean
}

export function workOf(m: HostMeeting): PlanWork {
  const audio = m.kind === "audio"
  const stage: WorkStage =
    m.stage === "uploading" ? "upload" : m.stage === "transcribing" ? "transcribe" : "write"
  const parts = Math.max(1, m.parts)
  return {
    stage,
    part: Math.min(parts, m.partsDone + 1),
    parts,
    failed: !!m.error,
    audio,
  }
}

/** The step on the card: 0 upload, 1 transcribe, 2 write for a recording; a transcript has two. */
/** The host's steps for a meeting, as the card and the page name them. */
export const stepNames = (audio: boolean) =>
  audio ? ["Upload", "Transcribe", "Write"] : ["Transcript", "Write"]

export const stepAt = (w: PlanWork) =>
  w.stage === "upload" ? 0 : w.stage === "transcribe" ? 1 : w.audio ? 2 : 1

/** How full the step it is on reads. */
export function stepFill(w: PlanWork, uploaded = 0) {
  if (w.stage === "transcribe") return Math.max(0, w.part - 1) / w.parts
  if (w.stage === "upload") return uploaded
  return 0.35
}

/** The card's one line on where it stands. */
export function workLine(w: PlanWork, bot: string, uploaded?: number) {
  if (w.failed)
    return w.stage === "transcribe"
      ? "Stopped while transcribing"
      : w.stage === "write"
        ? "Stopped while writing it up"
        : "Stopped while uploading"
  if (w.stage === "upload")
    return uploaded !== undefined ? `Uploading · ${Math.round(uploaded * 100)}%` : "Uploading"
  if (w.stage === "transcribe") return `Transcribing · ${w.part} of ${w.parts}`
  return `${bot} is writing it up`
}

/** A cite as the host writes one, `04:05` (not the app's `4:05`), so copied notes read like its own. */
function stampOf(total: number) {
  const s = Math.max(0, Math.floor(total))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const pad = (n: number) => String(n).padStart(2, "0")
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`
}

const bullet = (item: NoteItem) => {
  const owner = item.owner ? ` (${item.owner})` : ""
  const at = item.cites.length ? ` [${item.cites.map(stampOf).join(", ")}]` : ""
  return `- ${item.text}${owner}${at}`
}

/** The notes as Markdown, for Copy notes. */
export function notesMarkdown(m: HostMeeting) {
  const n = m.notes
  if (!n) return `# ${m.title}\n`
  const out = [`# ${m.title}`, "", n.summary]
  const section = (name: string, items: NoteItem[]) => {
    if (!items.length) return
    out.push("", `## ${name}`, ...items.map(bullet))
  }
  if (n.topics.length) {
    out.push("", "## Topics")
    for (const tp of n.topics)
      out.push(`- **${tp.title}** [${stampOf(tp.start)}] ${tp.summary}`.trim())
  }
  section("Decided", n.decisions)
  section("To do", n.actionItems)
  section("Left open", n.openQuestions)
  return `${out.join("\n").trim()}\n`
}
