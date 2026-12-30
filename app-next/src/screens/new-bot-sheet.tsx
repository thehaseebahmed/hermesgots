/**
 * New bot, from Roster: a bot is made on one of your linked hosts, as today's app does it, by
 * name, with what it's for. Bots aren't linked one by one any more, only hosts: with no host yet,
 * or for another computer, the sheet shows the commands that link one. The moment a bot this device
 * hadn't seen arrives, the sheet closes on it.
 */
import { useEffect, useMemo, useState, type FormEvent } from "react"

import type { Bot } from "@/components/bots"
import { INPUT, PageSheet, SheetField } from "@/components/page-frame"
import { LinkStep } from "@/components/setup/setup"
import { hostLabel } from "@/lib/bots"
import { saveLocalProfile, type Profile } from "@/lib/db"
import { createHostProfile } from "@/lib/hermes"
import { serverRoot } from "@/lib/host-url"
import { hostBotId } from "@/lib/link-host"
import { linkedHosts } from "@/lib/linked-hosts"
import { syncNow } from "@/lib/sync"
import { cn } from "@/lib/utils"
import { useAllProfiles } from "@/lib/shared-records"
import { play } from "@/lib/sounds"

export function NewBotSheet({
  bots,
  name: offered,
  onJoined,
  onClose,
}: {
  bots: Bot[]
  /** The name a search that found nothing offered. */
  name?: string
  onJoined: (bot: Bot) => void
  onClose: () => void
}) {
  // The bots here when the sheet opened; any other one is the new bot.
  const [known] = useState(() => new Set(bots.map((b) => b.id)))
  const joined = bots.find((b) => !known.has(b.id))
  useEffect(() => {
    if (joined) onJoined(joined)
  }, [joined, onJoined])

  const profiles = useAllProfiles()
  const hosts = useMemo(() => linkedHosts(profiles ?? []), [profiles])
  const [linking, setLinking] = useState(false)

  if (profiles && (linking || hosts.length === 0)) {
    return (
      <PageSheet title="Link a host" sub="Run on your computer" onClose={onClose}>
        <LinkStep />
      </PageSheet>
    )
  }
  return (
    <PageSheet title="New bot" onClose={onClose}>
      {profiles && <CreateBot hosts={hosts} offered={offered} onLink={() => setLinking(true)} />}
    </PageSheet>
  )
}

function CreateBot({
  hosts,
  offered,
  onLink,
}: {
  hosts: Profile[]
  offered?: string
  onLink: () => void
}) {
  const [name, setName] = useState(offered ?? "")
  const [purpose, setPurpose] = useState("")
  const [hostId, setHostId] = useState(hosts[0]?.id)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const host = hosts.find((one) => one.id === hostId) ?? hosts[0]
  const trimmed = name.trim()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!host || !trimmed || saving) return
    setSaving(true)
    setError(undefined)
    try {
      const made = await createHostProfile(host, {
        name: trimmed,
        description: purpose.trim() || undefined,
      })
      if (!made.base_url || !made.api_key) {
        setError(`${made.name} was made, but its host didn’t share its address and key.`)
        play("warning")
        return
      }
      const base = serverRoot(made.base_url)
      const now = Date.now()
      const row: Profile = {
        id: hostBotId(base),
        name: made.name,
        baseUrl: `${base}/v1`,
        apiKey: made.api_key,
        model: "hermes-agent",
        botId: "bubble",
        ...(host.hostId ? { hostId: host.hostId } : {}),
        hermesProfile: made.name,
        createdAt: now,
        updatedAt: now,
      }
      await saveLocalProfile(row)
      play("add")
      await syncNow()
    } catch (failure) {
      setError(
        failure instanceof Error && failure.message ? failure.message : "Couldn’t make that bot.",
      )
      play("failure")
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      <SheetField label="Name">
        <input
          className={INPUT}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Researcher"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          disabled={saving}
        />
      </SheetField>
      <SheetField label="What it’s for" note="(optional)">
        <input
          className={INPUT}
          value={purpose}
          onChange={(event) => setPurpose(event.target.value)}
          placeholder="Reads papers and sums them up"
          disabled={saving}
        />
      </SheetField>
      <div role="radiogroup" aria-label="Host" className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Host</span>
        <div className="flex flex-col gap-1">
          {hosts.map((one) => {
            const picked = one.id === host?.id
            return (
              <button
                key={one.id}
                type="button"
                role="radio"
                aria-checked={picked}
                disabled={saving}
                onClick={() => setHostId(one.id)}
                className={cn(
                  "flex h-12 items-center gap-3 rounded-2xl px-4 text-left text-base",
                  picked ? "bg-muted" : "hover:bg-muted",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "size-4 shrink-0 rounded-full border-2",
                    picked ? "border-[5px] border-foreground" : "border-border",
                  )}
                />
                <span className="truncate">{hostLabel(one.baseUrl)}</span>
              </button>
            )
          })}
          <button
            type="button"
            onClick={onLink}
            disabled={saving}
            className="h-11 self-start rounded-full px-4 text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-muted"
          >
            Link another host
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive-ink">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={!trimmed || !host || saving}
        className="h-12 rounded-full bg-foreground text-base font-medium whitespace-nowrap text-background disabled:opacity-50"
      >
        {saving ? "Making it…" : "Make bot"}
      </button>
    </form>
  )
}
