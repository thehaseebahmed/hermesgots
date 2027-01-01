import { pluginRoot, serverRoot } from "../lib/host-url.ts"
import { READ_TIMEOUT_MS, RUN_STREAM_IDLE_MS, WRITE_TIMEOUT_MS } from "../lib/freshness.ts"
import { sawFrame, sawWords, sent, sentFrom } from "../lib/net-watch.ts"
import { hostRequest } from "../lib/plugin-request.ts"
import { SKIPPED } from "../lib/clarify.ts"
import { promptOf } from "../lib/run-prompt.ts"
import { prefetches, takePrefetchedPage } from "../lib/push-prefetch.ts"
import type { FailureDetail } from "../lib/turn-failure.ts"

import type { Agent } from "./agents"
import type { Row } from "./fold"
import type { PendingInput, PendingQueue } from "./pending"
import { isLast, newestRead, PAGE, repeats, uniq } from "./pages.ts"
import { todosOf, type SessionTodos } from "./todos.ts"
import type { Waiting } from "./state"

/** A bot's server, as its base URL (`/v1` or not, `/p/<profile>` or not) and key. */
export interface Connection {
  server: string
  key: string
}

/** The oldest Hermes this screen works with, which the plugin's manifest requires: it shares a run's events between every follower. */
export const MIN_HERMES = "0.22.5"

/** What a live run says as it goes; the fields are the ones Hermes v0.22.5 sends, and no more. */
export interface RunEvent {
  event: string
  run_id?: string
  seq?: number
  delta?: string
  /** A whole block of thinking (`reasoning.available`), from providers that don't stream it. */
  text?: string
  /** What the run cost, on its end (`run.completed`). */
  usage?: { input_tokens?: number; output_tokens?: number }
  /**
   * The reply's whole words, on its end (`run.completed`). A Main's delivered turn may say them
   * nowhere else: its relayed deltas start a beat after the turn does, and a reply the provider
   * never streamed has none.
   */
  output?: string
  /** An interim line (`message.interim`) the deltas already carried. */
  already_streamed?: boolean
  tool?: string
  preview?: string
  tool_call_id?: string
  error?: boolean | string
  /** A prompt the run is held up on (`approval.request`, `clarify.request`) and its end (`*.settled`). */
  prompt_id?: string
  execution_generation?: number
  command?: string
  description?: string
  question?: string
  choices?: string[]
  multi_select?: boolean
  /** When the host wrote the event, in Unix seconds. */
  timestamp?: number
}

const root = ({ server }: Connection) => serverRoot(server)
// A bot served at `/p/<profile>` reaches its plugin inside the plugin's own prefix.
const plugin = ({ server }: Connection) => pluginRoot(server)
const headers = ({ key }: Connection) => ({ Authorization: `Bearer ${key}` })
/** One request to this bot's host: no network refuses it at once and every answer marks the host. */
const callHost = (connection: Connection, input: RequestInfo | URL, init?: RequestInit) =>
  hostRequest({ baseUrl: connection.server }, String(input), init ?? {})
const within = (signal?: AbortSignal, timeoutMs = READ_TIMEOUT_MS) =>
  AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(timeoutMs)])
/** A read that got no answer at all (no connection, or none in time): the host is away. */
export class HostAway extends Error {}
/** A 409 on a run start: whatever the host says of it, where it says anything. */
export class HostRefused extends Error {}
/** A host too old for what was asked: its message says what to update. */
export class HostOutdated extends HostRefused {}
/**
 * A run the host no longer has (404 `run_not_found`). Nothing to watch, only the transcript to read.
 * The current chat screen answers the same 404 by polling instead (`chat.ts`).
 */
export class RunGone extends Error {}
/**
 * A run's stream that said nothing for longer than the host's keepalive allows: the connection is
 * dead without anything having closed it. Not a failed page — the run may be fine — so the follower
 * lets go and the transcript and the host's run list say where the turn stands.
 */
export class RunStalled extends Error {}
/**
 * A transcript walk the host would not move on: it answered a page with the rows it had just
 * answered. The walk stops there rather than asking for the same page for ever, which a host that
 * clamps or ignores `offset`, or a proxy serving one cached answer, would otherwise do.
 */
export class HostStuck extends Error {}
const answered = (response: Response) => `The host answered ${response.status}.`
const ensure = (response: Response) => {
  if (!response.ok) throw new Error(answered(response))
}
/**
 * Only the host's own `run_not_found` is a run that ended; a bare 404 is a route that isn't there.
 */
const goneRun = async (response: Response, runId: string) => {
  if (response.status !== 404) return
  const code = (await response.json().catch(() => null))?.error?.code
  if (code === "run_not_found") throw new RunGone(`The host has no run ${runId}.`)
}

/**
 * What a post to the host is given: the page's own signal, which a page that goes takes with it, and
 * how long it waits — the reads' own unless a send is made while the host is away.
 */
export interface Posting {
  signal?: AbortSignal
  timeoutMs?: number
}

/** What a refused host says, where its body says anything. */
const refusal = async (response: Response): Promise<string | undefined> => {
  const body = await response.json().catch(() => null)
  return typeof body?.error?.message === "string" ? body.error.message : undefined
}

/**
 * An answer that carried no page at all: a JSON body with no `data` array, as an error envelope or
 * an older route sends. It is no rows, never a page a read asks for again — and never a page a walk
 * may mistake for the start of the chat, unless this device holds nothing and nothing was read.
 */
export class HostNoPage extends Error {}

/**
 * One page of a session's transcript: the `PAGE` rows that end `offset` rows before the newest,
 * oldest first. A session the host has not heard of yet is an empty chat, not a failure; an answer
 * carrying no page raises `HostNoPage`, so a walk that has rows to keep says the read failed instead
 * of drawing the chat short. The page is read without its inline attachments (`inline_images=false`):
 * the host then renders a message's photo as the placeholder the app draws itself, instead of sending
 * every stored attachment over the wire for a screen that paints none of them.
 */
export async function readPage(
  connection: Connection,
  session: string,
  offset: number,
  signal?: AbortSignal,
  archived = false,
  limit = PAGE,
): Promise<Row[]> {
  let response: Response
  try {
    response = await callHost(
      connection,
      `${root(connection)}/api/sessions/${encodeURIComponent(session)}/messages?order=latest&limit=${limit}&offset=${offset}&inline_images=false${archived ? "&include_compacted=true" : ""}`,
      { headers: headers(connection), signal: within(signal) },
    )
  } catch {
    throw new HostAway("Can't reach the host.")
  }
  if (response.status === 404) {
    const code = (await response.json().catch(() => null))?.error?.code
    if (code === "session_not_found") return []
  }
  ensure(response)
  const { data } = (await response.json()) as { data?: Row[] }
  if (!Array.isArray(data)) throw new HostNoPage("The host answered no page.")
  return data
}

/**
 * The page a run's push kept for this session, when the host's own newest row is still the page's
 * newest — the one answer that says a kept page may be read as the transcript's newest page. It is
 * asked with one row, so a phone that has moved on spends a row rather than a page.
 *
 * Undefined when nothing is kept, when the kept page is too old or too narrow (`push-prefetch.ts`
 * decides that), or when the host has written a row since.
 */
async function keptNewest(
  connection: Connection,
  session: string,
  signal?: AbortSignal,
): Promise<Row[] | undefined> {
  const kept = await takePrefetchedPage(session, PAGE)
  if (!kept?.length) return undefined
  try {
    const [newest] = await readPage(connection, session, 0, signal, false, 1)
    // A page is oldest first, so the row it ends on is its newest.
    return newest?.id === kept[kept.length - 1]?.id ? kept : undefined
  } catch {
    // A host that will not answer the probe is a host the read has to make anyway.
    return undefined
  }
}

/** The host's own page cap for a display-order archive read. */
export const ARCHIVE_PAGE = 500

/**
 * A session's whole transcript, oldest row first. With `archived` it holds the rows a compaction took
 * out of it too, in the conversation's order rather than the ids'. The host pages newest-first by offset, so older
 * pages are read until one comes back short.
 */
export async function readTranscript(
  connection: Connection,
  session: string,
  signal?: AbortSignal,
  archived = false,
  limit = PAGE,
): Promise<Row[]> {
  const pages: Row[][] = []
  for (let offset = 0; ; offset += limit) {
    const page = await readPage(connection, session, offset, signal, archived, limit)
    if (repeats(page, pages[0])) throw new HostStuck(`The host answered offset ${offset} again.`)
    pages.unshift(page)
    if (page.length < limit) break
  }
  return uniq(pages.flat())
}

/**
 * The newest rows of a session's transcript, for a read that draws what it has as soon as it can
 * (`newestRead`): `more` says older rows are left unread, and is undefined where the rows join the
 * ones held (`joined`, and the rows are then only those read) and the device already knows whether
 * older ones are.
 *
 * With nothing held it is the one newest page, drawn at once. With `held` (the live rows the device
 * has) it stops at the first page that joins them, so a thread that has not moved costs the one page
 * it is asked for, and a compaction or an undo, which change the newest rows, fail that join and read
 * on. What is older than the join is trusted as held: a row edited in place without a new id is seen
 * at the next read of the whole transcript, which the end of a turn asks for.
 */
export async function readNewest(
  connection: Connection,
  session: string,
  signal?: AbortSignal,
  held?: Row[],
  { opening = false } = {},
): Promise<{ rows: Row[]; more: boolean | undefined; joined: boolean }> {
  // The page a run's push read while the phone was still in a tray (`push-prefetch.ts`) answers this
  // open — if the host's newest row is still the page's newest. A row written since makes the page
  // older than the transcript, and a page that is not the newest cannot be walked on from: the page
  // it is newer than would be skipped, and the thread would draw a hole.
  // No store at all (a native build, `node --test`): the read is the one it always was, and nothing
  // waits on a store this device does not keep.
  const kept = prefetches() ? await keptNewest(connection, session, signal) : undefined
  if (kept) {
    const read = newestRead([kept], held)
    if (read) return read
  }
  // A kept page that did not answer this read is no page of it: the transcript is read as it is.
  const pages: Row[][] = []
  for (let offset = 0; ; offset += PAGE) {
    let page: Row[]
    try {
      page = await readPage(connection, session, offset, signal)
    } catch (error) {
      // A chat this device holds nothing of, whose first page the host cannot give, is a chat with no
      // rows: there is nothing to keep and nothing older to ask for. With rows held, or on a page
      // after the first, the answer is a failed read — what is drawn stays, and it is read again —
      // rather than a chat declared whole and drawn short.
      if (!(error instanceof HostNoPage) || offset > 0 || held?.length) throw error
      return { rows: [], more: false, joined: false }
    }
    // A host that answered this page already is not paging any further: asking again would read the
    // same rows for ever, which is no read at all.
    if (repeats(page, pages[0])) throw new HostStuck(`The host answered offset ${offset} again.`)
    pages.unshift(page)
    const read = newestRead(pages, held)
    if (read) return read
    if (opening) return { rows: page, more: true, joined: false }
  }
}

/**
 * Starts a turn from a whole `POST /v1/runs` body, as the app builds one. `key` is the request's
 * `Idempotency-Key`, so a retried post answers the run it already started — which is what makes a
 * message sent again after a timeout that the host did answer safe to retry.
 */
export async function postRun(
  connection: Connection,
  body: Record<string, unknown>,
  key: string,
  { signal, timeoutMs }: Posting = {},
): Promise<string> {
  const started = performance.now()
  let response: Response
  try {
    response = await callHost(connection, `${root(connection)}/v1/runs`, {
      method: "POST",
      headers: {
        ...headers(connection),
        "Content-Type": "application/json",
        "Idempotency-Key": key,
      },
      body: JSON.stringify(body),
      signal: within(signal, timeoutMs),
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new HostAway("Can't reach the host.", { cause: error })
  }
  if (response.status === 409) throw new HostRefused(await refusal(response))
  if (!response.ok) throw new Error((await refusal(response)) ?? answered(response))
  const { run_id } = (await response.json()) as { run_id?: unknown }
  if (typeof run_id !== "string") throw new Error("The host didn't start the run.")
  sent(run_id, started)
  return run_id
}

/** Stops a run; the plugin stops the subagents it started (`delegation.sweep_stops`). */
export async function stopRun(connection: Connection, runId: string) {
  const response = await callHost(
    connection,
    `${root(connection)}/v1/runs/${encodeURIComponent(runId)}/stop`,
    {
      method: "POST",
      headers: headers(connection),
      signal: within(),
    },
  )
  await goneRun(response, runId)
  ensure(response)
}

/**
 * The run the host is working on for a session, by the Gots plugin's account of live runs: its id,
 * or null when the host says none is. A host without the plugin, or one that cannot say, has no
 * answer, and the transcript is all there is.
 */
export async function readLiveRun(
  connection: Connection,
  session: string,
  signal?: AbortSignal,
): Promise<string | null | undefined> {
  return (await readLiveWork(connection, session, signal))?.run
}

/** The same account, with when the session's last run ended, in ms, where the host has seen one end. */
export async function readLiveWork(
  connection: Connection,
  session: string,
  signal?: AbortSignal,
): Promise<{ run: string | null; ended?: number } | undefined> {
  try {
    const response = await callHost(connection, `${plugin(connection)}/runs/live`, {
      headers: headers(connection),
      signal: within(signal),
    })
    if (!response.ok) return undefined
    const { run_ids, ended } = (await response.json()) as {
      run_ids?: Record<string, string>
      ended?: Record<string, number>
    }
    return run_ids ? { run: run_ids[session] ?? null, ended: ended?.[session] } : undefined
  } catch {
    return undefined
  }
}

/**
 * What a run's status says it is held up on, read from `GET /v1/runs/{id}`. A host sends a prompt's
 * request only to the subscribers it has at the time, so a screen that joins a run already waiting
 * has no other way to learn it. Undefined where the host cannot answer, or waits on nothing this
 * screen can answer.
 */
/** The host's own run projection, shared by live recovery and the prompt reader. */
export async function readRunState(connection: Connection, runId: string, signal?: AbortSignal) {
  const response = await callHost(
    connection,
    `${root(connection)}/v1/runs/${encodeURIComponent(runId)}`,
    {
      headers: headers(connection),
      signal: within(signal),
    },
  )
  if (!response.ok) throw new Error("The host could not report the last turn.")
  return (await response.json()) as {
    status: string
    created_at?: number
    output?: string
    pending_controls?: unknown[]
    approval?: unknown
    clarify?: unknown
  }
}
export async function readRun(
  connection: Connection,
  runId: string,
  signal?: AbortSignal,
): Promise<Waiting | undefined> {
  try {
    return promptOf(await readRunState(connection, runId, signal), runId)
  } catch {
    return undefined
  }
}

/**
 * What a run waits on now, told apart from a host that could not be asked: a prompt on screen ends
 * on `none`, and only a read that landed says no prompt waits any more. An answer given elsewhere,
 * a window that ran out and a run whose wait settled while this page's stream was silent are all
 * `none`; a failed or refused read is `unknown`, and leaves the card standing.
 */
export type PromptRead =
  { state: "prompt"; waiting: Waiting } | { state: "none" } | { state: "unknown" }

export async function readPrompt(
  connection: Connection,
  runId: string,
  signal?: AbortSignal,
): Promise<PromptRead> {
  try {
    const waiting = promptOf(await readRunState(connection, runId, signal), runId)
    return waiting ? { state: "prompt", waiting } : { state: "none" }
  } catch {
    return { state: "unknown" }
  }
}

/**
 * What the session's last failed run ended with, as the plugin kept it (`failures.py`). Hermes writes
 * one notice for every failed turn and keeps the provider's own words out of the transcript, so a
 * device that never watched the run — a second one, or this one opened the next morning — reads the
 * reason here. A host from Hermes 1.0.5 on also names the classified provider failure: its closed
 * reason, retry verdict, limit reset and attempts are read when present; an older host sends none and
 * only the words come back. A host without the plugin, or one whose store kept none, has no answer.
 */
export async function readSessionFailure(
  connection: Connection,
  session: string,
  signal?: AbortSignal,
): Promise<(FailureDetail & { at?: number }) | undefined> {
  try {
    const response = await callHost(
      connection,
      `${plugin(connection)}/sessions/${encodeURIComponent(session)}/failure`,
      { headers: headers(connection), signal: within(signal) },
    )
    if (!response.ok) return undefined
    const said = (await response.json()) as Record<string, unknown>
    const text = typeof said.text === "string" ? said.text : ""
    const failureClass =
      typeof said.failure_class === "string" && said.failure_class.trim()
        ? said.failure_class.trim()
        : undefined
    if (!text.trim() && !failureClass) return undefined
    // The host's clock, in ms: a reason or reset older than the moment it is read is another
    // failure's or already past, which the card's own rule leaves out.
    const at = typeof said.at === "number" && said.at > 0 ? said.at * 1000 : undefined
    const retryable =
      typeof said.failure_retryable === "boolean" ? said.failure_retryable : undefined
    const resetsAt =
      typeof said.failure_resets_at === "number" && said.failure_resets_at > 0
        ? said.failure_resets_at * 1000
        : undefined
    const attempts =
      typeof said.failure_attempts === "number" &&
      Number.isInteger(said.failure_attempts) &&
      said.failure_attempts >= 0
        ? said.failure_attempts
        : undefined
    return {
      text,
      ...(at !== undefined ? { at } : {}),
      ...(failureClass ? { failureClass } : {}),
      ...(retryable !== undefined ? { retryable } : {}),
      ...(resetsAt !== undefined ? { resetsAt } : {}),
      ...(attempts !== undefined ? { attempts } : {}),
    }
  } catch {
    return undefined
  }
}

/**
 * A time the host compacted the session's context, as the plugin recorded it (`compactions.py`).
 */
export interface SessionCompaction {
  at: number
  /** The summary row the compaction wrote, where the host names it. */
  row?: number
}

/**
 * The compactions the plugin recorded for the session, oldest first. Undefined when the host has no
 * context route (an older plugin), could not answer, or answered without a list.
 */
export async function readSessionCompactions(
  connection: Connection,
  session: string,
  signal?: AbortSignal,
): Promise<SessionCompaction[] | undefined> {
  try {
    const response = await callHost(
      connection,
      `${plugin(connection)}/sessions/${encodeURIComponent(session)}/context`,
      { headers: headers(connection), signal: within(signal) },
    )
    if (!response.ok) return undefined
    const { compactions } = (await response.json()) as { compactions?: unknown }
    if (!Array.isArray(compactions)) return undefined
    const found: SessionCompaction[] = []
    for (const raw of compactions) {
      const item = (raw ?? {}) as { at?: unknown; row?: unknown }
      if (typeof item.at !== "number" || !Number.isFinite(item.at)) continue
      const row = typeof item.row === "number" && Number.isInteger(item.row) ? item.row : undefined
      found.push({ at: item.at, ...(row === undefined ? {} : { row }) })
    }
    return found
  } catch {
    return undefined
  }
}

/**
 * The chat's to-do list, read locally from its transcript: the newest todo write paired with its
 * call. By default it reads the newest page only; with `allPages` it walks newer pages first until
 * it finds a list or the transcript starts. Undefined when no page holds one, the host didn't
 * answer, or the read failed; a list the agent cleared comes back as an empty one.
 */
export async function readTodos(
  connection: Connection,
  session: string,
  signal?: AbortSignal,
  { allPages = false }: { allPages?: boolean } = {},
): Promise<SessionTodos | undefined> {
  try {
    const pages: Row[][] = []
    for (let offset = 0; ; offset += PAGE) {
      const page = await readPage(connection, session, offset, signal)
      if (repeats(page, pages[0])) throw new HostStuck(`The host answered offset ${offset} again.`)
      pages.unshift(page)
      const todos = todosOf(uniq(pages.flat()))
      if (todos) return todos
      if (!allPages || isLast(page)) return undefined
    }
  } catch (error) {
    // An abort or a host that can't be reached is no news; anything else is a broken answer.
    if (!signal?.aborted && !(error instanceof DOMException) && !(error instanceof TypeError))
      console.warn("Couldn't read the to-do list", error)
    return undefined
  }
}

/**
 * The children a session delegated to, by the Gots plugin's list of them. A host without the plugin
 * has no answer, and a card can then only say what the transcript does.
 */
export async function readAgents(
  connection: Connection,
  session: string,
  signal?: AbortSignal,
): Promise<Agent[] | undefined> {
  try {
    const response = await callHost(
      connection,
      `${plugin(connection)}/sessions/${encodeURIComponent(session)}/agents`,
      { headers: headers(connection), signal: within(signal) },
    )
    if (!response.ok) return undefined
    const { agents } = (await response.json()) as { agents?: Agent[] }
    return Array.isArray(agents) ? agents : undefined
  } catch {
    return undefined
  }
}

/** A file a message the plugin holds was sent with, as the plugin keeps it. */
export interface QueuedFile {
  name: string
  type: string
  size: number
  path?: string
}

/** The statuses of a run the plugin started that is still going (`plugin/outbox.py` `ACTIVE`). */
const STILL_GOING = ["queued", "running", "waiting_for_approval", "stopping"]

/** A queued message the plugin has started as a run that is still going: the run is the message's. */
export interface Started extends Queued {
  run: string
}

/** A message the plugin holds for the session, to start once the run before it is over. */
export interface Queued {
  id: string
  text: string
  files: QueuedFile[]
  /** Why the plugin couldn't start it; it waits until it's sent again. */
  error?: string
  /**
   * The row this device drew at the press, which the plugin has not answered yet. Nothing of the
   * plugin's is behind it, so nothing can act on it: Remove and Send now belong to an item the plugin
   * holds (`queue-item`), and the echo goes when that item lands.
   */
  pending?: boolean
}

/**
 * One queued message as the plugin lists it, or as its answer to a post names it. One reader for
 * both, since a row drawn from the answer and the same row drawn from a read must look the same.
 */
export function queuedItem(raw: {
  id?: unknown
  text?: unknown
  attachments?: { name?: unknown; type?: unknown; size?: unknown; path?: unknown }[]
  error?: unknown
}): Queued {
  return {
    id: String(raw.id),
    text: typeof raw.text === "string" ? raw.text : "",
    files: (Array.isArray(raw.attachments) ? raw.attachments : []).map((file) => ({
      name: String(file?.name ?? "file"),
      type: String(file?.type ?? ""),
      size: Number(file?.size ?? 0),
      ...(typeof file?.path === "string" && file.path ? { path: file.path } : {}),
    })),
    ...(typeof raw.error === "string" && raw.error ? { error: raw.error } : {}),
  }
}

/**
 * The session's queue on the Gots plugin: what waits, and whether a stopped or failed run has paused
 * it. A host without the plugin, or one that cannot say, has no answer.
 */
export async function readQueue(
  connection: Connection,
  session: string,
  signal?: AbortSignal,
): Promise<{ items: Queued[]; paused: boolean; started: Started[] } | undefined> {
  try {
    const response = await callHost(
      connection,
      `${plugin(connection)}/sessions/${encodeURIComponent(session)}/queue`,
      {
        headers: headers(connection),
        signal: within(signal),
      },
    )
    if (!response.ok) return undefined
    const body = (await response.json()) as {
      items?: {
        id?: unknown
        text?: unknown
        attachments?: { name?: unknown; type?: unknown; size?: unknown; path?: unknown }[]
        error?: unknown
      }[]
      sent?: (Parameters<typeof queuedItem>[0] & { run_id?: unknown; run_status?: unknown })[]
      paused?: unknown
    }
    if (!Array.isArray(body.items)) return undefined
    return {
      paused: Boolean(body.paused),
      items: body.items.map((item) => queuedItem(item)),
      started: (Array.isArray(body.sent) ? body.sent : []).flatMap((item) =>
        typeof item.run_id === "string" && STILL_GOING.includes(String(item.run_status))
          ? [{ ...queuedItem(item), run: item.run_id }]
          : [],
      ),
    }
  } catch {
    return undefined
  }
}

/** Takes a queued message back, or sends it now while the queue is paused. */
export async function actOnQueued(
  connection: Connection,
  session: string,
  id: string,
  action: "remove" | "send",
) {
  const response = await callHost(
    connection,
    `${plugin(connection)}/sessions/${encodeURIComponent(session)}/queue/${encodeURIComponent(id)}/${action}`,
    { method: "POST", headers: headers(connection), signal: within() },
  )
  ensure(response)
}

/** One answer of `sessions/{id}/pending`, or undefined when it carries no list to draw. */
function pendingOf(body: unknown): PendingQueue | undefined {
  const raw = (body ?? {}) as { items?: unknown; lost?: unknown; running?: unknown }
  if (!Array.isArray(raw.items)) return undefined
  const items: PendingInput[] = []
  for (const one of raw.items) {
    const item = (one ?? {}) as { id?: unknown; text?: unknown }
    if (typeof item.id !== "string" || !item.id) continue
    items.push({ id: item.id, text: typeof item.text === "string" ? item.text : "" })
  }
  return {
    items,
    lost: typeof raw.lost === "string" && raw.lost ? raw.lost : null,
    running: raw.running === true,
  }
}

/**
 * The queue Hermes itself keeps for this session (`plugin/pending.py`): the inputs in line, the row
 * a restart fenced `unknown`, and whether the host runs a turn there. Undefined where the host can't
 * say — no route, a refused read or an answer without a list — so no card is drawn from a guess.
 */
export async function readPending(
  connection: Connection,
  session: string,
  signal?: AbortSignal,
): Promise<PendingQueue | undefined> {
  try {
    const response = await callHost(
      connection,
      `${plugin(connection)}/sessions/${encodeURIComponent(session)}/pending`,
      { headers: headers(connection), signal: within(signal) },
    )
    if (!response.ok) return undefined
    return pendingOf(await response.json())
  } catch {
    return undefined
  }
}

/**
 * Acknowledges the lost turn the host named, so the messages behind it run, and answers what waits
 * now. Refused with the host's own words (a 409 for a row that moved on), which the card draws.
 */
export async function discardPending(
  connection: Connection,
  session: string,
  admissionId: string,
): Promise<PendingQueue> {
  const response = await callHost(
    connection,
    `${plugin(connection)}/sessions/${encodeURIComponent(session)}/pending/${encodeURIComponent(admissionId)}/discard`,
    { method: "POST", headers: headers(connection), signal: within() },
  )
  await said(response)
  const next = pendingOf(await response.json())
  if (!next) throw new Error("The host answered without its queue.")
  return next
}

/**
 * Holds a message on the plugin until the session's run is over, when the plugin starts it as a run
 * of its own (`plugin/outbox.py`): `body` is the `POST /v1/runs` body it posts then. A host without
 * the plugin refuses it, and the message stays with the reader.
 */
export async function queueMessage(
  connection: Connection,
  session: string,
  text: string,
  body: Record<string, unknown>,
): Promise<Queued> {
  const response = await callHost(
    connection,
    `${plugin(connection)}/sessions/${encodeURIComponent(session)}/queue`,
    {
      method: "POST",
      headers: { ...headers(connection), "Content-Type": "application/json" },
      body: JSON.stringify({ text, attachments: [], body }),
      signal: within(),
    },
  )
  ensure(response)
  const { item } = (await response.json()) as { item?: Parameters<typeof queuedItem>[0] }
  // No item is the plugin keeping nothing: the message did not go.
  if (!item?.id) throw new Error("The bot didn't take the message.")
  return queuedItem(item)
}

/**
 * Hands a queued message to the run that's going, which reads it between steps and carries on.
 * Hermes hands back a steer the agent never read, and the plugin puts it first in the queue.
 */
export async function steerQueued(connection: Connection, session: string, id: string) {
  const response = await callHost(
    connection,
    `${plugin(connection)}/sessions/${encodeURIComponent(session)}/queue/${encodeURIComponent(id)}/steer`,
    { method: "POST", headers: headers(connection), signal: within() },
  )
  ensure(response)
}

/** A skill the bot can run, for the `/` menu. */
export interface SkillItem {
  name: string
  description?: string
}

/**
 * The skills the bot's profile can run, as the Gots plugin lists them under the profile (Hermes's
 * own `/v1/skills` is unscoped): the ones switched off, or that don't load, are left out.
 */
export async function readSkills(
  connection: Connection,
  signal?: AbortSignal,
): Promise<SkillItem[]> {
  const response = await callHost(connection, `${plugin(connection)}/skills`, {
    headers: headers(connection),
    signal: within(signal),
  })
  ensure(response)
  const { data } = (await response.json()) as {
    data?: { name?: unknown; description?: unknown; enabled?: unknown; loadError?: unknown }[]
  }
  return (Array.isArray(data) ? data : []).flatMap((skill) =>
    typeof skill?.name === "string" && skill.name && skill.enabled !== false && !skill.loadError
      ? [
          {
            name: skill.name,
            ...(typeof skill.description === "string" && skill.description
              ? { description: skill.description }
              : {}),
          },
        ]
      : [],
  )
}

/** One answer of a call, as the plugin holds it: the question's words and what Hermes is sent. */
export interface HeldAnswer {
  question: string
  answer: string
}

/** What became of a run's held answers: `none` where the plugin holds nothing for it. */
export interface HeldAnswers {
  state: "sending" | "done" | "stopped" | "none"
  sent: number
  total: number
  /** What Hermes took so far, in order, as the card handed it: a skip is the empty string. */
  given: HeldAnswer[]
  reason?: string
  /** The plugin's name for this set of answers: a run asked a second call holds a new one. */
  hold?: string
}

/**
 * Hands a call's answers to the plugin, in question order from the question the run is asking: it
 * gives each to Hermes the moment its prompt opens, whether or not any app is open
 * (`plugin/clarify_answers.py`). A refusal throws in the plugin's own words; what it answers is the
 * name it holds them under, which its account of them carries.
 */
export async function holdAnswers(
  connection: Connection,
  runId: string,
  answers: HeldAnswer[],
): Promise<string> {
  const response = await callHost(
    connection,
    `${plugin(connection)}/runs/${encodeURIComponent(runId)}/answers`,
    {
      method: "POST",
      headers: { ...headers(connection), "Content-Type": "application/json" },
      body: JSON.stringify({ answers }),
      signal: within(),
    },
  )
  if (!response.ok) throw new Error((await refusal(response)) ?? answered(response))
  const body = (await response.json().catch(() => undefined)) as { hold?: unknown } | undefined
  if (typeof body?.hold !== "string" || !body.hold)
    throw new Error("The plugin didn't say it took your answers.")
  return body.hold
}

/** The plugin's account of a run's held answers, or nothing where it could not be read. */
export async function readHeldAnswers(
  connection: Connection,
  runId: string,
  signal?: AbortSignal,
): Promise<HeldAnswers | undefined> {
  try {
    const response = await callHost(
      connection,
      `${plugin(connection)}/runs/${encodeURIComponent(runId)}/answers`,
      {
        headers: headers(connection),
        signal: within(signal),
      },
    )
    if (!response.ok) return undefined
    const body = (await response.json()) as Partial<Record<keyof HeldAnswers, unknown>>
    const state = body.state
    if (state !== "sending" && state !== "done" && state !== "stopped" && state !== "none")
      return undefined
    return {
      state,
      sent: typeof body.sent === "number" ? body.sent : 0,
      total: typeof body.total === "number" ? body.total : 0,
      given: Array.isArray(body.given)
        ? body.given.filter(
            (one): one is HeldAnswer =>
              typeof one?.question === "string" && typeof one?.answer === "string",
          )
        : [],
      ...(typeof body.reason === "string" && body.reason ? { reason: body.reason } : {}),
      ...(typeof body.hold === "string" && body.hold ? { hold: body.hold } : {}),
    }
  } catch {
    return undefined
  }
}

/**
 * What an answer route says when nothing waits there: a refusal that gives the plugin route its
 * chance. `not_found` is Hermes's refusal for a turn delivered to a Bot Chat, which binds no run
 * admission for its own answer route to settle.
 */
const ANSWER_GONE = new Set([
  "approval_not_pending",
  "approval_not_active",
  "run_not_found",
  "not_found",
])

/**
 * Answers the prompt a run is held up on through Hermes's own route. It takes exactly the prompt's
 * id, its generation and the one field for the kind: `choice` for an approval, `answer` for a
 * question. A delivered turn's prompt settles on the plugin's own route instead.
 */
export async function respond(connection: Connection, waiting: Waiting, value: string) {
  const kind = waiting.kind === "approval" ? "approval" : "clarify"
  // Hermes takes an empty answer as no answer at all and ends the whole call on it; its own skip
  // value is recorded as the question skipped, after which it asks the call's next one.
  const sent = kind === "clarify" && !value.trim() ? SKIPPED : value
  const response = await callHost(
    connection,
    `${root(connection)}/v1/runs/${encodeURIComponent(waiting.run)}/${kind}`,
    {
      method: "POST",
      headers: { ...headers(connection), "Content-Type": "application/json" },
      body: JSON.stringify({
        request_id: waiting.promptId,
        execution_generation: waiting.generation,
        [kind === "approval" ? "choice" : "answer"]: sent,
      }),
      signal: within(),
    },
  )
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: { code?: unknown } } | null
    const code = typeof body?.error?.code === "string" ? body.error.code : undefined
    if (code && ANSWER_GONE.has(code)) {
      const fallback = await callHost(
        connection,
        `${plugin(connection)}/runs/${encodeURIComponent(waiting.run)}/${kind}`,
        {
          method: "POST",
          headers: { ...headers(connection), "Content-Type": "application/json" },
          body: JSON.stringify(
            kind === "approval"
              ? { choice: sent }
              : {
                  clarify_id: waiting.promptId,
                  answers: { [waiting.promptId]: sent },
                  outcome: "submitted",
                },
          ),
          signal: within(),
        },
      )
      if (fallback.ok) return
      if (code === "run_not_found") throw new RunGone(`The host has no run ${waiting.run}.`)
      throw new Error((await refusal(fallback)) ?? answered(fallback))
    }
    if (response.status === 404 && code === "run_not_found")
      throw new RunGone(`The host has no run ${waiting.run}.`)
    ensure(response)
  }
}

/**
 * Follows a run's events until the host closes the stream, or until it has said nothing — not an
 * event, not a keepalive — for `idleMs`, which is a connection that died unnoticed (`RunStalled`).
 */
export async function followRun(
  connection: Connection,
  runId: string,
  onEvent: (event: RunEvent) => void,
  signal?: AbortSignal,
  idleMs = RUN_STREAM_IDLE_MS,
  lastSeq?: number,
) {
  const query = lastSeq === undefined ? "" : `?last_seq=${lastSeq}`
  const response = await callHost(
    connection,
    `${root(connection)}/v1/runs/${encodeURIComponent(runId)}/events${query}`,
    {
      headers: headers(connection),
      signal,
    },
  )
  await goneRun(response, runId)
  ensure(response)
  if (!response.body) throw new Error("The host sent no stream.")
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  const from = sentFrom(runId)
  let pending = ""
  let first = true
  for (;;) {
    let quiet: ReturnType<typeof setTimeout> | undefined
    let stop = () => {}
    // The read is raced rather than trusted to end: a dead connection never rejects it, and neither
    // does an abort on a body whose connection is no longer listening.
    const ended = new Promise<never>((_, reject) => {
      quiet = setTimeout(() => reject(new RunStalled(`Run ${runId}'s stream went silent.`)), idleMs)
      stop = () => reject(signal?.reason ?? new DOMException("Aborted", "AbortError"))
      if (signal?.aborted) stop()
      else signal?.addEventListener("abort", stop, { once: true })
    })
    let chunk: ReadableStreamReadResult<string>
    try {
      chunk = await Promise.race([reader.read(), ended])
    } catch (error) {
      // Lets go of the connection, which may be dead without anything having noticed.
      void reader.cancel().catch(() => undefined)
      throw error
    } finally {
      clearTimeout(quiet)
      signal?.removeEventListener("abort", stop)
    }
    const { value, done } = chunk
    if (done) return
    pending += value
    const blocks = pending.split("\n\n")
    pending = blocks.pop() ?? ""
    for (const block of blocks) {
      const data = block
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n")
      if (data) {
        const event = JSON.parse(data) as RunEvent
        if (first) {
          first = false
          sawFrame(response)
        }
        if (from !== undefined && event.event === "message.delta") sawWords(response, from)
        onEvent(event)
      }
    }
  }
}

/** One provider the bot's host is configured for, with the models it lists. */
export interface ModelProvider {
  slug: string
  name: string
  models: string[]
}

/** The bot's own model on its host, and every model it could run on instead. */
export interface ModelMenu {
  model?: string
  provider?: string
  /** The configured providers that list models, the bot's own first. */
  providers: ModelProvider[]
}

/**
 * Hermes's model options (`/api/model/options`). `refresh` has Hermes ask every custom endpoint
 * again, which a plain read only does for the current one.
 */
export async function readModels(
  connection: Connection,
  { refresh = false, signal }: { refresh?: boolean; signal?: AbortSignal } = {},
): Promise<ModelMenu> {
  const response = await callHost(
    connection,
    `${root(connection)}/api/model/options${refresh ? "?refresh=true" : ""}`,
    {
      headers: headers(connection),
      signal: within(signal),
    },
  )
  ensure(response)
  const body = (await response.json()) as {
    model?: unknown
    provider?: unknown
    providers?: unknown
  }
  const text = (value: unknown) => (typeof value === "string" && value ? value : undefined)
  const provider = text(body?.provider)
  const providers = (Array.isArray(body?.providers) ? body.providers : []).flatMap(
    (row: { slug?: unknown; name?: unknown; models?: unknown; authenticated?: unknown }) => {
      if (!row || typeof row !== "object" || row.authenticated === false) return []
      const slug = text(row.slug)
      const listed: unknown[] = Array.isArray(row.models) ? row.models : []
      const models = [...new Set(listed.filter((m): m is string => typeof m === "string" && !!m))]
      return slug && models.length ? [{ slug, name: text(row.name) ?? slug, models }] : []
    },
  )
  const own = providers.findIndex((one: ModelProvider) => one.slug === provider)
  return {
    model: text(body?.model),
    provider,
    providers:
      own > 0
        ? [providers[own], ...providers.filter((_: unknown, i: number) => i !== own)]
        : providers,
  }
}

/** A refusal in the API server's error shape, with the host's own sentence where it gives one. */
export class HostSaid extends Error {
  readonly status: number
  readonly body: unknown

  constructor(message: string, status: number, body: unknown) {
    super(message)
    this.status = status
    this.body = body
  }
}

async function said(response: Response) {
  if (response.ok) return
  const body = (await response.json().catch(() => null)) as {
    error?: { message?: unknown } | string
    message?: unknown
  } | null
  const raw = typeof body?.error === "object" ? body.error?.message : (body?.error ?? body?.message)
  throw new HostSaid(
    typeof raw === "string" && raw ? raw : answered(response),
    response.status,
    body,
  )
}

/** Whether the bot's host can turn speech into words (the plugin's `info`), and why not. */
export interface DictationReady {
  ready: boolean
  reason?: string
  waitMs?: number
  provider?: string
  live?: { provider: string; rate: 16000 }
}

export async function readDictation(
  connection: Connection,
  signal?: AbortSignal,
): Promise<DictationReady> {
  const response = await callHost(connection, `${plugin(connection)}/info`, {
    headers: headers(connection),
    signal: within(signal),
  })
  ensure(response)
  const raw = (
    (await response.json()) as {
      dictation?: {
        ready?: unknown
        reason?: unknown
        wait_ms?: unknown
        provider?: { name?: unknown }
        live?: { provider?: unknown; rate?: unknown }
      }
    }
  )?.dictation
  if (!raw || typeof raw !== "object") return { ready: false }
  return {
    ready: Boolean(raw.ready),
    ...(typeof raw.provider?.name === "string" ? { provider: raw.provider.name } : {}),
    ...(raw.live?.rate === 16000 &&
    typeof raw.live.provider === "string" &&
    ["openai", "xai", "elevenlabs"].includes(raw.live.provider)
      ? { live: { provider: raw.live.provider, rate: 16000 as const } }
      : {}),
    ...(typeof raw.reason === "string" && raw.reason ? { reason: raw.reason } : {}),
    // How long the host says a take's confirm may take (ADR 0074).
    ...(typeof raw.wait_ms === "number" && raw.wait_ms > 0 ? { waitMs: raw.wait_ms } : {}),
  }
}

/**
 * Whether the host reads `model_options` off a run's body, which is where the composer's thinking
 * level rides (ADR 0288). A host older than the field ignores it without saying so, so the chip is
 * drawn only where the host advertises it: a control that changes nothing is worse than no control.
 * `undefined` is a probe that got no answer, which a caller may ask again — not a host that answered
 * without the field.
 */
export async function supportsModelOptions(connection: Connection): Promise<boolean | undefined> {
  const response = await callHost(connection, `${root(connection)}/v1/capabilities`, {
    headers: headers(connection),
  }).catch(() => undefined)
  if (!response?.ok) return undefined
  const features = (
    (await response.json().catch(() => undefined)) as
      { features?: Record<string, unknown> } | undefined
  )?.features
  if (!features || typeof features !== "object") return undefined
  return Boolean(features.model_options)
}

/** Has the host load its speech model while you talk, so the take's pieces don't wait for it. */
export async function warmDictation(connection: Connection) {
  await callHost(connection, `${plugin(connection)}/dictation/warm`, {
    method: "POST",
    headers: headers(connection),
    signal: within(undefined, WRITE_TIMEOUT_MS),
  }).catch(() => undefined)
}

/** One hung piece upload must not hold the take. */
const PIECE_UPLOAD_MS = 60_000
/** A confirm's wait where the host states none; a host that does says how long (ADR 0074). */
const CONFIRM_MS = 120_000

/** One piece of a take, `index` in it; the words come back only at the confirm. */
export async function uploadPiece(
  connection: Connection,
  take: string,
  index: number,
  clip: Blob,
  ms: number,
) {
  const query = new URLSearchParams({ index: String(index) })
  if (ms > 0) query.set("ms", String(Math.round(ms)))
  const response = await callHost(
    connection,
    `${plugin(connection)}/dictation/${encodeURIComponent(take)}/piece?${query}`,
    {
      method: "POST",
      headers: { ...headers(connection), "Content-Type": clip.type || "audio/webm" },
      body: clip,
      signal: within(undefined, PIECE_UPLOAD_MS),
    },
  )
  await said(response)
}

/**
 * A Confirm's answer: the words it landed, and what tidied them. The host answers the words it heard
 * beside the ones that landed, the level and model that tidied them, and how long the take was
 * spoken — everything a take's History row is drawn from.
 */
export interface ConfirmedTake {
  text: string
  /** The words the host heard, before its cleanup. */
  heard?: string
  level?: string
  cleaned?: boolean
  provider?: string
  model?: string
  /** How long the take was spoken, in milliseconds, on the host's own clock. */
  ms?: number
}

export async function confirmTake(
  connection: Connection,
  take: string,
  pieces: number,
  waitMs = CONFIRM_MS,
): Promise<ConfirmedTake | { missing: number[] }> {
  const response = await callHost(
    connection,
    `${plugin(connection)}/dictation/${encodeURIComponent(take)}/confirm`,
    {
      method: "POST",
      headers: headers(connection),
      body: JSON.stringify({ pieces }),
      signal: within(undefined, waitMs),
    },
  )
  if (response.status === 409) {
    const body = (await response
      .clone()
      .json()
      .catch(() => null)) as { missing?: unknown } | null
    if (Array.isArray(body?.missing))
      return { missing: body.missing.filter((one): one is number => Number.isInteger(one)) }
  }
  return confirmed(response)
}

/** The live and uploaded take return the same authoritative History envelope. */
async function confirmed(response: Response): Promise<ConfirmedTake> {
  await said(response)
  const body = (await response.json()) as {
    text?: unknown
    heard?: unknown
    level?: unknown
    cleaned?: unknown
    provider?: unknown
    model?: unknown
    ms?: unknown
  }
  if (typeof body?.text !== "string") throw new Error("The host didn’t answer the take.")
  const word = (value: unknown) =>
    typeof value === "string" && value.trim() ? value.trim() : undefined
  // The words heard, what tidied them and how long they took ride along: they are what the take's
  // History row says. A host too old to answer them carries none, and the row is the words alone.
  return {
    text: body.text,
    ...(word(body.heard) ? { heard: word(body.heard) } : {}),
    ...(word(body.level) ? { level: word(body.level) } : {}),
    ...(typeof body.cleaned === "boolean" ? { cleaned: body.cleaned } : {}),
    ...(word(body.provider) ? { provider: word(body.provider) } : {}),
    ...(word(body.model) ? { model: word(body.model) } : {}),
    ...(typeof body.ms === "number" && Number.isFinite(body.ms) ? { ms: body.ms } : {}),
  }
}

/** Bearer-authenticated PCM frames keep the provider socket open on the bot, not the device. */
const livePath = (connection: Connection, take: string, action: string) =>
  `${plugin(connection)}/dictation/${encodeURIComponent(take)}/live/${action}`

export async function openLiveDictation(connection: Connection, take: string, provider: string) {
  const response = await callHost(connection, livePath(connection, take, "start"), {
    method: "POST",
    headers: { ...headers(connection), "Content-Type": "application/json" },
    body: JSON.stringify({ provider }),
    signal: within(undefined, 5000),
  })
  await said(response)
  const answer = await response.json()
  if (answer.provider !== provider) throw new Error("Live transcription provider changed.")
}

export async function pushLiveDictation(
  connection: Connection,
  take: string,
  index: number,
  pcm: Blob,
) {
  const response = await callHost(connection, livePath(connection, take, `frame?index=${index}`), {
    method: "POST",
    headers: { ...headers(connection), "Content-Type": "application/octet-stream" },
    body: pcm,
    signal: within(undefined, 4000),
  })
  await said(response)
  const answer = await response.json()
  if (answer.index !== index || typeof answer.text !== "string")
    throw new Error("Live audio frame was not acknowledged.")
  return answer.text as string
}

export async function finishLiveDictation(connection: Connection, take: string, frames: number) {
  const response = await callHost(connection, livePath(connection, take, "finish"), {
    method: "POST",
    headers: { ...headers(connection), "Content-Type": "application/json" },
    body: JSON.stringify({ frames }),
    signal: within(undefined, 40_000),
  })
  return confirmed(response)
}

/** Takes a take off the host at once, rather than waiting for it to expire. */
export async function cancelTake(connection: Connection, take: string) {
  await callHost(connection, `${plugin(connection)}/dictation/${encodeURIComponent(take)}`, {
    method: "DELETE",
    headers: headers(connection),
    signal: within(undefined, WRITE_TIMEOUT_MS),
  }).catch(() => undefined)
}

/** A reply's words in the host's own voice (the plugin's `speak`): the sound, as the host made it. */
export async function speak(connection: Connection, text: string, signal?: AbortSignal) {
  const response = await callHost(connection, `${plugin(connection)}/speak`, {
    method: "POST",
    headers: { ...headers(connection), "Content-Type": "text/plain; charset=utf-8" },
    body: text,
    signal: within(signal, 60_000),
  })
  await said(response)
  return response.blob()
}
