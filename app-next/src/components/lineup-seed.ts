/** The sample bots Lineup's stories are drawn with: who was picked last, and which host is away. */
import { BOTS, THREE, botById, type Bot } from "./bots"

/** Lineup as the hub's own bot: the joined coin, and a Places arrangement of its own. */
export const LINEUP: Bot = { ...BOTS[0], id: "everyone", name: "Lineup", members: THREE }

/** The host that is offline, or `true` when every host is. */
export type Away = string | true

/** A bot as its host leaves it: offline when the host is away. */
export const asOf = (b: Bot, away?: Away): Bot =>
  away === true || (away && b.host === away) ? { ...b, presence: "offline" } : b

/** The last three bots a thread was started with here: the box's default is the first. */
export const RECENT = [BOTS[0], botById("scout"), botById("courier")]

/** The fifteen bots a full fan holds, most recent first. */
export const FAN = [
  "hermes",
  "scout",
  "courier",
  "chef",
  "ledger",
  "homelab",
  "inbox",
  "atlas",
  "tutor",
  "coder",
  "scribe",
  "planner",
  "garage",
  "lens",
  "sentry",
].map(botById)

/** Each bot's default model: picking a bot puts its own back in the pill. */
const MODEL: Record<string, { model: string; provider: string; providerName: string }> = {
  hermes: { model: "claude-opus-5-5", provider: "anthropic", providerName: "Anthropic" },
  scout: { model: "gemini-3-pro", provider: "google", providerName: "Google" },
  courier: { model: "deepseek-v3.2", provider: "deepseek", providerName: "DeepSeek" },
}
export const modelOf = (b: Bot) => MODEL[b.id] ?? MODEL.courier
