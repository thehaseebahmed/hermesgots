/**
 * Routines are a list and a page (ADR 0242). `/routines` lists every enabled bot's routines grouped
 * by what they need — Needs attention, Up next, Paused — with a bot's own trouble above the rows, and
 * a row opens the routine's page at `/routines/<bot>/<job>`: the failure as the page's one banner,
 * the next run under the bar, the last runs, and the Runs and Details tabs.
 *
 * The boundary is Hermes's own: each bot's host answers `/api/jobs` and the plugin's `/cron/runs`,
 * so the screens are driven through the reads they really make.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { BotRoutinesRoute } from "@/App"
import { db } from "@/lib/db"
import { forgetRoutineReads } from "@/lib/routine-reads"
import { RoutineScreen, RoutinesScreen } from "@/routes/routines"

import {
  Path,
  botProfile,
  click,
  find,
  findAll,
  json,
  mount,
  path,
  seedSettings,
  text,
  until,
  wordsOf,
} from "./component-kit.tsx"

const BOT_A = botProfile("routines-a", { id: "bot-a", name: "Aurora", hermesProfile: "a" })
const BOT_B = botProfile("routines-b", { id: "bot-b", name: "Bramble", hermesProfile: "b" })
/** A host with Hermes's jobs route and no Gots plugin: the runs route 404s. */
const BOT_C = botProfile("routines-c", { id: "bot-c", name: "Cobble", hermesProfile: "c" })
/** A host whose cron the server does not have. */
const BOT_D = botProfile("routines-d", { id: "bot-d", name: "Dimly", hermesProfile: "d" })

const soon = () => new Date(Date.now() + 40 * 60_000).toISOString()
const hourAgo = () => new Date(Date.now() - 60 * 60_000).toISOString()

const HOSTS: Record<
  string,
  { jobs: unknown[]; runs: Record<string, unknown[]>; refuses?: number; pluginless?: boolean }
> = {
  "routines-a.test": {
    jobs: [
      {
        id: "job-brief",
        name: "Morning brief",
        schedule: { kind: "cron", expr: "30 7 * * *", display: "30 7 * * *" },
        enabled: true,
        prompt: "Read my calendar and write me a brief.",
        deliver: "gots",
        skills: ["calendar"],
      },
      { id: "job-digest", name: "arXiv digest", schedule_display: "Mondays at 8", enabled: false },
    ],
    runs: {
      "job-brief": [
        {
          id: "run-brief-1",
          job_id: "job-brief",
          status: "completed",
          started_at: "2026-12-08T07:30:00Z",
          finished_at: "2026-12-08T07:30:47Z",
          delivery_outcome: "delivered",
        },
        {
          id: "run-brief-2",
          job_id: "job-brief",
          status: "completed",
          started_at: "2026-12-09T07:30:00Z",
          finished_at: "2026-12-09T07:30:41Z",
          delivery_outcome: "delivered",
        },
      ],
    },
  },
  "routines-b.test": {
    jobs: [
      {
        id: "job-uptime",
        name: "Uptime check",
        schedule_display: "Every 15 minutes",
        enabled: true,
        failure_streak: 2,
        last_status: "error",
        last_error: "status.example.com answered 503.",
      },
    ],
    runs: {
      "job-uptime": [
        {
          id: "run-up-1",
          job_id: "job-uptime",
          status: "failed",
          started_at: "2026-12-09T16:15:00Z",
          finished_at: "2026-12-09T16:15:05Z",
          error: "status.example.com answered 503.",
        },
      ],
    },
  },
  "routines-c.test": { jobs: [], runs: {}, pluginless: true },
  "routines-d.test": { jobs: [], runs: {}, refuses: 501 },
}

/** Each host's next run is a moment from now, so the page has a time ahead to say. */
function withTimes(raw: unknown) {
  const job = raw as Record<string, unknown>
  return { ...job, next_run_at: job.enabled ? soon() : null, last_run_at: hourAgo() }
}

async function seed(bots = [BOT_A, BOT_B]) {
  forgetRoutineReads()
  await seedSettings({ activeProfileId: bots[0].id })
  await db.profiles.clear()
  await db.profiles.bulkPut(bots)
  const writes: { method: string; path: string }[] = []
  const removed = new Set<string>()
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    const host = HOSTS[url.host]
    const method = init?.method ?? "GET"
    if (method !== "GET") {
      writes.push({ method, path: url.pathname })
      const deleted = url.pathname.match(/\/api\/jobs\/([^/]+)$/)
      if (deleted && method === "DELETE") removed.add(deleted[1])
      return json({ ok: true })
    }
    if (url.pathname.endsWith("/api/jobs"))
      return host?.refuses
        ? json({ error: { message: "Cron scheduler is not available." } }, host.refuses)
        : json({
            jobs: (host?.jobs ?? [])
              .filter((job) => !removed.has(String((job as { id: string }).id)))
              .map(withTimes),
          })
    if (url.pathname.endsWith("/plugins/gots/cron/runs"))
      return host?.pluginless
        ? json({ error: { message: "Not found." } }, 404)
        : json({ object: "cron_runs", jobs: host?.runs ?? {} })
    if (url.pathname.endsWith("/plugins/gots/info"))
      return json({ name: "gots", features: ["routine_edit"] })
    if (url.pathname.endsWith("/capabilities")) return json({ features: {} })
    return json({})
  }) as typeof fetch
  return writes
}

const screens = (entry = "/routines") => (
  <MemoryRouter initialEntries={[entry]}>
    <Path />
    <Routes>
      <Route path="routines" element={<RoutinesScreen />} />
      <Route path="routines/run/:runId" element={<p data-run />} />
      <Route path="routines/:profileId/:jobId" element={<RoutineScreen />} />
      <Route path="b/:profileId/routines" element={<BotRoutinesRoute />} />
      <Route path="b/:profileId/routines/:jobId" element={<p data-form />} />
    </Routes>
  </MemoryRouter>
)

/** The list's headings, each with the routine names under it, in the order they are drawn. */
const groups = () =>
  findAll("section[aria-label]")
    .filter((one) => one.querySelector('[data-slot="routine-rows"]'))
    .map((one) => [
      one.getAttribute("aria-label"),
      findAllIn(one, '[data-slot="routine-rows"] a').map(
        (row) => row.querySelector(".font-medium")?.textContent,
      ),
    ])
const findAllIn = (root: Element, selector: string) => [...root.querySelectorAll(selector)]
const rowOf = (name: string) =>
  findAll('[data-slot="routine-rows"] a').find((one) => wordsOf(one).includes(name)) ?? null
const button = (words: string) => findAll("button").find((one) => wordsOf(one) === words) ?? null
const menuRow = (words: string) =>
  findAll('[role="menuitem"]').find((one) => wordsOf(one) === words) ?? null

test("the list groups every bot's routines by what they need, and says each bot's trouble once", async () => {
  await seed([BOT_A, BOT_B, BOT_C, BOT_D])
  await mount(screens(), async () => {
    await until(async () => groups().length === 3, "the three headings")
    assert.deepEqual(groups(), [
      ["Needs attention", ["Uptime check"]],
      ["Up next", ["Morning brief"]],
      ["Paused", ["arXiv digest"]],
    ])
    assert.match(wordsOf(rowOf("Uptime check")), /Failed 2 times in a row/, "a failure's streak")
    assert.match(wordsOf(rowOf("Morning brief")), /· Aurora/, "the schedule and whose it is")
    assert.match(
      wordsOf(rowOf("Morning brief")),
      /in (39|40) min/,
      "the list's own time for the next run",
    )
    assert.match(wordsOf(rowOf("arXiv digest")), /Paused · Aurora/)
    assert.equal(
      rowOf("Uptime check")?.getAttribute("href"),
      "/routines/bot-b/job-uptime",
      "a row opens the routine's page",
    )
    await until(async () => Boolean(find('[data-slot="routines-plugin"]')), "the plugin's copy")
    assert.match(wordsOf(find('[data-slot="routines-plugin"]')), /Cobble/, "naming the bot")
    assert.ok(text().includes("Dimly: Cron isn't available on this Hermes server."), "a refusal")
  })
})

test("a pill narrows the list, and a bot's own address lands with its pill on", async () => {
  await seed()
  await mount(screens(), async () => {
    await until(async () => groups().length === 3, "the list")
    await click(button("Failing"))
    await until(async () => groups().length === 1, "the failing routines alone")
    assert.deepEqual(groups(), [["Needs attention", ["Uptime check"]]])
    await click(button("Aurora"))
    await until(async () => groups().length === 2, "Aurora's routines")
    assert.ok(!rowOf("Uptime check"), "another bot's routine is not drawn")
  })
  await mount(screens(`/b/${BOT_B.id}/routines`), async () => {
    await until(async () => path() === "/routines", "the list in the address's place")
    await until(async () => Boolean(rowOf("Uptime check")), "the bot's routine")
    assert.ok(!rowOf("Morning brief"), "only the named bot's routines for the visit")
    assert.equal(button("Bramble")?.getAttribute("aria-pressed"), "true", "with the bot's pill on")
  })
})

test("a failing routine's page says the failure once, as a banner with no retry of its own", async () => {
  await seed()
  await mount(screens(`/routines/${BOT_B.id}/job-uptime`), async () => {
    await until(async () => Boolean(find('[role="alert"]')), "the failure's banner")
    assert.equal(
      wordsOf(find('[role="alert"]')),
      "Failed 2 times in a row. status.example.com answered 503.",
    )
    assert.ok(!findAll('[role="alert"] button').length, "Run now is the page's one way to run it")
    assert.ok(button("Run now"), "under the bar, beside the next run")
    assert.ok(
      findAll('[data-slot="header-title"]').some((t) => t.textContent === "Uptime check"),
      "the routine's title in the bar",
    )
  })
})

test("a routine's page says its next run in two lines, its history, and opens a run", async () => {
  await seed()
  await mount(screens(`/routines/${BOT_A.id}/job-brief`), async () => {
    await until(async () => Boolean(find('[data-slot="routine-status"]')), "the routine's status")
    const status = wordsOf(find('[data-slot="routine-status"]'))
    assert.match(
      status,
      /^(Today|Tomorrow) at \d{1,2}:\d{2}\s?[AP]M\s?in (39|40) min/,
      "a day and a clock over how far off",
    )
    assert.match(status, /2 of 2 succeeded/, "how many of the last runs worked")
    assert.match(status, /~44s/, "and how long one takes")
    assert.ok(!find('[role="alert"]'), "a healthy routine has no banner")

    const runs = findAll('[data-slot="routine-runs"] button')
    assert.equal(runs.length, 2, "a row per run")
    assert.match(wordsOf(runs[0]), /Succeeded/, "newest first")
    await click(runs[0])
    await until(async () => path() === "/routines/run/run-brief-2", "the run's own screen")
  })
})

test("Run now, Edit and Delete act on the routine through its host", async () => {
  const writes = await seed()
  await mount(screens(`/routines/${BOT_A.id}/job-brief`), async () => {
    await until(async () => Boolean(button("Run now")), "the page's Run now")
    await click(button("Run now"))
    await until(async () => writes.length > 0, "the run's request")
    assert.deepEqual(writes[0], { method: "POST", path: "/api/jobs/job-brief/run" })

    await click(find('[aria-label="Routine options"]'))
    await until(async () => Boolean(menuRow("Delete")), "the bar's options")
    assert.ok(menuRow("Edit"), "Edit where the plugin can write a routine")
    await click(menuRow("Delete"))
    await until(async () => Boolean(find('[role="alertdialog"]')), "the confirmation")
    await click(
      findAll('[role="alertdialog"] button').find((one) => wordsOf(one) === "Delete") ?? null,
    )
    await until(async () => writes.some((one) => one.method === "DELETE"), "the delete's request")
    assert.ok(writes.some((one) => one.method === "DELETE" && one.path === "/api/jobs/job-brief"))
    await until(async () => path() === "/routines", "back on the list")
  })
})

test("the Details tab draws the settings as value rows, each opening the routine's form", async () => {
  await seed()
  await mount(screens(`/routines/${BOT_A.id}/job-brief`), async () => {
    await until(async () => Boolean(findAll('[role="tab"]').length), "the tabs")
    await click(findAll('[role="tab"]').find((one) => wordsOf(one) === "Details") ?? null)
    await until(async () => text().includes("Read my calendar"), "the prompt")
    assert.ok(text().includes("Delivers to"), "where it delivers")
    assert.ok(text().includes("calendar"), "the skills it may use")
    const row = (title: string) =>
      findAll("[data-settings-group] > *").find((one) => wordsOf(one).startsWith(title))
    await until(async () => row("Schedule")?.tagName === "BUTTON", "the plugin's answer")
    for (const title of ["Prompt", "Schedule", "Delivers to", "Skills"])
      assert.equal(row(title)?.tagName, "BUTTON", `${title} opens the form`)
    for (const title of ["Next run", "Bot"])
      assert.notEqual(row(title)?.tagName, "BUTTON", `${title} is derived, so it opens nothing`)
    await click(row("Schedule") ?? null)
    await until(async () => path() === `/b/${BOT_A.id}/routines/job-brief`, "the routine's form")
  })
})

test("a run's address is the run's screen, not a routine of a bot called run", async () => {
  await seed()
  await mount(screens("/routines/run/run-brief-2"), async () => {
    await until(async () => Boolean(find("[data-run]")), "the run's screen")
    assert.ok(!find('[data-slot="routine-status"]'), "and no routine's page")
  })
})

test("a routine page on a bot without the plugin says so, and a gone routine says it is gone", async () => {
  await seed([BOT_A, BOT_C])
  await mount(screens(`/routines/${BOT_C.id}/job-x`), async () => {
    await until(async () => Boolean(find('[data-slot="routines-plugin"]')), "the plugin's copy")
    assert.ok(button("Back to Routines"), "a way back, not a spinner")
  })
  await mount(screens(`/routines/${BOT_A.id}/job-gone`), async () => {
    await until(async () => text().includes("no longer on its host"), "the gone sentence")
    assert.ok(!find('[data-slot="routines-plugin"]'))
  })
})

/**
 * The foot's one action is the bot dropdown, since a routine belongs to a bot and a bot is picked from
 * one dropdown (ADR 0258). The foot's box refuses a press — its picks fan over the rows — so the pick
 * standing where the button stood has to give the press back, or the control is drawn and dead.
 */
test("the foot's New routine is the bot dropdown, and the press reaches it", async () => {
  await seed()
  await mount(screens(), async () => {
    await until(async () => groups().length === 3, "the list")
    const pill = find('[data-slot="list-foot"] button[aria-label="New routine"]')
    assert.ok(pill, "the foot's one action is the pick")
    assert.ok(
      pill.closest(".pointer-events-auto"),
      "and it stands in a box that takes a press, which the foot's own box does not",
    )
    await click(pill)
    await until(
      () => findAll("[data-bot-picker] [data-bot]").length === 2,
      "the bots a routine can belong to",
    )
    assert.deepEqual(
      findAll("[data-bot-picker] [data-bot]").map((row) => wordsOf(row)),
      ["Aurora", "Bramble"],
      "a row a bot, by the name it is called",
    )
  })
})
