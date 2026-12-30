import { STT_PAGE } from "@/lib/general-settings"
import { SPEECH_MODEL, STT_SETTINGS } from "@/lib/speech-host"

/** First-run offers and Settings replays have different dismissal semantics. */
export type HostGuideEntry = "settings-guides" | "host-stt-enable" | "host-stt-advanced"

/** The same host capabilities gate first-time setup and voluntary replay. */
export function offersHostSttGuide(features?: readonly string[]) {
  return [STT_PAGE, SPEECH_MODEL, STT_SETTINGS].every((key) => features?.includes(key))
}
