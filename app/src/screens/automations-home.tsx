/**
 * The host's automations on the Routines home. They belong to the host and only its main profile's
 * key opens them, so another bot of that host reads and writes them as the main one, where this
 * device has it linked.
 */
import { PlusIcon } from "lucide-react"
import { useEffect, useMemo, useState } from "react"

import { RoutineRow } from "@/components/routine-parts"
import { PillButton, SectionHead } from "@/components/page-frame"
import { whenWords, type Automation } from "@/lib/automation-plan"
import { AUTOMATIONS_FEATURE, createAutomation, listAutomations } from "@/lib/automations-host"
import type { Profile } from "@/lib/db"
import { READ_TIMEOUT_MS, ROUTINES_MS } from "@/lib/freshness"
import { hostOriginUrl, multiplexedProfile } from "@/lib/host-url"
import { PluginRefused, usePluginInfo, type HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"
import { onReconnect } from "@/lib/reach"
import { clockOf, dayOf } from "@/lib/routine-plan"
import { useAllProfiles } from "@/lib/shared-records"
import { tell } from "@/lib/tell"
import { useWorkflowsShown } from "@/lib/use-developer-settings"
import { useMinute } from "@/lib/use-minute"
import { useOnline } from "@/lib/use-reach"

const BUSY_MS = 5_000

const connectionOf = ({ baseUrl, apiKey }: Profile): HostConnection => ({ baseUrl, apiKey })

/** The bot's own connection, then the one its host's main bot has, if that is another. */
function useConnections(botId: string) {
  const profiles = useAllProfiles()
  const own = profiles?.find((p) => p.id === botId)
  const main =
    own &&
    profiles?.find(
      (p) =>
        p.id !== own.id &&
        !p.disabled &&
        !multiplexedProfile(p.baseUrl) &&
        hostOriginUrl(p.baseUrl) === hostOriginUrl(own.baseUrl),
    )
  const ownKey = own && JSON.stringify(connectionOf(own))
  const mainKey = main && JSON.stringify(connectionOf(main))
  return useMemo(
    () => ({
      own: ownKey ? (JSON.parse(ownKey) as HostConnection) : undefined,
      main: mainKey ? (JSON.parse(mainKey) as HostConnection) : undefined,
    }),
    [ownKey, mainKey],
  )
}

/** The list, and the connection that opened it; no connection where no key of ours may. */
async function readThrough({ own, main }: { own: HostConnection; main?: HostConnection }) {
  for (const host of main ? [own, main] : [own]) {
    try {
      return { host, list: await listAutomations(host, AbortSignal.timeout(READ_TIMEOUT_MS)) }
    } catch (error) {
      if (!(error instanceof PluginRefused && error.code === "not_default_profile")) throw error
    }
  }
  return {}
}

export interface HostAutomations {
  /** The connection that opens them. */
  host?: HostConnection
  list?: Automation[]
  /** This bot shows none: its host has none to offer, or no key here may open them. */
  none: boolean
  failed: boolean
  reread: () => void
}

/** Read while it shows: once a minute, and every few seconds while one runs. */
// oxlint-disable-next-line react/only-export-components
export function useHostAutomations(botId: string, onScreen: boolean): HostAutomations {
  const { own, main } = useConnections(botId)
  const workflows = useWorkflowsShown()
  const enabled = workflows === true
  const info = usePluginInfo(onScreen && enabled ? own : undefined)
  const offered = enabled && info?.features.includes(AUTOMATIONS_FEATURE)
  const key = JSON.stringify([own, main])
  const [held, setHeld] = useState<{
    key: string
    host?: HostConnection
    list?: Automation[]
    none?: boolean
    failed?: boolean
  }>()
  const mine = held?.key === key ? held : undefined
  const [round, setRound] = useState(0)
  const running = mine?.list?.some((a) => a.last_run?.state === "running")
  const online = useOnline()
  useEffect(() => onReconnect(() => setRound((n) => n + 1)), [])
  useEffect(() => {
    if (!own || !onScreen || !enabled || !offered) return
    let gone = false
    let timer: number | undefined
    const read = async () => {
      if (document.visibilityState === "visible") {
        try {
          const { host, list } = await readThrough({ own, main })
          if (!gone) setHeld({ key, host, list, none: !host })
        } catch {
          if (!gone) setHeld((was) => ({ ...(was?.key === key ? was : {}), key, failed: true }))
        }
      }
      if (!gone && online)
        timer = window.setTimeout(() => void read(), running ? BUSY_MS : ROUTINES_MS)
    }
    void read()
    return () => {
      gone = true
      window.clearTimeout(timer)
    }
  }, [own, main, key, onScreen, enabled, offered, running, online, round])
  return {
    host: enabled ? mine?.host : undefined,
    list: enabled ? mine?.list : undefined,
    none: workflows === false || (info ? !offered || Boolean(mine?.none) : false),
    failed: enabled && (info === null || Boolean(mine?.failed)),
    reread: () => setRound((n) => n + 1),
  }
}

/** One host's automations as rows, with the way to make one. */
export function AutomationsSection({
  name = "Automations",
  host,
  list,
  onOpen,
}: {
  name?: string
  host: HostConnection
  list: Automation[]
  onOpen: (id: string) => void
}) {
  const now = useMinute()
  const [making, setMaking] = useState(false)
  const make = async () => {
    setMaking(true)
    try {
      const made = await createAutomation(host, {
        name: "New automation",
        when: { kind: "hand" },
        first: "",
        steps: [],
      })
      onOpen(made.id)
    } catch (error) {
      tell(words(error, "Couldn’t make it"), "failure")
    } finally {
      setMaking(false)
    }
  }
  return (
    <section aria-label={name} className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <SectionHead name={name} dot="bg-foreground/70" count={list.length} />
        <PillButton size={44} disabled={making} onClick={() => void make()}>
          <PlusIcon aria-hidden className="size-4" />
          New automation
        </PillButton>
      </div>
      <div className="flex flex-col divide-y divide-border">
        {list.map((a) => {
          const running = a.last_run?.state === "running"
          const failed = a.last_run?.state === "failed"
          const next = a.on && a.next_at !== null ? a.next_at : undefined
          const standing = a.on ? "On" : "Off"
          const day = running ? "Running" : next !== undefined ? dayOf(next, now) : standing
          return (
            <RoutineRow
              key={a.id}
              spin={running}
              clock={!running && next !== undefined ? clockOf(next) : undefined}
              day={day}
              name={a.name}
              // Said once: the day column already does where there is no time to show.
              sub={[whenWords(a.when), day !== standing && standing, failed && "Last run failed"]
                .filter(Boolean)
                .join(" · ")}
              faded={!a.on}
              onOpen={() => onOpen(a.id)}
            />
          )
        })}
      </div>
    </section>
  )
}
