/**
 * A bot's provider accounts on its host, through its Gots plugin (`/llm-providers/accounts`): the
 * rows read once, one sign-in started, polled and cancelled, and one account disconnected. A token
 * never reaches the app: the answers carry the host's login state word and its display fields.
 */
import { WRITE_TIMEOUT_MS } from "@/lib/freshness"
import {
  readAccountLogin,
  readLlmAccounts,
  readSession,
  type AccountSessionStatus,
  type LlmAccount,
  type LlmAccountSession,
} from "@/lib/llm-accounts"
import { pluginCall, type HostConnection } from "@/lib/plugin-info"
import { useRead } from "@/lib/use-read"

const LATEST = "The host answered without its provider accounts."
const writing = () => AbortSignal.timeout(WRITE_TIMEOUT_MS)

/** A long-poll's own ceiling: the host holds the request for at most 25 seconds. */
const POLL_TIMEOUT_MS = 45_000

const block = (answer: unknown): LlmAccount[] => {
  const read = readLlmAccounts(answer)
  if (!read) throw new Error(LATEST)
  return read
}

const session = (answer: unknown): LlmAccountSession => {
  const read = readAccountLogin((answer as { session?: unknown } | null)?.session ?? null)
  if (!read) throw new Error("The host answered without a sign-in session.")
  return read
}

const status = (answer: unknown): AccountSessionStatus => {
  const read = readSession((answer as { session?: unknown } | null)?.session ?? null)
  if (!read) throw new Error("The host answered without a sign-in status.")
  return read
}

export async function readProviderAccounts(host: HostConnection, signal?: AbortSignal) {
  return block(await pluginCall(host, "/llm-providers/accounts", { signal }))
}

/** Starts one provider's device-code sign-in and answers the code and link it issued. */
export async function startAccountLogin(host: HostConnection, id: string) {
  return session(
    await pluginCall(host, `/llm-providers/accounts/${encodeURIComponent(id)}/start`, {
      method: "POST",
      signal: writing(),
    }),
  )
}

/**
 * One sign-in poll. With `wait` above zero it is the host's long-poll: the answer comes once the
 * session leaves `pending` or when the wait runs out, so the screen repeats it rather than ticking
 * a short fixed interval.
 */
export async function pollAccountLogin(
  host: HostConnection,
  id: string,
  sessionId: string,
  wait: number,
  signal?: AbortSignal,
) {
  const query = wait > 0 ? `?wait=${Math.floor(wait)}` : ""
  const timeout = AbortSignal.timeout(POLL_TIMEOUT_MS)
  return status(
    await pluginCall(
      host,
      `/llm-providers/accounts/${encodeURIComponent(id)}/poll/${encodeURIComponent(sessionId)}${query}`,
      { signal: signal ? AbortSignal.any([signal, timeout]) : timeout },
    ),
  )
}

/** Cancels one pending sign-in on the host; a session the host no longer holds answers false. */
export async function cancelAccountLogin(host: HostConnection, sessionId: string) {
  const answer = await pluginCall<{ ok?: unknown }>(
    host,
    `/llm-providers/accounts/sessions/${encodeURIComponent(sessionId)}`,
    { method: "DELETE", signal: writing() },
  )
  return answer?.ok === true
}

/** Signs out one provider account and answers the fresh accounts block. */
export async function disconnectProviderAccount(host: HostConnection, id: string) {
  return block(
    await pluginCall(host, `/llm-providers/accounts/${encodeURIComponent(id)}`, {
      method: "DELETE",
      signal: writing(),
    }),
  )
}

/** The read the profile and the Providers page each make, gated on the host's own feature. */
export function useProviderAccounts(
  host: HostConnection | undefined,
  name: string,
  on: boolean,
) {
  return useRead(
    (signal) =>
      host && on ? readProviderAccounts(host, signal) : new Promise<LlmAccount[]>(() => undefined),
    `Couldn’t read ${name}’s provider accounts.`,
    host && on ? `${host.baseUrl}\n${host.apiKey}` : "",
  )
}
