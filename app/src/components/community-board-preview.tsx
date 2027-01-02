/**
 * Settings › Community's storyboard: the live page's own parts over sample people. Nothing here reaches
 * the board; joining, leaving and renaming answer from the sample.
 */
import { useMemo, useState } from "react"

import type { Boards, Me } from "@/lib/community"
import { totalOf, type ClimbBoard } from "@/lib/leaderboard-climb"
import { BOTS } from "./bots"
import { CommunityPage, type CommunityActions } from "./community-settings"
import { HubScope } from "./hub-scope"
import { BOARD } from "./leaderboard-invite-data"

export type CommunityBoardMoment = "solo" | "community" | "visitor" | "pending" | "crowd" | "failed"

const VIEWER = "marlowe"
const PEERS = new Set(["tidepool", "kestrel", "lumen"])

const each = (change: (board: ClimbBoard) => ClimbBoard): Boards => ({
  today: change(BOARD.today),
  week: change(BOARD.week),
  month: change(BOARD.month),
})

/** Fifty people, each sample person again and again at a smaller total. */
const crowded = ({ models, people }: ClimbBoard): ClimbBoard => ({
  models,
  people: [1, 0.55, 0.21, 0.04, 0.002].flatMap((share, lap) =>
    people.map(({ login, parts }) => ({
      login: lap ? `${login}-${lap + 1}` : login,
      parts: parts.map((n) => Math.round(n * share)),
    })),
  ),
})

const totalsOf = (login: string) => {
  const of = (board: ClimbBoard) =>
    totalOf(board.people.find((p) => p.login === login)?.parts ?? [])
  return { today: of(BOARD.today), week: of(BOARD.week), month: of(BOARD.month) }
}

const member = (totals = totalsOf(VIEWER)): Me => ({
  joined: true,
  login: VIEWER,
  via: "github",
  totals,
})

const ACTIONS: CommunityActions = {
  join: () => Promise.resolve(member({ today: 0, week: 0, month: 0 })),
  leave: () => Promise.resolve({ joined: false }),
  rename: () => Promise.resolve(member()),
}

export function CommunityBoardPreview({ start = "community" }: { start?: CommunityBoardMoment }) {
  const [me, setMe] = useState<Me>(() =>
    start === "visitor"
      ? { joined: false }
      : start === "pending"
        ? member({ today: 0, week: 0, month: 0 })
        : member(),
  )
  const boards = useMemo(() => {
    if (start === "failed") return null
    if (start === "crowd") return each(crowded)
    return each(({ models, people }) => ({
      models,
      people: people.filter(
        ({ login }) =>
          (login === VIEWER && (start === "solo" || start === "community")) ||
          (start !== "solo" && PEERS.has(login)),
      ),
    }))
  }, [start])
  return (
    <HubScope bot={BOTS[0]} className="h-full overflow-y-auto bg-background text-foreground">
      <main className="mx-auto flex max-w-[960px] flex-col gap-6 px-4 pt-[max(1.25rem,var(--safe-top))] pb-[max(1.25rem,var(--safe-bottom))] sm:px-8 sm:pt-10">
        <h1 className="px-1 text-[26px] leading-tight font-semibold tracking-tight">Community</h1>
        <CommunityPage
          me={me}
          boards={boards}
          actions={ACTIONS}
          onMe={setMe}
          onRetry={() => undefined}
        />
      </main>
    </HubScope>
  )
}
