/**
 * Explicit confirmation for incoming `gots://link?url=&key=` host links. Stands outside the setup
 * gate so a fresh device can review and confirm or cancel before anything is sent or stored.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { useNavigate } from "react-router"

import {
  LinkConfirmActions,
  LinkConfirmCard,
  LinkConfirmFailed,
  LinkConfirmRow,
  LinkConfirmShell,
} from "@/components/link-confirm-layout"
import { Said } from "@/components/said"
import { isSignedIn, subscribeAccount } from "@/lib/account-state"
import {
  clearPendingHostLink,
  describeHostLink,
  peekPendingHostLink,
  type HostLinkSummary,
  type PendingHostLink,
} from "@/lib/host-link-confirm"
import { linkErrorText } from "@/lib/link-host"
import { announceHostLinked, linkHostFromInput, useSyncServer } from "@/lib/link-host-runtime"

export type HostLinkConfirmState =
  | { kind: "ask"; summary: HostLinkSummary; busy?: boolean; error?: string }
  | { kind: "missing" }

export function HostLinkConfirmView({
  state,
  onConfirm,
  onCancel,
}: {
  state: HostLinkConfirmState
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <LinkConfirmShell>
      {state.kind === "ask" ? (
        <>
          <h1 className="m-0 text-xl font-semibold text-balance">Link this host?</h1>
          <LinkConfirmCard>
            <LinkConfirmRow
              label="Host"
              value={
                state.summary.address !== state.summary.origin
                  ? state.summary.address
                  : state.summary.origin
              }
              mono
            />
            <LinkConfirmRow
              label="Connection"
              value={state.summary.schemeLabel}
              warning={state.summary.plainHttp}
              note={state.summary.plainHttp ? "Key and data travel unencrypted." : undefined}
            />
            <LinkConfirmRow label="Sync" value={state.summary.syncImpact} />
            {state.summary.sharesAccount && (
              <LinkConfirmRow label="Account" value="Shares an account host credential" />
            )}
          </LinkConfirmCard>
          {state.error && (
            <p role="alert" className="m-0 max-w-[360px] text-sm text-destructive-ink text-balance">
              <Said>{state.error}</Said>
            </p>
          )}
          <LinkConfirmActions
            confirmLabel={state.busy ? "Linking…" : "Link host"}
            busy={state.busy}
            onCancel={onCancel}
            onConfirm={onConfirm}
          />
        </>
      ) : (
        <LinkConfirmFailed said="That host link is no longer waiting." onLeave={onCancel} />
      )}
    </LinkConfirmShell>
  )
}

export function HostLinkConfirm() {
  const navigate = useNavigate()
  const syncServer = useSyncServer()
  const [pending] = useState(peekPendingHostLink)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const signedIn = useSyncExternalStore(subscribeAccount, isSignedIn)

  const mountedPendingRef = useRef<PendingHostLink | null>(null)
  useEffect(() => {
    mountedPendingRef.current = pending
    if (!pending) return
    const shown = pending
    return () => {
      if (mountedPendingRef.current === shown) mountedPendingRef.current = null
      queueMicrotask(() => {
        if (mountedPendingRef.current !== shown) clearPendingHostLink(shown)
      })
    }
  }, [pending])

  const summary = pending ? describeHostLink(pending, { syncServer, signedIn }) : null
  const cancel = () => {
    if (pending) clearPendingHostLink(pending)
    void navigate("/", { replace: true })
  }
  const confirm = async () => {
    if (!pending || !summary || busy) return
    const shareAccount = summary.sharesAccount
    setBusy(true)
    setError(undefined)
    try {
      const { bot } = await linkHostFromInput(
        { url: summary.address, key: pending.key },
        { shareAccount },
      )
      clearPendingHostLink(pending)
      await announceHostLinked(bot.name)
      void navigate("/", { replace: true })
    } catch (reason: unknown) {
      setError(linkErrorText(reason))
      setBusy(false)
    }
  }

  return (
    <HostLinkConfirmView
      state={summary ? { kind: "ask", summary, busy, error } : { kind: "missing" }}
      onConfirm={() => void confirm()}
      onCancel={cancel}
    />
  )
}
