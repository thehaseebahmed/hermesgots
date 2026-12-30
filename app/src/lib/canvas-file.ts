/**
 * A canvas as a file (`canvas_transfer.py`): the name an export is saved under, how it is handed
 * to the reader, and the largest file an import sends.
 */

/** The suffix every canvas file carries, as `canvas_transfer.SUFFIX` writes it. */
export const CANVAS_SUFFIX = ".gots-canvas.json"

/** The host reads a file up to this size; a bigger one is refused here first. */
export const IMPORT_MAX_BYTES = 9 * 1024 * 1024

/** The name an export is saved under, from the canvas's title: the host can't name it. */
export function canvasFileName(title: string) {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "")
  return `${slug || "canvas"}${CANVAS_SUFFIX}`
}

/** Hands a file to the reader as a download. */
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
