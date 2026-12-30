/**
 * What a history pop animates: Android's back button, the browser's Back and Forward controls, and
 * any other history traversal all change the address with `popstate` before React Router renders the
 * new page. The listener starts the page or face transition with the pattern the header Back button
 * would use, holds the pop from the router until the transition has taken the old snapshot, then
 * replays the pop inside the transition so the new snapshot holds the page React drew for the new
 * address.
 */
import { flushSync } from "react-dom"

import { isSettingsSection } from "@/lib/settings-sections"
import { subpageAt } from "@/lib/profile-subpages"
import { runHistoryPop, type PageMotion } from "@/lib/motion"

type HistoryDirection = "back" | "forward"
interface Place {
  pathname: string
  search: string
}

const splitPath = (path: string): Place => {
  const at = path.indexOf("?")
  return at >= 0
    ? { pathname: path.slice(0, at), search: path.slice(at) }
    : { pathname: path, search: "" }
}

/**
 * `/bot/:id/:page/:sub/:more`, or Lineup's `/all/:page/:sub`, with the trailing slash trimmed, or
 * undefined outside both.
 */
function parseHub(pathname: string): { page: string; sub?: string } | undefined {
  const trimmed = pathname.replace(/\/+$/, "") || "/"
  const match = /^\/(?:bot\/[^/]+|all)\/([^/]+)(?:\/([^/]+))?(?:\/.+)?$/.exec(trimmed)
  return match ? { page: match[1], sub: match[2] } : undefined
}

const DETAIL_PAGES = new Set(["threads", "projects", "routines", "meetings", "research", "canvas"])

/** The transition and direction the current screen's header Back button runs. */
function headerBackMotion(place: Place): PageMotion | undefined {
  const parsed = parseHub(place.pathname)
  if (!parsed) return undefined
  const { page, sub } = parsed
  if (page === "profile") {
    if (subpageAt(sub)) return { kind: "page", pattern: "back", dir: -1 }
    return { kind: "face", dir: "back" }
  }
  if (page === "settings") {
    return isSettingsSection(sub)
      ? { kind: "page", pattern: "settings", dir: -1 }
      : { kind: "page", pattern: "top", dir: 1 }
  }
  if (page === "chat") return undefined
  const asked = new URLSearchParams(place.search).has("ask")
  const detail =
    page === "shelf"
      ? Boolean(sub) || asked
      : page === "code"
        ? sub !== undefined
        : DETAIL_PAGES.has(page) && Boolean(sub)
  return detail
    ? { kind: "page", pattern: "back", dir: -1 }
    : { kind: "page", pattern: "top", dir: 1 }
}

/** The transition and direction that reopening the destination forward runs. */
function forwardMotion(place: Place): PageMotion | undefined {
  if (!parseHub(place.pathname)) return undefined
  const back = headerBackMotion(place)
  if (!back) return { kind: "page", pattern: "top", dir: 1 }
  if (back.kind !== "page") return back.kind === "face" ? { kind: "face", dir: "forward" } : back
  if (back.pattern === "settings") return { ...back, dir: 1 }
  if (back.pattern === "back") return { kind: "page", pattern: "forward", dir: 1 }
  return back
}

/** A place whose list's box opens its start at `<place>/new`, the box gliding between the two. */
const BOX_PLACES = new Set(["threads", "code", "research", "meetings", "shelf", "canvas", "routines"])

/** Whether one address is a place's list and the other its start: the box glides between them. */
function boxBetween(a: Place, b: Place): boolean {
  const one = parseHub(a.pathname)
  const two = parseHub(b.pathname)
  if (!one || !two || one.page !== two.page || !BOX_PLACES.has(one.page)) return false
  return (
    (one.sub === "new" && two.sub === undefined) || (one.sub === undefined && two.sub === "new")
  )
}

/**
 * The move a history pop from one address to another runs: Back uses the transition the source
 * screen's header Back runs, and Forward reverses the destination's Back transition.
 */
export function popMotionFor(
  from: string,
  to: string,
  direction: HistoryDirection,
): PageMotion | undefined {
  if (from === to) return undefined
  const source = splitPath(from)
  const destination = splitPath(to)
  if (!parseHub(source.pathname) || !parseHub(destination.pathname)) return undefined
  if (boxBetween(source, destination)) return { kind: "box" }
  if (direction === "forward") return forwardMotion(destination)
  return headerBackMotion(source) ?? { kind: "page", pattern: "back", dir: -1 }
}

const pathNow = () => window.location.pathname + window.location.search

const indexNow = () => {
  const idx = (window.history.state as { idx?: unknown } | null)?.idx
  return typeof idx === "number" ? idx : undefined
}

let listening = false
let current = "/"
let currentIndex: number | undefined
let commitVersion = 0
const commitWaiters: (() => void)[] = []
let silentPops = 0
let replaying = false

/**
 * Marks the location now drawn as committed. A history pop's view transition waits on this so its
 * new snapshot holds the page React drew for the new address.
 */
export function noteHistoryLocation(path: string) {
  current = path
  currentIndex = indexNow()
  silentPops = 0
  commitVersion += 1
  for (const wake of commitWaiters.splice(0)) wake()
}

/** Steps off a history entry the app resets itself, as the phone menu does, without motion. */
export function skipNextHistoryPop() {
  silentPops += 1
}

function waitForNextLocation(version: number) {
  if (commitVersion > version) return
  return new Promise<void>((resolve) => commitWaiters.push(resolve))
}

function onPopState(event: Event) {
  if (replaying) return
  const destination = pathNow()
  const source = current
  const silent = silentPops > 0
  if (silent) silentPops -= 1
  if (silent || destination === source) return
  const destinationIndex = indexNow()
  const direction: HistoryDirection =
    destinationIndex !== undefined && currentIndex !== undefined && destinationIndex > currentIndex
      ? "forward"
      : "back"
  const motion = popMotionFor(source, destination, direction)
  if (!motion) return
  const version = commitVersion
  const started = runHistoryPop(motion, () => {
    // The browser has taken the old snapshot before it runs this callback. Release the pop to the
    // router now so the new snapshot holds the page React draws for the new address.
    replaying = true
    try {
      const pop =
        typeof PopStateEvent === "function"
          ? new PopStateEvent("popstate", { state: window.history.state })
          : new Event("popstate")
      // Flush the router's render inside this callback so the new snapshot is captured next frame.
      flushSync(() => {
        window.dispatchEvent(pop)
      })
    } finally {
      replaying = false
    }
    return waitForNextLocation(version)
  })
  if (started) event.stopImmediatePropagation()
}

function listen() {
  if (listening || typeof window === "undefined" || typeof window.addEventListener !== "function")
    return
  listening = true
  current = pathNow()
  currentIndex = indexNow()
  window.addEventListener("popstate", onPopState)
}

listen()
