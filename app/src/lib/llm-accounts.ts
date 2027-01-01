/**
 * A bot's provider accounts, as its Hermes answers them (`plugin/llm_accounts.py`): the model
 * providers the host signs in to with a device code — Nous Portal, OpenAI Codex, MiniMax, xAI Grok
 * OAuth — each with its login state and the host's own sentence where the login cannot be
 * disconnected from here.
 *
 * No token ever reaches this file: a row's state is the host's own word, `logged_in`, and the
 * value the row draws never holds a key or a token. An account's address is `account:<id>`, in a
 * namespace of its own so it can never be mistaken for a provider's catalog slug or a custom
 * endpoint's `custom:<id>`.
 */

/** The feature a host advertises when it can list and sign in its provider accounts. */
export const LLM_ACCOUNTS = "llm_accounts"

/** What the Accounts section draws for an account that is not signed in. */
export const NOT_CONNECTED = "Not connected"

/** One provider account's login state, as the host reports it. */
export interface LlmAccountStatus {
  /** Whether the host holds a usable sign-in for this provider. */
  logged_in: boolean
  /** The tier the host named for the login, or `null` where it named none. */
  account_tier: string | null
  /** Whether the host reports the login as the free tier. */
  free_tier: boolean
}

/** One provider the host signs in to, as the Accounts section lists it. */
export interface LlmAccount {
  /** The host's catalog id, which is what a sign-in or a disconnect names. */
  id: string
  /** The provider as a row titles it — `Nous Portal`. */
  name: string
  status: LlmAccountStatus
  /** The host's sentence where this login cannot be disconnected here, else `null`. */
  hint: string | null
}

/** One row the Accounts section draws. */
export interface LlmAccountRow {
  /** The row's own address: `account:<id>`. */
  target: string
  id: string
  title: string
  /** The host's tier word or the signed-in word; `""` where the account is not signed in. */
  value: string
  /** The host's sentence where the login cannot be disconnected here, else `null`. */
  hint: string | null
}

/** The first screen of a device-code sign-in: what the host issued to finish it. */
export interface LlmAccountSession {
  session_id: string
  user_code: string
  /** The portal page that approves the code; the screen opens this. */
  verification_url: string
  expires_in: number
  poll_interval: number
}

/** How one poll's status word reads on the screen. */
export type SessionPhase = "pending" | "approved" | "cancelled" | "error"

/** One poll's answer: the host's status word and the words a refusal carries. */
export interface AccountSessionStatus {
  session_id: string
  /** The host's own status word, kept whole. */
  status: string
  phase: SessionPhase
  /** The host's reason code for a failed sign-in, else `null`. */
  reason: string | null
  /** The host's message for a failed sign-in, else `null`. */
  error_message: string | null
  /** The account the sign-in named, else `null`. */
  account_email: string | null
  retryable: boolean | null
  retry_after: number | null
  expires_at: number | null
}

const ACCOUNT_PREFIX = "account:"

/** The address one account's row opens and writes against: `account:<id>`. */
export function accountTarget(id: string): string {
  return `${ACCOUNT_PREFIX}${id}`
}

/** The account an address names, or `""` for a target that names something else. */
export function accountIdOf(target: string): string {
  return target.startsWith(ACCOUNT_PREFIX) ? target.slice(ACCOUNT_PREFIX.length) : ""
}

/**
 * What a row draws for an account: the tier the host named, else the free-tier word, else the
 * signed-in word. An account that is not signed in holds no value, so the screen says so with
 * its own `Not connected` word.
 */
export function accountValue(account: LlmAccount): string {
  if (!account.status.logged_in) return ""
  if (account.status.account_tier) return account.status.account_tier
  return account.status.free_tier ? "Free tier" : "Signed in"
}

/**
 * Rows in name order: the section reads alphabetically rather than in whatever order the host's
 * catalog answers in, so a provider keeps its place when the host reorders its own list. Names
 * compared with case and accents folded, as the provider rows are, and ties keep the host's order.
 */
export function accountRows(accounts: LlmAccount[]): LlmAccountRow[] {
  return [...accounts]
    .sort((one, other) => one.name.localeCompare(other.name, undefined, { sensitivity: "base" }))
    .map((account) => ({
      target: accountTarget(account.id),
      id: account.id,
      title: account.name,
      value: accountValue(account),
      hint: account.hint,
    }))
}

/** The phase a host status word reads as. A word this build doesn't know is a failed sign-in. */
export function phaseOf(status: string): SessionPhase {
  if (status === "pending") return "pending"
  if (status === "approved") return "approved"
  if (status === "cancelled") return "cancelled"
  return "error"
}

/**
 * The accounts block's rows, or `undefined` where the host did not send a block. A row without
 * a usable id is no row; a row whose other fields are malformed reads as not signed in, so a
 * host from before a field still draws its rows rather than an empty section.
 */
export function readLlmAccounts(raw: unknown): LlmAccount[] | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined
  const block = raw as Record<string, unknown>
  if (!Array.isArray(block.accounts)) return undefined
  return block.accounts.flatMap(accountOf)
}

function accountOf(raw: unknown): LlmAccount[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return []
  const row = raw as Record<string, unknown>
  if (typeof row.id !== "string" || !row.id) return []
  return [
    {
      id: row.id,
      name: typeof row.name === "string" && row.name ? row.name : row.id,
      status: statusOf(row.status),
      hint: typeof row.hint === "string" && row.hint ? row.hint : null,
    },
  ]
}

function statusOf(raw: unknown): LlmAccountStatus {
  const state =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {}
  return {
    logged_in: state.logged_in === true,
    account_tier:
      typeof state.account_tier === "string" && state.account_tier ? state.account_tier : null,
    free_tier: state.free_tier === true,
  }
}

/** A sign-in's first screen, or `undefined` where the host did not send one. */
export function readAccountLogin(raw: unknown): LlmAccountSession | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined
  const one = raw as Record<string, unknown>
  if (typeof one.session_id !== "string" || !one.session_id) return undefined
  return {
    session_id: one.session_id,
    user_code: typeof one.user_code === "string" ? one.user_code : "",
    verification_url: typeof one.verification_url === "string" ? one.verification_url : "",
    expires_in: typeof one.expires_in === "number" ? one.expires_in : 0,
    poll_interval: typeof one.poll_interval === "number" ? one.poll_interval : 0,
  }
}

/** One poll's answer, or `undefined` where the host did not name a status word. */
export function readSession(raw: unknown): AccountSessionStatus | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined
  const one = raw as Record<string, unknown>
  if (typeof one.status !== "string" || !one.status) return undefined
  return {
    session_id: typeof one.session_id === "string" ? one.session_id : "",
    status: one.status,
    phase: phaseOf(one.status),
    reason: typeof one.reason === "string" && one.reason ? one.reason : null,
    error_message:
      typeof one.error_message === "string" && one.error_message ? one.error_message : null,
    account_email:
      typeof one.account_email === "string" && one.account_email ? one.account_email : null,
    retryable: typeof one.retryable === "boolean" ? one.retryable : null,
    retry_after: typeof one.retry_after === "number" ? one.retry_after : null,
    expires_at: typeof one.expires_at === "number" ? one.expires_at : null,
  }
}
