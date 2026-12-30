import { useCallback, useEffect, useState, type ReactNode } from "react"
import { useLiveQuery } from "dexie-react-hooks"
import { useNavigate } from "react-router"
import { FingerprintIcon } from "lucide-react"

import { RecoveryCode, UnlockSync } from "@/components/account-settings"
import { useCopiedCode } from "@/components/copied-code"
import { LeaderboardRow, SharingNotes } from "@/components/community-settings"
import { LinkBots } from "@/components/link-bots"
import { SetupStep, SetupWaiting } from "@/components/setup-step"
import { SignInButtons } from "@/components/sign-in-buttons"
import { Button } from "@/components/ui/button"
import { joinCommunity, leaveCommunity, useCommunity } from "@/lib/community"
import { db, getActiveProfile, getSettings, saveSettings } from "@/lib/db"
import { SETUP_COPY, type SetupState } from "@/lib/setup-copy"
import {
  needsBotSetup,
  setUpSync,
  syncNow,
  useSyncState,
  type PendingSetup,
  type SyncState,
} from "@/lib/sync"
import { type RefusalHold } from "@/lib/refusal"
import { useRefusal } from "@/lib/use-refusal"
import { PrfUnsupportedError, supportsPasskeys } from "@/lib/vault"

type Step = "sign-in" | "sync" | "community" | "checking" | "link"

function isAuthed({ account, vault }: SyncState) {
  return (
    account.status === "unavailable" || (account.status === "signed-in" && vault === "unlocked")
  )
}

/**
 * Keeps the app behind sign-in and unlocked sync wherever the deploy has Identity, and behind
 * linking a bot until there's one.
 */
export function SetupGate({ children }: { children: ReactNode }) {
  const sync = useSyncState()
  const onboarded = useLiveQuery(async () => (await getSettings()).onboarded ?? null, [])
  const noBots = useLiveQuery(needsBotSetup, [])
  // Signing out clears it, so a data key here means this device was set up and unlocked before.
  const unlockedBefore = useLiveQuery(async () => Boolean(await db.vault.get("key")), [])
  // A first run waiting for its code to be copied. Nothing is written until it's confirmed.
  const [setup, setSetup] = useState<PendingSetup>()

  const { account } = sync
  const waiting =
    account.status === "loading" ||
    onboarded === undefined ||
    noBots === undefined ||
    (account.status === "signed-in" && sync.vault === "unknown" && !sync.error)
  // A returning device opens at once rather than after Identity and the vault answer; if they then
  // say it's signed out or locked, setup takes over.
  if (waiting) {
    return unlockedBefore && onboarded && !noBots ? children : <SetupWaiting />
  }
  // Without Identity nothing can link, so the seed bot is set up by hand in Settings instead.
  const linking = account.status !== "unavailable" && noBots
  if (isAuthed(sync) && onboarded && !linking && !setup) return children
  return <SetupPage setup={setup} setSetup={setSetup} />
}

/**
 * First-run setup: sign in, turn on or unlock sync, save the recovery code, choose the leaderboard,
 * then link a bot from its Hermes host.
 */
function SetupPage({
  setup,
  setSetup,
}: {
  setup?: PendingSetup
  setSetup: (setup?: PendingSetup) => void
}) {
  const sync = useSyncState()
  const navigate = useNavigate()
  const profile = useLiveQuery(getActiveProfile, [])
  const [linkStep, setLinkStep] = useState<"checking" | "community" | "link">("checking")
  const [busy, setBusy] = useState(false)
  const { copied, noteCopied } = useCopiedCode(setup?.recoveryCode)
  const [reachable, setReachable] = useState(false)
  const onReachable = useCallback((ok: boolean) => setReachable(ok), [])
  // Setup's own writes — turning sync on, a passkey, the code itself — are answered by the step the
  // reader is on, above its headline.
  const refusal = useRefusal("setup")

  const { account } = sync
  const identity = account.status !== "unavailable"
  const authed = isAuthed(sync)
  const step: Step =
    account.status === "signed-out" ? "sign-in" : !authed || setup ? "sync" : linkStep

  // Once in, a returning user's bots arrive through sync and there's nothing left to set up.
  useEffect(() => {
    if (!authed || setup) return
    let cancelled = false
    void (async () => {
      await syncNow()
      if (cancelled) return
      if (!identity) return void (await saveSettings({ onboarded: true }))
      const { onboarded } = await getSettings()
      if (onboarded === undefined) await saveSettings({ onboarded: !(await needsBotSetup()) })
      if (!cancelled) setLinkStep("community")
    })()
    return () => {
      cancelled = true
    }
  }, [authed, setup, identity])

  const turnOn = async () => {
    setBusy(true)
    let started: PendingSetup | undefined
    if (
      await refusal.write("turn on sync", async () => {
        started = await setUpSync()
      })
    )
      setSetup(started)
    setBusy(false)
  }

  const onAddPasskey = async () => {
    if (!setup) return
    setBusy(true)
    await refusal.write("add a passkey", async () => {
      try {
        await setup.addPasskey()
      } catch (error) {
        // Backing out of the prompt, or an authenticator that can't do PRF, is a choice to go on
        // with the code alone rather than a failure of the step.
        const chosen =
          (error instanceof DOMException && error.name === "NotAllowedError") ||
          error instanceof PrfUnsupportedError
        if (!chosen) throw error
      }
    })
    setBusy(false)
  }

  const save = async () => {
    if (!setup) return
    setBusy(true)
    if (await refusal.write("save that", () => setup.confirm())) setSetup(undefined)
    setBusy(false)
  }

  const finish = async () => {
    await saveSettings({ onboarded: true })
    navigate("/", { replace: true })
  }

  if (step === "checking") return <SetupWaiting character={profile?.botId} />

  if (step === "sign-in") {
    return (
      <SetupStep
        step={1}
        character={profile?.botId}
        copy={SETUP_COPY["sign-in"]}
        hold={refusal}
        foot={
          account.status === "signed-out" ? (
            <SignInButtons providers={account.providers} />
          ) : undefined
        }
      />
    )
  }

  // Sync is one step with four faces — still finding out, off, locked, and the recovery code it
  // issues — and the dots stay on step 2 whichever one it shows. The gate holds the loader while the
  // device is still finding out, so a reachable `unknown` here is a vault read that failed: that is
  // said in its own words, with a way to ask again, rather than wearing the turn-on step's.
  if (step === "sync") {
    const face: SetupState =
      sync.vault === "missing" ? "turn-on" : sync.vault === "locked" ? "unlock" : "sync-error"
    if (setup) {
      return (
        <SetupStep
          step={2}
          character={profile?.botId}
          copy={SETUP_COPY["recovery-code"]}
          hold={refusal}
          action={{ label: "Continue", disabled: !copied || busy, onClick: save }}
        >
          <RecoveryCode code={setup.recoveryCode} copied={copied} onCopied={noteCopied} />
          {supportsPasskeys() && (
            <Button
              variant="outline"
              size="lg"
              className="h-11"
              disabled={busy}
              onClick={onAddPasskey}
            >
              <FingerprintIcon data-icon="inline-start" />
              Add a passkey
            </Button>
          )}
        </SetupStep>
      )
    }
    return (
      <SetupStep
        step={2}
        character={profile?.botId}
        copy={SETUP_COPY[face]}
        hold={refusal}
        action={
          face === "turn-on"
            ? {
                label: "Turn on sync",
                icon: <FingerprintIcon data-icon="inline-start" />,
                disabled: busy,
                onClick: turnOn,
              }
            : face === "sync-error"
              ? { label: "Try again", disabled: busy, onClick: () => void syncNow() }
              : undefined
        }
      >
        {face === "unlock" && (
          <div className="flex flex-col gap-3">
            <UnlockSync wide />
          </div>
        )}
        {sync.error && (
          <p className="text-center text-sm text-destructive" role="alert">
            {sync.error}
          </p>
        )}
      </SetupStep>
    )
  }

  if (step === "community") {
    return (
      <CommunityStep character={profile?.botId} hold={refusal} onDone={() => setLinkStep("link")} />
    )
  }

  return (
    <SetupStep
      step={4}
      character={profile?.botId}
      copy={SETUP_COPY.link}
      hold={refusal}
      action={{ label: "Start chatting", disabled: !reachable, onClick: finish }}
    >
      <LinkBots onReachable={onReachable} />
    </SetupStep>
  )
}

/**
 * Joining the leaderboard is on by default, so a new user is counted unless they turn it off here.
 * Settings > Community can still leave it later.
 *
 * The write is the page's, through the hold the step draws: a host that refused says so above the
 * headline, and the step stays where it is rather than advancing over a choice that was never saved.
 */
function CommunityStep({
  character,
  hold,
  onDone,
}: {
  character?: string
  hold: RefusalHold
  onDone: () => void
}) {
  const { me, setMe } = useCommunity()
  const [on, setOn] = useState(true)
  const [busy, setBusy] = useState(false)
  const joined = me?.joined === true

  const next = async () => {
    setBusy(true)
    const landed = await hold.write("change the leaderboard", async () => {
      // Nothing is sent before this device has read its standing (`undefined`); a read that failed
      // (`null`) is compared as not-joined, so the switch's position is what is sent.
      if (me !== undefined && on !== joined) {
        setMe(on ? await joinCommunity() : await leaveCommunity())
      }
    })
    setBusy(false)
    if (landed) onDone()
  }

  return (
    <SetupStep
      step={3}
      character={character}
      copy={SETUP_COPY.leaderboard}
      cardBody={<SharingNotes />}
      hold={hold}
      // The read is what the choice is compared against, so the step waits for it: advancing before
      // it lands would carry a switch the account never heard about.
      action={{ label: "Continue", disabled: busy || me === undefined, onClick: next }}
    >
      <LeaderboardRow
        id="community-setup"
        checked={on}
        disabled={busy}
        shownAs={joined ? me.login : undefined}
        onCheckedChange={setOn}
      />
    </SetupStep>
  )
}
