/**
 * The Canvas list's pills, and what each keeps.
 *
 * The rule lives here rather than on the screen for the reason a chat list's does: a pill, the
 * sentence it says when it keeps nothing, and the tiles the list draws are one decision, and split
 * across a screen they drift. `useCanvasStore` orders the rows — pinned first, then the newest
 * change — so a list keeps that order whichever pill narrows it.
 */
import type { CanvasBuild, CanvasRecord } from "@/lib/canvases"
import { byName } from "./compare.ts"

/** The list's own address, which is also the key its pill is kept under (ADR 0193). */
export const CANVAS_PATH = "/canvas"

/** The screen that makes one, its list's item rather than a page of its own (ADR 0234). */
export const CANVAS_NEW_PATH = `${CANVAS_PATH}/new`

export type CanvasPill = "all" | "building" | "archived"

/** The pills, in the order the bar draws them. */
export const CANVAS_FILTERS: readonly { key: CanvasPill; label: string }[] = [
  { key: "all", label: "All" },
  { key: "building", label: "Building" },
  { key: "archived", label: "Archived" },
]

/** What the pills need of a canvas: no page yet, a build open, or put away. */
type Pilled = Pick<CanvasRecord, "version" | "archived"> & { build?: CanvasBuild }

/**
 * A canvas the host is working on: it has no page yet — the first version is what makes one — or a
 * build is open on the page it has.
 */
export const isBuilding = (canvas: Pilled) => canvas.version < 1 || Boolean(canvas.build)

/** Whether a pill keeps a canvas. Archived is its own list, so the other two leave it out. */
export function keepsCanvas(pill: CanvasPill, canvas: Pilled) {
  if (pill === "archived") return canvas.archived === true
  if (canvas.archived === true) return false
  return pill === "building" ? isBuilding(canvas) : true
}

/** What each pill says when it keeps nothing, in the app's voice. */
export const EMPTY_OF: Record<CanvasPill, string> = {
  all: "No canvases yet.",
  building: "Nothing is building.",
  archived: "No archived canvases.",
}

export const emptyOf = (pill: CanvasPill) => EMPTY_OF[pill]

/**
 * The list's order: by name, A to Z, compared as the app compares names everywhere a list runs by
 * them (`byName`: case-blind, digits as numbers). The store answers pinned first and then newest,
 * which is how a page's own list of what changed is read; the Canvas list is a shelf the reader
 * recognises by name, so the name is what orders it and the pin is a mark on its row rather than a
 * band above the rest (ADR 0234).
 */
export function inNameOrder<T extends { title: string }>(canvases: T[]): T[] {
  return [...canvases].sort((a, b) => byName(a.title, b.title))
}
