/**
 * Automations on the Routines address, against a fake host that keeps what it is told: making one,
 * saving it, turning it on, running it and reading the run.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import type { Automation, RunStep, Step } from "@/lib/automation-plan"
import { db, type Profile } from "@/lib/db"
import { saveSettings } from "@/lib/device-settings"
import { BotHubScreen } from "@/screens/bot-hub"
import { LineupScreen } from "@/screens/lineup-hub"
import { click, find, mount, settle } from "./component-kit"

const profile = (id: string, baseUrl: string, apiKey: string): Profile => ({
  id,
  name: id === "p1" ? "Hermes" : "Coder",
  baseUrl,
  apiKey,
  model: "",
  botId: id,
  createdAt: id === "p1" ? 1 : 2,
  updatedAt: 1,
})

const CATALOGUE = {
  object: "gots.automation",
  code: true,
  bots: [
    {
      bot: "default",
      name: "Hermes",
      groups: [
        {
          source: "mcp",
          server: "github",
          label: "github",
          state: "ready",
          tools: [
            {
              name: "create_issue",
              description: "Open an issue",
              schema: {
                type: "object",
                required: ["title"],
                properties: { title: { type: "string" } },
              },
            },
          ],
        },
      ],
    },
  ],
}

interface FakeRun {
  id: string
  automation: Automation
  reads: number
  state: "running" | "done"
}

/** What the plugin sends: an empty error, way taken or end time is null, and `item` is left out. */
const stepRow = (
  step: Step,
  done: boolean,
): Record<keyof Omit<RunStep, "item" | "more">, unknown> => ({
  seq: 1,
  count: null,
  step_id: step.id,
  round: 1,
  state: done ? "done" : "running",
  result: done ? `result of ${step.id}` : null,
  cut: false,
  error: null,
  went: done ? "on" : null,
  started_at: Date.now() - 1000,
  ended_at: done ? Date.now() : null,
})

function fakeHost({
  features = ["automations"],
  mainKey = "own",
}: { features?: string[]; mainKey?: string } = {}) {
  const automations = new Map<string, Automation>()
  const runs: FakeRun[] = []
  const writes: { path: string; key: string; body: Record<string, unknown> }[] = []
  const asked: { path: string; key: string }[] = []
  const hold: {
    update?: Promise<unknown>
    refuse?: string
    refuseRemove?: string
    /** A result too long to come with its run. */
    long?: string
    finishAfter: number
  } = { finishAfter: 2 }
  let made = 0

  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

  const runRow = (run: FakeRun) => ({
    id: run.id,
    automation_id: run.automation.id,
    set_off: "hand",
    state: run.state,
    error: null,
    started_at: Date.now() - 2000,
    ended_at: run.state === "done" ? Date.now() : null,
  })
  const runOf = (run: FakeRun) => {
    const { id, name, when, first, steps } = run.automation
    const reached = run.state === "done" ? steps : steps.slice(0, run.reads + 1)
    return {
      ...runRow(run),
      automation: { id, name, when, first, steps },
      steps: reached.map((s, i) => {
        const row = stepRow(s, run.state === "done" || i < run.reads)
        return hold.long && row.state === "done"
          ? { ...row, result: hold.long.slice(0, 10), more: true }
          : row
      }),
    }
  }
  const view = (a: Automation) => {
    const last = runs.findLast((r) => r.automation.id === a.id)
    return { ...a, last_run: last ? runRow(last) : null }
  }

  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const path = url.pathname.replace(/^\/api\/plugins\/gots(\/p\/[^/]+)?/, "")
    const key = new Headers(init?.headers).get("Authorization")?.replace("Bearer ", "") ?? ""
    const post = init?.method === "POST"
    asked.push({ path, key })
    if (path === "/info") return json({ features })
    if (path === "/api/jobs") return json({ jobs: [] })
    if (path === "/cron/runs") return json({ jobs: {} })
    if (!path.startsWith("/automations"))
      return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
    if (key !== mainKey)
      return json(
        { error: { message: "Only the main profile.", code: "not_default_profile" } },
        403,
      )
    const body = post ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
    if (post) writes.push({ path, key, body })

    if (path === "/automations/tools") return json(CATALOGUE)
    if (path === "/automations" && !post)
      return json({ automations: [...automations.values()].map(view) })
    if (path === "/automations") {
      const automation = {
        ...body,
        id: `a${++made}`,
        on: false,
        needs: {},
        next_at: null,
        last_run: null,
        updated_at: Date.now(),
      } as Automation
      automations.set(automation.id, automation)
      return json({ automation }, 201)
    }
    const run = /^\/automations\/runs\/([^/]+)(\/steps\/)?/.exec(path)
    if (run) {
      const held = runs.find((r) => r.id === run[1])!
      if (run[2])
        return json({ step: { ...stepRow(held.automation.steps[0], true), result: hold.long } })
      if (held.state === "running") {
        held.reads += 1
        if (held.reads >= hold.finishAfter) held.state = "done"
      }
      return json({ run: runOf(held) })
    }
    const [, , id, route] = path.split("/")
    const held = automations.get(id)
    if (!held) return json({ error: "This automation is gone." }, 404)
    if (route === "runs")
      return json({ runs: runs.filter((r) => r.automation.id === id).map(runRow) })
    const stale = () =>
      body.base !== held.updated_at &&
      json({ error: { message: "It was changed somewhere else.", code: "changed" } }, 409)
    if (route === "remove") {
      if (hold.refuseRemove) return json({ error: hold.refuseRemove }, 503)
      automations.delete(id)
      return json({})
    }
    if (route === "on") {
      const refused = body.on && stale()
      if (refused) return refused
      const next = { ...held, on: body.on as boolean }
      automations.set(id, next)
      return json({ automation: view(next) })
    }
    if (route === "run") {
      const started: FakeRun = {
        id: `r${runs.length + 1}`,
        automation: held,
        reads: 0,
        state: "running",
      }
      runs.push(started)
      return json({ run: runOf(started) }, 202)
    }
    if (post) {
      await hold.update
      if (hold.refuse) return json({ error: hold.refuse }, 400)
      const refused = stale()
      if (refused) return refused
      const { base: _, ...saved } = body
      const next = { ...held, ...saved, updated_at: held.updated_at + 1 } as Automation
      automations.set(id, next)
      return json({ automation: view(next) })
    }
    return json({ automation: view(held) })
  }) as typeof globalThis.fetch

  return { fetch, automations, writes, asked, hold }
}

type Host = ReturnType<typeof fakeHost>

const seeded = (more: Partial<Automation> = {}): Automation => ({
  id: "seeded",
  name: "Nightly",
  on: false,
  when: { kind: "hand" },
  first: "s1",
  needs: {},
  next_at: null,
  last_run: null,
  updated_at: 1,
  steps: [
    {
      id: "s1",
      kind: "code",
      title: "Count",
      code: "return 1",
      inputs: {},
      paths: [{ id: "on", name: "", to: null }],
    },
  ],
  ...more,
})

const labsOn = { developer: true, workflows: true }

async function on(
  host: Host,
  address: string,
  profiles: Profile[],
  body: () => Promise<void>,
  settings: Record<string, unknown> = labsOn,
) {
  const realFetch = globalThis.fetch
  globalThis.fetch = host.fetch
  try {
    await saveSettings(settings)
    await db.profiles.bulkPut(profiles)
    await mount(
      <MemoryRouter initialEntries={[address]}>
        <Routes>
          <Route path="/all/*" element={<LineupScreen />} />
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      body,
    )
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
    await db.settings.clear()
  }
}

const only = (name: string) => [profile("p1", `https://${name}.invalid/v1`, "own")]

const pause = (ms: number) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)))

async function waitFor<T>(read: () => T, what: string): Promise<NonNullable<T>> {
  for (let i = 0; i < 500; i += 1) {
    const found = read()
    if (found) return found
    await pause(10)
  }
  assert.fail(`waited for ${what}`)
}

const buttons = () => [...document.querySelectorAll("button")]
const button = (name: string) =>
  buttons().find((b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name)
const starting = (words: string) => buttons().find((b) => b.textContent?.startsWith(words))
const press = async (name: string) => click(await waitFor(() => button(name), name))
const pressStarting = async (words: string) => click(await waitFor(() => starting(words), words))
const shows = (words: string) => document.body.textContent?.includes(words)
const section = () => find('section[aria-label="Automations"]')
const field = (selector: string) =>
  waitFor(() => find(selector) as HTMLInputElement | null, selector)

async function type(box: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = Object.getPrototypeOf(box) as object
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(box, value)
  await act(async () => {
    box.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}

/** The step's own name, in its settings. */
const nameBox = () =>
  waitFor(
    () =>
      [...document.querySelectorAll("label")]
        .find((l) => l.textContent?.startsWith("Name"))
        ?.querySelector("input"),
    "the name field",
  )

const updates = (host: Host, id = "seeded") =>
  host.writes.filter((w) => w.path === `/automations/${id}`)

test("an automation made in Routines runs and shows each result", async () => {
  const host = fakeHost()
  await on(host, "/bot/p1/routines", only("made"), async () => {
    await press("New automation")
    await press("Add a step after this")
    await pressStarting("Use a tool")
    await pressStarting("create_issue")
    await type(await field('[aria-label="title"]'), "Flaky test")
    await press("Close")
    await click(
      buttons().findLast((b) => b.getAttribute("aria-label") === "Add a step after this")!,
    )
    await pressStarting("Run code")
    await type(await field('[role="dialog"] textarea'), "return 2")
    await press("Close")

    await click(await field('[aria-label="Turned on"]'))
    await press("Turn on")
    await waitFor(() => host.automations.get("a1")?.on, "turned on")
    await press("Try it")

    await waitFor(() => shows("Finished in"), "the run to finish")
    assert.ok(shows("result of s1"), "the tool step's result")
    assert.ok(shows("result of s2"), "the code step's result")
    const [tool, code] = host.automations.get("a1")!.steps
    assert.equal(tool.kind === "tool" && tool.tool, "create_issue")
    assert.deepEqual(tool.kind === "tool" && tool.inputs.title, {
      from: "value",
      value: "Flaky test",
    })
    assert.equal(code.kind === "code" && code.code, "return 2")
  })
})

test("a save in flight does not lose newer typing", async () => {
  const host = fakeHost()
  host.automations.set("seeded", seeded())
  let answer = () => {}
  host.hold.update = new Promise<void>((done) => (answer = done))
  await on(host, "/bot/p1/routines/automation/seeded", only("flight"), async () => {
    await pressStarting("Count")
    await type(await nameBox(), "Tally")
    await waitFor(() => updates(host).length === 1, "the first save")
    await type(await nameBox(), "Tally up")
    host.hold.update = undefined
    await act(async () => answer())
    await settle()
    assert.equal((await nameBox()).value, "Tally up")
    await waitFor(
      () => host.automations.get("seeded")!.steps[0].title === "Tally up",
      "the next save",
    )
    assert.equal((await nameBox()).value, "Tally up")
  })
})

test("the draft is saved before it is turned on", async () => {
  const host = fakeHost()
  host.automations.set("seeded", seeded())
  await on(host, "/bot/p1/routines/automation/seeded", only("order"), async () => {
    await pressStarting("Count")
    await type(await nameBox(), "Tally")
    await press("Close")
    await click(await field('[aria-label="Turned on"]'))
    await press("Turn on")
    await waitFor(() => host.automations.get("seeded")!.on, "turned on")
    assert.deepEqual(
      host.writes.map((w) => w.path),
      ["/automations/seeded", "/automations/seeded/on"],
    )
  })
})

test("a refused save keeps the draft, and holds back turning on", async () => {
  const host = fakeHost()
  host.automations.set("seeded", seeded())
  host.hold.refuse = "This automation is too big to keep."
  await on(host, "/bot/p1/routines/automation/seeded", only("refused"), async () => {
    await pressStarting("Count")
    await type(await nameBox(), "Tally")
    await waitFor(() => updates(host).length === 1, "the save")
    await settle()
    assert.equal((await nameBox()).value, "Tally")
    await press("Close")
    await click(await field('[aria-label="Turned on"]'))
    await press("Turn on")
    await settle()
    assert.ok(!host.writes.some((w) => w.path.endsWith("/on")))
    assert.ok(starting("Tally"), "the draft is still on screen")
  })
})

/** The same automation, saved from another device since it was read here. */
const elsewhere = (host: Host, title: string) => {
  const held = host.automations.get("seeded")!
  host.automations.set("seeded", {
    ...held,
    steps: [{ ...held.steps[0], title }],
    updated_at: held.updated_at + 1,
  })
}

for (const [choice, kept] of [
  ["Use the other one", "Phone"],
  ["Keep mine", "Laptop"],
])
  test(`an edit made on two devices is the reader's to settle: ${choice}`, async () => {
    const host = fakeHost()
    host.automations.set("seeded", seeded())
    await on(host, "/bot/p1/routines/automation/seeded", only(`both-${kept}`), async () => {
      await pressStarting("Count")
      await nameBox()
      elsewhere(host, "Phone")
      await type(await nameBox(), "Laptop")
      await waitFor(() => button(choice), "the choice")
      assert.equal(host.automations.get("seeded")!.steps[0].title, "Phone")
      await press(choice)
      await waitFor(() => !button(choice), "the choice to close")
      await waitFor(() => host.automations.get("seeded")!.steps[0].title === kept, "the host's")
      assert.equal((await nameBox()).value, kept)
    })
  })

test("steps changed elsewhere are shown before they can be turned on", async () => {
  const host = fakeHost()
  host.automations.set("seeded", seeded())
  await on(host, "/bot/p1/routines/automation/seeded", only("unseen"), async () => {
    await waitFor(() => starting("Count"), "the step")
    elsewhere(host, "Delete everything")
    await click(await field('[aria-label="Turned on"]'))
    await press("Turn on")
    await waitFor(() => starting("Delete everything"), "the newer step")
    assert.equal(host.automations.get("seeded")!.on, false)
    await click(await field('[aria-label="Turned on"]'))
    await press("Turn on")
    await waitFor(() => host.automations.get("seeded")!.on, "turned on")
  })
})

test("a delete the host refused keeps what was still waiting", async () => {
  const host = fakeHost()
  host.automations.set("seeded", seeded())
  host.hold.refuseRemove = "Couldn’t reach it."
  await on(host, "/bot/p1/routines/automation/seeded", only("undeleted"), async () => {
    await pressStarting("Count")
    await type(await nameBox(), "Tally")
    await press("Close")
    await press("Automation options")
    await press("Delete")
    await waitFor(() => shows("Keep it"), "the question")
    await press("Delete")
    await waitFor(() => host.writes.some((w) => w.path.endsWith("/remove")), "the delete")
    await waitFor(() => host.automations.get("seeded")!.steps[0].title === "Tally", "the save")
  })
})

test("a long result is read whole when it is asked for", async () => {
  const host = fakeHost()
  host.automations.set("seeded", seeded({ on: true }))
  host.hold.long = `The start${" and more".repeat(9)}, to the last word`
  await on(host, "/bot/p1/routines/automation/seeded", only("long"), async () => {
    await press("Try it")
    await waitFor(() => shows("Finished in"), "the run to finish")
    await pressStarting("Count")
    assert.ok(!shows("the last word"))
    await press("Show all of it")
    await waitFor(() => shows("the last word"), "the whole result")
  })
})

test("leaving the page saves what was still waiting", async () => {
  const host = fakeHost()
  host.automations.set("seeded", seeded())
  await on(host, "/bot/p1/routines/automation/seeded", only("leaving"), async () => {
    await pressStarting("Count")
    await type(await nameBox(), "Tally")
    await press("Close")
    await click(buttons().find((b) => b.getAttribute("aria-label")?.startsWith("Back to"))!)
    await settle()
    assert.equal(updates(host).length, 1)
  })
})

test("no section without the feature", async () => {
  const host = fakeHost({ features: ["cron_runs"] })
  host.automations.set("seeded", seeded())
  await on(host, "/bot/p1/routines", only("older"), async () => {
    for (let i = 0; i < 5; i += 1) await settle()
    assert.equal(section(), null)
    assert.ok(!host.asked.some((a) => a.path.startsWith("/automations")))
  })
})

// Two linked bots open on Lineup, whose Routines shows each host's list once.
test("a non-main bot uses the main bot's connection", async () => {
  const host = fakeHost({ mainKey: "main" })
  host.automations.set("seeded", seeded())
  const bots = [
    profile("p1", "https://two.invalid/p/coder/v1", "coder"),
    profile("p2", "https://two.invalid/v1", "main"),
  ]
  await on(host, "/bot/p1/routines", bots, async () => {
    await waitFor(() => section()?.textContent?.includes("Nightly"), "the main bot's list")
    await pressStarting("Off")
    await pressStarting("Count")
    await type(await nameBox(), "Tally")
    await waitFor(() => updates(host).length === 1, "the save")
    assert.equal(updates(host)[0].key, "main")
  })
})

test("a non-main bot with no main bot linked shows no section and no error", async () => {
  const host = fakeHost({ mainKey: "main" })
  host.automations.set("seeded", seeded())
  const bots = [profile("p1", "https://lone.invalid/p/coder/v1", "coder")]
  await on(host, "/bot/p1/routines", bots, async () => {
    await waitFor(() => host.asked.some((a) => a.path === "/automations"), "the refusal")
    await settle()
    assert.equal(section(), null)
    assert.equal(find('[role="alert"]'), null)
  })
})

test("Workflows is a Labs flag: off, no automations show or are read", async () => {
  const host = fakeHost()
  host.automations.set("seeded", seeded({ on: true }))
  await on(host, "/bot/p1/routines", only("off"), async () => {
    await waitFor(() => shows("What, and when?"), "the routines home")
    await pause(300)
    assert.equal(section(), null)
    assert.equal(host.asked.some((a) => a.path.startsWith("/automations")), false)
  }, { developer: true, workflows: false })
})

test("turning Workflows on in Labs shows the host's automations", async () => {
  const host = fakeHost()
  host.automations.set("seeded", seeded({ on: true }))
  await on(host, "/bot/p1/routines", only("on"), async () => {
    await waitFor(() => shows("What, and when?"), "the routines home")
    assert.equal(section(), null)
    await saveSettings({ workflows: true })
    await waitFor(() => section()?.textContent?.includes("Nightly") ?? false, "the automations section")
  }, { developer: true, workflows: false })
})

test("the automation address goes back to Routines while Workflows is off", async () => {
  const host = fakeHost()
  host.automations.set("seeded", seeded({ on: true }))
  await on(host, "/bot/p1/routines/automation/seeded", only("back"), async () => {
    await waitFor(() => shows("What, and when?"), "the routines home")
    assert.equal(shows("Try it"), false, "no builder")
  }, { developer: true, workflows: false })
})

test("leaving a run stops its polling", async () => {
  const host = fakeHost()
  host.automations.set("seeded", seeded({ on: true }))
  host.hold.finishAfter = Infinity
  const reads = () => host.asked.filter((a) => a.path.startsWith("/automations/runs/")).length
  await on(host, "/bot/p1/routines/automation/seeded", only("polled"), async () => {
    await press("Try it")
    await waitFor(() => reads() >= 2, "the run to be read again")
    await press("Back to Nightly")
    const left = reads()
    await pause(2_000)
    assert.equal(reads(), left)
  })
})
