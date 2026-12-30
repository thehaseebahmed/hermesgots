/** One record in a synced document; `at` is its change clock, deletions included. */
export interface Entry<T> {
  at: number
  deleted?: true
  value?: T
}

export type Doc<T> = Record<string, Entry<T>>

/**
 * The order two entries with the same clock are settled by: the greater key wins. Without one, two
 * devices whose clocks clamp to the same millisecond would each keep their own record and the
 * document would hold neither answer they agree on — the split `rememberStart`'s monotonic clock was
 * meant to prevent, which it cannot across two devices. Deletion sorts above every value, so a
 * record taken away survives a tie with one written at the same moment.
 */
function tieKey<T>(entry: Entry<T>) {
  return entry.deleted ? "\uffff" : JSON.stringify(entry.value ?? null)
}

/** Whether this device's entry is the one the pair settles on, at a later clock or on a tie. */
function wins<T>(mine: Entry<T>, theirs: Entry<T>) {
  return mine.at > theirs.at || (mine.at === theirs.at && tieKey(mine) > tieKey(theirs))
}

/**
 * Last write wins, record by record, with a tie settled the same way on every device. `pull` is
 * what this device must apply; `changed` says the merged document differs from the server's and
 * needs writing back.
 */
export function mergeDocs<T>(remote: Doc<T>, local: Doc<T>) {
  const merged: Doc<T> = { ...remote }
  const pull: [string, Entry<T>][] = []
  let changed = false
  for (const [id, entry] of Object.entries(local)) {
    const theirs = remote[id]
    if (!theirs || wins(entry, theirs)) {
      merged[id] = entry
      changed = true
    }
  }
  for (const [id, theirs] of Object.entries(remote)) {
    const mine = local[id]
    if (!mine || wins(theirs, mine)) pull.push([id, theirs])
  }
  return { merged, pull, changed }
}
