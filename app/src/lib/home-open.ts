/**
 * What Home has open, on this device: the agents and the projects the reader expanded. A first visit
 * has nothing open — every agent starts collapsed — and from then on the set is kept, so a reader
 * returns to the tree they left (ADR 0236).
 *
 * Kept in local storage rather than the account: what one screen is unfolded to is this device's
 * reading position, not a fact about the bots. The rule is pure but for the storage it is handed, so
 * a unit test drives it with a map.
 */
export const HOME_OPEN_KEY = "gots:home-open"

export interface HomeOpen {
  agents: string[]
  projects: string[]
}

export const NOTHING_OPEN: HomeOpen = { agents: [], projects: [] }

type Bucket = keyof HomeOpen

/** The storage shape Home reads, where a page has one at all. */
type Store = Pick<Storage, "getItem" | "setItem">

function storageOf(store?: Store): Store | undefined {
  if (store) return store
  try {
    return globalThis.localStorage
  } catch {
    // Storage can be blocked; a page that cannot keep its place still draws its tree.
    return undefined
  }
}

function listOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : []
}

/**
 * The set this device kept: nothing on a first visit, and nothing for a value that is not the shape
 * (a hand edit, a build that wrote another one) — never a throw on the sidebar's route.
 */
export function readHomeOpen(store?: Store): HomeOpen {
  const raw = storageOf(store)?.getItem(HOME_OPEN_KEY)
  if (!raw) return NOTHING_OPEN
  try {
    const value = JSON.parse(raw) as Partial<HomeOpen> | null
    return { agents: listOf(value?.agents), projects: listOf(value?.projects) }
  } catch {
    return NOTHING_OPEN
  }
}

/** Keep the set, dropping the doubles an answer may carry so a bucket stays a set. */
export function writeHomeOpen(open: HomeOpen, store?: Store): void {
  const next: HomeOpen = {
    agents: [...new Set(open.agents)],
    projects: [...new Set(open.projects)],
  }
  try {
    storageOf(store)?.setItem(HOME_OPEN_KEY, JSON.stringify(next))
  } catch {
    // A full or blocked store is no reason for a press not to open what it was asked to open.
  }
}

export function isOpen(open: HomeOpen, bucket: Bucket, id: string): boolean {
  return open[bucket].includes(id)
}

/**
 * One branch opened or closed, as a new set. A project's key is a connection and an id, which no two
 * bots of one connection can disagree about — two bots on one host share their projects, and one
 * opened folder is open under both.
 */
export function toggleOpen(open: HomeOpen, bucket: Bucket, id: string): HomeOpen {
  const held = open[bucket]
  return {
    ...open,
    [bucket]: held.includes(id) ? held.filter((one) => one !== id) : [...held, id],
  }
}

/**
 * One branch opened, and nothing closed: the set itself when it is already open, so a press that finds
 * it open writes nothing. A row whose press opens what it names — a project's at the split width, where
 * the tree stands beside it (ADR 0239) — reads this rather than a toggle.
 */
export function openBranch(open: HomeOpen, bucket: Bucket, id: string): HomeOpen {
  if (isOpen(open, bucket, id)) return open
  return { ...open, [bucket]: [...open[bucket], id] }
}
