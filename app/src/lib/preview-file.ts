/**
 * What the Previewer shows of a file, worked out once: how it is drawn, the line under its name, and
 * how far an edit of a note has moved from what the host holds. Import-free but for the pure
 * `media-kind.ts` and `attachment-caps.ts`, so `scripts/test-preview-file.mjs` runs it as a rule.
 */
import { formatBytes } from "./attachment-caps.ts"
import { drawnCell, mediaKind } from "./media-kind.ts"

/** How the panel draws a file: what a browser shows itself, a note, a page, a diagram, or a download. */
export type PreviewView = "image" | "video" | "audio" | "note" | "page" | "diagram" | "file"

/** One file the Previewer can step to. */
export interface PreviewFile {
  /** Unique among the files it opens beside. */
  key: string
  name: string
  type?: string
  /**
   * How the panel draws it, where its name cannot say so: a diagram a reply drew is no file the host
   * serves, and `Diagram` is a name that would otherwise read as a download.
   */
  view?: PreviewView
  size?: number
  /** Who sent or made it: You, or the bot's name. */
  from?: string
  /** The line under its name where a place says it its own way: “Edited today”. */
  line?: string
  /** When it was sent or last written, in ms. */
  at?: number
  /** The folder it sits in on the host, as the reader knows it. */
  where?: string
  /** Where the bytes are read from: a URL the host signed, or a blob of this device's. */
  src?: string
  /** A note's markdown or a page's markup, once read. */
  text?: string
  /** A diagram, drawn: the svg the reply already had drawn, under an id of its own. */
  svg?: string
  /** A page's folder, signed, so its own files load beside it. */
  folder?: string
  /** A picture's own size, where the place it came from knows it. */
  width?: number
  height?: number
  /** Reading it: signing its URL or fetching its words. */
  loading?: boolean
  /** Why it couldn't be read, in the app's words. */
  failed?: string
}

/** How the panel draws a file. A photo or clip a browser can't draw or play is a download. */
export function previewView(type: string | undefined, name: string): PreviewView {
  const cell = drawnCell(type, name)
  return cell === "file" ? "file" : mediaKind(type, name)
}

/** How the panel draws this file: what it says it is, or what its name says it is. */
export const viewOf = (file: Pick<PreviewFile, "type" | "name" | "view">): PreviewView =>
  file.view ?? previewView(file.type, file.name)

/** Whether the panel has to read the file's words, not just point an element at its address. */
export const readsText = (view: PreviewView) => view === "note" || view === "page"

/**
 * The most of a note drawn as markdown. Past it a parse holds the screen for seconds, so the words
 * are drawn as the text they are: still readable, still a download.
 */
export const NOTE_DRAWN_MAX = 300_000

/**
 * The line under a file's name: where it sits, its shape and its size, each at most once, joined
 * with “ - ”. A place that says it its own way (`line`) still replaces the whole line.
 */
export function previewSub(
  file: Pick<PreviewFile, "where" | "width" | "height" | "size" | "line">,
  shape?: string,
): string {
  if (file.line) return file.line
  const look = shape ?? (file.width && file.height ? shapeOf(file.width, file.height) : "")
  return [
    file.where ?? "",
    look,
    file.size !== undefined ? formatBytes(file.size) : "",
  ]
    .filter(Boolean)
    .join(" - ")
}

/**
 * How many lines an edit changed: on the longer side, the lines that aren't in the longest run of
 * lines the two texts keep in common. Enough to say “2 lines changed”, not a diff. A note too long to
 * compare line by line counts the stretch between the first and the last change.
 */
export function changedLines(before: string, after: string): number {
  if (before === after) return 0
  const a = before.split("\n")
  const b = after.split("\n")
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++
  const x = a.slice(head, a.length - tail)
  const y = b.slice(head, b.length - tail)
  const longer = Math.max(x.length, y.length, 1)
  if (x.length * y.length > 4_000_000) return longer
  // The longest common run of lines, one row at a time.
  let row = new Array<number>(y.length + 1).fill(0)
  for (const line of x) {
    const next = new Array<number>(y.length + 1).fill(0)
    for (let j = 0; j < y.length; j++)
      next[j + 1] = line === y[j] ? row[j] + 1 : Math.max(row[j + 1], next[j])
    row = next
  }
  return Math.max(longer - row[y.length], 1)
}

/** “1 line changed”, “3 lines changed”. */
export const changedWords = (lines: number) => `${lines} ${lines === 1 ? "line" : "lines"} changed`

/** A picture's shape as the panel lists it: 2048 × 1365. */
export const shapeOf = (width: number, height: number) => `${width} × ${height}`

/** The most of a note or a page read in: the media route's cap for a file it hands over whole. */
export const TEXT_MAX_BYTES = 25 * 1024 * 1024

/** The next file to step to, or undefined at either end. */
export function stepTo(index: number, count: number, by: -1 | 1): number | undefined {
  const next = index + by
  return next >= 0 && next < count ? next : undefined
}
