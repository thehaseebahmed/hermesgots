/**
 * A list's place: the scroll it was left at, put back when the reader comes back to it.
 *
 * Opening what a list holds unmounts the list, so a reader who had scrolled Home to the middle and
 * opened a project came back to the top of it. The history keeps one key per entry, and back is the
 * entry the reader left — so a place is filed under the list's name and that key, and put back when
 * the entry mounts again (ADR 0257). A list opened afresh — a press in the sidebar, a push — is a
 * new entry and starts at the top, which is what opening a list means.
 *
 * The rows land after the first frame (a live query's answer, a host's reply), so a restore asks for
 * its place again on each frame until the list is tall enough to hold it. A reader who scrolls
 * meanwhile has said where they want to be, so the wait ends at their first gesture.
 */
import { useCallback } from "react"
import { useLocation, useNavigationType } from "react-router"

/** How long a restore asks for its place before leaving the reader where they are. */
export const RESTORE_MS = 3000

/** How many places are kept: the entries a session has read, the oldest let go of first. */
const PLACES = 24

/** Where each list was left, by its name and the history entry it was left on. */
const places = new Map<string, number>()

function keep(place: string, top: number) {
  // Re-inserted, so the map's order is the order the reader used the lists in and the one let go of
  // first is the one they have been away from longest.
  places.delete(place)
  places.set(place, top)
  if (places.size > PLACES) {
    const oldest = places.keys().next().value
    if (oldest !== undefined) places.delete(oldest)
  }
}

/** The gestures that say the reader is taking the list over. */
const GESTURES = ["wheel", "touchstart", "pointerdown", "keydown"] as const

/**
 * The scrollers the reader has scrolled, which are the lists that never left the page. At a wide
 * width a list stands in its own lane and stays mounted while an item opens beside it, so a place
 * put back over one would undo the scroll the reader just made. A list that was unmounted is a new
 * element, and is put back as before.
 *
 * The shell draws its lane once today, so a lane is not re-attached on a navigation and nothing is
 * put back over it; this is what keeps that true if it ever is, rather than a rule the app relies on
 * being untested.
 */
const scrolled = new WeakSet<Element>()

/**
 * Keeps a list's place and answers the ref its scroller takes. `name` is the list's own — `home`,
 * `code`, `chats:<bot>` — so two lists of one screen cannot share a place; a screen that keeps no
 * place hands none, and its scroller is only a scroller.
 *
 * The ref is a callback rather than a box because a list whose reads are still out draws nothing: an
 * effect mounted beside it would find no element, and nothing would tell it when one arrived.
 */
export function useListScroll(name?: string) {
  const { key } = useLocation()
  const type = useNavigationType()
  const place = name === undefined ? undefined : `${name}#${key}`

  return useCallback(
    (box: HTMLDivElement | null) => {
      if (!box || !place || name === undefined) return
      // The list's own name on the box, so a flow measuring a scroll measures this list and not a row.
      box.dataset.listScroll = name
      // A restore moves the box itself, and every move it makes would otherwise be written back as
      // the reader's own scroll — so the place it is putting back is left alone until it has landed.
      let restoring = false
      let frame = 0
      const record = () => {
        if (restoring) return
        scrolled.add(box)
        keep(place, box.scrollTop)
      }
      const stop = () => {
        restoring = false
        cancelAnimationFrame(frame)
      }
      box.addEventListener("scroll", record, { passive: true })
      const to = type === "POP" && !scrolled.has(box) ? places.get(place) : undefined
      if (to) {
        const started = performance.now()
        const put = () => {
          box.scrollTop = to
          if (Math.abs(box.scrollTop - to) < 1 || performance.now() - started > RESTORE_MS)
            return stop()
          frame = requestAnimationFrame(put)
        }
        restoring = true
        for (const gesture of GESTURES)
          box.addEventListener(gesture, stop, { passive: true, once: true })
        put()
      }
      // The place is written as the reader scrolls rather than as the list unmounts: the ref is let
      // go before the node is taken out of the page, and its cleanup is the last moment the scroll
      // can be read.
      return () => {
        record()
        box.removeEventListener("scroll", record)
        for (const gesture of GESTURES) box.removeEventListener(gesture, stop)
        stop()
      }
    },
    [place, name, type],
  )
}
