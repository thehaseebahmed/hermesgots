/**
 * What a bot is called: the name its host gave it, and nothing else (ADR 0258).
 *
 * A host seals its default profile "Hermes" (`plugin/link.py`), so two linked hosts answer to one
 * name. That is the name each of them is called by, on every screen and in every list: a bot is not
 * `Hermes (domain)`, it is `Hermes`. Where a reader has to tell two of them apart, the list says so
 * once, by heading its rows under the host that serves them (`bot-groups.ts`, `botGroups`) — the
 * room a suffix on every row was spending.
 *
 * A page about one bot names it bare and may say the host under the name (ADR 0253): `botName` is the
 * first half, `botHost` the second. `botHost` is measured against the bot's namesakes, so a name
 * nobody else wears is never lengthened by a line it does not need.
 */
import { byName } from "./compare.ts"
import { schemeOf } from "./host-url.ts"

/** The three fields a name is read from: `Profile` carries them and so does a list's row. */
export interface NamedBot {
  id: string
  name: string
  baseUrl: string
}

/** What a bot with no name at all is called, so a row always says something. */
const ANONYMOUS = "Bot"

/**
 * A bot's address with any scheme and path taken off, for the strings `new URL` reads as no host: a
 * hand-typed `hermes.domain.com:8642` parses with a scheme of its own and an empty host.
 */
const withoutPath = (baseUrl: string) => {
  const trimmed = baseUrl.trim()
  const scheme = schemeOf(trimmed)
  // A scheme is its name and the three characters that follow it: `http://`.
  return (scheme ? trimmed.slice(scheme.length + 3) : trimmed).replace(/\/.*$/, "")
}

/** A host as a bot's address names it: its name and, where one is given, its port. */
export function hostOf(baseUrl: string) {
  const trimmed = baseUrl.trim()
  if (!trimmed) return ""
  try {
    const url = new URL(trimmed)
    if (url.hostname) return url.port ? `${url.hostname}:${url.port}` : url.hostname
  } catch {
    // A base URL that doesn't parse is its own host, which is what `hostKey` says of it too.
  }
  return withoutPath(trimmed)
}

const nameOf = (host: string) => host.replace(/:\d+$/, "")

/** An address is nobody's name: `192.168.1.50` and `[::1]` are read whole, their port and all. */
const isAddress = (name: string) => /^\d+(\.\d+)*$/.test(name) || name.includes(":")

const labelsOf = (host: string) => nameOf(host).split(".").filter(Boolean)

/**
 * The name a host goes by: its first DNS label. A single-label host — `localhost` — and an address
 * have only their whole selves to be called, the port included, since that is all that tells two
 * apart.
 */
function shortOf(host: string) {
  if (isAddress(nameOf(host))) return host
  const labels = labelsOf(host)
  return labels.length > 1 ? labels[0] : host
}

/**
 * What tells one host from another wearing the same short name: its own part of the domain, with the
 * public suffix's last label off — `hermes.domain.com` → `domain`, `hermes.foo.co.uk` → `foo.co`.
 * `undefined` where there is nothing between the two, as `localhost` has not.
 */
function domainOf(host: string) {
  if (isAddress(nameOf(host))) return undefined
  const labels = labelsOf(host)
  return labels.length > 2 ? labels.slice(1, -1).join(".") : undefined
}

/**
 * The host a heading shows, measured against the hosts it has to be told apart from: its short name,
 * their domain parts where one short name is worn twice, and the whole host where even those collide.
 */
export function hostAgainst(host: string, rivals: string[]): string {
  const short = shortOf(host)
  const sameShort = rivals.filter((other) => shortOf(other) === short)
  if (!sameShort.length) return short
  const part = domainOf(host)
  if (!part) return host
  return sameShort.some((other) => (domainOf(other) ?? other) === part) ? host : part
}

/** The name a bot is called by: what its host sealed, or `Bot` where it sealed nothing. */
export function botName(bot: NamedBot): string {
  return bot.name.trim() || ANONYMOUS
}

/**
 * What tells `bot` from its namesakes: its host, and the hosts of the peers wearing the same name that
 * answer somewhere else. `undefined` where the bot has no host to draw at all.
 *
 * Namesakes, and not every peer: a page's line says a host only where a name repeats (`botHost`). A
 * list's heading is measured against every other host, which is `hostAgainstPeers`.
 */
function rivalsOf(bot: NamedBot, peers: NamedBot[]) {
  const host = hostOf(bot.baseUrl)
  if (!host) return undefined
  const name = botName(bot)
  const rivals = peers
    .filter((peer) => peer.id !== bot.id && byName(botName(peer), name) === 0)
    .map((peer) => hostOf(peer.baseUrl))
    // A peer with no server has no host to draw, so it is no namesake a page has to answer for.
    .filter((other) => other && other !== host)
  return { host, rivals }
}

/**
 * The ladder's name for the host a bot answers at, measured against every other host the peer set
 * holds — the heading a list of bots says once over its rows (ADR 0258). `undefined` where the bot has
 * no address to draw.
 */
export function hostAgainstPeers(
  baseUrl: string,
  peers: readonly { baseUrl: string }[],
): string | undefined {
  const host = hostOf(baseUrl)
  if (!host) return undefined
  const rivals = [...new Set(peers.map((peer) => hostOf(peer.baseUrl)))].filter(
    (other) => other && other !== host,
  )
  return hostAgainst(host, rivals)
}

/**
 * The host a page shows under a bot's bare name: the one that tells it from its namesakes, said under
 * the name rather than glued to it, or `undefined` where no namesake makes it worth saying (ADR 0253).
 */
export function botHost(bot: NamedBot, peers: NamedBot[]): string | undefined {
  const found = rivalsOf(bot, peers)
  return found?.rivals.length ? hostAgainst(found.host, found.rivals) : undefined
}

/**
 * The order every list of bots runs in: by the name its rows say, case-blind and with numbers read as
 * numbers, and by id where two rows say the same thing — so a list that is drawn twice keeps one order
 * between them.
 */
export function byBotName(one: NamedBot, other: NamedBot) {
  return byName(botName(one), botName(other)) || one.id.localeCompare(other.id)
}

/** A list of bots in that order — a copy, so no query's own array is the one sorted. */
export function botsByName<T extends NamedBot>(bots: readonly T[]) {
  return [...bots].sort(byBotName)
}

/**
 * What each bot is called, by its id: the word a list searches a row by when the row draws no bot name
 * (a chat's, a project's).
 */
export function namesOf(bots: readonly NamedBot[]): Map<string, string> {
  return new Map(bots.map((bot) => [bot.id, botName(bot)]))
}
