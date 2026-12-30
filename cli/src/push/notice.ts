/**
 * What a notification says and which switch silences it: the CLI's copy of the plugin's one table
 * (`plugin/notice.py`), cut to the kinds this host can have news of. The words, the categories and
 * the bounds are the plugin's, since the app (`app-next/src/lib/push-kinds.ts`), its service worker
 * and the registry read the same ones.
 */

export interface Kind {
  name: string
  /** The category of the session it is about, when that session is a chat's. */
  category: string
  /** The category when that session is a project's, where it differs from the chat's. */
  code?: string
  words: string
  /** What it is about, when nothing named it. */
  untitled?: string
  /** About a chat's session, so that chat's mute silences it too. */
  session: boolean
  /** The moments a bot waits on the reader: the phone's charm draws these. */
  charm?: "question" | "approval"
}

export const KINDS: readonly Kind[] = [
  {
    name: "approval",
    category: "chat_input",
    code: "code_input",
    words: "Waiting for your approval",
    session: true,
    charm: "approval",
  },
  {
    name: "question",
    category: "chat_input",
    code: "code_input",
    words: "You have a question waiting",
    session: true,
    charm: "question",
  },
  {
    name: "plan",
    category: "code_input",
    words: "The plan is ready for your review",
    session: true,
    charm: "approval",
  },
  {
    name: "run_done",
    category: "chat_run_done",
    code: "code_run_done",
    words: "You have a new reply",
    session: true,
  },
  {
    name: "run_failed",
    category: "chat_run_failed",
    code: "code_run_failed",
    words: "The run stopped with an error",
    session: true,
  },
  {
    name: "routine_failed",
    category: "routine_failed",
    words: "The last run failed",
    untitled: "A routine",
    session: false,
  },
]

export type KindName =
  "approval" | "question" | "plan" | "run_done" | "run_failed" | "routine_failed"

export const KINDS_BY_NAME: ReadonlyMap<string, Kind> = new Map(
  KINDS.map((kind) => [kind.name, kind]),
)

/** Every category a device may ask for, in the plugin's order, so a Hermes host and this one agree. */
export const CATEGORIES = [
  "chat_input",
  "chat_run_failed",
  "chat_run_done",
  "room_input",
  "code_input",
  "code_run_failed",
  "code_run_done",
  "code_setup_failed",
  "routine_failed",
  "routine_message",
  "research_input",
  "research_done",
  "research_failed",
  "meeting_done",
  "meeting_failed",
] as const

/** What a device that never said which it wants gets: what pushed before there were more. */
export const LEGACY_CATEGORIES: readonly string[] = ["chat_input", "code_input"]

export function categoryOf(kind: Kind, project: boolean): string {
  return project ? (kind.code ?? kind.category) : kind.category
}

/** The categories a device asked for, without unknown ones; undefined where it didn't say. */
export function cleanCategories(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  return CATEGORIES.filter((category) => value.includes(category))
}

/** Whether a list a device sent (or none, an older app's) asks for this category. */
export function wantsCategory(
  categories: readonly string[] | undefined,
  category: string,
): boolean {
  return (categories ?? LEGACY_CATEGORIES).includes(category)
}

/** A body's bound: the registry cuts a detail's body here too. */
export const BODY_MAX = 200
/** An approval's own bound, the longest body sent: the command is what the reader judges. */
export const APPROVAL_MAX = 800
/** A title's bound. */
export const TITLE_MAX = 80

function cut(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text
}

/** Text at its bound, cut where a line ends, so a command keeps every line it says whole. */
function cutLines(text: string, limit: number): string {
  if (text.length <= limit) return text
  let whole = text.slice(0, limit - 1).trimEnd()
  const line = whole.lastIndexOf("\n")
  if (line > 0) whole = whole.slice(0, line).trimEnd()
  return `${whole}…`
}

export function oneLine(text: string): string {
  return text.split(/\s+/).filter(Boolean).join(" ")
}

/** Text as a body carries it: one line, then cut. */
export function flatten(text: string, limit = BODY_MAX): string {
  return cut(oneLine(text), limit)
}

function commandLines(command: string): string | undefined {
  const lines = command
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
  const joined = lines
    .join("\n")
    .replace(/\n(?:[ \t]*\n){2,}/g, "\n\n")
    .replace(/^\n+|\n+$/g, "")
  return joined || undefined
}

/** An approval's body: the description's sentence, then the command on its own lines. */
export function approvalBody(description?: unknown, command?: unknown): string | undefined {
  const said =
    typeof description === "string" && description.trim() ? oneLine(description) : undefined
  const script = typeof command === "string" ? commandLines(command) : undefined
  const parts = [said, script].filter((part): part is string => Boolean(part))
  return parts.length ? cutLines(parts.join("\n\n"), APPROVAL_MAX) : undefined
}

/** A question's body: its own words, and only them. */
export function questionBody(question?: unknown): string | undefined {
  return typeof question === "string" && question.trim() ? flatten(question) : undefined
}

/** What a reply's notice says: its last paragraph, flattened and cut. */
export function paragraphOf(text?: unknown): string | undefined {
  if (typeof text !== "string") return undefined
  const paragraphs = text.split(/\n[ \t]*\n/).filter((part) => part.trim())
  return paragraphs.length ? flatten(paragraphs[paragraphs.length - 1]) : undefined
}

/** A title as a notice carries it. */
export function shortTitle(text?: unknown): string | undefined {
  return typeof text === "string" ? flatten(text, TITLE_MAX) || undefined : undefined
}
