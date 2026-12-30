/**
 * Where a wide screen's sidebar or rail is kept, once for the whole app (ADR 0326). A hub hands it
 * what to draw on every draw; the shell draws it beside whichever hub's page is showing, so moving
 * between Lineup and a bot's screens changes what the sidebar shows without drawing a new one.
 */
import { createContext, useContext } from "react"

export interface SideHost<P> {
  get: () => P | undefined
  /** What `owner`, the hub on screen, wants drawn now. */
  set: (owner: object, props: P) => void
  /**
   * The hub has left. The sidebar goes only if no hub has taken it by the next frame, so a hub
   * giving way to another within that frame leaves the same sidebar standing; a loading screen that
   * lasts longer takes it down.
   */
  release: (owner: object) => void
  subscribe: (listener: () => void) => () => void
}

export function createSideHost<P>(): SideHost<P> {
  let owner: object | undefined
  let props: P | undefined
  /** The hub that said it left, until the next frame or until a hub (it too, remounted) sets again. */
  let leaving: object | undefined
  const listeners = new Set<() => void>()
  const emit = () => {
    for (const listener of listeners) listener()
  }
  const later =
    typeof requestAnimationFrame === "function"
      ? requestAnimationFrame
      : (run: () => void) => setTimeout(run, 16)
  return {
    get: () => props,
    set(next, value) {
      owner = next
      leaving = undefined
      if (value === props) return
      props = value
      emit()
    },
    release(gone) {
      if (owner !== gone) return
      leaving = gone
      later(() => {
        if (leaving !== gone) return
        leaving = undefined
        owner = undefined
        props = undefined
        emit()
      })
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

// oxlint-disable-next-line typescript/no-explicit-any
export const SideHostContext = createContext<SideHost<any> | null>(null)

/** The app's one sidebar, where the hub is drawn inside the shell; none in Storybook and tests. */
export function useSideHost<P>(): SideHost<P> | null {
  return useContext(SideHostContext)
}
