import { randomBytes } from "node:crypto"
import { Hono, type Context } from "hono"
import { cardFor } from "../a2a/card.ts"
import { handleA2a } from "../a2a/rpc.ts"
import { a2aProfile, hasToken, readA2a, writeA2a } from "../a2a/store.ts"
import { profileBaseUrl } from "../link/link.ts"
import { InvalidIdError, validateSessionId } from "../model/ids.ts"
import {
  InvalidChatsError,
  InvalidReadsError,
  filterReadsSince,
  isPlainObject,
} from "../model/merge.ts"
import { displayNameTooLong } from "../model/names.ts"
import {
  DEFAULT_KEEPALIVE_MS,
  InvalidRunInputError,
  UnsupportedAttachmentError,
  isTerminalEventName,
  parseRunInput,
} from "../model/runs.ts"
import {
  CLI_VERSION,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_SYNC_DOC_BYTES,
  PLUGIN_PREFIX,
} from "../model/types.ts"
import {
  AttachmentError,
  MAX_ATTACHMENT_BYTES,
  readBoundedBody,
  saveAttachment,
} from "../media/attachments.ts"
import {
  covers,
  fileResponse,
  MediaError,
  mint,
  scopeRoots,
  servableFile,
  signingKey,
  URL_PARAM,
} from "../media/media.ts"
import { ProjectError, type ProjectStore } from "../projects/store.ts"
import { PushError, PushService } from "../push/service.ts"
import {
  decodeSaid,
  SPEAK_MAX_BODY_BYTES,
  SpeakError,
  speak as speakWithVoice,
  TOO_MUCH,
  type SpeakFn,
} from "../speech/tts.ts"
import type { AccessLog } from "./access-log.ts"
import { RoutineError, ScheduleError, type RoutineScheduler } from "../routines/scheduler.ts"
import { sseResponse } from "./sse.ts"
import { cleanQueuedFiles } from "../runs/queue.ts"
import { RunError, type RunSupervisor } from "../runs/supervisor.ts"
import {
  MAX_PROFILE_FILE_BYTES,
  ProfileFileError,
  readProfileFiles,
  removeProfileFile,
  writeProfileFile,
  type ProfileFilePlaces,
} from "../profile/files.ts"
import { claudeConfigDir, listSkills, SkillError, viewSkill } from "../skills/catalog.ts"
import { checkSyncDocName, HostStore, SyncError } from "../store/host-store.ts"
import {
  applyCorsHeaders,
  bearerTokenOf,
  constantTimeEqual,
  errorJson,
  isAllowedHost,
  isAllowedOrigin,
} from "./security.ts"

// `sessions` is the plugin's name for a session's workspace and mode routes, which the app's Code
// needs beside `projects` before it draws the composer that starts a session.
// `attachments` is the upload route a message's files are saved by, and `media`/`media_url` the
// route the Previewer draws a named file from and the mint of its signed address (`media.ts`).
const MEDIA_FEATURES = ["attachments", "media", "media_url"]
const DEFAULT_FEATURES = [
  "sync_host",
  "profiles_list",
  "profiles_rename",
  "chats",
  "read_sync",
  "draft_text",
  "projects",
  "sessions",
  "closes",
  "cron_runs",
  "routine_edit",
  "external_agents",
  ...MEDIA_FEATURES,
  "speak",
]
const SECONDARY_FEATURES = [
  "profiles_rename",
  "chats",
  "read_sync",
  "draft_text",
  "projects",
  "sessions",
  "closes",
  "cron_runs",
  "routine_edit",
  "external_agents",
  ...MEDIA_FEATURES,
  "speak",
]
// Claude Code's skills, read-only: the list and one skill's sheet (the plugin's `skills` and
// `skills_view`). Advertised only where the profile runs Claude Code, which is whose skills they are.
const CLAUDE_SKILL_FEATURES = ["skills", "skills_view"]
// The profile's User and Memory tiles, each a CLAUDE.md (`profile/files.ts`); Claude Code has no Soul.
const CLAUDE_PROFILE_FEATURES = ["profile_files"]

export interface CreateAppOptions {
  store: HostStore
  supervisor?: RunSupervisor
  projectStore?: ProjectStore
  scheduler?: RoutineScheduler
  keepaliveMs?: number
  /** Where each request's method, path, status and time are written for `gots logs`. */
  accessLog?: AccessLog
  /** Claude Code's config folder, whose skills a Claude profile lists; `~/.claude` by default. */
  claudeConfigDir?: string
  /** Where notifications go: browser subscriptions, ntfy and the account's Android relay. */
  push?: PushService
  /**
   * The addresses the bind answers on (a widened `GOTS_SERVE_HOST`), which the `Host` guard admits
   * beside loopback and the linked address; empty for a loopback bind.
   */
  allowedHosts?: readonly string[]
  /** The voice that speaks a reply block; this machine's own OS voice by default. */
  speak?: SpeakFn
}

/** A push route's body: small, and a JSON object. */
const MAX_PUSH_BODY_BYTES = 64 * 1024
/** A rename's body: one name, so nothing more than a name fits. */
const MAX_RENAME_BODY_BYTES = 1024

async function readBoundedJson(c: Context, maxBytes: number): Promise<Record<string, unknown>> {
  const declared = c.req.header("content-length")
  if (declared !== undefined) {
    const parsedLen = Number(declared)
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      throw new SyncError("Document too large", 413)
    }
  }
  const buf = await c.req.arrayBuffer()
  if (buf.byteLength > maxBytes) {
    throw new SyncError("Document too large", 413)
  }
  if (buf.byteLength === 0) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(buf).toString("utf8"))
  } catch {
    throw new SyncError("Invalid JSON", 400)
  }
  if (!isPlainObject(parsed)) {
    throw new SyncError("Body must be a JSON object", 400)
  }
  return parsed
}

function handleSyncError(c: Context, err: unknown): Response {
  if (err instanceof SyncError) {
    return errorJson(c, err.message, err.status, {
      code: err.code,
      syncServer: err.syncServer,
    })
  }
  throw err
}

export function createApp(options: CreateAppOptions): Hono {
  const { store } = options
  const push =
    options.push ??
    new PushService({ home: store.home, readChats: (profile) => store.readChats(profile) })
  const speak = options.speak ?? speakWithVoice
  const app = new Hono()

  // Outermost, so refused and failed requests are logged too. The path alone: query strings,
  // headers and bodies can carry keys, so they never reach the log.
  if (options.accessLog) {
    const accessLog = options.accessLog
    app.use("*", async (c, next) => {
      const started = performance.now()
      await next()
      accessLog.record({
        at: new Date().toISOString(),
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        ms: Math.round(performance.now() - started),
      })
    })
  }

  // Enforce Host (DNS rebinding guard) and CORS on every response, including errors and 404s.
  app.use("*", async (c, next) => {
    const config = await store.readConfig()
    const hostHeader = c.req.header("host")
    if (!isAllowedHost(hostHeader, config?.url, options.allowedHosts)) {
      return errorJson(c, "Host not allowed", 403, { code: "forbidden_host" })
    }

    const originHeader = c.req.header("origin")
    let matchedOrigin: string | undefined
    if (originHeader !== undefined) {
      matchedOrigin = isAllowedOrigin(originHeader, config?.origins ?? [])
      if (!matchedOrigin) {
        return errorJson(c, "Origin not allowed", 403, { code: "forbidden_origin" })
      }
    }

    if (c.req.method === "OPTIONS") {
      const headers = new Headers()
      if (matchedOrigin) applyCorsHeaders(headers, matchedOrigin)
      return new Response(null, { status: 204, headers })
    }

    await next()
    if (matchedOrigin) {
      applyCorsHeaders(c.res.headers, matchedOrigin)
    }
  })

  app.notFound((c) => errorJson(c, "Not found", 404, { code: "not_found" }))
  app.onError((err, c) => {
    console.error("[gots] unhandled error:", err)
    return errorJson(c, "Internal server error", 500, { code: "internal_error" })
  })

  const requireProfileKey = async (
    c: Context,
    profileName: string,
  ): Promise<{ ok: true; profileName: string } | { ok: false; response: Response }> => {
    const config = await store.readConfig()
    const profile = config?.profiles.find((p) => p.name === profileName)
    const token = bearerTokenOf(c.req.header("authorization"))
    const keysFile = await store.readKeys()
    const expected = profile ? keysFile.keys[profileName] : undefined
    if (!profile || !token || !expected || !constantTimeEqual(token, expected)) {
      return {
        ok: false,
        response: errorJson(c, "Invalid or missing API key", 401, { code: "unauthorized" }),
      }
    }
    return { ok: true, profileName }
  }

  // Health (keyless)
  app.get("/health", (c) => c.json({ ok: true, status: "ok", version: CLI_VERSION }))
  app.get("/p/:profile/health", (c) => c.json({ ok: true, status: "ok", version: CLI_VERSION }))

  // A2A agent card (keyless): a peer reads it before it holds a credential, and a profile with no
  // peer token serves none, because the door it describes is not open.
  const serveCard = async (c: Context, profileName: string) => {
    const profile = await store.getProfile(profileName)
    const a2a = await readA2a(store.home)
    if (!profile || !hasToken(a2a, profileName)) {
      return errorJson(
        c,
        `No A2A door is open for ${profileName}. Run \`gots a2a token\` on this machine.`,
        404,
        { code: "a2a_closed" },
      )
    }
    const origin = new URL(c.req.url).origin
    return c.json(
      cardFor({
        profile: profileName,
        displayName: profile.displayName,
        agent: profile.agent,
        origin,
        streaming: true,
        pushNotifications: true,
      }),
    )
  }
  app.get("/.well-known/agent-card.json", (c) => serveCard(c, "default"))
  app.get("/p/:profile/.well-known/agent-card.json", (c) => serveCard(c, c.req.param("profile")))

  // The A2A door's RPC: one endpoint per profile, and the default profile's at the bare path too.
  if (options.supervisor && options.projectStore) {
    const supervisor = options.supervisor
    const projects = options.projectStore
    const doorFor = async (c: Context) => {
      const config = await store.readConfig()
      return {
        home: store.home,
        hostUrl: config?.url ?? new URL(c.req.url).origin,
        supervisor,
        projects,
        hostStore: store,
      }
    }
    app.post("/a2a", async (c) => handleA2a(c, "default", await doorFor(c)))
    app.post("/p/:profile/a2a", async (c) => handleA2a(c, c.req.param("profile"), await doorFor(c)))
  }

  // The app's door to external agents: the list it draws, and the add and remove it asks for. On
  // this host an external agent of kind `a2a` is one of the profile's peers, which its agent calls.
  const externalAgentRow = (name: string, peer: { url: string }) => ({
    id: name,
    name,
    kind: "a2a",
    url: peer.url,
    enabled: true,
  })
  const handleExternalAgents = async (c: Context, profileName: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    if (c.req.method === "GET") {
      const file = await readA2a(store.home)
      const peers = a2aProfile(file, profileName).peers
      return c.json({
        agents: Object.entries(peers).map(([name, peer]) => externalAgentRow(name, peer)),
      })
    }
    let body: Record<string, unknown>
    try {
      body = await readBoundedJson(c, MAX_PUSH_BODY_BYTES)
    } catch {
      return errorJson(c, "An agent is a JSON object.", 400, { code: "invalid_request" })
    }
    const name = typeof body.name === "string" ? body.name.trim() : ""
    const url = typeof body.url === "string" ? body.url.trim() : ""
    const kind = typeof body.kind === "string" ? body.kind : "a2a"
    if (kind !== "a2a") {
      // This host calls A2A agents and nothing else, so it says so rather than storing a lie.
      return errorJson(c, "This host adds agents of kind a2a.", 400, { code: "invalid_kind" })
    }
    if (name === "" || url === "") {
      return errorJson(c, "An agent needs a name and a url.", 400, { code: "invalid_request" })
    }
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return errorJson(c, "An agent's url is a URL.", 400, { code: "invalid_request" })
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return errorJson(c, "An agent's url is http or https.", 400, { code: "invalid_request" })
    }
    const kept = parsed.origin + (parsed.pathname === "/" ? "" : parsed.pathname)
    await writeA2a(store.home, (file) => {
      const held = a2aProfile(file, profileName)
      file.profiles[profileName] = {
        ...held,
        peers: { ...held.peers, [name]: { url: kept, token: null, addedAt: Date.now() } },
      }
    })
    return c.json({ agent: externalAgentRow(name, { url: kept }) })
  }
  const handleExternalAgentDelete = async (c: Context, profileName: string, id: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const file = await readA2a(store.home)
    if (!a2aProfile(file, profileName).peers[id]) {
      return errorJson(c, "No agent of that id.", 404, { code: "not_found" })
    }
    await writeA2a(store.home, (next) => {
      const held = a2aProfile(next, profileName)
      const peers = { ...held.peers }
      delete peers[id]
      next.profiles[profileName] = { ...held, peers }
    })
    return c.json({ ok: true })
  }
  app.get(`${PLUGIN_PREFIX}/external-agents`, (c) => handleExternalAgents(c, "default"))
  app.post(`${PLUGIN_PREFIX}/external-agents`, (c) => handleExternalAgents(c, "default"))
  app.delete(`${PLUGIN_PREFIX}/external-agents/:id`, (c) =>
    handleExternalAgentDelete(c, "default", c.req.param("id")),
  )
  app.get(`${PLUGIN_PREFIX}/p/:profile/external-agents`, (c) =>
    handleExternalAgents(c, c.req.param("profile")),
  )
  app.post(`${PLUGIN_PREFIX}/p/:profile/external-agents`, (c) =>
    handleExternalAgents(c, c.req.param("profile")),
  )
  app.delete(`${PLUGIN_PREFIX}/p/:profile/external-agents/:id`, (c) =>
    handleExternalAgentDelete(c, c.req.param("profile"), c.req.param("id")),
  )

  // Info
  const handleInfo = async (c: Context, profileName: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const profile = await store.getProfile(profileName)
    if (!profile) return errorJson(c, "Profile not found", 404, { code: "not_found" })
    const isDefault = profileName === "default"
    return c.json({
      name: "gots",
      version: CLI_VERSION,
      profile: profile.name,
      display_name: profile.displayName,
      runtime: profile.agent,
      features: [
        ...(isDefault ? DEFAULT_FEATURES : SECONDARY_FEATURES),
        ...(profile.agent === "claude"
          ? [...CLAUDE_SKILL_FEATURES, ...CLAUDE_PROFILE_FEATURES]
          : []),
        ...(await push.features(profileName)),
      ],
    })
  }
  app.get(`${PLUGIN_PREFIX}/info`, (c) => handleInfo(c, "default"))
  app.get(`${PLUGIN_PREFIX}/p/:profile/info`, (c) => handleInfo(c, c.req.param("profile")))

  // Read-aloud: one reply block's words as `text/plain`, answered with the local voice's sound.
  const handleSpeak = async (c: Context, profileName: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    let data: Uint8Array
    try {
      data = await readBoundedBody(c.req.raw, SPEAK_MAX_BODY_BYTES)
    } catch (err) {
      if (err instanceof AttachmentError) return errorJson(c, TOO_MUCH, 413, { code: "too_much" })
      throw err
    }
    try {
      const { audio, type } = await speak(decodeSaid(data))
      return new Response(Buffer.from(audio), {
        status: 200,
        headers: { "Content-Type": type, "Content-Length": String(audio.byteLength) },
      })
    } catch (err) {
      if (err instanceof SpeakError) {
        return errorJson(c, err.message, err.status, { code: err.code })
      }
      throw err
    }
  }
  app.post(`${PLUGIN_PREFIX}/speak`, (c) => handleSpeak(c, "default"))
  app.post(`${PLUGIN_PREFIX}/p/:profile/speak`, (c) => handleSpeak(c, c.req.param("profile")))

  // Skills: Claude Code's, in the plugin's envelope (`object` names the kind, `data` holds it).
  const skillsDir = options.claudeConfigDir ?? claudeConfigDir()
  const requireClaudeProfile = async (
    c: Context,
    profileName: string,
    missing = "This bot's agent has no skills to list.",
  ) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const profile = await store.getProfile(profileName)
    if (!profile) return errorJson(c, "Profile not found", 404, { code: "not_found" })
    if (profile.agent !== "claude") {
      return errorJson(c, missing, 501, {
        code: "unsupported",
      })
    }
    return undefined
  }
  const handleListSkills = async (c: Context, profileName: string) => {
    const denied = await requireClaudeProfile(c, profileName)
    if (denied) return denied
    return c.json({ object: "list", data: await listSkills(skillsDir) })
  }
  const handleViewSkill = async (c: Context, profileName: string, name: string) => {
    const denied = await requireClaudeProfile(c, profileName)
    if (denied) return denied
    try {
      return c.json({ object: "skill", data: await viewSkill(skillsDir, name) })
    } catch (err) {
      if (err instanceof SkillError) {
        return errorJson(c, err.message, err.status, { code: err.code })
      }
      throw err
    }
  }
  // Notifications (the plugin's `push`, `push_ntfy` and `account` routes): what a device hands
  // this host so a reply or a wait reaches it while the app is closed (`push/service.ts`).
  const pushRoute =
    (
      handler: (
        c: Context,
        profileName: string,
        body: Record<string, unknown>,
      ) => Promise<Response>,
      read = true,
    ) =>
    async (c: Context, profileName: string) => {
      const auth = await requireProfileKey(c, profileName)
      if (!auth.ok) return auth.response
      try {
        const body = read ? await readBoundedJson(c, MAX_PUSH_BODY_BYTES) : {}
        return await handler(c, profileName, body)
      } catch (err) {
        if (err instanceof PushError)
          return errorJson(c, err.message, 400, { code: "invalid_request" })
        return handleSyncError(c, err)
      }
    }
  const pushRoutes: [
    "get" | "post" | "delete",
    string,
    (c: Context, profileName: string) => Promise<Response>,
  ][] = [
    [
      "post",
      "/push",
      pushRoute(async (c, profileName, body) => {
        await push.subscribe(profileName, body)
        return c.json({ object: "gots.push", subscribed: true })
      }),
    ],
    [
      "post",
      "/push/remove",
      pushRoute(async (c, profileName, body) => {
        if (typeof body.endpoint !== "string" || !body.endpoint) {
          throw new PushError("Missing endpoint")
        }
        await push.unsubscribe(profileName, body.endpoint)
        return c.json({ object: "gots.push", subscribed: false })
      }),
    ],
    [
      "post",
      "/push/mute",
      pushRoute(async (c, profileName, body) =>
        c.json({ object: "gots.push", ...(await push.setMute(profileName, body)) }),
      ),
    ],
    [
      "post",
      "/push/dismiss",
      pushRoute(async (c, profileName, body) =>
        c.json({ object: "gots.push", ...(await push.dismiss(profileName, body)) }),
      ),
    ],
    [
      "get",
      "/push/ntfy",
      pushRoute(
        async (c, profileName) =>
          c.json(await push.readNtfy(profileName, c.req.query("device") || undefined)),
        false,
      ),
    ],
    [
      "post",
      "/push/ntfy",
      pushRoute(async (c, profileName, body) => c.json(await push.writeNtfy(profileName, body))),
    ],
    [
      "post",
      "/push/ntfy/remove",
      pushRoute(async (c, profileName, body) => {
        const device = body.device
        if (device !== undefined && device !== null && typeof device !== "string") {
          throw new PushError("Not a device")
        }
        return c.json(await push.removeNtfy(profileName, device || undefined))
      }),
    ],
    [
      "get",
      "/account",
      pushRoute(async (c, profileName) => {
        const state = await push.readAccount(profileName)
        return c.json({
          object: "gots.account",
          linked: Boolean(state),
          hostId: state?.hostId ?? null,
          site: state?.site ?? null,
          ...(state?.profile ? { profile: state.profile } : {}),
        })
      }, false),
    ],
    [
      "post",
      "/account",
      pushRoute(async (c, profileName, body) => {
        const state = await push.writeAccount(profileName, body)
        return c.json({
          object: "gots.account",
          linked: true,
          hostId: state.hostId,
          site: state.site,
          ...(state.profile ? { profile: state.profile } : {}),
        })
      }),
    ],
    [
      "delete",
      "/account",
      pushRoute(async (c, profileName) => {
        await push.clearAccount(profileName)
        return c.json({ object: "gots.account", linked: false })
      }, false),
    ],
  ]
  for (const [method, route, handler] of pushRoutes) {
    app[method](`${PLUGIN_PREFIX}${route}`, (c) => handler(c, "default"))
    app[method](`${PLUGIN_PREFIX}/p/:profile${route}`, (c) => handler(c, c.req.param("profile")))
  }

  app.get(`${PLUGIN_PREFIX}/skills`, (c) => handleListSkills(c, "default"))
  app.get(`${PLUGIN_PREFIX}/p/:profile/skills`, (c) => handleListSkills(c, c.req.param("profile")))
  app.get(`${PLUGIN_PREFIX}/skills/:name`, (c) =>
    handleViewSkill(c, "default", c.req.param("name")),
  )
  app.get(`${PLUGIN_PREFIX}/p/:profile/skills/:name`, (c) =>
    handleViewSkill(c, c.req.param("profile"), c.req.param("name")),
  )

  // The profile's files: its User and Memory tiles, each a CLAUDE.md (plugin route)
  const NO_FILES = "This bot's agent keeps no files here."
  const placesOf = (profileName: string): ProfileFilePlaces => ({
    home: store.home,
    profile: profileName,
    claudeDir: skillsDir,
  })
  const answerFiles = async (c: Context, work: () => Promise<unknown>) => {
    try {
      return c.json({ object: "gots.profile-files", files: await work() })
    } catch (err) {
      if (err instanceof ProfileFileError) return errorJson(c, err.message, err.status)
      if (err instanceof SyncError) return handleSyncError(c, err)
      throw err
    }
  }
  const handleReadFiles = async (c: Context, profileName: string) => {
    const denied = await requireClaudeProfile(c, profileName, NO_FILES)
    if (denied) return denied
    return answerFiles(c, () => readProfileFiles(placesOf(profileName)))
  }
  const handleWriteFile = async (c: Context, profileName: string) => {
    const denied = await requireClaudeProfile(c, profileName, NO_FILES)
    if (denied) return denied
    return answerFiles(c, async () => {
      const body = await readBoundedJson(c, MAX_PROFILE_FILE_BYTES * 2 + 1024)
      return writeProfileFile(placesOf(profileName), body.id, body.text)
    })
  }
  const handleRemoveFile = async (c: Context, profileName: string) => {
    const denied = await requireClaudeProfile(c, profileName, NO_FILES)
    if (denied) return denied
    return answerFiles(c, async () => {
      const body = await readBoundedJson(c, 4096)
      return removeProfileFile(placesOf(profileName), body.id)
    })
  }
  app.get(`${PLUGIN_PREFIX}/profile-files`, (c) => handleReadFiles(c, "default"))
  app.get(`${PLUGIN_PREFIX}/p/:profile/profile-files`, (c) =>
    handleReadFiles(c, c.req.param("profile")),
  )
  app.post(`${PLUGIN_PREFIX}/profile-files`, (c) => handleWriteFile(c, "default"))
  app.post(`${PLUGIN_PREFIX}/p/:profile/profile-files`, (c) =>
    handleWriteFile(c, c.req.param("profile")),
  )
  app.post(`${PLUGIN_PREFIX}/profile-files/remove`, (c) => handleRemoveFile(c, "default"))
  app.post(`${PLUGIN_PREFIX}/p/:profile/profile-files/remove`, (c) =>
    handleRemoveFile(c, c.req.param("profile")),
  )

  // Profiles listing (default profile only)
  app.get(`${PLUGIN_PREFIX}/profiles`, async (c) => {
    const auth = await requireProfileKey(c, "default")
    if (!auth.ok) return auth.response
    const config = await store.readConfig()
    if (!config) return c.json({ object: "gots.profiles", profiles: [] })
    const keysFile = await store.readKeys()
    const rows = config.profiles.map((p) => ({
      name: p.name,
      display_name: p.displayName,
      runtime: p.agent,
      base_url: profileBaseUrl(config.url, p.name),
      api_key: keysFile.keys[p.name] ?? "",
      previous_names: p.previousNames,
    }))
    return c.json({ object: "gots.profiles", profiles: rows })
  })
  app.get(`${PLUGIN_PREFIX}/p/:profile/profiles`, async (c) => {
    const auth = await requireProfileKey(c, c.req.param("profile"))
    if (!auth.ok) return auth.response
    return errorJson(c, "Only the default profile lists this host's profiles.", 403, {
      code: "not_default_profile",
    })
  })

  // What a bot is called: the plugin's `profiles/rename`, answered the way the plugin answers it, so
  // the app's own rename writes here too. Only the display name is written, because a profile's own
  // name is its address and the home its sessions and keys live in (ADR 0348). A bot renames itself:
  // the root route names its profile in the body, a bot's own page is the profile it serves.
  const handleRenameProfile = async (c: Context, page?: string) => {
    const auth = await requireProfileKey(c, page ?? "default")
    if (!auth.ok) return auth.response
    let body: Record<string, unknown>
    try {
      body = await readBoundedJson(c, MAX_RENAME_BODY_BYTES)
    } catch (err) {
      if (err instanceof SyncError) return handleSyncError(c, err)
      throw err
    }
    const asked = typeof body.name === "string" ? body.name.trim() : ""
    if (page && asked && asked !== page) {
      return errorJson(c, "A bot renames itself, not another bot.", 403, {
        code: "not_this_profile",
      })
    }
    const target = page ?? (asked || "default")
    const name = typeof body.new_name === "string" ? body.new_name.trim() : ""
    if (!name) return errorJson(c, "New name cannot be empty.", 400, { code: "invalid_name" })
    if (displayNameTooLong(name)) {
      return errorJson(c, `A name is at most ${MAX_DISPLAY_NAME_LENGTH} characters.`, 400, {
        code: "invalid_name",
      })
    }
    const named = await store.setDisplayName(target, name)
    if (!named) return errorJson(c, "Profile not found", 404, { code: "profile_not_found" })
    const config = await store.readConfig()
    return c.json({
      object: "gots.profile",
      name: named.name,
      display_name: named.displayName,
      ...(config ? { base_url: profileBaseUrl(config.url, named.name) } : {}),
    })
  }
  app.post(`${PLUGIN_PREFIX}/profiles/rename`, (c) => handleRenameProfile(c))
  app.post(`${PLUGIN_PREFIX}/p/:profile/profiles/rename`, (c) =>
    handleRenameProfile(c, c.req.param("profile")),
  )

  // Named profiles may never access sync (including keyless /sync/members).
  const refuseNamedSync = (c: Context) =>
    errorJson(c, "Sync serves the default profile only.", 403, { code: "forbidden" })
  app.all(`${PLUGIN_PREFIX}/p/:profile/sync/*`, refuseNamedSync)
  app.all(`${PLUGIN_PREFIX}/p/:profile/sync`, refuseNamedSync)

  // Sync group
  app.get(`${PLUGIN_PREFIX}/sync/group`, async (c) => {
    const auth = await requireProfileKey(c, "default")
    if (!auth.ok) return auth.response
    return c.json(await store.getSyncGroup())
  })
  app.post(`${PLUGIN_PREFIX}/sync/group`, async (c) => {
    const auth = await requireProfileKey(c, "default")
    if (!auth.ok) return auth.response
    try {
      return c.json(await store.mintSyncGroup())
    } catch (err) {
      return handleSyncError(c, err)
    }
  })
  app.post(`${PLUGIN_PREFIX}/sync/group/join`, async (c) => {
    const auth = await requireProfileKey(c, "default")
    if (!auth.ok) return auth.response
    try {
      const body = await readBoundedJson(c, MAX_SYNC_DOC_BYTES)
      return c.json(await store.joinSyncGroup(body.group, body.syncServer, body.address))
    } catch (err) {
      return handleSyncError(c, err)
    }
  })
  // Keyless: the unguessable group id is the join credential.
  app.post(`${PLUGIN_PREFIX}/sync/members`, async (c) => {
    try {
      const body = await readBoundedJson(c, MAX_SYNC_DOC_BYTES)
      const members = await store.recordMember(body.group, body.hostId, body.name, body.address)
      return c.json({ members })
    } catch (err) {
      return handleSyncError(c, err)
    }
  })

  // Sync documents
  app.get(`${PLUGIN_PREFIX}/sync/docs/:name`, async (c) => {
    const auth = await requireProfileKey(c, "default")
    if (!auth.ok) return auth.response
    try {
      const found = await store.readSyncDoc(c.req.param("name"))
      if (!found) return errorJson(c, "Not found", 404)
      return c.json(found)
    } catch (err) {
      return handleSyncError(c, err)
    }
  })

  const handleWriteSyncDoc = async (c: Context) => {
    const auth = await requireProfileKey(c, "default")
    if (!auth.ok) return auth.response
    try {
      const name = checkSyncDocName(c.req.param("name") ?? "")
      const body = await readBoundedJson(c, MAX_SYNC_DOC_BYTES)
      if (
        "etag" in body &&
        body.etag !== undefined &&
        body.etag !== null &&
        typeof body.etag !== "string"
      ) {
        throw new SyncError("Invalid etag", 400)
      }
      const etag = typeof body.etag === "string" && body.etag ? body.etag : undefined
      return c.json(await store.writeSyncDoc(name, body.data, etag))
    } catch (err) {
      return handleSyncError(c, err)
    }
  }
  app.post(`${PLUGIN_PREFIX}/sync/docs/:name`, handleWriteSyncDoc)
  app.put(`${PLUGIN_PREFIX}/sync/docs/:name`, handleWriteSyncDoc)

  app.delete(`${PLUGIN_PREFIX}/sync/docs/:name`, async (c) => {
    const auth = await requireProfileKey(c, "default")
    if (!auth.ok) return auth.response
    try {
      await store.deleteSyncDoc(c.req.param("name"))
      return c.body(null, 204)
    } catch (err) {
      return handleSyncError(c, err)
    }
  })

  // Chats
  const handleGetChats = async (c: Context, profileName: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const chats = await store.readChats(profileName)
    return c.json({ object: "gots.chats", chats })
  }
  const handleMergeChats = async (c: Context, profileName: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    let body: Record<string, unknown>
    try {
      body = await readBoundedJson(c, 4 * MAX_SYNC_DOC_BYTES)
    } catch (err) {
      return handleSyncError(c, err)
    }
    try {
      const chats = await store.mergeProfileChats(profileName, body.chats)
      return c.json({ object: "gots.chats", chats })
    } catch (err) {
      if (err instanceof InvalidChatsError) {
        return errorJson(c, err.message, 400)
      }
      throw err
    }
  }
  app.get(`${PLUGIN_PREFIX}/chats`, (c) => handleGetChats(c, "default"))
  app.post(`${PLUGIN_PREFIX}/chats`, (c) => handleMergeChats(c, "default"))
  app.get(`${PLUGIN_PREFIX}/p/:profile/chats`, (c) => handleGetChats(c, c.req.param("profile")))
  app.post(`${PLUGIN_PREFIX}/p/:profile/chats`, (c) => handleMergeChats(c, c.req.param("profile")))

  // Reads
  const handleGetReads = async (c: Context, profileName: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sinceRaw = c.req.query("since")
    let since: number | undefined
    if (sinceRaw !== undefined) {
      if (!/^-?\d+$/.test(sinceRaw)) {
        return errorJson(c, "since must be a moment", 400)
      }
      since = Number(sinceRaw)
    }
    const reads = filterReadsSince(await store.readReads(profileName), since)
    return c.json({ object: "gots.reads", reads })
  }
  const handleMergeReads = async (c: Context, profileName: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    let body: Record<string, unknown>
    try {
      body = await readBoundedJson(c, MAX_SYNC_DOC_BYTES)
    } catch (err) {
      return handleSyncError(c, err)
    }
    try {
      const reads = await store.mergeProfileReads(profileName, body.reads)
      return c.json({ object: "gots.reads", reads })
    } catch (err) {
      if (err instanceof InvalidReadsError) {
        return errorJson(c, err.message, 400)
      }
      throw err
    }
  }
  app.get(`${PLUGIN_PREFIX}/reads`, (c) => handleGetReads(c, "default"))
  app.post(`${PLUGIN_PREFIX}/reads`, (c) => handleMergeReads(c, "default"))
  app.get(`${PLUGIN_PREFIX}/p/:profile/reads`, (c) => handleGetReads(c, c.req.param("profile")))
  app.post(`${PLUGIN_PREFIX}/p/:profile/reads`, (c) => handleMergeReads(c, c.req.param("profile")))

  const supervisor = options.supervisor
  const projectStore = options.projectStore
  const scheduler = options.scheduler
  const keepaliveMs = options.keepaliveMs ?? DEFAULT_KEEPALIVE_MS

  const handleRunError = (c: Context, err: unknown): Response => {
    if (err instanceof RunError) {
      return errorJson(c, err.message, err.status, { code: err.code })
    }
    if (err instanceof ProjectError) {
      return errorJson(c, err.message, err.status, { code: err.code })
    }
    if (err instanceof RoutineError || err instanceof ScheduleError) {
      return errorJson(c, err.message, err.status, { code: err.code })
    }
    if (err instanceof UnsupportedAttachmentError) {
      return errorJson(c, err.message, 400, { code: "unsupported_attachments" })
    }
    if (err instanceof InvalidRunInputError || err instanceof InvalidIdError) {
      return errorJson(c, err.message, 400, { code: "invalid_request" })
    }
    if (err instanceof SyncError) {
      return errorJson(c, err.message, err.status, { code: err.code })
    }
    throw err
  }

  const requireSupervisor = (c: Context): RunSupervisor | Response => {
    if (!supervisor) {
      return errorJson(c, "Runs are not enabled on this server.", 503, {
        code: "runs_unavailable",
      })
    }
    return supervisor
  }

  const requireProjectStore = (c: Context): ProjectStore | Response => {
    if (!projectStore) {
      return errorJson(c, "Projects are not enabled on this server.", 503, {
        code: "projects_unavailable",
      })
    }
    return projectStore
  }

  const requireScheduler = (c: Context): RoutineScheduler | Response => {
    if (!scheduler) {
      return errorJson(c, "Routines are not enabled on this server.", 503, {
        code: "routines_unavailable",
      })
    }
    return scheduler
  }

  // Capabilities
  const handleCapabilities = async (c: Context, profileName: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    return c.json({
      object: "hermes.capabilities",
      features: {
        run_submission: Boolean(supervisor),
        run_events_sse: Boolean(supervisor),
        run_stop: Boolean(supervisor),
        run_steer: Boolean(supervisor),
        model_options: false,
        chat_completions: false,
        chat_completions_streaming: false,
      },
    })
  }
  app.get("/v1/capabilities", (c) => handleCapabilities(c, "default"))
  app.get("/p/:profile/v1/capabilities", (c) => handleCapabilities(c, c.req.param("profile")))

  // Runs
  const handleStartRun = async (c: Context, profileName: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sup = requireSupervisor(c)
    if (sup instanceof Response) return sup
    try {
      const body = await readBoundedJson(c, MAX_SYNC_DOC_BYTES)
      const prompt = parseRunInput(body)
      const sessionId =
        body.session_id !== undefined && body.session_id !== null && body.session_id !== ""
          ? validateSessionId(body.session_id)
          : `gots-${randomBytes(8).toString("hex")}`
      const idempotencyKey = c.req.header("idempotency-key")?.trim() || undefined
      const model =
        typeof body.model === "string" && body.model.trim() ? body.model.trim() : undefined
      const result = await sup.startRun({
        profile: profileName,
        sessionId,
        prompt,
        idempotencyKey,
        model,
      })
      return c.json(result)
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  app.post("/v1/runs", (c) => handleStartRun(c, "default"))
  app.post("/p/:profile/v1/runs", (c) => handleStartRun(c, c.req.param("profile")))

  const handleGetRun = async (c: Context, profileName: string, runId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sup = requireSupervisor(c)
    if (sup instanceof Response) return sup
    try {
      validateSessionId(runId)
      return c.json(await sup.getRunState(profileName, runId))
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  app.get("/v1/runs/:id", (c) => handleGetRun(c, "default", c.req.param("id")))
  app.get("/p/:profile/v1/runs/:id", (c) =>
    handleGetRun(c, c.req.param("profile"), c.req.param("id")),
  )

  const handleRunEvents = async (c: Context, profileName: string, runId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sup = requireSupervisor(c)
    if (sup instanceof Response) return sup
    const lastSeqRaw = c.req.query("last_seq")
    let lastSeq = -1
    if (lastSeqRaw !== undefined && lastSeqRaw !== "") {
      if (!/^-?\d+$/.test(lastSeqRaw)) {
        return errorJson(c, "last_seq must be an integer", 400, { code: "invalid_request" })
      }
      lastSeq = Number(lastSeqRaw)
    }
    let opened: Awaited<ReturnType<RunSupervisor["openEventStream"]>>
    try {
      validateSessionId(runId)
      opened = await sup.openEventStream(profileName, runId, lastSeq)
    } catch (err) {
      return handleRunError(c, err)
    }

    return sseResponse(c.req.raw, opened, {
      format: (ev) => `id: ${ev.seq}\nevent: ${ev.event}\ndata: ${JSON.stringify(ev)}\n\n`,
      keepaliveMs,
      doneOn: (ev) => isTerminalEventName(ev.event),
      close: () => opened.close(),
    })
  }
  app.get("/v1/runs/:id/events", (c) => handleRunEvents(c, "default", c.req.param("id")))
  app.get("/p/:profile/v1/runs/:id/events", (c) =>
    handleRunEvents(c, c.req.param("profile"), c.req.param("id")),
  )

  const handleStopRun = async (c: Context, profileName: string, runId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sup = requireSupervisor(c)
    if (sup instanceof Response) return sup
    try {
      validateSessionId(runId)
      return c.json(await sup.stopRun(profileName, runId))
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  app.post("/v1/runs/:id/stop", (c) => handleStopRun(c, "default", c.req.param("id")))
  app.post("/p/:profile/v1/runs/:id/stop", (c) =>
    handleStopRun(c, c.req.param("profile"), c.req.param("id")),
  )

  const handleApproval = async (c: Context, profileName: string, runId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sup = requireSupervisor(c)
    if (sup instanceof Response) return sup
    try {
      validateSessionId(runId)
      const body = await readBoundedJson(c, MAX_SYNC_DOC_BYTES)
      await sup.answerApproval(profileName, runId, body)
      return c.json({ ok: true })
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  app.post("/v1/runs/:id/approval", (c) => handleApproval(c, "default", c.req.param("id")))
  app.post("/p/:profile/v1/runs/:id/approval", (c) =>
    handleApproval(c, c.req.param("profile"), c.req.param("id")),
  )

  const handleClarify = async (c: Context, profileName: string, runId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sup = requireSupervisor(c)
    if (sup instanceof Response) return sup
    try {
      validateSessionId(runId)
      const body = await readBoundedJson(c, MAX_SYNC_DOC_BYTES)
      await sup.answerClarify(profileName, runId, body)
      return c.json({ ok: true })
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  app.post("/v1/runs/:id/clarify", (c) => handleClarify(c, "default", c.req.param("id")))
  app.post("/p/:profile/v1/runs/:id/clarify", (c) =>
    handleClarify(c, c.req.param("profile"), c.req.param("id")),
  )

  // Sessions and transcripts
  const handleGetSession = async (c: Context, profileName: string, sessionId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sup = requireSupervisor(c)
    if (sup instanceof Response) return sup
    try {
      validateSessionId(sessionId)
      const meta = await sup.getSession(profileName, sessionId)
      return c.json({
        object: "hermes.session",
        session: {
          id: meta.sessionId,
          source: "api_server",
          title: meta.title ?? "",
        },
      })
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  app.get("/api/sessions/:id", (c) => handleGetSession(c, "default", c.req.param("id")))
  app.get("/p/:profile/api/sessions/:id", (c) =>
    handleGetSession(c, c.req.param("profile"), c.req.param("id")),
  )

  const handleGetSessionMessages = async (c: Context, profileName: string, sessionId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sup = requireSupervisor(c)
    if (sup instanceof Response) return sup
    const order = c.req.query("order")
    const limitRaw = c.req.query("limit")
    const offsetRaw = c.req.query("offset")
    const limit = limitRaw !== undefined ? Number(limitRaw) : 100
    const offset = offsetRaw !== undefined ? Number(offsetRaw) : 0
    if (!Number.isFinite(limit) || !Number.isFinite(offset)) {
      return errorJson(c, "limit and offset must be numbers", 400, { code: "invalid_request" })
    }
    try {
      validateSessionId(sessionId)
      const data = await sup.getSessionMessages(profileName, sessionId, order, limit, offset)
      return c.json({ object: "list", session_id: sessionId, data })
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  app.get("/api/sessions/:id/messages", (c) =>
    handleGetSessionMessages(c, "default", c.req.param("id")),
  )
  app.get("/p/:profile/api/sessions/:id/messages", (c) =>
    handleGetSessionMessages(c, c.req.param("profile"), c.req.param("id")),
  )

  // Live runs (plugin route)
  const handleLiveRuns = async (c: Context, profileName: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sup = requireSupervisor(c)
    if (sup instanceof Response) return sup
    return c.json(sup.getLiveRuns(profileName))
  }
  app.get(`${PLUGIN_PREFIX}/runs/live`, (c) => handleLiveRuns(c, "default"))
  app.get(`${PLUGIN_PREFIX}/p/:profile/runs/live`, (c) => handleLiveRuns(c, c.req.param("profile")))

  // Attachments: a message's file, saved under the profile's session folder before the turn starts.
  const handleUploadAttachment = async (c: Context, profileName: string, sessionId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    try {
      validateSessionId(sessionId)
      const data = await readBoundedBody(c.req.raw, MAX_ATTACHMENT_BYTES)
      const saved = await saveAttachment(
        store.home,
        profileName,
        sessionId,
        c.req.query("name") ?? "",
        data,
      )
      return c.json({ object: "gots.attachment", ...saved })
    } catch (err) {
      if (err instanceof AttachmentError) {
        return errorJson(c, err.message, err.status, {
          code: err.status === 413 ? "too_large" : "invalid_request",
        })
      }
      if (err instanceof InvalidIdError) {
        return errorJson(c, err.message, 400, { code: "invalid_request" })
      }
      console.error("[gots] couldn't save an attachment:", (err as Error)?.message)
      return errorJson(c, "Couldn't save the file on this computer.", 500, {
        code: "internal_error",
      })
    }
  }
  app.post(`${PLUGIN_PREFIX}/sessions/:id/attachments`, (c) =>
    handleUploadAttachment(c, "default", c.req.param("id")),
  )
  app.post(`${PLUGIN_PREFIX}/p/:profile/sessions/:id/attachments`, (c) =>
    handleUploadAttachment(c, c.req.param("profile"), c.req.param("id")),
  )

  // Media: a file a message names, served from this host's folders (`media.ts`). The mint answers an
  // address the Previewer can put in an `<img>`; the route takes that address's token or the key.
  const mediaScope = async (profileName: string) =>
    scopeRoots(store.home, profileName, (await options.projectStore?.folderPaths()) ?? [])
  const mediaRefusal = (c: Context, err: unknown) => {
    if (err instanceof MediaError) {
      return errorJson(c, err.message, err.status, {
        code: err.status === 413 ? "too_large" : "not_found",
      })
    }
    throw err
  }
  const mediaUrlBase = async (c: Context, profileName: string) => {
    // The linked address is the one the phone dials; the request's own may be a proxy's hop.
    const linked = (await store.readConfig())?.url?.replace(/\/+$/, "")
    const origin = linked || new URL(c.req.url).origin
    const profilePart = profileName === "default" ? "" : `/p/${encodeURIComponent(profileName)}`
    return `${origin}${PLUGIN_PREFIX}${profilePart}/media`
  }
  const handleSignMedia = async (c: Context, profileName: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    let body: Record<string, unknown>
    try {
      body = await readBoundedJson(c, 64 * 1024)
    } catch (err) {
      return handleSyncError(c, err)
    }
    const requested = body.path
    if (typeof requested !== "string" || !requested) {
      return errorJson(c, "Body needs a path.", 400, { code: "invalid_request" })
    }
    try {
      const file = await servableFile(requested, await mediaScope(profileName))
      const { token, expires } = mint(await signingKey(store.home), requested, profileName)
      const query = new URLSearchParams({ path: requested, [URL_PARAM]: token })
      return c.json({
        object: "gots.media_url",
        path: requested,
        url: `${await mediaUrlBase(c, profileName)}?${query}`,
        expires,
        type: file.type,
        size: file.size,
      })
    } catch (err) {
      return mediaRefusal(c, err)
    }
  }
  const handleServeMedia = async (c: Context, profileName: string) => {
    const requested = c.req.query("path") ?? ""
    const token = c.req.query(URL_PARAM)
    if (token) {
      const profile = await store.getProfile(profileName)
      const key = await signingKey(store.home)
      if (!profile || !covers(key, token, requested, profileName)) {
        return errorJson(c, "Unauthorized", 401, { code: "unauthorized" })
      }
    } else {
      const auth = await requireProfileKey(c, profileName)
      if (!auth.ok) return auth.response
    }
    try {
      // The scope is checked again: a project removed since the mint takes its files with it.
      const file = await servableFile(requested, await mediaScope(profileName))
      return fileResponse(file, c.req.header("range"))
    } catch (err) {
      return mediaRefusal(c, err)
    }
  }
  app.post(`${PLUGIN_PREFIX}/media/url`, (c) => handleSignMedia(c, "default"))
  app.post(`${PLUGIN_PREFIX}/p/:profile/media/url`, (c) =>
    handleSignMedia(c, c.req.param("profile")),
  )
  app.get(`${PLUGIN_PREFIX}/media`, (c) => handleServeMedia(c, "default"))
  app.get(`${PLUGIN_PREFIX}/p/:profile/media`, (c) => handleServeMedia(c, c.req.param("profile")))

  // Run steer
  const handleSteerRun = async (c: Context, profileName: string, runId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sup = requireSupervisor(c)
    if (sup instanceof Response) return sup
    try {
      validateSessionId(runId)
      const body = await readBoundedJson(c, MAX_SYNC_DOC_BYTES)
      const text =
        typeof body.input === "string" ? body.input : typeof body.text === "string" ? body.text : ""
      return c.json(await sup.steerRun(profileName, runId, text))
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  app.post("/v1/runs/:id/steer", (c) => handleSteerRun(c, "default", c.req.param("id")))
  app.post("/p/:profile/v1/runs/:id/steer", (c) =>
    handleSteerRun(c, c.req.param("profile"), c.req.param("id")),
  )

  // Model options
  const handleModelOptions = async (c: Context, profileName: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sup = requireSupervisor(c)
    if (sup instanceof Response) return sup
    try {
      return c.json(await sup.listModels(profileName))
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  app.get("/api/model/options", (c) => handleModelOptions(c, "default"))
  app.get("/p/:profile/api/model/options", (c) => handleModelOptions(c, c.req.param("profile")))

  // Queue routes
  const handleGetQueue = async (c: Context, profileName: string, sessionId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sup = requireSupervisor(c)
    if (sup instanceof Response) return sup
    try {
      validateSessionId(sessionId)
      return c.json(await sup.getQueue(profileName, sessionId))
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  const handleAddQueue = async (c: Context, profileName: string, sessionId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sup = requireSupervisor(c)
    if (sup instanceof Response) return sup
    try {
      validateSessionId(sessionId)
      const body = await readBoundedJson(c, MAX_SYNC_DOC_BYTES)
      const attachments = body.attachments ?? []
      if (!Array.isArray(attachments) || !attachments.every(isPlainObject)) {
        return errorJson(c, "attachments must be a list", 400, { code: "invalid_request" })
      }
      if (!isPlainObject(body.body)) {
        return errorJson(c, "body must be the run request", 400, { code: "invalid_request" })
      }
      const text = typeof body.text === "string" ? body.text : ""
      // Validate the run body now, so an inline image part is refused at queue time.
      parseRunInput(body.body)
      const item = await sup.enqueueMessage(
        profileName,
        sessionId,
        text,
        cleanQueuedFiles(attachments),
        body.body,
      )
      return c.json({ object: "gots.queued", item })
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  const handleRemoveQueue = async (
    c: Context,
    profileName: string,
    sessionId: string,
    itemId: string,
  ) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sup = requireSupervisor(c)
    if (sup instanceof Response) return sup
    try {
      validateSessionId(sessionId)
      const removed = await sup.removeQueued(profileName, sessionId, itemId)
      return c.json({ object: "gots.queue.removed", removed })
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  const handleSendQueue = async (
    c: Context,
    profileName: string,
    sessionId: string,
    itemId: string,
  ) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sup = requireSupervisor(c)
    if (sup instanceof Response) return sup
    try {
      validateSessionId(sessionId)
      const promoted = await sup.promoteQueued(profileName, sessionId, itemId)
      if (!promoted) {
        return errorJson(c, "That message isn't waiting any more.", 404, { code: "not_found" })
      }
      return c.json(await sup.getQueue(profileName, sessionId))
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  const handleSteerQueue = async (
    c: Context,
    profileName: string,
    sessionId: string,
    itemId: string,
  ) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sup = requireSupervisor(c)
    if (sup instanceof Response) return sup
    try {
      validateSessionId(sessionId)
      return c.json(await sup.steerQueued(profileName, sessionId, itemId))
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  app.get(`${PLUGIN_PREFIX}/sessions/:id/queue`, (c) =>
    handleGetQueue(c, "default", c.req.param("id")),
  )
  app.post(`${PLUGIN_PREFIX}/sessions/:id/queue`, (c) =>
    handleAddQueue(c, "default", c.req.param("id")),
  )
  app.post(`${PLUGIN_PREFIX}/sessions/:id/queue/:itemId/remove`, (c) =>
    handleRemoveQueue(c, "default", c.req.param("id"), c.req.param("itemId")),
  )
  app.post(`${PLUGIN_PREFIX}/sessions/:id/queue/:itemId/send`, (c) =>
    handleSendQueue(c, "default", c.req.param("id"), c.req.param("itemId")),
  )
  app.post(`${PLUGIN_PREFIX}/sessions/:id/queue/:itemId/steer`, (c) =>
    handleSteerQueue(c, "default", c.req.param("id"), c.req.param("itemId")),
  )
  app.get(`${PLUGIN_PREFIX}/p/:profile/sessions/:id/queue`, (c) =>
    handleGetQueue(c, c.req.param("profile"), c.req.param("id")),
  )
  app.post(`${PLUGIN_PREFIX}/p/:profile/sessions/:id/queue`, (c) =>
    handleAddQueue(c, c.req.param("profile"), c.req.param("id")),
  )
  app.post(`${PLUGIN_PREFIX}/p/:profile/sessions/:id/queue/:itemId/remove`, (c) =>
    handleRemoveQueue(c, c.req.param("profile"), c.req.param("id"), c.req.param("itemId")),
  )
  app.post(`${PLUGIN_PREFIX}/p/:profile/sessions/:id/queue/:itemId/send`, (c) =>
    handleSendQueue(c, c.req.param("profile"), c.req.param("id"), c.req.param("itemId")),
  )
  app.post(`${PLUGIN_PREFIX}/p/:profile/sessions/:id/queue/:itemId/steer`, (c) =>
    handleSteerQueue(c, c.req.param("profile"), c.req.param("id"), c.req.param("itemId")),
  )

  // Session todos
  const handleGetTodos = async (c: Context, profileName: string, sessionId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sup = requireSupervisor(c)
    if (sup instanceof Response) return sup
    try {
      validateSessionId(sessionId)
      return c.json(await sup.getSessionTodos(profileName, sessionId))
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  app.get(`${PLUGIN_PREFIX}/sessions/:id/todos`, (c) =>
    handleGetTodos(c, "default", c.req.param("id")),
  )
  app.get(`${PLUGIN_PREFIX}/p/:profile/sessions/:id/todos`, (c) =>
    handleGetTodos(c, c.req.param("profile"), c.req.param("id")),
  )

  // Helpers: the subagents a chat's turns set to work (plugin route)
  const handleGetHelpers = async (c: Context, profileName: string, sessionId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sup = requireSupervisor(c)
    if (sup instanceof Response) return sup
    try {
      validateSessionId(sessionId)
      // Never a 404 for an unknown session: the app reads a 404 as a missing route.
      const agents = await sup.listHelpers(profileName, sessionId)
      return c.json({ object: "gots.agents", session_id: sessionId, agents })
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  app.get(`${PLUGIN_PREFIX}/sessions/:id/agents`, (c) =>
    handleGetHelpers(c, "default", c.req.param("id")),
  )
  app.get(`${PLUGIN_PREFIX}/p/:profile/sessions/:id/agents`, (c) =>
    handleGetHelpers(c, c.req.param("profile"), c.req.param("id")),
  )

  // Background jobs: the running job's last output, for the app's job view
  const handleGetJob = async (
    c: Context,
    profileName: string,
    sessionId: string,
    jobId: string,
  ) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sup = requireSupervisor(c)
    if (sup instanceof Response) return sup
    try {
      validateSessionId(sessionId)
      validateSessionId(jobId)
      return c.json(await sup.readJobOutput(profileName, sessionId, jobId))
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  app.get(`${PLUGIN_PREFIX}/sessions/:id/jobs/:jobId`, (c) =>
    handleGetJob(c, "default", c.req.param("id"), c.req.param("jobId")),
  )
  app.get(`${PLUGIN_PREFIX}/p/:profile/sessions/:id/jobs/:jobId`, (c) =>
    handleGetJob(c, c.req.param("profile"), c.req.param("id"), c.req.param("jobId")),
  )

  // Projects and workspaces
  const handleListProjects = async (c: Context, profileName: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const ps = requireProjectStore(c)
    if (ps instanceof Response) return ps
    try {
      return c.json(await ps.listProjects(profileName))
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  const handleCreateProject = async (c: Context, profileName: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const ps = requireProjectStore(c)
    if (ps instanceof Response) return ps
    try {
      const body = await readBoundedJson(c, MAX_SYNC_DOC_BYTES)
      const project = await ps.createProject({
        name: body.name,
        description: body.description,
        paths: body.paths ?? body.repos,
      })
      return c.json({ object: "gots.project", ...project }, 201)
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  const handleUpdateProject = async (c: Context, profileName: string, projectId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const ps = requireProjectStore(c)
    if (ps instanceof Response) return ps
    try {
      const body = await readBoundedJson(c, MAX_SYNC_DOC_BYTES)
      const project = await ps.updateProject(profileName, projectId, body)
      return c.json({ object: "gots.project", project })
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  const handleEnsureWorkspace = async (c: Context, profileName: string, sessionId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const ps = requireProjectStore(c)
    if (ps instanceof Response) return ps
    try {
      validateSessionId(sessionId)
      const body = await readBoundedJson(c, MAX_SYNC_DOC_BYTES)
      return c.json(
        await ps.ensureWorkspace(profileName, sessionId, {
          projectId: body.project_id,
          mode: body.mode,
          repos: body.repos,
        }),
      )
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  const handleGetWorkspace = async (c: Context, profileName: string, sessionId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const ps = requireProjectStore(c)
    if (ps instanceof Response) return ps
    try {
      validateSessionId(sessionId)
      return c.json(await ps.getWorkspace(profileName, sessionId))
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  app.get(`${PLUGIN_PREFIX}/projects`, (c) => handleListProjects(c, "default"))
  app.get(`${PLUGIN_PREFIX}/p/:profile/projects`, (c) =>
    handleListProjects(c, c.req.param("profile")),
  )
  app.post(`${PLUGIN_PREFIX}/projects`, (c) => handleCreateProject(c, "default"))
  app.post(`${PLUGIN_PREFIX}/p/:profile/projects`, (c) =>
    handleCreateProject(c, c.req.param("profile")),
  )
  app.post(`${PLUGIN_PREFIX}/projects/:id`, (c) =>
    handleUpdateProject(c, "default", c.req.param("id")),
  )
  app.post(`${PLUGIN_PREFIX}/p/:profile/projects/:id`, (c) =>
    handleUpdateProject(c, c.req.param("profile"), c.req.param("id")),
  )
  app.post(`${PLUGIN_PREFIX}/sessions/:id/workspace`, (c) =>
    handleEnsureWorkspace(c, "default", c.req.param("id")),
  )
  app.post(`${PLUGIN_PREFIX}/p/:profile/sessions/:id/workspace`, (c) =>
    handleEnsureWorkspace(c, c.req.param("profile"), c.req.param("id")),
  )
  app.get(`${PLUGIN_PREFIX}/sessions/:id/workspace`, (c) =>
    handleGetWorkspace(c, "default", c.req.param("id")),
  )
  app.get(`${PLUGIN_PREFIX}/p/:profile/sessions/:id/workspace`, (c) =>
    handleGetWorkspace(c, c.req.param("profile"), c.req.param("id")),
  )

  // Worktree mode and safe session closing
  const handleSetMode = async (c: Context, profileName: string, sessionId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const ps = requireProjectStore(c)
    if (ps instanceof Response) return ps
    try {
      validateSessionId(sessionId)
      const body = await readBoundedJson(c, MAX_SYNC_DOC_BYTES)
      const updated = await ps.setMode(profileName, sessionId, body.mode)
      if (!updated) {
        return errorJson(c, "No workspace exists for this session.", 404, { code: "not_found" })
      }
      return c.json(updated)
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  const handleStartClose = async (c: Context, profileName: string, sessionId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const ps = requireProjectStore(c)
    if (ps instanceof Response) return ps
    try {
      validateSessionId(sessionId)
      const close = await ps.startClose(profileName, sessionId)
      supervisor?.endChat(profileName, sessionId)
      return c.json(close, 202)
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  const handleReadClose = async (c: Context, profileName: string, sessionId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const ps = requireProjectStore(c)
    if (ps instanceof Response) return ps
    try {
      validateSessionId(sessionId)
      return c.json(await ps.readClose(profileName, sessionId))
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  const handleReadCloses = async (c: Context, profileName: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const ps = requireProjectStore(c)
    if (ps instanceof Response) return ps
    try {
      return c.json(await ps.readCloses(profileName))
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  app.post(`${PLUGIN_PREFIX}/sessions/:id/mode`, (c) =>
    handleSetMode(c, "default", c.req.param("id")),
  )
  app.post(`${PLUGIN_PREFIX}/p/:profile/sessions/:id/mode`, (c) =>
    handleSetMode(c, c.req.param("profile"), c.req.param("id")),
  )
  app.post(`${PLUGIN_PREFIX}/sessions/:id/closes`, (c) =>
    handleStartClose(c, "default", c.req.param("id")),
  )
  app.post(`${PLUGIN_PREFIX}/p/:profile/sessions/:id/closes`, (c) =>
    handleStartClose(c, c.req.param("profile"), c.req.param("id")),
  )
  app.get(`${PLUGIN_PREFIX}/sessions/:id/closes`, (c) =>
    handleReadClose(c, "default", c.req.param("id")),
  )
  app.get(`${PLUGIN_PREFIX}/p/:profile/sessions/:id/closes`, (c) =>
    handleReadClose(c, c.req.param("profile"), c.req.param("id")),
  )
  app.get(`${PLUGIN_PREFIX}/closes`, (c) => handleReadCloses(c, "default"))
  app.get(`${PLUGIN_PREFIX}/p/:profile/closes`, (c) => handleReadCloses(c, c.req.param("profile")))

  // Routines
  const handleListJobs = async (c: Context, profileName: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sched = requireScheduler(c)
    if (sched instanceof Response) return sched
    try {
      const includeDisabled = c.req.query("include_disabled") === "true"
      return c.json({
        object: "hermes.jobs",
        jobs: await sched.listJobs(profileName, includeDisabled),
      })
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  const handleCreateJob = async (c: Context, profileName: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sched = requireScheduler(c)
    if (sched instanceof Response) return sched
    try {
      const body = await readBoundedJson(c, MAX_SYNC_DOC_BYTES)
      return c.json({ object: "hermes.job", job: await sched.createJob(profileName, body) })
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  const handleDeleteJob = async (c: Context, profileName: string, jobId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sched = requireScheduler(c)
    if (sched instanceof Response) return sched
    try {
      const deleted = await sched.deleteJob(profileName, jobId)
      if (!deleted) return errorJson(c, "Routine not found.", 404, { code: "not_found" })
      return c.json({ ok: true, deleted: true })
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  const handleJobAction = async (
    c: Context,
    profileName: string,
    jobId: string,
    action: "pause" | "resume" | "run",
  ) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sched = requireScheduler(c)
    if (sched instanceof Response) return sched
    try {
      const job =
        action === "pause"
          ? await sched.pauseJob(profileName, jobId)
          : action === "resume"
            ? await sched.resumeJob(profileName, jobId)
            : await sched.runJobNow(profileName, jobId)
      if (!job) return errorJson(c, "Routine not found.", 404, { code: "not_found" })
      return c.json({ object: "hermes.job", job })
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  const handleUpdateJob = async (c: Context, profileName: string, jobId: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sched = requireScheduler(c)
    if (sched instanceof Response) return sched
    try {
      const body = await readBoundedJson(c, MAX_SYNC_DOC_BYTES)
      const job = await sched.updateJob(profileName, jobId, body)
      if (!job) return errorJson(c, "Routine not found.", 404, { code: "not_found" })
      return c.json({ object: "hermes.job", job })
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  const handleListCronRuns = async (c: Context, profileName: string) => {
    const auth = await requireProfileKey(c, profileName)
    if (!auth.ok) return auth.response
    const sched = requireScheduler(c)
    if (sched instanceof Response) return sched
    const perJobRaw = c.req.query("per_job")
    const perJob = perJobRaw !== undefined ? Number(perJobRaw) : 20
    if (!Number.isFinite(perJob) || perJob < 1) {
      return errorJson(c, "per_job must be a positive number.", 400, { code: "invalid_request" })
    }
    const jobId = c.req.query("job_id")?.trim() || undefined
    try {
      return c.json(await sched.listRuns(profileName, perJob, jobId))
    } catch (err) {
      return handleRunError(c, err)
    }
  }
  app.get("/api/jobs", (c) => handleListJobs(c, "default"))
  app.get("/p/:profile/api/jobs", (c) => handleListJobs(c, c.req.param("profile")))
  app.post("/api/jobs", (c) => handleCreateJob(c, "default"))
  app.post("/p/:profile/api/jobs", (c) => handleCreateJob(c, c.req.param("profile")))
  app.delete("/api/jobs/:id", (c) => handleDeleteJob(c, "default", c.req.param("id")))
  app.delete("/p/:profile/api/jobs/:id", (c) =>
    handleDeleteJob(c, c.req.param("profile"), c.req.param("id")),
  )
  app.post("/api/jobs/:id/pause", (c) => handleJobAction(c, "default", c.req.param("id"), "pause"))
  app.post("/p/:profile/api/jobs/:id/pause", (c) =>
    handleJobAction(c, c.req.param("profile"), c.req.param("id"), "pause"),
  )
  app.post("/api/jobs/:id/resume", (c) =>
    handleJobAction(c, "default", c.req.param("id"), "resume"),
  )
  app.post("/p/:profile/api/jobs/:id/resume", (c) =>
    handleJobAction(c, c.req.param("profile"), c.req.param("id"), "resume"),
  )
  app.post("/api/jobs/:id/run", (c) => handleJobAction(c, "default", c.req.param("id"), "run"))
  app.post("/p/:profile/api/jobs/:id/run", (c) =>
    handleJobAction(c, c.req.param("profile"), c.req.param("id"), "run"),
  )
  app.post(`${PLUGIN_PREFIX}/cron/jobs/:id`, (c) =>
    handleUpdateJob(c, "default", c.req.param("id")),
  )
  app.post(`${PLUGIN_PREFIX}/p/:profile/cron/jobs/:id`, (c) =>
    handleUpdateJob(c, c.req.param("profile"), c.req.param("id")),
  )
  app.get(`${PLUGIN_PREFIX}/cron/runs`, (c) => handleListCronRuns(c, "default"))
  app.get(`${PLUGIN_PREFIX}/p/:profile/cron/runs`, (c) =>
    handleListCronRuns(c, c.req.param("profile")),
  )

  return app
}
