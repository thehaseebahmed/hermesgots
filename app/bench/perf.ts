import { db, type Profile } from "@/lib/db"

// The perf bench's fixture: one bot with two chats and a code session, each with a transcript of
// whole turns (tool calls, a todo, a reply with a list and a code block), and a host that answers
// from memory after `?delay=` ms. The same records every run, so startup, a chat's opening, typing
// and repeated visits are compared like for like.
const now = Date.UTC(2026, 11, 22, 12, 0, 0)
const sec = now / 1000
const profiles: Profile[] = [
  {
    id: "p1",
    name: "Hermes",
    baseUrl: "https://perf.invalid/v1",
    apiKey: "perf",
    model: "",
    botId: "p1",
    createdAt: 1,
    updatedAt: 1,
  },
]
const params = new URLSearchParams(location.search)
// `?bots=N` adds bots beside the first, on two hosts, each with chats of its own: Lineup draws
// every bot at once, so its cost is measured with more than one.
const BOTS = Math.max(1, Number(params.get("bots") ?? 1))
for (let b = 2; b <= BOTS; b++)
  profiles.push({
    ...profiles[0],
    id: `p${b}`,
    botId: `p${b}`,
    name: `Bot ${b}`,
    baseUrl: `https://perf${b % 2}.invalid/v1`,
  })
if (params.get("layout")) localStorage.setItem("gots-next:layout", params.get("layout")!)
await db.settings.put({ key: "setupDone", value: true })
await db.profiles.bulkPut(profiles)
await db.conversations.clear()
const chat = (
  id: string,
  title: string,
  minutesAgo: number,
  lastLine: string,
  projectId?: string,
) => ({
  id,
  profileId: "p1",
  hermesSessionId: `s-${id}`,
  title,
  createdAt: now - 864e5,
  updatedAt: now - minutesAgo * 6e4,
  changedAt: now - minutesAgo * 6e4,
  lastLine,
  ...(projectId ? { projectId } : {}),
})
await db.conversations.bulkPut([
  chat("chat-a", "Plan the weekend trip", 1, "Here's a plan."),
  chat("code-a", "Fix the login redirect", 2, "Done, PR opened.", "proj-1"),
  chat("chat-b", "Summarise the paper", 3, "Summary below."),
])

let n = 1000
const row = (session: string, role: string, extra: Record<string, unknown>) => ({
  id: n++,
  session_id: session,
  role,
  content: "",
  tool_call_id: null,
  tool_calls: null,
  tool_name: null,
  timestamp: sec - 3600 + n,
  token_count: null,
  finish_reason: null,
  reasoning: null,
  ...extra,
})
const call = (session: string, id: string, name: string, args: unknown, output: unknown) => [
  row(session, "assistant", {
    tool_calls: [
      { id, call_id: id, type: "function", function: { name, arguments: JSON.stringify(args) } },
    ],
  }),
  row(session, "tool", { content: JSON.stringify(output), tool_call_id: id, tool_name: name }),
]
function turns(session: string, count: number, code: boolean) {
  const out: unknown[] = []
  for (let t = 0; t < count; t++) {
    out.push(
      row(session, "user", {
        content: `Request number ${t + 1}: please look at the thing and change it so it works.`,
      }),
    )
    if (code && t === count - 1) {
      const todos = [
        { id: "1", content: "Find the redirect", status: "completed" },
        { id: "2", content: "Fix the guard", status: "completed" },
        { id: "3", content: "Run the tests", status: "in_progress" },
      ]
      out.push(...call(session, `todo_${session}_${t}`, "todo", { todos }, { todos }))
    }
    for (let c = 0; c < (code ? 4 : 2); c++) {
      const name = ["read_file", "terminal", "patch", "search_files"][c % 4]
      const args =
        name === "terminal"
          ? { command: "pnpm test" }
          : name === "patch"
            ? { path: `src/app${t}.ts`, old_string: "a", new_string: "b" }
            : { path: "src/app.ts", pattern: "login" }
      const output =
        name === "patch"
          ? { success: true, diff: `--- a/src/app${t}.ts\n+++ b/src/app${t}.ts\n-old\n+new\n+more` }
          : { output: "ok ".repeat(40) }
      out.push(...call(session, `call_${session}_${t}_${c}`, name, args, output))
    }
    out.push(
      row(session, "assistant", {
        content: `Here is the answer for request ${t + 1}.\n\n- One point that matters\n- Another point\n\n\`\`\`ts\nconst x = ${t}\n\`\`\`\n\nThat should do it.`,
        finish_reason: "stop",
      }),
    )
  }
  return out
}
const transcripts: Record<string, unknown[]> = {
  "s-chat-a": turns("s-chat-a", 6, false),
  "s-code-a": turns("s-code-a", 6, true),
  "s-chat-b": turns("s-chat-b", 3, false),
}
for (let b = 2; b <= BOTS; b++) {
  const mine = (id: string, title: string, minutesAgo: number, projectId?: string) => ({
    ...chat(`${id}-${b}`, `${title} ${b}`, minutesAgo + b * 5, "Done.", projectId),
    profileId: `p${b}`,
  })
  await db.conversations.bulkPut([
    { ...mine("main", "Main", 0), main: true },
    mine("chat", "Look into the thing", 1),
    mine("code", "Patch the build", 2, "proj-1"),
  ])
  for (const id of ["main", "chat", "code"])
    transcripts[`s-${id}-${b}`] = turns(`s-${id}-${b}`, 3, id === "code")
}

// `?history=N` adds N older chats, spread over the bots and the last year, one in three a code
// session, with their lines already read, as a device that has been used holds them.
const HISTORY = Number(params.get("history") ?? 0)
await db.conversations.bulkPut(
  Array.from({ length: HISTORY }, (_, i) => {
    const owner = profiles[i % profiles.length].id
    const at = now - 36e5 - Math.floor((i * 365 * 864e5) / HISTORY)
    return {
      ...chat(`old-${i}`, `Older chat number ${i}`, 0, "That is done, and here is what changed."),
      profileId: owner,
      createdAt: at - 36e5,
      updatedAt: at,
      changedAt: at,
      readAt: at + 1,
      lineAt: at + 1,
      ...(Math.floor(i / profiles.length) % 3 === 0 ? { projectId: "proj-1" } : {}),
    }
  }),
)
// `?turns=N` makes the first chat a long one.
const TURNS = Number(params.get("turns") ?? 0)
if (TURNS) transcripts["s-chat-a"] = turns("s-chat-a", TURNS, false)
if (TURNS)
  (transcripts["s-chat-a"].at(-1) as { content: string }).content =
    "Here is the answer for request 6."

/** The turn in flight, if one is: a message sent streams a reply of `?words=` words, 40 a second. */
const WORDS = Number(params.get("words") ?? 400)
let flight: { session: string; run: string } | undefined
let runs = 0
const SAID = "The trip works best by train, with one long walk and **two** short stops on the way. "
function streamed() {
  const encoder = new TextEncoder()
  const words = Array.from({ length: WORDS }, (_, i) => {
    const word = SAID.split(" ")[i % 17] ?? "on"
    return i > 0 && i % 60 === 0 ? `\n\n- ${word} ` : `${word} `
  })
  const { session, run } = flight!
  return new Response(
    new ReadableStream({
      async start(out) {
        const say = (event: object) =>
          out.enqueue(encoder.encode(`data: ${JSON.stringify({ run_id: run, ...event })}\n\n`))
        // By the clock, as a network does: a page too busy to read finds several words waiting.
        const from = performance.now()
        for (let seq = 0; seq < words.length;) {
          const due = Math.min(words.length, 1 + Math.floor((performance.now() - from) / 25))
          for (; seq < due; seq++) say({ event: "message.delta", seq, delta: words[seq] })
          await sleep(25)
        }
        const output = words.join("")
        transcripts[session].push(
          row(session, "assistant", { content: output, finish_reason: "stop" }),
        )
        flight = undefined
        say({ event: "run.completed", seq: words.length, output })
        ;(globalThis as { __streamed?: boolean }).__streamed = true
        out.close()
      },
    }),
    { headers: { "content-type": "text/event-stream" } },
  )
}

const DELAY = Number(params.get("delay") ?? 50)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input), location.origin)
  const path = url.pathname
  const asked = ((globalThis as { __asked?: Record<string, number> }).__asked ??= {})
  const what = path.replace(/\/api\/sessions\/[^/]+/, "/api/sessions/:id")
  asked[what] = (asked[what] ?? 0) + 1
  const messages = path.match(/\/api\/sessions\/([^/]+)\/messages$/)
  if (messages) {
    await sleep(DELAY)
    const rows = (transcripts[decodeURIComponent(messages[1])] ?? []).slice().reverse()
    const limit = Number(url.searchParams.get("limit") ?? 50)
    const offset = Number(url.searchParams.get("offset") ?? 0)
    return json({ object: "list", data: rows.slice(offset, offset + limit).reverse() })
  }
  if (path.endsWith("/v1/runs") && init?.method === "POST") {
    const body = JSON.parse(String(init.body)) as { session_id?: string; input?: unknown }
    const session = body.session_id ?? "s-chat-a"
    transcripts[session] ??= []
    transcripts[session].push(
      row(session, "user", { content: typeof body.input === "string" ? body.input : "Go on" }),
    )
    flight = { session, run: `run-${++runs}` }
    return json({ run_id: flight.run })
  }
  if (/\/v1\/runs\/[^/]+\/events$/.test(path)) return flight ? streamed() : json({}, 404)
  await sleep(DELAY / 2)
  if (path.endsWith("/health")) return json({ ok: true, version: "perf" })
  if (path.endsWith("/info"))
    return json({ features: ["sessions", "projects", "library", "prs_batch"] })
  if (path.endsWith("/runs/live"))
    return json(
      flight
        ? { sessions: { [flight.session]: "running" }, run_ids: { [flight.session]: flight.run } }
        : {},
    )
  if (path.includes("/projects"))
    return json({ projects: [{ id: "proj-1", name: "webapp", repos: [] }] })
  if (path.includes("/api/plugins/gots")) return json({})
  return json({}, 404)
}) as typeof fetch

history.replaceState({}, "", params.get("path") ?? "/bot/p1/threads")
;(globalThis as { __db?: unknown }).__db = db
await import("@/main")
