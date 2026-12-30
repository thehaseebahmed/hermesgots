/**
 * A changed file in a live coding session opens in the work pane on a wide screen, showing every
 * edit to the file together, and closing it brings the work list back.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Conversation, type Profile } from "@/lib/db"
import { BotHubScreen } from "@/screens/bot-hub"
import { click, find, mount, settle, until } from "./component-kit"

const HOST = "https://change-viewer.invalid"
const T = Date.now()

const profile: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: `${HOST}/v1`,
  apiKey: "k",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

const session: Conversation = {
  id: "c1",
  profileId: "p1",
  hermesSessionId: "s-changes",
  title: "Smoother drawer",
  projectId: "gots",
  createdAt: T - 60_000,
  updatedAt: T - 1_000,
  changedAt: T - 1_000,
}

const patch = (n: number, path: string, from: string, to: string, at: number) => [
  {
    id: n,
    role: "assistant",
    content: "",
    timestamp: at,
    tool_calls: [
      {
        id: `c${n}`,
        type: "function",
        function: {
          name: "patch",
          arguments: JSON.stringify({ path, old_string: from, new_string: to }),
        },
      },
    ],
  },
  {
    id: n + 1,
    role: "tool",
    content: JSON.stringify({
      success: true,
      diff: `--- a\n+++ b\n@@ -${at} +${at} @@\n-${from}\n+${to}`,
    }),
    tool_call_id: `c${n}`,
    tool_name: "patch",
    timestamp: at + 1,
  },
]

const rows = [
  { id: 1, role: "user", content: "Make the drawer smoother", timestamp: 1 },
  ...patch(2, "src/app/drawer.tsx", "width: 280", "width: 320", 12),
  ...patch(4, "src/app/drawer.tsx", "padding: 16px", "padding: 24px", 20),
  {
    id: 6,
    role: "assistant",
    content: "",
    timestamp: 3,
    tool_calls: [
      {
        id: "c6",
        type: "function",
        function: {
          name: "write_file",
          arguments: JSON.stringify({ path: "src/app/notes.md", content: "New note" }),
        },
      },
    ],
  },
  {
    id: 7,
    role: "tool",
    content: JSON.stringify({ success: true }),
    tool_call_id: "c6",
    tool_name: "write_file",
    timestamp: 4,
  },
  { id: 9, role: "assistant", content: "Done.", finish_reason: "stop", timestamp: 9 },
]

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

function host() {
  return (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/health")) return json({ status: "ok" })
    if (url.endsWith("/info"))
      return json({
        features: ["projects", "prs_batch", "sessions", "todos", "session_merge"],
        dictation: { ready: true },
      })
    if (url.endsWith("/runs/live")) return json({ sessions: {}, run_ids: {} })
    if (url.endsWith("/projects")) return json({ projects: [] })
    if (url.includes("/messages?")) return json({ data: rows })
    if (url.endsWith("/agents")) return json({ agents: [] })
    if (url.includes("/queue")) return json({ items: [] })
    if (url.includes("/prs")) return json({ prs: {} })
    return json({}, 404)
  }) as typeof fetch
}

test("a changed file opens in the work pane with all edits together and closes back to the work list", async () => {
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
          () => Boolean(find('aside[aria-label="The work"] section[aria-label="Changes"]')),
          "the work list shows the changed files beside the thread",
        )
        const aside = find('aside[aria-label="The work"]')!
        const row = find('button[aria-label="Open the edits to app/drawer.tsx"]')
        assert.ok(row, "a changed file row opens its viewer")
        await click(row)
        await until(
          () => Boolean(aside.querySelector('[role="dialog"][aria-label="drawer.tsx"]')),
          "the viewer opens inside the work pane",
        )
        const dialog = aside.querySelector('[role="dialog"][aria-label="drawer.tsx"]')!
        assert.equal(
          dialog.parentElement?.parentElement,
          aside,
          "the viewer swaps into the work pane's own box, not a sheet",
        )
        assert.match(
          dialog.getAttribute("class") ?? "",
          /\bw-full\b/,
          "and fills the pane's own width",
        )
        assert.equal(
          document.querySelectorAll('[role="dialog"]').length,
          1,
          "no second panel opens",
        )
        const text = dialog.textContent ?? ""
        assert.match(text, /width: 320/)
        assert.match(text, /padding: 24px/, "every edit to the file is drawn")
        assert.doesNotMatch(text, /Edit 1|Edit 2/, "the edits are one diff, not cards")
        assert.doesNotMatch(text, /\b\d+ edits?\b/, "no edit count line is drawn")
        assert.equal(aside.querySelector('[role="tab"]'), null, "no edit picker sits in the pane")
        assert.equal(dialog.querySelector("footer"), null, "the code block has no footer under it")
        assert.ok(dialog.querySelector(":scope > header"), "the viewer's header heads the pane")
        assert.equal(
          dialog.querySelector('button[aria-label="Previous file"]'),
          null,
          "a changed file does not step to another file",
        )
        assert.equal(dialog.querySelector('button[aria-label="Next file"]'), null)
        assert.equal(find('aside[aria-label="The work"] section[aria-label="Changes"]'), null)

        await click(dialog.querySelector('button[aria-label="Close"]'))
        await until(
          () => Boolean(find('aside[aria-label="The work"] section[aria-label="Changes"]')),
          "closing the viewer brings the work list back",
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
