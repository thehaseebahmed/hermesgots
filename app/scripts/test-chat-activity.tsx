/**
 * A simple chat keeps its steps out of the stream: each reply carries the stretch of work that made
 * it, and a tap on the reply reveals it. The rail it opens is the same WorkRow a code session shows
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

test("a finished reply keeps its work until it is tapped, then offers one pill", async () => {
  const opened: ActivityWork[] = []
  await mount(
    <ActivityReveal work={work} onOpen={(one) => opened.push(one)}>
      <p>Tonight’s backup finished at 3:12 with no errors.</p>
    </ActivityReveal>,
    async () => {
      const pills = () => [...document.querySelectorAll("button")].filter((one) => /Worked for/.test(one.textContent ?? ""))
      assert.equal(pills().length, 0, "no pill until the reply is tapped")
      const reply = find("[data-reveal]")
      assert.ok(reply, "the reply's words take the tap")
      assert.equal(reply.getAttribute("role"), null, "but the reply is not itself a button: it holds real ones")
      const key = find('button[aria-expanded]')
      assert.equal(key?.textContent, "Show how it worked", "a keyboard reaches the same pill by its own button")
      await click(reply)
      assert.equal(key?.getAttribute("aria-expanded"), "true")
      const pill = pills()[0]
      assert.equal(
        pill?.textContent?.trim(),
        "Worked for 9s - 1 step",
        "the pill says how long it worked and what it took",
      )
      await click(pill)
      assert.deepEqual(opened, [work], "the pill opens the steps it names")
    },
  )
})

test("a simple chat pairs each reply with the work above it, and leaves the work out", () => {
  const rows: ChatRow[] = [
    { k: "bot", id: "b1", t: "Good morning." },
    work,
    { k: "bot", id: "b2", t: "Backup finished." },
    { k: "day", id: "d2", t: "Today" },
  ]
  const shown = withWork(rows)
  assert.deepEqual(
    shown.map((one) => one.row.id),
    ["b1", "b2", "d2"],
    "no work row is drawn in the stream",
  )
  assert.equal(shown[0].work, undefined, "a reply with no work above it carries none")
  assert.deepEqual(shown[1].work, work, "the reply after it carries the work")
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

test("a tap on a reply's own buttons leaves the work hidden", async () => {
  const copied: string[] = []
  await mount(
    <ActivityReveal work={work}>
      <p>Done.</p>
      <div data-slot="reply-actions">
        <button type="button" aria-label="Copy this text" onClick={() => copied.push("Done.")} />
      </div>
    </ActivityReveal>,
    async () => {
      await click(find('button[aria-label="Copy this text"]'))
      assert.deepEqual(copied, ["Done."], "Copy still copies")
      assert.equal(find("[data-reveal]")?.getAttribute("data-open"), null, "and the pill stays away")
      await click(find('[data-slot="reply-actions"]'))
      assert.equal(
        find("[data-reveal]")?.getAttribute("data-open"),
        null,
        "a tap on the actions row itself does not reveal it",
      )
      await click(find("p"))
      assert.equal(find("[data-reveal]")?.getAttribute("data-open"), "true", "a tap on the words reveals it")
    },
  )
})

test("a tap on the words inside the reply's markdown reveals the pill", async () => {
  await mount(
    <ActivityReveal work={work}>
      <div data-slot="markdown">
        <p>Done.</p>
      </div>
    </ActivityReveal>,
    async () => {
      await click(find("p"))
      assert.equal(
        find("[data-reveal]")?.getAttribute("data-open"),
        "true",
        "the prose itself takes the tap, not only the padding around it",
      )
      await click(find("p"))
      assert.equal(
        find("[data-reveal]")?.getAttribute("data-open"),
        null,
        "and a second tap hides it",
      )
    },
  )
})

test("a tap anywhere outside a reply puts it back to normal", async () => {
  await mount(
    <>
      <ActivityReveal work={work}>
        <p data-first="">The first reply.</p>
      </ActivityReveal>
      <ActivityReveal work={work}>
        <p data-second="">The second reply.</p>
      </ActivityReveal>
      <p data-outside="">Somewhere else</p>
    </>,
    async () => {
      const open = () =>
        [...document.querySelectorAll("[data-reveal]")].map((one) => one.hasAttribute("data-open"))
      const pill = () =>
        [...document.querySelectorAll("button")].find((one) =>
          /Worked for/.test(one.textContent ?? ""),
        ) ?? null
      await click(find("[data-first]"))
      assert.deepEqual(open(), [true, false])
      await click(pill())
      assert.deepEqual(open(), [true, false], "its own pill is part of it")
      await click(find("[data-second]"))
      assert.deepEqual(open(), [false, true], "a tap on another reply opens that one alone")
      await click(find("[data-outside]"))
      assert.deepEqual(open(), [false, false])
      assert.equal(pill(), null, "and its pill goes")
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
      assert.equal(find("[data-reveal]"), null, "nothing to tap")
      assert.equal(find("button"), null, "and no button to reach it")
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
        await until(() => /All green/.test(find('[role="log"]')?.textContent ?? ""), "the thread is read")
        await click(find("[data-reveal]"))
        const pill = [...document.querySelectorAll("button")].find((one) =>
          /Worked for/.test(one.textContent ?? ""),
        )
        assert.ok(pill, "the reply reveals its work pill")
        await click(pill)
        const panel = find('aside[aria-label="Activity"]')
        assert.ok(panel, "the activity panel opens beside the thread")
        assert.match(panel.textContent ?? "", /pnpm lint|Ran a command/, "it shows the work's step")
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
