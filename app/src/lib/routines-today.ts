/**
 * A bot's routines still to run today: its host's cron jobs (`GET /api/jobs`) whose next run falls
 * before midnight, read on cron frames and otherwise once a minute while Threads or the profile
 * shows, or at `SAFETY_MS` while the host stream is open.
 */
import { useEffect, useEffectEvent, useMemo, useState } from "react"

import type { LaterRow } from "@/components/threads-data"
import type { Profile } from "@/lib/db"
import { READ_TIMEOUT_MS, ROUTINES_MS } from "@/lib/freshness"
import { profileSlugOf, serverRoot } from "@/lib/host-url"
import { BudgetSkipped } from "@/lib/host-budget"
import { createOriginWatches, type OriginWatch } from "@/lib/host-origin-watch"
import { useHostStream } from "@/lib/host-stream"
import { ask } from "@/lib/net-watch"
import { pluginCall } from "@/lib/plugin-info"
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

interface JobWatch {
  count: number
}

const jobWatchers = new Map<string, JobWatch>()
const jobKnown = new Map<string, Profile>()

const dueJobBot = (bot: Profile, now = Date.now()) => {
  const kept = answered.get(jobsOwner(bot))
  return !kept || now - kept.at >= ROUTINES_MS / 2
}

async function readBotJobs(
  botId: string,
  options: { background?: boolean; force?: boolean } = {},
): Promise<"done" | "skipped"> {
  const bot = jobKnown.get(botId)
  if (!bot || !jobWatchers.has(botId) || !bot.baseUrl) return "done"
  if (document.visibilityState === "hidden") return "done"
  const owner = jobsOwner(bot)
  if (!options.force && !dueJobBot(bot)) return "done"
  try {
    const response = await ask(
      `${serverRoot(bot.baseUrl)}/api/jobs?include_disabled=true`,
      {
        headers: bot.apiKey ? { Authorization: `Bearer ${bot.apiKey}` } : {},
        signal: AbortSignal.timeout(READ_TIMEOUT_MS),
      },
      options.background ? { background: true } : undefined,
    )
    if (!response.ok) return "done"
    const body = (await response.json()) as { jobs?: unknown }
    if (!jobWatchers.has(botId)) return "done"
    shareJobs(owner, Array.isArray(body.jobs) ? body.jobs : [])
    return "done"
  } catch (error) {
    if (error instanceof BudgetSkipped) return "skipped"
    // This bot's last answer stands while its host is away.
    return "done"
  }
}

async function readOriginJobsBatch(origin: OriginWatch, defaultBot: Profile) {
  const bots = [...origin.bots]
    .map((id) => jobKnown.get(id))
    .filter((bot): bot is Profile => Boolean(bot && bot.baseUrl))
  if (!bots.length) return
  const now = Date.now()
  const due = bots.filter((bot) => dueJobBot(bot, now))
  if (!due.length) return
  const query = new URLSearchParams({ include_disabled: "true" })
  for (const bot of due) query.append("profile", profileSlugOf(bot))
  try {
    const body = (await pluginCall(defaultBot, `/host/jobs?${query.toString()}`, {
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
      background: true,
    })) as { profiles?: unknown }
    const raw = body?.profiles
    const profiles = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
    for (const bot of bots) {
      if (!jobWatchers.has(bot.id)) continue
      const answer = profiles[profileSlugOf(bot)]
      if (!answer || typeof answer !== "object") continue
      const jobs = (answer as { jobs?: unknown }).jobs
      if (!Array.isArray(jobs)) continue
      shareJobs(jobsOwner(bot), jobs)
    }
  } catch {
    // An older plugin or an unreachable host: the last answer stands until one comes.
  }
}

const jobWatches = createOriginWatches({
  pollMs: ROUTINES_MS,
  frameKinds: ["cron"],
  readable: (id) => jobWatchers.has(id) && jobKnown.has(id),
  readBot: (id, background) => readBotJobs(id, background ? { background: true } : {}),
  readBatch: readOriginJobsBatch,
  wakeOnFrame: (id) => void readBotJobs(id, { force: true }),
})

const { attachBot: attachJobBot, detachBot: detachJobBot, kick: kickJobOrigin } = jobWatches

/**
 * The bot's cron jobs as its host last answered (`GET /api/jobs`, paused ones too), read on cron
 * frames and otherwise once a minute while the page that asks is on screen, or at `SAFETY_MS` while
 * the host stream is open: undefined until the first answer. A read Routines made in that minute
 * stands in for this one.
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
  useHostStream(bots)
  useEffect(() => {
    const mine = asked().filter((bot) => bot.baseUrl)
    const touched = new Set<OriginWatch>()
    const takes = mine.map((bot) => {
      const owner = jobsOwner(bot)
      const take = (whose: string) => {
        const kept = answered.get(whose)
        if (whose === owner && kept)
          setJobs((was) => (was[owner] === kept.jobs ? was : { ...was, [owner]: kept.jobs }))
      }
      told.add(take)
      take(owner)
      return take
    })
    for (const bot of mine) {
      jobKnown.set(bot.id, bot)
      const watch = jobWatchers.get(bot.id)
      if (watch) watch.count += 1
      else {
        jobWatchers.set(bot.id, { count: 1 })
        touched.add(attachJobBot(bot))
      }
    }
    for (const origin of touched) kickJobOrigin(origin)
    return () => {
      for (const take of takes) told.delete(take)
      for (const bot of mine) {
        const watch = jobWatchers.get(bot.id)
        if (!watch) continue
        watch.count -= 1
        if (watch.count > 0) continue
        jobWatchers.delete(bot.id)
        detachJobBot(bot.id)
        jobKnown.delete(bot.id)
      }
    }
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
