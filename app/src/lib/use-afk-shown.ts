/**
 * Developer Settings' **AFK** switch, kept live for a screen: a press on the row reaches an open
 * project menu, Code's pills and a bot's pages the way the Charm's switch reaches its rows.
 *
 * The answer is `undefined` until the settings row has been read, so a caller can wait rather than
 * read an unread device as off — the first frame of a screen is not the device's answer, and a page
 * decided there would bounce the visit that had just arrived (`Gated` holds the same shape).
 */
import { useLiveQuery } from "dexie-react-hooks"

import { afkShown } from "@/lib/afk-mode"
import { getSettings } from "@/lib/db"

export function useAfkShown(): boolean | undefined {
  return useLiveQuery(async () => afkShown(await getSettings()), [])
}
