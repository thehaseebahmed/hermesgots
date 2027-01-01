/**
 * The sheet a provider account row opens: the account's login state, the device-code sign-in the
 * host runs (its code, its portal link and the long poll that waits for the approval), and Sign
 * out through the host's own disconnect rules.
 *
 * The sheet draws nothing it did not get from the host: the code and link come from the start
 * answer, the failure message is the host's own sentence, and a login the host says cannot be
 * disconnected from here shows that sentence in place of Sign out.
 */
import { useEffect, useEffectEvent, useRef, useState } from "react"

import { Presence } from "@/components/presence"
import { AskOnce, BottomSheet, SheetHead } from "@/components/sheets"
import { Button } from "@/components/ui/button"
import { copyText, useCopied } from "@/lib/copied"
import {
  accountValue,
  NOT_CONNECTED,
  type LlmAccount,
  type LlmAccountSession,
} from "@/lib/llm-accounts"
import {
  cancelAccountLogin,
  disconnectProviderAccount,
  pollAccountLogin,
  startAccountLogin,
} from "@/lib/llm-accounts-host"
import { openLink } from "@/lib/open-link"
import type { HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"
import { play } from "@/lib/sounds"
import { tell } from "@/lib/tell"

/** What the sign-in flow is doing: drawn, not branched on anywhere else. */
export type AccountFlow =
  | { k: "idle" }
  | { k: "starting" }
  | { k: "waiting"; session: LlmAccountSession }
  | { k: "failed"; message: string }

/** How often the host's long poll holds the request while the session stays pending. */
const POLL_WAIT_SECONDS = 25

/**
 * The sheet's drawing, with its actions handed in: every shape the sheet has — signed out,
 * waiting on the code, a refused sign-in, signed in, and the host's disconnect hint where Sign
 * out would be — as the same component the sheet is. Stories draw this over fixtures.
 */
export function AccountSheetView({
  account,
  flow,
  asking,
  busy,
  copied,
  onSignIn,
  onTryAgain,
  onSignOut,
  onAsk,
  onCopy,
  onClose,
}: {
  account: LlmAccount
  flow: AccountFlow
  asking: boolean
  busy: boolean
  copied: boolean
  onSignIn: () => void
  onTryAgain: () => void
  onSignOut: () => void
  onAsk: (asking: boolean) => void
  onCopy: () => void
  onClose: () => void
}) {
  const signedIn = account.status.logged_in
  const value = accountValue(account)
  const waiting = flow.k === "waiting" ? flow.session : undefined
  const sub =
    flow.k === "waiting"
      ? "Waiting for approval"
      : flow.k === "failed"
        ? "Sign-in failed"
        : signedIn
          ? value || "Signed in"
          : NOT_CONNECTED
  return (
    <>
      <BottomSheet label={account.name} onClose={onClose}>
        <SheetHead title={account.name} sub={sub} onClose={onClose} />
        {waiting ? (
          <div className="flex flex-col gap-3 px-1 pt-1">
            <div className="flex items-center gap-2 rounded-xl border px-3 py-2">
              <span
                data-account-code
                className="flex-1 font-mono text-lg tracking-[0.2em] select-all"
              >
                {waiting.user_code}
              </span>
              <Button variant="ghost" size="sm" type="button" onClick={onCopy}>
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            <p role="status" className="text-sm text-muted-foreground">
              Waiting for approval…
            </p>
            <div className="flex items-center gap-2 pt-1">
              <span className="flex-1" />
              <Button variant="ghost" size="lg" type="button" onClick={onClose} className="h-11">
                Cancel
              </Button>
            </div>
          </div>
        ) : flow.k === "failed" ? (
          <div className="flex flex-col gap-3 px-1 pt-1">
            <p role="alert" className="text-sm text-destructive-ink">
              {flow.message}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <span className="flex-1" />
              <Button variant="ghost" size="lg" type="button" onClick={onClose} className="h-11">
                Close
              </Button>
              <Button
                variant="default"
                size="lg"
                type="button"
                onClick={onTryAgain}
                className="h-11 px-5"
              >
                Try again
              </Button>
            </div>
          </div>
        ) : signedIn ? (
          <div className="flex flex-col gap-3 px-1 pt-1">
            {account.hint ? (
              <p data-account-hint className="text-sm text-muted-foreground">
                {account.hint}
              </p>
            ) : (
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="lg"
                  type="button"
                  disabled={busy}
                  onClick={() => onAsk(true)}
                  className="h-11 text-destructive-ink hover:bg-destructive/10"
                >
                  Sign out
                </Button>
                <span className="flex-1" />
                <Button variant="ghost" size="lg" type="button" onClick={onClose} className="h-11">
                  Close
                </Button>
              </div>
            )}
            {account.hint && (
              <div className="flex items-center gap-2">
                <span className="flex-1" />
                <Button variant="ghost" size="lg" type="button" onClick={onClose} className="h-11">
                  Close
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3 px-1 pt-1">
            <div className="flex items-center gap-2">
              <span className="flex-1" />
              <Button variant="ghost" size="lg" type="button" onClick={onClose} className="h-11">
                Cancel
              </Button>
              <Button
                variant="default"
                size="lg"
                type="button"
                disabled={busy || flow.k === "starting"}
                onClick={onSignIn}
                className="h-11 px-5"
              >
                {flow.k === "starting" ? "Signing in…" : "Sign in"}
              </Button>
            </div>
          </div>
        )}
      </BottomSheet>
      <Presence>
        {asking && signedIn && !account.hint && (
          <AskOnce
            title={`Sign out of ${account.name}?`}
            body="The bot stops using this account until you sign in again."
            yes="Sign out"
            no="Keep it"
            busy={busy}
            onYes={onSignOut}
            onNo={() => onAsk(false)}
          />
        )}
      </Presence>
    </>
  )
}

/** The sheet with its host calls: starts, polls and cancels the sign-in, and signs out. */
export function AccountSheet({
  host,
  account,
  onClose,
  onSignedIn,
  onDisconnected,
}: {
  host: HostConnection
  account: LlmAccount
  onClose: () => void
  /** Called once a sign-in is approved, so the page reads the fresh block. */
  onSignedIn: () => void
  /** Called with the fresh block the host answered after a disconnect. */
  onDisconnected: (accounts: LlmAccount[]) => void
}) {
  const [flow, setFlow] = useState<AccountFlow>({ k: "idle" })
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const closed = useRef(false)
  const { copied, noteCopied } = useCopied()
  const waiting = flow.k === "waiting" ? flow.session : undefined
  const approved = useEffectEvent(() => {
    play("success")
    onSignedIn()
  })
  const declined = useEffectEvent(() => onClose())

  useEffect(() => {
    if (!waiting) return
    const session = waiting
    const controller = new AbortController()
    let stopped = false
    let settled = false
    // The code's own lifetime bounds the wait, as the host bounds its poll: a screen that never
    // hears back still says the sign-in ended instead of waiting forever.
    const expiresAt = Date.now() + Math.max(60, session.expires_in || 600) * 1000
    async function poll() {
      while (!stopped && !settled) {
        if (Date.now() > expiresAt) {
          settled = true
          setFlow({ k: "failed", message: "Sign-in timed out. Try again." })
          return
        }
        try {
          const answer = await pollAccountLogin(
            host,
            account.id,
            session.session_id,
            POLL_WAIT_SECONDS,
            controller.signal,
          )
          if (stopped) return
          if (answer.phase === "approved") {
            settled = true
            approved()
            return
          }
          if (answer.phase === "cancelled") {
            settled = true
            declined()
            return
          }
          if (answer.phase === "error") {
            settled = true
            setFlow({ k: "failed", message: answer.error_message ?? "Sign-in failed." })
            return
          }
        } catch (error) {
          if (controller.signal.aborted || stopped) return
          settled = true
          setFlow({ k: "failed", message: words(error, "Couldn’t check the sign-in.") })
          return
        }
      }
    }
    void poll()
    return () => {
      stopped = true
      controller.abort()
      // A sheet closed on a pending sign-in leaves no session running on the host. A session the
      // host already settled or dropped answers false, which is not a failure to report.
      if (!settled) void cancelAccountLogin(host, session.session_id).catch(() => undefined)
    }
  }, [waiting?.session_id, host, account.id])

  const close = () => {
    closed.current = true
    // Clearing the waiting flow lets the poll effect's cleanup be the one cancel: a second call
    // here would ask the host twice for the same closed sheet.
    if (waiting) setFlow({ k: "idle" })
    onClose()
  }

  const signIn = async () => {
    setFlow({ k: "starting" })
    try {
      const session = await startAccountLogin(host, account.id)
      // A sheet closed while the host was minting the code hands back a session it must not
      // leave running: cancel that session and open nothing.
      if (closed.current) {
        void cancelAccountLogin(host, session.session_id).catch(() => undefined)
        return
      }
      setFlow({ k: "waiting", session })
      if (session.verification_url) {
        void openLink(session.verification_url).catch(() => undefined)
      }
    } catch (error) {
      if (closed.current) return
      setFlow({ k: "idle" })
      tell.error(words(error, "Couldn’t start the sign-in."))
    }
  }

  const signOut = async () => {
    setBusy(true)
    try {
      const next = await disconnectProviderAccount(host, account.id)
      setAsking(false)
      onDisconnected(next)
      play("success")
      onClose()
    } catch (error) {
      tell.error(words(error, "Couldn’t sign out."))
      setAsking(false)
      setBusy(false)
    }
  }

  return (
    <AccountSheetView
      account={account}
      flow={flow}
      asking={asking}
      busy={busy}
      copied={copied}
      onSignIn={() => void signIn()}
      onTryAgain={() => void signIn()}
      onSignOut={() => void signOut()}
      onAsk={setAsking}
      onCopy={() => {
        if (!waiting) return
        void copyText(waiting.user_code, noteCopied)
      }}
      onClose={close}
    />
  )
}
