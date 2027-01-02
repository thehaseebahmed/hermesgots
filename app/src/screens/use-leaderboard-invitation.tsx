/**
 * The day-three leaderboard invitation in a bot's Chat (`docs/specs/leaderboard-invite.md`): who is
 * asked, when the card may stand, and what its climb does. The card and the climb load only once
 * somebody is to be asked.
 */
import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from "react"

import type { Bot } from "@/components/bots"
import type { ClimbStep } from "@/components/leaderboard-climb"
import { Presence } from "@/components/presence"
import { currentAccount, subscribeAccount } from "@/lib/account-state"
import { joinCommunity, useBoards, useCommunity } from "@/lib/community"
import { endInvitation, useInvitationDue } from "@/lib/leaderboard-invitation"
import { tell } from "@/lib/tell"

/** An open climb, and the account and bot it was opened for. */
interface Climb {
  scope: string
  step: ClimbStep
  from?: DOMRect
  busy?: boolean
  refusal?: string
}

const LeaderboardInvite = lazy(() =>
  import("@/components/leaderboard-invite").then((m) => ({ default: m.LeaderboardInvite })),
)
const LeaderboardClimb = lazy(() =>
  import("@/components/leaderboard-climb").then((m) => ({ default: m.LeaderboardClimb })),
)

export function useLeaderboardInvitation(
  bot: Bot,
  {
    quiet,
    onBoard,
  }: {
    /** Whether the chat is on screen with a reply finished and nothing else to say or ask. */
    quiet: boolean
    onBoard?: () => void
  },
) {
  const account = useSyncExternalStore(subscribeAccount, currentAccount, currentAccount)
  const due = useInvitationDue() && account.status === "signed-in"
  const { me, read, setMe } = useCommunity(due)
  const joined = me?.joined === true
  const scope = account.status === "signed-in" ? `${account.accountId} ${bot.id}` : undefined
  const [climb, setClimb] = useState<Climb>()
  // Signing out or changing bot closes it, and an answer that lands later changes nothing.
  if (climb && climb.scope !== scope) setClimb(undefined)
  const change = (next: Partial<Omit<Climb, "scope">>) =>
    setClimb((now) => (now && now.scope === scope ? { ...now, ...next } : now))
  const close = () => setClimb(undefined)
  // The site's own answer, since a cached one may be another device's past.
  const asked = due && read && me?.joined === false
  const { boards } = useBoards(asked)

  // Joined already, here or on another device: leaving later must not bring the question back.
  useEffect(() => {
    if (due && read && joined) endInvitation()
  }, [due, read, joined])

  const later = () => {
    close()
    endInvitation()
    tell("You can join later in Settings › Community")
  }
  const join = async () => {
    change({ busy: true, refusal: undefined })
    try {
      setMe(await joinCommunity())
      endInvitation()
      change({ step: "joined", busy: false })
    } catch (error) {
      change({
        busy: false,
        refusal: (error instanceof Error && error.message) || "Couldn’t join. Try again.",
      })
    }
  }

  return {
    card:
      asked && quiet ? (
        <Suspense fallback={null}>
          <LeaderboardInvite
            bot={bot}
            onOpen={(from) => scope && setClimb({ scope, step: "arrive", from })}
            onLater={later}
          />
        </Suspense>
      ) : null,
    climb: (
      <Presence>
        {climb && (
          <Suspense fallback={null}>
            <LeaderboardClimb
              step={climb.step}
              boards={boards}
              bot={bot}
              login={me?.joined ? me.login : undefined}
              provider={
                account.status === "signed-in" &&
                (account.user.provider === "github" || account.user.provider === "google")
                  ? account.user.provider
                  : undefined
              }
              from={climb.step === "joined" ? undefined : climb.from}
              busy={climb.busy}
              refusal={climb.refusal}
              onStep={(step) => change({ step })}
              onJoin={() => void join()}
              onLater={later}
              onBoard={() => {
                close()
                onBoard?.()
              }}
              onDone={close}
              onClose={close}
            />
          </Suspense>
        )}
      </Presence>
    ),
  }
}
