/**
 * A file handed to the reader as a download, from bytes this page already holds. The object URL is
 * let go of on the next task: the click has started the download by then, and holding the bytes
 * longer only keeps them in memory.
 */
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
