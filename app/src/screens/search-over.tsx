/**
 * Where Search lives in the app: over every hub, opened by any page's magnifier or by Ctrl K (⌘K on
 * a Mac), and brought up again by Back from what it opened.
 */
import { lazy, Suspense, useEffect, useRef, useSyncExternalStore } from "react"
import { useLocation, useNavigationType } from "react-router"

import { Presence } from "@/components/presence"
import { onDeviceCleared } from "@/lib/db"
import { leaveOverlays } from "@/lib/overlay-back"
import {
  cameFromSearch,
  forgetSearch,
  noteOpened,
  openSearch,
  reopenSearch,
  searchNow,
  subscribeSearch,
} from "@/lib/search-open"

// A forgotten device forgets what was searched on it too.
onDeviceCleared(forgetSearch)

const LiveSearch = lazy(() => import("./live-search").then((m) => ({ default: m.LiveSearch })))

export function SearchOver() {
  const { pathname, key } = useLocation()
  const navType = useNavigationType()
  const { shown } = useSyncExternalStore(subscribeSearch, searchNow)
  useEffect(() => noteOpened(pathname), [pathname])
  const before = useRef(pathname)
  useEffect(() => {
    const from = before.current
    before.current = pathname
    if (navType !== "POP" || !cameFromSearch(from, key)) return
    // A move to another page passes over this one on its way: only a page that stays is come back to.
    const timer = setTimeout(reopenSearch)
    return () => clearTimeout(timer)
  }, [pathname, key, navType])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return
      e.preventDefault()
      if (searchNow().shown) void leaveOverlays()
      else openSearch()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
  return (
    <Presence>
      {shown && (
        <Suspense fallback={null}>
          <LiveSearch />
        </Suspense>
      )}
    </Presence>
  )
}
