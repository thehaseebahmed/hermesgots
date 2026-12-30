import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react"
import { useLocation, useNavigate, useNavigationType, type NavigateOptions } from "react-router"

import { noteHistoryLocation, skipNextHistoryPop } from "./history-motion"
import { lineupPath } from "./layout-choice"
import { leaveOverlays } from "./overlay-back"

interface Trail {
  root: string
  depth: number
  backTo?: string
}
interface Target {
  to: string
  state?: unknown
  root: string
  resolve?: () => void
}
const trailOf = (state: unknown): Trail | undefined => {
  const trail = (state as { hubTrail?: Trail } | null)?.hubTrail
  return trail &&
    typeof trail.root === "string" &&
    Number.isSafeInteger(trail.depth) &&
    trail.depth >= 0
    ? trail
    : undefined
}
const stateWith = (state: unknown, trail: Trail) => ({
  ...(state as Record<string, unknown> | null),
  hubTrail: trail,
})

interface HubMoves {
  previousRef: RefObject<{ trail: Trail; label: string } | undefined>
  pendingRef: RefObject<Target | undefined>
  landingRef: RefObject<(() => void) | undefined>
}

/**
 * The moves under way, held above the screens: Lineup's pages and a bot's own are two screens, and a
 * move that leaves one lands in the other, which has to know where it was going.
 */
export const HubMovesContext = createContext<HubMoves | undefined>(undefined)

export function useHubMoves(): HubMoves {
  const previousRef = useRef<{ trail: Trail; label: string } | undefined>(undefined)
  const pendingRef = useRef<Target | undefined>(undefined)
  const landingRef = useRef<(() => void) | undefined>(undefined)
  return useMemo(() => ({ previousRef, pendingRef, landingRef }), [])
}

/** The page every bot's work opens from in Lineup; its name is what Back says there. */
const rootName = (root: string) => (root === lineupPath() ? "Bots" : "Main chat")

/** Page visits live on their history entries, so reload and Forward keep the same way back. */
export function useHubNavigation(root: string, label: string) {
  const location = useLocation()
  const navigate = useNavigate()
  const navType = useNavigationType()
  const own = useHubMoves()
  const { previousRef, pendingRef, landingRef } = useContext(HubMovesContext) ?? own
  const trail = trailOf(location.state)
  const path = location.pathname + location.search + location.hash
  // A draw the layout effect below moves on from before it is painted: the root on the way to
  // somewhere else, or a link opened from outside, which has no way back until its root stands under
  // it. A hub that draws its page here, or asks a host for it, works for a page nobody sees.
  // The refs are safe to read: the same commit's layout effects clear or set them, and always move on.
  /* oxlint-disable react/refs */
  const heading = pendingRef.current
  const passing = trail
    ? trail.depth === 0 &&
      heading !== undefined &&
      heading.to !== heading.root &&
      path === heading.root
    : !previousRef.current
  /* oxlint-enable react/refs */
  // The router listens from a layout effect of its own, which runs after its children's. A hub drawn
  // in the router's first commit, as one whose bots are already held is, would move before anyone
  // hears it and stay on a page it never draws. So its first move waits for a commit of its own,
  // which React makes before it paints.
  const [heard, setHeard] = useState(false)

  useLayoutEffect(() => {
    noteHistoryLocation(location.pathname + location.search)
    const held = trailOf(location.state)
    if (!heard && !held?.depth) {
      // oxlint-disable-next-line react/set-state-in-effect -- only a commit says the router listens
      setHeard(true)
      return
    }
    if (!held) {
      const before = previousRef.current
      if (before && navType !== "POP") {
        const adopted =
          navType === "REPLACE"
            ? before.trail
            : {
                root: before.trail.root,
                depth: before.trail.depth + 1,
                backTo: before.label,
              }
        void navigate(path, { replace: true, state: stateWith(location.state, adopted) })
        return
      }
      if (!pendingRef.current && path !== root)
        pendingRef.current = { to: path, state: location.state, root }
      void navigate(root, { replace: true, state: stateWith(null, { root, depth: 0 }) })
      return
    }
    const target = pendingRef.current
    if (target && held.depth === 0) {
      if (path !== target.root) {
        void navigate(target.root, {
          replace: true,
          state: stateWith(null, { root: target.root, depth: 0 }),
        })
        return
      }
      pendingRef.current = undefined
      if (target.to !== target.root) {
        landingRef.current = target.resolve
        void navigate(target.to, {
          state: stateWith(target.state, {
            root: target.root,
            depth: 1,
            backTo: rootName(target.root),
          }),
        })
      } else target.resolve?.()
      return
    }
    // A trail begun in the other layout, back at its foot: this layout's own root takes its place.
    if (held.depth === 0 && !pendingRef.current && root === lineupPath() && path !== root) {
      void navigate(root, { replace: true, state: stateWith(null, { root, depth: 0 }) })
      return
    }
    landingRef.current?.()
    landingRef.current = undefined
  }, [
    heard,
    location.key,
    location.pathname,
    location.search,
    location.state,
    navigate,
    navType,
    path,
    root,
    previousRef,
    pendingRef,
    landingRef,
  ])
  useLayoutEffect(() => {
    if (trail) previousRef.current = { trail, label }
  }, [trail, label, previousRef])

  const visit = (to: string, options: NavigateOptions = {}) => {
    const commit = () => {
      const held = trail ?? { root, depth: 0 }
      void navigate(to, {
        ...options,
        state: stateWith(options.state, {
          root: held.root,
          depth: held.depth + (options.replace ? 0 : 1),
          backTo: options.replace ? held.backTo : label,
        }),
      })
    }
    const leaving = leaveOverlays()
    if (leaving) void leaving.then(commit)
    else commit()
  }
  const back = () => {
    const commit = () =>
      new Promise<void>((resolve) => {
        landingRef.current = resolve
        void navigate(-1)
      })
    const leaving = leaveOverlays()
    return leaving ? leaving.then(commit) : commit()
  }
  const fromRoot = (to: string, state?: unknown, nextRoot = root) => {
    const commit = () =>
      new Promise<void>((resolve) => {
        if (pendingRef.current) {
          pendingRef.current.resolve?.()
          pendingRef.current = { to, state, root: nextRoot, resolve }
          return
        }
        pendingRef.current = { to, state, root: nextRoot, resolve }
        if (trail?.depth) {
          skipNextHistoryPop()
          void navigate(-trail.depth)
        } else {
          pendingRef.current = undefined
          if (path === nextRoot) {
            if (to === nextRoot) return resolve()
            landingRef.current = resolve
            void navigate(to, {
              state: stateWith(state, { root: nextRoot, depth: 1, backTo: rootName(nextRoot) }),
            })
          } else {
            pendingRef.current = { to, state, root: nextRoot, resolve }
            void navigate(nextRoot, {
              replace: true,
              state: stateWith(null, { root: nextRoot, depth: 0 }),
            })
          }
        }
      })
    const leaving = leaveOverlays()
    return leaving ? leaving.then(commit) : commit()
  }
  const { fromSearch } = (location.state ?? {}) as { fromSearch?: boolean }
  // oxlint-disable-next-line react/refs -- `passing` above
  return {
    visit,
    back,
    fromRoot,
    passing,
    // Back from what Search opened brings Search up again (`screens/search-over.tsx`).
    backTo: fromSearch ? "Search" : (trail?.backTo ?? rootName(root)),
  }
}
