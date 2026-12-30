/**
 * How the picker's flat list orders itself, and which way. Unknown values keep A to Z order after
 * the rest, whichever way the sort runs.
 */
export type ModelSort = "name" | "price" | "context" | "benchlm"

/** Which way a sort runs: smallest (or A) first, or largest (or Z) first. */
export type SortDir = "up" | "down"

export interface SortItem {
  key: ModelSort
  label: string
  short: string
  /** The way it runs until it is pressed again. */
  dir: SortDir
  /** Each way, in words. */
  words: Record<SortDir, string>
}

export const MODEL_SORTS: SortItem[] = [
  { key: "name", label: "Name", short: "Name", dir: "up", words: { up: "A to Z", down: "Z to A" } },
  {
    key: "price",
    label: "Price",
    short: "Price",
    dir: "up",
    words: { up: "Cheapest", down: "Priciest" },
  },
  {
    key: "context",
    label: "Context",
    short: "Context",
    dir: "down",
    words: { up: "Smallest", down: "Largest" },
  },
  {
    key: "benchlm",
    label: "BenchLM score",
    short: "BenchLM",
    dir: "down",
    words: { up: "Lowest", down: "Highest" },
  },
]

/** A sort and the way it runs. */
export interface SortPick {
  key: ModelSort
  dir: SortDir
}

/** The sort a list opens on. */
export const FIRST_SORT: SortPick = { key: "name", dir: "up" }

/** The way a sort runs before anyone turns it round. */
export const dirOf = (key: ModelSort): SortDir =>
  (MODEL_SORTS.find((one) => one.key === key) ?? MODEL_SORTS[0]).dir

/** Picking the sort in use turns it round; picking another starts it its own way. */
export function nextSort(now: SortPick, key: ModelSort): SortPick {
  if (now.key === key) return { key, dir: now.dir === "up" ? "down" : "up" }
  return { key, dir: dirOf(key) }
}

export interface SortFacts {
  cost?: number
  context?: number
  score?: number
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })

export function sortModels<T>(
  items: T[],
  sort: ModelSort,
  name: (item: T) => string,
  facts: (item: T) => SortFacts,
  dir: SortDir = dirOf(sort),
): T[] {
  const way = dir === "up" ? 1 : -1
  const named = (a: T, b: T) => byName.compare(name(a), name(b))
  if (sort === "name") return [...items].sort((a, b) => way * named(a, b))
  const value = (item: T) => {
    const f = facts(item)
    return sort === "price" ? f.cost : sort === "context" ? f.context : f.score
  }
  const known = items.filter((item) => value(item) !== undefined)
  const rest = items.filter((item) => value(item) === undefined)
  known.sort((a, b) => way * (value(a)! - value(b)!) || named(a, b))
  return [...known, ...rest.sort(named)]
}
