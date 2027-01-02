import { useCallback, useEffect, useState } from "react"

import { callFunction, failure, functionUrl } from "@/lib/account"
import { totalOf, type ClimbBoard, type ClimbPeriod } from "@/lib/leaderboard-climb"
import { readLocal, writeLocal } from "@/lib/local"

/** The community leaderboard (`netlify/lib/community.ts`): joining, leaving and your own standing. */

export const LEADERBOARD_URL = "https://hermesgots.dev/community"

export interface Standing {
  login: string
  /** Which sign-in named them: a minted name may be changed here, a GitHub login may not. Absent
   *  from a server that predates the minted name. */
  via?: "github" | "google"
  /** The GitHub login this account's own GitHub sign-in proved, where one has reached it: the name
   *  can be changed to it, and away from it, when the account was named by Gots (ADR 0208). */
  github?: string
  /** Whether Gots has named this account, which is what makes its name the person's to change. */
  minted?: boolean
  /** Tokens counted for the account over today, the last 7 days and the last 30. */
  totals: { today: number; week: number; month: number }
}

export type Me = { joined: false } | ({ joined: true } & Standing)

const url = (route: string) => functionUrl("community", { route })

/** The last standing this device read, so the screen opens as it was rather than as off. */
const CACHE_KEY = "community"

function cached(): Me | undefined {
  try {
    const value = JSON.parse(readLocal(CACHE_KEY) ?? "null") as Me | null
    if (value?.joined === false) return value
    if (value?.joined === true && typeof value.totals?.today === "number") return value
  } catch {
    // A value this device can't read is one it never had.
  }
  return undefined
}

function remember(me: Me) {
  writeLocal(CACHE_KEY, JSON.stringify(me))
}

/** Counts sign-outs, so an answer asked for before one is never kept after it. */
let signOuts = 0

/** Forgets the last standing, so the next account on this device never opens on this one's. */
export function forgetCommunity() {
  signOuts += 1
  writeLocal(CACHE_KEY, null)
}

async function send(method: string, route: string, body?: unknown) {
  const asked = signOuts
  const response = await callFunction(method, url(route), body)
  if (!response.ok) throw await failure(response)
  const me = (await response.json()) as Me
  if (asked !== signOuts) throw new Error("You signed out before this finished")
  remember(me)
  return me
}

/**
 * Whether the board switch's position has to be sent. Until the server's answer lands, a cached or
 * failed standing may not be the account's, so the position always is; after it, only a change.
 */
export const boardNeedsSend = (on: boolean, me: Me | null | undefined, read: boolean) =>
  !read || on !== (me?.joined === true)

export const joinCommunity = () => send("POST", "join")
export const leaveCommunity = () => send("POST", "leave")

/** Takes a different name on the board, for an account whose name Gots minted. */
export const renameCommunity = (login: string) => send("POST", "name", { login })

/**
 * The account's standing: the device's last read at once, then the server's. `me` is undefined
 * while there's nothing to show yet, and null when the read failed with nothing cached; `read` says
 * whether the server's answer has landed, since a cached standing may be another device's past.
 * Nothing is asked until `enabled`.
 */
export function useCommunity(enabled = true) {
  const [me, setMe] = useState<Me | null | undefined>(cached)
  const [read, setRead] = useState(false)
  useEffect(() => {
    if (!enabled) return
    let live = true
    send("GET", "me").then(
      (value) => {
        if (!live) return
        setMe(value)
        setRead(true)
      },
      () => live && setMe((previous) => previous ?? null),
    )
    return () => {
      live = false
      setRead(false)
    }
  }, [enabled])
  return { me, read, setMe }
}

/** The public board as the leaderboard draws it, a board a period. */
export type Boards = Record<ClimbPeriod, ClimbBoard>

/** How many people the site serves a period (`TOKENS_ROWS` in `netlify/lib/community.ts`). */
export const BOARD_ROWS = 50
/** The models the site names a period; a person's last part is every other model. */
const NAMED = 5
const BOARD_TIMEOUT_MS = 15_000

const counted = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0

/** The site's answer as boards, or null for anything that isn't one. */
export function boardsOf(value: unknown): Boards | null {
  const periods = (value as { periods?: Record<string, unknown> } | null)?.periods
  const boardOf = (id: ClimbPeriod): ClimbBoard | null => {
    const period = periods?.[id] as { topModels?: unknown; tokens?: unknown } | undefined
    if (!Array.isArray(period?.topModels) || !Array.isArray(period.tokens)) return null
    const models = period.topModels.filter((m) => typeof m === "string").slice(0, NAMED)
    const people = (period.tokens as unknown[]).flatMap((value) => {
      const row = value as {
        login?: unknown
        models?: Record<string, unknown>
        others?: unknown
      } | null
      if (typeof row?.login !== "string") return []
      const parts = Array.from({ length: NAMED }, (_, i) =>
        i < models.length ? counted(row.models?.[models[i]]) : 0,
      )
      return [{ login: row.login, parts: [...parts, counted(row.others)] }]
    })
    return { models, people }
  }
  const [today, week, month] = [boardOf("today"), boardOf("week"), boardOf("month")]
  return today && week && month ? { today, week, month } : null
}

/** Reads the board. It is public, so it asks as anyone would; `fresh` skips the browser's copy. */
async function readBoards(fresh: boolean): Promise<Boards> {
  const response = await fetch(url("board"), {
    cache: fresh ? "reload" : "default",
    signal: AbortSignal.timeout(BOARD_TIMEOUT_MS),
  })
  if (!response.ok) throw await failure(response)
  const boards = boardsOf(await response.json())
  if (!boards) throw new Error("The leaderboard couldn't be read")
  return boards
}

/**
 * The public board: undefined while it is first read, null when it couldn't be. A read that fails
 * after one that landed keeps the board on screen. Nothing is asked until `enabled`.
 */
export function useBoards(enabled = true) {
  const [boards, setBoards] = useState<Boards | null>()
  const [asked, setAsked] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let live = true
    readBoards(asked > 0).then(
      (value) => live && setBoards(value),
      () => live && setBoards((previous) => previous ?? null),
    )
    return () => {
      live = false
    }
  }, [enabled, asked])
  const reload = useCallback(() => {
    setBoards((previous) => previous ?? undefined)
    setAsked((n) => n + 1)
  }, [])
  return { boards, reload }
}

const sameName = (one: string, other: string) => one.toLowerCase() === other.toLowerCase()

/** A member's own row in a period, by the name the board gave them. */
export const rowOf = (board: ClimbBoard, login?: string) =>
  login === undefined ? undefined : board.people.find((person) => sameName(person.login, login))

/**
 * Why a member has no tower in a period: no host has reported (`pending`), the board's copy is older
 * than their report (`soon`), they used nothing then (`nothing`), or 50 people are ahead (`below`).
 */
export type Absence = "pending" | "soon" | "nothing" | "below"

export function absenceOf(
  boards: Boards,
  period: ClimbPeriod,
  { login, totals }: Pick<Standing, "login" | "totals">,
): Absence | undefined {
  if (rowOf(boards[period], login)) return undefined
  if (totals[period] > 0) {
    const last = boards[period].people[BOARD_ROWS - 1]
    return last && totals[period] <= totalOf(last.parts) ? "below" : "soon"
  }
  const ever = Object.values(totals).some((n) => n > 0)
  return ever || Object.values(boards).some((board) => rowOf(board, login)) ? "nothing" : "pending"
}
