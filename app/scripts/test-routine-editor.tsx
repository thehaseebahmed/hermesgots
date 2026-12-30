/**
 * A routine is a screen of its own: `/b/<bot>/routines/<job>` reads the job from its host, by id, and
 * draws the app's pinned bar over a form holding what the host holds — its name, its prompt, when it
 * runs, where it delivers and which skills it may use. Nothing is written: Save is quiet while the
 * form still says what the host said, and a job the host no longer has says so and leads back to the
 * bot's routines.
 *
 * The boundary is Hermes's own: the job is `GET /api/jobs/<id>` and the bot's skills are the plugin's
 * `/skills`, so the screen is driven through the reads it really makes.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db } from "@/lib/db"
import { BotRoutinesRoute } from "@/App"
import { RoutineScreen, RoutinesScreen } from "@/routes/routines"
import { RoutinePage } from "@/routes/routine"

import {
  Path,
  absent,
  botProfile,
  click,
  find,
  findAll,
  findText,
  json,
  missing,
  mount,
  path,
  seedSettings,
  settle,
  text,
  type,
  until,
  wordsOf,
} from "./component-kit.tsx"

/** A bot whose host holds one routine, with every one of the form's five settings set. */
const BOT = botProfile("routine-editor", {
  id: "bot-editor",
  name: "Editable",
  hermesProfile: "editor",
})
/** A bot whose plugin advertises the edit route, and one whose plugin is too old to. */
const BOT_EDIT = botProfile("routine-edit-on", {
  id: "bot-edit-on",
  name: "Editable",
  hermesProfile: "on",
})
const BOT_OLD = botProfile("routine-edit-off", {
  id: "bot-edit-off",
  name: "Oldly",
  hermesProfile: "off",
})

const PROMPT = "Read the tide table and tell me what changed overnight."

const JOB = {
  id: "job-morning",
  name: "Morning watch",
  prompt: PROMPT,
  schedule: { kind: "interval", minutes: 30, display: "every 30m" },
  schedule_display: "every 30m",
  deliver: "gots:main",
  skills: ["skill-kept"],
  enabled: true,
  state: "scheduled",
  next_run_at: "2026-12-02T00:00:00Z",
  last_run_at: "2026-12-01T00:00:00Z",
  last_status: "ok",
}

/** What the bot's own skills read answers: one the routine also stores, one it does not. */
const SKILLS = [
  { name: "code-review", description: "Review a change." },
  { name: "plan", description: "Write a plan first." },
]

/** A write the app made, as the fake host saw it. */
interface Written {
  path: string
  method: string
  body: unknown
}

/** What the plugin's route answers to a save: the job it now holds, or the sentence it refuses with. */
type SaveAnswer = { job: unknown } | { refusal: string }

async function seedHost({
  bots = [BOT],
  jobs = [JOB],
  missing = false,
  features = [] as string[],
  save = { job: JOB } as SaveAnswer,
}: {
  bots?: (typeof BOT)[]
  jobs?: unknown[]
  /** Whether the host no longer holds the routine the address names. */
  missing?: boolean
  /** What the bot's plugin advertises. */
  features?: string[]
  /** What the plugin's own update route answers — the save is the one write this screen makes. */
  save?: SaveAnswer
} = {}) {
  await seedSettings({ developer: true, activeProfileId: bots[0]?.id })
  await db.profiles.clear()
  await db.profiles.bulkPut(bots)
  await db.conversations.clear()
  const writes: Written[] = []
  /** The routine a create made, so the page it lands on can read it back the way a host would. */
  let made: unknown = null
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const method = init?.method ?? "GET"
    // The official create: a POST the browser may send, unlike the PATCH the host's update route takes.
    if (url.pathname.endsWith("/api/jobs") && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}"))
      writes.push({ path: url.pathname, method, body })
      made = {
        ...JOB,
        id: "job-new",
        name: body.name,
        prompt: body.prompt,
        deliver: body.deliver,
        skills: body.skills,
        schedule: { kind: "cron", expr: body.schedule, display: body.schedule },
        schedule_display: body.schedule,
        last_run_at: null,
        last_status: null,
      }
      return json({ job: made })
    }
    if (url.pathname.endsWith("/api/jobs/job-new") && made) return json({ job: made })
    // The plugin's own door for an update: a POST, since a browser can't send a PATCH (`routines.py`).
    if (url.pathname.endsWith("/plugins/gots/cron/jobs/job-morning")) {
      writes.push({
        path: url.pathname,
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      })
      return "refusal" in save ? json({ error: save.refusal }, 400) : json({ job: save.job })
    }
    if (url.pathname.endsWith("/api/jobs/job-morning"))
      return missing ? json({ error: "Job not found" }, 404) : json({ job: JOB })
    if (url.pathname.endsWith("/api/jobs")) return json({ jobs })
    if (url.pathname.endsWith("/plugins/gots/cron/runs"))
      return json({ object: "cron_runs", jobs: {} })
    if (url.pathname.endsWith("/plugins/gots/skills")) return json({ object: "list", data: SKILLS })
    if (url.pathname.endsWith("/plugins/gots/info"))
      return json({
        name: "gots",
        version: "0.130.0",
        // Only the bot whose plugin is new enough advertises the write, as its host would.
        features: url.host.startsWith("routine-edit-on") ? features : [],
      })
    if (url.pathname.endsWith("/capabilities")) return json({ features: {} })
    return json({})
  }) as typeof fetch
  return writes
}

/**
 * A routine's form at the address its page's Edit opens, with the Routines list and the routine's
 * own page behind the ways back its bar carries.
 */
const routineScreen = (botId = BOT.id, jobId = JOB.id) => (
  <MemoryRouter initialEntries={[`/b/${botId}/routines/${jobId}`]}>
    <Path />
    <Routes>
      <Route path="b/:profileId/routines/:jobId" element={<RoutinePage />} />
      <Route path="b/:profileId/routines" element={<BotRoutinesRoute />} />
      <Route path="routines" element={<RoutinesScreen />} />
      <Route path="routines/:profileId/:jobId" element={<p data-routine-page />} />
    </Routes>
  </MemoryRouter>
)

/** A routine's page, with its form behind the address the page's Edit opens. */
const routinePage = (botId: string, jobId = JOB.id) => (
  <MemoryRouter initialEntries={[`/routines/${botId}/${jobId}`]}>
    <Path />
    <Routes>
      <Route path="routines" element={<p data-list />} />
      <Route path="routines/:profileId/:jobId" element={<RoutineScreen />} />
      <Route path="b/:profileId/routines/:jobId" element={<p data-routine />} />
    </Routes>
  </MemoryRouter>
)

const field = (id: string) => find(`#${id}`) as HTMLInputElement | HTMLTextAreaElement | null
const save = () => findAll("button").find((one) => wordsOf(one) === "Save") ?? null
const buttonSaying = (label: string) =>
  findAll("button").find((one) => wordsOf(one) === label) ?? null
/** One row of a pick list, by the words it reads. */
const pickRow = (list: string, label: string) =>
  findAll(`[data-pick-list="${list}"] li > button`).find((one) => wordsOf(one).includes(label)) ??
  null
test("a routine opens in its own screen with the settings the host holds", async () => {
  await seedHost()
  await mount(routineScreen(), async () => {
    await until(async () => Boolean(field("routine-name")), "the routine's form")
    // The pinned bar is the app's own: the routine's name, its state and its schedule in words, and
    // the way back to the list the card stands in.
    assert.equal(find("header h1")?.textContent, "Morning watch", "the bar names the routine")
    assert.ok(text().includes("Healthy"), "its state, as its badge words it")
    assert.ok(text().includes("Every 30 minutes"), "and when it runs, in words")
    assert.ok(find('[aria-label="Back to routines"]'), "the bar leads back to the bot's routines")

    assert.equal(field("routine-name")?.value, "Morning watch", "the name the host stores")
    assert.equal(field("routine-prompt")?.value, PROMPT, "the prompt the host stores")
    assert.equal(
      field("routine-schedule-count")?.value,
      "30",
      "the schedule's own count, in the control that changes it",
    )
    assert.ok(
      missing("[data-schedule-expression]"),
      "and no restatement of the string the reader never typed",
    )
    assert.ok(
      find('[data-setting="routine-deliver"]')?.textContent?.includes("This bot's chats"),
      "the delivery, as the choice it is",
    )
    assert.ok(
      find('[data-setting="routine-skills"]')?.textContent?.includes("skill-kept"),
      "the routine's own skills, kept even though the bot lists others",
    )
    assert.equal(
      find("[data-prompt-count]")?.textContent?.trim(),
      `${PROMPT.length} / 5,000`,
      "the prompt's count against the host's 5,000",
    )
    assert.equal(save()?.hasAttribute("disabled"), true, "nothing was changed, so Save is quiet")

    // The delivery is a pick of one: the bot's chats, ticked and carrying the stored `gots` target so
    // choosing it again writes nothing, and the one other meaning a routine can have.
    await click(find('[data-setting="routine-deliver"]'))
    await until(async () => Boolean(find('[data-pick-list="Deliver"]')), "the delivery pick")
    assert.equal(
      pickRow("Deliver", "This bot's chats")?.getAttribute("aria-checked"),
      "true",
      "the stored target, ticked",
    )
    assert.ok(pickRow("Deliver", "Nowhere — deliver nothing"), "and the one other meaning offered")
    await click(find('[data-popup-form] [aria-label="Close"]'))
    await settle()

    // Skills is a pick of many, over the routine's own skills and the bot's together.
    await click(find('[data-setting="routine-skills"]'))
    await until(async () => Boolean(find('[data-pick-list="Skills"]')), "the skills pick")
    const skills = findAll('[data-pick-list="Skills"] li > button')
    assert.deepEqual(
      skills.filter((one) => one.getAttribute("aria-pressed") === "true").map(wordsOf),
      ["skill-kept"],
      "the skill the routine holds, ticked",
    )
    assert.ok(pickRow("Skills", "code-review"), "and the bot's own skills offered beside it")
    assert.ok(pickRow("Skills", "plan"), "so a save cannot drop one the host still has")
  })
})

test("a routine that is gone says so, and leads back to the one screen", async () => {
  await seedHost({ missing: true })
  await mount(routineScreen(), async () => {
    await until(async () => text().includes("This routine is gone."), "the screen's sentence")
    assert.ok(findText("p", "This routine is gone."), "the screen says the routine is gone")
    absent("#routine-name", "and draws no form for a routine the host doesn't have")
    await click(buttonSaying("Back to routines"))
    // A routine that is gone has no page to step back onto, so the way back is the list itself.
    await until(async () => path() === "/routines", "the list in the address's place")
    assert.equal(find("header h1")?.textContent, "Routines", "the screen the way back names")
  })
})

/**
 * A save: the reader changes the prompt, presses Save, and only the prompt is written — through the
 * plugin's own POST, since a browser can't send the PATCH Hermes's cron route takes. The job the
 * host answers with is the one the draft is measured against from then on, so Save goes quiet.
 */
test("an edit sends only the fields the reader changed", async () => {
  const prompt = "Read the tide table and say what moved overnight."
  const writes = await seedHost({ save: { job: { ...JOB, prompt } } })
  await mount(routineScreen(), async () => {
    await until(async () => Boolean(field("routine-prompt")), "the routine's form")
    assert.equal(save()?.hasAttribute("disabled"), true, "nothing was changed, so Save is quiet")

    await type(field("routine-prompt"), prompt)
    await until(async () => save()?.hasAttribute("disabled") === false, "Save to wake")
    await click(save())

    await until(async () => writes.length > 0, "the save's request")
    assert.equal(
      writes[0].path,
      "/api/plugins/gots/cron/jobs/job-morning",
      "the plugin's own route",
    )
    assert.equal(writes[0].method, "POST", "a POST, which a browser may send")
    assert.deepEqual(writes[0].body, { prompt }, "the prompt, and no other key")
    await until(async () => save()?.hasAttribute("disabled") === true, "the draft re-based onto it")
    assert.equal(field("routine-prompt")?.value, prompt, "holding the job the host answered with")
  })
})

/**
 * A refusal: the host's own sentence is drawn on the form, above its actions, and every value stays
 * exactly as the reader typed it — nothing of the draft is lost to a save that didn't land.
 */
test("a refusal keeps the form and says the host's sentence", async () => {
  const prompt = "Read the tide table and say what moved overnight."
  const writes = await seedHost({ save: { refusal: "Say when the routine runs." } })
  await mount(routineScreen(), async () => {
    await until(async () => Boolean(field("routine-prompt")), "the routine's form")
    await type(field("routine-prompt"), prompt)
    await click(save())

    await until(async () => Boolean(find('[role="alert"]')), "the host's refusal")
    assert.equal(writes.length, 1, "one write was made, as the reader asked")
    assert.equal(
      wordsOf(find('[role="alert"]')),
      "Say when the routine runs.",
      "the host's sentence, in its own words",
    )
    const notice = find('[role="alert"]')
    const actions = find("[data-form-actions]")
    assert.ok(
      notice &&
        actions &&
        notice.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING,
      "drawn above the form's actions",
    )
    assert.equal(field("routine-prompt")?.value, prompt, "the draft as the reader left it")
    assert.equal(save()?.hasAttribute("disabled"), false, "so the same Save can be pressed again")
  })
})

test("a routine's Edit opens its form only where the host advertises it", async () => {
  await seedHost({
    bots: [BOT_EDIT, BOT_OLD],
    jobs: [{ ...JOB, schedule_display: "every 30m" }],
    features: ["routine_edit"],
  })
  const menuRow = (words: string) =>
    findAll('[role="menuitem"]').find((one) => wordsOf(one) === words) ?? null
  await mount(routinePage(BOT_EDIT.id), async () => {
    await until(async () => Boolean(find('[aria-label="Routine options"]')), "the page's options")
    await click(find('[aria-label="Routine options"]'))
    await until(async () => Boolean(menuRow("Edit")), "the page's Edit")
    await click(menuRow("Edit"))
    await until(
      async () => path() === `/b/${BOT_EDIT.id}/routines/job-morning`,
      "the routine's form address",
    )
    assert.ok(find("[data-routine]"), "the routine's form under the bot")
  })

  // The same page on a host whose plugin is too old to write a routine: no Edit to fail.
  await mount(routinePage(BOT_OLD.id), async () => {
    await until(async () => Boolean(find('[aria-label="Routine options"]')), "the page's options")
    await click(find('[aria-label="Routine options"]'))
    await until(async () => Boolean(menuRow("Run now")), "the page's options, open")
    assert.ok(!menuRow("Edit"), "a host that cannot save a routine offers no form that could not")
  })
})

/**
 * A schedule: the reader picks the shape, sets the time, and the expression the form shows is the one
 * it sends — the same grammar the host parses, so the proof line is never a second guess at it.
 */
test("picking weekdays at ten sends the expression the field shows", async () => {
  const expr = "0 10 * * 1-5"
  const writes = await seedHost({
    save: {
      job: { ...JOB, schedule: { kind: "cron", expr, display: expr }, schedule_display: expr },
    },
  })
  await mount(routineScreen(), async () => {
    await until(async () => Boolean(field("routine-name")), "the routine's form")
    await click(find('[data-setting="routine-schedule-preset"]'))
    await until(async () => Boolean(find('[data-pick-list="Schedule"]')), "the schedule pick")
    await click(pickRow("Schedule", "Weekdays"))
    await until(async () => Boolean(field("routine-schedule-time")), "the time of day")
    await type(field("routine-schedule-time"), "10:00")
    await until(
      async () =>
        find('[data-setting="routine-schedule-preset"]')?.textContent?.includes(
          "Weekdays at 10:00 AM",
        ) ?? false,
      "the shape in words",
    )
    assert.ok(
      missing("[data-schedule-expression]"),
      "a preset shows no expression of its own",
    )
    assert.ok(
      find('[data-setting="routine-schedule-preset"]')?.textContent?.includes(
        "Weekdays at 10:00 AM",
      ),
      "and the same shape in words",
    )
    await until(async () => save()?.hasAttribute("disabled") === false, "Save to wake")
    await click(save())
    await until(async () => writes.length > 0, "the save's request")
    assert.deepEqual(writes[0].body, { schedule: expr }, "the schedule, and no other key")
  })
})

test("picking Custom keeps the form on Custom, even when the string reads as a preset", async () => {
  // "every 30m" is a preset's shape, so nothing in the string says the reader chose Custom. Without
  // the choice being remembered, the sheet's pick lands them back on Minutes with no field to type in.
  const writes = await seedHost({})
  await mount(routineScreen(), async () => {
    await until(async () => Boolean(field("routine-name")), "the routine's form")
    await click(find('[data-setting="routine-schedule-preset"]'))
    await until(async () => Boolean(find('[data-pick-list="Schedule"]')), "the schedule pick")
    await click(pickRow("Schedule", "Custom expression"))
    await until(async () => Boolean(field("routine-schedule")), "the expression field")
    assert.equal(
      field("routine-schedule")?.value,
      "30m",
      "the expression it opened with is what the field holds",
    )
    await type(field("routine-schedule"), "0 7 * * *")
    await until(async () => save()?.hasAttribute("disabled") === false, "Save to wake")
    await click(save())
    await until(async () => writes.length > 0, "the save's request")
    assert.deepEqual(writes[0].body, { schedule: "0 7 * * *" }, "the expression the field holds")
  })
})

/**
 * A create: the same screen with nothing to read, saving all five settings through the official
 * `POST /api/jobs` — a create has nothing to be partial about — and landing on the routine it made.
 */
test("creating a routine sends what the form holds and lands on its own page", async () => {
  const writes = await seedHost()
  await mount(
    <MemoryRouter initialEntries={[`/b/${BOT.id}/routines/new`]}>
      <Path />
      <Routes>
        <Route path="b/:profileId/routines/:jobId" element={<RoutinePage />} />
        <Route path="b/:profileId/routines" element={<p data-list />} />
        <Route path="routines/:profileId/:jobId" element={<p data-routine-page />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await until(async () => Boolean(field("routine-name")), "the new routine's form")
      assert.equal(find("header h1")?.textContent, "New routine", "the bar says what is being made")
      const create = () => buttonSaying("Create")
      assert.equal(
        create()?.hasAttribute("disabled"),
        true,
        "a routine with no name and nothing to run is not made",
      )

      // A create nobody has written in shows no refusal: a red sentence over an empty field the
      // reader has not reached yet is a telling-off, not help.
      assert.ok(missing("[data-name-problem]"), "a pristine create shows no refusal")
      await type(field("routine-prompt"), "Read the tide table.")
      await until(
        async () => Boolean(find("[data-name-problem]")),
        "the refusal once something is written",
      )
      assert.ok(
        wordsOf(find("[data-name-problem]")).includes("Name the routine."),
        "the name is what a create still wants",
      )
      await type(field("routine-name"), "Tide watch")
      await until(async () => create()?.hasAttribute("disabled") === false, "Create to wake")
      await click(create())

      await until(async () => writes.length > 0, "the create's request")
      assert.equal(writes[0].path, "/api/jobs", "the official create")
      assert.equal(writes[0].method, "POST", "a POST, which a browser may send")
      assert.deepEqual(
        writes[0].body,
        {
          name: "Tide watch",
          prompt: "Read the tide table.",
          schedule: "0 9 * * *",
          deliver: "gots",
          skills: [],
        },
        "all five settings, since a create has nothing to be partial about",
      )
      await until(async () => path() === `/routines/${BOT.id}/job-new`, "the routine's own page")
      assert.ok(find("[data-routine-page]"), "the page of the routine it made")
    },
  )
})
