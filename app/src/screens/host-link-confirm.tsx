/**
 * Explicit confirmation for incoming `gots://link?url=&key=` host links. Stands outside the setup
 * gate so a fresh device can review and confirm or cancel before anything is sent or stored.
 */
import { useState, useSyncExternalStore } from "react"
import { useNavigate } from "react-router"

import { Said } from "@/components/said"
import { pillButton, primaryPill } from "@/components/ui/button"
import { isSignedIn, subscribeAccount } from "@/lib/account-state"
import { db } from "@/lib/db"
import {
  clearPendingHostLink,
  describeHostLink,
  peekPendingHostLink,
  type HostLinkSummary,
} from "@/lib/host-link-confirm"
import { linkErrorText } from "@/lib/link-host"
import { linkHostFromInput, useSyncServer } from "@/lib/link-host-runtime"
import { play } from "@/lib/sounds"
import { tell } from "@/lib/tell"

export type HostLinkConfirmState =
  | { kind: "ask"; summary: HostLinkSummary; busy?: boolean; error?: string }
  | { kind: "missing" }

function Row({
  label,
  value,
  mono,
  warning,
  note,
}: {
  label: string
  value: string
  mono?: boolean
  warning?: boolean
  note?: string
}) {
  return (
    <div className="px-4 py-3">
      <dt className="text-[13px] font-semibold text-muted-foreground">{label}</dt>
      <dd
        className={`m-0 text-sm break-all ${mono ? "font-mono" : ""} ${warning ? "font-medium text-warning-ink" : ""}`}
      >
        {value}
      </dd>
      {note && <p className="mt-1 mb-0 text-[13px] text-warning-ink">{note}</p>}
    </div>
  )
}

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
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-background px-6 pt-[calc(var(--safe-top)+24px)] pb-[calc(var(--safe-bottom)+24px)] text-center text-foreground">
      {state.kind === "ask" ? (
        <>
          <h1 className="m-0 text-xl font-semibold text-balance">Link this host?</h1>
          <dl className="m-0 w-full max-w-[360px] divide-y divide-border rounded-[18px] bg-muted text-left">
            <Row
              label="Host"
              value={state.summary.address !== state.summary.origin ? state.summary.address : state.summary.origin}
              mono
            />
            <Row
              label="Connection"
              value={state.summary.schemeLabel}
              warning={state.summary.plainHttp}
              note={state.summary.plainHttp ? "Key and data travel unencrypted." : undefined}
            />
            <Row label="Sync" value={state.summary.syncImpact} />
            {state.summary.sharesAccount && (
              <Row label="Account" value="Shares an account host credential" />
            )}
          </dl>
          {state.error && (
            <p role="alert" className="m-0 max-w-[360px] text-sm text-destructive-ink text-balance">
              <Said>{state.error}</Said>
            </p>
          )}
          <div className="flex w-full max-w-[360px] gap-3">
            <button
              type="button"
              disabled={state.busy}
              onClick={onCancel}
              className={`${pillButton} flex-1 bg-secondary text-secondary-foreground disabled:opacity-50`}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={state.busy}
              onClick={onConfirm}
              className={`${primaryPill} flex-1 disabled:opacity-50`}
            >
              {state.busy ? "Linking…" : "Link host"}
            </button>
          </div>
        </>
      ) : (
        <>
          <p role="alert" className="m-0 max-w-[360px] text-lg text-balance">
            That host link is no longer waiting.
          </p>
          <button type="button" onClick={onCancel} className={primaryPill}>
            Go to Gots
          </button>
        </>
      )}
    </main>
  )
}

export function HostLinkConfirm() {
  const navigate = useNavigate()
  const syncServer = useSyncServer()
  const [pending] = useState(peekPendingHostLink)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const signedIn = useSyncExternalStore(subscribeAccount, isSignedIn)

  const summary = pending ? describeHostLink(pending, { syncServer, signedIn }) : null
  const cancel = () => {
    if (pending) clearPendingHostLink(pending)
    void navigate("/", { replace: true })
  }
  const confirm = async () => {
    if (!pending || !summary || busy) return
    setBusy(true)
    setError(undefined)
    try {
      const { bot } = await linkHostFromInput({ url: summary.address, key: pending.key })
      clearPendingHostLink(pending)
      if ((await db.settings.get("setupDone"))?.value === true) tell(`${bot.name} linked`, "connect")
      else play("connect")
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
