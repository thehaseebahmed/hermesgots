/**
 * Lets a layer leave rather than vanish. Whatever is drawn inside stays for `EXIT_MS` after it is
 * gone, marked as closing (`useClosing`), so the motion in `src/index.css` (`.m-sheet`, `.m-drawer`,
 * `.m-roster` and the rest) plays it out. Reduced motion waits out its brief fade instead.
 */
import { useEffect, useState, type ComponentProps, type ReactNode } from "react"

import { ClosingContext, EXIT_MS, REDUCED_FADE_MS, reducedMotion, useClosing } from "@/lib/motion"

export function Presence({ children }: { children: ReactNode }) {
  const here = children !== null && children !== undefined && children !== false
  const [kept, setKept] = useState<ReactNode>(here ? children : null)
  // Keep the last thing drawn, so it can leave as it was.
  if (here && kept !== children) setKept(children)
  useEffect(() => {
    if (here || kept === null) return
    const t = window.setTimeout(() => setKept(null), reducedMotion() ? REDUCED_FADE_MS : EXIT_MS)
    return () => window.clearTimeout(t)
  }, [here, kept])
  const shown = here ? children : kept
  if (shown === null) return null
  return <ClosingContext.Provider value={!here}>{shown}</ClosingContext.Provider>
}

/** A layer inside `Presence`: marked `data-closing` while it leaves, for its motion to play out. */
export function Layer(props: ComponentProps<"div">) {
  const closing = useClosing()
  return <div data-closing={closing || undefined} {...props} />
}
