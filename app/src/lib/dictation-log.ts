/**
 * Which bot a take's History row belongs to. A take the phone's own model heard never reaches a bot's
 * host, so it is no bot's take: it belongs to the sync server's default profile, the one log every
 * device in the group reads (ADR 0288). A take a host heard stays with the bot that heard it.
 *
 * With no sync server linked the device picks one host: the host its oldest bot is on, ties broken by
 * that address, so two phones holding the same bots answer the same one. That host's default profile
 * is the row's bot. A host whose default-profile row this device does not hold has nowhere to put a
 * row, and there the caller keeps the bot it already had.
 *
 * Import-free but for the address rules, so the unit tier pins both writers without a phone.
 */
import { hostOriginUrl, isDefaultProfile, multiplexedProfile } from "./host-url.ts"

/** What this rule needs of a bot: its address, its key and the profile it is. */
export interface LogBot {
  id: string
  baseUrl: string
  apiKey: string
  hermesProfile?: string
  /** The clock this device first saved the row, which is how the oldest bot's host is found. */
  createdAt: number
}

/** A bot a take can be written to: one with an address and a key. */
function reachable(bot: LogBot): boolean {
  return Boolean(bot.baseUrl.trim() && bot.apiKey)
}

/**
 * The host a take the phone heard is logged on: the linked sync server, else the host of the oldest
 * bot this device holds, and nothing where it holds no bot it can write to.
 */
export function logHost(
  bots: LogBot[],
  server: { url: string } | null | undefined,
): string | undefined {
  const linked = server?.url ? hostOriginUrl(server.url) : ""
  if (linked) return linked
  const usable = bots
    .filter(reachable)
    .map((bot) => ({ bot, host: hostOriginUrl(bot.baseUrl) }))
    .filter((one) => Boolean(one.host))
    .sort(
      (a, b) =>
        a.bot.createdAt - b.bot.createdAt ||
        (a.host < b.host ? -1 : a.host > b.host ? 1 : 0) ||
        (a.bot.id < b.bot.id ? -1 : a.bot.id > b.bot.id ? 1 : 0),
    )
  return usable[0]?.host
}

/**
 * The bot a take the phone heard is logged to, or undefined where the device holds no default-profile
 * row on that host. The row at the host's own root is its default profile's; an older discovery left a
 * named profile sitting at that address, and its own field says so, so it is not the one.
 */
export function localTakeLogBot(
  bots: LogBot[],
  server: { url: string } | null | undefined,
): LogBot | undefined {
  const host = logHost(bots, server)
  if (!host) return undefined
  const defaults = bots
    .filter((bot) => reachable(bot) && hostOriginUrl(bot.baseUrl) === host)
    .filter((bot) => isDefaultProfile(bot))
    .sort(
      (a, b) =>
        Number(Boolean(multiplexedProfile(a.baseUrl))) -
          Number(Boolean(multiplexedProfile(b.baseUrl))) ||
        a.createdAt - b.createdAt ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    )
  return defaults[0]
}

/**
 * The bot a take said in no chat — the Mac's held key — falls back to where the log host holds no
 * default-profile row: that host's oldest bot this device can write to, so the take still has a row.
 */
export function logHostBot(
  bots: LogBot[],
  server: { url: string } | null | undefined,
): LogBot | undefined {
  const host = logHost(bots, server)
  if (!host) return undefined
  return bots
    .filter((bot) => reachable(bot) && hostOriginUrl(bot.baseUrl) === host)
    .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0]
}

/**
 * The row a take hands its bot: a take the phone heard carries the log bot's id, so a device reading
 * it back finds the log it went to; any other take carries the bot it was said in.
 */
export function takeLogProfile(
  heardOnPhone: boolean,
  logBot: LogBot | undefined,
  chatBot: { id: string },
): string {
  return heardOnPhone && logBot ? logBot.id : chatBot.id
}

/** A host a row can be written to. */
export interface LogPlace {
  baseUrl: string
  apiKey: string
}

/**
 * Where a take's row is written: the log bot's own host for a take the phone heard, the chat's host
 * for a take a host heard. The chat's host stands in where the device holds no log bot, so a take's
 * row is never lost to a rule that found nowhere to put it.
 */
export function takeLogPlace(
  heardOnPhone: boolean,
  logBot: LogBot | undefined,
  chatHost: LogPlace | undefined,
): LogPlace | undefined {
  if (!heardOnPhone || !logBot || !reachable(logBot)) return chatHost
  return { baseUrl: logBot.baseUrl, apiKey: logBot.apiKey }
}
