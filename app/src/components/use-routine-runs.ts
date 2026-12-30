/**
 * The host's runs for the routine lines in a chat. A wrapped routine note carries its job id; the
 * line asks the plugin's `/cron/runs` for that job's newest runs and matches the note to one, so
 * the line can open the run and show the run's time. A marked row from an older plugin names no
 * job: the hook then reads every job's runs and names, and the row's time finds its own.
 */
import { useEffect, useState } from "react"

import type { RoutineLookup, RoutineRunChoice } from "@/chat-next/rows"
import { READ_TIMEOUT_MS } from "@/lib/freshness"
import { pluginCall, type HostConnection } from "@/lib/plugin-info"
import { routinesOf, runsByJob } from "@/lib/routine-plan"
import { readJobs, readRuns } from "@/lib/routines-host"

/** How many runs of each job the line looks through: the routines screen's own page. */
const RUNS_KEPT = 80

const EMPTY: RoutineLookup = { runs: {} }

async function jobRuns(
  host: HostConnection,
  jobId: string,
  signal: AbortSignal,
): Promise<RoutineRunChoice[]> {
  const body = await pluginCall(
    host,
    `/cron/runs?job_id=${encodeURIComponent(jobId)}&per_job=${RUNS_KEPT}`,
    { signal },
  )
  return runsByJob(body)[jobId] ?? []
}

export function useRoutineRuns(
  host: HostConnection | undefined,
  jobIds: string[],
  needAll: boolean,
): RoutineLookup {
  const baseUrl = host?.baseUrl ?? ""
  const apiKey = host?.apiKey ?? ""
  const idsKey = jobIds.join("\n")
  const key = `${baseUrl}\n${apiKey}\n${idsKey}\n${needAll}`
  const [held, setHeld] = useState<{ key: string; lookup: RoutineLookup }>()
  const current = held?.key === key ? held.lookup : undefined

  useEffect(() => {
    if (!host || (!idsKey && !needAll)) return
    let gone = false
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(READ_TIMEOUT_MS)])
    void (async () => {
      const lookup: RoutineLookup = { runs: {} }
      const ids = idsKey ? idsKey.split("\n") : []
      const answers = await Promise.allSettled(
        ids.map(async (id) => [id, await jobRuns(host, id, signal)] as const),
      )
      for (const answer of answers)
        if (answer.status === "fulfilled") lookup.runs![answer.value[0]] = answer.value[1]
      if (needAll) {
        const [runs, jobs] = await Promise.allSettled([
          readRuns(host, signal),
          readJobs(host, signal),
        ])
        if (runs.status === "fulfilled") {
          const names =
            jobs.status === "fulfilled"
              ? new Map(routinesOf({ jobs: jobs.value }).map((one) => [one.id, one.name]))
              : new Map<string, string>()
          lookup.all = Object.entries(runs.value).map(([id, one]) => ({
            id,
            name: names.get(id) ?? id,
            runs: one,
          }))
        }
      }
      if (!gone) setHeld({ key, lookup })
    })().catch(() => {
      if (!gone) setHeld({ key, lookup: EMPTY })
    })
    return () => {
      gone = true
      controller.abort()
    }
  }, [host, key, idsKey, needAll])

  return current ?? EMPTY
}
