import { useCallback, useEffect, useRef, useState } from "react"

/**
 * The entry the drawer takes in the browser's history, so the browser's own back — and the phone's,
 * where the drawer stands under it — closes the drawer rather than leaving the screen behind it
 * (ADR 0261). It rides beside the router's state rather than in the address, so opening the drawer is
 * no screen of its own and no address a reader can reload onto.
 */
const ENTRY = "gotsDrawer"

export interface Drawer {
  /** Whether the drawer is open. */
  open: boolean
  /** Opens it, taking the history entry its own close gives back. */
  openDrawer: () => void
  /** Puts it away by the reader's own press — the entry it took goes with it. */
  close: () => void
  /** Puts it away where a row's own move is taking the reader elsewhere, so the entry is left alone. */
  dismiss: () => void
}

/**
 * The phone's drawer and the one entry it borrows from the browser's history.
 *
 * Every screen's header opens it (`useOpenDrawer`), and it is closed by any press that reaches the app
 * once its own pop-up has had the first one (`lib/native.ts`), by a sweep of the screen behind it, and
 * by a row's press. Only the browser's back, though, would take the entry the app stands on — leaving
 * a screen behind a drawer the reader never closed. So the drawer takes an entry of its own when it
 * opens: a back pop is the drawer's to answer, and the screen the reader was on is still the address
 * when it goes. A press on the drawer's own way out steps off that entry, so the reader's next back
 * is the screen's, not a second press that goes nowhere.
 */
export function useDrawer(): Drawer {
  const [open, setOpen] = useState(false)
  // Whether the entry on top is the drawer's: read at the press, so a pop the browser already made
  // cannot be answered twice.
  const mine = useRef(false)

  const openDrawer = useCallback(() => {
    if (mine.current) return
    window.history.pushState({ ...(window.history.state ?? {}), [ENTRY]: true }, "")
    mine.current = true
    setOpen(true)
  }, [])

  const dismiss = useCallback(() => {
    mine.current = false
    setOpen(false)
  }, [])

  const close = useCallback(() => {
    const ours =
      mine.current &&
      Boolean((window.history.state as Record<string, unknown> | null)?.[ENTRY])
    mine.current = false
    setOpen(false)
    if (ours) window.history.back()
  }, [])

  useEffect(() => {
    const onPop = () => {
      if (!mine.current) return
      mine.current = false
      setOpen(false)
    }
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [])

  return { open, openDrawer, close, dismiss }
}
