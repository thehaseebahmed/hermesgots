/**
 * Saving bytes to this device: in the Android app the system's own save picker asks where the file
 * goes (through the `SaveFile` plugin MainActivity registers), and on the web the browser downloads
 * it through its anchor click. Answers whether the file was written: a reader who cancels the
 * Android picker saved nothing, while the browser's own download has no answer to wait for.
 */
import { Capacitor, registerPlugin } from "@capacitor/core"

import { saveBlob } from "./canvas-file.ts"
import { isNative } from "./platform.ts"

interface SaveFileBridge {
  save(options: {
    name: string
    type: string
    dataBase64?: string
    url?: string
  }): Promise<{ saved?: boolean }>
}

const SAVE_FILE_PLUGIN = "SaveFile"
const SaveFile = registerPlugin<SaveFileBridge>(SAVE_FILE_PLUGIN)

/** Whether the Android app's own save picker is in this build. */
export const hasSavePicker = () => isNative() && Capacitor.isPluginAvailable(SAVE_FILE_PLUGIN)

/** The bytes behind a blob, as the base64 string the Android bridge carries. */
async function bytesBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/**
 * Saves a blob to this device under its own name. Answers true when the file was written, false
 * when the reader cancelled the Android save picker. The web click has no answer, so it answers
 * true.
 */
export async function saveToDevice(blob: Blob, name: string): Promise<boolean> {
  if (!hasSavePicker()) {
    saveBlob(blob, name)
    return true
  }
  const answer = await SaveFile.save({
    name,
    type: blob.type || "application/octet-stream",
    dataBase64: await bytesBase64(blob),
  })
  return Boolean(answer?.saved)
}

/**
 * Saves a host file the Android app streams itself: the plugin copies the address's bytes into the
 * file the reader picks, so no bytes cross the bridge. Answers whether the file was written.
 */
export async function saveUrlToDevice(url: string, name: string, type: string): Promise<boolean> {
  const answer = await SaveFile.save({
    name,
    type: type || "application/octet-stream",
    url,
  })
  return Boolean(answer?.saved)
}
