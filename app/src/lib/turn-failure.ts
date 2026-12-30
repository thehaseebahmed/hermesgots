/**
 * A failed turn's reason in the app's own words, from Hermes's classified provider failure fields.
 *
 * Hermes 1.0.5+ names the failure class, whether it is retryable, when the limit resets and how many
 * attempts were made on the turn-end hook. A class the app knows says a short sentence and a hint;
 * the raw failure text stays underneath. A class it does not know, or an older host with no class,
 * falls back to the raw text exactly as before.
 *
 * Import-free, so `scripts/test-turn-failure.mjs` runs it as a pure rule.
 */

/** The typed shape of a failed turn's reason, as the host route and the device store carry it. */
export interface FailureDetail {
  /** The failure's own words — the provider's or the host's — or "" where it kept none. */
  text: string
  /** Hermes's closed `FailoverReason` value, when this was a classified provider failure. */
  failureClass?: string
  /** Whether Hermes called the failure retryable. */
  retryable?: boolean
  /** When a limit resets, in ms. */
  resetsAt?: number
  /** Failed requests on the route before the turn gave up. */
  attempts?: number
}

/** What the failed card draws: the line, and the raw failure text underneath where it differs. */
export interface FailureWords {
  line: string
  detail?: string
}

/**
 * Hermes's closed `FailoverReason` values in the app's own short sentence. `unknown` is left out on
 * purpose: it says nothing the raw text does not, so the card falls back to that text.
 */
export const TURN_FAILURE_WORDS: Record<string, string> = {
  auth: "The provider refused this key",
  auth_permanent: "The provider refused this key",
  billing: "This account is out of credit",
  rate_limit: "Rate limited by the provider",
  upstream_rate_limit: "The provider's upstream is rate limited",
  upstream_blocked: "A proxy in front of the provider blocked this request",
  region_blocked: "The provider doesn't serve this region",
  overloaded: "The provider is overloaded",
  server_error: "The provider had a server error",
  timeout: "The provider timed out",
  ssl_cert_verification: "The provider's certificate couldn't be verified",
  context_overflow: "The conversation is too long for this model",
  payload_too_large: "The request was too large for the provider",
  image_too_large: "An image is too large for this model",
  image_corrupt: "The provider couldn't read an image",
  model_not_found: "The provider doesn't have this model",
  provider_policy_blocked: "The provider's policy blocks this request",
  data_policy_denied: "No model here accepts this data policy",
  content_policy_blocked: "The provider's safety filter refused this prompt",
  guardrail_blocked: "The provider's guardrail refused this request",
  model_entitlement: "This account can't use this model",
  incomplete_response: "The model stopped before finishing",
  format_error: "The provider refused the request's format",
  role_alternation: "The provider refused the message order",
  invalid_encrypted_content: "The provider refused the encrypted context",
  multimodal_tool_content_unsupported: "This model can't read tool results with images",
  reasoning_mandatory: "This model only runs with reasoning on",
  reasoning_configuration: "The provider refused this reasoning setting",
  thinking_signature: "The provider refused the thinking signature",
  long_context_tier: "This account's plan doesn't allow long context here",
  oauth_long_context_beta_forbidden: "This account can't use the 1M context beta",
  llama_cpp_grammar_pattern: "llama.cpp refused the grammar pattern",
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** How far off a known limit reset is, in the app's short clock words; undefined once it passed. */
function resetWords(resetsAt: number, now: number): string | undefined {
  const ms = resetsAt - now
  if (ms <= 0) return undefined
  if (ms < MINUTE) return "resets in under a minute"
  if (ms < HOUR) return `resets in ${Math.ceil(ms / MINUTE)} min`
  if (ms < DAY) {
    const hours = Math.floor(ms / HOUR)
    const rest = Math.floor((ms % HOUR) / MINUTE)
    return `resets in ${hours}h${rest ? ` ${rest}m` : ""}`
  }
  const days = Math.floor(ms / DAY)
  const rest = Math.floor((ms % DAY) / HOUR)
  return `resets in ${days}d${rest ? ` ${rest}h` : ""}`
}

/** The hint after the sentence: retry verdict, limit reset and more than one attempt. */
function hintWords(failure: FailureDetail, now: number): string {
  const parts: string[] = []
  if (failure.retryable === true) parts.push("retryable")
  if (failure.retryable === false) parts.push("not retryable")
  if (failure.resetsAt !== undefined) {
    const reset = resetWords(failure.resetsAt, now)
    if (reset) parts.push(reset)
  }
  if (failure.attempts !== undefined && failure.attempts > 1)
    parts.push(`after ${failure.attempts} attempts`)
  return parts.join(", ")
}

/**
 * A kept failure map to write on the device record: the old build's `failures` map of plain words
 * beside the typed `failureDetails` map, so an older build reading this device record still reads
 * each failure's text and this build reads the typed fields back.
 */
export function failureMapsOf(
  failures: Record<string, FailureDetail> | undefined,
): {
  failures?: Record<string, string>
  failureDetails?: Record<string, FailureDetail>
} {
  if (!failures) return {}
  return {
    failures: Object.fromEntries(
      Object.entries(failures).map(([row, detail]) => [row, detail.text]),
    ),
    failureDetails: failures,
  }
}

/**
 * A device record's failure maps as this build reads them: the typed `failureDetails` map where
 * this build wrote one, and an older build's `failures` map of plain strings as each row's text.
 */
export function failureDetailsOf(
  failures: Record<string, string> | undefined,
  details: Record<string, FailureDetail> | undefined,
): Record<string, FailureDetail> | undefined {
  if (!failures && !details) return undefined
  const out: Record<string, FailureDetail> = {}
  for (const [row, text] of Object.entries(failures ?? {})) out[row] = { text }
  for (const [row, detail] of Object.entries(details ?? {})) {
    out[row] = { ...detail, text: failures?.[row] ?? detail.text }
  }
  return out
}

/**
 * What a failed turn draws: a known class's short reason and hint with the raw text underneath, or
 * the raw text alone when the class is absent or one this build does not know.
 */
export function failureWords(failure: FailureDetail, now: number): FailureWords {
  const raw = failure.text.trim()
  const reason = failure.failureClass ? TURN_FAILURE_WORDS[failure.failureClass] : undefined
  if (!reason) return { line: raw || "The turn failed." }
  const hint = hintWords(failure, now)
  return {
    line: hint ? `${reason} — ${hint}` : reason,
    ...(raw ? { detail: raw } : {}),
  }
}
