/**
 * A chat log's rows, drawn only near the part of the log on screen so a long chat's Back stays
 * quick: the view transition snapshots every drawn row. The log keeps its whole height, so the
 * scrollbar, a fling and a place far up the log are what they are with every row there; a run of
 * rows out of reach stands in at the height it was measured at, or one screenful shared across its
 * rows until it is drawn once. The runs holding the newest rows always stay drawn, so the end is there to pin to and
 * a sent message lands at it, and so does a run the keyboard is in.
 *
 * Runs are first cut from the newest row upwards and start at the same rows from then on. A row
 * arriving below or an older page landing above never moves a run's start, which is its key, so no
 * row on screen is drawn afresh and a measured height stays with its run.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"

/** Rows in one run. */
const RUN = 12

/** How far outside the screen a run is drawn, in px: about a screen and a half of a phone. */
const REACH = 1200

/** The px between two rows, as the log's `gap-4` sets it. */
const GAP = 16

/** One screenful shared across a run's rows: what a run stands in at until it is drawn. */
const estimate = (rows: number) => rows * ((window.innerHeight || 844) / RUN) + (rows - 1) * GAP

const NO_HEIGHTS: Record<string, number> = {}

interface Cut {
  /** The id of the run's first row that is no day line: an older page can take that line away. */
  key: string
  /** Index of the run's first row in the whole list. */
  from: number
  len: number
  /** Whether a day line stands above the row the run is known by. */
  day: boolean
}

type Kind = { id: string; k: string }

/**
 * Cuts `rows` into runs. One that `had` holds starts where it did, and goes on into a new run past
 * `RUN` rows; the rows above the first of them are cut from it upwards.
 */
function cutRuns(rows: readonly Kind[], had: readonly Cut[]): Cut[] {
  const known = new Map(had.map((run) => [run.key, run]))
  const isDay = (at: number) => rows[at]?.k === "day"
  const kept = rows.flatMap(({ id }, at) => {
    const run = known.get(id)
    return run ? [run.day && isDay(at - 1) ? at - 1 : at] : []
  })
  const starts: number[] = []
  for (let end = kept[0] ?? rows.length; end > 0; end -= RUN) starts.unshift(Math.max(0, end - RUN))
  kept.forEach((start, i) => {
    const end = kept[i + 1] ?? rows.length
    for (let at = start; at < end; at += RUN) starts.push(at)
  })
  return starts.map((from, i) => {
    const len = (starts[i + 1] ?? rows.length) - from
    const day = len > 1 && isDay(from)
    return { key: rows[day ? from + 1 : from].id, from, len, day }
  })
}

export interface LogRun<T> {
  /** What tells this run from the next: the id of its first row that is no day line. */
  key: string
  /** Index of the run's first row in the whole list. */
  from: number
  entries: readonly T[]
  /** Whether its rows are drawn, or it stands in for them. */
  drawn: boolean
  /** Its height: measured once it has been drawn, or estimated until then. */
  tall: number
}

export interface LogWindow<T> {
  /** The whole list, cut into runs. */
  runs: LogRun<T>[]
  /** The entries drawn now, each with its index in the whole list. */
  drawn: { at: number; entry: T }[]
  /** Whether the window draws runs near the screen, or the whole list where nothing watches it. */
  windowed: boolean
  /** Where row `at` of the list stands, in px from the log's own top: the runs' heights added up. */
  offsetOf: (at: number) => number
  /** The box of the run `key`, watched for how near the screen it is and measured for its height. */
  box: (key: string) => (one: HTMLElement | null) => void
}

export function useLogWindow<T extends { row: Kind }>({
  chat,
  list,
  keep,
}: {
  /** What tells one chat from the next where the log stays up between them. */
  chat?: object
  /** The whole list of rows the log draws. */
  list: readonly T[]
  /** A row whose run stays drawn whatever the screen says, such as one search is to stand on. */
  keep?: string
}): LogWindow<T> {
  const watching = typeof IntersectionObserver !== "undefined"
  /** The rows' ids, which tell a new list from the same list with a row's words changed. */
  const ids = list.map((one) => one.row.id).join("|")
  const [cut, setCut] = useState<{ for?: object; ids: string; runs: Cut[] }>({ ids: "", runs: [] })
  let shape = cut.runs
  if (cut.for !== chat || cut.ids !== ids) {
    shape = cutRuns(
      list.map((one) => one.row),
      cut.for === chat ? cut.runs : [],
    )
    setCut({ for: chat, ids, runs: shape })
  }
  /** The runs whose rows are drawn now, by their key. */
  const [near, setNear] = useState<ReadonlySet<string>>(new Set())
  const [nearFor, setNearFor] = useState(chat)
  if (nearFor !== chat) {
    setNearFor(chat)
    setNear(new Set())
  }
  /**
   * The height each run was measured at when drawn, by its key. A chat's ids repeat in the next
   * chat, so the store belongs to one chat and starts empty in the next.
   */
  const [measured, setMeasured] = useState<{ for?: object; by: Record<string, number> }>({
    for: chat,
    by: {},
  })
  if (measured.for !== chat) setMeasured({ for: chat, by: {} })
  const heights = measured.for === chat ? measured.by : NO_HEIGHTS
  const elements = useRef(new Map<string, HTMLElement>())
  const registers = useRef(new Map<string, (one: HTMLElement | null) => void>())
  const boxOf = (key: string) => {
    let fn = registers.current.get(key)
    if (!fn) {
      fn = (one: HTMLElement | null) => {
        if (one) elements.current.set(key, one)
        else elements.current.delete(key)
      }
      registers.current.set(key, fn)
    }
    return fn
  }
  const runs = useMemo(
    () =>
      shape.map((one) => {
        const entries = list.slice(one.from, one.from + one.len)
        return {
          ...one,
          entries,
          tall: heights[one.key] ?? estimate(one.len),
          drawn:
            !watching ||
            near.has(one.key) ||
            // The newest run can hold a single row, so the one above it is drawn with it.
            list.length - one.from - one.len < RUN ||
            (keep !== undefined && entries.some((entry) => entry.row.id === keep)),
        }
      }),
    [shape, list, heights, near, watching, keep],
  )
  // What the screen shows is drawn before the first paint, so the log never opens on stand-ins; the
  // observer, which answers a frame later, draws the runs within reach behind it.
  useLayoutEffect(() => {
    if (!watching || !elements.current.size) return
    const onScreen = [...elements.current].flatMap(([key, one]) => {
      const at = one.getBoundingClientRect()
      return at.height > 0 && at.top < (window.innerHeight || 0) && at.bottom > 0 ? [key] : []
    })
    if (!onScreen.length) return
    setNear((had) => {
      if (onScreen.every((key) => had.has(key))) return had
      return new Set([...had, ...onScreen])
    })
  }, [shape, watching])
  useEffect(() => {
    if (!watching) return
    const watched = [...elements.current]
    if (!watched.length) return
    const keys = new Map<Element, string>(watched.map(([key, one]) => [one, key]))
    const watcher = new IntersectionObserver(
      (seen) => {
        const add: string[] = []
        const drop: string[] = []
        for (const one of seen) {
          const key = keys.get(one.target)
          if (!key) continue
          // A row the keyboard is on keeps its run drawn, however far the log is scrolled.
          if (one.isIntersecting) add.push(key)
          else if (!one.target.contains(document.activeElement)) drop.push(key)
        }
        if (!add.length && !drop.length) return
        setNear((had) => {
          const next = new Set(had)
          for (const key of add) next.add(key)
          for (const key of drop) next.delete(key)
          if (next.size === had.size && [...next].every((key) => had.has(key))) return had
          return next
        })
      },
      { root: watched[0][1].closest("main"), rootMargin: `${REACH}px 0px` },
    )
    for (const [, one] of watched) watcher.observe(one)
    return () => watcher.disconnect()
  }, [shape, watching])
  // A drawn run's height, read once it is in the page, is what it stands in at when it leaves.
  useLayoutEffect(() => {
    const found: Record<string, number> = {}
    let moved = false
    for (const run of runs) {
      if (!run.drawn) continue
      const height = elements.current.get(run.key)?.getBoundingClientRect().height ?? 0
      if (height > 0 && heights[run.key] !== height) {
        found[run.key] = height
        moved = true
      }
    }
    const live = new Set(shape.map((one) => one.key))
    const stale = Object.keys(heights).some((key) => !live.has(key))
    if (moved || stale) {
      // oxlint-disable-next-line react/set-state-in-effect -- the box's measured height is the layout the stand-in waits on
      setMeasured((had) => {
        const by: Record<string, number> = {}
        for (const key of live) {
          const was = had.for === chat ? had.by[key] : undefined
          if (was !== undefined) by[key] = was
        }
        Object.assign(by, found)
        return { for: chat, by }
      })
    }
    for (const key of [...registers.current.keys()])
      if (!live.has(key)) registers.current.delete(key)
  }, [runs, heights, shape, chat])
  const drawn = useMemo(
    () =>
      runs.flatMap((run) =>
        run.drawn ? run.entries.map((entry, at) => ({ at: run.from + at, entry })) : [],
      ),
    [runs],
  )
  const offsetOf = (at: number) => {
    let y = 0
    for (const run of runs) {
      const size = run.entries.length
      if (at < run.from + size) {
        const pitch = size > 1 ? (run.tall - (size - 1) * GAP) / size : run.tall
        return y + (at - run.from) * (pitch + GAP)
      }
      y += run.tall + GAP
    }
    return y
  }
  return { runs, drawn, windowed: watching, offsetOf, box: boxOf }
}
