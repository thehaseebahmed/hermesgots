/**
 * A word of a reply draws the log and nothing around it. The bot's hub draws every place, its header
 * and the message box, so a hub that followed each word ran them all many times a second for as long
 * as the bot spoke. What the page does show, such as the bot starting a tool, still reaches it.
 */
import { countRenders } from "./component-renders.mjs"

import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Profile } from "@/lib/db"
import { BotHubScreen } from "@/screens/bot-hub"
import { click, find, mount, settle, until } from "./component-kit"
import { holdMain } from "./hold-main"

const HOST = "https://h.invalid"
const bot: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: `${HOST}/v1`,
  apiKey: "k",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

/** A host that takes one run and says on its stream what the test hands it. */
function host() {
  const bytes = new TextEncoder()
  let out: ReadableStreamDefaultController<Uint8Array> | undefined
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (init?.method === "POST" && url.endsWith("/v1/runs")) return json({ run_id: "r1" })
    if (url.endsWith("/v1/runs/r1/events"))
      return new Response(new ReadableStream<Uint8Array>({ start: (c) => void (out = c) }), {
        headers: { "Content-Type": "text/event-stream" },
      })
    if (url.includes("/messages?")) return json({ data: [] })
    return json({}, 404)
  }) as typeof fetch
  return {
    listening: () => out !== undefined,
    say: async (event: object) => {
      await act(async () => {
        out!.enqueue(bytes.encode(`data: ${JSON.stringify({ run_id: "r1", ...event })}\n\n`))
      })
    },
  }
}

test("a streamed word draws the log, not the hub around it", async () => {
  await db.profiles.bulkPut([bot])
  await holdMain()
  const page = host()
  await mount(
    <MemoryRouter initialEntries={["/bot/p1/chat"]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await settle()
      const box = find('textarea[aria-label="Message Hermes"]') as HTMLTextAreaElement
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
          box,
          "Plan it",
        )
        box.dispatchEvent(new Event("input", { bubbles: true }))
      })
      await click(find('button[aria-label="Send"]'))
      await until(page.listening, "the page follows the run")

      // The first word puts a reply on the page, which the page around it is told of.
      const said = () => find('[role="log"]')?.textContent ?? ""
      const word = async (delta: string) => {
        await page.say({ event: "message.delta", delta })
        await until(() => said().includes(delta.trim()), `"${delta}" is on screen`)
      }
      await word("The")
      await settle()
      const hub = countRenders("BotHubFor")
      const log = countRenders("ChatLog")
      const words = [" train", " leaves", " at", " nine"]
      for (const delta of words) await word(delta)
      assert.match(said(), /The train leaves at nine/, "every word is on screen")
      assert.ok(log() >= words.length, `the log drew for each word (${log()} times)`)
      assert.equal(hub(), 0, `the hub drew ${hub()} times for ${words.length} words`)

      // The count moves when the page has news, or a counter that never counts would pass above.
      await page.say({ event: "tool.started", tool: "terminal", tool_call_id: "t1", preview: "ls" })
      await settle()
      assert.ok(hub() > 0, "the hub draws when the bot starts a tool")
    },
  )
  await db.profiles.clear()
})
