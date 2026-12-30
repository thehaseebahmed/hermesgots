/** Seeing or completing the coach is this device's own choice, independent of all bots and host configuration. */
import { db, writeSetting } from "@/lib/db"
export const readAIDictationSetup = async () =>
  (await db.settings.get("ai-dictation-setup"))?.value === true
export const rememberAIDictationSetup = () => writeSetting("ai-dictation-setup", true)
