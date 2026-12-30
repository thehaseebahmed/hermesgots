import { useCallback, useEffect, useMemo, useState } from "react"
import { useLiveQuery } from "dexie-react-hooks"
import { RotateCwIcon, ServerIcon } from "lucide-react"

import { linkHostItem } from "@/components/chat/bar-menu"
import { CopyBlock } from "@/components/copy-block"
import { Popup, PopupContent, PopupHeader, PopupTitle } from "@/components/popup"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { db, type Profile } from "@/lib/db"
import { botsLine, hostGroups, type HostGroup } from "@/lib/host-peers-pure"
import {
  linkCommands,
  linkProfileCommand,
  mintLinkCode,
  useReachable,
  type LinkCode,
} from "@/lib/registry"
import { refreshBots, useSyncState } from "@/lib/sync"
import { cn } from "@/lib/utils"

/** While linking, the registry is read this often, so a bot shows up moments after it links. */
const POLL_MS = 3000

/** One code per app run until it expires, so reopening the sheet shows the same command. */
let current: LinkCode | undefined
let minting: Promise<LinkCode> | undefined

function mint() {
  minting ??= mintLinkCode().finally(() => {
    minting = undefined
  })
  return minting
}

/**
 * The commands that link a host, with a fresh link code, and the hosts linked so far, each checked
 * from this device through its bots. `onReachable` reports whether any of their bots answers.
 */
export function LinkBots({ onReachable }: { onReachable?: (reachable: boolean) => void }) {
  const [code, setCode] = useState(() =>
    current && current.expiresAt - Date.now() > 60_000 ? current : undefined,
  )
  const [error, setError] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  // A link is the host's, and every profile it serves arrives as a bot of it (ADR 0246), so the list
  // under the commands is hosts: a host's own row answers for the bots it brought (ADR 0251).
  const linked = useLiveQuery(() => db.profiles.filter((p) => Boolean(p.hostId)).toArray(), [])
  const hosts = useMemo(() => hostGroups(linked ?? []), [linked])
  const [answers, setAnswers] = useState<Record<string, boolean>>({})
  const { registryError, vault } = useSyncState()
  const answered = useCallback((id: string, ok: boolean) => {
    setAnswers((state) => (state[id] === ok ? state : { ...state, [id]: ok }))
  }, [])

  useEffect(() => {
    if (code) {
      const timer = window.setTimeout(
        () => setCode(undefined),
        code.expiresAt - Date.now() - 60_000,
      )
      return () => window.clearTimeout(timer)
    }
    let cancelled = false
    mint().then(
      (minted) => {
        current = minted
        if (!cancelled) setCode(minted)
      },
      (reason) => !cancelled && setError(reason instanceof Error ? reason.message : String(reason)),
    )
    return () => {
      cancelled = true
    }
  }, [code, attempt])

  useEffect(() => {
    void refreshBots()
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshBots()
    }, POLL_MS)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    onReachable?.(Boolean(linked?.some((bot) => !bot.disabled && answers[bot.id])))
  }, [linked, answers, onReachable])

  return (
    <div className="flex flex-col gap-5">
      <div className="space-y-2 text-sm">
        {code ? (
          <CopyBlock label="Copy link commands" text={linkCommands(code.code)} />
        ) : error ? (
          <div className="flex items-center gap-2 rounded-2xl bg-muted p-3">
            <p className="flex-1 text-center text-destructive" role="alert">
              {error}
            </p>
            <Button
              variant="ghost"
              className="h-11"
              onClick={() => {
                setError(undefined)
                setAttempt((n) => n + 1)
              }}
            >
              <RotateCwIcon data-icon="inline-start" />
              Retry
            </Button>
          </div>
        ) : (
          <div className="flex h-20 items-center justify-center rounded-2xl bg-muted">
            <Spinner />
          </div>
        )}
      </div>
      {code && (
        <div className="space-y-2 text-sm">
          <p>For each other profile:</p>
          <CopyBlock label="Copy profile command" text={linkProfileCommand(code.code)} />
        </div>
      )}
      <ul className="flex flex-col gap-2" aria-live="polite">
        {hosts.map((host) => (
          <LinkedHost key={host.key} group={host} answers={answers} onAnswer={answered} />
        ))}
        {/* Nothing is said until the read lands: an empty list before it is a device with no link,
            which is not what a pending read says. */}
        {linked !== undefined && hosts.length === 0 && (
          <li className="flex min-h-14 items-center gap-3 rounded-2xl border border-dashed border-foreground/25 px-3 text-sm text-muted-foreground">
            <Spinner />
            Waiting for a host to link…
          </li>
        )}
        {linked !== undefined && hosts.length === 0 && (registryError || vault !== "unlocked") && (
          <li className="text-sm text-destructive" role="alert">
            {registryError ?? "Sync is locked on this device."}
          </li>
        )}
      </ul>
    </div>
  )
}

/**
 * One host's row: its name, how many of its bots this device holds, and whether it answers. A host is
 * reached at its bots' addresses, so the row asks each of them and speaks for the host.
 */
function LinkedHost({
  group,
  answers,
  onAnswer,
}: {
  group: HostGroup<Profile>
  answers: Record<string, boolean>
  onAnswer: (id: string, ok: boolean) => void
}) {
  const bots = group.bots
  const on = bots.filter((bot) => !bot.disabled)
  // Ready as soon as one bot answers, away only once every bot that could answer has not, and still
  // checking while one is unanswered — which is what the host itself would say.
  const ok = !on.length
    ? undefined
    : on.some((bot) => answers[bot.id])
      ? true
      : on.every((bot) => answers[bot.id] === false)
        ? false
        : undefined

  return (
    <li className="flex min-h-14 items-center gap-3 rounded-2xl bg-muted/60 px-3 py-2">
      {bots.map((bot) => (
        <Answer key={bot.id} profile={bot} onAnswer={onAnswer} />
      ))}
      <ServerIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{group.label}</p>
        <p className={cn("truncate text-xs text-muted-foreground", ok === false && "text-warning")}>
          {on.length === 0
            ? botsLine(bots)
            : `${botsLine(bots)} · ${ok === true ? "Ready" : ok === false ? "Can't reach it from this device" : "Checking…"}`}
        </p>
      </div>
      <span
        aria-hidden
        className={cn(
          "size-2 shrink-0 rounded-full bg-muted-foreground/40",
          ok && "bg-success",
          ok === false && "bg-warning",
        )}
      />
    </li>
  )
}

/**
 * One bot's health check, reported to its host's row. It draws nothing: the sheet lists hosts, and a
 * host only answers through the bots that stand on it.
 */
function Answer({
  profile,
  onAnswer,
}: {
  profile: Profile
  onAnswer: (id: string, ok: boolean) => void
}) {
  const ok = useReachable(profile)
  useEffect(() => {
    if (ok !== undefined) onAnswer(profile.id, ok)
  }, [ok, profile.id, onAnswer])
  return null
}

export function LinkSheet({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Popup open={open} onOpenChange={onOpenChange}>
      <PopupContent className="max-h-[90dvh]">
        <PopupHeader className="pb-2">
          <PopupTitle>Link a host</PopupTitle>
        </PopupHeader>
        <div className="px-6">{open && <LinkBots />}</div>
      </PopupContent>
    </Popup>
  )
}

/**
 * The Chat list's link row and the sheet it opens; Settings' hosts group opens the same `LinkSheet`.
 */
export function useLinkHost() {
  const [open, setOpen] = useState(false)
  return {
    item: linkHostItem(() => setOpen(true)),
    sheet: <LinkSheet open={open} onOpenChange={setOpen} />,
  }
}
