/**
 * A bot's routines still to run today: its host's cron jobs (`GET /api/jobs`) whose next run falls
 * before midnight, read once a minute while Threads or the profile shows.
 */
import { useEffect, useEffectEvent, useMemo, useState } from "react"

import type { LaterRow } from "@/components/threads-data"
import type { Profile } from "@/lib/db"
import { READ_TIMEOUT_MS, ROUTINES_MS } from "@/lib/freshness"
import { serverRoot } from "@/lib/host-url"
import { ask } from "@/lib/net-watch"
import { timeOf } from "@/lib/routine-plan"
import { timeWords } from "./format.ts"

/** The jobs whose next run is between now and midnight, soonest first. */
export function laterToday(jobs: unknown[], now = Date.now()): LaterRow[] {
  return laterRuns(jobs, now).map(({ at: _at, ...row }) => row)
}

/** The same rows with the moment each runs, for a list that puts several bots' in one order. */
export function laterRuns(jobs: unknown[], now = Date.now()): (LaterRow & { at: number })[] {
  const midnight = new Date(now)
  midnight.setHours(24, 0, 0, 0)
  return jobs
    .flatMap((raw) => {
      const job = (raw ?? {}) as Record<string, unknown>
      const at = timeOf(job.next_run_at)
      if (typeof job.id !== "string" || job.enabled === false || !at) return []
      if (at < now || at >= midnight.getTime()) return []
      const spec = (job.schedule && typeof job.schedule === "object" ? job.schedule : {}) as Record<
        string,
        unknown
      >
      const display = job.schedule_display ?? spec.display ?? spec.expr
      return [
        {
          id: job.id,
          title: (typeof job.name === "string" && job.name) || job.id,
          line: typeof display === "string" ? display : "",
          at,
        },
      ]
    })
    .sort((a, b) => a.at - b.at)
    .map((row) => ({
      ...row,
      time: timeWords(row.at, undefined, { hour: "numeric", minute: "2-digit" }),
    }))
}

/** Each bot's jobs as its host last answered, whoever asked, so the host is asked once. */
const answered = new Map<string, { at: number; jobs: unknown[] }>()
const told = new Set<(owner: string) => void>()

/** Whose jobs these are: a bot on a host. Another bot's answer is never this one's. */
export const jobsOwner = (bot: Pick<Profile, "id" | "baseUrl">) => `${bot.id}\n${bot.baseUrl}`

/** Keeps a host's answer for every page that reads the same bot's jobs. */
export function shareJobs(owner: string, jobs: unknown[]) {
  answered.set(owner, { at: Date.now(), jobs })
  for (const tell of told) tell(owner)
}

/**
 * The bot's cron jobs as its host last answered (`GET /api/jobs`, paused ones too), read once a
 * minute while the page that asks is on screen: undefined until the first answer. A read Routines
 * made in that minute stands in for this one.
 */
export function useHostJobs(bot: Profile | undefined): unknown[] | undefined {
  const one = useMemo(() => (bot ? [bot] : NO_BOTS), [bot])
  // Another bot's answer is never this one's, even on the same host.
  return useBotsJobs(one).get(bot?.id ?? "")
}

const NO_BOTS: Profile[] = []

/** Every given bot's cron jobs, by its id, each host asked on its own so one away holds up none. */
export function useBotsJobs(bots: Profile[]): Map<string, unknown[]> {
  const [jobs, setJobs] = useState<Record<string, unknown[]>>({})
  // A bot's record is rewritten often; only who it is and how it is reached start a new read.
  const signature = bots.map((b) => `${jobsOwner(b)}\n${b.apiKey}`).join("\n\n")
  const asked = useEffectEvent(() => bots)
  useEffect(() => {
    const stops = asked()
      .filter((bot) => bot.baseUrl)
      .map((bot) => {
        const owner = jobsOwner(bot)
        let gone = false
        const take = (whose: string) => {
          const kept = answered.get(whose)
          if (whose === owner && kept && !gone)
            setJobs((was) => (was[owner] === kept.jobs ? was : { ...was, [owner]: kept.jobs }))
        }
        told.add(take)
        take(owner)
        const read = async () => {
          if (document.visibilityState !== "visible") return
          const kept = answered.get(owner)
          if (kept && Date.now() - kept.at < ROUTINES_MS / 2) return
          try {
            const response = await ask(
              `${serverRoot(bot.baseUrl)}/api/jobs?include_disabled=true`,
              {
                headers: bot.apiKey ? { Authorization: `Bearer ${bot.apiKey}` } : {},
                signal: AbortSignal.timeout(READ_TIMEOUT_MS),
              },
            )
            if (!response.ok) return
            const body = (await response.json()) as { jobs?: unknown }
            if (!gone) shareJobs(owner, Array.isArray(body.jobs) ? body.jobs : [])
          } catch {
            // This bot's last answer stands while its host is away.
          }
        }
        void read()
        const timer = setInterval(() => void read(), ROUTINES_MS)
        return () => {
          gone = true
          told.delete(take)
          clearInterval(timer)
        }
      })
    return () => stops.forEach((stop) => stop())
  }, [signature])
  return useMemo(() => {
    const byBot = new Map<string, unknown[]>()
    for (const bot of bots) {
      const mine = jobs[jobsOwner(bot)]
      if (mine) byBot.set(bot.id, mine)
    }
    return byBot
  }, [bots, jobs])
}
