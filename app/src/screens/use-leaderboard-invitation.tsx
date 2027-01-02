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
  const [step, setStep] = useState<ClimbStep>()
  const [from, setFrom] = useState<DOMRect>()
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState<string>()
  // The site's own answer, since a cached one may be another device's past.
  const asked = due && read && me?.joined === false
  const { boards } = useBoards(asked)

  // Joined already, here or on another device: leaving later must not bring the question back.
  useEffect(() => {
    if (due && read && joined) endInvitation()
  }, [due, read, joined])

  const later = () => {
    setStep(undefined)
    endInvitation()
    tell("You can join later in Settings › Community")
  }
  const join = async () => {
    setBusy(true)
    setRefusal(undefined)
    try {
      setMe(await joinCommunity())
      endInvitation()
      setStep("joined")
    } catch (error) {
      setRefusal((error instanceof Error && error.message) || "Couldn’t join. Try again.")
    } finally {
      setBusy(false)
    }
  }

  return {
    card:
      asked && quiet ? (
        <Suspense fallback={null}>
          <LeaderboardInvite
            bot={bot}
            onOpen={(box) => {
              setFrom(box)
              setRefusal(undefined)
              setStep("arrive")
            }}
            onLater={later}
          />
        </Suspense>
      ) : null,
    climb: (
      <Presence>
        {step && (
          <Suspense fallback={null}>
            <LeaderboardClimb
              step={step}
              boards={boards}
              bot={bot}
              login={me?.joined ? me.login : undefined}
              provider={
                account.status === "signed-in" &&
                (account.user.provider === "github" || account.user.provider === "google")
                  ? account.user.provider
                  : undefined
              }
              from={step === "joined" ? undefined : from}
              busy={busy}
              refusal={refusal}
              onStep={setStep}
              onJoin={() => void join()}
              onLater={later}
              onBoard={() => {
                setStep(undefined)
                onBoard?.()
              }}
              onDone={() => setStep(undefined)}
              onClose={() => setStep(undefined)}
            />
          </Suspense>
        )}
      </Presence>
    ),
  }
}
