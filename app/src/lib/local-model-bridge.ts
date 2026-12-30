/**
 * What the model card asks of the device: which model it recommends and holds, starting a download,
 * deleting one and choosing which one the Bubble uses. The live bridge is the Capacitor plugin on the
 * phone and the shell's own commands in the Mac app (`desktop-dictation.ts`).
 */
import { Capacitor, registerPlugin } from "@capacitor/core"

import type { CleanupMode, LocalModelId, LocalModelsState, SmartEngineId } from "@/lib/local-model"
import { isDesktop } from "@/lib/desktop"
import { desktopModelBridge, setDesktopSmartEngine } from "@/lib/desktop-dictation"
import { isNative } from "@/lib/platform"

const PLUGIN = "LocalStt"

interface LocalSttPlugin {
  state(): Promise<LocalModelsState>
  download(options: { model: LocalModelId }): Promise<void>
  remove(options: { model: LocalModelId }): Promise<void>
  select(options: { model: LocalModelId }): Promise<void>
  setCleanup(options: { mode: CleanupMode }): Promise<void>
  setSmartEngine(options: { engine: SmartEngineId }): Promise<void>
  transcribe(options: { wav: string }): Promise<{ text: string }>
  clean(options: { text: string }): Promise<{ text: string; smart?: boolean }>
}

export const LocalStt = registerPlugin<LocalSttPlugin>(PLUGIN)

export interface LocalModelBridge {
  available: () => boolean
  state: () => Promise<LocalModelsState | undefined>
  download: (model: LocalModelId) => Promise<void>
  remove: (model: LocalModelId) => Promise<void>
  select: (model: LocalModelId) => Promise<void>
  setCleanup: (mode: CleanupMode) => Promise<void>
  /** Turns one base64 16 kHz mono WAV piece into words on the phone. */
  transcribe: (wav: string) => Promise<{ text: string }>
  /** Tidies a finished local take's words on the phone: Smart when chosen and ready, else as heard. */
  clean: (text: string) => Promise<{ text: string; smart?: boolean }>
}

export function localModelAvailable() {
  return isNative() && Capacitor.isPluginAvailable(PLUGIN)
}

/**
 * Mirrors Developer's Smart model to the phone or the Mac app, which keep each engine's file in a
 * folder of its own: Smart then reads as downloaded or not for the engine now behind it.
 */
export async function setDeviceSmartEngine(engine: SmartEngineId) {
  if (isDesktop()) return setDesktopSmartEngine(engine)
  if (!localModelAvailable()) return
  await LocalStt.setSmartEngine({ engine }).catch((error: unknown) =>
    console.debug("[gots] setting the Smart model", error),
  )
}

const phoneLocalModelBridge: LocalModelBridge = {
  available: localModelAvailable,
  state: async () => {
    if (!localModelAvailable()) return
    try {
      return await LocalStt.state()
    } catch (error) {
      console.debug("[gots] reading the transcription models", error)
      return
    }
  },
  download: (model) => LocalStt.download({ model }),
  remove: (model) => LocalStt.remove({ model }),
  select: (model) => LocalStt.select({ model }),
  setCleanup: (mode) => LocalStt.setCleanup({ mode }),
  transcribe: (wav) => LocalStt.transcribe({ wav }),
  clean: (text) => LocalStt.clean({ text }),
}

const device = () => (isDesktop() ? desktopModelBridge : phoneLocalModelBridge)

/** The device's own models: the Mac app's shell, or the phone's plugin, asked at each call. */
export const liveLocalModelBridge: LocalModelBridge = {
  available: () => device().available(),
  state: () => device().state(),
  download: (model) => device().download(model),
  remove: (model) => device().remove(model),
  select: (model) => device().select(model),
  setCleanup: (mode) => device().setCleanup(mode),
  transcribe: (wav) => device().transcribe(wav),
  clean: (text) => device().clean(text),
}
