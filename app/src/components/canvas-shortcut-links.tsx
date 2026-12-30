/**
 * The app's half of a canvas's home-screen shortcut (ADR 0233): a tap opens
 * `gots://canvas?id=<canvas>&bot=<bot>`, and this turns it into the bot's canvas address with the
 * flag that says it stands as its own app.
 *
 * The standing is the visit's, and the visit ends when the app leaves the screen. A phone keeps the
 * page it was showing, so a standing that outlived the visit would open the app again on the
 * chrome-less canvas — no head, no list, no drawer — with no way back into the app but a force close.
 * The same canvas is put back on the app's own address as the app goes, so the chrome that leads out
 * of it is there when the reader comes back.
 */
import { useEffect, useEffectEvent } from "react"
import { useLocation, useNavigate } from "react-router"

import { canvasShortcutPath, canPinCanvas, standinglessAddress } from "@/lib/canvas-shortcut"
import { onAppLink } from "@/lib/native"
import { onHidden } from "@/lib/wake"

export function CanvasShortcutLinks() {
  const navigate = useNavigate()
  // The handler is registered once per mount, and the navigation it makes is the router's current
  // one: a pending call goes through the effect event rather than a ref read during render.
  const take = useEffectEvent((url: string) => {
    const to = canvasShortcutPath(url)
    if (!to) return false
    void navigate(to)
    return true
  })
  useEffect(() => onAppLink((url) => take(url)), [])

  // A standing is the phone's own — it is only ever a shortcut the phone pinned — so only the
  // phone's app has one to end: the web's address is the reader's, and a flag typed into it is not
  // the app's to take away (`canPinCanvas`, the one rule that says a shortcut can exist here).
  const { pathname, search } = useLocation()
  useEffect(() => {
    if (!canPinCanvas()) return
    return onHidden(() => {
      const again = standinglessAddress(pathname, search)
      if (again) void navigate(again, { replace: true })
    })
  }, [navigate, pathname, search])

  return null
}
