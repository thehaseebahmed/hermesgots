/**
 * The reply typing animation read once for the app, rather than once per reply (ADR 0262): a thread
 * can hold hundreds of rows, and a live query in each would re-render every one the moment the
 * settings row answered — including in the middle of the pacing it is deciding, as ADR 0206 found for
 * thoughts. `undefined` while the row has not answered, which `useReveal` draws as typing, since that
 * is what ships (`typing-animation.ts`).
 */
import { useLiveQuery } from "dexie-react-hooks"
import type { ReactNode } from "react"

import { getSettings } from "@/lib/db"
import { TypingAnimation } from "@/lib/reveal"
import { typingShown } from "@/lib/typing-animation"

export function TypingAnimationProvider({ children }: { children: ReactNode }) {
  const typing = useLiveQuery(async () => typingShown(await getSettings()), [])
  return <TypingAnimation.Provider value={typing}>{children}</TypingAnimation.Provider>
}
