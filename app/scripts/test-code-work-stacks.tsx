/**
 * A coding session on a phone: the work sheet opens a changed file, or a Made picture, and the
 * viewer rises over the sheet it was picked from. Closing it comes back to the work list, still open.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Conversation, type Profile } from "@/lib/db"
import { BotHubScreen } from "@/screens/bot-hub"
import { click, find, leave, mount, settle, until } from "./component-kit"

const HOST = "https://work-stacks.invalid"
const T = Date.now()

const profile: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: `${HOST}/v1`,
  apiKey: "test",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

const session: Conversation = {
  id: "c1",
  profileId: "p1",
  hermesSessionId: "s-stacks",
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
  { id: 9, role: "assistant", content: "Done.", finish_reason: "stop", timestamp: 9 },
]

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

function host() {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/health")) return json({ status: "ok" })
    if (url.endsWith("/info"))
      return json({
        features: ["projects", "prs_batch", "sessions", "todos", "library"],
        dictation: { ready: true },
      })
    if (url.endsWith("/runs/live")) return json({ sessions: {}, run_ids: {} })
    if (url.endsWith("/projects")) return json({ projects: [] })
    if (url.endsWith("/sessions/s-stacks/library"))
      return json({
        folders: [
          {
            name: "library-tab",
            files: [{ name: "chart.png", path: "/l/library-tab/chart.png", at: T - 1_000 }],
          },
        ],
      })
    if (url.includes("/messages?")) return json({ data: rows })
    if (url.endsWith("/agents")) return json({ agents: [] })
    if (url.includes("/queue")) return json({ items: [] })
    if (url.includes("/prs")) return json({ prs: {} })
    if (init?.method === "POST" && url.endsWith("/media/url")) {
      const body = JSON.parse(String(init.body ?? "{}")) as { path?: string }
      return json({
        url: `${HOST}/media?path=${encodeURIComponent(body.path ?? "")}`,
        type: "image/png",
        size: 900,
        expires: Date.now() + 600_000,
      })
    }
    return json({}, 404)
  }) as typeof fetch
}

/** A phone's frame, so the screen draws its phone layout: sheets from the bottom edge. */
const phoneFrame = () =>
  ({
    width: 390,
    height: 844,
    top: 0,
    left: 0,
    right: 390,
    bottom: 844,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  }) as DOMRect

async function onThePhone(body: () => Promise<void>) {
  const realFetch = globalThis.fetch
  const wasRect = HTMLElement.prototype.getBoundingClientRect
  globalThis.fetch = host()
  HTMLElement.prototype.getBoundingClientRect = phoneFrame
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
      body,
    )
  } finally {
    globalThis.fetch = realFetch
    HTMLElement.prototype.getBoundingClientRect = wasRect
    await db.conversations.clear()
    await db.profiles.clear()
  }
}

const popup = (label: string) => find(`[role="dialog"][aria-label="${label}"]`)

/** The nearest ancestor carrying `data-closing`, as the CSS exit rules look for it. */
function closingAncestor(el: Element | null) {
  for (let node = el; node; node = node.parentElement)
    if (node.hasAttribute("data-closing")) return node
  return null
}

/** Opens The work from the session's own pill, which is the phone's way in. */
async function openTheWork() {
  await settle()
  await until(
    () =>
      [...document.querySelectorAll("button")].some((one) =>
        /Open the work/.test(one.getAttribute("aria-label") ?? ""),
      ),
    "the session draws its progress pill",
  )
  const pill = [...document.querySelectorAll("button")].find((one) =>
    /Open the work/.test(one.getAttribute("aria-label") ?? ""),
  )
  await click(pill ?? null)
  await until(() => Boolean(popup("The work")), "The work opens")
}

test("a changed file rises over the work sheet and closes back onto it", async () => {
  await onThePhone(async () => {
    await openTheWork()
    const sheet = popup("The work")
    assert.ok(sheet, "the work sheet is open")
    const row = find('button[aria-label="Open the edits to app/drawer.tsx"]')
    assert.ok(row, "the work sheet lists the changed file")
    await click(row)
    await until(() => Boolean(popup("drawer.tsx")), "the viewer opens")
    const viewer = popup("drawer.tsx")
    assert.ok(viewer, "the viewer is on screen")
    assert.ok(popup("The work"), "the work sheet stays open under it")
    assert.equal(
      sheet.contains(viewer),
      false,
      "the viewer is drawn over the frame, not inside the work sheet",
    )
    assert.ok(
      sheet.compareDocumentPosition(viewer) & Node.DOCUMENT_POSITION_FOLLOWING,
      "the viewer's portal comes after the work sheet's, so it is drawn over it",
    )

    // Escape closes the viewer alone, and it plays its exit before going.
    await settle()
    viewer.dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    )
    await settle()
    assert.ok(closingAncestor(popup("drawer.tsx")), "the viewer keeps its exit animation")
    await leave()
    assert.equal(popup("drawer.tsx"), null, "the viewer goes")
    assert.ok(popup("The work"), "the work sheet is still open, with its list")
    assert.ok(
      find('button[aria-label="Open the edits to app/drawer.tsx"]'),
      "the work list comes back",
    )
  })
})

test("a Made picture rises over the work sheet and closes back onto it", async () => {
  await onThePhone(async () => {
    await openTheWork()
    const sheet = popup("The work")
    assert.ok(sheet, "the work sheet is open")
    const row = find('button[aria-label="Open chart.png"]')
    assert.ok(row, "the work sheet lists the Made picture")
    await click(row)
    await until(() => Boolean(popup("chart.png")), "the Previewer opens the picture")
    const viewer = popup("chart.png")
    assert.ok(viewer, "the picture is on screen")
    assert.ok(popup("The work"), "the work sheet stays open under it")
    assert.equal(
      sheet.contains(viewer),
      false,
      "the picture is drawn over the frame, not inside the work sheet",
    )
    assert.ok(
      sheet.compareDocumentPosition(viewer) & Node.DOCUMENT_POSITION_FOLLOWING,
      "the Previewer's portal comes after the work sheet's, so it is drawn over it",
    )
  })
})
