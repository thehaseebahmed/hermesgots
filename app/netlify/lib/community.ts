/**
 * The community leaderboard: who spent the most tokens, and which models people run, by day.
 *
 * The only thing kept about a person is a name. A GitHub sign-in joins with `POST join`, which reads
 * their GitHub account id from server-managed `app_metadata.github_id` (stamped by Netlify Identity's
 * signup event) and asks GitHub for the username, so nobody types one in and nobody can claim
 * another's through editable profile metadata. A Google sign-in names nobody publicly, so the same
 * route mints a handle for it (`gots-xxxxxx`, renamed later with `POST name` to anything no GitHub
 * account holds). Their hosts (the Gots plugin) then report counts: tokens by day, model and
 * permission mode, never a prompt, a repo or a path.
 *
 * Two stores keep it apart. The registry store holds what must stay private (which account joined,
 * from which provider, and each host's own report); the community store holds the public aggregate,
 * one record per name, which `GET board` summarises. A name is the only key or value in either that
 * names a person, and leaving deletes the lot.
 */

import { GITHUB_ID } from "./identity-events.ts"
import { modelKeys, type Catalog } from "./models-dev.ts"
import { resolveHost, type RegistryStore } from "./registry.ts"

export const MODES = ["plan", "auto", "accept_edits", "chat"] as const
export type Mode = (typeof MODES)[number]
/** Modes the app no longer has, folded into `auto` so a historic row still adds up. */
const LEGACY_MODES: Record<string, Mode> = { theseus: "auto", goal: "auto" }

/** A reported mode as the board counts it, or null for one it doesn't know. */
export function modeOf(raw: string): Mode | null {
  const mode = LEGACY_MODES[raw] ?? raw
  return (MODES as readonly string[]).includes(mode) ? (mode as Mode) : null
}

export const KINDS = ["input", "output", "cacheWrite", "cacheRead"] as const
export type Kind = (typeof KINDS)[number]

export type Counts = Record<Kind, number> & { calls: number }
/** One day, by normalised model id and then permission mode. */
export type Day = Record<string, Partial<Record<Mode, Counts>>>
/** UTC dates (`YYYY-MM-DD`) to what happened that day. */
export type Days = Record<string, Day>

/** UTC dates to tokens by provider (Hermes's slug) and then normalised model id. */
export type ProviderDays = Record<string, Record<string, Record<string, number>>>

/** The public record of one username. */
export interface Member {
  login: string
  days: Days
  /** Absent on a record from before providers were counted, and for a host on an older plugin. */
  providers?: ProviderDays
  /**
   * Which sign-in named this person: a GitHub login is a GitHub account's own, and a minted name is
   * a Google account's. Absent on a record from before Gots had two providers.
   */
  via?: "github" | "google"
  updatedAt: number
}

export type Caller =
  | { kind: "user"; userId: string; provider?: string; githubId?: string }
  | { kind: "device"; userId: string; provider?: string }
  | { kind: "host"; token: string }
  | null

export interface CommunityContext {
  /** Public aggregates: `users/<login>` and the cached `board`. */
  store: RegistryStore
  /** The registry's store: host tokens, and what stays private about who joined. */
  registry: RegistryStore
  caller: Caller
  /** The username behind a GitHub account id; null when GitHub doesn't know it. */
  github: (id: string) => Promise<string | null>
  /**
   * The model ids models.dev lists, or null when the catalogue couldn't be read — in which case
   * nothing is filtered and a report is taken as it always was. Absent in a caller with no
   * catalogue to hand, which is the same as unreadable.
   */
  catalog?: () => Promise<Catalog | null>
  /**
   * Whether GitHub has an account by this login — the board's names are GitHub logins, so a name
   * minted for a Google account may not take one. Null where GitHub couldn't be asked. Absent in a
   * caller with no GitHub to hand, which reads as nobody holding it.
   */
  githubHas?: (login: string) => Promise<boolean | null>
  now?: number
}

/** One person's tokens, split by the period's top models (`topModels`) and the rest. */
export interface Row {
  login: string
  total: number
  models: Record<string, number>
  others: number
  /** Which sign-in named them, so the board knows whose picture it can show (`via` on `Member`). */
  via?: "github" | "google"
}

export interface ModelRow {
  model: string
  tokens: number
  users: number
  modes: Record<Mode, number>
}

/** One provider: its tokens split by its own five most used models and the rest. */
export interface ProviderRow {
  provider: string
  tokens: number
  users: number
  models: { model: string; tokens: number }[]
  others: number
}

export type PeriodId = "today" | "week" | "month"

export interface Board {
  /** The board's shape; a cached board of another is built again. */
  version: number
  updatedAt: number
  periods: Record<
    PeriodId,
    { topModels: string[]; tokens: Row[]; models: ModelRow[]; providers: ProviderRow[] }
  >
}

export const BOARD_VERSION = 5

/** Days kept per member, and the longest period the board shows. */
export const KEEP_DAYS = 35
const PERIOD_DAYS: Record<PeriodId, number> = { today: 1, week: 7, month: 30 }
const BOARD_TTL_MS = 5 * 60_000
const REPORT_GAP_MS = 30_000
const TOKENS_ROWS = 50
const MODEL_ROWS = 20
const TOP_MODELS = 5
const PROVIDER_ROWS = 10
const MAX_PROVIDERS_PER_DAY = 12
const MAX_BYTES = 256 * 1024
const MAX_MODELS_PER_DAY = 24
/** A day no host gets near: a held-back day is dropped, not the report. */
const MAX_DAY_TOKENS = 5_000_000_000
const MAX_DAY_CALLS = 2_000_000
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const MODEL = /^[a-z0-9][a-z0-9._:+-]{0,63}$/

interface Account {
  login: string
  joinedAt: number
  /** Which sign-in named them; absent on a record from when GitHub was the only provider. */
  via?: "github" | "google"
  /**
   * The GitHub login this account's own GitHub sign-in proved, once one has reached it. Kept here so a
   * name Gots chose can be changed to it, and back, without asking GitHub again (ADR 0208).
   */
  github?: string
  /**
   * Whether Gots has named this account at any point, which is what makes its name the person's to
   * change. A GitHub login proved at sign-in is GitHub's, and an account never named by Gots keeps it.
   */
  minted?: boolean
}

interface Report {
  days: Days
  providers?: ProviderDays
  at: number
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } })
}

const error = (message: string, status: number) => json({ error: message }, status)

async function read<T>(store: RegistryStore, key: string) {
  const entry = await store.getWithMetadata(key, { type: "json" })
  return entry ? (entry.data as T) : null
}

export function emptyCounts(): Counts {
  return { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, calls: 0 }
}

export const sum = (counts: Counts) =>
  counts.input + counts.output + counts.cacheWrite + counts.cacheRead

/** `YYYY-MM-DD` in UTC, `back` days before `now`. */
export function dateOf(now: number, back = 0) {
  return new Date(now - back * 86_400_000).toISOString().slice(0, 10)
}

/**
 * One model as the board names it: lower case and without the provider's prefix, so the same model
 * through OpenRouter and straight from its maker counts once. Null for anything that isn't a model
 * id, so a custom endpoint's odd name never reaches the board.
 */
export function modelName(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const name = raw.trim().toLowerCase().split("/").pop() ?? ""
  return MODEL.test(name) ? name : null
}

/** The catalogue a caller has, or null when it has none or it couldn't be read: nothing is filtered. */
const catalogOf = async (ctx: CommunityContext): Promise<Catalog | null> =>
  (await ctx.catalog?.()) ?? null

/**
 * The name the board counts a model under: the catalogue's own spelling (`models-dev.ts`), so a host
 * that respells a real id — `Claude.opus-5-5`, or a snapshot like `claude-opus-5-5-20250929` — lands on
 * a name the catalogue lists. Undefined for a model no catalogue knows: a host's own word is all that
 * name is, and the board doesn't count what nobody can look up. Without a catalogue the host's name
 * is the answer, since nothing can be checked and nothing is filtered.
 */
function servedAs(model: string, catalog?: Catalog | null): string | undefined {
  if (!catalog) return model
  for (const key of modelKeys(model)) {
    const served = catalog.models.get(key)
    if (served) return served
  }
  return undefined
}

/**
 * Provider slugs Hermes reports that models.dev spells otherwise or doesn't list at all — `nous` for
 * the Nous portal, `openai-codex` for a ChatGPT plan, `together` for Together AI. They are counted by
 * name because the catalogue can't vouch for them, and losing a real provider to a spelling is worse
 * than this list being short.
 */
const HERMES_PROVIDERS = new Set(["nous", "openai-codex", "together"])

/** The one provider a host sends when the hook named none. A fixed word, never a person's text. */
const NO_PROVIDER = "unknown"

/**
 * A provider as the board names it, or null when it can't stand behind the name. Lower case; nothing
 * at all for a custom endpoint — `custom` itself or `custom:acme` — since a person's own address is
 * not a provider; and, when there is a catalogue, only a provider it lists (or Hermes's own few), so
 * the board can never be made to draw an advertisement in that field. Without a catalogue nothing can
 * be checked and the host's own slug stands, as it always has.
 */
function providerName(raw: unknown, catalog?: Catalog | null): string | null {
  if (typeof raw !== "string") return null
  const name = raw.trim().toLowerCase()
  if (name.split(":", 1)[0] === "custom" || !MODEL.test(name)) return null
  if (!catalog) return name
  const vouched = name === NO_PROVIDER || HERMES_PROVIDERS.has(name) || catalog.providers.has(name)
  return vouched ? name : null
}

function count(value: unknown, max: number): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > max) {
    return null
  }
  return value
}

function cleanCounts(value: unknown): Counts | null {
  if (!value || typeof value !== "object") return null
  const input = value as Record<string, unknown>
  const counts = emptyCounts()
  for (const kind of KINDS) {
    const n = count(input[kind], MAX_DAY_TOKENS)
    if (n === null) return null
    counts[kind] = n
  }
  const calls = count(input.calls, MAX_DAY_CALLS)
  if (calls === null) return null
  counts.calls = calls
  return counts
}

/**
 * A host's report, cleaned: only dates in the window, only models and modes the board knows, only
 * whole non-negative counts. A day that doesn't add up to a believable figure is held back, so one
 * bad number never costs the rest. A model the catalogue doesn't list (`catalog`) doesn't count.
 */
export function cleanDays(
  value: unknown,
  now: number,
  catalog?: Catalog | null,
): { days: Days; heldBack: string[] } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const oldest = dateOf(now, KEEP_DAYS - 1)
  const newest = dateOf(now, -1)
  const days: Days = {}
  const heldBack: string[] = []
  const entries = Object.entries(value as Record<string, unknown>)
  if (entries.length > KEEP_DAYS + 2) return null
  for (const [date, models] of entries) {
    if (!DATE.test(date) || date < oldest || date > newest) continue
    if (!models || typeof models !== "object" || Array.isArray(models)) return null
    const day: Day = {}
    let tokens = 0
    let calls = 0
    for (const [raw, modes] of Object.entries(models as Record<string, unknown>)) {
      const name = modelName(raw)
      const model = name && servedAs(name, catalog)
      if (!model || !modes || typeof modes !== "object") continue
      for (const [raw, rawCounts] of Object.entries(modes as Record<string, unknown>)) {
        const mode = modeOf(raw)
        if (!mode) continue
        const counts = cleanCounts(rawCounts)
        if (!counts) return null
        const slot = (day[model] ??= {})
        const into = (slot[mode] ??= emptyCounts())
        for (const kind of KINDS) into[kind] += counts[kind]
        into.calls += counts.calls
        tokens += sum(counts)
        calls += counts.calls
      }
    }
    if (Object.keys(day).length > MAX_MODELS_PER_DAY) return null
    if (tokens > MAX_DAY_TOKENS || calls > MAX_DAY_CALLS) heldBack.push(date)
    else if (tokens > 0) days[date] = day
  }
  return { days, heldBack }
}

/**
 * A host's tokens by provider, cleaned like its days. An older plugin sends none, and a shape that
 * can't be read is dropped without costing the rest of the report. A custom endpoint names no
 * provider, and a model the catalogue doesn't list counts for none.
 */
export function cleanProviders(
  value: unknown,
  now: number,
  catalog?: Catalog | null,
): ProviderDays {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  const oldest = dateOf(now, KEEP_DAYS - 1)
  const newest = dateOf(now, -1)
  const out: ProviderDays = {}
  const entries = Object.entries(value as Record<string, unknown>)
  if (entries.length > KEEP_DAYS + 2) return {}
  for (const [date, providers] of entries) {
    if (!DATE.test(date) || date < oldest || date > newest) continue
    if (!providers || typeof providers !== "object" || Array.isArray(providers)) continue
    const day: Record<string, Record<string, number>> = {}
    let tokens = 0
    for (const [raw, models] of Object.entries(providers as Record<string, unknown>)) {
      const provider = providerName(raw, catalog)
      if (!provider || !models || typeof models !== "object") continue
      for (const [rawModel, rawTokens] of Object.entries(models as Record<string, unknown>)) {
        const spelled = modelName(rawModel)
        const model = spelled && servedAs(spelled, catalog)
        const n = count(rawTokens, MAX_DAY_TOKENS)
        if (!model || !n) continue
        const slot = (day[provider] ??= {})
        slot[model] = (slot[model] ?? 0) + n
        tokens += n
      }
    }
    const names = Object.keys(day)
    if (names.length > MAX_PROVIDERS_PER_DAY) continue
    if (names.some((name) => Object.keys(day[name]!).length > MAX_MODELS_PER_DAY)) continue
    if (tokens > 0 && tokens <= MAX_DAY_TOKENS) out[date] = day
  }
  return out
}

/** Every host's provider days of one account, added together and cut to the window. */
export function mergeProviders(reports: ProviderDays[], now: number): ProviderDays {
  const oldest = dateOf(now, KEEP_DAYS - 1)
  const merged: ProviderDays = {}
  for (const days of reports) {
    for (const [date, providers] of Object.entries(days)) {
      if (date < oldest) continue
      const day = (merged[date] ??= {})
      for (const [provider, models] of Object.entries(providers)) {
        const slot = (day[provider] ??= {})
        for (const [model, n] of Object.entries(models)) slot[model] = (slot[model] ?? 0) + n
      }
    }
  }
  return merged
}

/** Adds one day's counts into another. */
function addDay(into: Day, from: Day) {
  for (const [model, modes] of Object.entries(from)) {
    const slot = (into[model] ??= {})
    for (const [raw, counts] of Object.entries(modes) as [string, Counts][]) {
      const mode = modeOf(raw)
      if (!mode) continue
      const target = (slot[mode] ??= emptyCounts())
      for (const kind of KINDS) target[kind] += counts[kind]
      target.calls += counts.calls
    }
  }
}

/** Every host's days of one account, added together and cut to the window. */
export function mergeReports(reports: Days[], now: number): Days {
  const oldest = dateOf(now, KEEP_DAYS - 1)
  const merged: Days = {}
  for (const days of reports) {
    for (const [date, day] of Object.entries(days)) {
      if (date < oldest) continue
      addDay((merged[date] ??= {}), day)
    }
  }
  return merged
}

function empty(): Record<Mode, number> {
  return Object.fromEntries(MODES.map((mode) => [mode, 0])) as Record<Mode, number>
}

/**
 * The board for a set of members: who spent the most, and which models carry the tokens. Each
 * person's tokens are split by the period's five most used models, so their bars share one legend.
 * A custom provider and a model the catalogue doesn't list (`catalog`) are served to nobody, whatever
 * a member record still holds.
 */
export function buildBoard(members: Member[], now: number, catalog?: Catalog | null): Board {
  const periods = {} as Board["periods"]
  for (const period of Object.keys(PERIOD_DAYS) as PeriodId[]) {
    const since = dateOf(now, PERIOD_DAYS[period] - 1)
    const people: {
      login: string
      via?: Member["via"]
      total: number
      byModel: Map<string, number>
    }[] = []
    const models = new Map<
      string,
      { tokens: number; users: Set<string>; modes: Record<Mode, number> }
    >()
    for (const member of members) {
      const person = {
        login: member.login,
        via: member.via,
        total: 0,
        byModel: new Map<string, number>(),
      }
      for (const [date, day] of Object.entries(member.days)) {
        if (date < since) continue
        for (const [spelled, modes] of Object.entries(day)) {
          const model = servedAs(spelled, catalog)
          if (!model) continue
          const entry = models.get(model) ?? { tokens: 0, users: new Set<string>(), modes: empty() }
          for (const [raw, counts] of Object.entries(modes) as [string, Counts][]) {
            // A record stored before a mode was renamed still counts, under its new name.
            const mode = modeOf(raw)
            if (!mode) continue
            const tokens = sum(counts)
            if (tokens <= 0) continue
            person.total += tokens
            person.byModel.set(model, (person.byModel.get(model) ?? 0) + tokens)
            entry.tokens += tokens
            entry.modes[mode] += tokens
            entry.users.add(member.login)
          }
          models.set(model, entry)
        }
      }
      if (person.total > 0) people.push(person)
    }
    const ranked = [...models]
      .filter(([, entry]) => entry.tokens > 0)
      .map(([model, entry]) => ({
        model,
        tokens: entry.tokens,
        users: entry.users.size,
        modes: entry.modes,
      }))
      .sort((a, b) => b.tokens - a.tokens || a.model.localeCompare(b.model))
    const topModels = ranked.slice(0, TOP_MODELS).map((row) => row.model)
    const tokens = people
      .sort((a, b) => b.total - a.total || a.login.localeCompare(b.login))
      .slice(0, TOKENS_ROWS)
      .map(({ login, via, total, byModel }) => {
        const row: Row = { login, total, models: {}, others: 0, ...(via ? { via } : {}) }
        for (const [model, n] of byModel) {
          if (topModels.includes(model)) row.models[model] = n
          else row.others += n
        }
        return row
      })
    periods[period] = {
      topModels,
      tokens,
      models: ranked.slice(0, MODEL_ROWS),
      providers: providerRows(members, since, catalog),
    }
  }
  return { version: BOARD_VERSION, updatedAt: now, periods }
}

/** Top providers since a date, each split by its own five most used models and the rest. */
function providerRows(members: Member[], since: string, catalog?: Catalog | null): ProviderRow[] {
  const providers = new Map<string, { models: Map<string, number>; users: Set<string> }>()
  for (const member of members) {
    for (const [date, day] of Object.entries(member.providers ?? {})) {
      if (date < since) continue
      for (const [raw, models] of Object.entries(day)) {
        const provider = providerName(raw, catalog)
        if (!provider) continue
        const entry = providers.get(provider) ?? { models: new Map(), users: new Set<string>() }
        for (const [spelled, n] of Object.entries(models)) {
          const model = servedAs(spelled, catalog)
          if (!model || n <= 0) continue
          entry.models.set(model, (entry.models.get(model) ?? 0) + n)
          entry.users.add(member.login)
        }
        providers.set(provider, entry)
      }
    }
  }
  return [...providers]
    .map(([provider, entry]) => {
      const models = [...entry.models]
        .map(([model, tokens]) => ({ model, tokens }))
        .sort((a, b) => b.tokens - a.tokens || a.model.localeCompare(b.model))
      const tokens = models.reduce((sum, row) => sum + row.tokens, 0)
      const top = models.slice(0, TOP_MODELS)
      const others = tokens - top.reduce((sum, row) => sum + row.tokens, 0)
      return { provider, tokens, users: entry.users.size, models: top, others }
    })
    .filter((row) => row.tokens > 0)
    .sort((a, b) => b.tokens - a.tokens || a.provider.localeCompare(b.provider))
    .slice(0, PROVIDER_ROWS)
}

async function body(req: Request): Promise<Record<string, unknown> | null> {
  const raw = await req.text()
  if (raw.length > MAX_BYTES) return null
  try {
    const value = JSON.parse(raw)
    return value && typeof value === "object" && !Array.isArray(value) ? value : null
  } catch {
    return null
  }
}

const accountKey = (userId: string) => `users/${userId}/community`
const ownerKey = (login: string) => `community/owners/${login.toLowerCase()}`
const reportKey = (userId: string, hostId: string) => `community/reports/${userId}/${hostId}`
const memberKey = (login: string) => `users/${login.toLowerCase()}`

/** What a name a Google account asked for came to: the name, or the words and the status of a no. */
type Claim = { login: string } | { refusal: [string, number] }

/**
 * A name this board may show for a Google account: shaped like a login, neither a member's nor an
 * owner's already, and — where the board can ask GitHub — no GitHub account's, since a GitHub login
 * belongs to somebody and the board shows nothing that says who verified it.
 */
async function claimName(ctx: CommunityContext, asked: string): Promise<Claim> {
  const login = asked.trim().toLowerCase()
  if (!LOGIN.test(login)) return { refusal: ["That isn't a name the board can show.", 422] }
  if ((await read(ctx.registry, ownerKey(login))) || (await read(ctx.store, memberKey(login)))) {
    return { refusal: ["That name is taken.", 409] }
  }
  if (ctx.githubHas) {
    let held: boolean | null
    try {
      held = await ctx.githubHas(login)
    } catch {
      return { refusal: ["GitHub didn't answer. Try again in a minute.", 502] }
    }
    if (held !== false) {
      return held
        ? { refusal: ["That name belongs to a GitHub account.", 409] }
        : { refusal: ["GitHub didn't answer. Try again in a minute.", 502] }
    }
  }
  return { login }
}

const NAME_CHARS = "0123456789abcdefghijklmnopqrstuvwxyz"

/**
 * Takes a name for this account, create-only, so two accounts reaching for the same one at the same
 * moment can't both land: the loser is answered by `claimOwner` returning false, and the caller says
 * the name is taken. True also where the name is already this account's.
 */
async function claimOwner(ctx: CommunityContext, login: string, userId: string): Promise<boolean> {
  const written = await ctx.registry.setJSON(ownerKey(login), { userId }, { onlyIfNew: true })
  if (written.modified) return true
  const held = await read<{ userId: string }>(ctx.registry, ownerKey(login))
  return held?.userId === userId
}

/**
 * A name nobody here holds, for a Google account that asked for none: `gots-` and six characters, so
 * joining stays one tap. GitHub is not asked about this shape — it is Gots's own, and a name that
 * turns out to be a GitHub login can be changed in Settings.
 */
async function mintName(ctx: CommunityContext): Promise<string | null> {
  for (let attempt = 0; attempt < 6; attempt++) {
    let login = "gots-"
    for (const byte of crypto.getRandomValues(new Uint8Array(6))) login += NAME_CHARS[byte % 36]
    const taken =
      (await read(ctx.registry, ownerKey(login))) || (await read(ctx.store, memberKey(login)))
    if (!taken) return login
  }
  return null
}

/**
 * A name minted and claimed in one go. Another account can take a drawn name between the read that
 * found it free and the write that claims it, and the account joining never asked for that name, so
 * a name lost that way is drawn again rather than answered as though they had chosen it.
 */
async function mintFor(ctx: CommunityContext, userId: string): Promise<string | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const minted = await mintName(ctx)
    if (!minted) return null
    if (await claimOwner(ctx, minted, userId)) return minted
  }
  return null
}

/**
 * The server-managed GitHub user id (`app_metadata.github_id`) for a direct GitHub sign-in, or null
 * for device sessions, other providers, or sign-ins without a stamped id.
 */
function verifiedGithubId(caller: Extract<Caller, { kind: "user" | "device" }>): string | null {
  if (caller.kind !== "user" || caller.provider !== "github") return null
  return typeof caller.githubId === "string" && GITHUB_ID.test(caller.githubId)
    ? caller.githubId
    : null
}

/**
 * The GitHub login this sign-in proves, written onto the account the first time one reaches it. Null
 * where the caller isn't a direct GitHub sign-in, where Identity gave no server-managed GitHub id,
 * or where GitHub didn't answer: the switch simply isn't offered, and the name the board has keeps
 * working.
 */
async function learned(
  ctx: CommunityContext,
  caller: Extract<Caller, { kind: "user" | "device" }>,
  account: Account,
): Promise<string | null> {
  if (account.github) return account.github
  const id = verifiedGithubId(caller)
  if (!id) return null
  let login: string | null
  try {
    login = await ctx.github(id)
  } catch {
    return null
  }
  if (!login || !LOGIN.test(login)) return null
  await ctx.registry.setJSON(accountKey(caller.userId), {
    ...account,
    github: login,
  } satisfies Account)
  return login
}

/**
 * Takes an account off the board: its public row, the private record, the name it held and every
 * host's last report. The leave route asks for it, and the account resolver asks for it on behalf of
 * an identity an address has settled away from, whose row nothing could reach again (ADR 0209).
 */
export async function leaveBoard(
  stores: Pick<CommunityContext, "store" | "registry">,
  userId: string,
): Promise<void> {
  const account = await read<Account>(stores.registry, accountKey(userId))
  if (!account) return
  // The name's keys go only while the name is still this account's: one claimed since is another's.
  const owner = await read<{ userId: string }>(stores.registry, ownerKey(account.login))
  const mine = !owner || owner.userId === userId
  if (mine) await stores.store.delete(memberKey(account.login))
  await stores.store.delete("board")
  const prefix = `community/reports/${userId}/`
  for (const { key } of (await stores.registry.list({ prefix })).blobs) {
    await stores.registry.delete(key)
  }
  if (mine) await stores.registry.delete(ownerKey(account.login))
  await stores.registry.delete(accountKey(userId))
}

async function recompute(
  ctx: CommunityContext,
  userId: string,
  login: string,
  now: number,
  catalog?: Catalog | null,
  via?: Member["via"],
) {
  const reports: Days[] = []
  const providers: ProviderDays[] = []
  const prefix = `community/reports/${userId}/`
  for (const { key } of (await ctx.registry.list({ prefix })).blobs) {
    const hostId = key.slice(prefix.length)
    // A host that was removed no longer counts, whatever it last reported.
    if (!(await read(ctx.registry, `users/${userId}/hosts/${hostId}`))) {
      await ctx.registry.delete(key)
      continue
    }
    const report = await read<Report>(ctx.registry, key)
    if (report) {
      // A stored report is folded through today's rules rather than trusted as it was stored: what
      // the board counts changes under it (`custom` stopped being a provider, an unlisted model
      // stopped counting), and a member record is only as clean as the rules that wrote it.
      reports.push(cleanDays(report.days, now, catalog)?.days ?? {})
      providers.push(cleanProviders(report.providers ?? {}, now, catalog))
    }
  }
  const member: Member = {
    login,
    days: mergeReports(reports, now),
    providers: mergeProviders(providers, now),
    ...(via ? { via } : {}),
    updatedAt: now,
  }
  await ctx.store.setJSON(memberKey(login), member)
}

async function board(ctx: CommunityContext, now: number): Promise<Board> {
  const cached = await read<Board>(ctx.store, "board")
  if (cached && cached.version === BOARD_VERSION && now - cached.updatedAt < BOARD_TTL_MS) {
    return cached
  }
  // Read here, not by the caller: a board answered from its cache asks the catalogue for nothing.
  const catalog = await catalogOf(ctx)
  const oldest = dateOf(now, KEEP_DAYS - 1)
  const members: Member[] = []
  for (const { key } of (await ctx.store.list({ prefix: "users/" })).blobs) {
    const member = await read<Member>(ctx.store, key)
    if (!member) continue
    const live = Object.keys(member.days).some((date) => date >= oldest)
    if (live) members.push(member)
    // Nothing in the window: the host stopped reporting, so the record is only weight.
    else await ctx.store.delete(key)
  }
  const fresh = buildBoard(members, now, catalog)
  await ctx.store.setJSON("board", fresh)
  return fresh
}

/**
 * The summed tokens of one member over each period, for the app's own standing — under the same
 * rules the board counts by, so a record written before them can't say one number here and another
 * there.
 */
function standing(member: Member | null, now: number, catalog?: Catalog | null) {
  const out = {} as Record<PeriodId, number>
  for (const period of Object.keys(PERIOD_DAYS) as PeriodId[]) {
    const since = dateOf(now, PERIOD_DAYS[period] - 1)
    let total = 0
    for (const [date, day] of Object.entries(member?.days ?? {})) {
      if (date < since) continue
      for (const [spelled, modes] of Object.entries(day)) {
        const model = servedAs(spelled, catalog)
        if (!model) continue
        for (const counts of Object.values(modes)) total += sum(counts)
      }
    }
    out[period] = total
  }
  return out
}

export async function handleCommunity(req: Request, ctx: CommunityContext) {
  const now = ctx.now ?? Date.now()
  const route = new URL(req.url).searchParams.get("route") ?? ""
  const op = `${req.method} ${route}`

  if (op === "GET board") {
    return json(await board(ctx, now), 200, {
      "Cache-Control": "public, max-age=60",
      "Access-Control-Allow-Origin": "*",
    })
  }

  const { caller } = ctx
  // A host credential authorises only reading the joined state and sending a report; legacy host
  // tokens stay refused with 410.
  if (caller?.kind === "host") {
    const auth = await resolveHost(ctx.registry, caller.token)
    if (auth.kind === "retired") return error("Host links are retired", 410)
    if (auth.kind === "unknown") return error("This host isn't linked", 401)
    if (!["GET community", "POST report"].includes(op)) return error("Not found", 404)
    const { userId, hostId } = auth
    const account = await read<Account>(ctx.registry, accountKey(userId))

    if (op === "GET community") return json({ enabled: Boolean(account) })

    if (op === "POST report") {
      // Counts are only taken from accounts that joined; anything else is asked not to send them.
      if (!account) return error("This account hasn't joined the leaderboard", 403)
      // A body that can't be read, or a host sending too often, costs no catalogue read: the ids are
      // a fetched resource, and this is a public endpoint.
      const input = await body(req)
      if (!input) return error("Invalid report", 400)
      // The gap is the report row's own `at`, read where the throttle key used to be: a public
      // endpoint gains no write and no shared record beyond the report it is already given.
      const last = await read<Report>(ctx.registry, reportKey(userId, hostId))
      if (last && now - last.at < REPORT_GAP_MS) return error("Slow down", 429)
      const catalog = await catalogOf(ctx)
      const cleaned = cleanDays(input.days, now, catalog)
      if (!cleaned) return error("Invalid report", 400)
      await ctx.registry.setJSON(reportKey(userId, hostId), {
        days: cleaned.days,
        providers: cleanProviders(input.providers, now, catalog),
        at: now,
      } satisfies Report)
      await recompute(ctx, userId, account.login, now, catalog, account.via)
      return json({ ok: true, heldBack: cleaned.heldBack })
    }

    return error("Not found", 404)
  }

  if (caller?.kind !== "user" && caller?.kind !== "device") return error("Sign in first", 401)
  const { userId } = caller
  const account = await read<Account>(ctx.registry, accountKey(userId))

  const joined = async (
    login: string,
    via?: Member["via"],
    github?: string | null,
    minted?: boolean,
  ) => {
    const member = await read<Member>(ctx.store, memberKey(login))
    return json({
      joined: true,
      login,
      via: via ?? member?.via ?? "github",
      ...(github ? { github } : {}),
      ...((minted ?? account?.minted) ? { minted: true } : {}),
      totals: standing(member, now, await catalogOf(ctx)),
    })
  }

  if (op === "GET me") {
    if (!account) return json({ joined: false })
    // A direct GitHub sign-in that reaches this account is the proof its login is theirs, so it is
    // kept the first time one does: the name can then be changed to it, or from it (`learned`).
    const github = account.github ?? (await learned(ctx, caller, account))
    return joined(account.login, account.via, github)
  }

  if (op === "POST join") {
    if (account) return joined(account.login, account.via, await learned(ctx, caller, account))
    // A Google sign-in names nobody publicly, so the name is asked for or minted here.
    if (caller.provider === "google") {
      const input = await body(req)
      const asked = typeof input?.login === "string" ? input.login : ""
      let login: string | null
      if (asked.trim()) {
        const claim = await claimName(ctx, asked)
        if ("refusal" in claim) return error(...claim.refusal)
        login = claim.login
        // One name, one account, as a GitHub login is one GitHub account's.
        if (!(await claimOwner(ctx, login, userId))) return error("That name is taken.", 409)
      } else {
        login = await mintFor(ctx, userId)
      }
      if (!login) return error("Couldn't find a free name. Try again.", 503)
      await ctx.registry.setJSON(accountKey(userId), {
        login,
        joinedAt: now,
        via: "google",
        minted: true,
      } satisfies Account)
      return joined(login, "google", null, true)
    }
    if (caller.kind !== "user" || caller.provider !== "github") {
      return error("Sign in with GitHub directly to join the leaderboard.", 403)
    }
    const id = verifiedGithubId(caller)
    if (!id) return error("Couldn't read your GitHub account from your sign-in.", 422)
    let login: string | null
    try {
      login = await ctx.github(id)
    } catch {
      return error("GitHub didn't answer. Try again in a minute.", 502)
    }
    if (!login || !LOGIN.test(login)) return error("Couldn't read your GitHub username.", 502)
    // One GitHub account, one place on the board, however many Netlify sign-ins it has.
    if (!(await claimOwner(ctx, login, userId))) {
      return error("This GitHub account is already on the leaderboard from another sign-in.", 409)
    }
    await ctx.registry.setJSON(accountKey(userId), {
      login,
      joinedAt: now,
      via: "github",
      github: login,
    } satisfies Account)
    return joined(login, "github", login)
  }

  // A name Gots chose is the person's to change, and the login their own GitHub sign-in proved is
  // theirs to show or put away. An account GitHub named at sign-in keeps the login it signed in with.
  if (op === "POST name") {
    if (!account) return error("This account hasn't joined the leaderboard", 403)
    const github = account.github ?? (await learned(ctx, caller, account))
    const named = account.minted === true || (account.via ?? "github") === "google"
    if (!named) return error("This account is shown by its GitHub username.", 409)
    const input = await body(req)
    const asked = typeof input?.login === "string" ? input.login : ""
    if (asked.trim().toLowerCase() === account.login)
      return joined(account.login, account.via, github)
    // The login GitHub proved is allowed although GitHub holds it: it is where this account proved it.
    const own = Boolean(github) && asked.trim().toLowerCase() === github
    let next: string
    if (own) {
      if (await read(ctx.store, memberKey(github!))) return error("That name is taken.", 409)
      next = github!
    } else {
      const claim = await claimName(ctx, asked)
      if ("refusal" in claim) return error(...claim.refusal)
      next = claim.login
    }
    // The new name is taken before the old one goes, so a rename never leaves the account nameless.
    if (!(await claimOwner(ctx, next, userId))) return error("That name is taken.", 409)
    const via: Member["via"] = own ? "github" : "google"
    // The public record moves with the name and keeps its counts; the old name's keys go with it.
    const member = await read<Member>(ctx.store, memberKey(account.login))
    if (member) {
      await ctx.store.setJSON(memberKey(next), { ...member, login: next, via })
      await ctx.store.delete(memberKey(account.login))
    }
    await ctx.store.delete("board")
    await ctx.registry.delete(ownerKey(account.login))
    await ctx.registry.setJSON(accountKey(userId), {
      login: next,
      joinedAt: account.joinedAt,
      via,
      minted: true,
      ...(github ? { github } : {}),
    } satisfies Account)
    return joined(next, via, github, true)
  }

  if (op === "POST leave") {
    await leaveBoard(ctx, userId)
    return json({ joined: false })
  }

  return error("Not found", 404)
}
