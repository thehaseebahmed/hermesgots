import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { PAGE as ROWS_PER_PAGE } from "@/chat-next/pages"
import { refreshCanvas } from "@/lib/canvases"
import { CHECK_OPENING } from "@/lib/check-report"
import { db } from "@/lib/db"
import { connectionKey, noteChange } from "@/lib/live"
import { CanvasEdit, CanvasView } from "@/routes/canvas"

import {
  atWidth,
  botProfile,
  click,
  findAll,
  find,
  json,
  missing,
  mount,
  seedSettings,
  shutSheet,
  until,
  wordsOf,
} from "./component-kit.tsx"

/**
 * A display wide enough for the canvas's three panes. The list's 412px, the chat's 412px and at
 * least 400px of page fit beside the sidebar only from 1440px collapsed and 1600px open, so these
 * are the widths a reader sees the page and its chat at once (`useSplitWide`).
 */
const threePanes = (body: () => Promise<void>) => atWidth(1600, body)

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Tip</title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
  </head>
  <body><h1>Tip</h1></body>
</html>`

const STEPS = [
  { phase: "planning", start: 0, end: 2_000 },
  { phase: "waiting", start: 2_000, end: 90_000 },
  { phase: "building", start: 90_000, end: 120_500 },
  { phase: "checking", start: 120_500, end: 121_000, flag: "failing" },
  { phase: "building", start: 121_000, end: 130_000 },
  { phase: "checking", start: 130_000, end: 131_500, flag: "passing" },
  { phase: "publishing", start: 131_500, end: 132_000 },
]

const BUILDS = [
  {
    id: "b2",
    session: "canvas-build-2",
    phase: "failed",
    activity: null,
    requests: ["and make it blue too"],
    summary: null,
    flag: "failing",
    version: null,
    at: 3,
    created_at: 3,
  },
  {
    id: "b1",
    session: "canvas-build-1",
    phase: "published",
    activity: null,
    requests: ["make the heading say Split the bill"],
    summary: "The heading now says Split the bill.",
    flag: "passing",
    version: 3,
    at: 2,
    created_at: 1,
    steps: STEPS,
  },
]

const WORKING = {
  id: "b3",
  session: "canvas-build-3",
  phase: "building",
  activity: "Building the page",
  requests: ["and make it blue too"],
  summary: null,
  flag: null,
  version: null,
  at: 4,
  created_at: 4,
  steps: [
    { phase: "planning", start: 0, end: 2_000 },
    { phase: "waiting", start: 2_000, end: 90_000 },
    { phase: "building", start: 90_000 },
  ],
}

const UNRECORDED = {
  id: "b3",
  session: "canvas-build-3",
  phase: "checking",
  activity: "Checking the rendered page",
  requests: ["make the heading say Split the bill"],
  summary: null,
  flag: null,
  version: null,
  at: 4,
  created_at: 4,
}

const WAITING = {
  id: "b5",
  session: "canvas-build-5",
  phase: "waiting",
  activity: "Waiting for your approval",
  requests: ["make the heading say Split the bill"],
  summary: null,
  flag: null,
  version: null,
  at: 5,
  created_at: 5,
  steps: [
    { phase: "planning", start: 0, end: 2_000 },
    { phase: "waiting", start: 2_000 },
  ],
}

/** The whole second the sheet's build ran on, as a session's rows are stamped by the host. */
const RAN_AT = 1_760_000_000

const VISITED = {
  id: "b4",
  session: "canvas-build-4",
  phase: "published",
  activity: null,
  requests: ["make the heading say Split the bill"],
  summary: "The heading says Split the bill, in blue.",
  flag: "passing",
  version: 4,
  at: 6,
  created_at: 6,
  steps: [
    { phase: "planning", start: RAN_AT * 1_000, end: (RAN_AT + 10) * 1_000 },
    { phase: "building", start: (RAN_AT + 10) * 1_000, end: (RAN_AT + 20) * 1_000 },
    {
      phase: "checking",
      start: (RAN_AT + 20) * 1_000,
      end: (RAN_AT + 30) * 1_000,
      flag: "failing",
    },
    { phase: "building", start: (RAN_AT + 30) * 1_000, end: (RAN_AT + 40) * 1_000 },
    {
      phase: "checking",
      start: (RAN_AT + 40) * 1_000,
      end: (RAN_AT + 50) * 1_000,
      flag: "passing",
    },
  ],
}

/** The build's own session, as the host stamps its rows: a request and its reply, a turn a pair. */
const VISITED_ROWS = [
  { id: 1, role: "user", content: "make the heading say Split the bill", timestamp: RAN_AT + 2 },
  {
    id: 2,
    role: "assistant",
    content: "The heading now says Split the bill.",
    timestamp: RAN_AT + 2,
  },
  { id: 3, role: "user", content: "and make it blue too", timestamp: RAN_AT + 12 },
  { id: 4, role: "assistant", content: "The heading is blue now.", timestamp: RAN_AT + 12 },
  { id: 5, role: "user", content: "check the tips", timestamp: RAN_AT + 22 },
  { id: 6, role: "assistant", content: "the tips look right", timestamp: RAN_AT + 22 },
  { id: 7, role: "user", content: "look at the tips once more", timestamp: RAN_AT + 40 },
  { id: 8, role: "assistant", content: "the tips are good now", timestamp: RAN_AT + 50 },
]

const CANVAS = {
  id: "c1",
  title: "A tip calculator",
  session_id: "gots-chat-1",
  chat_id: "chat-1",
  version: 3,
  pinned: false,
  archived: false,
  at: 5,
  created_at: 1,
  html: PAGE,
  tools: [],
  builds: true,
}

function serve(
  builds: readonly unknown[] = BUILDS,
  rows: readonly unknown[] = [],
  host: { unreadOlder?: boolean; idle?: boolean } = {},
) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (host.idle && url.pathname.endsWith("/runs/live")) {
      // The host runs nothing on any session, which is how a thread learns its run is over.
      return json({ sessions: {}, run_ids: {} })
    }
    if (url.pathname.endsWith("/info")) {
      return json({ version: "0.113.0", features: ["canvas", "canvas_builds", "queue"] })
    }
    if (url.pathname.endsWith("/canvases")) {
      const { html: _page, ...record } = CANVAS
      return json({ object: "gots.canvases", canvases: [record] })
    }
    if (url.pathname.endsWith("/canvases/c1/builds")) {
      return json({ object: "gots.canvas.builds", builds })
    }
    if (url.pathname.endsWith("/canvases/c1")) {
      return json({ object: "gots.canvas", canvas: CANVAS })
    }
    if (/\/api\/sessions\/[^/]+\/messages$/.test(url.pathname)) {
      // The host pages newest first: more rows than a page is the newest page read now and the
      // rest above it, and `unreadOlder` is a host whose pages above never land.
      const offset = Number(url.searchParams.get("offset") ?? 0)
      if (offset > 0 && host.unreadOlder) return json({ error: "no older page" }, 503)
      const end = Math.max(rows.length - offset, 0)
      return json({ data: rows.slice(Math.max(end - ROWS_PER_PAGE, 0), end), total: rows.length })
    }
    return json({}, 404)
  }) as typeof fetch
}

async function seed() {
  await seedSettings()
  await db.profiles.clear()
  await db.profiles.put(botProfile("canvas"))
  await db.messages.clear()
  await db.conversations.clear()
  await db.conversations.put({
    id: "chat-1",
    profileId: "bot-1",
    title: "A tip calculator",
    titleEdited: true,
    hermesSessionId: "gots-chat-1",
    createdAt: 1,
    updatedAt: 2,
    changedAt: 2,
    canvasId: "c1",
  })
}

async function drawLane(
  builds: readonly unknown[],
  body: () => Promise<void>,
  rows: readonly unknown[] = [],
  host: { unreadOlder?: boolean; idle?: boolean } = {},
  entry = "/canvas/c1",
) {
  serve(builds, rows, host)
  await seed()
  await mount(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/canvas" element={<div data-canvas-list />} />
        <Route path="/canvas/:id" element={<CanvasView />} />
        <Route path="/canvas/:id/edit" element={<CanvasEdit />} />
      </Routes>
    </MemoryRouter>,
    body,
  )
}

/**
 * Draws the lane over these builds, opens one of them as a reader pressing its row does, and runs
 * `inspect` with that sheet on the screen — the pop-up is part of the tree `mount` tears down, so
 * every assertion about it stands inside the body that drew it.
 */
async function openBuild(
  builds: readonly unknown[],
  rows: readonly unknown[],
  id: string,
  inspect: () => Promise<void>,
  host: { idle?: boolean } = {},
) {
  await drawLane(
    builds,
    async () => {
      await laneDrew(id)
      await pressRun(id)
      await until(
        () => Boolean(find('[data-popup-form] [data-slot="build-transcript"]')),
        "the build's run to open",
      )
      await inspect()
    },
    rows,
    host,
  )
}

/**
 * Opens a build's run as a reader does: a build at work by its step at work, a finished one by
 * unfolding its steps and pressing the last, and one the record names no visits of by its row.
 */
async function pressRun(id: string) {
  const steps = () => findAll(`[data-canvas-build="${id}"] [data-build-step]`)
  if (!steps().length) {
    const fold = find(`[data-canvas-build="${id}"] [data-build-steps-toggle]`)
    await click(fold ?? find(`[data-canvas-build="${id}"] [data-build-details]`))
    if (!steps().length) return
  }
  await click(steps().at(-1) ?? null)
}

/**
 * Draws the lane and announces the canvas's change, until the build `id` names is on the screen: what
 * every test here does before it reads a row, so a seed that forgets the change fails in one place.
 */
async function laneDrew(id: string) {
  const bot = (await db.profiles.get("bot-1"))!
  await act(async () => {
    await refreshCanvas("c1")
    await noteChange(connectionKey(bot), "canvas")
  })
  await until(() => Boolean(find(`[data-canvas-build="${id}"]`)), "the lane's build to draw")
}

/** The state a build's row says, without the flag that rides beside it. */
const stateOf = (row: Element | null) => wordsOf(row?.querySelector("[data-build-state]") ?? null)

/** The messages a build's sheet has drawn, by the words a row of the thread reads them with. */
const sheetMessages = () =>
  findAll('[data-popup-form] [data-slot="message"]').map((one) => wordsOf(one))

test(
  "the lane draws a build as one row, under its request, saying it published",
  threePanes(async () => {
    await drawLane(BUILDS, async () => {
      await laneDrew("b1")
      assert.deepEqual(
        findAll("[data-canvas-build]").map((one) => one.getAttribute("data-canvas-build")),
        ["b1", "b2"],
        "the builds stand oldest first, the newest at the foot",
      )
      const finished = find('[data-canvas-build="b1"]')
      const request = finished?.querySelector("[data-build-request]")
      assert.ok(request, "the finished build's request is drawn")
      assert.ok(request.closest('[data-slot="bubble"]'), "in the chat's own user bubble")
      assert.equal(
        request.closest('[data-slot="message"]')?.getAttribute("data-align"),
        "end",
        "on the right, where a chat draws what was said to the bot",
      )
      const summary = finished?.querySelector("[data-build-summary]")
      assert.ok(summary, "its summary is drawn")
      assert.ok(summary.querySelector('[data-slot="markdown"]'), "as the bot's own words")
      assert.ok(!summary.closest('[data-slot="bubble"]'), "and wears no bubble")
      const rows = findAll('[data-canvas-build="b1"] [data-build-details]')
      assert.equal(rows.length, 1, "a finished build folds into its one card")
      assert.equal(stateOf(rows[0]), "Published", "saying it published, and naming no version")
      const fold = find('[data-canvas-build="b1"] [data-build-steps-toggle]')
      assert.equal(
        wordsOf(fold?.querySelector("[data-build-count]") ?? null),
        "6 steps",
        "how many steps it took, the wait for the reader not among them",
      )
      assert.ok(!fold?.closest("[data-build-card]"), "said outside the build's card")
      assert.ok(
        missing('[data-canvas-build="b1"] [data-build-card] [data-build-count]'),
        "which holds the finished build alone",
      )
      assert.ok(missing('[data-canvas-build="b1"] [data-build-step]'), "its steps folded away")
      assert.equal(
        wordsOf(rows[0].querySelector("[data-build-flag]")),
        "Checks passed",
        "and what its checks found",
      )
      assert.ok(fold?.hasAttribute("aria-expanded"), "a row that unfolds its steps")
      assert.ok(!rows[0].hasAttribute("aria-expanded"), "while the card unfolds nothing")
      assert.ok(
        summary.compareDocumentPosition(rows[0]) & Node.DOCUMENT_POSITION_FOLLOWING,
        "the row stands under the reply it belongs to",
      )
      const failed = find('[data-canvas-build="b2"]')
      assert.equal(
        wordsOf(failed?.querySelector("[data-build-summary]") ?? null),
        "The build failed.",
        "a build that failed says so where its summary would be",
      )
      const failedRow = failed?.querySelector("[data-build-details]") ?? null
      assert.equal(stateOf(failedRow), "Failed", "and its row says the same in one word")
      assert.equal(
        wordsOf(failedRow?.querySelector("[data-build-flag]") ?? null),
        "Checks failed",
        "beside what its checks found",
      )
      assert.ok(
        find('[data-canvas-build="b2"] [data-build-retry]'),
        "the newest build failed, so it offers to try again",
      )
      assert.ok(missing('[data-canvas-build="b1"] [data-build-retry]'), "and only that one does")
    })
  }),
)

test(
  "a build at work is a row a step, the one at work saying what it is doing",
  threePanes(async () => {
    await drawLane([WORKING], async () => {
      await laneDrew("b3")
      const steps = findAll('[data-canvas-build="b3"] [data-build-step]')
      assert.deepEqual(
        steps.map(wordsOf),
        ["Planning · 2.0s", "Building the page"],
        "a row a step, in the host's own words for the one at work, and none for the wait",
      )
      assert.ok(steps[1].hasAttribute("data-working"), "the step at work pulses")
      assert.ok(!steps[0].hasAttribute("data-working"), "and a step that is over does not")
      assert.ok(!steps[1].hasAttribute("disabled"), "and each is pressable")
      assert.ok(missing('[data-canvas-build="b3"] [data-build-details]'), "no card until it ends")
      assert.ok(missing('[data-canvas-build="b3"] [data-build-summary]'), "no reply is drawn yet")
      assert.ok(missing("[data-build-retry]"), "nothing is offered to try again")
      assert.ok(
        !(document.body.textContent ?? "").includes("The build was stopped."),
        "and it is not said to have stopped",
      )
      assert.ok(missing("[data-canvas-builds] .border-dashed"), "no dashed card stands in the lane")
    })
  }),
)

test(
  "a build waiting on the reader draws no row for the wait, and nothing pulses",
  threePanes(async () => {
    await drawLane([WAITING], async () => {
      await laneDrew("b5")
      const steps = findAll('[data-canvas-build="b5"] [data-build-step]')
      assert.deepEqual(steps.map(wordsOf), ["Planning · 2.0s"], "the plan card says the wait")
      assert.ok(missing("[data-build-step][data-working]"), "a wait is not work: nothing pulses")
    })
  }),
)

test(
  "a finished build's steps unfold outside its card, and fold again",
  threePanes(async () => {
    await drawLane([VISITED], async () => {
      await laneDrew("b4")
      const card = find('[data-canvas-build="b4"] [data-build-steps-toggle]')
      assert.equal(card?.getAttribute("aria-expanded"), "false", "the steps start folded")
      await click(card)
      assert.deepEqual(
        findAll('[data-canvas-build="b4"] [data-build-step]').map(wordsOf),
        [
          "Planning · 10.0s",
          "Building · 10.0s",
          "Checking · Checks failed · 10.0s",
          "Building · 10.0s",
          "Checking · Checks passed · 10.0s",
        ],
        "every step it took, what its checks found and how long each took",
      )
      assert.equal(card?.getAttribute("aria-expanded"), "true")
      assert.ok(
        missing('[data-canvas-build="b4"] [data-build-card] [data-build-step]'),
        "and none of them inside the build's card",
      )
      assert.ok(missing("[data-popup-form]"), "unfolding opens no sheet")
      await click(card)
      assert.ok(missing('[data-canvas-build="b4"] [data-build-step]'), "and it folds them again")
    })
  }),
)

test(
  "a step opens the whole run, at the mark where that step began",
  threePanes(async () => {
    await drawLane(
      [VISITED],
      async () => {
        await laneDrew("b4")
        await click(find('[data-canvas-build="b4"] [data-build-steps-toggle]'))
        await click(findAll('[data-canvas-build="b4"] [data-build-step]')[2] ?? null)
        await until(() => sheetMessages().length === 8, "the whole run, not the step's part")
        const mark = find(
          `[data-popup-form] [data-message-id="mark-${(RAN_AT + 20) * 1_000}"] [data-build-mark]`,
        )
        assert.ok(mark, "the step's mark is a place the thread can be scrolled to")
        assert.equal(wordsOf(mark), "Checking · Checks failed · 10.0s")
      },
      VISITED_ROWS,
    )
  }),
)

test(
  "Try again sends a failed build's requests again",
  threePanes(async () => {
    const queued: string[] = []
    const failed = { ...BUILDS[0], requests: ["make it blue", "and bigger"] }
    await drawLane([failed], async () => {
      const fetched = globalThis.fetch
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input))
        if (url.pathname.endsWith("/queue") && init?.method === "POST") {
          // The build failed, so its requests are queued again for the canvas to hand a build.
          queued.push(JSON.parse(String(init.body)).text)
          return json({ object: "gots.queued", item: { id: "q1", text: "" } })
        }
        return fetched(input, init)
      }) as typeof fetch
      await laneDrew("b2")
      await click(find("[data-build-retry]"))
      await until(() => queued.length === 2, "the requests to be queued again")
      assert.deepEqual(
        queued,
        ["make it blue", "and bigger"],
        "every request the build took, each its own message in the order it was asked",
      )
    })
  }),
)

test(
  "a build the record predates draws its one row from the phase it is in",
  threePanes(async () => {
    await drawLane([UNRECORDED], async () => {
      await laneDrew("b3")
      const row = find('[data-canvas-build="b3"] [data-build-details]')
      assert.equal(stateOf(row), "Checking the rendered page", "the line the record holds")
      assert.ok(missing("[data-build-step]"), "with no visit rows to draw")
    })
  }),
)

test(
  "pressing a build at work opens the run as far as it has got",
  threePanes(async () => {
    const turns = [
      { id: 1, role: "user", content: "make the heading say Split the bill", timestamp: RAN_AT },
      {
        id: 2,
        role: "assistant",
        content: "Filed the plan and wrote the draft.",
        timestamp: RAN_AT + 2,
      },
    ]
    await openBuild([WORKING], turns, "b3", async () => {
      assert.equal(
        wordsOf(find('[data-popup-form] [data-slot="sheet-title"]')),
        "Building",
        "a build at work is titled by what it is doing",
      )
      assert.equal(
        wordsOf(find('[data-popup-form] [data-slot="sheet-description"]')),
        "and make it blue too",
        "and described by what it was asked for",
      )
      await until(() => sheetMessages().length > 0, "the run's turns to be read and drawn")
      assert.ok(
        sheetMessages().some((words) => words.includes("make the heading say Split the bill")),
        "the run draws the request it began with",
      )
      assert.ok(
        sheetMessages().some((words) => words.includes("Filed the plan and wrote the draft.")),
        "and the work it has done so far",
      )
      assert.ok(
        find('[data-popup-form] [data-slot="build-transcript"] [data-slot="message-scroller"]'),
        "the thread inside the pop-up keeps its own scroller",
      )
      assert.ok(missing("[data-build-window-empty]"), "and no step of a build is said to be empty")
    })
  }),
)

test(
  "pressing a finished build opens the run it published",
  threePanes(async () => {
    await openBuild([VISITED], VISITED_ROWS, "b4", async () => {
      assert.equal(
        wordsOf(find('[data-popup-form] [data-slot="sheet-title"]')),
        "Build",
        "a build that ended is titled by the build",
      )
      await until(() => sheetMessages().length === 8, "the run's turns to be read and drawn")
      const run = sheetMessages().join("\n")
      const said = [
        "make the heading say Split the bill",
        "The heading now says Split the bill.",
        "and make it blue too",
        "The heading is blue now.",
        "check the tips",
        "the tips look right",
        "look at the tips once more",
        "the tips are good now",
      ]
      let at = -1
      for (const words of said) {
        const found = run.indexOf(words, at + 1)
        assert.ok(found > at, `the whole run is drawn, in the order it happened: ${words}`)
        at = found
      }
    })
  }),
)

test(
  "a build that has said nothing yet says so in its sheet",
  threePanes(async () => {
    await openBuild([WORKING], [], "b3", async () => {
      await until(() => Boolean(find("[data-build-silent]")), "the run's own empty state")
      assert.equal(
        wordsOf(find("[data-build-silent]")),
        "This build hasn't said anything yet.",
        "the sheet says the build has said nothing, in its own words",
      )
    })
  }),
)

/**
 * A build as `builds.py` really walks a clear tweak: the request opens `planning`, the `canvas_plan`
 * tool — called *inside* that run — moves the build to `building`, and the host moves it to
 * `checking` when the run ends. One turn, then, whose reply was written across two steps.
 */
const TUNED_AT = 1_760_100_000

test(
  "a build that changed phase inside one turn still shows the work it did",
  threePanes(async () => {
    const tweak = {
      id: "b9",
      session: "canvas-build-9",
      phase: "published",
      activity: null,
      requests: ["make the heading blue"],
      summary: "The heading is blue now.",
      flag: "unchecked",
      version: 5,
      at: 9,
      created_at: 9,
      steps: [
        { phase: "planning", start: TUNED_AT * 1_000, end: (TUNED_AT + 2) * 1_000 },
        { phase: "building", start: (TUNED_AT + 2) * 1_000, end: (TUNED_AT + 40) * 1_000 },
        { phase: "checking", start: (TUNED_AT + 40) * 1_000, end: (TUNED_AT + 41) * 1_000 },
        { phase: "publishing", start: (TUNED_AT + 41) * 1_000 },
      ],
    }
    const turns = [
      { id: 1, role: "user", content: "make the heading blue", timestamp: TUNED_AT },
      {
        id: 2,
        role: "assistant",
        content: "Filed the plan and wrote the draft.",
        timestamp: TUNED_AT + 1,
      },
      {
        id: 3,
        role: "assistant",
        content: "The draft is written and read back.",
        timestamp: TUNED_AT + 39,
      },
    ]
    await openBuild([tweak], turns, "b9", async () => {
      await until(() => sheetMessages().length === 2, "the run the build really had")
      assert.ok(
        sheetMessages().some((words) => words.includes("Filed the plan and wrote the draft.")),
        "the work it did while it was planning and building is drawn",
      )
      assert.ok(
        sheetMessages().some((words) => words.includes("The draft is written and read back.")),
        "all of it, not only the turn that opened the build",
      )
      assert.ok(missing("[data-build-window-empty]"), "and no step of it is said to hold nothing")
    })
  }),
)

/**
 * A build's record as the sheet tells it: a waiting plan, then the draft, then a check, then the
 * version — five visits, two of them a turn of their own.
 */
const MARKED_AT = 1_760_200_000

const MARKED = {
  id: "b11",
  session: "canvas-build-11",
  phase: "published",
  activity: null,
  requests: ["make the heading blue"],
  summary: "The heading is blue.",
  flag: "passing",
  version: 6,
  at: 11,
  created_at: 11,
  steps: [
    { phase: "planning", start: MARKED_AT * 1_000, end: (MARKED_AT + 2) * 1_000 },
    { phase: "waiting", start: (MARKED_AT + 2) * 1_000, end: (MARKED_AT + 90) * 1_000 },
    { phase: "building", start: (MARKED_AT + 90) * 1_000, end: (MARKED_AT + 130) * 1_000 },
    {
      phase: "checking",
      start: (MARKED_AT + 130) * 1_000,
      end: (MARKED_AT + 131) * 1_000,
      flag: "passing",
    },
    { phase: "publishing", start: (MARKED_AT + 131) * 1_000 },
  ],
}

const MARKED_ROWS = [
  { id: 1, role: "user", content: "make the heading blue", timestamp: MARKED_AT },
  { id: 2, role: "assistant", content: "Approved — writing the draft.", timestamp: MARKED_AT + 12 },
  // The check's own report, which is the turn the checking visit began.
  { id: 3, role: "user", content: "[check] the draft passes", timestamp: MARKED_AT + 130 },
  { id: 4, role: "assistant", content: "Published.", timestamp: MARKED_AT + 131 },
]

test(
  "a build's sheet marks where each visit began, above the turn that followed it",
  threePanes(async () => {
    await openBuild([MARKED], MARKED_ROWS, "b11", async () => {
      await until(
        () => findAll("[data-popup-form] [data-build-mark]").length > 0,
        "the visits the build made, marked in its run",
      )
      const marks = findAll("[data-popup-form] [data-build-mark]")
      assert.deepEqual(
        marks.map(wordsOf),
        [
          "Planning · 2.0s",
          "Waiting · 1m 28s",
          "Building · 40.0s",
          "Checking · Checks passed · 1.0s",
          "Publishing",
        ],
        "a marker a visit, in the order the build made them, saying what it found",
      )
      const drawn = findAll('[data-popup-form] [data-slot="message"]')
      const request = drawn.find((one) => wordsOf(one).includes("make the heading blue"))
      const report = drawn.find((one) => wordsOf(one).includes("[check] the draft passes"))
      assert.ok(request && report, "the run draws the request and the check's report")
      assert.ok(
        marks[0].compareDocumentPosition(request) & Node.DOCUMENT_POSITION_FOLLOWING,
        "the first marker stands above the request",
      )
      assert.ok(
        marks[3].compareDocumentPosition(report) & Node.DOCUMENT_POSITION_FOLLOWING,
        "the checking marker stands above the report that opened it",
      )
      assert.equal(
        marks[3].getAttribute("data-build-flag"),
        "passing",
        "and carries what the check found",
      )
    })
  }),
)

test(
  "a build that published no page reads as an answer, not as a build to wait on",
  threePanes(async () => {
    const answered = {
      id: "b10",
      session: "canvas-build-10",
      phase: "published",
      activity: null,
      requests: ["what does the total do?"],
      summary: "The total is what everyone at the table owes between them.",
      flag: "unchecked",
      version: null,
      at: 10,
      created_at: 10,
      steps: [{ phase: "planning", start: 1_760_100_000_000, end: 1_760_100_003_000 }],
    }
    await drawLane([answered], async () => {
      await laneDrew("b10")
      assert.equal(
        stateOf(find('[data-canvas-build="b10"] [data-build-details]')),
        "Answered",
        "a build that wrote nothing says it answered, not that a page is ready",
      )
    })
  }),
)

test(
  "a build's run on a phone is the standard bottom sheet, with the thread as its one scroller",
  atWidth(390, async () => {
    await drawLane(
      [WORKING],
      async () => {
        await laneDrew("b3")
        await pressRun("b3")
        await until(() => Boolean(find("[data-popup-form]")), "the run's pop-up to open")
        assert.equal(
          find("[data-popup-form]")?.getAttribute("data-popup-form"),
          "sheet",
          "a phone draws the run in the standard bottom sheet a subagent's row opens",
        )
        assert.ok(
          find('[data-popup-form] [aria-label="Close"]'),
          "the sheet is the pop-up's own, dragged by the handle it draws",
        )
        const box = find('[data-popup-form] [data-slot="build-transcript"]')
        assert.ok(box, "the pop-up holds a box of its own for the thread")
        await until(
          () => Boolean(box.querySelector('[data-slot="message-scroller-viewport"]')),
          "the thread's viewport, inside the pop-up's box rather than the pop-up's own scroller",
        )
        await shutSheet(() => find("[data-popup-form]"))
        assert.ok(missing("[data-popup-form]"), "and the sheet is put away as the pop-up does")
      },
      [],
      {},
      "/canvas/c1/edit",
    )
  }),
)

test(
  "a build's sheet follows the build to the version it publishes",
  threePanes(async () => {
    await drawLane([WORKING], async () => {
      await laneDrew("b3")
      await pressRun("b3")
      await until(() => Boolean(find("[data-popup-form]")), "the run's pop-up to open")
      assert.equal(
        wordsOf(find('[data-popup-form] [data-slot="sheet-title"]')),
        "Building",
        "a run opened while the build works is titled by what it is doing",
      )
      // The host publishes the build while its run is open: the row the lane holds its id by moves,
      // and the sheet is about that row rather than about the one it was pressed as.
      serve(
        [
          {
            ...WORKING,
            phase: "published",
            activity: null,
            summary: "The heading is blue.",
            flag: "passing",
            version: 4,
            steps: [...WORKING.steps, { phase: "publishing", start: 1_760_000_400_000 }],
          },
        ],
        [],
      )
      await act(async () => {
        await refreshCanvas("c1")
        await noteChange(connectionKey((await db.profiles.get("bot-1"))!), "canvas")
      })
      await until(
        () => wordsOf(find('[data-popup-form] [data-slot="sheet-title"]')) === "Build",
        "the sheet to follow the build to the version it published",
      )
      assert.ok(
        findAll("[data-popup-form] [data-build-mark]").some((one) =>
          wordsOf(one).startsWith("Publishing"),
        ),
        "and the visit the build ended in is marked in the run as it happens",
      )
    })
  }),
)

test(
  "a check's report draws inline in the run, saying its verdict, never as the reader's message",
  threePanes(async () => {
    const report = [
      CHECK_OPENING,
      "",
      "Tests:",
      "- the heading is split: passed",
      "- the total rounds: failed — expected 12.50, got 12.5",
      "",
      "The page's console:",
      "- error: TypeError: total is undefined",
      "",
      "Fix what failed and write the page again, or reply with the change summary if nothing needs changing.",
    ].join("\n")
    const rows = [
      { id: 1, role: "user", content: "make the heading blue", timestamp: MARKED_AT },
      { id: 2, role: "assistant", content: "Wrote the draft.", timestamp: MARKED_AT + 12 },
      { id: 3, role: "user", content: report, timestamp: MARKED_AT + 130 },
      { id: 4, role: "assistant", content: "Fixed the rounding.", timestamp: MARKED_AT + 131 },
      {
        id: 5,
        role: "user",
        content: [
          CHECK_OPENING,
          "",
          "Tests:",
          "- the heading is split: passed",
          "- the total rounds: passed",
          "",
          "Fix what failed and write the page again, or reply with the change summary if nothing needs changing.",
        ].join("\n"),
        timestamp: MARKED_AT + 140,
      },
      { id: 6, role: "assistant", content: "Both pass now.", timestamp: MARKED_AT + 141 },
    ]
    await openBuild([MARKED], rows, "b11", async () => {
      await until(
        () => findAll("[data-popup-form] [data-check-report]").length === 2,
        "both reports",
      )
      const [card, passing] = findAll("[data-popup-form] [data-check-report]")
      assert.equal(card?.getAttribute("data-check-report"), "failing", "a test failed")
      assert.equal(
        wordsOf(card!.querySelector("[data-check-verdict]")!),
        "1 of 2 checks passed · 1 console error",
        "its line says what the check came to",
      )
      assert.equal(passing?.getAttribute("data-check-report"), "passing")
      assert.equal(wordsOf(passing!.querySelector("[data-check-verdict]")!), "All 2 checks passed")
      assert.equal(
        passing!.querySelectorAll("[data-check-test]").length,
        0,
        "a report that passed keeps its tests folded under its line",
      )
      assert.deepEqual(
        findAll("[data-popup-form] [data-check-test]").map((one) => [
          one.getAttribute("data-check-test"),
          wordsOf(one),
        ]),
        [
          ["passed", "the heading is split"],
          ["failed", "the total roundsexpected 12.50, got 12.5"],
        ],
        "each test with what it found",
      )
      assert.equal(
        wordsOf(find("[data-popup-form] [data-check-console]")),
        "error: TypeError: total is undefined",
        "and what the page logged",
      )
      assert.ok(
        !findAll('[data-popup-form] [data-slot="bubble"]').some((one) =>
          wordsOf(one).includes(CHECK_OPENING),
        ),
        "the report wears no bubble of the reader's",
      )
      assert.ok(
        sheetMessages().some((words) => words.includes("Fixed the rounding.")),
        "and the build's answer to it is drawn under it",
      )
      await act(async () => (card!.querySelector("[aria-expanded]") as HTMLElement).click())
      assert.equal(
        card!.querySelectorAll("[data-check-test]").length,
        0,
        "pressing the line folds what failed under it",
      )
    })
  }),
)

test(
  "a build past its run draws its run at rest, with no busy line left turning",
  threePanes(async () => {
    // The host never marked the last reply finished (no finish reason), which a sheet would follow
    // as a turn still being written; the host names no run on the session, so the run is over.
    const rows = [
      { id: 1, role: "user", content: "make the heading blue", timestamp: MARKED_AT },
      { id: 2, role: "assistant", content: "Published.", timestamp: MARKED_AT + 131 },
    ]
    await openBuild(
      [MARKED],
      rows,
      "b11",
      async () => {
        await until(() => sheetMessages().length === 2, "the run to be drawn")
        assert.ok(
          missing('[data-popup-form] [data-slot="status-line"]'),
          "no status line says the build is still at work",
        )
      },
      { idle: true },
    )
  }),
)
