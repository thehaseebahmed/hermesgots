import { questionsIn } from "@/lib/clarify"
import { connectionKey } from "@/lib/connection"
import { heardOf } from "@/lib/dictation-log"
import { namedLevel, type CleanupLevel } from "@/lib/speech"
import { readHeardBy, type HeardBy, type SpeechPatch } from "@/lib/speech"
import { pluginRoot, serverRoot } from "@/lib/host-url"
import {
  READ_TIMEOUT_MS,
  RUN_STREAM_IDLE_MS,
  SPEAK_TIMEOUT_MS,
  VAULT_UNLOCK_MS,
  WRITE_TIMEOUT_MS,
} from "@/lib/freshness"
import type {
  ApprovalChoice,
  Attachment,
  ClarifyAnswers,
  ClarifyQuestion,
  ModelChoice,
  PrChecks,
  PrState,
  RoomAttachment,
  RoomKind,
  RoomMember,
  RoomRecord,
  SessionMode,
  Todo,
  TodoProgress,
} from "@/lib/db"
import { MAX_TODO_DEPTH, sessionMode } from "@/lib/db"
import type { Doc } from "@/lib/merge"
import { pickFields } from "@/lib/model-pick"
import type { ModelUsage } from "@/lib/pricing"
import type { PendingInput, PendingQueue } from "@/lib/pending"
import type { RoomEvent } from "@/lib/room-log"
import { isNative } from "@/lib/platform"
import { ask, sawFrame, sawWords, sent, sentFrom } from "@/lib/net-watch"
import type { Fingerprint, Totals } from "@/lib/dictation-log"
import { promptEntry } from "@/lib/run-prompt"
import type { CronSchedule } from "@/lib/schedule"
import type { NtfyState } from "@/lib/push-transport"
import { readStt, type SttValue } from "@/lib/stt-settings"
import { vaultSources } from "@/lib/vault-unlock"
import { readGeneral } from "@/lib/general-settings"
import { readLlmProviders, type LlmEndpointBody } from "@/lib/llm-providers"
import { readFirmwareImage, type FirmwareImageProgress } from "@/lib/firmware-image"
import {
  parseMcpAccess,
  readMcpAccessOffer,
  type McpAccess,
  type McpAccessOffer,
} from "@/lib/mcp-access"
import type { TakeEntry, Take } from "@/lib/takes"

export type { McpAccess, McpAccessOffer }

/**
 * Client for the Hermes Agent API server (OpenAI-compatible, default port 8642).
 *
 * Streams `/v1/chat/completions` and parses the SSE ourselves because Hermes interleaves
 * named events (`hermes.tool.progress`, `hermes.status`, `approval.request`) with the
 * standard `chat.completion.chunk` frames; OpenAI SDKs silently drop those.
 */

export interface HermesConfig {
  baseUrl: string
  apiKey: string
}

/** A message part in the OpenAI vision shape, which both `/v1/runs` and chat completions take. */
export type ContentPart =
  { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }

export interface ChatMessage {
  role: "system" | "user" | "assistant"
  /** Parts only on the newest message: Hermes flattens history entries to text. */
  content: string | ContentPart[]
}

export interface ToolProgressEvent {
  tool: string
  emoji?: string
  label?: string
  /** Runs don't name tool calls; their completions match the oldest running call of the tool. */
  toolCallId?: string
  status: "running" | "completed" | "failed"
  /** A finished call's output, as Hermes previews it. */
  result?: string
}

export interface ApprovalRequestEvent {
  run_id: string
  command?: string
  description?: string
  choices?: ApprovalChoice[]
  /** When Hermes asked (Unix seconds); the stream's event and the run's status share it. */
  timestamp?: number
}

/** The plugin's `clarify.request` run event: the agent's questions, one card's worth. */
export interface ClarifyRequestEvent {
  run_id: string
  clarify_id: string
  questions?: { id?: string; question?: string; choices?: string[]; multi_select?: boolean }[]
}

/** The plugin's `clarify.responded` run event: how the question ended (answered here or elsewhere). */
export interface ClarifyRespondedEvent {
  run_id: string
  clarify_id: string
  outcome?: string
  answers?: ClarifyAnswers
}

/**
 * A run's `approval.responded` event: Hermes's when a client answered, the plugin's when the
 * approval stopped waiting without one (`timeout`, `cancelled`, `notify_failed`).
 */
export interface ApprovalRespondedEvent {
  run_id: string
  choice?: string
}

/** The questions of a `clarify.request` event in the app's shape; none when the event has none. */
export function clarifyQuestions(event: ClarifyRequestEvent): ClarifyQuestion[] {
  return questionsIn(event.questions)
}

export interface StreamHandlers {
  onRunId?: (runId: string) => void
  onContent?: (delta: string) => void
  onReasoning?: (delta: string) => void
  /** A whole reasoning block; runs only report them once a non-streaming provider finishes. */
  onReasoningBlock?: (text: string) => void
  onTool?: (event: ToolProgressEvent) => void
  onStatus?: (text: string) => void
  onApproval?: (event: ApprovalRequestEvent) => void
  onClarify?: (event: ClarifyRequestEvent) => void
  onClarifyResolved?: (event: ClarifyRespondedEvent) => void
  onApprovalResolved?: (event: ApprovalRespondedEvent) => void
}

/** Hermes sums these over every model call in the turn, tool loops included. */
export interface TurnUsage {
  promptTokens: number
  completionTokens: number
}

export interface StreamResult {
  finishReason: string | null
  usage?: TurnUsage
}

export class HermesError extends Error {
  readonly status?: number
  /** The error envelope's `code`, such as `approval_not_pending`, when Hermes sent one. */
  readonly code?: string
  /** The whole body the refusal carried, for the few routes whose recovery reads a field of it. */
  readonly body?: unknown

  constructor(message: string, status?: number, code?: string, body?: unknown) {
    super(message)
    this.name = "HermesError"
    this.status = status
    this.code = code
    this.body = body
  }
}

/**
 * Whether a failure is the host's own answer — the request reached Hermes and was refused — rather
 * than one that never landed. `request` is the one place that builds these: a transport failure is
 * rethrown without a status, and a refusal carries the one the host sent, so a caller that must tell
 * "away" from "said no" asks here rather than reading `status` itself.
 */
export const hostAnswered = (failure: unknown): failure is HermesError =>
  failure instanceof HermesError && failure.status !== undefined

function endpoint(baseUrl: string, path: string) {
  return `${baseUrl.trim().replace(/\/+$/, "")}${path}`
}

function headers(config: HermesConfig, extra?: Record<string, string>) {
  const h: Record<string, string> = { "Content-Type": "application/json", ...extra }
  if (config.apiKey) h.Authorization = `Bearer ${config.apiKey}`
  return h
}

async function request(url: string, init: RequestInit) {
  let response: Response
  try {
    // The one place a request to a bot's host is made: the network log watches here (ADR 0086).
    response = await ask(url, init)
  } catch (error) {
    if (error instanceof DOMException && ["AbortError", "TimeoutError"].includes(error.name))
      throw error
    throw new HermesError(networkHint(url))
  }
  if (!response.ok) {
    const { message, code, body } = await errorBody(response)
    throw new HermesError(message, response.status, code, body)
  }
  return response
}

function networkHint(url: string) {
  const insecure = url.startsWith("http://")
  const local = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/)/.test(url)
  if (insecure && !local && !isNative() && window.location.protocol === "https:") {
    return "Can't reach Hermes: this page is HTTPS, so the browser blocks plain-HTTP servers on other hosts. Put Hermes behind HTTPS (e.g. Tailscale Serve or a Cloudflare Tunnel)."
  }
  return `Can't reach Hermes. Check it's running and that API_SERVER_CORS_ORIGINS includes ${window.location.origin}.`
}

/**
 * The sentence a refusal carries, read from whichever envelope the route writes: Hermes's own error
 * object (`{"error": {"message": …, "code": …}}`), the cron routes' plain string (`{"error": "…"}`),
 * or a bare `message`. A body naming nothing a reader could understand is left to the caller's
 * sentence below.
 */
async function errorBody(
  response: Response,
): Promise<{ message: string; code?: string; body?: unknown }> {
  let code: string | undefined
  try {
    const body = await response.json()
    if (typeof body?.error?.code === "string") code = body.error.code
    const said = typeof body?.error === "string" ? body.error : body?.error?.message
    const message = said ?? body?.message
    if (message) return { message: String(message), code, body }
  } catch {
    // Not JSON; fall through.
  }
  if (response.status === 401) return { message: "Hermes rejected the API key.", code }
  return { message: `Hermes returned ${response.status} ${response.statusText}`.trim(), code }
}

/** A read that doesn't settle within `ms` rejects with a `TimeoutError`. */
function readWithin(reader: ReadableStreamDefaultReader<Uint8Array>, ms: number) {
  let timer = 0
  const quiet = new Promise<never>((_, reject) => {
    timer = window.setTimeout(
      () => reject(new DOMException("Hermes stopped sending.", "TimeoutError")),
      ms,
    )
  })
  return Promise.race([reader.read(), quiet]).finally(() => window.clearTimeout(timer))
}

/**
 * Yields `{event, data}` for each SSE frame in the body. With `idleMs`, a body that sends nothing
 * for that long (comments included) is cancelled and the read rejects with a `TimeoutError`.
 */
async function* readSse(
  body: ReadableStream<Uint8Array>,
  idleMs?: number,
  /** Called once, when the stream's first frame lands: that instant is what the network log reads. */
  onFrame?: () => void,
) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let framed = false
  try {
    while (true) {
      const { value, done } = await (idleMs ? readWithin(reader, idleMs) : reader.read())
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let boundary: number
      while ((boundary = buffer.search(/\r?\n\r?\n/)) !== -1) {
        const frame = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary).replace(/^\r?\n\r?\n/, "")
        let event = "message"
        const data: string[] = []
        for (const line of frame.split(/\r?\n/)) {
          if (line.startsWith(":")) continue
          const colon = line.indexOf(":")
          const field = colon === -1 ? line : line.slice(0, colon)
          const value = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "")
          if (field === "event") event = value
          else if (field === "data") data.push(value)
        }
        if (data.length) {
          if (onFrame && !framed) {
            framed = true
            onFrame()
          }
          yield { event, data: data.join("\n") }
        }
      }
    }
  } catch (error) {
    // Lets go of the connection, which may be dead without anything having noticed.
    if (error instanceof DOMException && error.name === "TimeoutError")
      void reader.cancel().catch(() => undefined)
    throw error
  } finally {
    reader.releaseLock()
  }
}

export async function streamChat(
  config: HermesConfig,
  options: {
    model: string
    /** With a model chosen for the chat; Hermes honours an explicit provider on every endpoint. */
    provider?: string
    messages: ChatMessage[]
    sessionId?: string
    signal?: AbortSignal
  },
  handlers: StreamHandlers,
): Promise<StreamResult> {
  // Hermes only accepts X-Hermes-Session-Id when an API key is configured.
  const sessionHeader: Record<string, string> =
    options.sessionId && config.apiKey ? { "X-Hermes-Session-Id": options.sessionId } : {}

  const response = await request(endpoint(config.baseUrl, "/chat/completions"), {
    method: "POST",
    headers: headers(config, sessionHeader),
    body: JSON.stringify({
      model: options.model,
      ...(options.provider ? { provider: options.provider } : {}),
      messages: options.messages,
      stream: true,
    }),
    signal: options.signal,
  })
  if (!response.body) throw new HermesError("Hermes returned an empty response.")

  let finishReason: string | null = null
  let usage: TurnUsage | undefined
  let runId: string | null = null

  for await (const { event, data } of readSse(response.body, undefined, () => sawFrame(response))) {
    if (data === "[DONE]") break
    let payload: any
    try {
      payload = JSON.parse(data)
    } catch {
      continue
    }

    switch (event) {
      case "hermes.tool.progress":
        handlers.onTool?.(payload as ToolProgressEvent)
        break
      case "hermes.status":
        if (payload?.text) handlers.onStatus?.(String(payload.text))
        break
      case "approval.request":
        handlers.onApproval?.(payload as ApprovalRequestEvent)
        break
      default: {
        if (payload?.error) {
          throw new HermesError(payload.error.message ?? "Hermes reported an error.")
        }
        if (!runId && typeof payload?.id === "string") {
          runId = payload.id
          handlers.onRunId?.(payload.id)
        }
        const choice = payload?.choices?.[0]
        const delta = choice?.delta
        if (delta?.reasoning_content) handlers.onReasoning?.(delta.reasoning_content)
        if (delta?.content) {
          // The send's own wait is over at its first words (ADR 0086).
          sawWords(response)
          handlers.onContent?.(delta.content)
        }
        if (choice?.finish_reason) finishReason = choice.finish_reason
        if (payload?.usage) {
          usage = {
            promptTokens: Number(payload.usage.prompt_tokens) || 0,
            completionTokens: Number(payload.usage.completion_tokens) || 0,
          }
        }
      }
    }
  }

  return { finishReason, usage }
}

/** Answer a dangerous-command prompt raised mid-stream. `runId` is the completion id. */
export async function respondToApproval(
  config: HermesConfig,
  runId: string,
  choice: ApprovalChoice,
) {
  await request(endpoint(config.baseUrl, `/runs/${encodeURIComponent(runId)}/approval`), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ choice }),
  })
}

/**
 * Answers an approval Hermes's own route could not: a bot's **Main** is its Bot Chat, a turn Hermes
 * delivers to that session rather than running on the request, so the run holds no admission for
 * `POST /v1/runs/{id}/approval` to answer and the plugin settles the prompt where it lives instead
 * (`plugin/bot_chat.py`, ADR 0253). False where this host's plugin doesn't hold it either — an older
 * plugin, or an approval that really has gone.
 */
export async function respondToApprovalWithPlugin(
  config: HermesConfig,
  runId: string,
  choice: ApprovalChoice,
): Promise<boolean> {
  try {
    await request(`${pluginRoot(config.baseUrl)}/runs/${encodeURIComponent(runId)}/approval`, {
      method: "POST",
      headers: headers(config),
      body: JSON.stringify({ choice }),
    })
    return true
  } catch {
    return false
  }
}

export type SkillOrigin = "builtin" | "hub" | "yours" | "plugin"

export interface Skill {
  name: string
  description?: string | null
  category?: string | null
  origin?: SkillOrigin | null
  /** Whether the bot's profile has it switched on; absent where the host couldn't say, which is on. */
  enabled?: boolean | null
  /** Why the host can't load it, in the host's own words; null when it loads. */
  loadError?: string | null
  /** Whether the host honours a switch for it; absent where the host couldn't say, which is yes. */
  switchable?: boolean | null
}

function skillsIn(body: unknown): Skill[] {
  const data = (body as { data?: unknown })?.data
  return Array.isArray(data)
    ? data.filter((s): s is Skill => typeof s?.name === "string" && s.name.length > 0)
    : []
}

/** A bot's own browser, as the screen reads it: the page it is on, and the address of its next frame. */
export type BrowserState = {
  /** Whether a browser is running; false before the screen opens one, and after one stops. */
  alive: boolean
  url: string
  title: string
  /** The page's size, which a tap's position is measured against. */
  viewport: { w: number; h: number }
  /** Who is driving: the bot, or the reader who took over. */
  control: "bot" | "human"
  /** Where the screen draws the newest frame; signed, so an `<img>` can carry it. */
  frame_url: string
  /** The user's Chrome only: the tab group this view is of, which its input is sent to. */
  group: string
  /** The user's Chrome only: why nothing is drawn, as the host's code (`no_task`, `daemon_down`…). */
  reason: string
  /** Whether a tap answers the field it focused. The built-in browser always does. */
  fields: boolean
}

/** One thing the reader does to the page. */
export type BrowserAction =
  | { type: "click"; x: number; y: number }
  | { type: "scroll"; dy: number }
  | { type: "text"; text: string }
  | { type: "key"; key: string }
  | { type: "back" }
  | { type: "reload" }
  | { type: "go"; url: string }

/** The browser's answer as the screen takes it: `frame_url` and the page, whatever the host adds. */
function browserOf(body: unknown): BrowserState {
  const data = (body ?? {}) as Partial<BrowserState>
  return {
    alive: data.alive === true,
    url: typeof data.url === "string" ? data.url : "",
    title: typeof data.title === "string" ? data.title : "",
    viewport: { w: Number(data.viewport?.w) || 390, h: Number(data.viewport?.h) || 844 },
    control: data.control === "human" ? "human" : "bot",
    frame_url: typeof data.frame_url === "string" ? data.frame_url : "",
    group: typeof data.group === "string" ? data.group : "",
    reason: typeof data.reason === "string" ? data.reason : "",
    fields: data.fields !== false,
  }
}

/** Opens the bot's browser — the one its own browser calls use — and answers what it is on. */
export async function openBrowser(
  config: HermesConfig,
  signal?: AbortSignal,
): Promise<BrowserState> {
  const response = await request(`${pluginRoot(config.baseUrl)}/browser/open`, {
    method: "POST",
    headers: headers(config),
    signal,
  })
  return browserOf(await response.json())
}

async function readPage(config: HermesConfig, route: string, signal?: AbortSignal) {
  const response = await request(`${pluginRoot(config.baseUrl)}/${route}`, {
    headers: headers(config),
    signal,
  })
  return browserOf(await response.json())
}

/** What the browser is on now, without starting one. */
export function readBrowser(config: HermesConfig, signal?: AbortSignal): Promise<BrowserState> {
  return readPage(config, "browser", signal)
}

/** The field a tap landed in, where it landed in something text goes into (ADR 0228). */
export type BrowserField = {
  /** What the page calls the field — its label, placeholder or name; empty where it calls it nothing. */
  label: string
  /** Whether it takes several lines, which is what a textarea's dialog offers. */
  multiline: boolean
}

/** The answer to one input: who holds the browser now, and the field a tap focused, if any. */
export type BrowserInput = { control: "bot" | "human"; focus: BrowserField | null }

/** The answer as the screen takes it: an answer that names no field is one to tap through. */
function inputOf(body: unknown): BrowserInput {
  const data = (body ?? {}) as { control?: string; focus?: Partial<BrowserField> | null }
  const focus = data.focus
  return {
    control: data.control === "human" ? "human" : "bot",
    focus:
      focus && typeof focus === "object"
        ? {
            label: typeof focus.label === "string" ? focus.label : "",
            multiline: focus.multiline === true,
          }
        : null,
  }
}

async function sendInput(
  config: HermesConfig,
  route: string,
  body: object,
  signal?: AbortSignal,
): Promise<BrowserInput> {
  const response = await request(`${pluginRoot(config.baseUrl)}/${route}`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(body),
    signal,
  })
  return inputOf(await response.json())
}

/**
 * One input from the reader: a tap, a scroll, text, a key, or a step back or reload. A tap answers
 * the field it landed in, so the screen can open the one thing a phone's keyboard needs — a dialog.
 */
export function sendBrowserInput(
  config: HermesConfig,
  action: BrowserAction,
  signal?: AbortSignal,
): Promise<BrowserInput> {
  return sendInput(config, "browser/input", { action }, signal)
}

/**
 * What the user's own Chrome shows in a WebBridge task's tab, in the built-in browser's shape: the
 * host asks the daemon each time (`webbridge/view`). `session` is the Browser tab's row
 * (`webbridge:<task>`); without one the host draws the newest WebBridge task.
 */
export function readChrome(
  config: HermesConfig,
  session: string,
  signal?: AbortSignal,
): Promise<BrowserState> {
  const query = session ? `?session=${encodeURIComponent(session)}` : ""
  return readPage(config, `webbridge/view${query}`, signal)
}

/** One input into the tab group a read named; the host refuses a page input (`not_held`) until held. */
export function sendChromeInput(
  config: HermesConfig,
  group: string,
  action: BrowserAction,
  signal?: AbortSignal,
): Promise<BrowserInput> {
  return sendInput(config, "webbridge/input", { group, action }, signal)
}

/** Takes the browser over, or gives it back, answering who holds it now. */
export async function holdBrowser(
  config: HermesConfig,
  control: "bot" | "human",
  signal?: AbortSignal,
): Promise<"bot" | "human"> {
  const response = await request(`${pluginRoot(config.baseUrl)}/browser/control`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ control }),
    signal,
  })
  const body = (await response.json()) as { control?: string }
  return body.control === "human" ? "human" : "bot"
}

/** One browser session the bot's host remembers: the task it opened for, and the page it found. */
export interface BrowserSession {
  /** The task Hermes opened the browser for. */
  id: string
  /** When that happened, as the host wrote it: ISO 8601, UTC. */
  at: string
  url: string
  title: string
  /** Where the page was opened: the user's own Chrome through Kimi WebBridge, or the bot's own browser. */
  browser: "webbridge" | "builtin"
}

function sessionOf(row: unknown): BrowserSession | null {
  const data = (row ?? {}) as Record<string, unknown>
  if (typeof data.id !== "string" || !data.id) return null
  return {
    id: data.id,
    at: typeof data.at === "string" ? data.at : "",
    url: typeof data.url === "string" ? data.url : "",
    title: typeof data.title === "string" ? data.title : "",
    browser: data.browser === "webbridge" ? "webbridge" : "builtin",
  }
}

/**
 * The browser sessions the bot's host remembers, newest first (`browser/sessions`): one row each time
 * Hermes asked the plugin for a browser, with the page it was on then.
 */
export async function getBrowserSessions(
  config: HermesConfig,
  signal?: AbortSignal,
): Promise<BrowserSession[]> {
  const response = await request(`${pluginRoot(config.baseUrl)}/browser/sessions`, {
    headers: headers(config),
    signal,
  })
  const body = (await response.json()) as { sessions?: unknown }
  const rows = Array.isArray(body.sessions) ? body.sessions : []
  return rows.map(sessionOf).filter((one): one is BrowserSession => one !== null)
}

/**
 * Closes the tab a session opened, and answers whether a page was still there to close: a row
 * whose page the browser has let go is forgotten all the same (ADR 0228).
 */
export async function closeBrowserSession(
  config: HermesConfig,
  id: string,
  signal?: AbortSignal,
): Promise<{ closed: boolean }> {
  const response = await request(`${pluginRoot(config.baseUrl)}/browser/sessions/close`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ id }),
    signal,
  })
  const body = (await response.json()) as { closed?: unknown }
  return { closed: body.closed === true }
}

/**
 * Every skill the bot's profile holds — the ones it can run and the ones switched off or that no
 * longer load, each carrying `enabled`/`loadError` so a caller filters to what it needs — for the
 * composer's `/` menu and the Skills tab. Hermes's own `/v1/skills` is unscoped and fails on current
 * Hermes, so the plugin lists them under the profile instead.
 */
export async function listSkills(config: HermesConfig, signal?: AbortSignal): Promise<Skill[]> {
  const response = await request(`${pluginRoot(config.baseUrl)}/skills`, {
    headers: headers(config),
    signal,
  })
  return skillsIn(await response.json())
}

export type AgentRosterKind = "peer" | "a2a" | "external"

export interface AgentRosterItem {
  id: string
  name: string
  kind: AgentRosterKind
  host: string
  transport: string
}

const AGENT_ROSTER_KINDS = new Set<string>(["peer", "a2a", "external"])

function agentRosterIn(body: unknown): AgentRosterItem[] {
  const rows = (body as { agents?: unknown } | null)?.agents
  if (!Array.isArray(rows)) return []
  const items: AgentRosterItem[] = []
  for (const row of rows) {
    if (!row || typeof row !== "object") continue
    const rec = row as Record<string, unknown>
    const id = typeof rec.id === "string" ? rec.id.trim() : ""
    const name = typeof rec.name === "string" ? rec.name.trim() : ""
    const kind = typeof rec.kind === "string" ? rec.kind : ""
    if (!id || !name || !AGENT_ROSTER_KINDS.has(kind)) continue
    items.push({
      id,
      name,
      kind: kind as AgentRosterKind,
      host: typeof rec.host === "string" ? rec.host.trim() : "",
      transport: typeof rec.transport === "string" ? rec.transport.trim() : "",
    })
  }
  return items
}

/**
 * Remote agents this bot can hand off to — cross-host `hermes peer` entries, configured A2A
 * agents, and external agents (Claude, ChatGPT, Antigravity) — read from the Gots plugin's
 * `GET /api/plugins/gots/agents` route (`agent_roster` feature).
 */
export async function listAgents(
  config: HermesConfig,
  signal?: AbortSignal,
): Promise<AgentRosterItem[]> {
  const response = await request(`${pluginRoot(config.baseUrl)}/agents`, {
    headers: headers(config),
    signal,
  })
  return agentRosterIn(await response.json())
}

export type ExternalAgentKind = "a2a" | "mcp" | "openai" | "anthropic"

export interface ExternalAgentRecord {
  id: string
  name: string
  kind: ExternalAgentKind
  url: string
  mcp_tool: string
  model: string
  api_key_env: string
  description: string
  timeout: number
  enabled: boolean
  updated_at: number
}

export interface ExternalAgentInput {
  id: string
  name: string
  kind: ExternalAgentKind
  url?: string
  mcp_tool?: string
  model?: string
  api_key_env?: string
  description?: string
  timeout?: number
  enabled?: boolean
}

export interface McpBridgePeer {
  id: string
  name: string
  created_at: number
}

export interface MintedMcpPeer extends McpBridgePeer {
  token: string
}

/** The Inbound MCP endpoint URL external peers (Claude, ChatGPT, Antigravity) connect to. */
export function mcpBridgeUrl(baseUrl: string): string {
  return `${pluginRoot(baseUrl)}/peers/mcp`
}

export async function listExternalAgents(
  config: HermesConfig,
  signal?: AbortSignal,
): Promise<ExternalAgentRecord[]> {
  const response = await request(`${pluginRoot(config.baseUrl)}/external-agents`, {
    headers: headers(config),
    signal,
  })
  const data = (await response.json()) as { agents?: ExternalAgentRecord[] }
  return Array.isArray(data?.agents) ? data.agents : []
}

export async function upsertExternalAgent(
  config: HermesConfig,
  input: ExternalAgentInput,
  signal?: AbortSignal,
): Promise<ExternalAgentRecord> {
  const response = await request(`${pluginRoot(config.baseUrl)}/external-agents`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(input),
    signal: signal ?? AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  const data = (await response.json()) as { agent?: ExternalAgentRecord }
  if (!data?.agent) throw new HermesError("The host answered without the external peer.")
  return data.agent
}

export async function deleteExternalAgent(
  config: HermesConfig,
  agentId: string,
  signal?: AbortSignal,
): Promise<void> {
  await request(`${pluginRoot(config.baseUrl)}/external-agents/${encodeURIComponent(agentId)}`, {
    method: "DELETE",
    headers: headers(config),
    signal: signal ?? AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
}

export async function listMcpBridgePeers(
  config: HermesConfig,
  signal?: AbortSignal,
): Promise<McpBridgePeer[]> {
  const response = await request(`${pluginRoot(config.baseUrl)}/peers/mcp/tokens`, {
    headers: headers(config),
    signal,
  })
  const data = (await response.json()) as { peers?: McpBridgePeer[] }
  return Array.isArray(data?.peers) ? data.peers : []
}

export async function mintMcpBridgePeer(
  config: HermesConfig,
  payload: { id: string; name?: string },
  signal?: AbortSignal,
): Promise<MintedMcpPeer> {
  const response = await request(`${pluginRoot(config.baseUrl)}/peers/mcp/tokens`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(payload),
    signal: signal ?? AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  const data = (await response.json()) as MintedMcpPeer
  if (!data?.token) throw new HermesError("The host answered without a peer token.")
  return data
}

export async function revokeMcpBridgePeer(
  config: HermesConfig,
  peerId: string,
  signal?: AbortSignal,
): Promise<void> {
  await request(`${pluginRoot(config.baseUrl)}/peers/mcp/tokens/${encodeURIComponent(peerId)}`, {
    method: "DELETE",
    headers: headers(config),
    signal: signal ?? AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
}

export interface HermesPeerRecord {
  name: string
  url: string
  key_set: boolean
}

export async function listHostPeers(
  config: HermesConfig,
  signal?: AbortSignal,
): Promise<HermesPeerRecord[]> {
  const response = await request(`${pluginRoot(config.baseUrl)}/peers`, {
    headers: headers(config),
    signal,
  })
  const data = (await response.json()) as { peers?: HermesPeerRecord[] }
  return Array.isArray(data?.peers) ? data.peers : []
}

export async function upsertHostPeer(
  config: HermesConfig,
  payload: { name: string; url: string; key?: string },
  signal?: AbortSignal,
): Promise<HermesPeerRecord> {
  const response = await request(`${pluginRoot(config.baseUrl)}/peers`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(payload),
    signal: signal ?? AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  const data = (await response.json()) as { peer?: HermesPeerRecord }
  if (!data?.peer) throw new HermesError("The host answered without the Hermes peer.")
  return data.peer
}

export async function deleteHostPeer(
  config: HermesConfig,
  peerName: string,
  signal?: AbortSignal,
): Promise<void> {
  await request(`${pluginRoot(config.baseUrl)}/peers/${encodeURIComponent(peerName)}`, {
    method: "DELETE",
    headers: headers(config),
    signal: signal ?? AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
}

/**
 * Connect all, handed to one host whole (`POST peers/mesh`, ADR 0248): every peer in `peers` added,
 * or each removed, on the host's own loop. The host answers before it writes, and the request is
 * `keepalive`, so a reader who closes the app the moment they flip the switch still has it done.
 */
export async function applyHostMesh(
  config: HermesConfig,
  connect: boolean,
  peers: readonly { name: string; url?: string; key?: string }[],
): Promise<void> {
  await request(`${pluginRoot(config.baseUrl)}/peers/mesh`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ connect, peers }),
    keepalive: true,
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
}

/**
 * Sync now, for one host (`POST link/sync`, ADR 0248): the plugin's check-in pass run at once, so a
 * profile the host serves that the account doesn't hold yet is adopted and every record re-published.
 * Answers whether the host had a loop to run it; the pass finishes there with the app closed.
 */
export async function syncHostLink(config: HermesConfig): Promise<boolean> {
  const response = await request(`${pluginRoot(config.baseUrl)}/link/sync`, {
    method: "POST",
    headers: headers(config),
    keepalive: true,
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  const data = (await response.json().catch(() => null)) as { queued?: unknown } | null
  return data?.queued === true
}

/**
 * Switches one of the bot's skills on or off on its Host (the Gots plugin's
 * `POST /skills/<name>/enabled`), answering the row as the change lands. The Host writes the
 * profile's **global** disabled list — one switch means the whole bot, never one platform — clears
 * Hermes's own caches so the change is live for the next turn, and leaves a chat already built with
 * the abilities it had. A skill the profile doesn't have, or one Hermes will not switch, is refused
 * there in the Host's own words.
 */
export async function setSkillEnabled(
  config: HermesConfig,
  name: string,
  enabled: boolean,
  signal?: AbortSignal,
): Promise<Skill> {
  const response = await request(skillPath(config, name, "enabled"), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ enabled }),
    signal: signal ?? AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  const data = (await response.json())?.data as Skill | undefined
  if (!data || typeof data.name !== "string" || !data.name) {
    throw new HermesError("The host answered without the skill.")
  }
  return data
}

export async function removeSkill(
  config: HermesConfig,
  name: string,
  signal?: AbortSignal,
): Promise<Skill[]> {
  const response = await request(skillPath(config, name), {
    method: "DELETE",
    headers: headers(config),
    signal: signal ?? AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return skillsIn(await response.json())
}

export interface SkillView extends Skill {
  /** The skill's SKILL.md exactly as it is on disk — nothing preprocessed, nothing rendered. */
  content: string
  /** Its files by group (`references`, `templates`, `assets`, `scripts`), or null where the Host can't list them. */
  linkedFiles: Record<string, string[]> | null
  /** `available`, `setup_needed` or `unsupported`, where the Host says. */
  readiness_status?: string | null
  setup_help?: string
  gateway_setup_hint?: string
  setup_note?: string
}

export interface SkillFile {
  name: string
  path: string
  content: string
}

function readLinkedFiles(value: unknown): Record<string, string[]> | null {
  if (!value || typeof value !== "object") return null
  const groups: Record<string, string[]> = {}
  for (const [group, paths] of Object.entries(value as Record<string, unknown>)) {
    if (Array.isArray(paths)) {
      groups[group] = paths.filter((path): path is string => typeof path === "string")
    }
  }
  return groups
}

/** One path on the bot's plugin under `root`, every segment escaped. */
function pluginPath(config: HermesConfig, root: string, ...segments: string[]): string {
  const rest = segments.map((segment) => `/${encodeURIComponent(segment)}`).join("")
  return `${pluginRoot(config.baseUrl)}/${root}${rest}`
}

function skillPath(config: HermesConfig, ...segments: string[]): string {
  return pluginPath(config, "skills", ...segments)
}

export async function getSkillView(
  config: HermesConfig,
  name: string,
  signal?: AbortSignal,
): Promise<SkillView> {
  const response = await request(skillPath(config, name), {
    headers: headers(config),
    signal: signal ?? AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  const data = (await response.json())?.data as SkillView | undefined
  if (!data || typeof data.name !== "string" || typeof data.content !== "string") {
    throw new HermesError("The host answered without the skill.")
  }
  return { ...data, linkedFiles: readLinkedFiles(data.linkedFiles) }
}

export async function getSkillFile(
  config: HermesConfig,
  name: string,
  path: string,
  signal?: AbortSignal,
): Promise<SkillFile> {
  const response = await request(
    `${skillPath(config, name, "file")}?path=${encodeURIComponent(path)}`,
    {
      headers: headers(config),
      signal: signal ?? AbortSignal.timeout(READ_TIMEOUT_MS),
    },
  )
  const data = (await response.json())?.data as Partial<SkillFile> | undefined
  if (!data || typeof data.content !== "string") {
    throw new HermesError("The host answered without the file.")
  }
  return { name: name, path: path, content: data.content }
}

/** A bot's MCP server, as the Gots plugin's read reports it: its state in Gots' own words. */
export type McpState = "on" | "off" | "connecting" | "failed" | "needs_access" | "plugin"

export interface McpServer {
  name: string
  state: McpState
  /** Whether the bot's configuration leaves it on; a Host that doesn't say is read as on. */
  enabled: boolean
  /** Where it comes from: the bot's own configuration, or a Hermes plugin that provides it. */
  source: "config" | "plugin"
  /** The Host's own failure text, on a failed one. */
  reason?: string
  /** Whether the Host can start Server access for this row, and so offers Grant access. */
  access: McpAccessOffer
  /**
   * How many tools it offers, where the Host knows: Hermes answers a count for a server it has
   * connected or registered, and none for one it has no runtime state for (see `mcp-server.ts`).
   */
  tools?: number
}

/** The rows a plugin answer wraps (`{"object": {"servers": [...]}}`), or nothing it doesn't carry. */
function wrapped(value: unknown, key: string): unknown {
  return (value as Record<string, Record<string, unknown>> | null)?.object?.[key]
}

/** The rows of one answer or list, each read once, dropping any Gots has no name for. */
function namedRows<T extends { name: string }>(
  rows: unknown,
  read: (raw: unknown) => T | undefined,
): T[] {
  if (!Array.isArray(rows)) return []
  return rows.flatMap((row) => {
    const found = read(row)
    return found === undefined ? [] : [found]
  })
}

/** One path on the bot's plugin under `/mcp`, every segment escaped (`/mcp/<name>/tools`). */
function mcpPath(config: HermesConfig, ...segments: string[]): string {
  return pluginPath(config, "mcp", ...segments)
}

const MCP_STATES = new Set<string>(["on", "off", "connecting", "failed", "needs_access", "plugin"])

/** One row as the plugin reports it, or nothing for one Gots has no name or word for. */
function parseMcpServerRow(raw: unknown): McpServer | undefined {
  const row = raw as Record<string, unknown> | null
  if (typeof row?.name !== "string" || !row.name || !MCP_STATES.has(String(row.state)))
    return undefined
  const state = row.state as McpState
  return {
    name: row.name,
    state,
    // A host that doesn't report the flag is one whose state word is the only answer there is.
    enabled: typeof row.enabled === "boolean" ? row.enabled : state !== "off",
    source: row.source === "plugin" ? "plugin" : "config",
    ...(typeof row.reason === "string" && row.reason ? { reason: row.reason } : {}),
    access: readMcpAccessOffer(row),
    ...(typeof row.tools === "number" && Number.isFinite(row.tools) ? { tools: row.tools } : {}),
  }
}

/**
 * Reads the plugin's `mcp` answer (`{"object": {"servers": [...]}}`) into the servers the screen
 * lists: a row with no name, or a state Gots has no word for, is dropped, and so is an empty reason.
 */
export function parseMcpServers(value: unknown): McpServer[] {
  return namedRows(wrapped(value, "servers"), parseMcpServerRow)
}

/** Reads the plugin's `mcp` write answer (`{"object": {"server": {...}}}`) into the one server. */
export function parseMcpServer(value: unknown): McpServer | undefined {
  return parseMcpServerRow(wrapped(value, "server"))
}

/** The MCP servers the bot's Hermes profile has, read from the Gots plugin. */
export async function listMcpServers(
  config: HermesConfig,
  signal?: AbortSignal,
): Promise<McpServer[]> {
  const response = await request(mcpPath(config), {
    headers: headers(config),
    signal,
  })
  return parseMcpServers(await response.json())
}

/**
 * Switches one of the bot's MCP servers on or off on its Host (the Gots plugin's
 * `POST /mcp/<name>/enabled`), answering the row as the change lands. The Host writes the flag on
 * the bot's profile and makes it live for the bot's next turn; a server a Hermes plugin provides is
 * refused there.
 */
export async function setMcpServerEnabled(
  config: HermesConfig,
  name: string,
  enabled: boolean,
  signal?: AbortSignal,
): Promise<McpServer> {
  const response = await request(mcpPath(config, name, "enabled"), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ enabled }),
    signal,
  })
  const server = parseMcpServer(await response.json())
  if (!server) throw new HermesError("The host answered without the server.")
  return server
}

/**
 * Takes one of the bot's MCP servers away on its Host (the Gots plugin's `DELETE /mcp/<name>`),
 * answering the servers the bot has left. The Host removes the server the way `hermes mcp remove`
 * does — its configuration, the directory it cloned and its stored Server access — keeps the values
 * in the bot's profile environment, and makes the removal live for the bot's next turn; a server a
 * Hermes plugin provides, or one the bot doesn't have, is refused there.
 */
export async function removeMcpServer(
  config: HermesConfig,
  name: string,
  signal?: AbortSignal,
): Promise<McpServer[]> {
  const response = await request(mcpPath(config, name), {
    method: "DELETE",
    headers: headers(config),
    signal,
  })
  return parseMcpServers(await response.json())
}

/**
 * Starts (or resumes) Server access for one of the bot's MCP servers on its Host (the Gots plugin's
 * `POST /mcp/<name>/access`). `site` is the address this app is served from, which the Host turns
 * into the page the flow comes back to — `<site>/mcp/callback/<name>` — so the provider returns the
 * browser to the app rather than to a receiver on the host. The Host answers the provider's URL; a
 * second start while that flow runs answers the same URL. A start that fails before a URL comes back
 * is the Host's own sentence, thrown for the screen to show.
 */
export async function startMcpAccess(
  config: HermesConfig,
  name: string,
  site: string,
  signal?: AbortSignal,
): Promise<McpAccess> {
  const response = await request(mcpPath(config, name, "access"), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ site }),
    signal,
  })
  return parseMcpAccess(await response.json())
}

/**
 * Hands the address a browser ended on back to the running flow (the Gots plugin's
 * `POST /mcp/<name>/access/callback`): the host checks it is that flow's own page — the site's, for
 * that server — checks the state itself and gives it to the flow, which exchanges the code and lands
 * the access. That is how a grant finished in any browser reaches this bot's host.
 */
export async function deliverMcpAccess(
  config: HermesConfig,
  name: string,
  url: string,
  signal?: AbortSignal,
): Promise<void> {
  await request(mcpPath(config, name, "access", "callback"), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ url }),
    signal,
  })
}

/** One entry of Hermes's Catalogue, as the Gots plugin's read reports it. */
export interface McpCatalogueEntry {
  name: string
  /** What the entry is, in Hermes's own words; an entry with nothing to say carries an empty one. */
  description: string
  /** Whether this bot already has it — the Host's own read of the bot's configuration. */
  installed: boolean
  /**
   * Whether adding it leaves anything to fill in — a value its manifest declares. An entry that
   * needs none is added by the tap that picks it (ADR 0014).
   */
  needsConfig: boolean
}

/** One catalogue entry as the plugin reports it, or nothing for one Gots has no name for. */
function parseMcpCatalogueEntry(raw: unknown): McpCatalogueEntry | undefined {
  const entry = raw as Record<string, unknown> | null
  if (typeof entry?.name !== "string" || !entry.name) return undefined
  return {
    name: entry.name,
    description: typeof entry.description === "string" ? entry.description : "",
    installed: entry.installed === true,
    needsConfig: entry.needs_config === true,
  }
}

/**
 * Reads the plugin's catalogue answer (`{"object": {"entries": [...]}}`) into the entries the
 * Catalogue lists: an entry with no name is dropped, and so is anything that isn't an entry at all.
 */
export function parseMcpCatalogue(value: unknown): McpCatalogueEntry[] {
  return namedRows(wrapped(value, "entries"), parseMcpCatalogueEntry)
}

/**
 * Hermes's Catalogue as this bot's Host offers it (the Gots plugin's `GET /mcp/catalogue`): every
 * entry, each marked with whether the bot already has it. A read only — nothing is added, and an
 * entry's declared values are never part of it.
 */
export async function listMcpCatalogue(
  config: HermesConfig,
  signal?: AbortSignal,
): Promise<McpCatalogueEntry[]> {
  const response = await request(mcpPath(config, "catalogue"), {
    headers: headers(config),
    signal,
  })
  return parseMcpCatalogue(await response.json())
}

/** One value a Catalogue entry declares, as its manifest has it and the form is built from it. */
export interface McpCatalogueValue {
  /** The value's own name (the environment variable the entry's manifest declares). */
  name: string
  /** What the manifest asks for, in its own words. */
  prompt: string
  /** Whether the entry can be added with nothing in it. */
  required: boolean
  /** Whether it holds a credential, so its field is masked. */
  secret: boolean
  /** The default the manifest pins, which the form fills in; a secret never carries one. */
  default: string
  /** Whether this Bot already holds a value for it. Its content is never asked for. */
  set: boolean
}

/** One Catalogue entry with the values it declares, as the plugin's entry read reports it. */
export interface McpCatalogueEntryDetail extends McpCatalogueEntry {
  values: McpCatalogueValue[]
}

/** One declared value as the plugin reports it, or nothing for one Gots has no name for. */
function parseMcpCatalogueValue(raw: unknown): McpCatalogueValue | undefined {
  const value = raw as Record<string, unknown> | null
  if (typeof value?.name !== "string" || !value.name) return undefined
  // A Host that says nothing about a value is read the way Hermes's own manifest defaults are:
  // required and secret, the stricter of the two answers.
  const secret = value.secret !== false
  return {
    name: value.name,
    prompt: typeof value.prompt === "string" ? value.prompt : "",
    required: value.required !== false,
    secret,
    // A secret's default is not a thing Gots will fill in, whatever the Host says: the field is
    // masked, so a credential prefilled into it would be one on screen. The plugin never sends one,
    // and this is the client half of the same rule.
    default: !secret && typeof value.default === "string" ? value.default : "",
    set: value.set === true,
  }
}

/**
 * Reads the plugin's entry answer (`{"object": {"entry": {...}}}`) into the one entry with its
 * declared values: an entry with no name is nothing at all, and so is a value with no name, while
 * one the Host says nothing about is read as required and secret rather than as an optional, plain
 * field the user might skip.
 */
export function parseMcpCatalogueEntryDetail(value: unknown): McpCatalogueEntryDetail | undefined {
  const raw = wrapped(value, "entry") as Record<string, unknown> | undefined
  const entry = parseMcpCatalogueEntry(raw)
  if (!entry) return undefined
  return { ...entry, values: namedRows(raw?.values, parseMcpCatalogueValue) }
}

/**
 * One entry of Hermes's Catalogue with the values it declares (the Gots plugin's
 * `GET /mcp/catalogue/<name>`): what the form that adds it is built from. The Host reports only
 * whether it already holds a value for each one — never the value — so nothing the user gave it
 * ever comes back to the screen.
 */
export async function getMcpCatalogueEntry(
  config: HermesConfig,
  name: string,
  signal?: AbortSignal,
): Promise<McpCatalogueEntryDetail | undefined> {
  const response = await request(mcpPath(config, "catalogue", name), {
    headers: headers(config),
    signal,
  })
  return parseMcpCatalogueEntryDetail(await response.json())
}

/**
 * Adds one of the Catalogue's entries to the bot on its Host (the Gots plugin's `POST /mcp/install`),
 * answering every server the bot has afterwards. `values` is what the form collected, by the name
 * each value declares; the Host writes the server's configuration, puts the values it declares
 * secret in the bot's profile environment and makes the add live for the bot's next turn. An entry it
 * doesn't have, a value it doesn't declare, one of its required values left empty and a
 * configuration its own validator refuses are each refused there, with the Host's reason.
 */
export async function installMcpServer(
  config: HermesConfig,
  name: string,
  values: Record<string, string>,
  signal?: AbortSignal,
): Promise<McpServer[]> {
  const response = await request(mcpPath(config, "install"), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ name, values }),
    signal,
  })
  return parseMcpServers(await response.json())
}

/** One value a server's own configuration holds, as its Config tab is built from it. */
export interface McpServerValue {
  /** The environment name the block holds, which is the whole of the row's title. */
  name: string
  /** Whether the bot already holds it. Its content never reaches the screen. */
  set: boolean
}

/** One of a bot's servers with the block it runs (the Gots plugin's `GET /mcp/<name>`). */
export interface McpServerDetail {
  name: string
  source: "config" | "plugin"
  transport: "http" | "stdio"
  url: string
  command: string
  args: string[]
  auth: "none" | "header" | "oauth"
  /** False for a server a Hermes plugin provides, which Hermes refuses to modify. */
  editable: boolean
  values: McpServerValue[]
}

/** What the Config tab saves: only the fields it manages, and the values typed over. */
export interface McpServerEdit {
  transport: "http" | "stdio"
  url?: string
  command?: string
  args?: string[]
  auth?: "none" | "header" | "oauth"
  token?: string
  values?: Record<string, string>
}

/** A server the Catalogue doesn't offer, as the custom form collects it. */
export interface McpCustomServer extends McpServerEdit {
  name: string
}

/** One tool a server offers, as the Host lists it: the name it is called by and what it does. */
export interface McpTool {
  name: string
  description: string
}

/**
 * What the Host answered about one server's tools, and where they came from: Hermes's schema cache
 * (`cached`) or the one probe a tap asked for. A cache miss is an empty list, not an error.
 */
export interface McpTools {
  cached: boolean
  tools: McpTool[]
}

/** One value row as the plugin reports it, read the stricter way where it says less. */
function parseMcpServerValue(raw: unknown): McpServerValue | undefined {
  const value = raw as Record<string, unknown> | null
  if (typeof value?.name !== "string" || !value.name) return undefined
  return { name: value.name, set: value.set === true }
}

/** One server's block as the plugin reports it, or nothing for a row Gots can't draw. */
export function parseMcpServerDetail(value: unknown): McpServerDetail | undefined {
  const raw = wrapped(value, "server") as Record<string, unknown> | undefined
  if (typeof raw?.name !== "string" || !raw.name) return undefined
  const transport = raw.transport === "stdio" ? "stdio" : "http"
  const auth = raw.auth === "header" || raw.auth === "oauth" ? raw.auth : "none"
  return {
    name: raw.name,
    source: raw.source === "plugin" ? "plugin" : "config",
    transport,
    url: typeof raw.url === "string" ? raw.url : "",
    command: typeof raw.command === "string" ? raw.command : "",
    args: Array.isArray(raw.args) ? raw.args.filter((a): a is string => typeof a === "string") : [],
    auth,
    editable: raw.editable === true,
    values: namedRows(raw.values, parseMcpServerValue),
  }
}

/** One server's tools as the plugin reports them, dropping a tool Gots has no name for. */
export function parseMcpTools(value: unknown): McpTools {
  const raw = wrapped(value, "tools") as Record<string, unknown> | undefined
  return {
    cached: raw?.cached === true,
    tools: namedRows(raw?.items, (tool) => {
      const row = tool as Record<string, unknown> | null
      if (typeof row?.name !== "string" || !row.name) return undefined
      return {
        name: row.name,
        description: typeof row.description === "string" ? row.description : "",
      }
    }),
  }
}

/**
 * One of the bot's servers with the block it runs (the Gots plugin's `GET /mcp/<name>`): the
 * transport and its fields, and one row per environment name the block holds. A read only, and the
 * only thing it says about a value the bot holds is whether it has one.
 */
export async function getMcpServer(
  config: HermesConfig,
  name: string,
  signal?: AbortSignal,
): Promise<McpServerDetail | undefined> {
  const response = await request(mcpPath(config, name), { headers: headers(config), signal })
  return parseMcpServerDetail(await response.json())
}

/**
 * Saves the Config tab's edit of one server on its Host (the Gots plugin's `POST /mcp/<name>/config`),
 * answering every server the bot has afterwards. A typed value lands in the bot's profile
 * environment and the block keeps Hermes's `${NAME}` reference; a block Hermes's own validator
 * refuses is refused there, with its sentence.
 */
export async function saveMcpServer(
  config: HermesConfig,
  name: string,
  edit: McpServerEdit,
  signal?: AbortSignal,
): Promise<{ servers: McpServer[]; detail?: McpServerDetail }> {
  const response = await request(mcpPath(config, name, "config"), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(edit),
    signal,
  })
  const body: unknown = await response.json()
  // One round trip answers both: the servers left, and this one's block as the write landed it.
  return { servers: parseMcpServers(body), detail: parseMcpServerDetail(body) }
}

/**
 * Adds a server the Catalogue doesn't offer (the Gots plugin's `POST /mcp/custom`), answering every
 * server the bot has afterwards: a URL, or a command with its arguments and the environment values
 * it needs. The Host refuses a name the bot already has, one a Hermes plugin provides, and a
 * configuration its validator won't take.
 */
export async function addCustomMcpServer(
  config: HermesConfig,
  server: McpCustomServer,
  signal?: AbortSignal,
): Promise<McpServer[]> {
  const response = await request(mcpPath(config, "custom"), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(server),
    signal,
  })
  return parseMcpServers(await response.json())
}

/**
 * One server's tools from Hermes's own schema cache (the Gots plugin's `GET /mcp/<name>/tools`):
 * what a registration wrote, so nothing is connected by asking. An empty answer with `cached` false
 * is a server that has never connected, or one whose configuration has changed since.
 */
export async function listMcpServerTools(
  config: HermesConfig,
  name: string,
  signal?: AbortSignal,
): Promise<McpTools> {
  return readMcpTools(config, name, "GET", signal)
}

/**
 * One server's tools by having the Host probe it once (the Gots plugin's `POST /mcp/<name>/tools`):
 * it connects, lists what the server offers, and disconnects. The only read here that reaches the
 * server, so it is asked for by a tap and given `MCP_TOOLS_MS` rather than a read's timeout.
 */
export async function probeMcpServerTools(
  config: HermesConfig,
  name: string,
  signal?: AbortSignal,
): Promise<McpTools> {
  return readMcpTools(config, name, "POST", signal)
}

/** One server's tools, read from Hermes's schema cache (GET) or by the probe (POST). */
async function readMcpTools(
  config: HermesConfig,
  name: string,
  method: "GET" | "POST",
  signal?: AbortSignal,
): Promise<McpTools> {
  const response = await request(mcpPath(config, name, "tools"), {
    method,
    headers: headers(config),
    signal,
  })
  return parseMcpTools(await response.json())
}

/** A provider the host has credentials for, and the models Hermes offers on it. */
export interface ModelProvider {
  /** What Hermes takes as a run's `provider`. */
  slug: string
  name: string
  models: string[]
}

export interface ModelInfo {
  model?: string
  provider?: string
  /** The configured providers, the current one first; empty when the host lists none. */
  providers: ModelProvider[]
  /** A custom endpoint came back without models: Hermes lists them only once it has probed it. */
  unprobed: boolean
}

/** Hermes's own model picker inventory, keeping only providers that have models to pick. */
function modelProviders(raw: unknown, current?: string): ModelProvider[] {
  if (!Array.isArray(raw)) return []
  const providers = raw.flatMap((row): ModelProvider[] => {
    if (!row || typeof row !== "object" || row.authenticated === false) return []
    const slug = typeof row.slug === "string" ? row.slug : ""
    const listed: unknown[] = Array.isArray(row.models) ? row.models : []
    const models = [...new Set(listed.filter((m): m is string => typeof m === "string" && !!m))]
    if (!slug || !models.length) return []
    return [{ slug, name: typeof row.name === "string" && row.name ? row.name : slug, models }]
  })
  const first = providers.findIndex((p) => p.slug === current)
  return first > 0 ? [providers[first], ...providers.filter((_, i) => i !== first)] : providers
}

/**
 * The LLM and provider behind the profile, and the models its host is configured for. Newer
 * Hermes only, so callers treat null as unknown. `refresh` has Hermes probe every custom endpoint
 * (the dashboard's Refresh Models), which a plain read only does for the current one.
 *
 * Bounded like every other host read, and with no way to lift that bound: a host that took the
 * connection and went quiet must not hold what asked. The abort lands in the catch below, so a read
 * that never answers is the same to the app as a host that names no model.
 */
export async function getModelInfo(
  config: HermesConfig,
  { refresh = false }: { refresh?: boolean } = {},
): Promise<ModelInfo | null> {
  try {
    const query = refresh ? "?refresh=true" : ""
    const response = await request(`${serverRoot(config.baseUrl)}/api/model/options${query}`, {
      headers: headers(config),
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    })
    const body = await response.json()
    const text = (value: unknown) => (typeof value === "string" && value ? value : undefined)
    const provider = text(body?.provider)
    return {
      model: text(body?.model),
      provider,
      providers: modelProviders(body?.providers, provider),
      unprobed:
        Array.isArray(body?.providers) &&
        body.providers.some(
          (row: { authenticated?: unknown; api_url?: unknown; models?: unknown }) =>
            row?.authenticated !== false &&
            typeof row?.api_url === "string" &&
            !!row.api_url &&
            !(Array.isArray(row.models) && row.models.length),
        ),
    }
  } catch {
    return null
  }
}

/** Makes a model the profile's main model in the host's config (the Gots plugin's `model`). */
export async function setHostModel(
  config: HermesConfig,
  choice: { provider: string; model: string },
) {
  await request(`${pluginRoot(config.baseUrl)}/model`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(choice),
  })
}

/** A model a bot falls back to, as its host records it: the same pick the rest of the app passes
 * around (`ModelChoice`). */
export type Fallback = ModelChoice

/**
 * The bot's fallback models on its host, in the order it would try them after the main model (the
 * Gots plugin's `fallbacks`, which is Hermes's own failover chain). Newer plugin only; a host
 * without the route answers 404.
 */
export async function getFallbackModels(
  config: HermesConfig,
  signal?: AbortSignal,
): Promise<Fallback[]> {
  const response = await request(`${pluginRoot(config.baseUrl)}/fallbacks`, {
    headers: headers(config),
    signal,
  })
  return picks((await response.json())?.fallbacks)
}

/** Makes `fallbacks` the bot's chain on its host, in order; an empty list clears it. Answers with
 * the list the host holds, and throws with its reason when it refuses a pick. */
export async function setFallbackModels(
  config: HermesConfig,
  fallbacks: Fallback[],
  signal?: AbortSignal,
) {
  const response = await request(`${pluginRoot(config.baseUrl)}/fallbacks`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ fallbacks }),
    signal,
  })
  return picks((await response.json())?.fallbacks)
}

function picks(value: unknown): ModelChoice[] {
  if (!Array.isArray(value)) return []
  const named: ModelChoice[] = []
  for (const entry of value) {
    const { provider, model } = (entry ?? {}) as { provider?: unknown; model?: unknown }
    if (typeof provider === "string" && typeof model === "string" && provider && model)
      named.push({ provider: provider.trim(), model: model.trim() })
  }
  return named
}

const pickOf = (value: unknown) => picks([value])[0] ?? null

/**
 * The model a bot's delegated tasks run on, from its host's `delegation` section (Hermes's own
 * `delegation.model`); `null` when a child inherits the bot's own model, with `custom` set when
 * that is because the section points at an endpoint written by hand. Newer plugin only; a host
 * without the route answers 404.
 */
export async function getDelegationModel(
  config: HermesConfig,
  signal?: AbortSignal,
): Promise<{ pick: ModelChoice | null; custom: boolean }> {
  const response = await request(`${pluginRoot(config.baseUrl)}/delegation`, {
    headers: headers(config),
    signal,
  })
  const body = await response.json()
  return { pick: pickOf(body?.delegation), custom: body?.custom === true }
}

/** Makes `pick` the model the bot's delegated tasks run on; `null` clears it, so a child inherits
 * the bot's own. Answers with what the host holds, and throws with its reason when it refuses. */
export async function setDelegationModel(
  config: HermesConfig,
  pick: ModelChoice | null,
  signal?: AbortSignal,
): Promise<ModelChoice | null> {
  const response = await request(`${pluginRoot(config.baseUrl)}/delegation`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ delegation: pick }),
    signal,
  })
  return pickOf((await response.json())?.delegation)
}

/**
 * The host's speech settings (`speech.py`): its speech model, the models a pick can be made from
 * with their size and the host's own measurement of each, the last pick that didn't load, and the
 * model a phrase's cleanup runs on. The app reads the fields it draws; `speech.ts` is the shape.
 */
export async function getSpeechSettings(config: HermesConfig, signal?: AbortSignal) {
  const response = await request(`${pluginRoot(config.baseUrl)}/speech`, {
    headers: headers(config),
    signal,
  })
  return ((await response.json())?.speech ?? null) as Record<string, unknown> | null
}

/**
 * One block of a reply spoken by the bot's host, in its own voice (`talk.spoken` in the plugin): the
 * words are the body, and what comes back is the sound, in the type the provider's own file has, so the
 * app plays the bytes it is handed rather than a container it picked. A host with nothing to speak with
 * refuses with a word and a sentence; `speak.ts` reads the word and hands the reader the app's own
 * sentence for it, never the host's.
 */
export async function speakText(
  config: HermesConfig,
  text: string,
  signal?: AbortSignal,
): Promise<Blob> {
  const response = await request(`${pluginRoot(config.baseUrl)}/speak`, {
    method: "POST",
    headers: headers(config, { "Content-Type": "text/plain; charset=utf-8" }),
    body: text,
    signal: signal ?? AbortSignal.timeout(SPEAK_TIMEOUT_MS),
  })
  return response.blob()
}

/** Writes the speech fields that moved, and answers the host's whole record as it now stands. */
export async function setSpeechSettings(
  config: HermesConfig,
  patch: SpeechPatch,
  signal?: AbortSignal,
) {
  const response = await request(`${pluginRoot(config.baseUrl)}/speech`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(patch),
    signal,
  })
  return ((await response.json())?.speech ?? null) as Record<string, unknown> | null
}

/**
 * Asks the host to time its own hearing on the models it has (`speech_probe.py`, ADR 0075), and
 * answers the speech record as it then stands — the same shape the read gives, with the rows
 * carrying their measurement and the one row it recommends. A host already hearing a take answers
 * 409 with its own sentence rather than timing models under it.
 */
export async function probeSpeechSettings(config: HermesConfig, signal?: AbortSignal) {
  const response = await request(`${pluginRoot(config.baseUrl)}/speech/probe`, {
    method: "POST",
    headers: headers(config),
    signal,
  })
  return ((await response.json())?.speech ?? null) as Record<string, unknown> | null
}

/**
 * Writes one speech setting in the bot's own `config.yaml` — a dotted path and a scalar, or `null`
 * to clear it back to the host's default — and answers the host's fresh `stt` block. The host
 * refuses a key the page may not write, and its own sentence is what the page shows.
 */
export async function setSttSetting(
  config: HermesConfig,
  key: string,
  value: SttValue,
  signal?: AbortSignal,
) {
  const response = await request(`${pluginRoot(config.baseUrl)}/stt`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ key, value }),
    signal,
  })
  return readStt(((await response.json())?.stt ?? null) as unknown)
}

/**
 * Writes one speech provider's API key on the bot's host and answers the fresh `stt` block, where
 * that provider's `key_set` is true. The key rides the request body and nothing else: it is never
 * logged, and the answer carries no trace of it. The host refuses a mask or an empty key in its own
 * words.
 */
export async function setSttKey(
  config: HermesConfig,
  provider: string,
  key: string,
  signal?: AbortSignal,
) {
  const response = await request(`${pluginRoot(config.baseUrl)}/stt/key`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ provider, key }),
    signal,
  })
  return readStt(((await response.json())?.stt ?? null) as unknown)
}

/** Removes one speech provider's API key: the name rides the address, since there is no key to send. */
export async function removeSttKey(config: HermesConfig, provider: string, signal?: AbortSignal) {
  const response = await request(
    `${pluginRoot(config.baseUrl)}/stt/key/${encodeURIComponent(provider)}`,
    { method: "DELETE", headers: headers(config), signal },
  )
  return readStt(((await response.json())?.stt ?? null) as unknown)
}

/**
 * Points one speech provider at another address — or back at its own, where `baseUrl` is empty — and
 * answers the fresh `stt` block, in which that provider's `base_url` is what the host now holds. The
 * host refuses a provider whose runtime reads no address of its own, and a URL it couldn't dial, in
 * its own words.
 */
export async function setSttBaseUrl(
  config: HermesConfig,
  provider: string,
  baseUrl: string,
  signal?: AbortSignal,
) {
  const response = await request(`${pluginRoot(config.baseUrl)}/stt/base-url`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ provider, base_url: baseUrl }),
    signal,
  })
  return readStt(((await response.json())?.stt ?? null) as unknown)
}

/**
 * The API-key providers and custom endpoints this bot's Hermes holds, each key as the host masked
 * it (`llm_providers.py`): one read for the page, and every write answers this same block again.
 * Nothing here asks for a key, and nothing builds a mask — the string drawn is the host's own.
 */
export async function getLlmProviders(config: HermesConfig, signal?: AbortSignal) {
  const response = await request(`${pluginRoot(config.baseUrl)}/llm-providers`, {
    headers: headers(config),
    signal,
  })
  return readLlmProviders(((await response.json())?.llm ?? null) as unknown)
}

/**
 * Replaces one key — a provider's catalog slug, or an endpoint's `custom:<id>` — with the key the
 * user typed, and answers the fresh block, which is the only way the page learns the new mask. The
 * host refuses a body whose key is a mask, and its sentence is what the screen shows. The key is
 * never logged here: it rides the request body and nothing else.
 */
export async function setLlmProviderKey(
  config: HermesConfig,
  target: string,
  key: string,
  signal?: AbortSignal,
) {
  const response = await request(`${pluginRoot(config.baseUrl)}/llm-providers/key`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ target, key }),
    signal,
  })
  return readLlmProviders(((await response.json())?.llm ?? null) as unknown)
}

/**
 * Points one provider at another address — the base URL its catalog entry names a variable for —
 * and answers the fresh block. It is its own write and not the key's: a URL is not a credential, so
 * it goes to the bot's `.env` through the host's own environment writer rather than the credential
 * lifecycle. An empty URL takes the override out again and leaves the provider dialling its own
 * address, and the host refuses one it couldn't dial in its own sentence, which the screen shows.
 */
export async function setLlmProviderBaseUrl(
  config: HermesConfig,
  target: string,
  baseUrl: string,
  signal?: AbortSignal,
) {
  const response = await request(`${pluginRoot(config.baseUrl)}/llm-providers/base-url`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ target, base_url: baseUrl }),
    signal,
  })
  return readLlmProviders(((await response.json())?.llm ?? null) as unknown)
}

/**
 * Removes one provider's key — the slug the row names, which rides the address alone — and answers
 * the fresh block, where that row is *Not set*. There is no body, because a removal has no key in it
 * to send: nothing here holds, builds or compares one.
 */
export async function removeLlmProviderKey(
  config: HermesConfig,
  target: string,
  signal?: AbortSignal,
) {
  const response = await request(
    `${pluginRoot(config.baseUrl)}/llm-providers/key/${encodeURIComponent(target)}`,
    { method: "DELETE", headers: headers(config), signal },
  )
  return readLlmProviders(((await response.json())?.llm ?? null) as unknown)
}

/**
 * Writes one custom endpoint — the whole shape of a new one, or the fields an existing one changed —
 * and answers the block with the row as the write left it, which is how the page learns the id the
 * host slugged, the fields it now holds and the mask it made of the key. `id` is what makes the write
 * an edit: the host then patches that entry and keeps every field the body doesn't carry, which is
 * why the form sends only what changed. The host validates the URL, writes `providers.<id>` and puts
 * the key in `.env` behind the entry's `key_env`; its refusal (a URL with no host, a name an endpoint
 * already carries) is the sentence the screen shows. The key is never logged here: it rides the
 * request body and nothing else.
 */
export async function saveLlmEndpoint(
  config: HermesConfig,
  body: LlmEndpointBody,
  signal?: AbortSignal,
) {
  const response = await request(`${pluginRoot(config.baseUrl)}/llm-providers/endpoints`, {
    method: "POST",
    headers: headers(config),
    // The body as the form built it: the id where it edits, the fields that changed, and a key only
    // where one was typed. Nothing is added here that a form didn't hold.
    body: JSON.stringify(body),
    signal,
  })
  return readLlmProviders(((await response.json())?.llm ?? null) as unknown)
}

/**
 * Removes one custom endpoint — the endpoint and the key it was given, together — and answers the
 * fresh block, which no longer holds that row. The endpoint's id rides the address alone: there is
 * no body, and nothing here ever held the key. The host refuses the endpoint its model runs on, in
 * its own sentence ("switch the model first"), which is what the screen shows.
 */
export async function removeLlmEndpoint(
  config: HermesConfig,
  target: string,
  signal?: AbortSignal,
) {
  const response = await request(
    `${pluginRoot(config.baseUrl)}/llm-providers/endpoints/${encodeURIComponent(target)}`,
    { method: "DELETE", headers: headers(config), signal },
  )
  return readLlmProviders(((await response.json())?.llm ?? null) as unknown)
}

// A bot's Hermes settings are the host's config tabs (general.py's table): one path per tab, every
// one answering the same block. General and Delegation keep the addresses they have always had,
// because a plugin at this app's own floor serves only those two — it predates `/config/<tab>` — and
// a row whose feature an older host advertises must still read. The plugin answers both.
export const CONFIG_ROUTES = {
  general: { path: "general", field: "general", label: "General" },
  terminal: { path: "config/terminal", field: "config", label: "Terminal" },
  delegation: { path: "delegation-settings", field: "delegation", label: "Delegation" },
  browser: { path: "config/browser", field: "config", label: "Browser" },
  tts: { path: "config/tts", field: "config", label: "Text-to-speech" },
  stt: { path: "config/stt", field: "config", label: "Speech-to-text" },
  vault: { path: "config/vault", field: "config", label: "Vault" },
} as const satisfies Record<string, { path: string; field: string; label: string }>

export type ConfigTab = keyof typeof CONFIG_ROUTES

export const isConfigTab = (tab: string): tab is ConfigTab => tab in CONFIG_ROUTES

async function configBlock(
  config: HermesConfig,
  tab: ConfigTab,
  init: Omit<RequestInit, "headers">,
) {
  const { path, field } = CONFIG_ROUTES[tab]
  const response = await request(`${pluginRoot(config.baseUrl)}/${path}`, {
    ...init,
    headers: headers(config),
  })
  return readGeneral(((await response.json())?.[field] ?? null) as unknown)
}

export function getConfigSettings(config: HermesConfig, tab: ConfigTab, signal?: AbortSignal) {
  return configBlock(config, tab, { signal })
}

/**
 * Writes one of those settings in the bot's own `config.yaml` — a dotted path and the value its kind
 * takes, or `null` to clear it back to the host's default — and answers the host's fresh block. The
 * host refuses a key the page may not write, and its own sentence is what the page shows.
 */
export function setConfigSetting(
  config: HermesConfig,
  tab: ConfigTab,
  key: string,
  value: unknown,
  signal?: AbortSignal,
) {
  return configBlock(config, tab, { method: "POST", body: JSON.stringify({ key, value }), signal })
}

/**
 * Whether this bot's host tells the model the component library, which is also whether the app
 * draws a reply's blocks: profile-wide, written from Appearance (the Gots plugin's `openui`). A
 * host that answers without the flag hasn't said off, and nothing but an off stops the drawing.
 * Newer plugin only; a host without the route answers 404.
 */
export async function getOpenUI(config: HermesConfig, signal?: AbortSignal): Promise<boolean> {
  const response = await request(`${pluginRoot(config.baseUrl)}/openui`, {
    headers: headers(config),
    signal,
  })
  return openuiEnabled(await response.json())
}

/** Turns interfaces on or off for the whole profile, and answers with what the host now holds. */
export async function setOpenUI(
  config: HermesConfig,
  enabled: boolean,
  signal?: AbortSignal,
): Promise<boolean> {
  const response = await request(`${pluginRoot(config.baseUrl)}/openui`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ enabled }),
    signal,
  })
  return openuiEnabled(await response.json())
}

/** The host's answer as the switch: off only when it says so, so silence leaves the app drawing. */
function openuiEnabled(body: unknown) {
  return (body as { enabled?: unknown } | null)?.enabled !== false
}

/**
 * How long a research or meeting model call may take, in seconds, held per bot on its host
 * (`model_timeout.py`). A host that answers without a usable number is read as the default it
 * runs on, since the call goes on either way.
 */
export const DEFAULT_MODEL_TIMEOUT_S = 120

const timeoutSeconds = (body: unknown, fallback: number) => {
  const held = (body as { seconds?: unknown } | null)?.seconds
  return typeof held === "number" && Number.isInteger(held) && held > 0 ? held : fallback
}

export async function getModelTimeout(config: HermesConfig, signal?: AbortSignal) {
  const response = await request(`${pluginRoot(config.baseUrl)}/model-timeout`, {
    headers: headers(config),
    signal,
  })
  return timeoutSeconds(await response.json(), DEFAULT_MODEL_TIMEOUT_S)
}

/** Writes the bot's timeout, and answers what the host now holds: it refuses a value outside its range. */
export async function setModelTimeout(config: HermesConfig, seconds: number, signal?: AbortSignal) {
  const response = await request(`${pluginRoot(config.baseUrl)}/model-timeout`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ seconds }),
    signal,
  })
  return timeoutSeconds(await response.json(), seconds)
}

/** How a bot browses: the built-in browser alone, Kimi WebBridge beside it, or WebBridge alone. */
export type WebBridgeMode = "builtin" | "alongside" | "webbridge"

/** How the bot's WebBridge daemon answered, in the plugin's one word for it (`plugin/webbridge.py`). */
export type WebBridgeState =
  "ready" | "no_extension" | "daemon_down" | "unreachable" | "not_webbridge" | "unknown"

/** A bot's WebBridge setting, held on its host, with how the daemon answered when the host asked. */
export type WebBridgeRecord = {
  mode: WebBridgeMode
  url: string
  scripts: boolean
  defaultUrl: string
  status: { state: WebBridgeState; version: string | null; update: boolean }
  /** On a write only: the fields it changed, sent alone so a field another device moved stays. */
  change?: Partial<Pick<WebBridgeRecord, "mode" | "url" | "scripts">>
}

/** The address a plugin uses where the bot set none: the daemon's own loopback port. */
export const WEBBRIDGE_DEFAULT_URL = "http://127.0.0.1:10086"

const WEBBRIDGE_MODES: readonly WebBridgeMode[] = ["builtin", "alongside", "webbridge"]
const WEBBRIDGE_STATES: readonly WebBridgeState[] = [
  "ready",
  "no_extension",
  "daemon_down",
  "unreachable",
  "not_webbridge",
  "unknown",
]

/**
 * The host's answer as the record the page draws. Anything it can't read reads as the built-in
 * browser alone, which is what the plugin itself falls back on: a bot is never shown as holding the
 * user's browser on an answer nobody can read.
 */
export function webBridgeRecord(body: unknown, last?: WebBridgeRecord["status"]): WebBridgeRecord {
  const held = (body ?? {}) as Record<string, unknown>
  // The host asks its daemon only when the answer is about it; a `null` status means "nothing was
  // asked", so the last answer stands rather than reading as unchecked.
  if (held.status == null && last)
    return { ...webBridgeRecord({ ...held, status: {} }), status: last }
  const status = (held.status ?? {}) as Record<string, unknown>
  const defaultUrl = typeof held.default_url === "string" ? held.default_url : WEBBRIDGE_DEFAULT_URL
  return {
    mode: WEBBRIDGE_MODES.find((one) => one === held.mode) ?? "builtin",
    url: typeof held.url === "string" && held.url ? held.url : defaultUrl,
    scripts: held.scripts === true,
    defaultUrl,
    status: {
      state: WEBBRIDGE_STATES.find((one) => one === status.state) ?? "unknown",
      version: typeof status.version === "string" ? status.version : null,
      update: status.update === true,
    },
  }
}

/** Reads the bot's WebBridge setting; the host asks its daemon as it answers while it is in use. */
export async function getWebBridge(config: HermesConfig, signal?: AbortSignal) {
  const response = await request(`${pluginRoot(config.baseUrl)}/webbridge`, {
    headers: headers(config),
    signal,
  })
  return webBridgeRecord(await response.json())
}

/**
 * Writes any of the setting's three fields and answers the whole record. The host refuses an address
 * it won't hold (`insecure_address`, `bad_address`) with its own sentence.
 */
export async function setWebBridge(
  config: HermesConfig,
  change: Partial<Pick<WebBridgeRecord, "mode" | "url" | "scripts">>,
  signal?: AbortSignal,
  last?: WebBridgeRecord["status"],
) {
  const response = await request(`${pluginRoot(config.baseUrl)}/webbridge`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(change),
    signal,
  })
  return webBridgeRecord(await response.json(), last)
}

/** Takes the user's Chrome from the bot, or gives it back: `human` keeps its webbridge tools out. */
export async function holdWebBridge(
  config: HermesConfig,
  control: "bot" | "human",
  signal?: AbortSignal,
): Promise<"bot" | "human"> {
  const response = await request(`${pluginRoot(config.baseUrl)}/webbridge/control`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ control }),
    signal,
  })
  const body = (await response.json()) as { control?: string }
  return body.control === "human" ? "human" : "bot"
}

/** The bot's password managers, as the Desktop's Settings list them (`plugin/vault.py`). */
export async function getVaultSources(config: HermesConfig, signal?: AbortSignal) {
  const response = await request(`${pluginRoot(config.baseUrl)}/vault`, {
    headers: headers(config),
    signal: signal ?? AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  return vaultSources(await response.json())
}

/**
 * Unlocks one of the bot's password managers with the master password the user typed. It travels on
 * this one request to the bot's own plugin, which hands it to the manager's CLI: it is never a
 * message, and nothing here keeps it. A refusal carries its word (`vault_unlock_failed`, …).
 */
export async function unlockVault(config: HermesConfig, name: string, password: string) {
  await request(`${pluginRoot(config.baseUrl)}/vault/unlock`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ name, password }),
    signal: AbortSignal.timeout(VAULT_UNLOCK_MS),
  })
}

export async function checkHealth(config: HermesConfig, signal?: AbortSignal) {
  const response = await request(`${serverRoot(config.baseUrl)}/health`, {
    headers: headers(config),
    signal,
  })
  return response.json().catch(() => ({}))
}

/** The title Hermes gave a session (it auto-titles chats in the background). Best effort. */
export async function getSessionTitle(
  config: HermesConfig,
  sessionId: string,
  signal?: AbortSignal,
): Promise<string | undefined> {
  try {
    const response = await request(
      `${serverRoot(config.baseUrl)}/api/sessions/${encodeURIComponent(sessionId)}`,
      { headers: headers(config), signal },
    )
    const body = await response.json()
    const title = body?.session?.title
    return typeof title === "string" && title.trim() ? title.trim() : undefined
  } catch {
    return undefined
  }
}

/** A stored transcript row, as `GET /api/sessions/{id}/messages` returns it. */
export interface SessionMessage {
  id: number
  role: "system" | "user" | "assistant" | "tool"
  content?: string | null
  tool_call_id?: string | null
  tool_calls?: { id?: string; function?: { name?: string; arguments?: unknown } }[] | string | null
  tool_name?: string | null
  /** Unix seconds. */
  timestamp?: number | null
  reasoning?: string | null
  reasoning_content?: string | null
  display_kind?: string | null
  /**
   * Display-only metadata a row carries: on a subagent's result, the delegation it reports from (an
   * answer from a host that sends it; the API leaves it off, so the notification's own header is
   * what names the delegation there).
   */
  display_metadata?: {
    delegation_id?: string
    task_count?: number
    completed_count?: number
    failed_count?: number
    duration_seconds?: number
    /** `task_failure:<index>` on an early warning from a fan-out still running. */
    delivery_notice?: string
    notification_category?: string
    /** The host keeps the row out of the thread: it is written as `hidden` instead. */
    presentation_suppressed?: boolean
    /** On a routine's message, the delivery it came from — the one id that survives a compaction. */
    routine?: { execution?: string } | null
  } | null
  finish_reason?: string | null
}

/**
 * One page of a session's transcript, counted back from the newest row (`offset` rows skipped)
 * but returned oldest first. A 404 means Hermes has no such session.
 *
 * `includeCompacted` asks for the display read, which also carries the rows a compaction archived:
 * one row per logical message, deduped by the host, so a turn a compaction carried forward under a
 * fresh row id comes back once — as the live copy. It counts its offset in those logical messages
 * and refuses keyset paging, so it's the window's own numbering, never the live transcript's.
 */
export async function listSessionMessages(
  config: HermesConfig,
  sessionId: string,
  {
    limit,
    offset,
    includeCompacted,
    signal,
  }: { limit: number; offset: number; includeCompacted?: boolean; signal?: AbortSignal },
): Promise<SessionMessage[]> {
  const query = new URLSearchParams({ order: "latest", limit: `${limit}`, offset: `${offset}` })
  if (includeCompacted) query.set("include_compacted", "1")
  try {
    const response = await request(
      `${serverRoot(config.baseUrl)}/api/sessions/${encodeURIComponent(sessionId)}/messages?${query}`,
      { headers: headers(config), signal },
    )
    const body = await response.json()
    const data: unknown = body?.data
    return Array.isArray(data) ? data.filter((m) => typeof m?.id === "number") : []
  } catch (error) {
    if (error instanceof HermesError && error.status === 404) return []
    throw error
  }
}

/** A row of Hermes's cron execution ledger. */
export interface CronExecution {
  status: "claimed" | "running" | "completed" | "failed" | "unknown"
  claimed_at?: string | null
  started_at?: string | null
  finished_at?: string | null
  error?: string | null
}

export interface CronJob {
  id: string
  /** The name the host stores, `""` where it holds none — what a form would save back. */
  name: string
  /** The word a card draws for the job: the stored name, else the id it is stored under. */
  title: string
  /** What the routine does, as the host stores it. */
  prompt: string
  /** The skills it may use, as the host stores them. */
  skills: string[]
  /** Where a run delivers, as the host stores it: `""` where it named none. */
  deliver: string
  schedule: CronSchedule
  enabled: boolean
  /** `scheduled`, `paused`, `running`, `completed` or `error`. */
  state?: string
  nextRunAt?: string | null
  lastRunAt?: string | null
  /** `ok`, `error` or `delivery_failed`. */
  lastStatus?: string | null
  lastError?: string | null
  failureStreak: number
}

/**
 * A job as this app keeps it: what a card draws of it, and the record a form would edit — the stored
 * name beside the word a card is named by, and the fields a write sends back.
 */
function toCronJob(raw: any): CronJob | null {
  if (typeof raw?.id !== "string") return null
  const spec = raw.schedule && typeof raw.schedule === "object" ? raw.schedule : {}
  const display = raw.schedule_display ?? spec.display ?? spec.expr ?? raw.schedule
  const name = typeof raw.name === "string" ? raw.name : ""
  return {
    id: raw.id,
    name,
    title: name || raw.id,
    prompt: typeof raw.prompt === "string" ? raw.prompt : "",
    skills: Array.isArray(raw.skills)
      ? raw.skills.filter((skill: unknown): skill is string => typeof skill === "string")
      : [],
    deliver: typeof raw.deliver === "string" ? raw.deliver : "",
    schedule: {
      kind: typeof spec.kind === "string" ? spec.kind : undefined,
      minutes: typeof spec.minutes === "number" ? spec.minutes : undefined,
      expr: typeof spec.expr === "string" ? spec.expr : undefined,
      runAt: typeof spec.run_at === "string" ? spec.run_at : undefined,
      display: typeof display === "string" ? display : "",
    },
    enabled: raw.enabled !== false,
    state: raw.state ?? undefined,
    nextRunAt: raw.next_run_at,
    lastRunAt: raw.last_run_at,
    lastStatus: raw.last_status,
    lastError: raw.last_error,
    failureStreak: Number(raw.failure_streak) || 0,
  }
}

/**
 * Every cron job on the profile, paused ones included. `signal` is the deadline the caller holds the
 * read to — a pass that must settle even when a host never answers hands its own in.
 */
export async function listCronJobs(config: HermesConfig, signal?: AbortSignal): Promise<CronJob[]> {
  const response = await request(`${serverRoot(config.baseUrl)}/api/jobs?include_disabled=true`, {
    headers: headers(config),
    signal: signal ?? AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  const body = await response.json()
  const jobs: unknown[] = Array.isArray(body?.jobs) ? body.jobs : []
  return jobs.map(toCronJob).filter((job): job is CronJob => job !== null)
}

/**
 * One cron job by id, as the host holds it, in the same record a card draws. A job the host no longer
 * has is Hermes's 404, thrown as the `HermesError` it is, so a screen can say the routine is gone
 * rather than claim a failure it cannot name.
 */
export async function getCronJob(config: HermesConfig, jobId: string): Promise<CronJob> {
  const response = await request(
    `${serverRoot(config.baseUrl)}/api/jobs/${encodeURIComponent(jobId)}`,
    {
      headers: headers(config),
    },
  )
  const body = await response.json()
  const job = toCronJob(body?.job)
  if (!job) throw new HermesError("The host answered without the routine.")
  return job
}

/**
 * Pause, resume or run a job now. Answers the job as the host holds it after the write — the control
 * routes answer `{ job }`, which a caller that has just written needs to see — and `null` for a host
 * that answered with no job of its own. A refusal throws, as it always has.
 */
export async function controlCronJob(
  config: HermesConfig,
  jobId: string,
  action: "pause" | "resume" | "run",
): Promise<CronJob | null> {
  const response = await request(
    `${serverRoot(config.baseUrl)}/api/jobs/${encodeURIComponent(jobId)}/${action}`,
    {
      method: "POST",
      headers: headers(config),
      body: "{}",
    },
  )
  // A host that answered a success with no body answered no job; it is no refusal either.
  const body = await response.json().catch(() => null)
  return toCronJob(body?.job)
}

/**
 * The five settings a routine's save writes — exactly the fields the routine's form shows, which is
 * what Hermes's own job update writes back. A field left out is a field the save doesn't touch, so a
 * setting this app cannot show is never rewritten or nulled.
 */
export interface CronJobUpdate {
  name?: string
  prompt?: string
  schedule?: string
  deliver?: string
  skills?: string[]
}

/**
 * Change a routine's settings and answer the job the store now holds.
 *
 * The door is the plugin's own route, because Hermes's API server answers every CORS preflight with
 * GET, POST, DELETE and OPTIONS — so no browser can send the `PATCH /api/jobs/{id}` that would do
 * this, while a POST reaches the host. The body is the patch itself: only the fields that changed.
 */
export async function updateCronJob(
  config: HermesConfig,
  jobId: string,
  patch: CronJobUpdate,
): Promise<CronJob> {
  const response = await request(
    `${pluginRoot(config.baseUrl)}/cron/jobs/${encodeURIComponent(jobId)}`,
    { method: "POST", headers: headers(config), body: JSON.stringify(patch) },
  )
  const body = await response.json()
  const job = toCronJob(body?.job)
  if (!job) throw new HermesError("The host answered without the routine.")
  return job
}

/**
 * Make a routine and answer the job the host made.
 *
 * The official `POST /api/jobs`, which a browser may send — unlike the update, whose `PATCH` the
 * host's CORS preflight refuses (`AGENTS.md`, Hermes API). The body is the five settings the form
 * shows, because a create has nothing to be partial about.
 */
export async function createCronJob(config: HermesConfig, body: CronJobUpdate): Promise<CronJob> {
  const response = await request(`${serverRoot(config.baseUrl)}/api/jobs`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(body),
  })
  const answer = await response.json()
  const job = toCronJob(answer?.job)
  if (!job) throw new HermesError("The host answered without the routine it made.", response.status)
  return job
}

/**
 * Take a routine away, and its run history with it. The official `DELETE /api/jobs/{id}`, which a
 * browser may send. A host that answers 404 is not refusing: the routine is gone either way, which
 * is what the reader asked for.
 */
export async function deleteCronJob(config: HermesConfig, jobId: string): Promise<void> {
  try {
    await request(`${serverRoot(config.baseUrl)}/api/jobs/${encodeURIComponent(jobId)}`, {
      method: "DELETE",
      headers: headers(config),
    })
  } catch (error) {
    if (error instanceof HermesError && error.status === 404) return
    throw error
  }
}

/** One run from Hermes's cron execution ledger, as the Gots plugin serves it. */
export interface CronExecutionRun extends CronExecution {
  id: string
  job_id: string
  /** The session the run wrote in `state.db`, where one exists (`local-*` or `cron_<job>_<ts>`). */
  session_id?: string | null
  /** `delivered`, `failed`, `queued`, `suppressed`, `not_configured`, ... */
  delivery_outcome?: string | null
}

export { pluginRoot }

/** What one read of the plugin's `info` answered: its version, features and the seats it holds. */
export interface PluginInfo {
  version: string | null
  features: string[] | null
  /**
   * The profiles this connection may seat in a room, or null where the Host named none — an older
   * Host, whose picker filters nothing (ADR 0128).
   */
  rooms: { seatable: string[] | null }
  /**
   * Why this Host says it can't show a browser — no Chromium, or a terminal in a sandbox its port
   * isn't reachable from (`info`'s `browser_reason`) — or null where it says nothing: a Host that
   * can show one, or one from before it said.
   */
  browserReason: string | null
  /** Canonical Hermes profile name reported by the host (`default` or named slug). */
  profile?: string | null
  /** Presentation display name set on the Hermes host (`profile.yaml` `display_name`). */
  displayName?: string | null
}

/**
 * A list a Host may name in its `info` answer: the strings it holds, or null where it named none.
 */
function namedList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null
  return value.filter((one): one is string => typeof one === "string")
}

async function pluginInfoBody(config: HermesConfig, signal?: AbortSignal): Promise<PluginInfo> {
  const response = await request(`${pluginRoot(config.baseUrl)}/info`, {
    headers: headers(config),
    signal,
  })
  const body = await response.json()
  return {
    version: typeof body?.version === "string" && body.version ? body.version : null,
    features: namedList(body?.features),
    rooms: { seatable: namedList(body?.rooms?.seatable) },
    browserReason:
      typeof body?.browser_reason === "string" && body.browser_reason ? body.browser_reason : null,
    profile: typeof body?.profile === "string" && body.profile.trim() ? body.profile.trim() : null,
    displayName:
      typeof body?.display_name === "string" && body.display_name.trim()
        ? body.display_name.trim()
        : null,
  }
}

/**
 * The plugin's `info` in one bounded read, asked anew by every caller: its version and features
 * from the same answer, so two questions about one host can't disagree, and a caller that wants
 * the host's state now gets it. `getPluginFeatureList` is the remembered view over this.
 */
export const getPluginInfo = (config: HermesConfig): Promise<PluginInfo> =>
  pluginInfoBody(config, AbortSignal.timeout(READ_TIMEOUT_MS))

/** What the Gots plugin on the bot's server offers (`info`'s `features`). */
export const getPluginFeatures = (config: HermesConfig, signal?: AbortSignal): Promise<string[]> =>
  pluginInfoBody(config, signal).then((info) => info.features ?? [])

/** The Gots plugin's version on the bot's server, or null when it doesn't answer. */
export function getPluginVersion(config: HermesConfig): Promise<string | null> {
  return getPluginInfo(config)
    .then((info) => info.version)
    .catch(() => null)
}

const pluginAnswers = new Map<string, Promise<PluginInfo | null>>()

/**
 * That `info` answer kept whole, asked once per server and key: the features a control is gated on
 * and the seats a room may take come from the same read, so asking after both costs the Host one
 * call. **null** is the Host not answering, and a failed ask is dropped, so the next caller asks
 * again. An answer without a feature list is still an answer: a Host's roster stands on its own
 * (ADR 0128), so only a read that returned nothing is forgotten.
 */
export function getPluginAnswer(config: HermesConfig): Promise<PluginInfo | null> {
  const key = connectionKey(config)
  let pending = pluginAnswers.get(key)
  if (!pending) {
    pending = getPluginInfo(config).catch(() => null)
    pluginAnswers.set(key, pending)
    void pending.then((found) => {
      if (!found) pluginAnswers.delete(key)
    })
  }
  return pending
}

/**
 * Forgets the answer that connection gave, so the next ask reads the Host again: the roster it
 * named was wrong, and a create it refused is what said so (ADR 0128).
 */
export function forgetPluginAnswer(config: HermesConfig) {
  pluginAnswers.delete(connectionKey(config))
}

/**
 * The features the Gots plugin on the bot's server advertises (`info`'s `features`). **null** is the
 * Host not answering — a different answer from a plugin that answered without the feature.
 */
export function getPluginFeatureList(config: HermesConfig): Promise<string[] | null> {
  return getPluginAnswer(config).then((info) => info?.features ?? null)
}

/** `getPluginFeatureList`, for one feature. */
export async function hasPluginFeature(config: HermesConfig, feature: string) {
  return Boolean((await getPluginFeatureList(config))?.includes(feature))
}

/** A message waiting on the Hermes host for the session's run to finish. */
export interface QueueItem {
  id: string
  text: string
  attachments: { name: string; type?: string; size?: number; path?: string }[]
  createdAt: number
  /** The run the plugin started with it, once sent. */
  runId?: string
  runStatus?: string
  /** Why the plugin couldn't start it; the queue waits until it's sent again. */
  error?: string
}

function queueItem(raw: Record<string, unknown>): QueueItem {
  return {
    id: String(raw.id),
    text: typeof raw.text === "string" ? raw.text : "",
    attachments: Array.isArray(raw.attachments) ? raw.attachments : [],
    createdAt: Number(raw.created_at) || Date.now(),
    runId: typeof raw.run_id === "string" ? raw.run_id : undefined,
    runStatus: typeof raw.run_status === "string" ? raw.run_status : undefined,
    error: typeof raw.error === "string" ? raw.error : undefined,
  }
}

function objects<T>(value: unknown, row: (raw: Record<string, unknown>) => T): T[] {
  return Array.isArray(value)
    ? value
        .filter(
          (item): item is Record<string, unknown> => Boolean(item) && typeof item === "object",
        )
        .map(row)
    : []
}

function queueRoot(config: HermesConfig, sessionId: string) {
  return `${pluginRoot(config.baseUrl)}/sessions/${encodeURIComponent(sessionId)}/queue`
}

/** The session's queue on the plugin: what waits, and what it sent in the last hour. */
export async function getQueue(config: HermesConfig, sessionId: string) {
  const response = await request(queueRoot(config, sessionId), { headers: headers(config) })
  const body = await response.json()
  return {
    items: objects(body?.items, queueItem),
    sent: objects(body?.sent, queueItem),
    paused: Boolean(body?.paused),
  }
}

/** Queues a turn on the plugin, which starts it with `run` once the session's run is over. */
export async function addToQueue(
  config: HermesConfig,
  sessionId: string,
  item: { text: string; attachments: QueueItem["attachments"]; run: Record<string, unknown> },
) {
  const response = await request(queueRoot(config, sessionId), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ text: item.text, attachments: item.attachments, body: item.run }),
  })
  const answer = (await response.json())?.item
  // An answer with no item means the plugin kept nothing, so the message did not go: said here, where
  // every caller hands it back or keeps it as its own, rather than drawn as a row nobody holds.
  if (!answer?.id) throw new HermesError("This bot's plugin didn't take the message.")
  return queueItem(answer)
}

/** `remove` drops a queued message, `send` puts it first and lets a paused queue go, `steer` hands it to the running reply. */
export async function queueAction(
  config: HermesConfig,
  sessionId: string,
  itemId: string,
  action: "remove" | "send" | "steer",
) {
  const response = await request(
    `${queueRoot(config, sessionId)}/${encodeURIComponent(itemId)}/${action}`,
    { method: "POST", headers: headers(config) },
  )
  return (await response.json()) as Record<string, unknown>
}

function pendingRoot(config: HermesConfig, sessionId: string) {
  return `${pluginRoot(config.baseUrl)}/sessions/${encodeURIComponent(sessionId)}/pending`
}

function pendingInput(raw: Record<string, unknown>): PendingInput {
  return { id: String(raw.id), text: typeof raw.text === "string" ? raw.text : "" }
}

function pendingQueue(body: unknown): PendingQueue {
  const held = (body ?? {}) as Record<string, unknown>
  return {
    items: objects(held.items, pendingInput),
    lost: typeof held.lost === "string" ? held.lost : null,
    running: held.running === true,
  }
}

/** The queue Hermes itself keeps for a session (`plugin/pending.py`): what waits in it, and which row
 * a restart left unfinishable. Bounded like every other read on the screen. */
export async function getPending(config: HermesConfig, sessionId: string) {
  const response = await request(pendingRoot(config, sessionId), {
    headers: headers(config),
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  return pendingQueue(await response.json())
}

/**
 * Acknowledges a lost turn so the messages queued behind it run, and answers what the host holds
 * afterwards. The lost input is not replayed: it stays in the transcript, to be sent again.
 */
export async function discardPending(config: HermesConfig, sessionId: string, admissionId: string) {
  const response = await request(
    `${pendingRoot(config, sessionId)}/${encodeURIComponent(admissionId)}/discard`,
    { method: "POST", headers: headers(config), signal: AbortSignal.timeout(WRITE_TIMEOUT_MS) },
  )
  return pendingQueue(await response.json())
}

function researchRoot(config: HermesConfig, id?: string) {
  const root = `${pluginRoot(config.baseUrl)}/research`
  return id ? `${root}/${encodeURIComponent(id)}` : root
}

function roomRoot(config: HermesConfig, roomId: string) {
  return `${pluginRoot(config.baseUrl)}/rooms/${encodeURIComponent(roomId)}`
}

/** The roster a room's read carries, in the words the plugin's seam translates it into. */
function roomMember(raw: Record<string, unknown>): RoomMember {
  const text = (key: string) => (typeof raw[key] === "string" ? (raw[key] as string) : undefined)
  return {
    memberId: text("memberId") ?? "",
    ...(text("profile") ? { profile: text("profile") } : {}),
    ...(text("handle") ? { handle: text("handle") } : {}),
    ...(text("displayName") ? { displayName: text("displayName") } : {}),
  }
}

/** The kinds a room's store names a file by; anything else a store answers is a file to hand over. */
const ROOM_KINDS: readonly RoomKind[] = ["image", "pdf", "file"]

/**
 * One file a room's message carries, or nothing where the row names no file a screen could draw:
 * an id, a name and a size worth drawing are what a cell needs, and an entry short of one of them is
 * dropped rather than drawn blank. A kind the app doesn't know is drawn as the file it is, so a
 * store from a newer Host still shows what it holds.
 */
function roomAttachmentOf(raw: Record<string, unknown>): RoomAttachment | undefined {
  const attachmentId = raw.attachmentId
  const name = raw.name
  const size = raw.size
  if (typeof attachmentId !== "string" || !attachmentId) return undefined
  if (typeof name !== "string" || !name) return undefined
  if (typeof size !== "number" || !Number.isFinite(size) || size <= 0) return undefined
  const kind = ROOM_KINDS.find((one) => one === raw.kind) ?? "file"
  return {
    attachmentId,
    kind,
    name,
    size,
    mime: typeof raw.mime === "string" && raw.mime ? raw.mime : "application/octet-stream",
  }
}

/**
 * One row of a room's log, or nothing where the row cannot be drawn: an event with no integer
 * sequence would land at the front of the transcript and stay there, and one with no kind names no
 * row at all, so a malformed row is dropped rather than coerced into a place.
 */
function roomEventOf(raw: Record<string, unknown>): RoomEvent | undefined {
  if (typeof raw.seq !== "number" || typeof raw.kind !== "string" || !raw.kind) return undefined
  const text = (key: string) => (typeof raw[key] === "string" ? (raw[key] as string) : undefined)
  // A message may carry files: the Host's log names them on the row they were sent under, and a row
  // with none — or with entries that name no file — carries no key, so no screen draws an empty gallery.
  const carried: RoomAttachment[] = []
  for (const one of Array.isArray(raw.attachments) ? raw.attachments : []) {
    if (!one || typeof one !== "object") continue
    const file = roomAttachmentOf(one as Record<string, unknown>)
    if (file) carried.push(file)
  }
  return {
    seq: raw.seq,
    eventId: text("eventId") ?? String(raw.seq),
    kind: raw.kind,
    ...(text("text") !== undefined ? { text: text("text") } : {}),
    ...(text("memberId") !== undefined ? { memberId: text("memberId") } : {}),
    ...(text("name") !== undefined ? { name: text("name") } : {}),
    ...(text("status") !== undefined ? { status: text("status") } : {}),
    ...(text("reason") !== undefined ? { reason: text("reason") } : {}),
    ...(text("error") !== undefined ? { error: text("error") } : {}),
    ...(carried.length ? { attachments: carried } : {}),
  }
}

/** One approval a room's member waits on: the Host's own coordinates for resolving it, and no more. */
export interface RoomApproval {
  kind: "approval"
  memberId: string
  taskId: string
  generation: number
  requestId: string
  command?: string
  description?: string
}

/** One question a member asked, with the choices it offers, as the Host asked it. */
export interface RoomQuestion {
  id: string
  question: string
  choices?: string[]
  multiSelect?: boolean
}

/** One question a room's member waits on: what it asks, and the request the answer resolves. */
export interface RoomAsked {
  kind: "question"
  memberId: string
  questionId: string
  questions: RoomQuestion[]
}

/** What a room waits on the user for, in the two shapes a card draws. */
export type RoomAsk = RoomApproval | RoomAsked

/** One room as one read answers it: the log's delta, its live state, and whether it takes a send. */
export interface RoomRead {
  room: { id: string; name: string; members: RoomMember[] }
  events: RoomEvent[]
  cursor: number
  latestSeq: number
  hasMore: boolean
  working: boolean
  activity: { memberId: string; status: string }[]
  /** The approvals and questions waiting for the user, in the order the Host holds them. */
  waiting: RoomAsk[]
  /** Whether this room's round can be stopped from here. */
  canStop: boolean
  canSend: boolean
}

const text = (raw: Record<string, unknown>, key: string) =>
  typeof raw[key] === "string" ? (raw[key] as string) : undefined

/** One waiting approval, or nothing where the Host left out a coordinate its approve needs. */
function roomApprovalOf(raw: Record<string, unknown>): RoomApproval | undefined {
  const memberId = text(raw, "memberId")
  const taskId = text(raw, "taskId")
  const requestId = text(raw, "requestId")
  const generation = raw.generation
  if (!memberId || !taskId || !requestId) return undefined
  if (typeof generation !== "number" || !Number.isInteger(generation) || generation < 0) {
    return undefined
  }
  return {
    kind: "approval",
    memberId,
    taskId,
    generation,
    requestId,
    ...(text(raw, "command") ? { command: text(raw, "command") } : {}),
    ...(text(raw, "description") ? { description: text(raw, "description") } : {}),
  }
}

/** One waiting question, or nothing where it asks nothing a card could answer. */
function roomAskedOf(raw: Record<string, unknown>): RoomAsked | undefined {
  const memberId = text(raw, "memberId")
  const questionId = text(raw, "questionId")
  if (!memberId || !questionId) return undefined
  const questions: RoomQuestion[] = []
  for (const row of Array.isArray(raw.questions) ? raw.questions : []) {
    if (!row || typeof row !== "object") continue
    const one = row as Record<string, unknown>
    const id = text(one, "id")
    const question = text(one, "question")
    if (!id || !question) continue
    const choices = (Array.isArray(one.choices) ? one.choices : []).filter(
      (choice): choice is string => typeof choice === "string" && Boolean(choice),
    )
    questions.push({
      id,
      question,
      ...(choices.length ? { choices, multiSelect: one.multiSelect === true } : {}),
    })
  }
  if (!questions.length) return undefined
  return { kind: "question", memberId, questionId, questions }
}

function roomReadOf(body: unknown): RoomRead {
  const held = (body ?? {}) as Record<string, unknown>
  const room = (held.room ?? {}) as Record<string, unknown>
  const activity: { memberId: string; status: string }[] = []
  for (const row of Array.isArray(held.activity) ? held.activity : []) {
    if (!row || typeof row !== "object") continue
    const one = row as Record<string, unknown>
    if (typeof one.memberId === "string" && typeof one.status === "string")
      activity.push({ memberId: one.memberId, status: one.status })
  }
  const events: RoomEvent[] = []
  for (const row of Array.isArray(held.events) ? held.events : []) {
    if (!row || typeof row !== "object") continue
    const one = roomEventOf(row as Record<string, unknown>)
    if (one) events.push(one)
  }
  const waiting: RoomAsk[] = []
  for (const row of Array.isArray(held.waiting) ? held.waiting : []) {
    if (!row || typeof row !== "object") continue
    const one = row as Record<string, unknown>
    const ask = one.kind === "approval" ? roomApprovalOf(one) : roomAskedOf(one)
    if (ask) waiting.push(ask)
  }
  const count = (key: string) => (typeof held[key] === "number" ? (held[key] as number) : 0)
  return {
    room: {
      id: typeof room.id === "string" ? room.id : "",
      name: typeof room.name === "string" ? room.name : "",
      members: objects(room.members, roomMember),
    },
    events,
    cursor: count("cursor"),
    latestSeq: count("latestSeq"),
    hasMore: Boolean(held.hasMore),
    working: held.working === true,
    activity,
    waiting,
    canStop: held.canStop === true,
    canSend: held.canSend === true,
  }
}

/**
 * One room, read from its Host's plugin (`rooms.py`, ADR 0116): what this device hasn't got, who the
 * Host has answering, and whether the room takes a send. `since` is the newest sequence this device
 * drew, so a reload asks only for the rows it missed.
 */
export async function getRoom(
  config: HermesConfig,
  roomId: string,
  since?: number,
  signal?: AbortSignal,
): Promise<RoomRead> {
  const query = since === undefined ? "" : `?since=${since}`
  const response = await request(`${roomRoot(config, roomId)}${query}`, {
    headers: headers(config),
    signal: signal ?? AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  return roomReadOf(await response.json())
}

/**
 * One file to the Host's room store (`plugin/rooms.py`): the bytes themselves, under the upload id
 * its caller minted for it. The id is the whole of a retry's safety — the Host's store is idempotent
 * per id, so asking again after a dropped answer is the same file rather than a second copy of it —
 * which is why it is the caller's and never minted here: an id this function invented would be a
 * second copy every time a send was retried. The manifest the Host answers with is what the message
 * that carries the file names, and what a cell is drawn by.
 */
export async function uploadRoomAttachment(
  config: HermesConfig,
  roomId: string,
  file: { name: string; type?: string; blob: Blob },
  uploadId: string,
): Promise<RoomAttachment> {
  const mime = file.type || "application/octet-stream"
  const query = new URLSearchParams({ upload_id: uploadId, name: file.name })
  const response = await request(`${roomRoot(config, roomId)}/attachment?${query.toString()}`, {
    method: "POST",
    // The file's own type is what the Host stores and what decides its kind, so it is the request's
    // content type rather than the JSON one every other route here speaks.
    headers: headers(config, { "Content-Type": mime }),
    body: file.blob,
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  const body = (await response.json()) as Record<string, unknown>
  const drawn =
    body.attachment && typeof body.attachment === "object"
      ? roomAttachmentOf(body.attachment as Record<string, unknown>)
      : undefined
  // A body with no attachment leaves nothing for the message to name: a failure here, where it can
  // be said, rather than an upload the user paid for and a message that can't carry it.
  if (!drawn) throw new HermesError("The bot's plugin answered without the room's file.", 502)
  return drawn
}

/**
 * The address one of a room's files is drawn through: the plugin signs the room, the event and the
 * file itself, and the URL is the permission — no Host call stands behind it, which is what lets a
 * gallery cell fill without a round trip per cell.
 */
export async function getRoomAttachmentUrl(
  config: HermesConfig,
  roomId: string,
  eventId: string,
  attachmentId: string,
): Promise<{ url: string; expires: number | null }> {
  const response = await request(`${roomRoot(config, roomId)}/attachment/url`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ event_id: eventId, attachment_id: attachmentId }),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  const body = (await response.json()) as Record<string, unknown>
  if (typeof body.url !== "string" || !body.url)
    throw new HermesError("The bot's plugin answered without an address for the room's file.", 502)
  return { url: body.url, expires: Number(body.expires) > 0 ? Number(body.expires) : null }
}

/**
 * One message into the room, under the id this device minted for it: the Host appends it once and
 * wakes the members' rounds, so a retry after a dropped answer is the same message. A message may
 * carry files and no words at all — a room's photo or PDF is sent with none — and the manifest names
 * what the Host's store already holds, so the files are committed to the event they are sent under.
 */
export async function sendRoomMessage(
  config: HermesConfig,
  roomId: string,
  eventId: string,
  text: string,
  attachments: RoomAttachment[] = [],
): Promise<RoomEvent | undefined> {
  const response = await request(`${roomRoot(config, roomId)}/send`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({
      event_id: eventId,
      text,
      ...(attachments.length ? { attachments } : {}),
    }),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  const body = (await response.json()) as Record<string, unknown>
  const event = body.event
  return roomEventOf(event && typeof event === "object" ? (event as Record<string, unknown>) : {})
}

/**
 * The approval a room's member waits on, answered Once or Deny: the Host resolves exactly the
 * request the card named, so a card that sat on screen while the Host moved on is refused in its own
 * words rather than answering something else.
 */
export async function approveRoom(
  config: HermesConfig,
  roomId: string,
  approval: RoomApproval,
  choice: "once" | "deny",
): Promise<void> {
  await request(`${roomRoot(config, roomId)}/approve`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({
      member_id: approval.memberId,
      task_id: approval.taskId,
      execution_generation: approval.generation,
      request_id: approval.requestId,
      choice,
    }),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
}

/**
 * One member's question answered with what the user picked: the choice as the Host asked it, keyed
 * by question id, and words for an open-ended one.
 */
export async function answerRoom(
  config: HermesConfig,
  roomId: string,
  asked: RoomAsked,
  answers: Record<string, string | string[]>,
): Promise<void> {
  await request(`${roomRoot(config, roomId)}/answer`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({
      member_id: asked.memberId,
      question_id: asked.questionId,
      answers,
    }),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
}

/**
 * The round stopped: the Host cancels the room's work, and the log it writes is what the transcript
 * reads, so the room says in its own words that the round was stopped.
 */
export async function stopRoom(
  config: HermesConfig,
  roomId: string,
  cancelId?: string,
): Promise<void> {
  await request(`${roomRoot(config, roomId)}/stop`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(cancelId ? { cancel_id: cancelId } : {}),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
}

/**
 * One room's record, as a write answers it: the same entry the chat list projects, so the row a write
 * writes and the row a merge writes cannot drift (ADR 0123). A body with no clock is not a record —
 * the plugin always sends one — so it is refused here rather than written at a made-up time.
 */
function roomRecordOf(raw: Record<string, unknown>): RoomRecord {
  const at = typeof raw.at === "number" ? raw.at : undefined
  if (at === undefined)
    throw new HermesError("The bot's plugin answered without the room's record.", 502)
  if (raw.deleted === true) return { at, deleted: true }
  const held =
    raw.value && typeof raw.value === "object" ? (raw.value as Record<string, unknown>) : {}
  const value: NonNullable<RoomRecord["value"]> = {}
  if (typeof held.title === "string") value.title = held.title
  if (typeof held.createdAt === "number") value.createdAt = held.createdAt
  if (typeof held.updatedAt === "number") value.updatedAt = held.updatedAt
  const room =
    held.room && typeof held.room === "object" ? (held.room as Record<string, unknown>) : undefined
  if (room && typeof room.id === "string" && room.id) {
    value.room = {
      id: room.id,
      members: Array.isArray(room.members)
        ? room.members
            .filter(
              (one): one is Record<string, unknown> => Boolean(one) && typeof one === "object",
            )
            .map((one) => roomMember(one))
        : [],
    }
  }
  // A create that had to seat a profile says which, beside the record: the room draws it once
  // (ADR 0129). Nothing else on the wire answers this, so it is read here and nowhere else.
  const seated = Array.isArray(raw.seated)
    ? raw.seated.filter((one): one is string => typeof one === "string")
    : undefined
  return seated?.length ? { at, value, seated } : { at, value }
}

/** What a create asks for: the id this app minted, the name the user typed, and the seats it chose. */
export interface RoomCreate {
  roomId: string
  name: string
  members: RoomMember[]
}

/**
 * A room made on its Host (`rooms.create`): the Host's roster rules judge the seats, and its answer is
 * the room's record. The id is the caller's, so a create retried after a dropped answer is the same
 * room rather than a second one.
 */
export async function createRoom(config: HermesConfig, intent: RoomCreate): Promise<RoomRecord> {
  const response = await request(`${pluginRoot(config.baseUrl)}/rooms`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ room_id: intent.roomId, name: intent.name, members: intent.members }),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return roomRecordOf((await response.json()) as Record<string, unknown>)
}

/**
 * A room renamed on its Host (`groups.rename`): one event under the id this app minted, so the same
 * id twice is the same rename rather than a second one.
 */
export async function renameRoom(
  config: HermesConfig,
  roomId: string,
  intent: { eventId: string; name: string },
): Promise<RoomRecord> {
  const response = await request(roomRoot(config, roomId), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ event_id: intent.eventId, name: intent.name }),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return roomRecordOf((await response.json()) as Record<string, unknown>)
}

/**
 * A room ended on its Host (`groups.disband`): the Host stops the room's work and answers the row's
 * deletion. `cancelId` names that stop, so a retry cancels the same round once.
 */
export async function disbandRoom(
  config: HermesConfig,
  roomId: string,
  cancelId: string,
): Promise<RoomRecord> {
  const response = await request(`${roomRoot(config, roomId)}/disband`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ cancel_id: cancelId }),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return roomRecordOf((await response.json()) as Record<string, unknown>)
}

/** The bot's research missions on the plugin (`research.py`), as it sends them. */
export async function listResearch(config: HermesConfig, signal?: AbortSignal) {
  const response = await request(researchRoot(config), { headers: headers(config), signal })
  const body = await response.json()
  return {
    missions: Array.isArray(body?.missions) ? (body.missions as Record<string, unknown>[]) : [],
    unavailable: typeof body?.unavailable === "string" ? body.unavailable : null,
  }
}

/** Starts a mission at its brief, which the plugin reads back from the question. */
export async function createResearch(config: HermesConfig, input: string, type: string) {
  const response = await request(researchRoot(config), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ input, type }),
  })
  return (await response.json())?.mission as Record<string, unknown>
}

/** A mission with its ledger and what was written from it. */
export async function getResearch(config: HermesConfig, id: string, signal?: AbortSignal) {
  const response = await request(researchRoot(config, id), { headers: headers(config), signal })
  return (await response.json())?.mission as Record<string, unknown>
}

/**
 * `brief` confirms the brief, `edit` goes back to it, `start` passes the Scope Gate, `formats`
 * makes another format, `followup` reads again for questions it missed, `rewrite` writes it again
 * with another model, `retry` runs a failed step again, `remove` deletes the mission and `points`
 * asks for the map points of a visit guide's part the reader opened.
 */
export async function researchAction(
  config: HermesConfig,
  id: string,
  action:
    "brief" | "edit" | "start" | "formats" | "followup" | "rewrite" | "retry" | "remove" | "points",
  body: Record<string, unknown> = {},
) {
  const response = await request(`${researchRoot(config, id)}/${action}`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(body),
  })
  return (await response.json())?.mission as Record<string, unknown> | undefined
}

function canvasRoot(config: HermesConfig, id?: string) {
  const root = `${pluginRoot(config.baseUrl)}/canvases`
  return id ? `${root}/${encodeURIComponent(id)}` : root
}

/**
 * The bot's canvases on the plugin (`canvases.py`), newest first, without their documents. An answer
 * that isn't a list of them is refused rather than read as none — a bot that holds no canvases is a
 * bot that said so, and an empty list is what a sweep takes a canvas it drew to be missing from.
 */
export async function listCanvases(config: HermesConfig, signal?: AbortSignal) {
  const response = await request(canvasRoot(config), {
    headers: headers(config),
    // A host that never answers is a canvas this device opens from its copy, so the read is given a
    // deadline rather than waiting on a socket the browser may hold open for minutes.
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT_MS)])
      : AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  const body = await response.json()
  if (!Array.isArray(body?.canvases))
    throw new HermesError("This bot's plugin answered without its canvases.")
  return body.canvases as Record<string, unknown>[]
}

/**
 * One canvas with the document its record points at, which is what the screen draws.
 *
 * Its documents ride it only when `docs` says so: this app sweeps them a page at a time
 * (`canvas-sweep.ts`), so the read asks for the record alone and a canvas of five thousand documents
 * is never one answer. Only a host from before the paged route, which ignores the ask, needs them
 * here — the sweep's whole-read fallback.
 */
export async function getCanvas(
  config: HermesConfig,
  id: string,
  { docs = false, signal }: { docs?: boolean; signal?: AbortSignal } = {},
) {
  const response = await request(`${canvasRoot(config, id)}${docs ? "" : "?docs=none"}`, {
    headers: headers(config),
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT_MS)])
      : AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  return (await response.json())?.canvas as Record<string, unknown> | undefined
}

/**
 * Every build one canvas has had, off `GET canvases/<id>/builds` (`builds.py`, G10): a finished
 * build's request, summary, check flag and version, and a working one's phase and activity line.
 *
 * The lane draws these instead of the transcript, so the read is the canvas's own history rather
 * than a session's rows — a build's transcript stays behind `ready`, one session at a time.
 */
export async function getCanvasBuilds(config: HermesConfig, id: string, signal?: AbortSignal) {
  const response = await request(`${canvasRoot(config, id)}/builds`, {
    headers: headers(config),
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT_MS)])
      : AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  const body = await response.json()
  return Array.isArray(body?.builds) ? (body.builds as Record<string, unknown>[]) : []
}

/** One collection of a canvas's data, as the host catalogues it: no document in it. */
export interface CanvasCollection {
  collection: string
  count: number
  /** The newest clock among its documents, or nothing for a collection that holds none. */
  newest_at: number | null
}

/** What a canvas's data holds: one row a collection, and what the whole of it weighs. */
export interface CanvasCatalogue {
  collections: CanvasCollection[]
  bytes: number
}

/**
 * A canvas's data by collection, which is the first read of a sweep: each collection's name, how many
 * documents it holds and how fresh it is, and what the whole of the canvas's data weighs. No document
 * rides it, so it costs the same for five thousand as for five.
 */
export async function dataCatalogue(
  config: HermesConfig,
  id: string,
  signal?: AbortSignal,
): Promise<CanvasCatalogue> {
  const response = await request(`${canvasRoot(config, id)}/data`, {
    headers: headers(config),
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT_MS)])
      : AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  const body = (await response.json()) as Record<string, unknown>
  const collections = Array.isArray(body?.collections) ? body.collections : []
  return {
    collections: collections.flatMap((row: Record<string, unknown>) =>
      typeof row?.collection === "string"
        ? [
            {
              collection: row.collection,
              count: Number(row.count) || 0,
              newest_at: typeof row.newest_at === "number" ? row.newest_at : null,
            },
          ]
        : [],
    ),
    bytes: Number(body?.bytes) || 0,
  }
}

/**
 * The host's page of one collection's documents, off `GET canvases/<id>/data/<collection>`: the id the
 * next page starts after, and the collection's size. The wire's own shape — `documents` and `count`
 * are what the route names — where the device's copy answers a page of `rows` (`CanvasPageRows` in
 * `canvas-bridge.ts`).
 */
export interface CanvasDocsPage {
  documents: unknown[]
  /** The last id this page holds, or null when it was the last page. */
  next: string | null
  count: number
}

/**
 * One page of a collection, read after the id the caller holds. A page is a keyset rather than an
 * offset, so a document written or removed between two pages moves neither; `limit` is the page's size
 * and the host clamps it to its own maximum.
 */
export async function dataPage(
  config: HermesConfig,
  id: string,
  collection: string,
  after: string | null = null,
  limit?: number,
  signal?: AbortSignal,
): Promise<CanvasDocsPage> {
  const query = new URLSearchParams()
  if (after) query.set("after", after)
  if (limit) query.set("limit", String(limit))
  const suffix = query.toString()
  const response = await request(
    `${canvasRoot(config, id)}/data/${encodeURIComponent(collection)}${suffix ? `?${suffix}` : ""}`,
    {
      headers: headers(config),
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT_MS)])
        : AbortSignal.timeout(READ_TIMEOUT_MS),
    },
  )
  const body = (await response.json()) as Record<string, unknown>
  return {
    documents: Array.isArray(body?.documents) ? body.documents : [],
    next: typeof body?.next === "string" && body.next ? body.next : null,
    count: Number(body?.count) || 0,
  }
}

/**
 * Undo: the plugin restores the version before the one drawn — a copy forward, so nothing is deleted
 * (ADR 0177) — and answers the canvas as it now is. A canvas with nothing kept under it, or a build
 * working on it, is refused with a 409.
 */
export async function undoCanvas(config: HermesConfig, id: string) {
  // The documents stay out of the answer, as the canvas's own read asks (`?docs=none`): this app
  // sweeps them a page at a time, and the answer is folded over the record and the page alone.
  const response = await request(`${canvasRoot(config, id)}/undo?docs=none`, {
    method: "POST",
    headers: headers(config),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return (await response.json())?.canvas as Record<string, unknown> | undefined
}

/** One kept version of a canvas, as its read-only preview draws it. */
export interface CanvasVersionAnswer {
  version: number
  html: string
}

/**
 * One kept version of a canvas (`canvas_versions`), for its preview. A version past the ones the host
 * keeps is refused with a 404 in the words the lane shows (ADR 0177).
 */
export async function readCanvasVersion(
  config: HermesConfig,
  id: string,
  version: number,
): Promise<CanvasVersionAnswer> {
  const response = await request(`${canvasRoot(config, id)}/versions/${version}`, {
    headers: headers(config),
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  const raw = ((await response.json())?.version ?? {}) as Record<string, unknown>
  return {
    version: typeof raw.version === "number" ? raw.version : version,
    html: typeof raw.html === "string" ? raw.html : "",
  }
}

/**
 * Restore: the plugin copies a kept version forward as the canvas's next one and answers the canvas
 * as it now is (ADR 0177). Refused with a 409 while a build is working on the canvas, or for the
 * version it already draws.
 */
export async function restoreCanvas(config: HermesConfig, id: string, version: number) {
  const restore = `${canvasRoot(config, id)}/versions/${version}/restore?docs=none`
  const response = await request(restore, {
    method: "POST",
    headers: headers(config),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return (await response.json())?.canvas as Record<string, unknown> | undefined
}

/**
 * Approve the canvas's waiting build plan: the draft opens, and the plugin queues the approval turn
 * on the build's own session (G6). A canvas with no build open, and a build whose plan is not
 * waiting, are refused in the host's own words. The build as it now is rides the answer.
 */
export async function approveCanvasBuild(config: HermesConfig, id: string) {
  const response = await request(`${canvasRoot(config, id)}/build/approve`, {
    method: "POST",
    headers: headers(config),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return (await response.json())?.build as Record<string, unknown> | undefined
}

/**
 * Stop the canvas's build: nothing is published and the draft is kept for the next request (G6). A
 * canvas with no build open is refused in the host's own words. The build as it ended rides the
 * answer.
 */
export async function stopCanvasBuild(config: HermesConfig, id: string) {
  const response = await request(`${canvasRoot(config, id)}/build/stop`, {
    method: "POST",
    headers: headers(config),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return (await response.json())?.build as Record<string, unknown> | undefined
}

/**
 * A canvas's own record changed — its title, whether it is pinned to the sidebar, whether it is
 * hidden from the list, whether its data is backed up — kept on the host, so every device agrees on
 * the shape of the list. A title also renames the chat the canvas is edited in. The host answers the
 * record as it now is: the page is no part of this change, and a screen that made it already holds
 * the version it draws.
 */
export type CanvasChanges = {
  title?: string
  pinned?: boolean
  archived?: boolean
  /** Whether this canvas's data is copied into the host's OKF vault (`canvas_vault.py`). */
  vault?: boolean
  image?: string
  /** The mark this canvas's pinned row draws (#1065); an empty string clears it. */
  mark?: string
  /** Trusting a foreign canvas: the host takes `false` alone, since only an import sets it. */
  foreign?: false
  /** Background refresh interval in minutes for the canvas's widget view (0 = manual only). */
  widget_refresh_minutes?: number
}

export async function updateCanvas(config: HermesConfig, id: string, changes: CanvasChanges) {
  const response = await request(canvasRoot(config, id), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(changes),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return (await response.json())?.canvas as Record<string, unknown> | undefined
}

/** Cold headless Chromium renders take up to 60s on the host; give the HTTP request 5s of headroom. */
const WIDGET_RENDER_TIMEOUT_MS = 65_000

export interface CanvasWidgetRequestOptions {
  size?: string
  mode?: "light" | "dark"
  signal?: AbortSignal
}

function widgetSignal(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(WIDGET_RENDER_TIMEOUT_MS)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

/**
 * Fetches a rendered widget PNG from the host (`GET canvases/{id}/widget/render`), serving from
 * the host's cache when fresh.
 */
export async function renderCanvasWidget(
  config: HermesConfig,
  id: string,
  options: CanvasWidgetRequestOptions = {},
): Promise<Blob> {
  const params = new URLSearchParams()
  if (options.size) params.set("size", options.size)
  if (options.mode) params.set("mode", options.mode)
  const query = params.toString() ? `?${params.toString()}` : ""
  const response = await request(`${canvasRoot(config, id)}/widget/render${query}`, {
    headers: headers(config),
    signal: widgetSignal(options.signal),
  })
  return response.blob()
}

/**
 * Marks cached widget renders stale and forces a fresh host render (`POST canvases/{id}/widget/refresh`).
 */
export async function refreshCanvasWidget(
  config: HermesConfig,
  id: string,
  options: CanvasWidgetRequestOptions = {},
): Promise<void> {
  await request(`${canvasRoot(config, id)}/widget/refresh`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({
      ...(options.size ? { size: options.size } : {}),
      ...(options.mode ? { mode: options.mode } : {}),
    }),
    signal: widgetSignal(options.signal),
  })
}

/**
 * The canvas gone from the host: its record, its versions and its data are removed, its chat is
 * tombstoned so no list draws it, and the Hermes session that edited it is deleted. Nothing here is
 * the app's to keep, so the answer is only confirmation.
 */
export async function deleteCanvas(config: HermesConfig, id: string) {
  await request(canvasRoot(config, id), {
    method: "DELETE",
    headers: headers(config),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
}

/**
 * A call a canvas's page makes, through the app: one of the host's free reads, or a declared tool,
 * or the canvas's own data put or removed on the host. A tool call rides `write`, so two calls on
 * one server are taken one at a time.
 *
 * `timeout` is the caller's budget. A tool call's work happens on the host, which gives it its own
 * longer budget (`plugin/mcp_call.py`'s `TIMEOUT`), so the page's caller passes a deadline that
 * outlasts that rather than the read's — a call that landed must not be reported unreachable.
 */
export async function callCanvas(
  config: HermesConfig,
  id: string,
  shape: string,
  args: Record<string, unknown>,
  options: { write?: boolean; timeout?: number } = {},
) {
  const { write = false, timeout } = options
  const response = await request(`${canvasRoot(config, id)}/call`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(write ? { shape, args, write: true } : { shape, args }),
    // A call the host never answers is refused on this device's clock rather than leaving the
    // page's promise waiting on a socket timeout.
    signal: AbortSignal.timeout(timeout ?? (write ? WRITE_TIMEOUT_MS : READ_TIMEOUT_MS)),
  })
  return (await response.json())?.result as unknown
}

/**
 * The reader's answer about one declared tool, kept on the host for every device (`canvases.py`).
 * The host answers the row it wrote and the canvas's answers after it, so a caller never has to
 * read the canvas again to draw them.
 */
export async function grantCanvasTool(
  config: HermesConfig,
  id: string,
  tool: string,
  allow: boolean,
) {
  const response = await request(`${canvasRoot(config, id)}/grants`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ tool, allow }),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return (await response.json()) as Record<string, unknown> | undefined
}

/**
 * A record of a file a caller saved for a canvas, as the plugin's first queued turn keeps one
 * (`outbox.clean_files`): the name, type and size a file bubble draws, and where the host put it.
 * It is the attachment it came from, less its bytes, so the two cannot drift apart.
 */
export type CanvasFile = Pick<Attachment, "name" | "type" | "size"> & { path: string }

/**
 * A canvas from a prompt: the plugin writes the record and the chat, and queues the run that builds
 * it on the canvas's own session, so it is built with the app closed (ADR 0113).
 *
 * A start is one value on the wire: the chat the caller made for the canvas and the records it saved
 * under that chat's session. The plugin opens the thread on that chat and its first turn carries
 * those files (ADR 0131). The two only mean anything together — the files live under the session the
 * chat names — so a caller that has neither leaves both out of the body rather than sending an empty
 * half, and a create that names no start is a canvas from a prompt alone.
 *
 * `builds` is said only where the host advertises `canvas_builds`: the canvas's requests are then
 * builds on their own sessions, and the queue hands each one to the canvas's open build or opens one
 * (ADR 0170). A create that says nothing keeps the one-session path, where the canvas's own session
 * writes versions.
 */
export async function createCanvas(
  config: HermesConfig,
  input: {
    prompt: string
    profileId: string
    body?: Record<string, unknown>
    start?: { chatId: string; files: CanvasFile[] }
    /**
     * Whether this canvas's requests are builds on their own sessions (`canvas_builds`, ADR 0170),
     * said only where the host advertises the feature: the queue then hands each request to the
     * canvas's open build, or opens one. A start that says nothing keeps the one-session path.
     */
    builds?: boolean
  },
) {
  const response = await request(canvasRoot(config), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({
      prompt: input.prompt,
      profile_id: input.profileId,
      body: input.body,
      ...(input.start ? { chat_id: input.start.chatId, files: input.start.files } : {}),
      ...(input.builds ? { builds: true } : {}),
    }),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return (await response.json())?.canvas as Record<string, unknown> | undefined
}

/** What a canvas's data weighs before it is exported: the Export sheet says it beside its switch. */
export type CanvasExportSummary = {
  documents: number
  bytes: number
  maxBytes: number
  maxDocs: number
}

export async function canvasExportSummary(
  config: HermesConfig,
  id: string,
): Promise<CanvasExportSummary> {
  const response = await request(`${canvasRoot(config, id)}/export?summary=1`, {
    headers: headers(config),
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  const summary = (await response.json())?.summary ?? {}
  return {
    documents: Number(summary.documents) || 0,
    bytes: Number(summary.bytes) || 0,
    maxBytes: Number(summary.max_bytes) || 0,
    maxDocs: Number(summary.max_docs) || 0,
  }
}

/**
 * A canvas as one file (`canvas_transfer.py`): the page the reader sees, its memory and tests, and
 * its data only when `data` says so. The body is the file's bytes as the host weighed them, so it is
 * kept as they came rather than parsed and written again.
 */
export async function exportCanvas(config: HermesConfig, id: string, data: boolean) {
  const response = await request(`${canvasRoot(config, id)}/export${data ? "?data=1" : ""}`, {
    headers: headers(config),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return response.blob()
}

/**
 * A canvas from a file: the host makes its record, a chat of its own and version 1, marked foreign
 * (ADR 0178), and queues nothing. `unmetTools` are the tools the page declares that this host has
 * no MCP server for, or `null` where the host couldn't read its servers.
 */
export async function importCanvas(config: HermesConfig, profileId: string, pkg: unknown) {
  const response = await request(`${canvasRoot(config)}/import`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ profile_id: profileId, package: pkg }),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  const body = await response.json()
  return {
    canvas: body?.canvas as Record<string, unknown> | undefined,
    unmetTools: Array.isArray(body?.unmet_tools) ? (body.unmet_tools as string[]) : null,
  }
}

/** One read of the store's index: a request queued for the host's one GitHub place, then one fetch. */
const GALLERY_READ_TIMEOUT_MS = 30_000
/** An install: a fresh index and the package, each as long as a read, then the import. */
const GALLERY_INSTALL_TIMEOUT_MS = 60_000

export type GalleryEntry = {
  slug: string
  title: string
  summary: string
  category: string
  version: string
  size: number
  mark: string | null
  image: string | null
  /** The plugin version the entry needs, where the host runs an older one. */
  needs?: string
}

export async function listGallery(config: HermesConfig, signal: AbortSignal) {
  const response = await request(`${pluginRoot(config.baseUrl)}/gallery`, {
    headers: headers(config),
    signal: AbortSignal.any([signal, AbortSignal.timeout(GALLERY_READ_TIMEOUT_MS)]),
  })
  const body = await response.json()
  return Array.isArray(body?.canvases) ? (body.canvases as GalleryEntry[]) : []
}

export async function installGalleryCanvas(config: HermesConfig, profileId: string, slug: string) {
  const response = await request(`${pluginRoot(config.baseUrl)}/gallery/install`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ profile_id: profileId, slug }),
    signal: AbortSignal.timeout(GALLERY_INSTALL_TIMEOUT_MS),
  })
  const body = await response.json()
  return body?.canvas as Record<string, unknown> | undefined
}

/** Where the Gallery has moved on from an installed canvas: the version it would take and, where
 * that one needs a newer plugin, which. Both are absent while the store is no further ahead.
 * `listed` is false where the store no longer lists this canvas, which is a thing to say rather
 * than nothing to offer. */
export type CanvasUpdateCheck = {
  latest?: string
  needs?: string
  listed?: boolean
}

export async function checkCanvasUpdate(config: HermesConfig, id: string, signal: AbortSignal) {
  const response = await request(`${canvasRoot(config, id)}/update`, {
    headers: headers(config),
    signal: AbortSignal.any([signal, AbortSignal.timeout(GALLERY_READ_TIMEOUT_MS)]),
  })
  const body = await response.json()
  return {
    ...(typeof body?.latest === "string" ? { latest: body.latest } : {}),
    ...(typeof body?.needs === "string" ? { needs: body.needs } : {}),
    ...(typeof body?.listed === "boolean" ? { listed: body.listed } : {}),
  } satisfies CanvasUpdateCheck
}

export async function updateCanvasFromGallery(config: HermesConfig, id: string) {
  const response = await request(`${canvasRoot(config, id)}/update`, {
    method: "POST",
    headers: headers(config),
    signal: AbortSignal.timeout(GALLERY_INSTALL_TIMEOUT_MS),
  })
  return (await response.json())?.canvas as Record<string, unknown> | undefined
}

function meetingRoot(config: HermesConfig, id?: string) {
  const root = `${pluginRoot(config.baseUrl)}/meetings`
  return id ? `${root}/${encodeURIComponent(id)}` : root
}

/** The bot's meetings on the plugin (`meetings.py`), without their transcripts and notes. */
export async function listMeetings(config: HermesConfig, signal?: AbortSignal) {
  const response = await request(meetingRoot(config), { headers: headers(config), signal })
  const body = await response.json()
  return {
    meetings: Array.isArray(body?.meetings) ? (body.meetings as Record<string, unknown>[]) : [],
    unavailable: typeof body?.unavailable === "string" ? body.unavailable : null,
  }
}

/** A meeting with its transcript and notes. */
export async function getMeeting(config: HermesConfig, id: string, signal?: AbortSignal) {
  const response = await request(meetingRoot(config, id), { headers: headers(config), signal })
  return (await response.json())?.meeting as Record<string, unknown>
}

/** Starts a meeting: `parts` chunks of audio to send, or a transcript the app already parsed. */
export async function createMeetingOnHost(
  config: HermesConfig,
  body: {
    title: string
    project_id?: string
    parts?: number
    transcript?: { at: number; text: string }[]
  },
) {
  const response = await request(meetingRoot(config), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return (await response.json())?.meeting as Record<string, unknown>
}

/** One byte chunk of the recording, in order; the host joins them and cuts the audio itself. */
export async function uploadMeetingChunk(
  config: HermesConfig,
  id: string,
  n: number,
  chunk: Blob,
  signal?: AbortSignal,
) {
  const response = await request(`${meetingRoot(config, id)}/parts?n=${n}`, {
    method: "POST",
    headers: headers(config, { "Content-Type": chunk.type || "application/octet-stream" }),
    body: chunk,
    signal,
  })
  return (await response.json())?.meeting as Record<string, unknown>
}

/** `finish` says every chunk is in, `retry` runs a failed step again and `remove` deletes it. */
export async function meetingAsk(config: HermesConfig, id: string, question: string) {
  const response = await request(`${meetingRoot(config, id)}/ask`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ question }),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return (await response.json())?.meeting as Record<string, unknown> | undefined
}

export async function meetingAction(
  config: HermesConfig,
  id: string,
  action: "finish" | "retry" | "remove",
) {
  const response = await request(`${meetingRoot(config, id)}/${action}`, {
    method: "POST",
    headers: headers(config),
    body: "{}",
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return (await response.json())?.meeting as Record<string, unknown> | undefined
}

/** Whether the host lets Gots pick the model of a call (`info`'s `research.writers`): a Research
 * rewrite, a judge, a bot's triage model. */
export async function getResearchWriters(config: HermesConfig) {
  const response = await request(`${pluginRoot(config.baseUrl)}/info`, { headers: headers(config) })
  const writers = (await response.json())?.research?.writers
  return { model: Boolean(writers?.model), provider: Boolean(writers?.provider) }
}

/** What the charm firmware's package holds: the version, the image's length and its SHA-256. */
export interface CharmFirmware {
  version: string
  size: number
  sha256: string
  /**
   * The app partition's size, where the release names one: what a picked file is measured against.
   * A package from before that annotation carries none, and the app uses its own constant.
   */
  slot?: number
  /**
   * What the release says changed, drawn in the offer's What's-new sheet. A release that names
   * none — every one published today — draws no sheet at all.
   */
  notes?: string
  /**
   * The host's refusal of the notes the release wrote: its own sentence, which the sheet says
   * instead of them, while the version, the size and the hash answer all the same.
   */
  notesRefusal?: string
  /** When the release's build was made, as the ISO 8601 the host read; absent where it named none. */
  built?: string
}

/** A firmware image is a megabyte and a half, and the host has to fetch it from the registry first. */
const FIRMWARE_IMAGE_TIMEOUT_MS = 120_000

/**
 * The charm firmware GitHub Packages publishes as `latest`. The host is the reader: it holds the
 * registry token, and a private package is reachable no other way. A refusal is the host's own
 * sentence — no package yet, a token without `read:packages` — which the row draws as it is.
 */
export async function getCharmFirmware(
  config: HermesConfig,
  signal?: AbortSignal,
): Promise<CharmFirmware> {
  const response = await request(`${pluginRoot(config.baseUrl)}/charm/firmware`, {
    headers: headers(config),
    signal: signal ?? AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  const body = await response.json()
  if (
    typeof body?.version !== "string" ||
    typeof body?.size !== "number" ||
    typeof body?.sha256 !== "string"
  )
    throw new HermesError("The host's answer about the charm firmware was unreadable")
  // A package from before the slot annotation names none: the app has its own, and a host that
  // names one says how big the app partition is.
  const slot = body.slot
  if (slot !== undefined && (typeof slot !== "number" || !Number.isInteger(slot) || slot <= 0))
    throw new HermesError("The host's answer about the charm firmware was unreadable")
  // The release's own words are the answer's courtesy, never its record: a host that names none,
  // or names one in a shape this app cannot read, still answers a version, a size and a hash that
  // install. Anything but a non-empty string is no word at all, and the sheet draws what it has.
  const word = (value: unknown) => (typeof value === "string" && value.trim() ? value : undefined)
  return {
    version: body.version,
    size: body.size,
    sha256: body.sha256,
    slot,
    notes: word(body.notes),
    notesRefusal: word(body.notesRefusal),
    built: word(body.built),
  }
}

/**
 * The published image's bytes, read from the same host: the tag is resolved again there, so what the
 * phone sends is the image the version it just read names, even when a merge published another one
 * in between. The body is read as it lands — a megabyte and a half drawn by the update screen's
 * Downloading step — with the fetch's own timeout unchanged.
 */
export async function getCharmFirmwareImage(
  config: HermesConfig,
  onProgress?: (progress: FirmwareImageProgress) => void,
): Promise<Uint8Array> {
  const response = await request(`${pluginRoot(config.baseUrl)}/charm/firmware/image`, {
    headers: headers(config),
    signal: AbortSignal.timeout(FIRMWARE_IMAGE_TIMEOUT_MS),
  })
  return readFirmwareImage(response, onProgress)
}

/** What the plugin's media route answers a mint: where the file can be read, and what it is. */
export interface MediaUrlAnswer {
  url: string
  type: string
  size: number
  /** When the signature runs out, in unix seconds; `null` where the host named no life at all. */
  expires: number | null
  /**
   * A page's folder, signed beside its URL (ADR 0135): the address its `<base href>` points at, so it
   * loads its own files from there and below. Only an HTML file has one, and only on a host that serves it.
   */
  folder?: string
}

/**
 * A URL the plugin signs for one file (`POST /media/url`): an `<img>` or a `<video>` can't carry the
 * bot's key, so the host signs the path, the profile and a few minutes of expiry instead. The mint
 * says when that is, and the app keeps it beside the URL: one drawn from past its expiry is a cell
 * that broke, so another is asked for before that (ADR 0075).
 */
export async function getPluginMediaUrl(
  config: HermesConfig,
  path: string,
  signal?: AbortSignal,
): Promise<MediaUrlAnswer> {
  const response = await request(`${pluginRoot(config.baseUrl)}/media/url`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ path }),
    signal,
  })
  const body = await response.json()
  // A URL is what every cell draws from: a mint that answers without one is a failure here, where
  // it can be said, rather than an `undefined` that reaches an `<img src>` a layer away.
  if (typeof body?.url !== "string" || !body.url)
    throw new HermesError("The bot's plugin answered without a URL for the file.", 502)
  return {
    url: body.url,
    type: String(body.type ?? ""),
    size: Number(body.size ?? 0),
    // An older plugin's mint names no life for the URL it hands over.
    expires: Number(body.expires) > 0 ? Number(body.expires) : null,
    ...(typeof body.folder === "string" && body.folder ? { folder: body.folder } : {}),
  }
}

/** The plugin pings its change stream every 20s, so one quiet for longer has died unnoticed. */
const EVENTS_IDLE_MS = 50_000

/**
 * Follows the Gots plugin's change stream until it ends. `hello` and `reset` carry the cursor to
 * resume from; `session`, `title`, `chats`, `cron`, `runs` and `projects` say what changed, never
 * the content. A stream that goes quiet rejects with a `TimeoutError`.
 */
export async function followEvents(
  config: HermesConfig,
  options: { since?: number; device?: string; signal?: AbortSignal },
  onEvent: (event: string, data: Record<string, unknown>) => void,
) {
  const params = new URLSearchParams()
  if (options.since !== undefined) params.set("since", String(options.since))
  // Tells the plugin this device has the app on screen, so it sends it no push.
  if (options.device) params.set("device", options.device)
  const query = params.size ? `?${params}` : ""
  const response = await request(`${pluginRoot(config.baseUrl)}/events${query}`, {
    headers: headers(config),
    signal: options.signal,
  })
  if (!response.body) throw new HermesError("Hermes returned an empty response.")
  for await (const { event, data } of readSse(response.body, EVENTS_IDLE_MS, () =>
    sawFrame(response),
  )) {
    let payload: unknown
    try {
      payload = JSON.parse(data)
    } catch {
      continue
    }
    onEvent(
      event,
      payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {},
    )
  }
}

/** What a device gives the plugin to push to it: its browser subscription and the VAPID key made for it. */
export interface PushRegistration {
  device: string
  subscription: PushSubscriptionJSON
  vapid_key: string
  subject: string
  /** The categories of push this device wants (see `push-kinds.ts`). */
  categories: string[]
}

export async function registerPush(config: HermesConfig, registration: PushRegistration) {
  await request(`${pluginRoot(config.baseUrl)}/push`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(registration),
  })
}

/** Mutes or unmutes every push this bot's plugin would send, to every device. */
/** Mutes the bot's pushes, and says which character it is so they show its picture. */
export async function setPushMuted(config: HermesConfig, muted: boolean, bot?: string) {
  await request(`${pluginRoot(config.baseUrl)}/push/mute`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ muted, bot }),
  })
}

/**
 * Tells a bot's plugin a subject is no news on any device (`plugin/push.py`, ADR 0169): its web
 * subscriptions but this one's are sent a clear, and its ntfy topic is told to drop what it is
 * still showing. `device` is this device's own id, so it is not told what it already closed.
 */
export async function dismissPush(config: HermesConfig, sessionId: string, device?: string) {
  await request(`${pluginRoot(config.baseUrl)}/push/dismiss`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ session_id: sessionId, ...(device ? { device } : {}) }),
  })
}

/**
 * Hands this phone's notice key to a bot's plugin (`plugin/device_keys.py`, ADR 0168): a press of a
 * link the relay carried is taken only signed with it. Over the bot's own key, never through the
 * registry, which could otherwise hand over a key of its own.
 */
export async function registerNoticeKey(config: HermesConfig, device: string, key: string) {
  await request(`${pluginRoot(config.baseUrl)}/push/key`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ device, key }),
  })
}

/** Tells a bot's plugin to forget this phone's key: its presses are refused from then on. */
export async function unregisterNoticeKey(config: HermesConfig, device: string) {
  await request(`${pluginRoot(config.baseUrl)}/push/key/remove`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ device }),
  })
}

export async function unregisterPush(config: HermesConfig, endpoint: string) {
  await request(`${pluginRoot(config.baseUrl)}/push/remove`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ endpoint }),
  })
}

/** Where a bot publishes its news over ntfy, as the app writes it (`plugin/ntfy.py`). */
export interface NtfyRegistration {
  /** Each value is written only where named: a target is edited a field at a time. */
  server?: string
  topic?: string
  /** Left out where the host already holds one for this server and topic: it is never read back. */
  token?: string
  /** This device, so no other transport tells it the same news; left out to write the target alone. */
  device?: string
  categories?: string[]
  /** Each category's importance, which ntfy carries as the message's priority. */
  priorities?: Record<string, number>
}

/** Where a bot's host publishes, and whether this phone is one it publishes to; the token never comes back. */
export async function getNtfy(config: HermesConfig, device?: string): Promise<NtfyState> {
  const query = device ? `?device=${encodeURIComponent(device)}` : ""
  const response = await request(`${pluginRoot(config.baseUrl)}/push/ntfy${query}`, {
    headers: headers(config),
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  return (await response.json()) as NtfyState
}

/** Hands a bot's plugin its ntfy target. A plugin without the route refuses with a 404. */
export async function registerNtfy(
  config: HermesConfig,
  registration: NtfyRegistration,
): Promise<NtfyState> {
  const response = await request(`${pluginRoot(config.baseUrl)}/push/ntfy`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(registration),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return (await response.json()) as NtfyState
}

/** This device stops getting a bot's news over ntfy; with no device named, the bot's target is cleared. */
export async function unregisterNtfy(config: HermesConfig, device?: string) {
  await request(`${pluginRoot(config.baseUrl)}/push/ntfy/remove`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ device }),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
}

/** A fresh `API_SERVER_KEY`: 32 random bytes as 64 hex characters, like `openssl rand -hex 32`. */
export function generateApiKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
}

/** Each job's newest runs, newest first. A 404 means the Gots plugin isn't installed. */
export async function listCronRuns(
  config: HermesConfig,
  perJob: number,
  signal?: AbortSignal,
): Promise<Record<string, CronExecutionRun[]>> {
  const response = await request(`${pluginRoot(config.baseUrl)}/cron/runs?per_job=${perJob}`, {
    headers: headers(config),
    signal: signal ?? AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  const body = await response.json()
  const jobs: unknown = body?.jobs
  if (!jobs || typeof jobs !== "object") return {}
  return Object.fromEntries(
    Object.entries(jobs).map(([jobId, runs]) => [
      jobId,
      Array.isArray(runs) ? runs.filter((run) => typeof run?.id === "string") : [],
    ]),
  )
}

export interface HermesProjectFolder {
  path: string
  label: string | null
  git: boolean
  /** `user/repo` from the clone's GitHub origin; what the UI calls the folder. */
  repo: string | null
  /** The branch a session's worktree starts from (plugin 0.17). */
  branch: string | null
  /**
   * While the project is being created, this repo's clone; on a ready project, a repo being added
   * (`cloning`, or `failed` with `error`) or removed (`removing`). Unset once it's settled.
   */
  status?: "queued" | "cloning" | "done" | "failed" | "removing"
  error?: string
}

export type ProjectStatus = "ready" | "cloning" | "failed"

/** A Hermes Project (`hermes project create`), through the Gots plugin. */
export interface HermesProject {
  id: string
  name: string
  description: string | null
  createdAt: number
  /** The newest session in one of its folders; unset when none has run there. */
  lastActiveAt?: number
  /** `cloning` and `failed` are a project the plugin is still creating, which has no sessions yet. */
  status: ProjectStatus
  /** Why a `failed` project failed. */
  error?: string
  archived: boolean
  /** When it was pinned, which sorts it to the top of the Code screen; unset when it isn't. */
  pinnedAt?: number
  /** Primary folder first. */
  folders: HermesProjectFolder[]
}

const FOLDER_STATUSES = ["queued", "cloning", "done", "failed", "removing"] as const

function toProject(raw: unknown): HermesProject | null {
  if (!raw || typeof raw !== "object") return null
  const p = raw as Record<string, unknown>
  if (typeof p.id !== "string" || typeof p.name !== "string") return null
  const seconds = (value: unknown) =>
    typeof value === "number" && value > 0 ? value * 1000 : undefined
  const folders = Array.isArray(p.folders) ? p.folders : []
  return {
    id: p.id,
    name: p.name,
    description: typeof p.description === "string" && p.description.trim() ? p.description : null,
    createdAt: seconds(p.created_at) ?? 0,
    lastActiveAt: seconds(p.last_active),
    status: p.status === "cloning" || p.status === "failed" ? p.status : "ready",
    error: typeof p.error === "string" && p.error ? p.error : undefined,
    archived: p.archived === true,
    pinnedAt: seconds(p.pinned_at),
    folders: folders
      .filter((f): f is Record<string, unknown> => typeof f?.path === "string")
      .map((f) => ({
        path: f.path as string,
        label: typeof f.label === "string" && f.label ? f.label : null,
        git: f.git === true,
        repo: typeof f.repo === "string" && f.repo ? f.repo : null,
        branch: typeof f.branch === "string" && f.branch ? f.branch : null,
        status: FOLDER_STATUSES.find((status) => status === f.status),
        error: typeof f.error === "string" && f.error ? f.error : undefined,
      })),
  }
}

/** The profile's Hermes Projects. A 404 (or a CORS-blocked one) means no plugin, or an older one. */
export async function listProjects(config: HermesConfig): Promise<HermesProject[]> {
  const response = await request(`${pluginRoot(config.baseUrl)}/projects`, {
    headers: headers(config),
  })
  const body = await response.json()
  // An answer with no list is not an empty list: the device keeps what its host last gave it, and a
  // body this build can't read must not take that away (ADR 0192).
  if (!Array.isArray(body?.projects)) throw new Error("The host answered without its projects.")
  const projects: unknown[] = body.projects
  return projects.map(toProject).filter((project): project is HermesProject => project !== null)
}

export interface GitHubStatus {
  connected: boolean
  login?: string
  /** Why a token the server has didn't work. */
  error?: string
}

/** The GitHub account on the bot's Hermes host, which the plugin uses to list and clone repos. */
export async function getGitHubStatus(config: HermesConfig): Promise<GitHubStatus> {
  const response = await request(`${pluginRoot(config.baseUrl)}/github`, {
    headers: headers(config),
  })
  const body = await response.json()
  return {
    connected: body?.connected === true,
    login: typeof body?.login === "string" ? body.login : undefined,
    error: typeof body?.error === "string" ? body.error : undefined,
  }
}

export interface GitHubRepo {
  fullName: string
  description: string | null
  private: boolean
}

/** The host account's repos, most recently pushed first. */
export async function listGitHubRepos(config: HermesConfig): Promise<GitHubRepo[]> {
  const response = await request(`${pluginRoot(config.baseUrl)}/github/repos`, {
    headers: headers(config),
  })
  const body = await response.json()
  const repos: unknown[] = Array.isArray(body?.repos) ? body.repos : []
  return repos.flatMap((raw) => {
    const repo = raw as Record<string, unknown> | null
    if (typeof repo?.full_name !== "string") return []
    return [
      {
        fullName: repo.full_name,
        description: typeof repo.description === "string" ? repo.description : null,
        private: repo.private === true,
      },
    ]
  })
}

/**
 * Starts a project in the profile's `projects/` folder on the server. The plugin clones each repo in
 * the background, so this answers at once with a project that is `cloning` until they are all in — and
 * with its id, which is what a screen opens next.
 */
export async function createProject(
  config: HermesConfig,
  project: { name: string; description?: string; repos: string[] },
): Promise<HermesProject | null> {
  const response = await request(`${pluginRoot(config.baseUrl)}/projects`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(project),
  })
  return toProject(await response.json().catch(() => null))
}

/** Starts a `failed` project's clones over. */
export async function retryProject(config: HermesConfig, id: string): Promise<void> {
  await request(`${pluginRoot(config.baseUrl)}/projects/${encodeURIComponent(id)}/retry`, {
    method: "POST",
    headers: headers(config),
    body: "{}",
  })
}

/** Renames a project, changes its description, archives or restores it, or pins it. */
export async function updateProject(
  config: HermesConfig,
  id: string,
  fields: { name?: string; description?: string; archived?: boolean; pinned?: boolean },
): Promise<void> {
  await request(`${pluginRoot(config.baseUrl)}/projects/${encodeURIComponent(id)}`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(fields),
  })
}

/**
 * Clones another GitHub repo into a project. The plugin clones in the background and adds the repo
 * to the project once it's in; until then the project lists it as `cloning`.
 */
export async function addProjectRepo(config: HermesConfig, id: string, repo: string) {
  await request(`${pluginRoot(config.baseUrl)}/projects/${encodeURIComponent(id)}/repos`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ repo }),
  })
}

/** Takes a repo out of a project (or stops adding it); the plugin deletes its clone in the background. */
export async function removeProjectRepo(config: HermesConfig, id: string, repo: string) {
  await request(`${pluginRoot(config.baseUrl)}/projects/${encodeURIComponent(id)}/repos/remove`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ repo }),
  })
}

export interface ProjectSessionUsage {
  id: string
  title?: string
  /** Epoch ms. */
  lastActive?: number
  /** The session's use per model (a session can change models when it's compressed). */
  models: ModelUsage[]
}

export interface ProjectUsage {
  sessions: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  /** Unset when Hermes priced none of the sessions. */
  costUsd?: number
  /** Each session's own use; empty from a plugin older than 0.21. */
  threads: ProjectSessionUsage[]
}

const positive = (value: unknown) => (typeof value === "number" && value > 0 ? value : 0)

function modelUsage(body: Record<string, unknown>): ModelUsage {
  return {
    model: typeof body.model === "string" && body.model ? body.model : undefined,
    inputTokens: positive(body.input_tokens),
    outputTokens: positive(body.output_tokens),
    cacheReadTokens: positive(body.cache_read_tokens),
    cacheWriteTokens: positive(body.cache_write_tokens),
    costUsd: typeof body.cost_usd === "number" ? body.cost_usd : undefined,
  }
}

/** What the sessions that ran in a project's folders used, from Hermes's session store. */
export async function getProjectUsage(config: HermesConfig, id: string): Promise<ProjectUsage> {
  const response = await request(
    `${pluginRoot(config.baseUrl)}/projects/${encodeURIComponent(id)}/usage`,
    { headers: headers(config) },
  )
  const body = await response.json()
  const threads: ProjectSessionUsage[] = Array.isArray(body?.threads)
    ? body.threads
        .filter((thread: unknown) => thread && typeof (thread as { id?: unknown }).id === "string")
        .map((thread: Record<string, unknown>) => {
          const active = thread.last_active ?? thread.started_at
          return {
            id: thread.id as string,
            title: typeof thread.title === "string" && thread.title ? thread.title : undefined,
            lastActive: typeof active === "number" ? active * 1000 : undefined,
            models: Array.isArray(thread.models)
              ? thread.models.filter((m) => m && typeof m === "object").map(modelUsage)
              : [],
          }
        })
    : []
  const totals = modelUsage(body ?? {})
  return {
    sessions: positive(body?.sessions),
    inputTokens: totals.inputTokens,
    outputTokens: totals.outputTokens,
    cacheReadTokens: totals.cacheReadTokens,
    cacheWriteTokens: totals.cacheWriteTokens,
    costUsd: totals.costUsd,
    threads,
  }
}

/**
 * Deletes a project's record on the server. Its folders and clones stay on the host, except for a
 * project still being created, which is stopped and wiped.
 */
export async function deleteProject(config: HermesConfig, id: string): Promise<void> {
  await request(`${pluginRoot(config.baseUrl)}/projects/${encodeURIComponent(id)}/remove`, {
    method: "POST",
    headers: headers(config),
    body: "{}",
  })
}

/**
 * Merges this device's chat list into the one the Gots plugin keeps, newer record winning, and
 * returns the merged list. A 404 (or a CORS-blocked one, with no status) means no plugin, or an older one.
 */
export async function mergeChatList<T>(
  config: HermesConfig,
  chats: Doc<T>,
  signal?: AbortSignal,
): Promise<Doc<T>> {
  const response = await request(`${pluginRoot(config.baseUrl)}/chats`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ chats }),
    signal,
  })
  const body = await response.json()
  if (!body?.chats || typeof body.chats !== "object") throw new Error("Unexpected chat list")
  return body.chats
}

/**
 * Merges this device's read statuses into the ones the item's host keeps, and answers every status
 * that host holds — so one request both writes a read and learns the reads made on the account's
 * other devices (`plugin/reads.py`, ADR 0254). `keepalive`, because the read is a press: a reader
 * who closes the app the moment a row opens still has it delivered.
 */
export async function mergeReads(
  config: HermesConfig,
  reads: Record<string, number>,
  signal?: AbortSignal,
): Promise<Record<string, number>> {
  const response = await request(`${pluginRoot(config.baseUrl)}/reads`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ reads }),
    keepalive: true,
    signal: signal ?? AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  const body = await response.json()
  if (!body?.reads || typeof body.reads !== "object" || Array.isArray(body.reads))
    throw new Error("Unexpected read statuses")
  return momentsOf(body.reads)
}

/** Every read status that host keeps: what a device reads when the stream says one moved. */
export async function pullReads(
  config: HermesConfig,
  signal?: AbortSignal,
): Promise<Record<string, number>> {
  const response = await request(`${pluginRoot(config.baseUrl)}/reads`, {
    method: "GET",
    headers: headers(config),
    signal: signal ?? AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  const body = await response.json()
  if (!body?.reads || typeof body.reads !== "object" || Array.isArray(body.reads))
    throw new Error("Unexpected read statuses")
  return momentsOf(body.reads)
}

/**
 * Only the moments an answer really names: a host from before this row, or one answering something
 * else, must not write a status this device would then draw a dot from. The map is `{id: moment}`.
 */
function momentsOf(raw: Record<string, unknown>) {
  const moments: Record<string, number> = {}
  for (const [id, at] of Object.entries(raw)) {
    if (typeof at === "number" && at > 0) moments[id] = at
  }
  return moments
}

/**
 * Sets, or clears, a chat's archive on its Host — Hermes's own `sessions.archived` flag (ADR 0159),
 * written through the plugin so the same session leaves `hermes sessions list`, `/resume` and the
 * Desktop's list, and an archive made there leaves this one.
 *
 * `host` is whether Hermes's session took the flag: `false` is a store whose schema has no
 * `archived` column (or no store at all), where the reader's mark stays the device's own.
 */
export async function setSessionArchived(
  config: HermesConfig,
  chatId: string,
  archived: boolean,
): Promise<{ archived: boolean; host: boolean }> {
  const response = await request(
    `${pluginRoot(config.baseUrl)}/chats/${encodeURIComponent(chatId)}/archived`,
    {
      method: "POST",
      headers: headers(config),
      body: JSON.stringify({ archived }),
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
    },
  )
  const body = (await response.json()) as Record<string, unknown>
  return { archived: body?.archived === true, host: body?.host === true }
}

/** One row a selection's batch hands its host: the chat, what kind it is, and its Hermes session. */
export interface HostBatchRow {
  id: string
  kind: "chat" | "session" | "room"
  session?: string
}

/** A batch as the host holds it: how far it has got and the rows it refused, in the host's words. */
export interface HostBatch {
  id: string
  state: "running" | "done" | "none"
  total: number
  done: number
  refused: { id: string; error: string }[]
}

function batchOf(body: unknown, id: string): HostBatch {
  const value = (body ?? {}) as Record<string, unknown>
  const state = value.state === "running" || value.state === "done" ? value.state : "none"
  const refused = Array.isArray(value.refused)
    ? value.refused.flatMap((row) => {
        const one = (row ?? {}) as Record<string, unknown>
        return typeof one.id === "string"
          ? [{ id: one.id, error: typeof one.error === "string" ? one.error : "" }]
          : []
      })
    : []
  return {
    id: typeof value.id === "string" ? value.id : id,
    state,
    total: typeof value.total === "number" ? value.total : 0,
    done: typeof value.done === "number" ? value.done : 0,
    refused,
  }
}

/**
 * Hands a selection's Archive or Delete to the host whole (`POST batch`, ADR 0245), answering as
 * soon as the host has taken it: the rows are worked there whether this app stays open or not. `id`
 * is minted once per press, so a request sent again reads back the batch already running.
 */
export async function startHostBatch(
  config: HermesConfig,
  id: string,
  verb: "archive" | "delete",
  rows: readonly HostBatchRow[],
): Promise<HostBatch> {
  const response = await request(`${pluginRoot(config.baseUrl)}/batch`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ id, verb, rows }),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return batchOf(await response.json(), id)
}

/** How far the host has got with a batch it was handed; `none` for one it no longer keeps. */
export async function readHostBatch(config: HermesConfig, id: string): Promise<HostBatch> {
  const response = await request(`${pluginRoot(config.baseUrl)}/batch/${encodeURIComponent(id)}`, {
    headers: headers(config),
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  return batchOf(await response.json(), id)
}

/**
 * A chat's pin on Hermes's own session flag, and whether the host's store took it.
 *
 * The flag is what spares the chat from Hermes's idle auto-archive sweep and stands it at the top of
 * `hermes sessions list` too (ADR 0204), the way `sessions.archived` is the archive (ADR 0159). The
 * app keeps its own clock for the pinned group; this is the flag the host reads.
 */
export async function setSessionPinned(
  config: HermesConfig,
  chatId: string,
  pinned: boolean,
): Promise<{ pinned: boolean; host: boolean }> {
  const response = await request(
    `${pluginRoot(config.baseUrl)}/chats/${encodeURIComponent(chatId)}/pinned`,
    {
      method: "POST",
      headers: headers(config),
      body: JSON.stringify({ pinned }),
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
    },
  )
  const body = (await response.json()) as Record<string, unknown>
  return { pinned: body?.pinned === true, host: body?.host === true }
}

/** A model one of a chat's calls ran on, as its host recorded it. */
export interface ModelChange {
  /** When that call ran, on the host's own clock. */
  at: number
  model: string
  provider?: string
}

/** A point where the host compacted a chat's context, on its own clock. */
export interface Compaction {
  at: number
  /** The summary's row, for one made in place, where the plugin names it. */
  row?: number
  /** The context just before it: the last prompt size the host recorded, and the window it was measured against. */
  tokens?: number
  window?: number
}

export interface SessionContext {
  /** Prompt tokens of the session's latest model call. */
  tokens?: number
  /** The context window Hermes runs that model with. */
  window?: number
  /** The model that ran the call, as Hermes names it, so the app can tell a switch from it. */
  model?: string
  /** Every model the session's calls ran on, oldest first, so its thread can show where it changed. */
  modelChanges?: ModelChange[]
  /** Every time the host compacted the chat, oldest first, so its thread can mark where. */
  compactions?: Compaction[]
}

/**
 * A session's context use as the Gots plugin recorded it, following compression to the live
 * session. Null when it has nothing for the session yet.
 */
export async function getSessionContext(
  config: HermesConfig,
  sessionId: string,
): Promise<SessionContext | null> {
  const response = await request(
    `${pluginRoot(config.baseUrl)}/sessions/${encodeURIComponent(sessionId)}/context`,
    // Bounded like every other read: this one is fired as a turn is sent too, where a hung host would
    // leave a reply's divider unknown and the request pending for the life of the page.
    { headers: headers(config), signal: AbortSignal.timeout(READ_TIMEOUT_MS) },
  )
  const body = await response.json()
  const count = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined
  const tokens = count(body?.prompt_tokens)
  const model = typeof body?.model === "string" && body.model ? body.model : undefined
  const modelChanges = readChanges(body?.model_changes)
  const compactions = readCompactions(body?.compactions)
  // A host that recorded a change but no figure for it still has the list worth showing.
  if (!tokens && !modelChanges && !compactions) return null
  return {
    ...(tokens ? { tokens } : {}),
    window: count(body?.context_length),
    model,
    ...(modelChanges ? { modelChanges } : {}),
    ...(compactions ? { compactions } : {}),
  }
}

/** The plugin's `compactions`: a list, even an empty one, is the host's answer; anything else is unknown. */
function readCompactions(value: unknown): Compaction[] | undefined {
  if (!Array.isArray(value)) return undefined
  const found: Compaction[] = []
  for (const raw of value) {
    const row = (raw ?? {}) as Record<string, unknown>
    if (typeof row.at !== "number" || !Number.isFinite(row.at)) continue
    const count = (value: unknown) =>
      typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined
    const tokens = count(row.tokens)
    const window = count(row.window)
    const summary = typeof row.row === "number" && Number.isInteger(row.row) ? row.row : undefined
    found.push({
      at: row.at,
      ...(summary !== undefined ? { row: summary } : {}),
      ...(tokens ? { tokens } : {}),
      ...(window ? { window } : {}),
    })
  }
  return found
}

/** The plugin's `model_changes`, dropping anything that isn't a row. */
function readChanges(value: unknown): ModelChange[] | undefined {
  if (!Array.isArray(value)) return undefined
  const changes: ModelChange[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue
    const row = raw as Record<string, unknown>
    if (typeof row.model !== "string" || !row.model) continue
    if (typeof row.at !== "number" || !Number.isFinite(row.at)) continue
    changes.push({
      at: row.at,
      model: row.model,
      ...(typeof row.provider === "string" && row.provider ? { provider: row.provider } : {}),
    })
  }
  return changes.length ? changes : undefined
}

export interface UsageWindow {
  label: string
  usedPercent: number
  resetsAt?: number
  detail?: string
  /**
   * What the account marked this window with: `account` for the login's own, `model` for one model
   * family, and nothing where a plugin older than the fact answers. Carried so the app can tell a
   * model-scoped window from an account's own without reading its label (ADR 0026).
   */
  scope?: string
}

export interface ProviderUsage {
  provider: string
  plan?: string
  windows: UsageWindow[]
  /**
   * The window the plugin's pickup rule judged deciding, or absent where none does — a balance with
   * room left is capacity, and then nothing is judged. Answered by the host so a screen shows the
   * figure the sweep judged instead of deriving a second copy of the rule, and a caller holding a
   * threshold of its own compares this window's percent against it (ADR 0026).
   */
  deciding?: UsageWindow
  at: number
}

/** The provider's account-usage windows (plan quota), from the Gots plugin's
 * route that calls Hermes core's fetch_account_usage. Null when the provider has
 * no live windows; a failed read throws, so the caller can tell a missing plugin
 * (an older one, no route) from a busy server.
 */
export async function getProviderUsage(
  config: HermesConfig,
  provider: string,
  signal?: AbortSignal,
): Promise<ProviderUsage | null> {
  const response = await request(
    `${pluginRoot(config.baseUrl)}/usage?provider=${encodeURIComponent(provider)}`,
    { headers: headers(config), ...(signal ? { signal } : {}) },
  )
  const body = await response.json()
  const rawWindows: unknown[] = Array.isArray(body?.windows) ? body.windows : []
  const now = Date.now()
  const windows: UsageWindow[] = []
  for (const raw of rawWindows) {
    const window = parseUsageWindow(raw, now)
    if (window) windows.push(window)
  }
  if (!windows.length) return null
  const deciding = parseUsageWindow(body?.deciding, now)
  return {
    provider,
    ...(typeof body?.plan === "string" && body.plan ? { plan: body.plan } : {}),
    windows,
    ...(deciding ? { deciding } : {}),
    at: now,
  }
}

/**
 * One window as the usage route writes it, or undefined where it isn't one — a window with no used
 * percent, or one whose reset time has already passed, since the plugin drops those before it
 * answers and a deciding window that isn't among the windows would read as a figure from nowhere.
 */
function parseUsageWindow(raw: unknown, now: number): UsageWindow | undefined {
  if (!raw || typeof raw !== "object") return undefined
  const r = raw as Record<string, unknown>
  const pct =
    typeof r.used_percent === "number" && Number.isFinite(r.used_percent)
      ? r.used_percent
      : undefined
  if (pct === undefined) return undefined
  const resetIso = typeof r.resets_at === "string" && r.resets_at ? r.resets_at : undefined
  const resetMs = resetIso ? Date.parse(resetIso) : NaN
  if (resetIso && (!Number.isFinite(resetMs) || resetMs <= now)) return undefined
  return {
    label: typeof r.label === "string" ? r.label : "",
    usedPercent: Math.max(0, Math.min(100, pct)),
    ...(Number.isFinite(resetMs) ? { resetsAt: resetMs } : {}),
    ...(typeof r.detail === "string" && r.detail ? { detail: r.detail } : {}),
    ...(typeof r.scope === "string" && r.scope ? { scope: r.scope } : {}),
  }
}

export interface SessionTodos {
  revision: number
  items: Todo[]
  /** The list's progress, as the plugin worked it out; unset from a plugin older than 0.48. */
  progress?: TodoProgress
}

const TODO_STATUSES = new Set<string>(["pending", "in_progress", "completed", "cancelled"])

/** Reads a `todo_list` result (`{ todos, revision, progress }`), or null when it isn't one. */
export function parseTodos(value: unknown): SessionTodos | null {
  const body = value as { todos?: unknown; revision?: unknown; progress?: unknown } | null
  if (!body || !Array.isArray(body.todos)) return null
  const items: Todo[] = []
  for (const raw of body.todos) {
    const id = raw?.id
    if ((typeof id !== "string" && typeof id !== "number") || typeof raw?.content !== "string")
      continue
    if (!TODO_STATUSES.has(raw.status)) continue
    const parent = raw.parent
    const depth =
      typeof raw.depth === "number" && raw.depth > 0 ? Math.min(raw.depth, MAX_TODO_DEPTH) : 0
    items.push({
      id: String(id),
      content: raw.content,
      status: raw.status,
      ...(typeof parent === "string" || typeof parent === "number"
        ? { parent: String(parent) }
        : {}),
      depth,
    })
  }
  const revision = typeof body.revision === "number" && body.revision >= 0 ? body.revision : 0
  return { revision, items, ...(readProgress(body.progress) ?? {}) }
}

/** The progress the plugin sent, or undefined when it didn't: never worked out here. */
function readProgress(value: unknown): { progress: TodoProgress } | undefined {
  const body = value as { done?: unknown; total?: unknown } | null
  if (!body || typeof body?.done !== "number" || typeof body?.total !== "number") return undefined
  if (body.done < 0 || body.total < 0 || body.done > body.total) return undefined
  return { progress: { done: body.done, total: body.total } }
}

/**
 * The agent's todo list in a session (and the ones it was compressed from), read from the
 * transcript by the Gots plugin. Null when the agent hasn't written one.
 */
export async function getSessionTodos(
  config: HermesConfig,
  sessionId: string,
): Promise<SessionTodos | null> {
  const response = await request(
    `${pluginRoot(config.baseUrl)}/sessions/${encodeURIComponent(sessionId)}/todos`,
    { headers: headers(config) },
  )
  return parseTodos(await response.json())
}

/** A project session's worktrees and permission mode, as the Gots plugin keeps them. */
export interface SessionWorkspace {
  projectId: string
  branch: string
  /** One worktree per repo of the project, primary first; `name` is `user/repo`. */
  repos: { name: string; branch: string }[]
  mode: SessionMode
  planPending: boolean
  /** The newest plan the plugin saved, as `plans/<file>.md` under the project's folder. */
  planFile: string | null
  /** Where the agent's worktrees are and, in plan mode, the plan's shape; every run's `instructions`. */
  instructions: string
  /** Why the session can't take another turn: a repo it works in left the project, or it's archived. */
  blocked: string | null
}

function parseWorkspace(raw: unknown, sessionId: string): SessionWorkspace | null {
  const body = raw as {
    workspace?: Record<string, unknown>
    instructions?: unknown
    blocked?: unknown
  } | null
  const record = body?.workspace
  if (!record || typeof record.branch !== "string") return null
  // A record that names another session is that session's workspace: a plugin answering through a
  // parent walk, or a stale copy. This session would show its pending plan and approve its file.
  if (typeof record.session_id === "string" && record.session_id && record.session_id !== sessionId)
    return null
  const mode = sessionMode(record.mode)
  const repos = Array.isArray(record.repos) ? record.repos : []
  return {
    projectId: String(record.project_id ?? ""),
    branch: record.branch,
    repos: repos
      .filter((r): r is Record<string, unknown> => typeof r?.name === "string")
      .map((r) => ({
        name: r.name as string,
        branch: typeof r.branch === "string" ? r.branch : (record.branch as string),
      })),
    mode,
    planPending: Boolean(record.plan_pending),
    planFile: typeof record.plan_file === "string" && record.plan_file ? record.plan_file : null,
    instructions: typeof body?.instructions === "string" ? body.instructions : "",
    blocked: typeof body?.blocked === "string" && body.blocked ? body.blocked : null,
  }
}

function pluginSession(config: HermesConfig, sessionId: string, path: string) {
  return `${pluginRoot(config.baseUrl)}/sessions/${encodeURIComponent(sessionId)}${path}`
}

/**
 * Gives a project session its worktrees (made on the first call, one per repo of the project) and
 * points its tools into the primary one. The pointer only lives in the gateway's memory, so this
 * runs before every turn.
 *
 * `repos` is the folders a session chose when it was started. The plugin makes a tree for each and
 * keeps them as the session's own set; an empty list is refused there, so a call with nothing to
 * name posts no field at all.
 */
export async function ensureWorkspace(
  config: HermesConfig,
  sessionId: string,
  options: { projectId: string; task?: string; mode?: SessionMode; repos?: string[] },
): Promise<SessionWorkspace> {
  const response = await request(pluginSession(config, sessionId, "/workspace"), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({
      project_id: options.projectId,
      task: options.task,
      mode: options.mode,
      ...(options.repos?.length ? { repos: options.repos } : {}),
    }),
  })
  const workspace = parseWorkspace(await response.json(), sessionId)
  if (!workspace) throw new HermesError("The plugin didn't return a workspace.")
  return workspace
}

/**
 * Saves a file the user attached on the Hermes host, under the session, and returns its path there
 * for the message to name.
 */
export async function uploadAttachment(
  config: HermesConfig,
  sessionId: string,
  file: { name: string; blob: Blob },
) {
  let response: Response
  try {
    response = await request(
      `${pluginSession(config, sessionId, "/attachments")}?name=${encodeURIComponent(file.name)}`,
      {
        method: "POST",
        headers: headers(config, { "Content-Type": "application/octet-stream" }),
        body: file.blob,
      },
    )
  } catch (error) {
    // An older plugin's 404 skips CORS, so it fails like an unreachable server.
    if (error instanceof HermesError && (error.status === 404 || error.status === undefined))
      throw new HermesError(
        `Couldn't attach ${file.name}. Check that Hermes is reachable and its Gots plugin is up to date.`,
        error.status,
      )
    throw error
  }
  const body = await response.json()
  if (typeof body?.path !== "string") throw new HermesError("The plugin didn't save the file.")
  return body.path as string
}

/** Whether the bot's host can turn speech into text, by whom (`info`'s `dictation`, ADR 0069). */
export interface DictationInfo {
  ready: boolean
  /** Why it can't: nobody to hear a take, speech-to-text turned off, or a plugin from before dictation. */
  reason: string | null
  model?: string
  /** Who hears this bot's takes, where the host answers it — the same shape `GET speech` carries. */
  provider?: HeardBy
  /**
   * The longest the host's Confirm can take, from arriving to answering: its own queue plus its
   * Cleanup at the bot's level. The bar holds to this on both Send and Stop, so a fifth level or a
   * slower provider moves it without an app release (ADR 0074). Absent on a plugin from before it.
   */
  wait_ms?: number
}

export async function getDictationInfo(config: HermesConfig): Promise<DictationInfo> {
  const response = await request(`${pluginRoot(config.baseUrl)}/info`, { headers: headers(config) })
  const raw = (await response.json())?.dictation
  if (!raw || typeof raw !== "object")
    return {
      ready: false,
      reason: "The Gots plugin on this bot's host is too old for speech-to-text.",
    }
  const wait = finite(raw.wait_ms)
  return {
    ready: Boolean(raw.ready),
    reason: typeof raw.reason === "string" ? raw.reason : null,
    model: typeof raw.model === "string" ? raw.model : undefined,
    provider: readHeardBy(raw.provider),
    ...(wait && wait > 0 ? { wait_ms: wait } : {}),
  }
}

/** Loads the host's speech model while the user talks, so the take's Pieces don't wait for it. */
export async function warmDictation(config: HermesConfig) {
  await request(`${pluginRoot(config.baseUrl)}/dictation/warm`, {
    method: "POST",
    headers: headers(config),
  })
}

/** What tidied a take, as its Confirm answers it (ADR 0074). */
export interface Tidied {
  /** The Cleanup level the host tidied at: `none`, `light`, `medium` or `high`. */
  level?: CleanupLevel
  /** Whether the cleanup changed anything. False at `none` as well as where it found nothing. */
  cleaned?: boolean
  /** Who heard the take, and the model that did — where the host names them. */
  provider?: string
  model?: string
}

/** A take, whole, as its one Confirm answers it: the only call in a take's life with words in it. */
export interface ConfirmedTake extends Tidied {
  /** The words that landed, after Cleanup. */
  text: string
  /** The words as the host heard them, before Cleanup. */
  heard: string
  /** How long the take took to say, from the Pieces' own spans — not the device's estimate. */
  ms: number
}

/** A Confirm the host refused because it holds fewer Pieces than the take has: exactly what to send. */
export class MissingPieces extends HermesError {
  readonly missing: number[]

  constructor(message: string, missing: number[]) {
    super(message, 409)
    this.name = "MissingPieces"
    this.missing = missing
  }
}

/**
 * One Piece of a take, uploaded blind (ADR 0074): its `index` in the take, the bot's `vocabulary` as
 * one repeated query param each, the `hint`, and how long it ran. The answer carries no words — the
 * words come back at the Confirm, and only there.
 */
export interface PieceOptions {
  hint?: string
  vocabulary?: string[]
  /** How long the Piece ran, which the host adds up into the take's spoken ms. */
  ms?: number
  signal?: AbortSignal
}

export async function uploadPiece(
  config: HermesConfig,
  take: string,
  index: number,
  clip: Blob,
  { hint = "", vocabulary = [], ms = 0, signal }: PieceOptions = {},
) {
  const query = new URLSearchParams()
  query.set("index", String(index))
  if (ms > 0) query.set("ms", String(Math.round(ms)))
  if (hint) query.set("hint", hint)
  for (const word of vocabulary) if (word) query.append("vocabulary", word)
  await request(
    `${pluginRoot(config.baseUrl)}/dictation/${encodeURIComponent(take)}/piece?${query}`,
    {
      method: "POST",
      headers: headers(config, { "Content-Type": clip.type || "audio/webm" }),
      body: clip,
      signal,
    },
  )
}

/**
 * Ends a take: `pieces` is how many the app sent, and the answer is the take whole — its two texts,
 * its spoken ms and what tidied it (ADR 0074). A host holding fewer Pieces refuses with
 * `MissingPieces` and exactly the indexes it is missing; the caller sends those once more.
 */
export async function confirmDictation(
  config: HermesConfig,
  take: string,
  pieces: number,
  signal?: AbortSignal,
): Promise<ConfirmedTake> {
  try {
    const response = await request(
      `${pluginRoot(config.baseUrl)}/dictation/${encodeURIComponent(take)}/confirm`,
      { method: "POST", headers: headers(config), body: JSON.stringify({ pieces }), signal },
    )
    const answer = confirmedTake(await response.json())
    if (!answer) throw new HermesError("The plugin didn't answer the take.")
    return answer
  } catch (error) {
    const missing = (error instanceof HermesError ? error.body : undefined) as
      { missing?: unknown } | undefined
    if (error instanceof HermesError && error.status === 409 && Array.isArray(missing?.missing))
      throw new MissingPieces(
        error.message,
        missing.missing.filter((index): index is number => finite(index) !== null),
      )
    throw error
  }
}

/** Takes a take off its bot's host at once — Cancel, rather than waiting for the take to expire. */
export async function cancelDictation(config: HermesConfig, take: string) {
  await request(`${pluginRoot(config.baseUrl)}/dictation/${encodeURIComponent(take)}`, {
    method: "DELETE",
    headers: headers(config),
  })
}

/** A Confirm's answer as the app reads it: the words it can show, and what tidied them. */
export function confirmedTake(value: unknown): ConfirmedTake | null {
  const raw = value as Record<string, unknown> | null
  if (!raw || typeof raw.text !== "string") return null
  return {
    ...tidiedOf(raw),
    text: raw.text,
    heard: typeof raw.heard === "string" ? raw.heard : raw.text,
    ms: finite(raw.ms) ?? 0,
  }
}

/**
 * The take routes, as they hang off a bot's plugin: one path for a day's timeline, the header over
 * it, the one tap a waiting card takes, and the post a capture is filed with. They go through
 * `request` like every other call to a bot's host, so a day's traffic is in the network log, a host
 * that never answered says what `networkHint` says about it, and a refusal is the one `HermesError`.
 */
const takeRoute = (baseUrl: string) => `${pluginRoot(baseUrl)}/takes`

const takeDayRoute = (baseUrl: string, day: string) =>
  `${takeRoute(baseUrl)}?${new URLSearchParams({ day })}`

const takeHeaderRoute = (baseUrl: string, day: string) =>
  `${takeRoute(baseUrl)}/header?${new URLSearchParams({ day })}`

const takeActRoute = (baseUrl: string, id: string) =>
  `${takeRoute(baseUrl)}/${encodeURIComponent(id)}/act`

/** One take's words and where it was spoken, as the post's query names them. */
const takeQuery = (take: Take) =>
  new URLSearchParams({
    at: String(take.at),
    stamped: take.stamped ? "1" : "0",
    offset: String(take.offset),
    ms: String(take.ms),
  })

/**
 * One take to the bot that reads its day: the Ogg as the body, and its instant, whether this phone
 * stamped it, this phone's offset and its length in the address, as the dictation take's own `ms`
 * and `hint` ride theirs. A refusal throws `HermesError` with the host's sentence, which
 * `hostAnswered` tells from a call that never landed.
 */
export async function postTake(config: HermesConfig, take: Take) {
  await request(`${takeRoute(config.baseUrl)}?${takeQuery(take)}`, {
    method: "POST",
    // A typed blob rather than the bare bytes: the take's type rides the body as well as the header,
    // so a host that reads the part's type and one that reads the header see the same thing.
    headers: headers(config, { "Content-Type": "audio/ogg" }),
    body: new Blob([take.audio], { type: "audio/ogg" }),
  })
}

/**
 * One day's takes, oldest above newest, as the host holds them. The oldest-first order is this
 * app's rather than the host's to promise: a timeline reads down the day, and two entries written in
 * one second still stand in the order they were spoken.
 */
export async function readTakeDay(config: HermesConfig, day: string): Promise<TakeEntry[]> {
  const response = await request(takeDayRoute(config.baseUrl, day), { headers: headers(config) })
  const answer = (await response.json()) as { entries?: unknown }
  if (!Array.isArray(answer?.entries)) throw new HermesError("The day answered no takes.")
  return (answer.entries as TakeEntry[])
    .filter((entry) => entry && typeof entry.at === "number" && typeof entry.offset === "number")
    .sort((one, other) => one.at - other.at)
}

/**
 * Two sentences over one day's entries, in the bot's own words — asked for, never drawn unasked.
 *
 * The host writes them once and holds them until an entry on that day changes, so asking again
 * inside an unchanged day spends no call. No header at all is the host's answer to a day that has
 * said nothing, or to a model that gave nothing usable: the note says so in its own words, since the
 * reader asked and an empty space is not an answer.
 */
export async function readTakeHeader(config: HermesConfig, day: string): Promise<string | null> {
  const response = await request(takeHeaderRoute(config.baseUrl, day), {
    method: "POST",
    headers: headers(config),
  })
  const answer = (await response.json()) as { header?: unknown }
  const said = typeof answer?.header === "string" ? answer.header.trim() : ""
  return said || null
}

/** How a tap answers: started runs the mission the reading proposed, dismissed puts it down. */
export type TakeTap = "start" | "dismiss"

/**
 * The one tap a waiting proposal takes. Both answers are the reader's, so the route is the same and
 * `doing` says which; the host answers the entry as the day draws it, and a tap already spent is a
 * 409 whose sentence is the host's own.
 */
export async function tapTakeAct(config: HermesConfig, id: string, doing: TakeTap) {
  await request(`${takeActRoute(config.baseUrl, id)}?do=${doing}`, {
    method: "POST",
    headers: headers(config),
  })
}

/** Starts the mission a reading proposed, which is the tick on the waiting card. */
export const startTakeAct = (config: HermesConfig, id: string) => tapTakeAct(config, id, "start")

/** Puts the proposal down, which is the cross: nothing is spent and nothing ever will be. */
export const dismissTakeAct = (config: HermesConfig, id: string) =>
  tapTakeAct(config, id, "dismiss")

/** The session's workspace, or null when it has none (or the plugin predates them). */
export async function getWorkspace(
  config: HermesConfig,
  sessionId: string,
  signal?: AbortSignal,
): Promise<SessionWorkspace | null> {
  const response = await request(pluginSession(config, sessionId, "/workspace"), {
    headers: headers(config),
    signal,
  })
  return parseWorkspace(await response.json(), sessionId)
}

/** Changes a session's permission mode; also clears a pending plan. 404 before the first turn. */
export async function setWorkspaceMode(
  config: HermesConfig,
  sessionId: string,
  mode: SessionMode,
): Promise<SessionWorkspace | null> {
  const response = await request(pluginSession(config, sessionId, "/mode"), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ mode }),
  })
  return parseWorkspace(await response.json(), sessionId)
}

/** A session the agent delegated to with `delegate_task`, from Hermes's store via the plugin. */
export interface DelegatedAgent {
  id: string
  goal: string
  model: string | null
  /** Unix seconds. */
  startedAt: number | null
  endedAt: number | null
  toolCalls: number
  status: "running" | "done" | "stopped"
  /**
   * Why a stop this device asked for didn't happen, in the host's words. Kept on the device, from
   * the answer to that press: the host's own row says nothing about a stop it refused.
   */
  stopReason?: string
}

function parseAgents(raw: unknown): DelegatedAgent[] {
  const num = (value: unknown) => (typeof value === "number" ? value : null)
  return (Array.isArray(raw) ? raw : [])
    .filter((a) => typeof a?.id === "string" && a.id)
    .map((a) => ({
      id: a.id,
      goal: typeof a.goal === "string" ? a.goal : "",
      model: typeof a.model === "string" ? a.model : null,
      startedAt: num(a.started_at),
      endedAt: num(a.ended_at),
      toolCalls: num(a.tool_calls) ?? 0,
      status: a.status === "running" || a.status === "stopped" ? a.status : "done",
    }))
}

const str = (value: unknown) => (typeof value === "string" ? value : "")

/** The sessions a session delegated to, oldest first. A 404 means the plugin is missing. */
export async function getSessionAgents(
  config: HermesConfig,
  sessionId: string,
): Promise<DelegatedAgent[]> {
  const response = await request(
    `${pluginRoot(config.baseUrl)}/sessions/${encodeURIComponent(sessionId)}/agents`,
    { headers: headers(config) },
  )
  return parseAgents((await response.json())?.agents)
}

/** What a subagent's stop answered: it stopped, or the host's reason it didn't (nothing left to). */
export interface AgentStop {
  stopped: boolean
  reason?: string
}

/**
 * Stops one subagent of a chat — the child's own session id, which is the card's agent id — while
 * its agent works; a session's own Stop takes the rest, through `stopAllAgents` (ADR 0051). Needs
 * plugin 0.79 (`subagent_stop`), and never answers a 404 for an unknown session: a host without the
 * route refuses the request itself, which the card never makes.
 */
export async function stopAgent(
  config: HermesConfig,
  sessionId: string,
  agentId: string,
): Promise<AgentStop> {
  const response = await request(
    pluginSession(config, sessionId, `/agents/${encodeURIComponent(agentId)}/stop`),
    { method: "POST", headers: headers(config) },
  )
  const body = await response.json()
  return {
    stopped: Boolean(body?.stopped),
    reason: typeof body?.reason === "string" && body.reason ? body.reason : undefined,
  }
}

/** What a session-wide stop answered: one row per child the host was asked about. */
export interface AgentsStop {
  stopped: number
  agents: AgentStopRow[]
}

export interface AgentStopRow {
  /** The child's session id, which is the id the app's card holds. */
  id: string
  stopped: boolean
  /** Why it didn't, in the host's words. */
  reason?: string
}

/**
 * Stops every subagent a session still has at work, whichever turn started it, in one call to the
 * host (ADR 0051). Needs plugin 0.81 (`subagents_stop_all`); the caller asks once per running agent
 * on a host without it.
 */
export async function stopAllAgents(config: HermesConfig, sessionId: string): Promise<AgentsStop> {
  const response = await request(pluginSession(config, sessionId, "/agents/stop"), {
    method: "POST",
    headers: headers(config),
  })
  const body = await response.json()
  const rows = Array.isArray(body?.agents) ? body.agents : []
  return {
    stopped: typeof body?.stopped === "number" ? body.stopped : 0,
    agents: rows
      .filter((row: unknown): row is Record<string, unknown> =>
        Boolean(row && typeof row === "object"),
      )
      .filter((row: Record<string, unknown>) => typeof row.id === "string" && Boolean(row.id))
      .map((row: Record<string, unknown>) => ({
        id: row.id as string,
        stopped: Boolean(row.stopped),
        reason: typeof row.reason === "string" && row.reason ? row.reason : undefined,
      })),
  }
}

export interface KeptWorktree {
  /** `user/repo`. */
  name: string
  reason: "dirty" | "unpushed"
}

/** Asks the plugin to remove the session's worktrees; it keeps those with uncommitted or unpushed work. */
export interface ClosedRepo {
  name: string
  /** The pull request it closed. */
  closed: number | null
  branchDeleted: boolean
  error: string | null
}

/**
 * Ends a deleted or archived session on the server: removes its worktrees (keeping those with
 * uncommitted or unpushed work), closes its open pull requests and deletes its branches on GitHub.
 * Needs plugin 0.20, and holds the request until all of it is done — `startSessionClose` is the path
 * a host that advertises `closes` takes instead (ADR 0080).
 */
export async function closeSession(
  config: HermesConfig,
  sessionId: string,
): Promise<{
  removed: boolean
  kept: KeptWorktree[]
  results: ClosedRepo[]
  error: string | null
}> {
  const response = await request(pluginSession(config, sessionId, "/close"), {
    method: "POST",
    headers: headers(config),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  const body = await response.json()
  return {
    removed: Boolean(body?.removed),
    kept: parseKept(body?.kept),
    results: parseClosedRepos(body?.results),
    // The removal's own failure — a worktree git wouldn't remove — which the per-repo results don't
    // carry and this route answers on its own.
    error: typeof body?.error === "string" && body.error ? body.error : null,
  }
}

/** A session's close as the host keeps it: what it was asked to do, and what it ended with. */
export interface SessionClose {
  sessionId: string
  /** `none` is a host that was never asked to close this session. */
  state: "none" | "closing" | "done"
  startedAt: number
  endedAt: number | null
  /** The session's repositories, by name, as they stood when the close was asked for. */
  repos: string[]
  removed: boolean
  kept: KeptWorktree[]
  results: ClosedRepo[]
  error: string | null
}

function sessionClose(config: HermesConfig, sessionId: string) {
  return pluginSession(config, sessionId, "/closes")
}

/** The per-repository results both the synchronous close and a recorded one answer with. */
function parseClosedRepos(results: unknown): ClosedRepo[] {
  return Array.isArray(results)
    ? results
        .filter((r) => typeof r?.name === "string")
        .map((r) => ({
          name: r.name,
          closed: typeof r.closed === "number" ? r.closed : null,
          branchDeleted: Boolean(r.branch_deleted),
          error: typeof r.error === "string" && r.error ? r.error : null,
        }))
    : []
}

function closeOf(body: Record<string, unknown>): SessionClose {
  return {
    sessionId: typeof body?.session_id === "string" ? body.session_id : "",
    state:
      body?.state === "closing" || body?.state === "done" || body?.state === "none"
        ? body.state
        : "none",
    startedAt: Number(body?.started_at) || 0,
    endedAt: typeof body?.ended_at === "number" ? body.ended_at : null,
    repos: Array.isArray(body?.repos)
      ? (body.repos as unknown[]).filter((name): name is string => typeof name === "string")
      : [],
    removed: Boolean(body?.removed),
    kept: parseKept(body?.kept),
    results: parseClosedRepos(body?.results),
    error: typeof body?.error === "string" && body.error ? body.error : null,
  }
}

/**
 * Asks the host to close a session and answers at once, with the close as it stands: `closing`, or
 * `done` for a session the host holds nothing of. The work — worktrees, pull requests, branches —
 * runs on the host afterwards, and `getSessionClose` reads what it ended with (ADR 0080).
 */
export async function startSessionClose(
  config: HermesConfig,
  sessionId: string,
  signal?: AbortSignal,
): Promise<SessionClose> {
  const response = await request(sessionClose(config, sessionId), {
    method: "POST",
    headers: headers(config),
    signal: signal ?? AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return closeOf(await response.json())
}

/** What the host's close of this session has ended with. */
export async function getSessionClose(
  config: HermesConfig,
  sessionId: string,
  signal?: AbortSignal,
): Promise<SessionClose> {
  const response = await request(sessionClose(config, sessionId), {
    headers: headers(config),
    signal: signal ?? AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  return closeOf(await response.json())
}

/** Every close this host still keeps, newest first: the reports a device can be told after the fact. */
export async function getSessionCloses(
  config: HermesConfig,
  signal?: AbortSignal,
): Promise<SessionClose[]> {
  const response = await request(`${pluginRoot(config.baseUrl)}/closes`, {
    headers: headers(config),
    signal: signal ?? AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  const body = await response.json()
  const rows: unknown = body?.closes
  return Array.isArray(rows)
    ? rows.filter((row) => row && typeof row === "object").map((row) => closeOf(row))
    : []
}

function parseKept(kept: unknown): KeptWorktree[] {
  return Array.isArray(kept)
    ? kept.filter(
        (k): k is KeptWorktree =>
          typeof k?.name === "string" && (k.reason === "dirty" || k.reason === "unpushed"),
      )
    : []
}

export async function removeWorkspace(
  config: HermesConfig,
  sessionId: string,
): Promise<{ removed: boolean; kept: KeptWorktree[] }> {
  const response = await request(pluginSession(config, sessionId, "/workspace/remove"), {
    method: "POST",
    headers: headers(config),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  const body = await response.json()
  return { removed: Boolean(body?.removed), kept: parseKept(body?.kept) }
}

export interface PullRequest {
  repo: string
  number: number
  title: string
  state: PrState
  checks: PrChecks | null
  url: string | null
  /** Epoch ms when GitHub merged it, where the host reports it. */
  mergedAt?: number
}

const PR_STATES = new Set<string>(["open", "draft", "merged", "closed"])
const PR_CHECKS = new Set<string>(["success", "failure", "pending"])

/** The pull request from the session's branch in each of its repos. Needs the Gots plugin. */
export async function getSessionPrs(
  config: HermesConfig,
  sessionId: string,
  signal?: AbortSignal,
): Promise<PullRequest[]> {
  const response = await request(pluginSession(config, sessionId, "/prs"), {
    headers: headers(config),
    signal,
  })
  return parsePrs((await response.json())?.prs)
}

/**
 * Every named session's pull requests in one read: what a screen listing sessions asks for,
 * instead of one request per row. `unread` names the sessions the host couldn't answer for, whose
 * rows keep what the device already holds.
 */
export async function getSessionPrsBatch(
  config: HermesConfig,
  sessionIds: string[],
  signal?: AbortSignal,
): Promise<{ prs: Record<string, PullRequest[]>; unread: string[] }> {
  const query = new URLSearchParams()
  for (const id of sessionIds) query.append("session", id)
  const response = await request(`${pluginRoot(config.baseUrl)}/prs?${query}`, {
    headers: headers(config),
    signal,
  })
  const body = await response.json()
  const prs: Record<string, PullRequest[]> = {}
  if (body?.prs && typeof body.prs === "object") {
    for (const [sessionId, list] of Object.entries(body.prs)) prs[sessionId] = parsePrs(list)
  }
  const unread = Array.isArray(body?.unread)
    ? body.unread.filter((id: unknown): id is string => typeof id === "string")
    : []
  return { prs, unread }
}

/** The pull requests a route answered, read defensively: an older host may name fields it lacks. */
function parsePrs(value: unknown): PullRequest[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((pr) => typeof pr?.number === "number" && PR_STATES.has(pr.state))
    .map((pr) => ({
      repo: typeof pr.repo === "string" ? pr.repo : "",
      number: pr.number,
      title: typeof pr.title === "string" ? pr.title : "",
      state: pr.state,
      checks: PR_CHECKS.has(pr.checks) ? pr.checks : null,
      url: typeof pr.url === "string" ? pr.url : null,
      mergedAt: prMergedAt(pr.mergedAt),
    }))
}

/** A pull request's merge date as the host gives it — an ISO string — in the app's epoch ms. */
function prMergedAt(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined
  const at = Date.parse(value)
  return Number.isFinite(at) ? at : undefined
}

export interface LibraryFile {
  /** The file's name, with its extension. */
  name: string
  /** Its absolute path on the host, for the library file route. */
  path: string
  /** The folder it was filed in, one level; null when filed before folders existed. */
  folder: string | null
  /** The session that filed it, by its worktree's name. */
  worktree: string
  /** Bytes. */
  size: number
  /** Epoch ms, when the file was last written. */
  at: number
}

/** One folder of a library: the files filed in it, newest first. */
export interface LibraryFolder {
  name: string
  files: LibraryFile[]
}

function parseLibraryFile(file: unknown): LibraryFile | null {
  if (!file || typeof file !== "object") return null
  const found = file as Record<string, unknown>
  return typeof found.name === "string" &&
    typeof found.path === "string" &&
    typeof found.at === "number"
    ? {
        name: found.name,
        path: found.path,
        folder: typeof found.folder === "string" ? found.folder : null,
        worktree: typeof found.worktree === "string" ? found.worktree : "",
        size: typeof found.size === "number" ? found.size : 0,
        at: found.at,
      }
    : null
}

function parseLibrary(body: unknown): LibraryFolder[] {
  const folders: unknown = (body as { folders?: unknown } | null)?.folders
  if (!Array.isArray(folders)) return []
  return folders
    .map((folder) => {
      const found = (folder ?? {}) as Record<string, unknown>
      const files: unknown = found.files
      return {
        name: typeof found.name === "string" ? found.name : "",
        files: Array.isArray(files)
          ? files.map(parseLibraryFile).filter((file): file is LibraryFile => file !== null)
          : [],
      }
    })
    .filter((folder) => folder.name)
}

/** A project's library: every session's filed files, grouped by folder. Needs plugin 0.38. */
export async function getProjectLibrary(
  config: HermesConfig,
  projectId: string,
  signal?: AbortSignal,
): Promise<LibraryFolder[]> {
  const response = await request(
    `${pluginRoot(config.baseUrl)}/projects/${encodeURIComponent(projectId)}/library`,
    { headers: headers(config), signal },
  )
  return parseLibrary(await response.json())
}

/**
 * A session's own filed files, grouped by folder, and its worktree's name. Needs plugin 0.38.
 * An unknown session answers an empty tree, never a 404.
 */
export async function getSessionLibrary(
  config: HermesConfig,
  sessionId: string,
  signal?: AbortSignal,
): Promise<{ worktree: string | null; folders: LibraryFolder[] }> {
  const response = await request(pluginSession(config, sessionId, "/library"), {
    headers: headers(config),
    signal,
  })
  const body = (await response.json()) as { worktree?: unknown; folders?: unknown }
  return {
    worktree: typeof body?.worktree === "string" ? body.worktree : null,
    folders: parseLibrary(body),
  }
}

/** One of a project's tasks: an issue the user has marked ready for an agent to work. */
export interface ProjectTask extends ProjectIssue {
  /** Who has it, when a person took it. */
  assignees: string[]
  /** What's still open ahead of it, when it can't be started yet. */
  blockers: ProjectIssue[]
}

/** An issue a task points at: a blocker it waits on, or the task AFK holds. */
export interface ProjectIssue {
  repo: string
  number: number
  title: string
  url: string | null
}

/**
 * A project's tasks as the AFK sheet draws them: the frontier — what's ready, oldest first — and what
 * an open task still blocks. A task somebody has taken is in neither list: AFK will never pick it,
 * and the host leaves it out of the frontier. Needs plugin 0.49.
 */
export interface ProjectTasks {
  repos: string[]
  ready: ProjectTask[]
  blocked: ProjectTask[]
}

function parseIssue(value: unknown): ProjectIssue | null {
  const found = (value ?? {}) as Record<string, unknown>
  if (typeof found.number !== "number") return null
  return {
    repo: str(found.repo),
    number: found.number,
    title: str(found.title),
    url: str(found.url) || null,
  }
}

function parseTask(value: unknown): ProjectTask | null {
  // The task's own fields are the issue's: a field added to one is read for both.
  const issue = parseIssue(value)
  if (!issue) return null
  const found = (value ?? {}) as Record<string, unknown>
  const assignees = found.assignees
  const blockers = found.blockers
  return {
    ...issue,
    assignees: Array.isArray(assignees)
      ? assignees.filter((login): login is string => typeof login === "string")
      : [],
    blockers: Array.isArray(blockers)
      ? blockers.map(parseIssue).filter((blocker): blocker is ProjectIssue => blocker !== null)
      : [],
  }
}

function parseTasks(value: unknown): ProjectTask[] {
  return Array.isArray(value)
    ? value.map(parseTask).filter((task): task is ProjectTask => task !== null)
    : []
}

/** A project's tasks, read from its repositories' GitHub issues through the Gots plugin. */
export async function getProjectTasks(
  config: HermesConfig,
  projectId: string,
  signal?: AbortSignal,
): Promise<ProjectTasks> {
  const response = await request(projectPath(config, projectId, "tasks"), {
    headers: headers(config),
    signal,
  })
  const body = (await response.json()) as Record<string, unknown> | null
  // A 200 that carries no list isn't an empty frontier: saying nothing is ready would be a lie
  // about a read that never happened.
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HermesError("Hermes answered without a task list.")
  }
  const repos = body.repos
  return {
    repos: Array.isArray(repos)
      ? repos.filter((repo): repo is string => typeof repo === "string")
      : [],
    ready: parseTasks(body.ready),
    blocked: parseTasks(body.blocked),
  }
}

/**
 * A task AFK holds: the issue, and why nothing is working it. One session a hold, so a project up to
 * its pick count holds several (ADR 0025). Needs plugin 0.80, which made the project's read answer a
 * list.
 */
export interface AfkHold extends ProjectIssue {
  /** Why nothing is working it, when something stopped; null while its session runs. */
  stalled: string | null
}

/**
 * A bot's own AFK numbers — the ones that span its projects rather than sitting on one of them
 * (ADR 0042). Both are read tolerantly: a host from before the route answers none, which is nothing
 * known rather than a failure to read. The bot-level route answers these two alone, and a project's
 * own read answers them too, so one read draws the whole AFK sheet — `ProjectAfk` is these two plus
 * everything that belongs to a project.
 */
export interface BotAfk {
  /** How many tasks it may hold across its projects, 1–10; null where the host answers none. */
  pickBudget: number | null
  /**
   * The share of its account already used at which the bot stops picking tasks up, 50–100; null is
   * Off, which is what a bot that never set one answers (ADR 0026).
   */
  usageThreshold: number | null
  /**
   * How many tasks it holds right now, every project's holds including the stalled ones; null where
   * the host answers no count. The AFK sheet draws it against `pickBudget` — the usage those numbers
   * are about. The bot editor's Coding tab sets the budget and draws the budget alone: what a bot
   * holds is about the runs in flight, not the number being chosen there.
   */
  holdsHeld: number | null
}

/**
 * A project's AFK switch: whether it is left to work its own tasks, and why it can't be. The
 * setting is the host's, so it is the same on every device the project is opened from. Needs
 * plugin 0.50, 0.51 for the task it holds and the last refusal, and 0.60 for the Prompt its runs
 * are told.
 */
export interface ProjectAfk extends BotAfk {
  on: boolean
  /** What stops the project being left to work, when something does; null when it can be. */
  reason: string | null
  /** The task AFK has claimed and is working, while it holds one. */
  task: ProjectIssue | null
  /**
   * Every task the project's switch holds, oldest first — one session each, up to its pick count,
   * with why nothing is working it. Null for a host from before picks, which holds at most the one
   * `task` above; the sheet draws a single Working row from it then.
   */
  holds: AfkHold[] | null
  /** How many tasks it may hold at once, 1–5; null where the host answers no pick count. */
  pickCount: number | null
  /** Why GitHub last refused the sweep. The switch stays on, so this is not `reason`. */
  refusal: string | null
  /**
   * How the project's work is carried out, told to every run it starts: the project's own words,
   * or the bot's default method where it has written none. Empty is that default again, which is
   * why the host answers the default rather than nothing.
   */
  prompt: string
  /**
   * The account library's entry this Prompt was copied from, where it was one — the row tells a
   * copy whose entry has moved on from an original by comparing the two. Null where the host
   * answers none (a plugin from before picks) and where the words are the user's own: a hand edit
   * clears it on the host, so the row never calls them a stale copy (ADR 0043).
   */
  promptId: string | null
}

function parseHold(value: unknown): AfkHold | null {
  const issue = parseIssue(value)
  if (!issue) return null
  const found = (value ?? {}) as Record<string, unknown>
  return {
    ...issue,
    stalled: str(found.stalled) || null,
  }
}

function parseHolds(value: unknown): AfkHold[] | null {
  // A plugin from before the pick count answers none, and one that holds nothing answers an empty
  // list: the first reads as the sheet it always drew, the second as nothing to draw.
  if (!Array.isArray(value)) return null
  return value.map(parseHold).filter((hold): hold is AfkHold => hold !== null)
}

function parseWhole(value: unknown): number | null {
  // Absent where the plugin predates the field; a whole number is the host's own rule, so a shape
  // this app can't read is nothing answered rather than a reason to fail the whole read.
  return typeof value === "number" && Number.isInteger(value) ? value : null
}

function parseAfk(body: Record<string, unknown> | null): ProjectAfk {
  // A read that answers without the setting isn't off: showing a switch that says so would be a
  // guess about a project nothing answered for.
  if (!body || typeof body.on !== "boolean") {
    throw new HermesError("Hermes answered without AFK's setting.")
  }
  // A plugin from before the sweep answers neither the task nor the refusal: nothing chosen, not a
  // failure to read the switch.
  return {
    on: body.on,
    reason: str(body.reason) || null,
    task: parseIssue(body.task),
    holds: parseHolds(body.holds),
    pickCount: parseWhole(body.pick_count),
    // And the bot's own numbers, which a project's read answers so one read draws the sheet: the same
    // two fields the bot-level route carries, parsed once (`parseBotAfk`).
    ...parseBotAfk(body),
    refusal: str(body.refusal) || null,
    // A plugin from before the Prompt answers none, which is only read where the host advertises it.
    prompt: str(body.prompt),
    // And one from before the library answers no source: the words stand as the user's own.
    promptId: str(body.prompt_id) || null,
  }
}

function projectPath(config: HermesConfig, projectId: string, route: "tasks" | "afk") {
  return `${pluginRoot(config.baseUrl)}/projects/${encodeURIComponent(projectId)}/${route}`
}

/** A project's AFK switch, read from its host. */
export async function getProjectAfk(
  config: HermesConfig,
  projectId: string,
  signal?: AbortSignal,
): Promise<ProjectAfk> {
  const response = await request(projectPath(config, projectId, "afk"), {
    headers: headers(config),
    signal,
  })
  return parseAfk((await response.json()) as Record<string, unknown> | null)
}

async function writeAfk(
  config: HermesConfig,
  projectId: string,
  body: Record<string, unknown>,
): Promise<ProjectAfk> {
  const response = await request(projectPath(config, projectId, "afk"), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return parseAfk((await response.json()) as Record<string, unknown> | null)
}

/** Turns a project's AFK on or off on its host, answering the setting it now holds. */
export function setProjectAfk(
  config: HermesConfig,
  projectId: string,
  on: boolean,
): Promise<ProjectAfk> {
  return writeAfk(config, projectId, { on })
}

/**
 * A Prompt as it is written: its words, and where they were copied from where they were a library
 * entry's. One shape through the editor, the sheet and the route, so a pick and a hand edit differ
 * in a field rather than in an argument's place — and there is one spelling of "no source", which is
 * the field absent.
 */
export interface PromptWrite {
  text: string
  /**
   * The account library's entry the words were copied from, where they were one: a pick writes the
   * text and its source together, so the row can tell a copy whose entry has moved on. Absent on a
   * hand edit, which the host reads as a plain write and answers by clearing the source the project
   * held — how a hand edit detaches the copy (ADR 0043).
   */
  source?: string
}

/**
 * Writes how a project's AFK work is carried out — its Prompt — on its host, answering the setting
 * it now holds. An empty one is the bot's default again, and the answer carries those words, since
 * that is what the project's next run is told.
 */
export function setProjectAfkPrompt(
  config: HermesConfig,
  projectId: string,
  draft: PromptWrite,
): Promise<ProjectAfk> {
  return writeAfk(config, projectId, {
    prompt: draft.text,
    ...(draft.source && { prompt_id: draft.source }),
  })
}

/**
 * How many tasks a project's switch may hold at once, 1–5, on its host: one write of its own, since
 * a count is a shape the host refuses beside another (afk.py's `write_from`). A count out of range is
 * refused there and nothing is written, so the answer is the count the project still holds.
 */
export function setProjectAfkPickCount(
  config: HermesConfig,
  projectId: string,
  pickCount: number,
): Promise<ProjectAfk> {
  return writeAfk(config, projectId, { pick_count: pickCount })
}

function botAfkPath(config: HermesConfig) {
  return `${pluginRoot(config.baseUrl)}/afk`
}

/**
 * `BotAfk`'s two numbers, off whichever read carried them: the bot-level route answers these alone,
 * and a project's read answers them beside its own fields, so both reads parse them here.
 */
function parseBotAfk(body: Record<string, unknown> | null): BotAfk {
  return {
    pickBudget: parseWhole(body?.pick_budget),
    usageThreshold: parseWhole(body?.usage_threshold),
    holdsHeld: parseWhole(body?.holds_held),
  }
}

/** A bot's own AFK numbers, read from its host: its pick budget, its usage threshold, its holds. */
export async function getBotAfk(config: HermesConfig, signal?: AbortSignal): Promise<BotAfk> {
  const response = await request(botAfkPath(config), { headers: headers(config), signal })
  return parseBotAfk((await response.json()) as Record<string, unknown> | null)
}

/**
 * How many tasks a bot may hold across its projects at once, 1–10, on its host: one write of its own
 * through the bot-level route, since a bot has no project to name. A count out of range is refused
 * there and nothing is written, so the answer is the budget the bot still holds.
 */
export async function setBotAfkPickBudget(
  config: HermesConfig,
  pickBudget: number,
): Promise<BotAfk> {
  return writeBotAfk(config, { pick_budget: pickBudget })
}

/**
 * The share of its account the bot stops picking up at, 50–100, or null for Off: the same
 * bot-level route, naming the threshold alone. Off is a write like any other — the row's own first
 * segment — and a value the host refuses leaves what it already held (ADR 0026).
 */
export async function setBotAfkUsageThreshold(
  config: HermesConfig,
  threshold: number | null,
): Promise<BotAfk> {
  return writeBotAfk(config, { usage_threshold: threshold })
}

async function writeBotAfk(config: HermesConfig, body: Record<string, unknown>): Promise<BotAfk> {
  const response = await request(botAfkPath(config), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return parseBotAfk((await response.json()) as Record<string, unknown> | null)
}

export type LiveRunStatus = "running" | "waiting_for_approval"

/** Why a session waits on the user. */
export type WaitingReason =
  | { kind: "question"; count: number }
  | { kind: "approval"; command?: string }
  | { kind: "plan" }
  /** An AFK session nothing is working: its run failed, or a restart adopted it. Its reason is the
   * host's own words. */
  | { kind: "stalled"; reason: string }

/** What a server's plugin reports of its runs, by Hermes session id. */
export interface LiveRuns {
  /** Sessions with a run in flight. */
  sessions: Record<string, LiveRunStatus>
  /** Each one's run (plugin 0.12). */
  runIds: Record<string, string>
  /** Why a session waits on the user, with its project's name for a project session (0.16). */
  waiting: Record<string, WaitingReason & { project?: string }>
  /** How many subagents each session still runs (0.79). */
  subagents: Record<string, number>
  /** How many finished subagents each session's wake turn is still owed (0.83). */
  waking: Record<string, number>
  /**
   * When each chat's run last really ended, in ms (0.84): the moment the plugin judged the run over
   * — its turn ended and nothing of it still works. The app's unread dot reads it, so an end that
   * landed while the app was closed still counts, and a gap in this answer cannot stand in for one.
   */
  ended: Record<string, number>
}

/** The server's runs in flight and what waits on the user. Needs the Gots plugin. */
export async function getLiveRuns(config: HermesConfig, signal?: AbortSignal): Promise<LiveRuns> {
  const response = await request(`${pluginRoot(config.baseUrl)}/runs/live`, {
    headers: headers(config),
    signal,
  })
  const body = await response.json()
  const object = (value: unknown) =>
    value && typeof value === "object" ? (value as Record<string, unknown>) : {}
  const sessions = Object.fromEntries(
    Object.entries(object(body?.sessions)).filter(
      (entry): entry is [string, LiveRunStatus] =>
        entry[1] === "running" || entry[1] === "waiting_for_approval",
    ),
  )
  const runIds = Object.fromEntries(
    Object.entries(object(body?.run_ids)).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  )
  const waiting: LiveRuns["waiting"] = {}
  for (const [id, value] of Object.entries(object(body?.waiting))) {
    const raw = object(value)
    const project = typeof raw.project === "string" ? raw.project : undefined
    if (raw.kind === "question")
      waiting[id] = {
        kind: "question",
        count: typeof raw.count === "number" ? raw.count : 1,
        project,
      }
    else if (raw.kind === "approval")
      waiting[id] = {
        kind: "approval",
        command: typeof raw.command === "string" ? raw.command : undefined,
        project,
      }
    else if (raw.kind === "plan") waiting[id] = { kind: "plan", project }
    else if (raw.kind === "stalled")
      waiting[id] = {
        kind: "stalled",
        reason: typeof raw.reason === "string" ? raw.reason : "AFK stopped.",
        project,
      }
  }
  const subagents: Record<string, number> = {}
  for (const [id, count] of Object.entries(object(body?.subagents)))
    if (typeof count === "number" && count > 0) subagents[id] = count
  const waking: Record<string, number> = {}
  for (const [id, count] of Object.entries(object(body?.waking)))
    if (typeof count === "number" && count > 0) waking[id] = count
  // An older plugin says nothing here, which reads as no ends — never as a run that never ended.
  const ended: Record<string, number> = {}
  for (const [id, at] of Object.entries(object(body?.ended)))
    if (typeof at === "number" && at > 0) ended[id] = at
  return { sessions, runIds, waiting, subagents, waking, ended }
}

/** Answers the agent's questions. Needs the Gots plugin, which serves the clarify tool on runs. */
export async function respondToClarify(
  config: HermesConfig,
  runId: string,
  reply: { clarifyId: string; answers: ClarifyAnswers; outcome: "submitted" | "cancelled" },
) {
  await request(`${pluginRoot(config.baseUrl)}/runs/${encodeURIComponent(runId)}/clarify`, {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({
      clarify_id: reply.clarifyId,
      answers: reply.answers,
      outcome: reply.outcome,
    }),
  })
}

const runFeatures = new Map<string, Promise<Record<string, unknown> | null>>()

function features(config: HermesConfig) {
  const key = connectionKey(config)
  let pending = runFeatures.get(key)
  if (!pending) {
    pending = request(endpoint(config.baseUrl, "/capabilities"), { headers: headers(config) })
      .then((response) => response.json())
      .then((body) => (body?.features && typeof body.features === "object" ? body.features : {}))
      .catch(() => null)
    runFeatures.set(key, pending)
    // A failed probe (server down, older version) gets another chance on a later turn.
    void pending.then((found) => found || runFeatures.delete(key))
  }
  return pending
}

/** Whether the server takes `/v1/runs`, which keep going when the client drops off. */
export async function supportsRuns(config: HermesConfig) {
  const found = await features(config)
  return Boolean(found?.run_submission && found?.run_events_sse)
}

/** Whether a running turn takes more from the user (`POST /v1/runs/{id}/steer`). */
export async function supportsSteer(config: HermesConfig) {
  return Boolean((await features(config))?.run_steer)
}

export type RunStatus = "completed" | "failed" | "cancelled" | "interrupted"

export interface RunOutcome {
  status: RunStatus
  output?: string
  error?: string
  usage?: TurnUsage
  /** Events were lost on the way, so `output` should replace what streamed. */
  replaceContent?: boolean
  /** What the user steered with that the agent never read: it finished first. */
  pendingSteer?: string
}

const TERMINAL_RUN_STATUSES = new Set<string>(["completed", "failed", "cancelled", "interrupted"])

function runOutcome(payload: any): RunOutcome {
  const usage = payload?.usage
  return {
    status: payload.status,
    output: typeof payload?.output === "string" ? payload.output : undefined,
    error: payload?.error ? String(payload.error) : payload?.turn_exit_reason,
    usage: usage
      ? {
          promptTokens: Number(usage.input_tokens) || 0,
          completionTokens: Number(usage.output_tokens) || 0,
        }
      : undefined,
    pendingSteer:
      typeof payload?.pending_steer === "string" && payload.pending_steer.trim()
        ? payload.pending_steer
        : undefined,
  }
}

/**
 * Sent as a run's `instructions`, which Hermes adds to the system prompt. `todo_list` is a deferred
 * tool by default, so without it the agent rarely keeps the list the chat shows. Fixed, so the
 * prompt cache holds across turns. (Plan mode's own line comes from the plugin's workspace.)
 */
const PLAN_HINT =
  "When a task takes three or more steps, plan it first with the todo_list tool (load it through " +
  "tool search if it isn't loaded yet), keep exactly one item in progress, and update the list as " +
  "each step is done."

interface RunOptions {
  /** With a model picked for the chat; without it no model is sent and the host's model runs. */
  model?: string
  /** The pick's other half. The two go together or not at all, as `pickFields` holds. */
  provider?: string
  messages: ChatMessage[]
  sessionId?: string
  /** The plugin's line for a project session: its worktrees and, in plan mode, the plan's shape. */
  workspaceInstructions?: string
}

/** The `POST /v1/runs` body for a turn. */
export function runRequest(config: HermesConfig, options: RunOptions) {
  // Like X-Hermes-Session-Id, a keyed session holds the history, so only the new message goes.
  const keyed = Boolean(options.sessionId && config.apiKey)
  return {
    // A model that wasn't picked is the name Hermes advertises for the profile, which a profile
    // served at /p/<profile> doesn't recognise as its own ("ops is not a valid model ID"), so the
    // host's model runs when the pick names none.
    ...pickFields(options),
    input: keyed ? options.messages.slice(-1) : options.messages,
    instructions: [PLAN_HINT, options.workspaceInstructions].filter(Boolean).join("\n"),
    ...(keyed ? { session_id: options.sessionId } : {}),
  }
}

/**
 * Starts a turn on `/v1/runs`. Unlike a chat completion, Hermes doesn't interrupt a run when its
 * event stream drops, so a phone that sleeps mid-reply can pick it up again.
 */
export async function startRun(
  config: HermesConfig,
  /** `idempotencyKey` makes a retried POST return the run it already started. */
  options: RunOptions & { idempotencyKey: string },
) {
  // A run's first words are measured from this send, across the POST and the stream that answers it.
  const started = performance.now()
  const response = await request(endpoint(config.baseUrl, "/runs"), {
    method: "POST",
    headers: headers(config, { "Idempotency-Key": options.idempotencyKey }),
    body: JSON.stringify(runRequest(config, options)),
  })
  const body = await response.json()
  if (typeof body?.run_id !== "string") throw new HermesError("Hermes didn't start the run.")
  sent(body.run_id, started)
  return body.run_id as string
}

/**
 * Follows a run's events from after `lastSeq` (Hermes replays what it buffered). Resolves with the
 * outcome, or null when Hermes closes the stream before the run ends (a subscriber that fell behind).
 */
export async function followRun(
  config: HermesConfig,
  runId: string,
  options: { lastSeq: number; signal?: AbortSignal },
  handlers: StreamHandlers & {
    onSeq?: (seq: number) => void
    /** Hermes no longer had every event after `lastSeq`. */
    onTruncated?: () => void
  },
): Promise<RunOutcome | null> {
  // CORS doesn't allow Last-Event-ID, so the cursor goes in the query.
  const query = options.lastSeq >= 0 ? `?last_seq=${options.lastSeq}` : ""
  const response = await request(
    endpoint(config.baseUrl, `/runs/${encodeURIComponent(runId)}/events${query}`),
    { headers: headers(config), signal: options.signal },
  )
  if (!response.body) throw new HermesError("Hermes returned an empty response.")

  // Hermes v2026.9.24 sends no seq: number the calls here, so each gets its own card.
  let calls = 0
  // A stream opened later, by a wake or a reload, starts no wait: only the send's own does.
  const from = sentFrom(runId)
  const firstWords = () => {
    if (from !== undefined) sawWords(response, from)
  }
  for await (const { data } of readSse(response.body, RUN_STREAM_IDLE_MS, () =>
    sawFrame(response),
  )) {
    let payload: any
    try {
      payload = JSON.parse(data)
    } catch {
      continue
    }
    const name = String(payload?.event ?? "")
    switch (name) {
      case "message.delta":
        if (payload.delta) {
          firstWords()
          handlers.onContent?.(String(payload.delta))
        }
        break
      case "message.interim":
        if (payload.text && !payload.already_streamed) {
          firstWords()
          handlers.onContent?.(`${payload.text}\n\n`)
        }
        break
      case "reasoning.available":
        if (payload.text) handlers.onReasoningBlock?.(String(payload.text))
        break
      case "tool.started":
        handlers.onTool?.({
          tool: String(payload.tool ?? "tool"),
          label: payload.preview ? String(payload.preview) : undefined,
          toolCallId: `${runId}:${typeof payload.seq === "number" ? payload.seq : `t${calls++}`}`,
          status: "running",
        })
        break
      case "tool.completed":
        handlers.onTool?.({
          tool: String(payload.tool ?? "tool"),
          status: payload.error ? "failed" : "completed",
          result: payload.preview ? String(payload.preview) : undefined,
        })
        break
      case "approval.request":
        handlers.onApproval?.(payload as ApprovalRequestEvent)
        break
      case "clarify.request":
        handlers.onClarify?.(payload as ClarifyRequestEvent)
        break
      case "clarify.responded":
        handlers.onClarifyResolved?.(payload as ClarifyRespondedEvent)
        break
      case "approval.responded":
        handlers.onApprovalResolved?.(payload as ApprovalRespondedEvent)
        break
      case "replay.truncated":
        handlers.onTruncated?.()
        break
      default:
        if (name.startsWith("run.") && TERMINAL_RUN_STATUSES.has(name.slice(4))) {
          return runOutcome({ ...payload, status: name.slice(4) })
        }
    }
    if (typeof payload?.seq === "number") handlers.onSeq?.(payload.seq)
  }
  return null
}

/**
 * The run's status; `outcome` is set once it has finished, and `clarify` while the agent waits for
 * an answer (the plugin keeps the question on the status, for a client that can't read the events).
 */
export async function getRun(config: HermesConfig, runId: string, signal?: AbortSignal) {
  const response = await request(endpoint(config.baseUrl, `/runs/${encodeURIComponent(runId)}`), {
    headers: headers(config),
    signal,
  })
  const body = await response.json()
  const pending =
    body?.status === "waiting_for_approval" ? promptEntry(body, "approval") : undefined
  const clarify = body?.clarify
  return {
    status: String(body?.status ?? ""),
    /** When the run started, in the host's Unix seconds. */
    createdAt: typeof body?.created_at === "number" ? body.created_at : undefined,
    /** The approval the run is waiting on; Hermes keeps it on the status for clients that can't read the events. */
    approval: pending
      ? ({ ...pending, run_id: String(pending.run_id ?? runId) } as ApprovalRequestEvent)
      : undefined,
    outcome: TERMINAL_RUN_STATUSES.has(body?.status) ? runOutcome(body) : undefined,
    clarify:
      clarify && typeof clarify === "object" && typeof clarify.clarify_id === "string"
        ? (clarify as ClarifyRequestEvent)
        : undefined,
  }
}

/**
 * Hands the running agent more from the user without stopping it. Hermes adds it as a user message
 * after the current tool calls; one sent while the agent writes its last reply comes back on the
 * finished run as `pending_steer`. A run waiting on an approval or question turns it down (409).
 */
export async function steerRun(config: HermesConfig, runId: string, text: string) {
  await request(endpoint(config.baseUrl, `/runs/${encodeURIComponent(runId)}/steer`), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ input: text }),
  })
}

export async function stopRun(config: HermesConfig, runId: string) {
  await request(endpoint(config.baseUrl, `/runs/${encodeURIComponent(runId)}/stop`), {
    method: "POST",
    headers: headers(config),
  })
}

/** Where a bot's dictation log lives on its Gots plugin (`dictations.py`). */
function dictationRoot(config: HermesConfig, entryId?: string) {
  return pluginPath(config, "dictations", ...(entryId ? [entryId] : []))
}

/**
 * One dictation as a host holds it. `at` is when the words were said, on the device's clock; `seenAt`
 * is when that host heard them, on its own — the log's order and its pages read `seenAt`, so a device
 * whose clock is wrong cannot misplace a take or hide one behind a page (ADR 0060).
 */
export interface HostDictation extends Tidied {
  id: string
  text: string
  /** The words as the host heard them, before Cleanup: absent where this host kept none (ADR 0062). */
  heard?: string
  words: number
  ms: number
  at: number
  seenAt: number
}

/** A host's totals, and the fingerprint a device's mirror is reconciled against. */
export interface HostDictationStats extends Totals, Fingerprint {}

/** A number a host sent, or nothing where it sent something else. */
function finite(raw: unknown): number | null {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : null
}

/** What tidied a take, off a row written by either side of the wire (ADR 0074). */
export function tidiedOf(row: {
  level?: unknown
  cleaned?: unknown
  provider?: unknown
  model?: unknown
}): Tidied {
  const named = (value: unknown) => (typeof value === "string" ? value.trim() : "")
  const level = namedLevel(row.level)
  const provider = named(row.provider)
  const model = named(row.model)
  return {
    ...(level ? { level } : {}),
    ...(typeof row.cleaned === "boolean" ? { cleaned: row.cleaned } : {}),
    ...(provider ? { provider } : {}),
    ...(model ? { model } : {}),
  }
}

function dictationRow(value: unknown): HostDictation | null {
  const row = value as Partial<HostDictation> | null
  if (!row || typeof row.id !== "string" || !row.id || typeof row.text !== "string") return null
  const at = finite(row.at) ?? 0
  const heard = heardOf(row.heard)
  return {
    id: row.id,
    text: row.text,
    ...(heard ? { heard } : {}),
    ...tidiedOf(row),
    words: finite(row.words) ?? 0,
    ms: finite(row.ms) ?? 0,
    at,
    // A host too old to stamp its own clock ordered its log by `at`, so that is the clock its pages
    // and totals answer on: reading it as `seenAt` keeps one fingerprint working across both.
    seenAt: finite(row.seenAt) ?? at,
  }
}

function dictationTotals(value: unknown): HostDictationStats {
  const row = value as Partial<HostDictationStats> | null
  return {
    words: finite(row?.words) ?? 0,
    ms: finite(row?.ms) ?? 0,
    count: finite(row?.count) ?? 0,
    newest: finite(row?.newest),
    oldest: finite(row?.oldest),
    clearedAt: finite(row?.clearedAt) ?? 0,
  }
}

/**
 * One page of a bot's dictations, newest first. `before` and `beforeId` are the cursor — the last row
 * the caller already has — and both are given because two takes can share a millisecond, which a
 * bound on the time alone would skip.
 */
export async function getDictations(
  config: HermesConfig,
  before: number | null,
  beforeId: string | null,
  limit: number,
  signal?: AbortSignal,
): Promise<HostDictation[]> {
  const query = new URLSearchParams({ limit: String(limit) })
  if (before != null && beforeId) {
    query.set("before", String(before))
    query.set("before_id", beforeId)
  }
  const response = await request(`${dictationRoot(config)}?${query}`, {
    headers: headers(config),
    signal: signal ?? AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  const body = await response.json()
  const rows: unknown[] = Array.isArray(body?.dictations) ? body.dictations : []
  return rows.map(dictationRow).filter((row): row is HostDictation => row !== null)
}

/** A bot's totals and its fingerprint — one read that serves both the stats card and a reconcile. */
export async function getDictationStats(
  config: HermesConfig,
  signal?: AbortSignal,
): Promise<HostDictationStats> {
  const response = await request(`${dictationRoot(config)}/stats`, {
    headers: headers(config),
    signal: signal ?? AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  return dictationTotals((await response.json())?.stats)
}

/** What a device writes: the row as it knows it, before a host has stamped when it heard it. */
export type DictationWrite = Omit<HostDictation, "seenAt">

/** Writes one dictation; the same id written twice leaves the first where it is. */
export async function postDictation(
  config: HermesConfig,
  entry: DictationWrite,
  signal?: AbortSignal,
): Promise<HostDictation | null> {
  const response = await request(dictationRoot(config), {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify(entry),
    signal: signal ?? AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return dictationRow((await response.json())?.dictation)
}

export async function deleteDictation(
  config: HermesConfig,
  entryId: string,
  signal?: AbortSignal,
): Promise<boolean> {
  const response = await request(dictationRoot(config, entryId), {
    method: "DELETE",
    headers: headers(config),
    signal: signal ?? AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return (await response.json())?.removed === true
}

/** Takes a bot's whole log away and answers with what its totals are now. */
export async function clearDictations(
  config: HermesConfig,
  signal?: AbortSignal,
): Promise<HostDictationStats> {
  const response = await request(dictationRoot(config), {
    method: "DELETE",
    headers: headers(config),
    signal: signal ?? AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  return dictationTotals((await response.json())?.stats)
}

/** One of the files a bot is made of, as its profile reads and writes them. */
export interface ProfileFile {
  /** The id the app names it by: `soul`, `user` or `memory`. */
  id: string
  /** Where it stands under the bot's home, as the host spells it. */
  path: string
  text: string
  /** When it last changed, or null where it has never been written. */
  modified: number | null
}

/**
 * The bot's own files: its soul, who it is for, and what it remembers. One read for all three —
 * `profile-files` in the plugin — so a card and the editor it opens agree about what is on the host.
 */
export async function getProfileFiles(
  config: HermesConfig,
  signal?: AbortSignal,
): Promise<ProfileFile[]> {
  const response = await request(`${pluginRoot(config.baseUrl)}/profile-files`, {
    headers: headers(config),
    signal: signal ?? AbortSignal.timeout(READ_TIMEOUT_MS),
  })
  const body = await response.json()
  const files: unknown = body?.files
  if (!Array.isArray(files)) return []
  return files.filter(
    (one): one is ProfileFile =>
      typeof one?.id === "string" && typeof one?.text === "string" && typeof one?.path === "string",
  )
}

/**
 * Writes one of them whole, answering with all three as they now stand: a file the host refused is
 * thrown with its reason, which is what the editor says above its bar.
 */
export async function writeProfileFile(
  config: HermesConfig,
  id: string,
  text: string,
): Promise<ProfileFile[]> {
  const response = await request(`${pluginRoot(config.baseUrl)}/profile-files`, {
    method: "POST",
    headers: { ...headers(config), "Content-Type": "application/json" },
    body: JSON.stringify({ id, text }),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  const body = await response.json()
  const files: unknown = body?.files
  return Array.isArray(files) ? (files as ProfileFile[]) : []
}

/**
 * Removes one of the bot's files, answering with all three as they now stand: the editor is done
 * with it, and the card that led there reads it as never written.
 */
export async function deleteProfileFile(config: HermesConfig, id: string): Promise<ProfileFile[]> {
  const response = await request(`${pluginRoot(config.baseUrl)}/profile-files/remove`, {
    method: "POST",
    headers: { ...headers(config), "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  })
  const body = await response.json()
  const files: unknown = body?.files
  return Array.isArray(files) ? (files as ProfileFile[]) : []
}

/**
 * Timeout for profile lifecycle writes: covers Hermes's 10s gateway settle wait plus skill seeding
 * and profile directory operations on slow disks.
 */
const PROFILE_WRITE_TIMEOUT_MS = 30_000

export interface HostProfileCreated {
  name: string
  linked?: boolean
  base_url?: string | null
  api_key?: string | null
}

export interface HostProfileRenamed {
  name: string
  display_name?: string
  bot_id?: string | null
  base_url?: string | null
}

export interface HostProfileDeleted {
  name: string
  deleted: boolean
  settlement_pending?: boolean
  retry_command?: string
}

/** Creates a new Hermes profile on the host via `plugin/profiles.py` (`provision_profile`). */
export async function createHostProfile(
  config: HermesConfig,
  input: { name: string; description?: string },
): Promise<HostProfileCreated> {
  const response = await request(`${pluginRoot(config.baseUrl)}/profiles`, {
    method: "POST",
    headers: { ...headers(config), "Content-Type": "application/json" },
    body: JSON.stringify({
      name: input.name,
      ...(input.description?.trim() ? { description: input.description.trim() } : {}),
    }),
    signal: AbortSignal.timeout(PROFILE_WRITE_TIMEOUT_MS),
  })
  return (await response.json()) as HostProfileCreated
}

/** Renames a Hermes profile (or sets `default`'s display name) via `plugin/profiles.py` (`rename_profile`). */
export async function renameHostProfile(
  config: HermesConfig,
  input: { name?: string; newName: string },
): Promise<HostProfileRenamed> {
  const response = await request(`${pluginRoot(config.baseUrl)}/profiles/rename`, {
    method: "POST",
    headers: { ...headers(config), "Content-Type": "application/json" },
    body: JSON.stringify({
      ...(input.name ? { name: input.name } : {}),
      new_name: input.newName,
    }),
    signal: AbortSignal.timeout(PROFILE_WRITE_TIMEOUT_MS),
  })
  return (await response.json()) as HostProfileRenamed
}

/** Deletes a named Hermes profile on the host via `plugin/profiles.py` (`delete_profile`). */
export async function deleteHostProfile(
  config: HermesConfig,
  name: string,
): Promise<HostProfileDeleted> {
  const response = await request(
    `${pluginRoot(config.baseUrl)}/profiles/${encodeURIComponent(name)}`,
    {
      method: "DELETE",
      headers: headers(config),
      signal: AbortSignal.timeout(PROFILE_WRITE_TIMEOUT_MS),
    },
  )
  return (await response.json()) as HostProfileDeleted
}

