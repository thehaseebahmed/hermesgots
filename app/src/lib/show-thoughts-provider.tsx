/**
 * The switch read once for the app, rather than once per message (ADR 0206): a thread can hold
 * hundreds of rows, and a live query in each of them would re-render every one the moment the
 * settings row answered — including in the middle of a reply's typing, which is paced on its own
 * renders. `undefined` while the row has not answered, which a thread draws as hidden.
 */
import { useLiveQuery } from "dexie-react-hooks"
import type { ReactNode } from "react"

import { getSettings } from "@/lib/db"
import { ShowThoughts } from "@/lib/show-thoughts"

export function ShowThoughtsProvider({ children }: { children: ReactNode }) {
  const shown = useLiveQuery(async () => (await getSettings()).showThoughts, [])
  return <ShowThoughts.Provider value={shown}>{children}</ShowThoughts.Provider>
}
