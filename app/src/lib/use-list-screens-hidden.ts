/**
 * Whether this device hides the three list screens, kept live from the settings row —
 * `hidesListScreens`'s answer, `undefined` until the row has been read.
 */
import { useLiveQuery } from "dexie-react-hooks"

import { getSettings } from "@/lib/db"
import { hidesListScreens } from "@/lib/list-screens"

export function useListScreensHidden(): boolean | undefined {
  return useLiveQuery(async () => hidesListScreens(await getSettings()), [])
}
