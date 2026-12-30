/**
 * The words a canvas's file says on the way out and on the way in (`canvas_transfer.py`): the name
 * an export is saved under, what its data weighs beside its switch, and what an import says of the
 * tools its page declares.
 * Import-free but for `attachment-caps.ts` and a type, so `scripts/test-canvas-transfer.mjs` runs it
 * as a pure rule.
 */
import { formatBytes } from "./attachment-caps.ts"
import type { CanvasExportSummary } from "@/lib/hermes"

/** The suffix every canvas file carries, as `canvas_transfer.SUFFIX` writes it. */
export const CANVAS_SUFFIX = ".gots-canvas.json"

/**
 * The name an export is saved under, from the canvas's title: the host can't name it, since its
 * CORS exposes no response header.
 */
export function fileName(title: string) {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "")
  return `${slug || "canvas"}${CANVAS_SUFFIX}`
}

/** What the data switch says under its title: how much there is, and whether a file could hold it. */
export function dataLine(summary: CanvasExportSummary | null | undefined) {
  if (summary === undefined) return "Checking…"
  if (summary === null) return "Couldn't read what it holds"
  if (summary.documents === 0) return "No data yet"
  const count = `${summary.documents} ${summary.documents === 1 ? "document" : "documents"}`
  const line = `${count} · ${formatBytes(summary.bytes)}`
  if (summary.maxDocs && summary.documents > summary.maxDocs) return `${line}, too many to import`
  return summary.maxBytes && summary.bytes > summary.maxBytes ? `${line}, too big to import` : line
}

/**
 * What an import says once its canvas is made: the declared tools this bot has no server for.
 * Nothing where every tool has one, or where the host couldn't say (`null`), since an import that
 * went well is no news.
 */
export function importNote(unmet: string[] | null) {
  if (!unmet?.length) return null
  return `This canvas asks for ${unmet.join(", ")}, which this bot has no server for.`
}
