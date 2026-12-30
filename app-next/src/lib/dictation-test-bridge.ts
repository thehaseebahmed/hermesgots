/**
 * What Developer's Dictation test asks of the device: which models are here, each named by itself
 * whatever dictation uses, and one sample through one of them. The phone's Capacitor plugin and the
 * Mac app's shell answer the same calls, and none of them changes what this device dictates with.
 */
import { desktopInvoke, isDesktop } from "@/lib/desktop"
import type { HearerId, TestReply } from "@/lib/dictation-test"
import type { LocalModelsState, SmartEngineId } from "@/lib/local-model"
import { LocalStt as DictationPlugin, liveLocalModelBridge } from "@/lib/local-model-bridge"

/** A model by its own id: a Smart engine whether or not Smart is on it. */
export type TestModelId = HearerId | `smart:${SmartEngineId}`

interface TestPlugin {
  download(options: { model: TestModelId }): Promise<void>
  remove(options: { model: TestModelId }): Promise<void>
  testClean(options: { engine: SmartEngineId; text: string }): Promise<TestReply>
  testHear(options: { model: HearerId; wav: string }): Promise<TestReply>
  testDone(): Promise<void>
}

// One plugin answers both, and Capacitor registers a name once.
const LocalStt = DictationPlugin as unknown as TestPlugin

export interface DictationTestBridge {
  available: () => boolean
  state: () => Promise<LocalModelsState | undefined>
  download: (model: TestModelId) => Promise<void>
  /** Deletes a model, or stops its download. */
  remove: (model: TestModelId) => Promise<void>
  clean: (engine: SmartEngineId, text: string) => Promise<TestReply>
  /** `wav` is base64 of a 16 kHz mono WAV no longer than one piece. */
  hear: (model: HearerId, wav: string) => Promise<TestReply>
  /** Lets go of the models only the test had in memory. */
  done: () => Promise<void>
}

export const liveDictationTestBridge: DictationTestBridge = {
  available: () => liveLocalModelBridge.available(),
  state: () => liveLocalModelBridge.state(),
  download: (model) =>
    isDesktop() ? desktopInvoke("dictation_download", { model }) : LocalStt.download({ model }),
  remove: (model) =>
    isDesktop() ? desktopInvoke("dictation_remove", { model }) : LocalStt.remove({ model }),
  clean: (engine, text) =>
    isDesktop()
      ? desktopInvoke("dictation_test_clean", { engine, text })
      : LocalStt.testClean({ engine, text }),
  hear: (model, wav) =>
    isDesktop()
      ? desktopInvoke("dictation_test_hear", { model, wav })
      : LocalStt.testHear({ model, wav }),
  done: () => (isDesktop() ? desktopInvoke("dictation_test_done") : LocalStt.testDone()),
}
