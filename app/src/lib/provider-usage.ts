/**
 * What a provider account has left, read from the windows its host reports: how much of a window is
 * left, whether it lasts until it resets, and what the accounts add up to. Every rule reads the
 * data's own fields and never a provider's name or a window's label, so a provider the host learns to
 * read later needs nothing here.
 */
import { dateWords, timeWords } from "./format.ts"

/** One limit, as the host's `usage` route serves it. */
export interface UsageWindow {
  /** The provider's own name for it, as Hermes words it. */
  label: string
  usedPercent: number
  /** When it fills again. A limit without one is a balance or a cap that never resets. */
  resetsAt?: number
  /** How long the window runs. Without it there is no pace to judge. */
  lengthMs?: number
  /** `model` caps one family of models, so spending it never means the account is out. */
  scope?: "account" | "model"
  detail?: string
}

/** Why an account's numbers are missing or old. */
export type UsageProblem = "throttled" | "key" | "failed"

export interface UsageAccount {
  id: string
  /** The host's id for the provider, which picks its mark. */
  provider: string
  name: string
  plan?: string
  /** What the host calls the login: the label it was added with, or the email it signed in as. */
  login?: string
  /** Set by `withTags` where a provider has several accounts: what tells this one from its twins. */
  tag?: string
  /** Set with `tag`: which of the provider's accounts this is, from 0, in the host's order. */
  twin?: number
  /** The bots that run on this login. */
  bots: string[]
  windows: UsageWindow[]
  /** The label of the window that answers whether the account can still run, as the host judged it. */
  deciding?: string
  /** Money and extras that are not windows: a balance, extra usage. */
  facts: { label: string; value: string }[]
  problem?: UsageProblem
  /** When these numbers were read, where that is not now. */
  readAt?: number
}

/** At or under this much left, a window is running low. */
export const LOW_LEFT = 20
/** A pace read off the first moments of a window swings wildly, so it waits for this share of it. */
const PACE_FROM = 0.1

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** The whole percent left. Nothing reads as spent until it is, or as full once some is used up. */
export function leftOf({ usedPercent }: UsageWindow): number {
  if (usedPercent >= 100) return 0
  return Math.min(100, Math.max(1, Math.round(100 - usedPercent)))
}

export type Standing = "out" | "low" | "room"

export function standingOf(window: UsageWindow): Standing {
  const left = leftOf(window)
  return left === 0 ? "out" : left <= LOW_LEFT ? "low" : "room"
}

export interface Pace {
  /** What would be left now had the window been spent evenly. */
  evenLeft: number
  /** When it runs out if spending goes on like this, where that is before it resets. */
  runsOutAt?: number
}

/** How a window's spending compares with an even one, where the host says how long it runs. */
export function paceOf(window: UsageWindow, now: number): Pace | undefined {
  const { resetsAt, lengthMs, usedPercent } = window
  if (!resetsAt || !lengthMs) return undefined
  const elapsed = Math.min(lengthMs, Math.max(0, now - (resetsAt - lengthMs)))
  const evenLeft = 100 - (elapsed / lengthMs) * 100
  if (usedPercent <= 0 || usedPercent >= 100 || elapsed < lengthMs * PACE_FROM) return { evenLeft }
  const runsOutAt = now + ((100 - usedPercent) * elapsed) / usedPercent
  return runsOutAt < resetsAt ? { evenLeft, runsOutAt } : { evenLeft }
}

/** The limits that can stop the whole account, not just one family of its models. */
const accountWide = (account: UsageAccount) => account.windows.filter((w) => w.scope !== "model")

const tightest = (windows: UsageWindow[]) =>
  windows.toSorted((a, b) => b.usedPercent - a.usedPercent).at(0)

const decidingOf = (account: UsageAccount) =>
  account.windows.find((window) => window.label === account.deciding)

/** The limit an account's tank is filled by: the deciding one, else the one with least left. */
export const tankWindow = (account: UsageAccount): UsageWindow | undefined =>
  decidingOf(account) ?? tightest(accountWide(account))

/** How the account stands by its deciding window; one with none can still run. */
export function accountStanding(account: UsageAccount): Standing | "unread" {
  if (!account.windows.length && !account.facts.length) return "unread"
  const deciding = decidingOf(account)
  return deciding ? standingOf(deciding) : "room"
}

const RANK = { out: 0, low: 1, room: 3, unread: 4 } as const

/**
 * The accounts that need a look first: out, low, on course to run out, then the rest, each kind in
 * the order the host gave it.
 */
export function byNeed(accounts: UsageAccount[], now: number): UsageAccount[] {
  const rank = (account: UsageAccount) => {
    const standing = accountStanding(account)
    return standing === "room" && runsOut(account, now) ? 2 : RANK[standing]
  }
  return accounts.toSorted((a, b) => rank(a) - rank(b))
}

/**
 * Tells apart accounts that share a provider: by the shortest part of the login that differs, else by
 * the bots that run on it, else by number. An account alone on its provider needs no telling.
 */
export function withTags(
  accounts: UsageAccount[],
  botName: (id: string) => string,
): UsageAccount[] {
  const readings: ((account: UsageAccount) => string | undefined)[] = [
    ({ login }) => login?.split("@")[0],
    ({ login }) => login?.split("@")[1],
    ({ login }) => login,
    ({ bots }) => bots.map(botName).join(", "),
  ]
  return accounts.map((account) => {
    const twins = accounts.filter(({ provider }) => provider === account.provider)
    if (twins.length < 2) return account
    const own = readings.find((read) => {
      const words = read(account)
      return words && twins.every((twin) => twin === account || read(twin) !== words)
    })
    const twin = twins.indexOf(account)
    return { ...account, twin, tag: own?.(account) ?? `account ${twin + 1}` }
  })
}

/** An account's name in a sentence, with what tells it from its provider's others. */
export const calledOf = ({ name, tag }: UsageAccount) => (tag ? `${name} (${tag})` : name)

/** A wait in its two largest units: "48m", "2h 10m", "3d 4h". */
export function waitWords(ms: number): string {
  if (ms < HOUR) return `${Math.max(1, Math.floor(ms / MINUTE))}m`
  const [big, small, one, two] = ms < DAY ? [HOUR, MINUTE, "h", "m"] : [DAY, HOUR, "d", "h"]
  const rest = Math.floor((ms % Number(big)) / Number(small))
  return `${Math.floor(ms / Number(big))}${one}${rest ? ` ${rest}${two}` : ""}`
}

/** A moment as you would plan by it: the time today, the day and time this week, else the date. */
export function whenWords(at: number, now: number): string {
  const time = timeWords(at, undefined, { hour: "numeric", minute: "2-digit" })
  if (new Date(at).toDateString() === new Date(now).toDateString()) return time
  if (at - now < 6 * DAY) return `${dateWords(at, undefined, { weekday: "short" })} ${time}`
  return dateWords(at, undefined, { day: "numeric", month: "short" })
}

/** When a limit fills again: how long that is on the day, and the moment itself further out. */
export const refillWords = (at: number, now: number) =>
  at - now < DAY ? `Refills in ${waitWords(at - now)}` : `Refills ${whenWords(at, now)}`

/** How far ahead the week can be read. */
export const AHEAD_MS = 7 * DAY

/**
 * A limit as it would stand at a later moment if spending goes on at its pace. One whose pace isn't
 * known holds until it resets. Past a reset it is full and, where it runs a day or longer, drains
 * again; a shorter one is left full, since nobody spends a 5-hour window round the clock.
 */
export function windowAt(window: UsageWindow, now: number, at: number): UsageWindow {
  const { resetsAt, lengthMs, usedPercent } = window
  if (at <= now || !resetsAt) return window
  const elapsed = lengthMs ? now - (resetsAt - lengthMs) : 0
  const rate = lengthMs && elapsed >= lengthMs * PACE_FROM ? usedPercent / elapsed : 0
  if (at < resetsAt)
    return { ...window, usedPercent: Math.min(100, usedPercent + rate * (at - now)) }
  if (!lengthMs || lengthMs < DAY) return { ...window, usedPercent: 0, resetsAt: undefined }
  const began = resetsAt + Math.floor((at - resetsAt) / lengthMs) * lengthMs
  return {
    ...window,
    usedPercent: Math.min(100, rate * (at - began)),
    resetsAt: began + lengthMs,
  }
}

/** An account as it would stand at a later moment, judged by whichever limit is tightest then. */
export function accountAt(account: UsageAccount, now: number, at: number): UsageAccount {
  if (at <= now) return account
  const later = { ...account, windows: account.windows.map((w) => windowAt(w, now, at)) }
  return account.deciding ? { ...later, deciding: tightest(accountWide(later))?.label } : later
}

/** Whether the host says enough about any limit to look ahead at all. */
export const canLookAhead = (accounts: UsageAccount[]) =>
  accounts.some((account) => account.windows.some((w) => w.resetsAt && w.lengthMs))

/** The stretches of the week ahead an account would spend with nothing left, to the hour. */
export function outSpans(account: UsageAccount, now: number): { from: number; to: number }[] {
  const spans: { from: number; to: number }[] = []
  for (let at = now; at <= now + AHEAD_MS; at += HOUR) {
    if (accountStanding(accountAt(account, now, at)) !== "out") continue
    const last = spans.at(-1)
    if (last?.to === at) last.to = at + HOUR
    else spans.push({ from: at, to: at + HOUR })
  }
  return spans
}

/** The first of an account's own limits to run out before it resets, where its pace says one will. */
function runsOut(account: UsageAccount, now: number): { at: number; early: number } | undefined {
  if (!account.deciding) return undefined
  return accountWide(account)
    .flatMap((w) => {
      const at = paceOf(w, now)?.runsOutAt
      return at && w.resetsAt ? [{ at, early: w.resetsAt - at }] : []
    })
    .toSorted((a, b) => a.at - b.at)
    .at(0)
}

/** What happens next to an account: when it is back, when it runs out, or when it refills. */
export function outlookWords(account: UsageAccount, now: number): string | undefined {
  if (accountStanding(account) === "out") {
    const back = backAt(account)
    return back ? `Out until ${whenWords(back, now)}` : "Out"
  }
  const dry = runsOut(account, now)
  if (dry) return `Runs out ${whenWords(dry.at, now)}`
  const window = tankWindow(account)
  return window?.resetsAt ? refillWords(window.resetsAt, now) : window?.detail
}

const listed = (names: string[]) =>
  names.length < 3
    ? names.join(" and ")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`

/** When a spent account runs again: its last spent account-wide window to reset. */
function backAt(account: UsageAccount): number | undefined {
  const spent = account.windows.filter((w) => w.scope !== "model" && standingOf(w) === "out")
  const resets = spent.map((w) => w.resetsAt)
  return resets.every((at) => at !== undefined) ? Math.max(...resets) : undefined
}

/**
 * The screen's one line: who is out and until when, who will be before their limit resets, who is
 * low or unread, and how the rest stand.
 */
export function usageLead(accounts: UsageAccount[], now: number): { t: string; out?: boolean }[] {
  const read = accounts.filter((account) => accountStanding(account) !== "unread")
  const failed = accounts.filter(
    (account) => account.problem === "failed" && !read.includes(account),
  )
  const out = read.filter((account) => accountStanding(account) === "out")
  const soon = read.flatMap((account) => {
    const dry = accountStanding(account) === "out" ? undefined : runsOut(account, now)
    return dry ? [{ account, ...dry }] : []
  })
  const low = read.filter(
    (account) => accountStanding(account) === "low" && !soon.some((dry) => dry.account === account),
  )
  const parts: { t: string; out?: boolean }[] = out.map((account) => {
    const at = backAt(account)
    return {
      t: `${calledOf(account)} is out${at ? ` until ${whenWords(at, now)}` : ""}. `,
      out: true,
    }
  })
  for (const { account, at, early } of soon)
    parts.push({
      t: `${calledOf(account)} runs out ${whenWords(at, now)}, ${waitWords(early)} before it refills. `,
    })
  if (low.length)
    parts.push({
      t: `${listed(low.map(calledOf))} ${low.length > 1 ? "are" : "is"} running low. `,
    })
  if (failed.length) parts.push({ t: `Couldn’t read ${listed(failed.map(calledOf))}. ` })
  const rest = read.length - out.length - soon.length - low.length
  if (!parts.length && rest) parts.push({ t: "Everything has room." })
  else if (rest) parts.push({ t: rest > 1 ? "The rest have room." : "The other has room." })
  return parts
}

/** The providers a host holds that report no usage, as the line at the list's foot. */
export const silentLine = (names: string[]) =>
  names.length ? `${listed(names)} ${names.length > 1 ? "don’t" : "doesn’t"} report usage.` : ""

/** The accounts each bot falls back to when its own is out, by their ids, in the order it tries them. */
export type Fallbacks = Record<string, string[]>

/** Where a bot goes with its own account out: its first fallback that can run. */
const refuge = (bot: string, accounts: UsageAccount[], fallbacks: Fallbacks) =>
  fallbacks[bot]
    ?.map((id) => accounts.find((account) => account.id === id))
    .find((account) => account && !["out", "unread"].includes(accountStanding(account)))

/** Which bots run on each account as it stands: those of a spent one are on their fallback. */
export function seatsOf(accounts: UsageAccount[], fallbacks: Fallbacks): Record<string, string[]> {
  const seats: Record<string, string[]> = {}
  const guests: { bot: string; id: string }[] = []
  for (const account of accounts) {
    const goes = (bot: string) =>
      accountStanding(account) === "out" ? refuge(bot, accounts, fallbacks) : undefined
    seats[account.id] = account.bots.filter((bot) => !goes(bot))
    for (const bot of account.bots) {
      const host = goes(bot)
      if (host) guests.push({ bot, id: host.id })
    }
  }
  // Seated last, so a guest never takes an owner's place.
  for (const { id, bot } of guests) if (!seats[id].includes(bot)) seats[id].push(bot)
  return seats
}

/** A bot whose settings name a fallback model, and when it runs on that. */
export interface OutPlan {
  bot: string
  account: UsageAccount
  /** The account its fallback model runs on. */
  to: UsageAccount
  /** Whether its own account is out already, rather than on course to be. */
  already: boolean
  /** When its own account is back. */
  until?: number
}

/**
 * The bots that switch to their fallback model within the week, their account being out or on course
 * to be. A bot with none set has no plan: it stops until its account is back.
 */
export function outPlans(accounts: UsageAccount[], fallbacks: Fallbacks, now: number): OutPlan[] {
  return accounts.flatMap((account) => {
    const span = outSpans(account, now).at(0)
    if (!span) return []
    const then = accounts.map((one) => accountAt(one, now, span.from))
    const until = backAt(accountAt(account, now, span.from))
    return account.bots.flatMap((bot) => {
      const to = refuge(bot, then, fallbacks)
      return to ? [{ bot, account, to, already: span.from === now, until }] : []
    })
  })
}

/** A bot's plan in words, after its name. */
export function planWords({ account, to, already, until }: OutPlan, now: number): string {
  const back = until ? ` until ${whenWords(until, now)}` : ""
  return already
    ? `is on its fallback, ${calledOf(to)}${back && `,${back}`}.`
    : `switches to its fallback, ${calledOf(to)}, when ${calledOf(account)} runs out.`
}

/** When a spent account is back, on the lines its tank has room for. */
export function backWords(account: UsageAccount, now: number): string | undefined {
  if (accountStanding(account) !== "out") return undefined
  const back = backAt(account)
  return back ? `Back\n${whenWords(back, now)}` : "Out"
}

/** The providers Hermes reads usage for by itself, in the order the app lists them. */
export const USAGE_PROVIDERS = ["anthropic", "openai-codex", "opencode-go", "openrouter"] as const

/** What the app calls each provider the host may report usage for. */
const PROVIDER_NAMES: Record<string, string> = {
  anthropic: "Claude",
  "openai-codex": "Codex",
  "opencode-go": "OpenCode Go",
  openrouter: "OpenRouter",
  "ollama-cloud": "Ollama Cloud",
  nous: "Nous Portal",
}

/** A provider's display name, falling back to the host's own id where it is one the app doesn't know. */
export const usageProviderName = (provider: string) => PROVIDER_NAMES[provider] ?? provider

const stampOf = (value: unknown): number | undefined => {
  if (typeof value === "number" && Number.isFinite(value))
    return value > 1e11 ? value : value * 1000
  if (typeof value !== "string" || !value.trim()) return undefined
  const at = Date.parse(value)
  return Number.isFinite(at) ? at : undefined
}

const countOf = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined

/**
 * One provider account from the host's `usage` route answer. Only what the route says is read:
 * windows keep the provider's own labels and order, and a route that reports no limits at all is
 * no account (a host not signed in, a provider Hermes cannot read, or a read that failed).
 */
export function usageAccountIn(
  body: unknown,
  {
    provider,
    bot,
    name = usageProviderName(provider),
  }: { provider: string; bot: string; name?: string },
): UsageAccount | undefined {
  if (!body || typeof body !== "object") return undefined
  const raw = body as Record<string, unknown>
  const listed = Array.isArray(raw.windows) ? raw.windows : []
  const windows: UsageWindow[] = []
  for (const entry of listed) {
    if (!entry || typeof entry !== "object") continue
    const one = entry as Record<string, unknown>
    const label = typeof one.label === "string" ? one.label.trim() : ""
    const usedPercent = countOf(one.used_percent)
    if (!label || usedPercent === undefined) continue
    const resetsAt = stampOf(one.resets_at)
    const lengthMs = countOf(one.length_ms) ?? countOf(one.lengthMs)
    windows.push({
      label,
      usedPercent,
      ...(resetsAt !== undefined ? { resetsAt } : {}),
      ...(lengthMs !== undefined ? { lengthMs } : {}),
      ...(one.scope === "model" ? { scope: "model" as const } : {}),
      ...(typeof one.detail === "string" && one.detail ? { detail: one.detail } : {}),
    })
  }
  const facts: { label: string; value: string }[] = []
  if (Array.isArray(raw.facts)) {
    for (const entry of raw.facts) {
      if (!entry || typeof entry !== "object") continue
      const one = entry as Record<string, unknown>
      if (typeof one.label === "string" && typeof one.value === "string" && one.label && one.value)
        facts.push({ label: one.label, value: one.value })
    }
  }
  if (!windows.length && !facts.length) return undefined
  const decidingRaw = raw.deciding
  const deciding =
    typeof decidingRaw === "string"
      ? decidingRaw
      : decidingRaw && typeof decidingRaw === "object"
        ? ((decidingRaw as { label?: unknown }).label as string | undefined)
        : undefined
  const login = typeof raw.login === "string" && raw.login.trim() ? raw.login.trim() : undefined
  const plan = typeof raw.plan === "string" && raw.plan.trim() ? raw.plan.trim() : undefined
  const readAt = stampOf(raw.fetched_at ?? raw.read_at)
  return {
    id: provider,
    provider,
    name,
    bots: [bot],
    windows,
    ...(deciding ? { deciding } : {}),
    facts,
    ...(plan ? { plan } : {}),
    ...(login ? { login } : {}),
    ...(readAt !== undefined ? { readAt } : {}),
  }
}

/** What one chat runs on: its bot's own account, or its fallback's while that is out. */
export interface ChatRun {
  own: UsageAccount
  on: UsageAccount
  /** The account of the fallback model set on the bot; none where none is set, or none can run. */
  fallback?: UsageAccount
  /** When its own account is back, where that is out. */
  until?: number
}

/** What a chat with this bot runs on now; none where the host reads no usage for the bot. */
export function chatRun(
  bot: string,
  accounts: UsageAccount[],
  fallbacks: Fallbacks,
): ChatRun | undefined {
  const own = accounts.find((account) => account.bots.includes(bot))
  if (!own) return undefined
  const out = accountStanding(own) === "out"
  const fallback = refuge(bot, accounts, fallbacks)
  return { own, on: (out && fallback) || own, fallback, until: out ? backAt(own) : undefined }
}

export interface ChatNotice {
  /** The same for as long as it says the same thing, so a dismissed one stays away. */
  key: string
  text: string
  /** `moved` is out too, but on the bot's fallback model, so the chat still answers. */
  kind: "low" | "out" | "moved"
}

/** What a chat has to say about usage: nothing until its account is low or out. */
export function chatNotice(run: ChatRun, now: number): ChatNotice | undefined {
  const { own, on, until } = run
  const standing = accountStanding(own)
  const window = tankWindow(own)
  if (standing === "unread" || standing === "room" || !window) return undefined
  const kind = standing === "low" ? "low" : on === own ? "out" : "moved"
  const key = [own.id, window.label, kind, window.resetsAt, on.id].join()
  const back = until ? ` until ${whenWords(until, now)}` : ""
  if (kind === "moved") return { key, kind, text: `On fallback ${calledOf(on)}${back}` }
  if (kind === "out") return { key, kind, text: `${calledOf(own)} is out${back}` }
  const next = outlookWords(own, now)
  return {
    key,
    kind,
    text: `${calledOf(own)} has ${leftOf(window)}% left${next ? `. ${next}` : ""}`,
  }
}
