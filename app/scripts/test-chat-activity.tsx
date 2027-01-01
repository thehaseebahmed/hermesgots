/**
 * A simple chat keeps its steps out of the stream: its last reply carries a pill for the stretch of
 * work that made it, and the pill opens the rail. The rail is the same WorkRow a code session shows
 * inline.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Conversation, type Profile } from "@/lib/db"
import { BotHubScreen } from "@/screens/bot-hub"
import {
  ActivityRail,
  ActivityReveal,
  LiveActivityPill,
  type ActivityWork,
} from "@/components/activity-rail"
import { withWork } from "@/chat-next/rows"
import type { ChatRow } from "@/chat-next/rows"
import { DeviceProvider } from "@/components/responsive"
import { WorkAside } from "@/components/code-parts"
import { click, find, mount, settle, until } from "./component-kit"
import { holdMain } from "./hold-main"

const work: ActivityWork = {
  k: "work",
  id: "w1",
  title: "Worked for 9s",
  summary: "Read 2 files · 9s",
  sub: "3 steps",
  steps: [{ kind: "read", t: "Read backup.log", items: ["~/Pictures"] }],
  done: true,
}

test("the last reply shows its work pill and the pill opens the activity", async () => {
  const opened: ActivityWork[] = []
  await mount(
    <ActivityReveal work={work} latest onOpen={(one) => opened.push(one)}>
      <p>Tonight’s backup finished at 3:12 with no errors.</p>
    </ActivityReveal>,
    async () => {
      const pill = [...document.querySelectorAll("button")].find((one) =>
        /Worked for/.test(one.textContent ?? ""),
      )
      assert.ok(pill, "the folded pill stands under the reply without a tap")
      assert.equal(
        pill.textContent?.trim(),
        "Worked for 9s - 1 step",
        "the pill says how long it worked and what it took",
      )
      assert.match(
        pill.getAttribute("aria-label") ?? "",
        /Show how it worked/,
        "its name says what the press does",
      )
      for (const token of ["h-11", "focus-visible:ring-2"])
        assert.ok(
          pill.classList.contains(token),
          `the pill keeps a 44 px press and focus ring (${token})`,
        )
      await click(find("p"))
      assert.ok(pill.isConnected, "a tap on the prose leaves the pill in place")
      await click(pill)
      assert.deepEqual(opened, [work], "the pill opens the steps it names")
    },
  )
})

test("a simple chat pairs every reply with the work that made it", () => {
  const other = { ...work, id: "w2", title: "Worked for 3s" }
  const rows: ChatRow[] = [
    work,
    { k: "bot", id: "b1", t: "Backup finished." },
    other,
    { k: "bot", id: "b2", t: "All clean." },
    { k: "day", id: "d2", t: "Today" },
  ]
  const shown = withWork(rows)
  assert.deepEqual(
    shown.map((one) => one.row.id),
    ["b1", "b2", "d2"],
    "no work row is drawn in the stream",
  )
  assert.deepEqual(shown[0].work, work, "an older reply carries the work that made it")
  assert.deepEqual(shown[1].work, other, "the last reply carries its work")
  const plain = withWork([
    work,
    { k: "bot", id: "p1", t: "One." },
    { k: "bot", id: "p2", t: "Two." },
  ])
  assert.deepEqual(plain[0].work, work, "a reply carries the work above it")
  assert.equal(plain[1].work, undefined, "a last reply with no work above it carries none")
})

test("an older reply reveals its pill on a tap, never a hold, and a tap outside hides it", async () => {
  const realNow = Date.now
  let now = 1_000
  Date.now = () => now
  try {
    await mount(
      <div>
        <ActivityReveal work={work}>
          <p>An older reply.</p>
        </ActivityReveal>
        <p data-outside>Elsewhere</p>
      </div>,
      async () => {
        const pill = () =>
          [...document.querySelectorAll("button")].find((one) =>
            /Worked for/.test(one.textContent ?? ""),
          )
        const words = find("p")!
        const touch = async (type: "pointerdown" | "pointerup") => {
          await act(async () => {
            words.dispatchEvent(
              new window.PointerEvent(type, {
                bubbles: true,
                pointerType: "touch",
                clientX: 2,
                clientY: 2,
              }),
            )
          })
        }
        assert.equal(pill(), undefined, "an older reply hides its pill until it is tapped")

        await touch("pointerdown")
        now += 450
        await touch("pointerup")
        await click(words)
        assert.equal(pill(), undefined, "a finger held on the reply reveals nothing")

        await act(async () => {
          words.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
        })
        await click(words)
        assert.equal(pill(), undefined, "a long-press or right-click menu reveals nothing")

        await touch("pointerdown")
        now += 100
        await touch("pointerup")
        await click(words)
        assert.ok(pill(), "a quick tap on the words shows its pill")

        await touch("pointerdown")
        now += 450
        await touch("pointerup")
        await click(words)
        assert.ok(pill(), "holding the reply leaves its shown pill where it is")

        await click(find("[data-outside]"))
        assert.equal(pill(), undefined, "a tap anywhere outside puts the pill away")

        await click(words)
        assert.ok(pill(), "the reply shows its pill again")
        const hide = [...document.querySelectorAll("button")].find(
          (one) => one.textContent?.trim() === "Hide how it worked",
        )
        await click(hide ?? null)
        assert.equal(pill(), undefined, "the keyboard toggle closes it too")
      },
    )
  } finally {
    Date.now = realNow
  }
})


test("the rail names the work once and shows every step under it", async () => {
  for (const device of ["phone", "desktop"] as const) {
    await mount(
      <DeviceProvider device={device}>
        <ActivityRail work={work} onClose={() => undefined} inline={device !== "phone"} />
      </DeviceProvider>,
      async () => {
        const dialog = find('[aria-label="Activity"]')!
        assert.ok(dialog, `${device} opens the rail`)
        const text = dialog.textContent ?? ""
        assert.match(text, /Worked for 9s/, `${device} says how long it worked`)
        assert.match(text, /1 step/, `${device} says how many steps it took`)
        assert.equal(
          (text.match(/Worked for 9s/g) ?? []).length,
          1,
          `${device} names the stretch once, in its header`,
        )
        assert.equal((text.match(/1 step/g) ?? []).length, 1, `${device} counts the steps once`)
        assert.equal(
          dialog.querySelectorAll("h3").length,
          device === "phone" ? 0 : 1,
          `${device === "phone" ? "the phone sheet leaves the heading to its own header" : "the panel keeps its own heading"}`,
        )
        assert.equal(
          dialog.querySelectorAll('button[aria-label*="Close"]').length,
          1,
          `${device} has one close control`,
        )
        assert.equal(
          dialog.querySelectorAll("button[aria-expanded]").length,
          0,
          `${device} does not fold the steps under a second copy of that line`,
        )
        assert.match(text, /Read backup\.log/, `${device} shows the steps themselves`)
      },
    )
  }
})

test("the activity panel takes the work panel's width and responsive floors", async () => {
  for (const device of ["tablet", "desktop"] as const) {
    await mount(
      <DeviceProvider device={device}>
        <ActivityRail work={work} onClose={() => undefined} inline />
        <WorkAside device={device}>The work</WorkAside>
      </DeviceProvider>,
      async () => {
        const activity = find('aside[aria-label="Activity"]')!
        const panel = find('aside[aria-label="The work"]')!
        assert.equal(
          activity.className,
          panel.className,
          `${device} gives the activity panel the work panel's width classes`,
        )
      },
    )
  }
})

test("a reply keeps its pill when its own buttons and prose are pressed", async () => {
  const copied: string[] = []
  await mount(
    <ActivityReveal work={work} latest>
      <p>Done.</p>
      <div data-slot="reply-actions">
        <button type="button" aria-label="Copy this text" onClick={() => copied.push("Done.")} />
      </div>
    </ActivityReveal>,
    async () => {
      const pill = () =>
        [...document.querySelectorAll("button")].find((one) =>
          /Worked for/.test(one.textContent ?? ""),
        )
      assert.ok(pill(), "the pill is drawn under the reply's actions row")
      await click(find('button[aria-label="Copy this text"]'))
      assert.deepEqual(copied, ["Done."], "Copy still copies")
      await click(find('[data-slot="reply-actions"]'))
      await click(find("p"))
      assert.ok(pill(), "and the pill stays through a press on the actions row or the words")
    },
  )
})

test("the live status pill sits close to the coin and draws no loader of its own", async () => {
  let opened = 0
  await mount(<LiveActivityPill line="Running a command" onOpen={() => opened++} />, async () => {
    const pill = find('button[aria-label="Current action: Running a command. Open activity"]')!
    assert.ok(pill, "the pill names what is happening now")
    assert.equal(
      pill.querySelector('[data-slot="spinner"]'),
      null,
      "the coin's own working state is the loader, not a second spinner in the pill",
    )
    assert.ok(pill.className.includes("-mt-1"), "the pill tucks behind the coin's badge")
    assert.ok(!pill.className.includes("-mt-2"), "not so close that the coin crowds the text")
    assert.ok(pill.className.includes("text-sm"), "the pill reads at the 14 px label size")
    await click(pill)
    assert.equal(opened, 1, "a tap opens the live activity")
  })
})

test("the status pill shows the bot's name as a plain label when the bot is idle", async () => {
  await mount(<LiveActivityPill line="Hermes" />, async () => {
    const pill = find('[data-live-pill="idle"]')!
    assert.ok(pill, "the pill stays visible when the bot is not working")
    assert.equal(pill.tagName, "SPAN", "the idle pill is a label, not a button")
    assert.equal(pill.textContent, "Hermes", "it names the bot")
    assert.equal(pill.querySelector("svg"), null, "it carries no chevron")
    assert.equal(find("button"), null, "nothing on the screen invites a tap")
  })
})

test("a reply with no steps is just its words", async () => {
  await mount(
    <ActivityReveal>
      <p>Hi</p>
    </ActivityReveal>,
    async () => {
      assert.equal(find("button"), null, "no pill and no hidden button to reach it")
      assert.equal(find("p")?.textContent, "Hi", "just the words")
    },
  )
})

test("a thread's revealed work pill opens the activity panel beside it", async () => {
  const realFetch = globalThis.fetch
  const profile: Profile = {
    id: "p1",
    name: "Hermes",
    baseUrl: "https://h.invalid/v1",
    apiKey: "k",
    model: "",
    botId: "p1",
    createdAt: 1,
    updatedAt: 1,
  }
  const thread: Conversation = {
    id: "other",
    profileId: "p1",
    hermesSessionId: "s-other",
    title: "Other",
    createdAt: 1,
    updatedAt: 1,
    changedAt: 1,
  }
  const rows = [
    { id: 1, role: "user", content: "Check the build", timestamp: 1 },
    {
      id: 2,
      role: "assistant",
      content: "",
      timestamp: 2,
      tool_calls: [
        { id: "c1", function: { name: "terminal", arguments: '{"command":"pnpm lint"}' } },
      ],
    },
    { id: 3, role: "tool", tool_call_id: "c1", content: "ok", timestamp: 3 },
    { id: 4, role: "assistant", content: "All green.", finish_reason: "stop", timestamp: 4 },
    { id: 5, role: "user", content: "Run tests", timestamp: 5 },
    {
      id: 6,
      role: "assistant",
      content: "",
      timestamp: 6,
      tool_calls: [
        { id: "c2", function: { name: "terminal", arguments: '{"command":"pnpm test"}' } },
      ],
    },
    { id: 7, role: "tool", tool_call_id: "c2", content: "ok", timestamp: 7 },
    { id: 8, role: "assistant", content: "All tests pass.", finish_reason: "stop", timestamp: 8 },
  ]
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/health")) return json({ status: "ok" })
    if (url.endsWith("/info")) return json({ features: [] })
    if (url.endsWith("/runs/live")) return json({ sessions: {}, run_ids: {} })
    if (url.includes("/messages?")) return json({ data: rows })
    if (url.endsWith("/agents")) return json({ agents: [] })
    if (url.includes("/queue")) return json({ items: [] })
    if (url.endsWith("/context") || url.endsWith("/failure") || url.endsWith("/v1/capabilities"))
      return json({})
    if (url.includes("/api/plugins/gots/info")) return json({ features: [] })
    if (url.includes("/api/plugins/gots/general")) return json({})
    if (url.includes("/api/jobs")) return json({ jobs: [] })
    if (init?.method === "POST") return json({})
    return json({}, 404)
  }) as typeof fetch
  const wasRect = HTMLElement.prototype.getBoundingClientRect
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: 1400, height: 900, top: 0, left: 0, right: 1400, bottom: 900, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
  await db.profiles.clear()
  await db.conversations.clear()
  await db.sessionRows.clear()
  await db.sessionStates.clear()
  await db.profiles.put(profile)
  await db.conversations.put(thread)
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/threads/other"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(
          () => /All tests pass/.test(find('[role="log"]')?.textContent ?? ""),
          "the thread is read",
        )
        const pillList = () =>
          [...document.querySelectorAll("button")].filter((one) =>
            /Worked for/.test(one.textContent ?? ""),
          )
        assert.equal(pillList().length, 1, "only the last reply shows a work pill by default")
        const lastText = [...(find('[role="log"]')?.querySelectorAll("p") ?? [])].find((p) =>
          /All tests pass/.test(p.textContent ?? ""),
        )
        assert.ok(lastText, "the last reply is drawn")
        assert.equal(
          lastText.compareDocumentPosition(pillList()[0]) & 4,
          4,
          "the pill stands under the last reply",
        )
        const olderText = [...(find('[role="log"]')?.querySelectorAll("p") ?? [])].find((p) =>
          /All green/.test(p.textContent ?? ""),
        )
        assert.ok(olderText, "the older reply is drawn")
        await act(async () => {
          olderText.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
        })
        await click(olderText)
        assert.equal(pillList().length, 1, "a hold on an older reply reveals no pill")
        await click(olderText)
        assert.equal(pillList().length, 2, "a tap on an older reply shows its own pill")
        assert.ok(
          pillList().some((one) => olderText.compareDocumentPosition(one) & 4),
          "the revealed pill stands under the older reply",
        )
        await click(find('[role="log"]'))
        assert.equal(pillList().length, 1, "a tap outside puts the older pill away")
        await click(olderText)
        const olderPill = pillList().find((one) => olderText.compareDocumentPosition(one) & 4)
        await click(olderPill ?? null)
        const panel = find('aside[aria-label="Activity"]')
        assert.ok(panel, "the activity panel opens beside the thread")
        assert.match(
          panel.textContent ?? "",
          /pnpm lint|Ran a command/,
          "it shows the older reply's work",
        )
        await click(find('[aria-label="Close activity"]'))
        assert.equal(find('aside[aria-label="Activity"]'), null, "closing it leaves the panel")
      },
    )
  } finally {
    HTMLElement.prototype.getBoundingClientRect = wasRect
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
    await db.sessionRows.clear()
    await db.sessionStates.clear()
  }
})

test("a running turn's activity lists its steps as they arrive", async () => {
  const realFetch = globalThis.fetch
  const profile: Profile = {
    id: "p1",
    name: "Hermes",
    baseUrl: "https://h.invalid/v1",
    apiKey: "k",
    model: "",
    botId: "p1",
    createdAt: 1,
    updatedAt: 1,
  }
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
  let push: ((line: string) => void) | undefined
  let end: (() => void) | undefined
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (url.endsWith("/health")) return json({ status: "ok" })
    if (url.endsWith("/info")) return json({ dictation: { ready: true } })
    if (url.includes("/api/model/options")) return json({ model: "m", providers: [] })
    if (url.endsWith("/skills")) return json({ data: [] })
    if (url.includes("/messages?")) return json({ data: [] })
    if (url.endsWith("/runs/live")) return json({ run_ids: {} })
    if (url.endsWith("/agents")) return json({ agents: [] })
    if (method === "POST" && url.endsWith("/v1/runs")) return json({ run_id: "r1" })
    if (url.endsWith("/v1/runs/r1/events")) {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          const bytes = new TextEncoder()
          push = (line) => controller.enqueue(bytes.encode(`data: ${line}\n\n`))
          end = () => controller.close()
        },
      })
      return new Response(body, { headers: { "Content-Type": "text/event-stream" } })
    }
    return json({}, 404)
  }) as typeof fetch
  const event = async (body: Record<string, unknown>) => {
    await act(async () => push?.(JSON.stringify({ run_id: "r1", ...body })))
    await settle()
  }
  await db.profiles.put(profile)
  await holdMain()
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/chat"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        const input = find("form textarea") as HTMLTextAreaElement
        await act(async () => {
          const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
          set?.call(input, "Is the backup done?")
          input.dispatchEvent(new Event("input", { bubbles: true }))
        })
        await act(async () => {
          const form = find("form") as HTMLFormElement
          form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
        })
        await settle()
        await event({
          event: "tool.started",
          seq: 0,
          tool: "terminal",
          preview: "pnpm test",
          tool_call_id: "c1",
        })
        await until(() => find('[data-live-pill="working"]') !== null, "the working pill")
        await click(find('[data-live-pill="working"]'))
        const panel = () => find('[aria-label="Activity"]')?.textContent ?? ""
        assert.match(panel(), /1 step/, "the panel counts the step at work")
        assert.match(panel(), /pnpm test/, "the panel lists the step at work")
        await event({
          event: "tool.started",
          seq: 1,
          tool: "read_file",
          preview: "app.log",
          tool_call_id: "c2",
        })
        assert.match(panel(), /2 steps/, "the panel counts the new step")
        assert.match(panel(), /app\.log/, "a step arriving while the panel is open shows in it")
        await event({ event: "run.completed", seq: 2 })
        await act(async () => end?.())
        await settle()
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})
