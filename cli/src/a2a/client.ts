import { textPart } from "./wire.ts"

export interface PeerAnswer {
  text: string
  taskId: string | null
}

/** The card a peer serves, under either well-known name. */
export async function getCard(
  base: string,
  fetchFn: typeof fetch = fetch,
): Promise<Record<string, unknown>> {
  const root = base.replace(/\/+$/, "")
  for (const name of ["/.well-known/agent-card.json", "/.well-known/agent.json"]) {
    const answer = await fetchFn(`${root}${name}`, { signal: AbortSignal.timeout(10_000) })
    if (answer.ok) return (await answer.json()) as Record<string, unknown>
    if (answer.status !== 404) throw new Error(`The peer answered ${answer.status} for its card.`)
  }
  throw new Error("The peer serves no agent card.")
}

/** The interface to call: a same-origin JSON-RPC entry, else the card's own address. */
export function rpcUrl(base: string, card: Record<string, unknown>): string {
  const root = base.replace(/\/+$/, "")
  const interfaces = Array.isArray(card.supportedInterfaces) ? card.supportedInterfaces : []
  for (const entry of interfaces as Record<string, unknown>[]) {
    const binding = typeof entry.protocolBinding === "string" ? entry.protocolBinding : ""
    const url = typeof entry.url === "string" ? entry.url : ""
    if (binding.toUpperCase() === "JSONRPC" && url.startsWith("http")) {
      if (new URL(url).origin === new URL(root).origin) return url
    }
  }
  return `${root}/`
}

/** One question to a peer, and the text it answers with: its artifact first, then its message. */
export async function send(params: {
  url: string
  token?: string | null
  text: string
  contextId?: string
  timeoutMs?: number
  fetchFn?: typeof fetch
}): Promise<PeerAnswer> {
  const fetchFn = params.fetchFn ?? fetch
  const body = JSON.stringify({
    jsonrpc: "2.0",
    id: `call-${Date.now().toString(36)}`,
    method: "SendMessage",
    params: {
      message: {
        role: "ROLE_USER",
        parts: [textPart(params.text)],
        messageId: `m-${Date.now().toString(36)}`,
        ...(params.contextId ? { contextId: params.contextId } : {}),
      },
    },
  })
  const answer = await fetchFn(params.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "A2A-Version": "1.0",
      ...(params.token ? { Authorization: `Bearer ${params.token}` } : {}),
    },
    body,
    signal: AbortSignal.timeout(params.timeoutMs ?? 120_000),
  })
  const parsed = (await answer.json()) as {
    result?: { task?: { id?: string; status?: { message?: unknown }; artifacts?: unknown } }
    error?: { code?: number; message?: string }
  }
  if (parsed.error) {
    throw new Error(
      parsed.error.message ?? `The peer refused with ${parsed.error.code ?? "no code"}.`,
    )
  }
  const task = parsed.result?.task
  const artifacts = Array.isArray(task?.artifacts)
    ? (task.artifacts as Record<string, unknown>[])
    : []
  for (const artifact of artifacts) {
    const parts = Array.isArray(artifact.parts) ? (artifact.parts as Record<string, unknown>[]) : []
    for (const part of parts) {
      if (typeof part.text === "string" && part.text.trim() !== "") {
        return { text: part.text, taskId: typeof task?.id === "string" ? task.id : null }
      }
    }
  }
  const said = task?.status?.message as { parts?: { text?: string }[] } | undefined
  const text = said?.parts?.find((part) => typeof part.text === "string")?.text
  return { text: text ?? "", taskId: typeof task?.id === "string" ? task.id : null }
}

/** A JSON-RPC call to a peer's endpoint, for a caller that already knows which one. */
export function callEnvelope(id: unknown, method: string, params: unknown) {
  return { jsonrpc: "2.0", id, method, params }
}
