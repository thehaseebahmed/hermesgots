import readline from "node:readline"
import { a2aProfile, readA2a, type A2aPeerRecord } from "./store.ts"
import { getCard, rpcUrl, send } from "./client.ts"

/**
 * The MCP server this host's agent is started with: two tools, and nothing else on stdout, because
 * stdout is the protocol. A peer's answer comes back as a tool result.
 */
export interface McpOptions {
  home: string
  profile: string
  fetchFn?: typeof fetch
}

const TOOLS = [
  {
    name: "a2a_list",
    description: "List the A2A peers this machine was given, with their addresses.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "a2a_call",
    description: "Ask another A2A peer a question and return its answer as text.",
    inputSchema: {
      type: "object",
      properties: {
        peer: { type: "string", description: "A peer name from a2a_list." },
        text: { type: "string", description: "What to ask." },
        contextId: { type: "string", description: "Optional: keep this exchange in one context." },
      },
      required: ["peer", "text"],
      additionalProperties: false,
    },
  },
]

async function peersOf(options: McpOptions): Promise<Record<string, A2aPeerRecord>> {
  const file = await readA2a(options.home)
  return a2aProfile(file, options.profile).peers
}

async function callTool(options: McpOptions, name: string, args: Record<string, unknown>) {
  if (name === "a2a_list") {
    const peers = await peersOf(options)
    const lines = Object.entries(peers).map(([peer, record]) => `${peer}: ${record.url}`)
    return { content: [{ type: "text", text: lines.length > 0 ? lines.join("\n") : "No peers." }] }
  }
  if (name === "a2a_call") {
    const peer = typeof args.peer === "string" ? args.peer : ""
    const text = typeof args.text === "string" ? args.text : ""
    const peers = await peersOf(options)
    const record = peers[peer]
    if (!record) throw new Error(`No peer named ${peer}. Ask a2a_list.`)
    if (text.trim() === "") throw new Error("A question needs text.")
    const fetchFn = options.fetchFn ?? fetch
    const card = await getCard(record.url, fetchFn)
    const answer = await send({
      url: rpcUrl(record.url, card),
      token: record.token,
      text,
      contextId: typeof args.contextId === "string" ? args.contextId : undefined,
      fetchFn,
    })
    return { content: [{ type: "text", text: answer.text || "(the peer answered nothing)" }] }
  }
  throw new Error(`No tool named ${name}.`)
}

/**
 * Answers JSON-RPC on stdin and writes it on stdout, one line at a time. Every failure is a JSON-RPC
 * error inside the answer, because a tool result the agent cannot read is worse than a refusal.
 */
export function serveMcp(options: McpOptions): { close: () => void } {
  const rl = readline.createInterface({ input: process.stdin, terminal: false })
  const write = (value: unknown) => process.stdout.write(`${JSON.stringify(value)}\n`)

  rl.on("line", (line) => {
    const trimmed = line.trim()
    if (trimmed === "") return
    let request: { id?: unknown; method?: unknown; params?: unknown }
    try {
      request = JSON.parse(trimmed) as { id?: unknown; method?: unknown; params?: unknown }
    } catch {
      write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Not JSON." } })
      return
    }
    const id = request.id ?? null
    void (async () => {
      try {
        if (request.method === "initialize") {
          write({
            jsonrpc: "2.0",
            id,
            result: {
              protocolVersion: "2025-06-18",
              capabilities: { tools: {} },
              serverInfo: { name: "gots-a2a", version: "1.0.0" },
            },
          })
          return
        }
        if (request.method === "tools/list") {
          write({ jsonrpc: "2.0", id, result: { tools: TOOLS } })
          return
        }
        if (request.method === "tools/call") {
          const params = (request.params ?? {}) as { name?: unknown; arguments?: unknown }
          const result = await callTool(
            options,
            typeof params.name === "string" ? params.name : "",
            (params.arguments ?? {}) as Record<string, unknown>,
          )
          write({ jsonrpc: "2.0", id, result })
          return
        }
        if (request.method === "notifications/initialized") return
        write({ jsonrpc: "2.0", id, error: { code: -32601, message: "No such method." } })
      } catch (err) {
        write({
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
          },
        })
      }
    })()
  })

  return { close: () => rl.close() }
}
