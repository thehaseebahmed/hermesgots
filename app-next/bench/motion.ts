import { db, type Profile } from "@/lib/db"

// The motion bench's fixture: enough threads that All overflows the page and the sidebar, and a
// stable set every run so frame pacing, node counts and heap are compared like for like.
const now = Date.UTC(2026, 11, 18, 12, 0, 0)
const profiles: Profile[] = [
  {
    id: "p1",
    name: "Hermes",
    baseUrl: "https://bench.invalid/v1",
    apiKey: "bench",
    model: "",
    botId: "p1",
    createdAt: 1,
    updatedAt: 1,
  },
  {
    id: "p2",
    name: "Scout",
    baseUrl: "https://bench-scout.invalid/v1",
    apiKey: "bench",
    model: "",
    botId: "p2",
    createdAt: 2,
    updatedAt: 2,
  },
]
await db.settings.put({ key: "setupDone", value: true })
await db.profiles.bulkPut(profiles)
await db.conversations.clear()
const threads = Array.from({ length: 60 }, (_, i) => ({
  id: `bench-${i}`,
  profileId: "p1",
  hermesSessionId: `bench-${i}`,
  title: `Bench thread ${String(i + 1).padStart(2, "0")}`,
  createdAt: now - 30 * 24 * 60 * 60 * 1000,
  updatedAt: now - i * 60 * 60 * 1000,
  changedAt: now - i * 60 * 60 * 1000,
  lastLine: `The ${i + 1}th thread's last line for the bench.`,
  pinned: i > 0 && i % 9 === 0,
  archived: i > 48,
}))
// The first fourteen are today's, so Today has a short list and All a long one.
for (const t of threads.slice(0, 14)) t.updatedAt = now - (14 - Number(t.id.slice(6))) * 60 * 1000
await db.conversations.bulkPut(threads)

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

globalThis.fetch = (async (input: RequestInfo | URL) => {
  const path = new URL(String(input), location.origin).pathname
  if (path.endsWith("/health")) return json({ ok: true, version: "bench" })
  if (path.endsWith("/info")) return json({ features: ["shelf"] })
  if (path.endsWith("/runs/live")) return json({ runs: [], waiting: [], live: [] })
  if (path.includes("/api/plugins/gots")) return json({})
  return json({}, 404)
}) as typeof fetch

history.replaceState({}, "", new URLSearchParams(location.search).get("path") ?? "/bot/p1/threads")
await import("@/main")
