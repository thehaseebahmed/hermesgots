import { useEffect, useState } from "react"

import { callFunction, failure, functionUrl } from "@/lib/account"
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

/** Forgets the last standing, so the next account on this device never opens on this one's. */
export function forgetCommunity() {
  writeLocal(CACHE_KEY, null)
}

async function send(method: string, route: string, body?: unknown) {
  const response = await callFunction(method, url(route), body)
  if (!response.ok) throw await failure(response)
  const me = (await response.json()) as Me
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
    }
  }, [enabled])
  return { me, read, setMe }
}
