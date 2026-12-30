/**
 * Counts how many commits drew a named component, for a test that holds a screen to drawing only
 * what changed. Import it before anything imports `react-dom`: React finds this hook when it
 * starts, the way React DevTools does, and tells it about every commit.
 *
 * A component drew in a commit when its hooks list is a new one. React builds the list again each
 * time the component runs and keeps the same list when it skips it. That is React's own
 * bookkeeping, not a guess from timing. A test using this must show that the count does move,
 * on a change that has to draw the component, before it trusts a count that stays still.
 */
/** The hooks list each mounted instance last committed with, by either of its two fibers. */
const seen = new WeakMap()
const counts = new Map()

/** The last committed tree, so counting can start from what is already on screen. */
let shown

function visit(fiber, only) {
  for (let one = fiber; one; one = one.sibling) {
    const name = one.type?.displayName ?? one.type?.name
    if (name && counts.has(name) && (!only || only === name)) {
      const was = seen.has(one)
        ? seen.get(one)
        : one.alternate
          ? seen.get(one.alternate)
          : undefined
      if (!only && one.memoizedState !== was) counts.set(name, counts.get(name) + 1)
      seen.set(one, one.memoizedState)
      if (one.alternate) seen.delete(one.alternate)
    }
    if (one.child) visit(one.child, only)
  }
}

globalThis.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
  supportsFiber: true,
  renderers: new Map(),
  inject: () => 1,
  checkDCE() {},
  onScheduleFiberRoot() {},
  onCommitFiberRoot(_id, root) {
    shown = root
    if (counts.size) visit(root.current.child)
  },
  onCommitFiberUnmount() {},
  onPostCommitFiberRoot() {},
}

/**
 * Starts counting the commits that draw `name`, the component's function name, from zero: what is
 * on screen now is where it starts, and a newly mounted one counts as drawn. Only a component that
 * calls a hook can be counted, since one without hooks has no list to tell its runs apart.
 */
export function countRenders(name) {
  counts.set(name, 0)
  if (shown) visit(shown.current.child, name)
  return () => counts.get(name)
}
