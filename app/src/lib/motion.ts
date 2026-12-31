/**
 * What the app's comings and goings share: how long a layer takes to leave, how long the brief
 * reduced-motion fade takes, whether the reader asked for less motion, whether the layer something
 * sits in is leaving (`Presence` in `src/components/presence.tsx`), changing the page with an
 * M3 pattern, and swapping tabs or bots laterally. The motion itself is in `src/index.css`, under
 * "Things that come and go".
 */
import { createContext, useContext, useLayoutEffect, useSyncExternalStore } from "react"
import { flushSync } from "react-dom"

/** How long a layer takes to leave: `--dur-short4` in `src/index.css`. */
export const EXIT_MS = 200

/** How long a tool row takes to open, the longer of its two moves: `--dur-medium2` in `src/index.css`. */
export const FOLD_MS = 300

/** How long the reduced-motion fade takes: `--dur-short2` in `src/index.css`. */
export const REDUCED_FADE_MS = 100

export const reducedMotion = () =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches

export const ClosingContext = createContext(false)

/** Whether the layer this sits in is on its way out. */
export const useClosing = () => useContext(ClosingContext)

type Transition = { finished: Promise<void> }

/**
 * How long a page change waits for the page it opens to draw what it holds before it moves. Long
 * enough for a chat's device copy (a few IndexedDB reads), short enough that a tap never feels held.
 */
export const HOLD_MS = 300

/** The incoming screens still drawing a stand-in, and the page changes waiting on them. */
let holds = 0
const holdWaiters = new Set<() => void>()

/**
 * Holds a page change until the screen that calls it has drawn: the old page stays on screen, still,
 * rather than the new one sliding in as a blank or a skeleton and filling in after it lands. The
 * release is idempotent. The hold lasts until it is released or its screen unmounts; a page change
 * gives up waiting on it after `HOLD_MS` (`pageDrawn`).
 */
export function holdPage(): () => void {
  holds++
  let released = false
  return () => {
    if (released) return
    released = true
    holds--
    if (holds === 0) for (const go of [...holdWaiters]) go()
  }
}

/** Resolves once no screen holds the page, or after `cap` ms, whichever is sooner. */
export function pageDrawn(cap = HOLD_MS): Promise<void> {
  if (holds === 0) return Promise.resolve()
  return new Promise((resolve) => {
    const go = () => {
      window.clearTimeout(timer)
      holdWaiters.delete(go)
      resolve()
    }
    const timer = window.setTimeout(go, cap)
    holdWaiters.add(go)
  })
}

/**
 * Holds the page change under way while `pending`: a screen passes whether it is still drawing a
 * stand-in for what it will show. Registered in a layout effect, so a page change's own commit
 * (inside `flushSync`) has registered it before the transition asks.
 */
export function useHoldPage(pending: boolean) {
  useLayoutEffect(() => {
    if (!pending) return
    return holdPage()
  }, [pending])
}

/** Whether a page, morph or swap transition is running: a layer mounting now arrives with it. */
export const pageMoving = () => {
  if (typeof document === "undefined") return false
  const { page, morph, swap } = document.documentElement.dataset
  return Boolean(page || morph || swap)
}

const settleWaiters = new Set<() => void>()

/** Wakes what waits for the page to stop moving, once no transition holds a flag. */
function settled() {
  if (pageMoving()) return
  for (const go of [...settleWaiters]) go()
}

/**
 * Runs `then` once no page, morph or swap transition is running, at once where none is. Focus that
 * raises a phone's keyboard waits for it: the keyboard resizes the window, and a window resized
 * mid-transition cuts the transition short, so the page would jump to where it lands. Returns the
 * cancel.
 */
export function afterPageMoves(then: () => void): () => void {
  if (!pageMoving()) {
    then()
    return () => undefined
  }
  const go = () => {
    settleWaiters.delete(go)
    then()
  }
  settleWaiters.add(go)
  return () => void settleWaiters.delete(go)
}

/** What measures itself as a page change commits, since a snapshot comes before any observer reports. */
const commitListeners = new Set<() => void>()

/**
 * Calls `listener` each time a page change has committed, before its snapshot: once the change itself
 * landed and again once the screen it opened has drawn. Returns the unsubscribe.
 */
export function onPageCommit(listener: () => void): () => void {
  commitListeners.add(listener)
  return () => void commitListeners.delete(listener)
}

const committed = () => {
  for (const listener of [...commitListeners]) listener()
}

/**
 * Waits for what a page change commits and then for the screen it opens to draw, before the
 * snapshot. In that order: a change that lands on a later commit (a history pop then a push) mounts
 * its screen, and registers its hold, only once it has landed.
 */
async function drawnAfter(done: void | Promise<void>) {
  await done
  committed()
  await pageDrawn()
  committed()
}

/**
 * Runs `change` inside a view transition and hands back the transition, or runs it plainly and
 * hands back nothing where the browser can't. `before` runs only when a transition will, so the
 * flags it sets are there for both snapshots.
 */
function transition(change: () => void | Promise<void>, before?: () => void) {
  const doc = document as Document & {
    startViewTransition?: (update: () => void | Promise<void>) => Transition
  }
  if (!doc.startViewTransition) {
    void change()
    return undefined
  }
  before?.()
  return doc.startViewTransition(() => {
    let done: void | Promise<void> = undefined
    flushSync(() => {
      done = change()
    })
    return drawnAfter(done)
  })
}

/**
 * The M3 pattern a page change runs: top fades through, forward and back slide, and fade brings a
 * chat in over the one it replaces (the header and box stay, so a fade through would blink them).
 */
export type PagePattern = "top" | "forward" | "back" | "settings" | "fade"

/** The move a history pop runs: a page pattern, or the bot face's or the box's container transform. */
export type PageMotion =
  | { kind: "page"; pattern: PagePattern; dir: 1 | -1 }
  | { kind: "face"; dir: "forward" | "back" }
  | { kind: "box" }

/** The page transition under way; an earlier one ending late leaves the flag to the newer one. */
let paging = 0

/**
 * Runs a history pop inside a view transition, setting the flag its CSS pattern reads before the old
 * snapshot: the page pattern's, or the face's or box's container transform. The update callback
 * waits for the route's next commit. An explicit page, morph or swap transition already running
 * owns the snapshot, so a pop under it starts none. Returns whether the pop started a transition.
 */
export function runHistoryPop(motion: PageMotion, wait: () => void | Promise<void>): boolean {
  const doc = document as Document & {
    startViewTransition?: (update: () => void | Promise<void>) => Transition
  }
  const root = document.documentElement
  if (!doc.startViewTransition) return false
  if (root.dataset.page || root.dataset.morph || root.dataset.swap) return false
  if (motion.kind !== "page") {
    const mine = ++morphing
    root.dataset.morph = motion.kind
    if (motion.kind === "face") root.dataset.morphDir = motion.dir
    else delete root.dataset.morphDir
    const t = doc.startViewTransition(() => drawnAfter(wait()))
    void t?.finished.finally(() => {
      if (morphing !== mine) return
      delete root.dataset.morph
      delete root.dataset.morphDir
      settled()
    })
    return true
  }
  const mine = ++paging
  root.dataset.page = motion.pattern
  root.style.setProperty("--page-dir", String(motion.dir))
  const t = doc.startViewTransition(() => drawnAfter(wait()))
  void t?.finished.finally(() => {
    if (paging === mine) delete root.dataset.page
    settled()
  })
  return true
}

/**
 * Changes the page with its M3 pattern, set as `data-page` on the root, and its slide direction in
 * `--page-dir`. Where the browser can't, the page just changes.
 */
export function changePage(
  change: () => void | Promise<void>,
  pattern: PagePattern,
  dir: 1 | -1 = pattern === "back" ? -1 : 1,
) {
  const root = document.documentElement
  const mine = ++paging
  const t = transition(change, () => {
    root.dataset.page = pattern
    root.style.setProperty("--page-dir", String(dir))
  })
  void t?.finished.finally(() => {
    if (paging === mine) delete root.dataset.page
    settled()
  })
}

/** The container transform under way; an earlier one that ends late leaves the flag to the newer one. */
let morphing = 0

let coinFlying = false
const coinListeners = new Set<() => void>()

function rememberCoinFlying(on: boolean) {
  if (coinFlying === on) return
  coinFlying = on
  for (const listener of coinListeners) listener()
}

/**
 * Whether the start's coin is still flying into a thread header (`morphCoin`). While it flies, a
 * phone thread header keeps its pill the same element whatever state arrives: swapping the pill for
 * a button removes the named coin from the DOM, and a removed named element skips the transition.
 */
export function useCoinFlying(): boolean {
  return useSyncExternalStore(
    (listener) => {
      coinListeners.add(listener)
      return () => coinListeners.delete(listener)
    },
    () => coinFlying,
    () => false,
  )
}

/**
 * Runs a container transform: the shared element persists while the page behind fades through
 * (`data-morph` on the root, with `data-morph-dir` where the move has a direction). Where the
 * browser can't, the change just runs.
 */
function morph(
  kind: "face" | "coin" | "box",
  change: () => void | Promise<void>,
  dir?: "forward" | "back",
) {
  const root = document.documentElement
  let mine: number | undefined
  const t = transition(change, () => {
    mine = ++morphing
    root.dataset.morph = kind
    if (dir) root.dataset.morphDir = dir
    else delete root.dataset.morphDir
    if (kind === "coin") rememberCoinFlying(true)
  })
  void t?.finished.finally(() => {
    if (mine !== undefined && morphing === mine) {
      delete root.dataset.morph
      delete root.dataset.morphDir
      if (kind === "coin") rememberCoinFlying(false)
    }
    settled()
  })
}

/**
 * Opens or leaves the bot's profile with Material's container transform: the face grows between the
 * page header and its place on the profile while the rest of the page fades through behind it
 * (`data-morph="face"` in `src/index.css`). Where the browser can't, the page just changes.
 */
export function morphFace(change: () => void | Promise<void>, dir: "forward" | "back" = "forward") {
  morph("face", change, dir)
}

/** The box on screen a message is sent from: the last drawn, since a dialog's stands over a page's. */
export const sendingBox = () =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="composer-box"]')].at(-1)

/**
 * The first send of a new session: the start page's own coin flies into the thread header the send
 * creates, the message goes from its box (`data-sent-from`) to its bubble, and the page behind fades
 * through (`data-morph="coin"` in `src/index.css`). Where the browser can't, the page just changes.
 */
export function morphCoin(change: () => void | Promise<void>) {
  const box = sendingBox()
  box?.setAttribute("data-sent-from", "")
  morph("coin", () => {
    // The start's box can stand on in the thread, where the bubble takes the shared name.
    box?.removeAttribute("data-sent-from")
    return change()
  })
}

/**
 * Opens a place's start from the box at the foot of its list, or goes back to the list: the box
 * glides between its two places as the one thing that persists, while the header, the row of
 * places and the page fade behind it (`data-morph="box"` in `src/index.css`). Where the browser
 * can't, the page just changes.
 */
export function morphBox(change: () => void | Promise<void>) {
  morph("box", change)
}

/** The lateral swap under way; an earlier one that ends late leaves the flag to the newer one. */
let swapping = 0

/** The tab body named for the swap in progress, so a second body never shares its name. */
let swappingBody: HTMLElement | null = null

function swap(
  change: () => void | Promise<void>,
  kind: "bot" | "tabs",
  dir?: 1 | -1,
  body?: HTMLElement | null,
) {
  const root = document.documentElement
  const mine = ++swapping
  const t = transition(change, () => {
    root.dataset.swap = kind
    if (dir) root.style.setProperty("--swap-dir", String(dir))
    else root.style.removeProperty("--swap-dir")
    swappingBody?.classList.remove("m-tab")
    swappingBody = body ?? null
    swappingBody?.classList.add("m-tab")
  })
  void t?.finished.finally(() => {
    if (swapping !== mine) return
    delete root.dataset.swap
    root.style.removeProperty("--swap-dir")
    swappingBody?.classList.remove("m-tab")
    swappingBody = null
    settled()
  })
}

/**
 * Switches tabs with the body fading through while drifting laterally by their order
 * (`m-tab` in `src/index.css`). Where the browser can't, the body just changes.
 */
export function swapTabs(
  change: () => void | Promise<void>,
  dir: 1 | -1 = 1,
  body?: HTMLElement | null,
) {
  swap(change, "tabs", dir, body)
}

/** Switches tabs laterally in the direction from one tab to another in their shared order. */
export function swapTabsAcross<T extends string>(
  order: readonly T[],
  from: T,
  to: T,
  change: () => void | Promise<void>,
  body?: HTMLElement | null,
) {
  const dir: 1 | -1 = order.indexOf(to) > order.indexOf(from) ? 1 : -1
  swapTabs(change, dir, body)
}

/**
 * Switches bots with the sidebar's list and the page fading through, out then in
 * (`hub-side` and `hub-page` in `src/index.css`). Where the browser can't, the bot just changes.
 */
export function swapBot(change: () => void | Promise<void>) {
  swap(change, "bot")
}
