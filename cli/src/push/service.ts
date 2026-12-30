/**
 * Notifications from a CLI host: the plugin's `push` contract (`plugin/push.py`, `plugin/ntfy.py`,
 * `plugin/host_account.py`) on this host's own store, so the app treats a CLI bot as it treats a
 * Hermes one.
 *
 * Three roads, each best effort: Web Push to every browser subscription the app handed over, an
 * ntfy topic for a phone that chose it, and the Gots registry for the account's Android installs,
 * where the profile holds an account-minted host credential. A notice says what kind of news,
 * which session, the chat's title and one line of what happened, never what was asked.
 *
 * Not here yet: the approval buttons and the inline reply a Hermes host mints (`push_keys`,
 * `push/answer`, `push/reply`), so a CLI notice opens the app rather than answering from the tray.
 */
import { createHash } from "node:crypto"
import type { ChatEntry } from "../model/merge.ts"
import { isPlainObject } from "../model/merge.ts"
import { SCHEMA_VERSION } from "../model/types.ts"
import { deleteIfExists, readSchemaJson, writeJsonAtomic, WriteQueue } from "../store/fs.ts"
import { accountPath, pushPath } from "../store/paths.ts"
import {
  categoryOf,
  cleanCategories,
  KINDS_BY_NAME,
  shortTitle,
  wantsCategory,
  type Kind,
  type KindName,
} from "./notice.ts"
import {
  baseAddress,
  message as ntfyMessage,
  NtfyError,
  publicView,
  publish,
  publishClear,
  remove as removeNtfy,
  sequenceId,
  setTarget,
  target as ntfyTarget,
  wants as ntfyWants,
  type NtfyRecord,
} from "./ntfy.ts"
import {
  encrypt,
  reachesPublic,
  sendWebPush,
  systemLookup,
  topicOf,
  vapidHeaders,
  type Fetch,
  type Lookup,
  type WebSubscription,
} from "./webpush.ts"

export const PUSH_FEATURES = ["push", "push_ntfy"] as const
/** Android push through the account's host credential, advertised while a profile holds one. */
export const REGISTRY_PUSH_FEATURE = "registry_push"

/** One notification per kind and session in this window. */
export const THROTTLE_MS = 5_000
const MAX_SUBSCRIPTIONS = 20
const LIVE_KEEP_MS = 30 * 24 * 3600 * 1000
const MAX_LIVE = 500
const RELAY_TRIES = 4
const RELAY_RETRY_MS = 1_100
const RELAY_TIMEOUT_MS = 15_000
/** A device as the app names one in a dismissal. */
const DEVICE_ID = /^[A-Za-z0-9_-]{1,64}$/
/** The app's own origin, as a browser's `location.origin` spells it. */
const WEB = /^https?:\/\/[^\s/?#]+$/
const BOT_ID = /^[a-z0-9-]{1,32}$/
/** The new app's Face mark at its own origin: the picture where a profile has no coin face. */
export const FACE_MARK = "/pwa-192x192.png"
const COIN_PATH = "/.netlify/functions/face"
const FACE_TONES = ["solid", "light"]
const FACE_LOBES = [0, 5, 6, 7, 8, 9]
const FACE_EYES = ["pill", "dot", "square", "oval", "diamond", "line", "visor"]
const FACE_FINISHES = ["matte", "chalk", "glass", "clay", "metal", "neon"]
const PROFILE_FIELDS: [string, number][] = [
  ["name", 200],
  ["email", 320],
  ["pictureUrl", 512],
  ["provider", 32],
  ["accountId", 65],
]

export class PushError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "PushError"
  }
}

export interface Face {
  hue: number
  tone: string
  lobes: number
  turn: number
  eyes: string
  finish: string
}

interface LiveEntry {
  category: string
  session_id: string
  at: number
}

interface PushFile {
  schema: number
  subscriptions: WebSubscription[]
  muted?: boolean
  face?: Face
  web?: string
  ntfy?: NtfyRecord
  /** What an ntfy tray may still be showing, for a dismissal to clear. */
  live?: LiveEntry[]
}

export interface AccountState {
  schema: number
  site: string
  hostId: string
  token: string
  botId: string
  profile?: Record<string, string>
}

export interface NoticeInput {
  /** What it is about, where that isn't a session whose chat title is looked up. */
  title?: string
  /** What it says, where the kind's own line is not the news. */
  body?: string
  /** A session in a project: its news is Code's rather than Chats'. */
  project?: boolean
}

export interface Delivery {
  web: number
  ntfy: boolean
  relay: boolean
}

export interface PushServiceOptions {
  home: string
  /** The app's chat list for a profile: a chat's title and its mute. */
  readChats?: (profile: string) => Promise<Record<string, ChatEntry>>
  /** A session's own title, for a chat the app hasn't synced. */
  sessionTitle?: (profile: string, sessionId: string) => Promise<string | undefined>
  fetch?: Fetch
  /** How a push service's name is resolved, to refuse one that answers with a private address. */
  lookup?: Lookup
  /** Monotonic milliseconds, for the throttle. */
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

/** The six face fields the app draws a coin from, or undefined when the value is not one. */
export function cleanFace(value: unknown): Face | undefined {
  if (!isPlainObject(value)) return undefined
  const number = (field: string, low: number, high: number) => {
    const raw = value[field]
    return typeof raw === "number" && Number.isFinite(raw) && raw >= low && raw <= high
      ? raw
      : undefined
  }
  const hue = number("hue", 0, 359)
  const turn = number("turn", 0, 1)
  const { lobes, tone, eyes, finish } = value
  if (
    hue === undefined ||
    turn === undefined ||
    typeof lobes !== "number" ||
    !FACE_LOBES.includes(lobes) ||
    typeof tone !== "string" ||
    !FACE_TONES.includes(tone) ||
    typeof eyes !== "string" ||
    !FACE_EYES.includes(eyes) ||
    typeof finish !== "string" ||
    !FACE_FINISHES.includes(finish)
  ) {
    return undefined
  }
  return { hue, tone, lobes, turn, eyes, finish }
}

/** The app-origin PNG a notification wears: the coin face, or the Face mark without one. */
export function notificationPicture(web: string | undefined, face: Face | undefined) {
  if (!web) return undefined
  if (!face) return `${web}${FACE_MARK}`
  const query = new URLSearchParams([
    ["hue", String(face.hue)],
    ["tone", face.tone],
    ["lobes", String(face.lobes)],
    ["turn", String(face.turn)],
    ["eyes", face.eyes],
    ["finish", face.finish],
  ])
  return `${web}${COIN_PATH}?${query.toString()}`
}

function cleanProfile(value: unknown): Record<string, string> {
  if (!isPlainObject(value)) return {}
  const out: Record<string, string> = {}
  for (const [key, limit] of PROFILE_FIELDS) {
    const field = value[key]
    if (typeof field === "string" && field.trim() && field.length <= limit) out[key] = field.trim()
  }
  if (out.provider !== "github" && out.provider !== "google") delete out.provider
  return out
}

/** The bot id a phone's charm draws with: the host id and this profile, as a Hermes host derives it. */
export function botIdOf(hostId: string, profile: string): string {
  return createHash("sha256").update(`${hostId}:${profile}`).digest("hex").slice(0, 16)
}

/** A routine's run session, which is no chat's: its session kinds are nobody's news. */
function routineSession(sessionId: string): boolean {
  return sessionId.startsWith("gots-cron-")
}

export class PushService {
  readonly home: string
  #queue = new WriteQueue()
  #fetch: Fetch
  #lookup: Lookup
  #now: () => number
  #sleep: (ms: number) => Promise<void>
  #readChats?: PushServiceOptions["readChats"]
  #sessionTitle?: PushServiceOptions["sessionTitle"]
  #last = new Map<string, number>()
  #inflight = new Set<Promise<unknown>>()

  constructor(options: PushServiceOptions) {
    this.home = options.home
    this.#fetch = options.fetch ?? fetch
    this.#lookup = options.lookup ?? systemLookup
    this.#now = options.now ?? (() => performance.now())
    this.#sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
    this.#readChats = options.readChats
    this.#sessionTitle = options.sessionTitle
  }

  // --- storage ---------------------------------------------------------------------------------

  async #read(profile: string): Promise<PushFile> {
    const file = await readSchemaJson<PushFile>(pushPath(this.home, profile), SCHEMA_VERSION)
    return file ?? { schema: SCHEMA_VERSION, subscriptions: [] }
  }

  async #update<T>(profile: string, change: (file: PushFile) => T): Promise<T> {
    const target = pushPath(this.home, profile)
    return this.#queue.run(target, async () => {
      const file = await this.#read(profile)
      const answer = change(file)
      await writeJsonAtomic(target, file)
      return answer
    })
  }

  async readAccount(profile: string): Promise<AccountState | null> {
    try {
      const state = await readSchemaJson<AccountState>(
        accountPath(this.home, profile),
        SCHEMA_VERSION,
      )
      if (!state || !state.site || !state.hostId || !state.token) return null
      return state
    } catch {
      return null
    }
  }

  /** Whether this profile can ask the registry to push to a phone. */
  async registryReady(profile: string): Promise<boolean> {
    return (await this.readAccount(profile)) !== null
  }

  async features(profile: string): Promise<string[]> {
    return [
      ...PUSH_FEATURES,
      ...((await this.registryReady(profile)) ? [REGISTRY_PUSH_FEATURE] : []),
    ]
  }

  // --- routes ----------------------------------------------------------------------------------

  /** Keeps a device's subscription (`POST push`). Throws `PushError` with a message for the app. */
  async subscribe(profile: string, body: Record<string, unknown>): Promise<void> {
    const sub = body.subscription
    const keys = isPlainObject(sub) ? sub.keys : undefined
    const endpoint = isPlainObject(sub) ? sub.endpoint : undefined
    if (!isPlainObject(keys) || typeof endpoint !== "string") {
      throw new PushError("Missing subscription.")
    }
    const { p256dh, auth } = keys
    const { device, vapid_key: vapidKey, subject } = body
    const fields = [p256dh, auth, device, vapidKey, subject]
    if (!fields.every((field) => typeof field === "string" && field)) {
      throw new PushError("Missing subscription fields.")
    }
    const strings = fields as string[]
    let scheme = ""
    try {
      scheme = new URL(strings[4]).protocol
    } catch {
      scheme = ""
    }
    if (
      (scheme !== "https:" && scheme !== "mailto:") ||
      !(await reachesPublic(endpoint, this.#lookup))
    ) {
      throw new PushError("Not a push service address.")
    }
    try {
      // A malformed key is refused now rather than on the first message.
      encrypt(Buffer.alloc(0), strings[0], strings[1])
      vapidHeaders(endpoint, strings[3], strings[4])
    } catch {
      throw new PushError("Not a usable subscription.")
    }
    const categories = cleanCategories(body.categories)
    const row: WebSubscription = {
      endpoint,
      device: strings[2],
      p256dh: strings[0],
      auth: strings[1],
      vapid_key: strings[3],
      subject: strings[4],
      created_at: Date.now(),
      ...(categories !== undefined ? { categories } : {}),
    }
    const origin = strings[4].trim()
    await this.#update(profile, (file) => {
      const existing = file.subscriptions.find((one) => one.endpoint === endpoint)
      // A device has one subscription: a new one replaces the old.
      file.subscriptions = file.subscriptions.filter(
        (one) => one.endpoint !== endpoint && one.device !== row.device,
      )
      file.subscriptions.push(existing ? { ...row, created_at: existing.created_at } : row)
      if (file.subscriptions.length > MAX_SUBSCRIPTIONS) {
        file.subscriptions = [...file.subscriptions]
          .sort((a, b) => a.created_at - b.created_at)
          .slice(-MAX_SUBSCRIPTIONS)
      }
      // Where the app lives, for the picture a notification wears; a mailto contact names none.
      if (WEB.test(origin)) file.web = origin
      else delete file.web
    })
  }

  async unsubscribe(profile: string, endpoint: string): Promise<void> {
    await this.#update(profile, (file) => {
      file.subscriptions = file.subscriptions.filter((one) => one.endpoint !== endpoint)
    })
  }

  /** The bot's mute, its coin face and the app's own site (`POST push/mute`). */
  async setMute(profile: string, body: Record<string, unknown>): Promise<{ muted: boolean }> {
    const muted = body.muted
    if (typeof muted !== "boolean") throw new PushError("Missing muted")
    // An older app names its bot character; this host draws none, so it is only checked.
    if ("bot" in body && body.bot !== null) {
      if (typeof body.bot !== "string" || !BOT_ID.test(body.bot)) throw new PushError("Not a bot")
    }
    const site = body.site
    if (site !== undefined && site !== null) {
      if (typeof site !== "string" || !WEB.test(site.trim())) throw new PushError("Not a site")
    }
    let face: Face | undefined
    if (body.face !== undefined && body.face !== null) {
      face = cleanFace(body.face)
      if (!face) throw new PushError("Not a face")
    }
    await this.#update(profile, (file) => {
      if (muted) file.muted = true
      else delete file.muted
      if (face) file.face = face
      if (typeof site === "string" && site.trim()) file.web = site.trim()
    })
    return { muted }
  }

  async readNtfy(profile: string, device?: string) {
    return publicView((await this.#read(profile)).ntfy, device)
  }

  async writeNtfy(profile: string, body: Record<string, unknown>) {
    const record = await this.#update(profile, (file) => {
      try {
        file.ntfy = setTarget(file.ntfy, body)
      } catch (err) {
        if (err instanceof NtfyError) throw new PushError(err.message)
        throw err
      }
      return file.ntfy
    })
    return publicView(record)
  }

  async removeNtfy(profile: string, device?: string) {
    const record = await this.#update(profile, (file) => {
      const kept = removeNtfy(file.ntfy, device)
      if (kept) file.ntfy = kept
      else delete file.ntfy
      return kept
    })
    return publicView(record)
  }

  /** Stores an account-minted host credential (`POST account`). Throws `PushError`. */
  async writeAccount(profile: string, body: Record<string, unknown>): Promise<AccountState> {
    const site = baseAddress(body.site)
    if (!site) throw new PushError("Not a site")
    const hostId = body.hostId
    if (typeof hostId !== "string" || !/^[0-9a-fA-F-]{36}$/.test(hostId)) {
      throw new PushError("Not a host id")
    }
    const token = body.token
    if (typeof token !== "string" || !/^mh_[A-Za-z0-9_-]{1,256}$/.test(token)) {
      throw new PushError("Not a token")
    }
    if (body.profile !== undefined && body.profile !== null && !isPlainObject(body.profile)) {
      throw new PushError("Not a profile")
    }
    const cleaned = cleanProfile(body.profile)
    const state: AccountState = {
      schema: SCHEMA_VERSION,
      site,
      hostId,
      token,
      botId: botIdOf(hostId, profile),
      ...(Object.keys(cleaned).length ? { profile: cleaned } : {}),
    }
    const target = accountPath(this.home, profile)
    await this.#queue.run(target, () => writeJsonAtomic(target, state))
    return state
  }

  async clearAccount(profile: string, onlyToken?: string): Promise<void> {
    const target = accountPath(this.home, profile)
    await this.#queue.run(target, async () => {
      if (onlyToken !== undefined) {
        const held = await this.readAccount(profile)
        if (held?.token !== onlyToken) return
      }
      await deleteIfExists(target)
    })
  }

  /**
   * A subject dismissed on one device, told to every other this profile reaches (`POST
   * push/dismiss`): each web subscription but the asker's gets a clear, and the ntfy topic drops
   * what it still shows. Throws `PushError` with a message for the app.
   */
  async dismiss(
    profile: string,
    body: Record<string, unknown>,
  ): Promise<{ cleared: number; ntfy: number }> {
    const subject = body.session_id
    if (typeof subject !== "string" || !subject || subject.length > 200) {
      throw new PushError("Missing session.")
    }
    const device = body.device
    if (device !== undefined && device !== null) {
      if (typeof device !== "string" || !DEVICE_ID.test(device))
        throw new PushError("Not a device.")
    }
    const file = await this.#read(profile)
    let cleared = 0
    const gone: string[] = []
    await Promise.all(
      file.subscriptions.map(async (row) => {
        if (device && row.device === device) return
        const status = await sendWebPush(
          this.#fetch,
          row,
          { kind: "clear", session_id: subject },
          topicOf(`clear:${subject}`),
          this.#lookup,
        )
        if (status === 404 || status === 410) gone.push(row.endpoint)
        else if (status !== null && status < 300) cleared += 1
      }),
    )
    let landed: string[] = []
    const held = ntfyTarget(file.ntfy)
    if (held?.topic) {
      const topic = held.topic
      const now = Date.now()
      const showing = (file.live ?? []).filter(
        (entry) => entry.session_id === subject && now - entry.at < LIVE_KEEP_MS,
      )
      const results = await Promise.all(
        showing.map(async (entry) => {
          const status = await publishClear(
            this.#fetch,
            { server: held.server, topic, token: held.token },
            sequenceId(entry.category, subject),
          )
          return status !== null && status < 300 ? entry.category : undefined
        }),
      )
      landed = results.filter((one): one is string => Boolean(one))
    }
    if (gone.length || landed.length) {
      await this.#update(profile, (current) => {
        current.subscriptions = current.subscriptions.filter((row) => !gone.includes(row.endpoint))
        current.live = (current.live ?? []).filter(
          (entry) => !(entry.session_id === subject && landed.includes(entry.category)),
        )
      })
    }
    return { cleared, ntfy: landed.length }
  }

  // --- sending ---------------------------------------------------------------------------------

  /**
   * Something a device should hear about. `id` is the session it is about, or a routine's job id
   * for `routine_failed`. Never throws: it runs beside a run, and a slow push service never holds
   * one up. Resolves with what went out, or null when nothing was sent.
   */
  notify(profile: string, kindName: KindName, id: string, input: NoticeInput = {}) {
    const task = this.#notify(profile, kindName, id, input).catch((err: unknown) => {
      console.warn("[gots] a notification failed:", err instanceof Error ? err.message : err)
      return null
    })
    this.#inflight.add(task)
    void task.finally(() => this.#inflight.delete(task))
    return task
  }

  /** Waits for every notification still on its way, for a clean shutdown and for tests. */
  async drain(): Promise<void> {
    while (this.#inflight.size) await Promise.allSettled([...this.#inflight])
  }

  async #notify(
    profile: string,
    kindName: KindName,
    id: string,
    input: NoticeInput,
  ): Promise<Delivery | null> {
    const kind = KINDS_BY_NAME.get(kindName)
    if (!kind || !id) return null
    if (kind.session && routineSession(id)) return null
    const now = this.#now()
    const key = `${profile}\0${kind.name}\0${id}`
    const last = this.#last.get(key)
    if (last !== undefined && now - last < THROTTLE_MS) return null
    this.#last.set(key, now)
    if (this.#last.size > 512) this.#last.clear()

    const file = await this.#read(profile)
    const account = await this.readAccount(profile)
    const ntfy = ntfyTarget(file.ntfy)
    const ntfyDevices = (ntfy?.devices ?? []).filter((d) => typeof d === "string")
    if (!file.subscriptions.length && !(ntfy && ntfyDevices.length) && !account) return null
    if (file.muted) return null

    let chatId: string | undefined
    let title = shortTitle(input.title)
    if (kind.session) {
      const chat = await this.#chatOf(profile, id)
      if (chat?.value.muted === true) return null
      chatId = chat?.id
      if (!title) {
        title =
          shortTitle(chat?.value.title) ??
          shortTitle(await this.#sessionTitle?.(profile, id).catch(() => undefined))
      }
    }
    const category = categoryOf(kind, Boolean(input.project))
    const words = { ...(title ? { title } : {}), ...(input.body ? { body: input.body } : {}) }
    const picture = notificationPicture(file.web, file.face)

    const [web, ntfyLanded, relayed] = await Promise.all([
      this.#deliverWeb(profile, file, kind, category, id, {
        ...words,
        ...(chatId ? { chat: chatId } : {}),
      }),
      this.#deliverNtfy(profile, ntfy, ntfyDevices, kind, category, id, words, picture),
      account
        ? this.#relay(profile, account, {
            kind: kind.name,
            category,
            session_id: id,
            // A device that chose ntfy is told there, so a token it left on file stays quiet.
            skip: ntfyDevices.slice(0, 50),
            ...words,
            ...(chatId ? { chat: chatId } : {}),
            // Mark as read covers the activity this notice reports, on the host's clock.
            ...(chatId && (kind.name === "run_done" || kind.name === "run_failed")
              ? { read: true, at: Date.now() }
              : {}),
            ...(kind.charm ? { charm: account.botId, charm_reason: kind.charm } : {}),
            ...(picture ? { icon: picture } : {}),
          })
        : Promise.resolve(false),
    ])
    return { web, ntfy: ntfyLanded, relay: relayed }
  }

  async #chatOf(
    profile: string,
    sessionId: string,
  ): Promise<{ id: string; value: Record<string, unknown> } | undefined> {
    if (!this.#readChats) return undefined
    let chats: Record<string, ChatEntry>
    try {
      chats = await this.#readChats(profile)
    } catch {
      return undefined
    }
    for (const [id, entry] of Object.entries(chats)) {
      if (entry.deleted || !isPlainObject(entry.value)) continue
      if (entry.value.hermesSessionId === sessionId) return { id, value: entry.value }
    }
    return undefined
  }

  async #deliverWeb(
    profile: string,
    file: PushFile,
    kind: Kind,
    category: string,
    id: string,
    carried: Record<string, string>,
  ): Promise<number> {
    const topic = topicOf(`${kind.name}:${id}`)
    const payload = { kind: kind.name, session_id: id, ...carried }
    const gone: string[] = []
    let sent = 0
    await Promise.all(
      file.subscriptions.map(async (row) => {
        if (!wantsCategory(row.categories, category)) return
        const status = await sendWebPush(this.#fetch, row, payload, topic, this.#lookup)
        // The browser dropped the subscription, or the user revoked it.
        if (status === 404 || status === 410) gone.push(row.endpoint)
        else if (status !== null && status < 300) sent += 1
      }),
    )
    if (gone.length) {
      await this.#update(profile, (current) => {
        current.subscriptions = current.subscriptions.filter((row) => !gone.includes(row.endpoint))
      })
    }
    return sent
  }

  async #deliverNtfy(
    profile: string,
    held: ReturnType<typeof ntfyTarget>,
    devices: string[],
    kind: Kind,
    category: string,
    id: string,
    words: { title?: string; body?: string },
    picture: string | undefined,
  ): Promise<boolean> {
    // Nothing goes while no phone has chosen ntfy: a topic left for Firebase falls quiet.
    if (!held?.topic || !devices.length || !ntfyWants(held, category)) return false
    const topic = held.topic
    const status = await publish(
      this.#fetch,
      held,
      ntfyMessage({ ...held, topic }, kind, category, id, words),
      picture,
    )
    if (status === null || status >= 300) {
      console.warn(`[gots] ntfy at ${new URL(held.server).host} answered ${status ?? "nothing"}`)
      return false
    }
    // A phone's tray may still show it, and a dismissal clears it by the pair's sequence id.
    await this.#update(profile, (current) => {
      const now = Date.now()
      current.live = [
        ...(current.live ?? []).filter(
          (entry) =>
            now - entry.at < LIVE_KEEP_MS &&
            !(entry.category === category && entry.session_id === id),
        ),
        { category, session_id: id, at: now },
      ].slice(-MAX_LIVE)
    })
    return true
  }

  /** Asks the registry to push to the account's Android installs, retrying on its gap. */
  async #relay(
    profile: string,
    account: AccountState,
    body: Record<string, unknown>,
  ): Promise<boolean> {
    const url = `${account.site.replace(/\/+$/, "")}/.netlify/functions/registry?route=push`
    for (let attempt = 0; attempt < RELAY_TRIES; attempt++) {
      let response: Response
      try {
        response = await this.#fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "gots-cli",
            Authorization: `Bearer ${account.token}`,
          },
          body: JSON.stringify(body),
          redirect: "manual",
          signal: AbortSignal.timeout(RELAY_TIMEOUT_MS),
        })
      } catch {
        console.warn("[gots] couldn't reach the registry to push")
        return false
      }
      if (response.status === 429 && attempt + 1 < RELAY_TRIES) {
        await response.body?.cancel().catch(() => {})
        await this.#sleep(RELAY_RETRY_MS)
        continue
      }
      if (response.status === 401 || response.status === 403) {
        await response.body?.cancel().catch(() => {})
        // The registry refused the credential: it is dropped, and the app mints another.
        await this.clearAccount(profile, account.token)
        console.warn(`[gots] the registry refused this host's credential (${response.status})`)
        return false
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => {})
        console.warn(`[gots] the registry wouldn't push (${response.status})`)
        return false
      }
      const answer: unknown = await response.json().catch(() => null)
      return isPlainObject(answer) && typeof answer.sent === "number" && answer.sent > 0
    }
    return false
  }
}
