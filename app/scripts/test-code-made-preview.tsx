/**
 * A coding session's Library sidebar opens its files in the existing Previewer, beside the other
 * files in the same library folder.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Conversation, type Profile } from "@/lib/db"
import { BotHubScreen } from "@/screens/bot-hub"
import { click, find, mount, settle, until } from "./component-kit"

const HOST = "https://made-preview.invalid"
const T = Date.now()

const profile: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: `${HOST}/v1`,
  apiKey: "test-key",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

const session: Conversation = {
  id: "c1",
  profileId: "p1",
  hermesSessionId: "s-made",
  title: "Draw the tab",
  projectId: "gots",
  createdAt: T - 60_000,
  updatedAt: T - 1_000,
  changedAt: T - 1_000,
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

/** A host with one session's library folder, whose files the plugin signs on demand. */
function host() {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (url.endsWith("/health")) return json({ status: "ok" })
    if (url.endsWith("/info"))
      return json({ features: ["projects", "library"], dictation: { ready: true } })
    if (url.endsWith("/runs/live")) return json({ sessions: {}, run_ids: {} })
    if (url.endsWith("/projects")) return json({ projects: [] })
    if (url.endsWith("/sessions/s-made/library"))
      return json({
        folders: [
          {
            name: "library-tab",
            files: [
              { name: "chart.png", path: "/l/library-tab/chart.png", at: T - 1_000 },
              { name: "plan.md", path: "/l/library-tab/plan.md", at: T - 2_000 },
            ],
          },
        ],
      })
    if (url.includes("/messages?"))
      return json({
        data: [
          { id: 1, role: "user", content: "Make the tab", timestamp: 1 },
          { id: 2, role: "assistant", content: "Done.", finish_reason: "stop", timestamp: 2 },
        ],
      })
    if (url.endsWith("/agents")) return json({ agents: [] })
    if (url.includes("/queue")) return json({ items: [] })
    if (url.includes("/prs")) return json({ prs: {} })
    if (method === "POST" && url.endsWith("/media/url")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as { path?: string }
      return json({
        url: `${HOST}/media?path=${encodeURIComponent(body.path ?? "")}`,
        type: body.path?.endsWith(".png") ? "image/png" : "text/markdown",
        size: 900,
        expires: Date.now() + 600_000,
      })
    }
    return json({}, 404)
  }) as typeof fetch
}

test("a Library file opens in the Previewer", async () => {
  const realFetch = globalThis.fetch
  const wasRect = HTMLElement.prototype.getBoundingClientRect
  globalThis.fetch = host()
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({
      width: 1400,
      height: 900,
      top: 0,
      left: 0,
      right: 1400,
      bottom: 900,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect
  await db.conversations.clear()
  await db.profiles.clear()
  await db.profiles.put(profile)
  await db.conversations.put(session)
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/threads/c1"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await until(
          () => Boolean(find('aside[aria-label="The work"]')),
          "the work sidebar is beside the thread",
        )
        const library = find('section[aria-label="Library"]')
        assert.ok(library, "the Library section is in the sidebar")
        const row = library?.querySelector('button[aria-label="Open chart.png"]')
        assert.ok(row, "a Library row opens its file")
        await click(row ?? null)
        await until(
          () => Boolean(document.querySelector('[role="dialog"] img[alt="chart.png"]')),
          "the Previewer opens the Library file",
        )
        const dialog = document.querySelector('[role="dialog"]')!
        const aside = find('aside[aria-label="The work"]')
        assert.ok(aside, "the work pane stays in place")
        assert.equal(
          dialog.parentElement?.parentElement,
          aside,
          "the Previewer swaps into the work pane's own box, not a new drawer",
        )
        assert.match(dialog.getAttribute("class") ?? "", /\bw-full\b/, "and fills the pane's own width")
        assert.doesNotMatch(dialog.getAttribute("class") ?? "", /w-\[min\(720px,56%\)\]/)
        assert.equal(document.querySelectorAll('[role="dialog"]').length, 1, "no second panel opens")
        assert.ok(
          dialog.querySelector('ul[aria-label="Same folder"]'),
          "beside the folder's other files in the gallery",
        )
        assert.equal(
          (dialog.textContent ?? "").includes("Same folder"),
          false,
          "no Same folder heading",
        )
        assert.equal(dialog.querySelector("textarea"), null, "no bottom composer")
        assert.equal(find('aside[aria-label="The work"] section[aria-label="Library"]'), null)
        await click(dialog.querySelector('button[aria-label="Quote in chat"]'))
        await until(
          () => Boolean(find('ul[aria-label="Files in your message"]')),
          "quoting puts the file in the chat composer",
        )
        assert.match(
          find('ul[aria-label="Files in your message"]')?.textContent ?? "",
          /chart\.png/,
          "the quoted library image waits in the box",
        )
        assert.ok(document.querySelector('[role="dialog"]'), "the wide Previewer stays open")

        await click(dialog.querySelector('button[aria-label="Close"]'))
        await until(
          () => Boolean(find('aside[aria-label="The work"] section[aria-label="Library"]')),
          "closing the Previewer brings the work list back",
        )
        assert.equal(document.querySelector('[role="dialog"]'), null)
      },
    )
  } finally {
    globalThis.fetch = realFetch
    HTMLElement.prototype.getBoundingClientRect = wasRect
    await db.conversations.clear()
    await db.profiles.clear()
  }
})
