/**
 * The fixtures both interface tests stand on: a host with the plugin's two answers, a reply's block,
 * the rows of a thread with the code or card in them, and the lazy chunks warmed first so an
 * assertion is about the gate rather than a chunk that hasn't landed. Not a test file: a test file
 * imported by another runs its tests twice.
 */
import type { Message } from "@/lib/db"

import { type Call, findAll, json, settle, until } from "./component-kit.tsx"

/**
 * A host with the plugin's two answers: what it advertises, and the interface switch it holds. The
 * switch's own write can be refused, and its answer held in flight until `release()` so a test can
 * stand in the window before the app may draw.
 */
export function host({
  features = ["openui"],
  enabled = true,
  refuse,
  hold,
}: {
  features?: string[]
  enabled?: boolean
  refuse?: string
  /** Keep the switch's answer in flight until `release()`: the window before the app may draw. */
  hold?: boolean
} = {}) {
  const calls: Call[] = []
  const state = { enabled }
  let release: () => void = () => {}
  const gate = hold
    ? new Promise<void>((resolve) => {
        release = resolve
      })
    : Promise.resolve()
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const method = (init?.method ?? "GET").toUpperCase()
    const body = init?.body ? JSON.parse(String(init.body)) : null
    calls.push({ method, path: url.pathname, body })
    if (url.pathname.endsWith("/api/plugins/gots/info"))
      return json({ name: "gots", version: "0.29.1", features })
    if (url.pathname.endsWith("/api/plugins/gots/openui")) {
      if (!features.includes("openui")) return json({ error: { message: "Not Found" } }, 404)
      if (method === "POST") {
        if (refuse) return json({ error: { message: refuse } }, 500)
        state.enabled = body?.enabled === true
      }
      await gate
      return json({ object: "gots.openui", enabled: state.enabled, version: "1.0.1" })
    }
    if (/\/api\/sessions\/[^/]+\/messages$/.test(url.pathname)) return json({ data: [] })
    return json({ error: { message: `No route for ${method} ${url.pathname}` } }, 404)
  }
  return { calls, state, release, fetch: fetch as unknown as typeof globalThis.fetch }
}

export const SALES = [
  "# id: sales",
  "root = Stack([c])",
  'c = Card("Quarterly sales", "Up 12%.")',
].join("\n")

export const block = (body: string) => ["```openui-lang", body, "```"].join("\n")

export const ask = (content: string): Message => ({
  id: "ask",
  conversationId: "",
  role: "user",
  content,
  status: "done",
  createdAt: 1,
})

export const reply = (id: string, content: string, extra: Partial<Message> = {}): Message => ({
  id,
  conversationId: "",
  role: "assistant",
  content,
  status: "done",
  createdAt: 2,
  ...extra,
})

export const rows = () => findAll("[data-slot=message]")
export const replyRow = (needle: string) =>
  rows().find(
    (row) => row.getAttribute("data-align") === "start" && row.textContent?.includes(needle),
  )
export const codeOf = (row: Element | undefined) => row?.querySelector("div[data-md-code]")
export const cardOf = (row: Element | undefined) => row?.querySelector("[data-slot=card]")
export const labelOf = (code: Element) => code.querySelector("span")?.textContent

/** Waits for a drawing that happens a commit after the read it depends on. */
export async function drawn(check: () => boolean, what: string) {
  await until(async () => {
    await settle()
    return check()
  }, what)
}

export async function warm() {
  await import("@/lib/openui-thread.ts")
  await import("@/components/openui/openui-block")
  await import("@/components/chat/markdown-renderer")
}
