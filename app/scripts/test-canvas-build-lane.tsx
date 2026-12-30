/**
 * A canvas's lane while a build runs (ADR 0170): the request is queued on the plugin rather than
 * posted as a run, and the lane draws the build's own session, whose transcript is the work the
 * reader asked for. A canvas whose host advertises no `canvas_builds` keeps the one-session path,
 * where its own session writes versions.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { refreshCanvas } from "@/lib/canvases"
import { refreshAnswer } from "@/lib/features"
import { db } from "@/lib/db"
import { connectionKey, noteChange } from "@/lib/live"
import { CanvasView } from "@/routes/canvas"

import {
  atWidth,
  botProfile,
  click,
  composerField,
  find,
  findAll,
  findText,
  json,
  missing,
  mount,
  seedSettings,
  settle,
  type,
  transcriptRows,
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

/** The build this canvas has open: its own session, the phase it is in and the requests it took. */
const BUILD = {
  id: "b1",
  session: "canvas-build-1",
  phase: "open",
  requests: ["make the heading say Split the bill"],
}

/** The builds the host answers, newest first, as `builds.py`'s listing does (G10). */
const BUILDS = [
  {
    id: "b2",
    session: "canvas-build-2",
    phase: "failed",
    activity: null,
    requests: ["and make it blue too"],
    summary: null,
    flag: null,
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
  },
]

const WORKING = {
  id: "b3",
  session: "canvas-build-1",
  phase: "building",
  activity: "Building the page",
  requests: ["make the heading say Split the bill"],
  summary: null,
  flag: null,
  version: null,
  at: 4,
  created_at: 4,
  steps: [
    { phase: "planning", start: 0, end: 2_000 },
    { phase: "building", start: 2_000 },
  ],
}

/** What the host's one-canvas read answers, with the build a case wants it to carry. */
const canvasAt = (build?: unknown) => ({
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
  ...(build ? { builds: true, build } : {}),
})

/** A canvas's screen, drawn over a host that answers what a lane asks of it. */
async function drawLane(host: Host, draw: () => Promise<void>) {
  await mount(
    <MemoryRouter initialEntries={["/canvas/c1"]}>
      <Routes>
        <Route path="/canvas" element={<div data-canvas-list />} />
        <Route path="/canvas/:id" element={<CanvasView />} />
      </Routes>
    </MemoryRouter>,
    draw,
  )
}

interface Host {
  /** The one-canvas read's answer, moved by a case as a build opens or closes. */
  canvas: Record<string, unknown>
  /** What the plugin's queue holds, and the posts a send made to it. */
  items: { id: string; text: string }[]
  queued: { session: string; text: string }[]
  /** The sessions whose transcript was read, and the runs a send posted. */
  read: string[]
  posted: string[]
  /** The paths an Approve or a Stop was posted to. */
  acted: string[]
  /** What the builds read answers; none for a canvas whose host holds no builds. */
  builds?: unknown[]
}

function serve(host: Host) {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/info")) {
      return json({ version: "0.113.0", features: ["canvas", "canvas_builds", "queue"] })
    }
    if (url.pathname.endsWith("/canvases")) {
      const { html: _page, ...record } = host.canvas
      return json({ object: "gots.canvases", canvases: [record] })
    }
    if (url.pathname.endsWith("/canvases/c1/builds")) {
      return json({ object: "gots.canvas.builds", builds: host.builds ?? [] })
    }
    if (url.pathname.endsWith("/canvases/c1")) {
      return json({ object: "gots.canvas", canvas: host.canvas })
    }
    if (init?.method === "POST" && /\/build\/(approve|stop)$/.test(url.pathname)) {
      host.acted.push(url.pathname)
      // The host's own read follows the press, as the plugin's does: the wait is cleared on
      // Approve, and a stopped build is no open build at all.
      if (url.pathname.endsWith("/stop")) {
        host.canvas = canvasAt()
        return json({ object: "gots.canvas.build", build: { ...BUILD, phase: "stopped" } })
      }
      host.canvas = canvasAt({ ...BUILD, plan: "The heading says Split the bill.", wait: false })
      return json({
        object: "gots.canvas.build",
        build: { ...BUILD, plan: "The heading says Split the bill.", wait: false },
      })
    }
    const queue = /\/sessions\/([^/]+)\/queue$/.exec(url.pathname)
    if (queue) {
      host.read.push(queue[1])
      if (init?.method === "POST") {
        const body = JSON.parse(String(init?.body)) as { text?: unknown }
        host.queued.push({ session: queue[1], text: String(body.text ?? "") })
        return json({ object: "gots.queued", item: { id: "q1", text: body.text } })
      }
      return json({ object: "gots.queue", items: host.items, sent: [], paused: false })
    }
    if (url.pathname.endsWith("/v1/runs")) {
      host.posted.push(String(init?.body ?? ""))
      return json({ run_id: "run_1" })
    }
    const messages = /\/api\/sessions\/([^/]+)\/messages/.exec(url.pathname)
    if (messages) {
      host.read.push(messages[1])
      return json({ data: transcriptRows(3), total: 3 })
    }
    return json({}, 404)
  }) as typeof fetch
}

/** A fresh device over the host `serve` just stubbed, whose features are asked of that host again. */
async function seed() {
  await seedSettings()
  await db.profiles.clear()
  const bot = botProfile("canvas")
  await db.profiles.put(bot)
  refreshAnswer(bot)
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

/** A send in the lane's composer: the words typed and the press that sent them. */
async function sendInTheLane(words: string) {
  await type(composerField(), words)
  await click(find('button[aria-label="Send"]'))
  await settle()
}

test(
  "a canvas with a build going queues its requests and draws the build's session",
  threePanes(async () => {
    const host: Host = {
      canvas: canvasAt(BUILD),
      items: [],
      queued: [],
      read: [],
      posted: [],
      acted: [],
      builds: [WORKING],
    }
    serve(host)
    await seed()
    const bot = (await db.profiles.get("bot-1"))!
    await drawLane(host, async () => {
      await act(async () => {
        await refreshCanvas("c1")
        await noteChange(connectionKey(bot), "canvas")
      })
      await until(
        () => host.read.includes("canvas-build-1") && Boolean(composerField()),
        "the build's session to be read and its composer to draw",
      )
      assert.ok(
        !host.read.includes("gots-chat-1"),
        "the canvas's own session holds nothing while a build runs",
      )
      const working = find('[data-canvas-build="b3"]')
      assert.ok(working, "the working build is drawn as a chat block")
      assert.ok(
        working.querySelector("[data-build-request]")?.closest('[data-slot="bubble"]'),
        "its request wears the chat's own user bubble",
      )
      const steps = Array.from(working.querySelectorAll("[data-build-step]"))
      assert.deepEqual(
        steps.map((one) => wordsOf(one)),
        ["Planning · 2.0s", "Building the page"],
        "a row per step, the one at work saying what it is doing",
      )
      assert.ok(steps.at(-1)?.hasAttribute("data-working"), "pulsing while the host works")
      assert.ok(!steps[0]?.hasAttribute("data-working"), "and only the step at work pulses")
      assert.ok(
        missing('[data-canvas-build="b3"] [data-build-details]'),
        "a build at work has no card yet",
      )
      assert.ok(missing("[data-canvas-builds] .border-dashed"), "no dashed card stands in the lane")
      // A request is queued on the plugin, which hands it to the build or opens one: nothing is
      // posted to Hermes as a run of the canvas's own session.
      await sendInTheLane("and make it blue too")
      assert.deepEqual(
        host.queued.map((one) => one.session),
        ["canvas-build-1"],
        "the request is queued on the build's session",
      )
      assert.equal(host.posted.length, 0, "no run is posted")
    })
  }),
)

test(
  "the lane draws builds and opens a build's transcript from ready",
  threePanes(async () => {
    const host: Host = {
      canvas: canvasAt({ ...BUILD, phase: "building", activity: "Building the page" }),
      items: [],
      queued: [],
      read: [],
      posted: [],
      acted: [],
      builds: [WORKING, ...BUILDS],
    }
    serve(host)
    await seed()
    const bot = (await db.profiles.get("bot-1"))!
    await drawLane(host, async () => {
      await act(async () => {
        await refreshCanvas("c1")
        await noteChange(connectionKey(bot), "canvas")
      })
      await until(() => Boolean(find("[data-build-details]")), "the lane's builds to draw")
      // The record predates visits, so each build is its one row, opening its run.
      const request = find('[data-canvas-build="b1"] [data-build-request]')
      assert.ok(request, "the finished build's request is drawn")
      assert.ok(
        request.closest('[data-slot="bubble"]'),
        "the request wears the chat's own user bubble",
      )
      assert.equal(
        request.closest('[data-slot="message"]')?.getAttribute("data-align"),
        "end",
        "the request sits on the right, where a chat draws what was said to the bot",
      )
      const summary = find('[data-canvas-build="b1"] [data-build-summary]')
      assert.ok(summary, "its summary is drawn")
      assert.ok(
        summary.querySelector('[data-slot="markdown"]'),
        "the summary is drawn as the bot's words",
      )
      assert.ok(
        wordsOf(summary).includes("The heading now says Split the bill."),
        "and says what the build answered",
      )
      assert.ok(!summary.closest('[data-slot="bubble"]'), "the bot's words wear no bubble")
      const line = find('[data-canvas-build="b1"] [data-build-details]')
      assert.ok(line, "the build's one row is drawn")
      assert.ok(
        summary.nextElementSibling?.contains(line),
        "and stands directly under the reply it belongs to",
      )
      assert.equal(
        wordsOf(line.querySelector("[data-build-state]")),
        "Published",
        "the row says the build published, and names no version",
      )
      assert.equal(
        wordsOf(line.querySelector("[data-build-flag]")),
        "Checks passed",
        "and what its checks found",
      )
      assert.ok(
        line.closest("[data-build-card]")?.querySelector("[data-build-card-details]"),
        "on the build's card, with its Details",
      )
      assert.ok(document.querySelector("[data-canvas-builds]"), "the lane draws its builds")
      assert.ok(
        !document.querySelector('[aria-label="Messages"]'),
        "no transcript is drawn in the lane",
      )
      const failed = find('[data-canvas-build="b2"] [data-build-summary]')
      assert.ok(failed, "a build with no summary still draws that place")
      assert.equal(wordsOf(failed), "The build failed.", "in the lane's own words")
      const failedLine = find('[data-canvas-build="b2"] [data-build-details]')
      assert.ok(failedLine, "and still draws its row")
      assert.equal(
        wordsOf(failedLine.querySelector("[data-build-state]")),
        "Failed",
        "a build that failed says so in one word",
      )
      assert.ok(
        missing('[data-canvas-build="b2"] [data-build-flag]'),
        "and carries no flag, since the record stamped none on it",
      )
      const working = find('[data-canvas-build="b3"]')
      assert.ok(working, "the working build is drawn as a block of the lane")
      assert.equal(
        wordsOf(working.querySelector("[data-build-step][data-working]")),
        "Building the page",
        "and its step at work says what it is doing",
      )

      // ready opens that build's transcript, read-only, over its own session, in the pop-up a
      // subagent's row opens.
      await click(find('[data-canvas-build="b1"] [data-build-details]'))
      await settle()
      await until(
        () => host.read.includes("canvas-build-1") && Boolean(find("[data-popup-form]")),
        "the build's transcript to be read and its pop-up to open",
      )
      assert.equal(
        find("[data-popup-form]")?.getAttribute("data-popup-form"),
        "drawer",
        "a laptop opens the standard drawer a subagent's row opens",
      )
      assert.equal(
        wordsOf(find('[data-popup-form] [data-slot="sheet-title"]')),
        "Build",
        "the whole build's pop-up is titled by the build",
      )
      assert.equal(
        wordsOf(find('[data-popup-form] [data-slot="sheet-description"]')),
        "make the heading say Split the bill",
        "and describes the build by its first request",
      )
      const box = find('[data-popup-form] [data-slot="build-transcript"]')
      assert.ok(box?.firstElementChild, "the build's thread is mounted in the pop-up's own box")
    })
  }),
)

test(
  "a canvas whose host has no builds keeps sending runs on its own session",
  threePanes(async () => {
    const host: Host = {
      canvas: canvasAt(),
      items: [],
      queued: [],
      read: [],
      posted: [],
      acted: [],
    }
    serve(host)
    await seed()
    const bot = (await db.profiles.get("bot-1"))!
    await drawLane(host, async () => {
      await act(async () => {
        await refreshCanvas("c1")
        await noteChange(connectionKey(bot), "canvas")
      })
      await until(
        () => host.read.includes("gots-chat-1") && Boolean(composerField()),
        "the canvas's own session to be read and its composer to draw",
      )
      await sendInTheLane("and make it blue too")
      assert.equal(host.queued.length, 0, "nothing is queued on a canvas with no builds")
      assert.equal(host.posted.length, 1, "the request is posted as a run of the canvas's session")
    })
  }),
)

test(
  "a waiting plan is drawn with Approve and Stop in the composer's place",
  threePanes(async () => {
    const host: Host = {
      canvas: canvasAt({ ...BUILD, plan: "The heading says Split the bill.", wait: true }),
      items: [],
      queued: [],
      read: [],
      posted: [],
      acted: [],
    }
    serve(host)
    await seed()
    const bot = (await db.profiles.get("bot-1"))!
    await drawLane(host, async () => {
      await act(async () => {
        await refreshCanvas("c1")
        await noteChange(connectionKey(bot), "canvas")
      })
      await until(
        () =>
          Boolean(findText("button", "Approve")) &&
          Boolean(findText("button", "Stop")) &&
          Boolean(composerField()),
        "the waiting plan's Approve and Stop, and the composer under them, to be drawn",
      )
      assert.ok(
        document.body.textContent?.includes("The heading says Split the bill."),
        "the plan's own words are drawn",
      )
      assert.ok(composerField(), "the composer stays under the card, so a message revises the plan")
      // Approve posts to the host, and the card goes: the draft is open, so the lane draws the
      // composer alone again.
      await click(findText("button", "Approve"))
      await settle()
      assert.equal(
        host.acted.filter((path) => path.endsWith("/build/approve")).length,
        1,
        "Approve was posted to the host",
      )
      assert.ok(!document.body.textContent?.includes("Plan ready"), "the plan card is taken away")
      assert.ok(composerField(), "the composer is what the lane draws again")
    })
  }),
)

test(
  "Stop ends the build and the lane draws the canvas's own session again",
  threePanes(async () => {
    const host: Host = {
      canvas: canvasAt({ ...BUILD, plan: "The heading says Split the bill.", wait: true }),
      items: [],
      queued: [],
      read: [],
      posted: [],
      acted: [],
    }
    serve(host)
    await seed()
    const bot = (await db.profiles.get("bot-1"))!
    await drawLane(host, async () => {
      await act(async () => {
        await refreshCanvas("c1")
        await noteChange(connectionKey(bot), "canvas")
      })
      await until(() => Boolean(findText("button", "Stop")), "the waiting plan's Stop to be drawn")
      await click(findText("button", "Stop"))
      await settle()
      assert.equal(
        host.acted.filter((path) => path.endsWith("/build/stop")).length,
        1,
        "Stop was posted to the host",
      )
      assert.ok(!document.body.textContent?.includes("Plan ready"), "the plan card is taken away")
      // A stopped build is no open build: the lane reads the canvas's own session again, as a
      // canvas with no build going does.
      await until(
        () => host.read.includes("gots-chat-1"),
        "the canvas's own session to be read again",
      )
    })
  }),
)

test(
  "a restore and a Gallery update are the lane's own lines, and a published card says Published",
  threePanes(async () => {
    // Neither line names a version: the host's versions are its own record and the app shows none
    // (ADR 0232). A restore and an update are the same kind of line with the words swapped.
    const host: Host = {
      canvas: { ...canvasAt(), builds: true, version: 4 },
      items: [],
      queued: [],
      read: [],
      posted: [],
      acted: [],
      builds: [
        {
          id: "r1",
          phase: "published",
          requests: [],
          summary: "Restored version 2.",
          version: 4,
          restored_from: 2,
          at: 4,
          created_at: 4,
        },
        { ...BUILDS[1], id: "b3", version: 3, at: 3, created_at: 3 },
        {
          id: "u2",
          phase: "published",
          requests: [],
          summary: "Updated from the Gallery to version 1.2.0.",
          version: 2,
          updated_to: "1.2.0",
          at: 2,
          created_at: 2,
        },
        { ...BUILDS[1], id: "b0", version: 1, at: 1, created_at: 1 },
      ],
    }
    serve(host)
    await seed()
    const bot = (await db.profiles.get("bot-1"))!
    await drawLane(host, async () => {
      await act(async () => {
        await refreshCanvas("c1")
        await noteChange(connectionKey(bot), "canvas")
      })
      await until(() => Boolean(find('[data-canvas-build="b0"]')), "the lane's builds to draw")
      assert.equal(wordsOf(find("[data-canvas-restore]")!), "Restored", "a restore says it restored")
      assert.equal(
        wordsOf(find("[data-canvas-update-line]")!),
        "Updated from the Gallery",
        "and a Gallery update names the store it took the page from, and no version",
      )
      // A published build is a card: it says Published, carries its check's flag, and its Details
      // opens that build's run.
      const card = find('[data-canvas-build="b3"] [data-build-card]')!
      assert.ok(card, "a published build draws its card")
      assert.equal(wordsOf(card.querySelector("[data-build-state]")), "Published")
      assert.equal(wordsOf(card.querySelector("[data-build-flag]")), "Checks passed")
      assert.ok(missing('button[aria-label="Undo"]'), "and no Undo stands anywhere")
      const lane = find("[data-canvas-builds]")!
      assert.doesNotMatch(
        lane.textContent ?? "",
        /\bv\d+\b|version/i,
        "no version number, and no version, is named in the lane",
      )
      await click(find('[data-canvas-build="b3"] [data-build-card-details]'))
      await until(
        () => Boolean(find('[data-popup-form] [data-slot="build-transcript"]')),
        "the card's Details to open the build's run",
      )
      assert.equal(
        wordsOf(find('[data-popup-form] [data-slot="sheet-description"]')),
        "make the heading say Split the bill",
        "described by the build it belongs to",
      )
    })
  }),
)
