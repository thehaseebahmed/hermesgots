/** Runs the real app and BrowserRouter against a deterministic, synthetic host. */
import { db, type Conversation, type Profile } from "@/lib/db"
import { saveSettings } from "@/lib/device-settings"
import { setLayout } from "@/lib/layout-choice"
import { DEFAULT_PLACE_ORDER } from "@/lib/place-order"
import { moveNavigationPlace } from "@/lib/places-navigation"

const params = new URLSearchParams(location.search)
const ready = params.get("stt") === "on"
const working = params.get("work") === "on"
const now = Date.now()
const profile: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: "https://compact.invalid/v1",
  apiKey: "fixture",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}
await db.settings.put({ key: "setupDone", value: true })
await db.profiles.clear()
await db.profiles.bulkPut(
  params.get("layout") === "lineup"
    ? [profile, { ...profile, id: "p2", botId: "p2", name: "Scout" }]
    : [profile],
)
await db.conversations.clear()
setLayout(params.get("layout") === "lineup" ? "lineup" : "spotlight")
await saveSettings({
  placeOrder: moveNavigationPlace(
    moveNavigationPlace(DEFAULT_PLACE_ORDER, "threads", 1),
    "code",
    2,
  ),
})
localStorage.setItem("gots-next:theme", params.get("theme") ?? "light")
const row = (id: string, title: string, projectId?: string): Conversation => ({
  id,
  profileId: "p1",
  hermesSessionId: `s-${id}`,
  title,
  createdAt: now - 60_000,
  updatedAt: now - 30_000,
  changedAt: now - 30_000,
  lastLine: "A synthetic conversation",
  ...(projectId ? { projectId } : {}),
})
await db.conversations.bulkPut([
  row("thread1", "Review the gallery"),
  row("code1", "Design the downloads page", "gots"),
])
const projects = [
  {
    id: "gots",
    name: "Gots",
    created_at: now / 1000,
    status: "ready",
    folders: [
      { path: "/w/hermesgots", git: true, repo: "gotsfather/hermesgots", branch: "main" },
      { path: "/w/docs", git: true, repo: "gotsfather/docs", branch: "main" },
    ],
  },
]
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
const requests: { method: string; path: string }[] = []
const fixture = globalThis as typeof globalThis & {
  __compactComposer?: { requests: typeof requests; ready: boolean }
}
fixture.__compactComposer = { requests, ready }
const fetchReal = globalThis.fetch.bind(globalThis)
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), location.origin)
  if (url.origin === location.origin) return fetchReal(input, init)
  if (url.hostname !== "compact.invalid") return json({}, 404)
  const path = url.pathname
  const method = init?.method ?? (input instanceof Request ? input.method : "GET")
  requests.push({ method, path })
  if (path.endsWith("/health")) return json({ status: "ok", version: "compact-bench" })
  if (path.endsWith("/v1/capabilities"))
    return json({ features: { run_submission: true, run_events_sse: true, model_options: true } })
  if (path.endsWith("/info"))
    return json({
      features: ["projects", "prs_batch", "sessions", "todos", "session_merge", "research"],
      dictation: { ready, reason: ready ? undefined : "Not configured" },
    })
  if (path.endsWith("/projects")) return json({ projects })
  if (path.endsWith("/research")) return json({ missions: [] })
  if (path.endsWith("/runs/live"))
    return json({
      sessions: working ? { "s-thread1": "running" } : {},
      run_ids: working ? { "s-thread1": "bench-run" } : {},
      waiting: {},
      ended: {},
    })
  if (path.endsWith("/runs/bench-run/events"))
    return new Response(new ReadableStream<Uint8Array>(), {
      headers: { "content-type": "text/event-stream" },
    })
  if (path.endsWith("/messages")) return json({ data: [] })
  if (path.endsWith("/prs")) return json({ prs: {} })
  if (path.includes("/config")) return json({ values: { "agent.reasoning_effort": "medium" } })
  if (path.includes("/api/model/options"))
    return json({
      model: "bench-model",
      provider: "bench",
      providers: [{ name: "Bench", slug: "bench", models: ["bench-model"] }],
    })
  if (path.includes("/api/plugins/gots")) return json({})
  return json({}, 404)
}) as typeof globalThis.fetch
history.replaceState({}, "", params.get("path") ?? "/bot/p1/chat")
await import("@/main")
