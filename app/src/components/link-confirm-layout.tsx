/**
 * Shared standalone confirmation layout used by `HermesReturn` (`/link/return`) and
 * `HostLinkConfirm` (`/link/confirm`) so both screens keep identical spacing, card rows, buttons
 * and alert styling.
 */
import type { ReactNode } from "react"

import { Said } from "@/components/said"
import { pillButton, primaryPill } from "@/components/ui/button"

export function LinkConfirmShell({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-background px-6 pt-[calc(var(--safe-top)+24px)] pb-[calc(var(--safe-bottom)+24px)] text-center text-foreground">
      {children}
    </main>
  )
}

export function LinkConfirmCard({ children }: { children: ReactNode }) {
  return (
    <dl className="m-0 w-full max-w-[360px] divide-y divide-border rounded-[18px] bg-muted text-left">
      {children}
    </dl>
  )
}

export function LinkConfirmRow({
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

export function LinkConfirmActions({
  confirmLabel,
  cancelLabel = "Cancel",
  busy,
  onCancel,
  onConfirm,
}: {
  confirmLabel: string
  cancelLabel?: string
  busy?: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <div className="flex w-full max-w-[360px] gap-3">
      <button
        type="button"
        disabled={busy}
        onClick={onCancel}
        className={`${pillButton} flex-1 bg-secondary text-secondary-foreground disabled:opacity-50`}
      >
        {cancelLabel}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={onConfirm}
        className={`${primaryPill} flex-1 disabled:opacity-50`}
      >
        {confirmLabel}
      </button>
    </div>
  )
}

export function LinkConfirmFailed({ said, onLeave }: { said: string; onLeave: () => void }) {
  return (
    <>
      <p role="alert" className="m-0 max-w-[360px] text-lg text-balance">
        <Said>{said}</Said>
      </p>
      <button type="button" onClick={onLeave} className={primaryPill}>
        Go to Gots
      </button>
    </>
  )
}
