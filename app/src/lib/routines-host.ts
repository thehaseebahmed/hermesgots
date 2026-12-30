/**
 * A bot's routines on its host: the official cron routes of Hermes's API server (`/api/jobs`), and
 * the Gots plugin's run history (`/cron/runs`) and edit (`/cron/jobs/<id>`), since a browser can't
 * send the server's own `PATCH`. A run's transcript is read from its session, as any chat's is.
 * Every answer is read by `lib/routine-plan.ts`.
 */
import { foldTurns, type Row } from "@/chat-next/fold"
import { readNewest, readTranscript, type Connection } from "@/chat-next/api"
import { READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from "@/lib/freshness"
import { readAnswer } from "@/lib/host-answers"
import { serverRoot } from "@/lib/host-url"
import { PluginRefused, pluginCall, type HostConnection } from "@/lib/plugin-info"
import { hostRequest } from "@/lib/plugin-request"
import {
  routineOf,
  routinesOf,
  runsByJob,
  saidWords,
  type HostRoutine,
  type HostRun,
  type RoutineBody,
} from "@/lib/routine-plan"

/** The features each part of Routines needs from the host's `/info`. */
export const ROUTINE_FEATURES = {
  /** Each routine's last runs: the strips, the run list and a run's transcript. */
  runs: "cron_runs",
  /** Editing a routine; making, pausing, running and deleting one need only the server. */
  edit: "routine_edit",
} as const

/**
 * How many runs of each routine the host is asked for: enough to fill a full-width run strip at
 * the widest layout, so the bar is as wide as the card it stands in rather than a fixed 24.
 */
export const RUNS_KEPT = 80

const jobs = (host: HostConnection, route = "") => `${serverRoot(host.baseUrl)}/api/jobs${route}`
const job = (host: HostConnection, id: string, route = "") =>
  jobs(host, `/${encodeURIComponent(id)}${route}`)

async function server(
  host: HostConnection,
  url: string,
  { method, body, signal }: { method?: string; body?: unknown; signal?: AbortSignal } = {},
) {
  // Through the one host request, so a device with no network is refused before anything is sent and
  // this host is marked away or back by what came of it (`reach.ts`, ADR 0291).
  const response = await hostRequest(host, url, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: {
      ...(host.apiKey ? { Authorization: `Bearer ${host.apiKey}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal:
      signal ??
      AbortSignal.timeout(method || body !== undefined ? WRITE_TIMEOUT_MS : READ_TIMEOUT_MS),
  })
  if (!response.ok) {
    let said: string | undefined
    try {
      const answer = (await response.json()) as { error?: string | { message?: string } }
      said = typeof answer.error === "string" ? answer.error : answer.error?.message
    } catch {
      // Not JSON.
    }
    throw new PluginRefused(said ?? `The host answered ${response.status}.`, response.status)
  }
  return response.json().catch(() => ({})) as Promise<unknown>
}

/** The host's jobs as it sent them, paused ones too: what Threads and Routines both read, and what a
 *  routine's own page draws. Kept on the device like every other host read. */
export async function readJobs(host: HostConnection, signal?: AbortSignal): Promise<unknown[]> {
  const { value } = await readAnswer(host.baseUrl, "routines", "jobs", async () => {
    const body = (await server(host, jobs(host, "?include_disabled=true"), { signal })) as {
      jobs?: unknown
    } | null
    return Array.isArray(body?.jobs) ? body.jobs : []
  })
  return value
}

/** Every routine on the bot, paused ones too. */
export async function listRoutines(host: HostConnection, signal?: AbortSignal) {
  return routinesOf({ jobs: await readJobs(host, signal) })
}

/** Each routine's last runs, oldest first. */
export async function readRuns(
  host: HostConnection,
  signal?: AbortSignal,
): Promise<Record<string, HostRun[]>> {
  const { value } = await readAnswer(host.baseUrl, "routines", "runs", async () =>
    runsByJob(await pluginCall(host, `/cron/runs?per_job=${RUNS_KEPT}`, { signal })),
  )
  return value
}

const jobIn = (body: unknown): HostRoutine | undefined =>
  routineOf((body as { job?: unknown } | null)?.job) ?? undefined

/** Pauses, resumes or runs a routine now; the host answers with the routine as it stands. */
export async function controlRoutine(
  host: HostConnection,
  id: string,
  action: "pause" | "resume" | "run",
) {
  return jobIn(await server(host, job(host, id, `/${action}`), { body: {} }))
}

export async function createRoutine(host: HostConnection, body: Required<RoutineBody>) {
  return jobIn(await server(host, jobs(host), { body }))
}

/** Saves what the form changed, and nothing else. */
export async function updateRoutine(host: HostConnection, id: string, patch: RoutineBody) {
  return jobIn(await pluginCall(host, `/cron/jobs/${encodeURIComponent(id)}`, { body: patch }))
}

/** Takes a routine away with its run history. One already gone counts as done. */
export async function deleteRoutine(host: HostConnection, id: string) {
  try {
    await server(host, job(host, id), { method: "DELETE" })
  } catch (error) {
    if (error instanceof PluginRefused && error.status === 404) return
    throw error
  }
}

/** A run's session, read for the thread view: its rows, with a silent run worded friendly. */
export async function readRunTranscript(
  connection: Connection,
  session: string,
  signal?: AbortSignal,
): Promise<Row[]> {
  const rows = await readTranscript(connection, session, signal)
  return rows.map((row) =>
    row.role === "assistant" &&
    typeof row.content === "string" &&
    /^\s*\[silent\]\s*$/i.test(row.content)
      ? { ...row, content: saidWords(row.content) }
      : row,
  )
}

/** What a run said last, read off the newest page of its session. */
export async function readLastSaid(
  connection: Connection,
  session: string,
  signal?: AbortSignal,
): Promise<string> {
  const { rows } = await readNewest(connection, session, signal)
  const turns = foldTurns(rows, { partial: true })
  for (let t = turns.length - 1; t >= 0; t--) {
    const parts = turns[t].parts
    for (let i = parts.length - 1; i >= 0; i--) {
      const part = parts[i]
      if (part.kind === "text" && part.text.trim()) return saidWords(part.text)
    }
  }
  return ""
}
