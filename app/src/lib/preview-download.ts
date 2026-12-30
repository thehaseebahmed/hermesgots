/**
 * Saving the Previewer's open file to this device under its own name. A picture, clip or recording
 * reads its signed address's bytes, which needs its host or a copy already on the device; a note,
 * page or diagram saves the words or drawing the panel already holds.
 */
import { READ_TIMEOUT_MS } from "./freshness.ts"
import { hasSavePicker, saveToDevice, saveUrlToDevice } from "./device-save.ts"
import type { PreviewFile } from "./preview-file.ts"
import { tell } from "./tell.ts"

/** Whether the header can save the open file: a URL to read, or words or a drawing already held. */
export function canDownload(file: PreviewFile): boolean {
  return file.src !== undefined || file.text !== undefined || file.svg !== undefined
}

/** Saves the open file to this device under its own name, from its URL, words or drawing. */
export async function saveFile(file: PreviewFile): Promise<void> {
  try {
    if (await savePreview(file)) tell(`Saved ${file.name}`, "success")
  } catch {
    tell.error(`Couldn’t download ${file.name}.`)
  }
}

/**
 * Hands the file to the device: a host file streams straight from its signed address to the Android
 * picker where the build has one, and otherwise the page reads the bytes and sends them itself.
 */
async function savePreview(file: PreviewFile): Promise<boolean> {
  if (file.src && file.text === undefined && file.svg === undefined) {
    if (hasSavePicker() && /^https?:\/\//i.test(file.src))
      return saveUrlToDevice(file.src, file.name, file.type ?? "application/octet-stream")
    return saveToDevice(await readHostFile(file.src), file.name)
  }
  const blob =
    file.svg !== undefined
      ? new Blob([file.svg], { type: "image/svg+xml" })
      : new Blob([file.text ?? ""], { type: file.type || "text/plain;charset=utf-8" })
  return saveToDevice(blob, file.name)
}

/** A host file's bytes from its signed address, bounded so a stalled host fails the save. */
async function readHostFile(src: string): Promise<Blob> {
  const answer = await fetch(src, {
    cache: "force-cache",
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  if (!answer.ok) throw new Error("The host refused the file.")
  return answer.blob()
}
