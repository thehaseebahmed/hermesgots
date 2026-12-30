/**
 * Canvas on the screen: one page drawn in a frame that can run its own script and reach nothing else,
 * a canvas's chat that is in no list and opens its canvas at its own address (ADR 0113, 0114), and the
 * page redrawn at the document its bot last wrote. The app shows no version anywhere — the host keeps
 * them and the page is always the latest (ADR 0232). The edit screen is the chat alone: it draws no
 * page, so it reads the canvas's record and never its document.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { StrictMode, act } from "react"
import { Link, MemoryRouter, Route, Routes } from "react-router"

import { awayLine } from "@/lib/away"
import { BRIDGE_MESSAGE, POINT_MESSAGE, type CanvasDoc } from "@/lib/canvas-bridge"
import { SCROLL_MESSAGE } from "@/lib/canvas-document"
import { takePoint, keepPoint } from "@/lib/canvas-point-pick"
import { refreshCanvas, refreshCanvases, startCanvas } from "@/lib/canvases"
import { recordOf } from "@/lib/canvas-cache"
import { BUILDING_ACTIVITY } from "@/lib/format"
import { db } from "@/lib/db"
import { AppShell } from "@/components/app-shell"
import { answerBackPress, pressBack } from "@/lib/native"
import { listsAsChat } from "@/lib/lists-as-chat"
import { connectionKey, noteChange } from "@/lib/live"
import { CanvasEdit, CanvasView } from "@/routes/canvas"
import { ChatPage } from "@/routes/chat"

import {
  Nav,
  atDepth,
  atWidth,
  labelled,
  botProfile,
  click,
  composerField,
  find,
  findAll,
  findText,
  json,
  laptop,
  missing,
  mount,
  nav,
  seedSettings,
  settle,
  shutSheet,
  text,
  until,
  wordsOf,
} from "./component-kit.tsx"

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Tip</title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
  </head>
  <body><h1>Tip</h1></body>
</html>`

const CANVAS = {
  id: "c1",
  title: "A tip calculator",
  session_id: "gots-chat-1",
  chat_id: "chat-1",
  version: 3,
  pinned: false,
  hidden: false,
  at: 5,
  created_at: 1,
  html: PAGE,
  tools: [],
}

/** A page of the canvas's own, saying which one it is, so a frame's text names what was drawn. */
const versionPage = (text: string) => PAGE.replace("<h1>Tip</h1>", `<h1>${text}</h1>`)

/** The canvas as its host answers it: its record and its page. A second canvas is its own record, its
 * own session, its own chat and its own page, so a frame's text names which canvas was drawn. */
const canvasAt = (version: number, id = CANVAS.id, data?: CanvasDoc[], at = CANVAS.at) => ({
  ...CANVAS,
  id,
  title: id === CANVAS.id ? CANVAS.title : `Canvas ${id}`,
  session_id: `gots-chat-${id.slice(1)}`,
  chat_id: `chat-${id.slice(1)}`,
  version,
  at,
  // A canvas with no version has nothing to preview: its host answers no document at all.
  html: version === 0 ? "" : id === CANVAS.id ? PAGE : versionPage(`Canvas ${id}`),
  ...(data ? { data } : {}),
})

interface Host {
  version: number
  /** The documents the host keeps, which its one-canvas read answers. */
  docs?: CanvasDoc[]
  /** Every call a page made, in the order they landed. */
  calls?: { shape: string; args: Record<string, unknown> }[]
  /** Holds the next one-canvas read until it is released, so a slow read can be raced. */
  hold?: () => Promise<void>
  /** Holds the next list read until it is released, so a screen can be drawn before it lands. */
  holdList?: () => Promise<void>
  /** Answers the list the way a bot that isn't answering does: the request fails. */
  failList?: boolean
  /** Every path the host was asked for, in the order they landed, so a test can read what a screen
   * does and does not ask for. */
  reads?: string[]
  /** The canvases the bot's list names; a canvas of its own is one this file makes for one test. */
  listed?: string[]
  /** The record's change clock the list names, which a version the bot writes moves. */
  at?: number
  /** The canvas a start answers, which is the record alone: a bot writes no page with it. */
  created?: string
  /** The page the one-canvas read answers with, where a case needs one this file's own is not. */
  page?: string
  /** Answers nothing at all, the way a host this device can't reach does: no features, no list. */
  failAll?: boolean
  /** Ids the bot holds no canvas by: its own read answers 404, as a canvas deleted since does. */
  absent?: string[]
  /** Every start's request body, in the order they landed, so a start's model can be read. */
  starts?: { prompt?: string; body?: { model?: string; provider?: string } }[]
  /** The marks a write puts on the record, which the next read answers with. */
  marks?: { pinned?: boolean; archived?: boolean; title?: string }
  /** The build the host is running, which the head's line says in place of the name and version. */
  build?: { session: string; wait?: boolean; plan?: string }
  /** Every change the app posted, in the order they landed. */
  changes?: { method: string; body?: Record<string, unknown> }[]
  /** Whether the canvas has been deleted from its host. */
  removed?: boolean
}

/**
 * The bot's plugin, as far as a canvas's screen asks it: its features, the list, one canvas, the
 * undo and a page's own data. `host` is the mutable state the answers move with, so a case writes a
 * version by moving it and reads back what a page wrote.
 */
function serveCanvases(host: Host) {
  host.docs ??= []
  host.calls ??= []
  host.reads ??= []
  host.starts ??= []
  host.changes ??= []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (host.failAll) throw new TypeError("Failed to fetch")
    const url = new URL(String(input))
    if (url.pathname.endsWith("/info"))
      return json({ version: "0.113.0", features: ["canvas"] })
    const call = /\/canvases\/([^/]+)\/call$/.exec(url.pathname)
    if (call) {
      assert.equal(init?.method, "POST", "a page's call is asked for with a POST")
      const body = JSON.parse(String(init?.body)) as {
        shape: string
        args: Record<string, unknown>
      }
      host.calls!.push(body)
      if (body.shape === "data.put") {
        const { collection, id, doc } = body.args as {
          collection: string
          id: string
          doc: unknown
        }
        const result = { collection, id, doc, at: 100 }
        host.docs = [
          ...host.docs.filter((row) => row.collection !== collection || row.id !== id),
          result,
        ]
        return json({ object: "gots.canvas.call", result })
      }
      if (body.shape === "data.remove") {
        const { collection, id } = body.args as { collection: string; id: string }
        const removed = host.docs.some((row) => row.collection === collection && row.id === id)
        host.docs = host.docs.filter((row) => row.collection !== collection || row.id !== id)
        return json({ object: "gots.canvas.call", result: { collection, id, removed } })
      }
      return json({ error: { message: `This host cannot call ${body.shape}.` } }, 501)
    }
    const one = /\/canvases\/([^/]+)$/.exec(url.pathname)
    if (one) {
      const answer = (docs: CanvasDoc[] | undefined, name = one[1]) => {
        const canvas = {
          ...canvasAt(host.version, name, docs),
          ...(host.marks ?? {}),
          ...(host.build ? { build: host.build } : {}),
        }
        if (host.page) canvas.html = host.page
        return json({ object: "gots.canvas", canvas })
      }
      if (init?.method === "POST") {
        // A record write — a pin, an archive or a name — answered with the record as it now is.
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        host.changes!.push({ method: "POST", body })
        host.marks = {
          ...host.marks,
          ...(typeof body.pinned === "boolean" ? { pinned: body.pinned } : {}),
          ...(typeof body.archived === "boolean" ? { archived: body.archived } : {}),
          ...(typeof body.title === "string" ? { title: body.title } : {}),
        }
        host.at = (host.at ?? 5) + 1
        return answer(host.docs)
      }
      if (init?.method === "DELETE") {
        host.changes!.push({ method: "DELETE" })
        host.removed = true
        return json({ object: "gots.canvas.deleted", deleted: true, id: one[1] })
      }
      host.reads!.push(url.pathname)
      if (host.absent?.includes(one[1])) {
        return json({ error: { message: "This canvas is gone." } }, 404)
      }
      // A case may hand the screen a page of its own — one that asks for a library this file's page
      // does not — and the version it draws is that page: the host answers the record it holds.
      if (host.hold) {
        const held = host.hold
        host.hold = undefined
        // A held read answers the documents the host had when it was asked, as a slow read would.
        const asked = host.docs
        await held()
        return answer(asked)
      }
      return answer(host.docs)
    }
    if (/\/canvases$/.test(url.pathname) && init?.method === "POST") {
      // A start: the record alone, which is a canvas the bot has written no version of yet — its
      // answer carries no page at all, as the plugin's carries none.
      const body = JSON.parse(String(init?.body)) as {
        prompt?: string
        chat_id?: string
        body?: { model?: string; provider?: string }
      }
      host.starts!.push({ prompt: body.prompt, body: body.body })
      host.reads!.push("POST /canvases")
      const made = canvasAt(0, host.created ?? "c9")
      return json(
        {
          object: "gots.canvas",
          canvas: {
            ...made,
            title: body.prompt ?? made.title,
            chat_id: body.chat_id ?? made.chat_id,
            session_id: `gots-${String(body.chat_id ?? made.chat_id)}`,
          },
        },
        202,
      )
    }
    if (/\/canvases$/.test(url.pathname)) {
      host.reads!.push(url.pathname)
      // A bot that isn't answering: the list is the one read a record-only screen makes, so this is
      // what leaves the edit screen saying its bot is away.
      if (host.failList) throw new TypeError("Failed to fetch")
      const hold = host.holdList
      if (hold) {
        host.holdList = undefined
        await hold()
      }
      // A listing is records, as the host's own is: the page comes with the canvas's own read.
      return json({
        object: "gots.canvases",
        canvases: (host.listed ?? ["c1", "c2"]).map((id) =>
          recordOf({
            ...canvasAt(host.version, id, undefined, host.at),
            ...(host.marks ?? {}),
          }),
        ),
      })
    }
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch
}

/** The chat records the canvas sessions made: no list draws them, and each names its canvas. */
async function seedCanvasChat(...canvasIds: string[]) {
  await seedSettings()
  await db.profiles.clear()
  await db.profiles.put(botProfile("canvas"))
  await db.messages.clear()
  await db.conversations.clear()
  for (const canvasId of canvasIds) {
    const n = canvasId.slice(1)
    await db.conversations.put({
      id: `chat-${n}`,
      profileId: "bot-1",
      title: canvasId === CANVAS.id ? CANVAS.title : `Canvas ${canvasId}`,
      titleEdited: true,
      hermesSessionId: `gots-chat-${n}`,
      createdAt: 1,
      updatedAt: 2,
      changedAt: 2,
      canvasId,
    })
  }
}

/** The preview's line while a canvas has no page, named once: a wording change is one edit, and the
 * absence checks below keep meaning what they say. */
const BUILDING_LINE = new RegExp(BUILDING_ACTIVITY)

/**
 * Both of a canvas's screens, at their own addresses, with the list behind them and the app's nav
 * beside: the shape every mount in this file walks. `draw` is what the reader does on the screen the
 * entries land on.
 */
async function drawCanvas(
  entries: string[],
  draw: () => Promise<void>,
  index = entries.length - 1,
) {
  await mount(
    <MemoryRouter initialEntries={entries} initialIndex={index}>
      <Routes>
        <Route path="/canvas" element={<div data-canvas-list />} />
        <Route path="/canvas/:id" element={<CanvasView />} />
        <Route path="/canvas/:id/edit" element={<CanvasEdit />} />
      </Routes>
      <Nav />
    </MemoryRouter>,
    draw,
  )
}

/** What a page's own script says when its half of the bridge has run, as a frame hands it over. */
const saysReady = (inside: Window) =>
  act(async () => {
    window.dispatchEvent(
      new window.MessageEvent("message", {
        data: { type: POINT_MESSAGE, ready: true },
        source: inside,
      }),
    )
  })

/** A tap on the page: the element the frame answered, from the frame's own window and no other. */
const taps = (inside: Window, label: string, selector: string) =>
  act(async () => {
    window.dispatchEvent(
      new window.MessageEvent("message", {
        data: { type: POINT_MESSAGE, point: { label, selector } },
        source: inside,
      }),
    )
  })

test(
  "a cold edit address says it is loading the canvas",
  atWidth(390, async () => {
    // Nothing of the record has landed yet: the screen draws the preview's own loading line and the
    // way back to the list, rather than a bare header over nothing (ADR 0130). It is the file's
    // first test because that is the only moment the store has read nothing at all.
    const host: Host = { version: 3 }
    serveCanvases(host)
    await seedCanvasChat(CANVAS.id)
    let release: () => void = () => {}
    host.holdList = () => new Promise<void>((done) => (release = done))
    try {
      await drawCanvas([`/canvas/${CANVAS.id}/edit`], async () => {
        await until(() => /Loading…/.test(text()), "the loading line")
        // The edit screen always leads somewhere: with no page yet it is the list, drawn from the
        // first frame rather than appearing once a record lands under the reader's thumb.
        const list = labelled("button", "Back to Canvas")
        assert.ok(list, "the list's arrow leads the head")
        assert.ok(
          list.compareDocumentPosition(find("h1")!) & Node.DOCUMENT_POSITION_FOLLOWING,
          "and it is drawn before the title",
        )
        assert.ok(missing('[aria-label="Open conversations"]'), "the drawer is not drawn beside it")
        assert.ok(missing("[data-canvas-flip]"), "with no corner before there is a record")
      })
      // The same frames with something behind the chat: what leads the row is the arrival, not the
      // record, so the way back to the list is drawn from the first frame rather than appearing a
      // moment later under the reader's thumb.
      const pushed = atDepth(1)
      try {
        await drawCanvas([`/canvas/${CANVAS.id}/edit`], async () => {
          await until(() => /Loading…/.test(text()), "the loading line, pushed")
          assert.ok(
            find('[aria-label="Back to Canvas"]'),
            "the way back to the list leads a chat the list opened, before the record lands",
          )
          assert.ok(
            missing('[aria-label="Open conversations"]'),
            "so the drawer is not drawn beside it",
          )
        })
      } finally {
        pushed.restore()
      }
    } finally {
      host.holdList = undefined
      // The held sweep is let go whichever way the assertions went: a read joined to it would
      // otherwise never land, and the test would hang rather than fail.
      await act(async () => release())
      serveCanvases({ version: 3 })
      await refreshCanvas(CANVAS.id)
    }
  }),
)

test(
  "the frame is sandboxed with allow-scripts only",
  // A phone's screen: from 1024px the canvas draws its chat beside the frame, which neither of these
  // two tests is about — they read the frame and the redirect, so they keep the surface a phone gets.
  atWidth(390, async () => {
    serveCanvases({ version: 3 })
    await seedCanvasChat("c1")
    await mount(
      <MemoryRouter initialEntries={["/canvas/c1"]}>
        <Routes>
          <Route path="/canvas/:id" element={<CanvasView />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(
          () => Boolean(document.querySelector("iframe[data-canvas-frame]")),
          "the frame to draw",
        )
        const frame = document.querySelector("iframe[data-canvas-frame]")!
        // No `allow-same-origin`: the page has an opaque origin and reaches nothing of the app's.
        assert.equal(frame.getAttribute("sandbox"), "allow-scripts")
        const srcdoc = frame.getAttribute("srcdoc") ?? ""
        const head = srcdoc.slice(srcdoc.indexOf("<head"), srcdoc.indexOf("</head>"))
        assert.match(
          head.slice(head.indexOf(">") + 1).trimStart(),
          /^<meta http-equiv="Content-Security-Policy"/,
        )
        assert.match(srcdoc, /connect-src 'none'/)
        assert.match(srcdoc, /frame-src 'none'/)
        // The bot's own page is what is drawn, not a copy of it.
        assert.match(srcdoc, /<h1>Tip<\/h1>/)
        assert.match(srcdoc, /RTCPeerConnection/)
        assert.equal(document.querySelectorAll("iframe").length, 1)
      },
    )
  }),
)

test(
  "the canvas's top bar is Project's top bar",
  atWidth(390, async () => {
    serveCanvases({ version: 3 })
    await seedCanvasChat("c1")
    await mount(
      <MemoryRouter initialEntries={["/canvas/c1"]}>
        <Routes>
          <Route path="/canvas/:id" element={<CanvasView />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(
          () => find('[data-slot="header-title"]')?.textContent === CANVAS.title,
          "the canvas's title in the shared header",
        )
        // The canvas's title is the screen's heading, not a span like a conversation's title.
        assert.equal(
          find('[data-slot="header-title"]')?.tagName,
          "H1",
          "the canvas's title is the screen's heading",
        )
        const row = find('[data-slot="header-row"]')
        assert.ok(row, "the header's one row")
        // The head spans its bar rather than a chat's centred column: the page fills its pane, and at
        // a display's width this one bar stands over the page and the chat, so its title begins on the
        // page's edge and its marks end on the chat's (ADR 0166, 0130).
        assert.ok(row.className.includes("w-full"), "the head's row fills the bar")
        assert.equal(
          row.className.includes("max-w-[672px]"),
          false,
          "not a chat's centred column",
        )
        assert.ok(
          labelled("button", "Back to Canvas"),
          "a phone's page leads back to the list, in the row's first slot",
        )
        assert.ok(
          row.contains(labelled("button", "Back to Canvas")),
          "which is where the bar keeps its leading control",
        )
        assert.ok(
          missing('[aria-label="Open conversations"]'),
          "so the drawer gives way to it rather than standing beside it",
        )
        // The leading control wears the same borderless disc the trailing ones do (ADR 0189).
        const leading = labelled("button", "Back to Canvas")!.className.split(/\s+/)
        assert.ok(leading.includes("border-0"), "the leading control is borderless")
        assert.equal(leading.includes("border"), false, "as every icon control on the bar is")
        await until(
          () => Boolean(find('button[aria-label="Canvas options"]')),
          "the marks the canvas's head trails",
        )
        const actions = find('[data-slot="header-actions"]')
        assert.ok(actions, "the row's actions")
        const button = actions.querySelector('button[aria-label="Canvas options"]')
        assert.ok(button, "the canvas's `…` is one of the row's actions")
        for (const look of ["bg-background/80", "backdrop-blur", "rounded-full"]) {
          assert.ok(button.className.includes(look), `the marks wear the bar's ${look}`)
        }
        assert.ok(
          missing('button[aria-label="Undo"]'),
          "and no Undo: a version card's Preview → Restore is the way back (G9)",
        )
        // The bar's controls are borderless: no border-width class draws an edge on them (ADR 0189).
        // The rule is the source's — whether an edge is really painted is the sweep's (ADR 0019).
        const looks = button.className.split(/\s+/)
        assert.ok(looks.includes("border-0"), "and no outline (border-0)")
        assert.equal(looks.includes("border"), false, "so no border-width class draws its edge")
        assert.ok(
          missing("[data-canvas-flip]"),
          "and no corner: the marks and the title are the whole of what the head offers",
        )
      },
    )
  }),
)

/**
 * The control is called by the title alone. Its name is the words it draws — it carries no
 * `aria-label` and points at no other words, both asserted here — so anything drawn inside it would
 * be part of that name. The line under it is drawn beside it, which is why it is not.
 */
const saysTitleAlone = (control: Element | null, title: string) => {
  assert.equal(control?.getAttribute("aria-label"), null, "the control has no label of its own")
  assert.equal(control?.getAttribute("aria-labelledby"), null, "and points at no other words")
  assert.equal(
    control?.querySelector('[role="status"]'),
    null,
    "no live region is drawn inside the control",
  )
  assert.equal(wordsOf(control), title, "so what a reader hears is the title alone")
}

test(
  "a tap on the canvas's header opens its options, and both heads trail the marks",
  atWidth(390, async () => {
    serveCanvases({ version: 3 })
    await seedCanvasChat(CANVAS.id)
    /** The header's one control, shaped, named and then pressed where `part` names. */
    const press = async (where: string, part: "the title" | "the subtitle" | "the block") => {
      await until(
        () => Boolean(find("[data-canvas-options-open]")),
        "the canvas's title in the shared header",
      )
      const heading = find('[data-slot="header-title"]')
      assert.equal(heading?.tagName, "H1", "the canvas's title is the screen's heading")
      const control = heading!.querySelector("button")
      assert.ok(control, "the heading carries the control that opens the options")
      assert.equal(control!.getAttribute("type"), "button", "a button, whose role is button")
      assert.ok(control!.hasAttribute("data-canvas-options-open"), "and the screen's own hook")
      assert.equal(control!.getAttribute("aria-haspopup"), "dialog", "it opens a dialog")
      assert.equal(control!.getAttribute("aria-expanded"), "false", "closed, and it says so")
      assert.ok(
        control!.classList.contains("w-full"),
        "as wide as the block gives it, so no press on the title line is dead (w-full)",
      )
      assert.ok(
        find('button[aria-label="Canvas options"]'),
        "and the head trails the canvas's marks, on either screen",
      )

      const line = find('[data-slot="header-line"]')
      const block = heading!.parentElement
      assert.ok(
        block && block.contains(line),
        "the line is drawn in the block the press answers on",
      )
      // The head is one block: the thumb's 44px box is the block the press answers on, and the title's
      // own box is its words' height — a 44px box drawn round them is what held the line away.
      assert.ok(
        block!.className.includes("min-h-11"),
        "the block is as tall as a thumb, where the ellipsis was (min-h-11)",
      )
      assert.equal(
        /\bmin-h-/.test(control!.className),
        false,
        "and the title's control carries no minimum height, so the line begins where the words end",
      )
      assert.equal(control!.contains(line), false, "the line is no part of the control")
      saysTitleAlone(control, CANVAS.title)
      assert.ok(wordsOf(line).length > 0, "the line beside it draws words of its own")
      assert.equal(
        wordsOf(control).includes(wordsOf(line)),
        false,
        "which the control is not called",
      )

      await click({ "the title": control, "the subtitle": line, "the block": block }[part])
      await until(() => Boolean(find("[data-canvas-options]")), `${where} options to open`)
      assert.equal(
        find("[data-canvas-options-open]")?.getAttribute("aria-expanded"),
        "true",
        "and it says they are open",
      )
      await shutSheet(() => find("[data-canvas-options]"))
    }
    const parts = ["the title", "the subtitle", "the block"] as const
    await drawCanvas([`/canvas/${CANVAS.id}`], async () => {
      await until(() => Boolean(find("iframe[data-canvas-frame]")), "the page to draw")
      for (const part of parts) await press("the page screen's", part)
    })
    await drawCanvas([`/canvas/${CANVAS.id}/edit`], async () => {
      await until(() => Boolean(composerField()), "the edit screen to draw")
      for (const part of parts) await press("the edit screen's", part)
    })
    // A host this device can't reach says so in the line, and says nothing else there. The record is
    // read first, so the header has a title for the name to be compared against — and the line is a
    // short one that a thumb can still press, which is what opens the options.
    await drawCanvas([`/canvas/${CANVAS.id}/edit`], async () => {
      await until(() => Boolean(find("[data-canvas-options-open]")), "the record to land")
    })
    serveCanvases({ version: 3, failAll: true })
    await drawCanvas([`/canvas/${CANVAS.id}/edit`], async () => {
      await until(
        () => Boolean(find("[data-away]")),
        "the header to say its bot can't be reached",
      )
      const away = wordsOf(find("[data-away]"))
      const control = find("[data-canvas-options-open]")
      assert.equal(away, awayLine(true, true), "the line says the host is unreachable")
      assert.equal(
        wordsOf(find('[data-slot="header-line"]')),
        away,
        "and the line is the away sentence alone: no bot name, no version, no reading mark",
      )
      saysTitleAlone(control, CANVAS.title)
      assert.equal(
        wordsOf(control).includes(away),
        false,
        `its name never carries the away sentence (${away})`,
      )
      await click(find('[data-slot="header-line"]'))
      await until(() => Boolean(find("[data-canvas-options]")), "the away line's options")
      await shutSheet(() => find("[data-canvas-options]"))
    })
    // Leave the host answering for the rest of the file.
    serveCanvases({ version: 3 })
    await refreshCanvas(CANVAS.id)
  }),
)

test(
  "the head says one state at a time: a waiting plan, a build, then the bot",
  atWidth(390, async () => {
    // A build is what the reader is waiting for, so it takes the line: a plan waiting on their OK
    // says so in the warning ink, a build that is working says so with a spinner, and neither leaves
    // the bot's name beside it. The host being away still outranks both (ADR 0130). No version is
    // named anywhere (ADR 0232).
    const host: Host = {
      version: 3,
      build: { session: "s-build", wait: true, plan: "# Plan" },
    }
    serveCanvases(host)
    await seedCanvasChat(CANVAS.id)
    const line = () => find('[data-slot="header-line"]')
    const said = () => wordsOf(line())
    try {
      await drawCanvas([`/canvas/${CANVAS.id}`], async () => {
        await until(() => said().includes("Waiting for your OK"), "the waiting line")
        assert.doesNotMatch(said(), /A bot/, "and the bot's name is not beside it")
        assert.doesNotMatch(said(), /\bv\d+\b/, "nor a version number")
        const waiting = find("[data-canvas-waiting]")
        assert.ok(waiting, "the words are drawn")
        assert.match(waiting!.className, /\btext-warning-ink\b/, "in the warning ink")
        // One state: a plan that waits is not being built, so no spinner rides its words.
        assert.ok(
          missing('[data-slot="header-line"] [data-slot="spinner"]'),
          "and no spinner, with nothing being built",
        )
      })
      // A build at work says so with its spinner, and still says nothing of the name.
      host.build = { session: "s-build" }
      await refreshCanvas(CANVAS.id)
      await drawCanvas([`/canvas/${CANVAS.id}`], async () => {
        await until(() => said() === "Building…", "the build's line")
        assert.ok(find('[data-slot="header-line"] [data-slot="spinner"]'), "with its spinner")
      })
      // Nothing building: the bot's name is the line again, and no version rides it.
      host.build = undefined
      await refreshCanvas(CANVAS.id)
      await drawCanvas([`/canvas/${CANVAS.id}`], async () => {
        await until(() => said().includes("A bot"), "the bot's name again")
        assert.doesNotMatch(said(), /\bv\d+\b|version/i, "and no version beside it")
      })
    } finally {
      host.build = undefined
      await refreshCanvas(CANVAS.id)
    }
  }),
)

test(
  "both of a canvas's heads hold the menu, and neither has an Undo",
  atWidth(390, async () => {
    // G9, and Q2's decision: the page's own head gives up Undo, and now carries the canvas's marks
    // too — its title is still the options door, so the head holds one door to each (ADR 0130,
    // amended). Delete asks first in the words the options sheet asked it in. A canvas of its own,
    // since this case deletes the one it manages.
    const id = "cv3"
    const title = "Canvas cv3"
    const host: Host = { version: 3, listed: [id], changes: [] }
    serveCanvases(host)
    await seedCanvasChat(id)
    /** The menu's children in the order they are drawn, a rule between groups drawn as its own mark. */
    const rows = () =>
      [...(find('[data-slot="dropdown-menu-content"]')?.children ?? [])].map((child) =>
        child.getAttribute("data-slot") === "dropdown-menu-separator"
          ? "—"
          : wordsOf(child),
      )
    // The page: no Undo, and the marks its chat's head carries too.
    await drawCanvas([`/canvas/${id}`], async () => {
      await until(() => Boolean(find("iframe[data-canvas-frame]")), "the page to draw")
      assert.ok(missing('button[aria-label="Undo"]'), "the page head offers no Undo")
      const actions = find('[data-slot="header-actions"]')
      assert.ok(
        actions?.contains(find('button[aria-label="Canvas options"]') ?? null) ?? false,
        "and the page head carries the canvas's marks",
      )
    })
    // The chat: Pin and Archive, a rule, then Delete — and Undo took nothing's place.
    await drawCanvas([`/canvas/${id}/edit`], async () => {
      await until(() => Boolean(composerField()), "the chat to draw")
      const actions = find('[data-slot="header-actions"]')
      assert.ok(actions, "the row's actions")
      assert.ok(
        actions!.contains(find('button[aria-label="Canvas options"]')!),
        "the chat head trails the canvas's `…`",
      )
      assert.ok(missing('button[aria-label="Undo"]'), "and still no Undo, on either head")

      await click(find('button[aria-label="Canvas options"]'))
      await until(() => findAll('[role="menuitem"]').length === 3, "the menu to open")
      assert.deepEqual(rows(), ["Pin", "Archive", "—", "Delete"], "the one order there is")

      // Pin writes the record the page and the sidebar draw.
      await click(find('[data-bar-menu-item="pin"]'))
      await until(() => host.changes?.[0] !== undefined, "the pin to be posted")
      assert.deepEqual(host.changes?.[0], { method: "POST", body: { pinned: true } })
      await until(
        () => wordsOf(find('[data-slot="header-title"]')).includes(title),
        "the record to answer",
      )

      // Archive writes its own mark, and the row offers the way back.
      await click(find('button[aria-label="Canvas options"]'))
      await until(() => findAll('[role="menuitem"]').length === 3, "the menu to open again")
      assert.deepEqual(rows(), ["Unpin", "Archive", "—", "Delete"], "a pin offers the way off")
      await click(find('[data-bar-menu-item="archive"]'))
      await until(() => host.changes?.[1] !== undefined, "the archive to be posted")
      assert.deepEqual(host.changes?.[1], { method: "POST", body: { archived: true } })

      // Delete asks first — the sheet's own words — and the canvas leaves for the list.
      await click(find('button[aria-label="Canvas options"]'))
      await until(() => Boolean(find('[data-bar-menu-item="delete"]')), "the menu to open again")
      await click(find('[data-bar-menu-item="delete"]'))
      await until(() => Boolean(find('[role="alertdialog"]')), "the question before the delete")
      assert.equal(
        wordsOf(find('[role="alertdialog"]')).includes(`Delete ${title}?`),
        true,
        "the question names the canvas, as the sheet asked it",
      )
      assert.equal(
        find('[role="alertdialog"]')?.textContent?.includes(
          "Its page, data and chat go with it. This can't be undone.",
        ),
        true,
        "and says what goes with it, in the sheet's words",
      )
      await click(findText('[role="alertdialog"] button', "Delete"))
      await until(() => host.removed === true, "the delete to be posted")
      await until(() => nav() === "REPLACE:/canvas", "deleting to leave for the list")
      assert.ok(find("[data-canvas-list]"), "and the list is what is drawn")
    })
  }),
)

test(
  "a canvas's chat is in no list and its address opens the canvas",
  atWidth(390, async () => {
    serveCanvases({ version: 3 })
    await seedCanvasChat("c1")
    // The rule every list asks: a chat carrying a canvas is no chat.
    assert.equal(listsAsChat({ canvasId: "c1" }), false)
    assert.equal(listsAsChat({}), true)
    // And its address opens the canvas, not a thread.
    await mount(
      <MemoryRouter initialEntries={["/c/chat-1"]}>
        <Routes>
          <Route path="/c/:id" element={<ChatPage slot="route" />} />
          <Route path="/canvas/:id" element={<div data-canvas-screen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await until(
          () => Boolean(document.querySelector("[data-canvas-screen]")),
          "the canvas to open",
        )
        assert.ok(missing("[data-thread]"))
      },
    )
  }),
)

test("a phone's canvas opens on the page, and its head's Edit opens the chat", async () => {
  // The phone holds one screen at a time: the page, with the chat one press away in its head, or the
  // chat at its own address with the page leading back. A wide screen has room for both, so the edit
  // address folds into the canvas's own and no control offers it (ADR 0130, ADR 0234).
  const phone = async () => {
    serveCanvases({ version: 3 })
    await seedCanvasChat(CANVAS.id)
    const drawn = () => find("iframe[data-canvas-frame]")?.getAttribute("srcdoc") ?? ""
    await drawCanvas([`/canvas/${CANVAS.id}`], async () => {
      await until(() => drawn().includes("<h1>Tip</h1>"), "the canvas's page")
      // The page says where the reader is. Edit unmounts it, and the address that comes back
      // draws the page where they left it.
      const frame = find("iframe[data-canvas-frame]")!
      await act(async () => {
        window.dispatchEvent(
          new window.MessageEvent("message", {
            data: { type: SCROLL_MESSAGE, scroll: 450 },
            source: frame.contentWindow,
          }),
        )
      })
      assert.ok(missing("[data-canvas-flip]"), "the head draws no corner")
      assert.ok(missing("[data-canvas-edit-pill]"), "the pill is gone")
      const edit = find("[data-canvas-edit]")
      assert.ok(edit, "the head offers the canvas's chat, in the words it goes by")
      assert.equal(edit!.getAttribute("aria-label"), "Edit canvas")
      assert.equal(
        edit!.nextElementSibling?.getAttribute("aria-label"),
        "Canvas options",
        "and stands to the left of the marks, where a thumb looks for it",
      )

      await click(edit)
      assert.equal(
        nav(),
        `PUSH:/canvas/${CANVAS.id}/edit`,
        "Edit steps onto the chat, leaving the page behind it",
      )
      await until(() => Boolean(composerField()), "the chat to draw")
      assert.ok(missing("iframe[data-canvas-frame]"), "the edit screen draws no page")
      assert.ok(missing("[data-canvas-flip]"), "and wears no corner of its own")
      assert.ok(labelled("button", "Back to the page"), "its head leads with the page")

      // Back is the edit screen's own, and it is the same move as the head's leading control: the page
      // the reader came from, one rung above the list.
      const history = atDepth(2)
      try {
        let pressed = ""
        await act(async () => {
          pressed = pressBack()
        })
        assert.equal(pressed, "screen", "the edit screen takes the press")
        assert.equal(history.backs.length, 1, "and steps back to the page behind it")
        assert.ok(missing("iframe[data-canvas-frame]"), "drawing no page in its place")
        await click(labelled("button", "Back to the page"))
        assert.equal(history.backs.length, 2, "and the head's control takes the same step")
      } finally {
        history.restore()
      }
    })

    // The page comes back where the reader left it: the position outlives the screen that heard it.
    await drawCanvas([`/canvas/${CANVAS.id}`], async () => {
      await until(() => Boolean(find("iframe[data-canvas-frame]")), "the page drawn again")
      assert.match(drawn(), /var at=450/, "the page comes back where the reader left it")
    })
  }
  const wide = async () => {
    serveCanvases({ version: 3 })
    await seedCanvasChat(CANVAS.id)
    await drawCanvas([`/canvas/${CANVAS.id}/edit`], async () => {
      await until(
        () => nav() === `REPLACE:/canvas/${CANVAS.id}`,
        "the edit address to fold into the canvas's own",
      )
      await until(() => Boolean(find("iframe[data-canvas-frame]")), "the page to draw")
      assert.ok(composerField(), "the lane draws the chat beside it")
      assert.ok(missing("[data-canvas-flip]"), "a wide screen draws no flip")
    })
  }
  await atWidth(390, phone)()
  await atWidth(1600, wide)()
})

test(
  "a wide screen draws one head over the page and the chat beside it",
  atWidth(1600, async () => {
    // The structure a DOM without layout can see; the pixels are `pnpm e2e canvas`'s wide pass. One
    // head, above both: neither column carries a bar of its own, because the page and the chat are
    // one item pane, and a reader looking for "this canvas" looks at one row (ADR 0130).
    serveCanvases({ version: 3 })
    await seedCanvasChat(CANVAS.id)
    await drawCanvas([`/canvas/${CANVAS.id}`], async () => {
      await until(() => Boolean(find("iframe[data-canvas-frame]")), "the page to draw")
      const page = find("[data-canvas-page]")
      const chat = find("[data-canvas-chat]")
      assert.ok(page, "the page is a column of the item pane")
      assert.ok(chat, "and the chat is the column beside it")
      assert.ok(composerField(), "the chat draws its field")
      const heads = findAll("header")
      assert.equal(heads.length, 1, "one head, and only one")
      const head = heads[0]!
      assert.ok(!page!.contains(head), "the page column carries no header of its own")
      assert.ok(!chat!.contains(head), "and neither does the chat")
      assert.ok(
        head.compareDocumentPosition(page!) & Node.DOCUMENT_POSITION_FOLLOWING,
        "the head is drawn before the page",
      )
      assert.ok(
        head.compareDocumentPosition(chat!) & Node.DOCUMENT_POSITION_FOLLOWING,
        "and before the chat",
      )
      assert.ok(
        page!.compareDocumentPosition(chat!) & Node.DOCUMENT_POSITION_FOLLOWING,
        "the page stands before the chat, in the order list, page, chat",
      )
      assert.ok(
        !chat!.contains(find("iframe[data-canvas-frame]")),
        "the frame is the page's, not the chat's",
      )
    })
  }),
)

test(
  "a chat the list opened leads to the page it never pushed",
  atWidth(390, async () => {
    // A canvas the list made opens on its chat with the list behind it, and the page was never
    // pushed: there is nothing to step back to, so the head's control replaces this entry with the
    // page rather than stepping, and back from that page is the list (ADR 0130, amended).
    serveCanvases({ version: 2 })
    await seedCanvasChat(CANVAS.id)
    await drawCanvas(["/canvas", `/canvas/${CANVAS.id}/edit`], async () => {
      await until(() => Boolean(composerField()), "the edit screen to draw")
      const history = atDepth(1)
      try {
        await click(labelled("button", "Back to the page"))
        await until(() => Boolean(find("iframe[data-canvas-frame]")), "the page to be drawn")
        assert.equal(nav(), `REPLACE:/canvas/${CANVAS.id}`, "the page takes this entry's place")
        assert.deepEqual(history.backs, [], "and it navigates rather than stepping back")
        assert.ok(missing("[data-canvas-list]"), "the page does not fall back to the list")
      } finally {
        history.restore()
      }
    })
  }),
)
test(
  "a canvas no bot holds offers no Edit",
  atWidth(390, async () => {
    // There is no chat to flip to: the canvas the address names is one no bot has (ADR 0130), so the
    // header says so and offers nothing that would open a screen of it.
    serveCanvases({ version: 3 })
    await seedCanvasChat(CANVAS.id)
    await drawCanvas(["/canvas/c8"], async () => {
      await until(() => /This canvas is gone/.test(text()), "the gone sentence")
      assert.ok(missing("[data-canvas-flip]"), "and no Edit for a canvas that isn't there")
    })
  }),
)

test(
  "a canvas the host called gone keeps its options once its list names a record",
  atWidth(390, async () => {
    const GONE_ID = "c3"
    // The bot holds no canvas by that id — its own read answers 404 — and its list names none.
    const host: Host = { version: 3, listed: [], absent: [GONE_ID] }
    serveCanvases(host)
    await seedCanvasChat(GONE_ID)
    // No record anywhere: the address is called gone, and there is nothing to manage.
    await drawCanvas([`/canvas/${GONE_ID}`], async () => {
      await until(() => /This canvas is gone/.test(text()), "the gone sentence")
      assert.ok(missing("[data-canvas-options-open]"), "no record, so no control to open them with")
    })
    // Its list names a record all the same, and a host that names one answers it — a record exists to
    // rename, pin, archive or delete, so the body's sentence is not the whole of what the header
    // knows, and a list that names it is what lets the canvas be read again.
    host.listed = [GONE_ID]
    host.absent = []
    await refreshCanvases()
    await drawCanvas([`/canvas/${GONE_ID}`], async () => {
      await until(() => Boolean(find("[data-canvas-options-open]")), "the record's options")
      await click(find("[data-canvas-options-open]"))
      await until(() => Boolean(find("[data-canvas-options]")), "the options to open")
    })
  }),
)

test(
  "a canvas with no version whose bot is away is not said to be building",
  atWidth(390, async () => {
    // A host that isn't answering is not a bot that is building: the edit screen says the preview's
    // own sentence for a canvas whose record isn't here and whose bot can't be asked for it, which is
    // the one true thing it knows (ADR 0130). The edit screen reads the record, so a bot that is away
    // is a list that didn't answer — and a canvas this device never read has no chat to draw either.
    serveCanvases({ version: 0, failList: true, listed: ["c1", "c6"] })
    await seedCanvasChat("c1", "c6")
    await drawCanvas(["/canvas/c6/edit"], async () => {
      await until(
        () => /isn't on this device, and its bot isn't answering/.test(text()),
        "the away sentence",
      )
      assert.doesNotMatch(text(), BUILDING_LINE, "and not the building one")
    })
    // Leave the store with a host that answers again, for the rest of the file.
    serveCanvases({ version: 3 })
    await refreshCanvas("c1")
  }),
)

test(
  "a canvas with a version whose bot is away says it in the header, not over its chat",
  atWidth(390, async () => {
    // The away sentence above the chat belongs to a canvas with no version: one that has a page says
    // it in the header, where the same words are, and the body stays the chat alone. The gate is
    // `loaded && !versioned && awayNow`, so the version is what keeps the body quiet (ADR 0130).
    const host: Host = { version: 3, listed: [CANVAS.id] }
    serveCanvases(host)
    await seedCanvasChat(CANVAS.id)
    await refreshCanvases()
    // The host stops answering at all, with the record already known from the read above.
    serveCanvases({ version: 3, failAll: true, listed: [CANVAS.id] })
    try {
      await drawCanvas([`/canvas/${CANVAS.id}/edit`], async () => {
        await until(
          () => /Host unreachable/.test(find("header")?.textContent ?? ""),
          "the header's away words",
        )
        assert.doesNotMatch(
          text(),
          /isn't on this device, and its bot isn't answering/,
          "and no away sentence over the chat",
        )
        assert.ok(composerField(), "which is the chat alone")
      })
    } finally {
      serveCanvases({ version: 3 })
      await refreshCanvas(CANVAS.id)
    }
  }),
)

test("a canvas with no version opens on Edit and leads to its page once one lands", async () => {
  // A canvas with no page has nothing to draw, so a phone replaces the canvas's own address with the
  // edit one — a replace, never a push. Its head then leads with the list, because no page stands
  // above it; the first version makes one, and the lead becomes the page from the same live record
  // the frame is drawn from, with nothing reloaded (ADR 0130, amended).
  const BUILT = "c41"
  const phone = async () => {
    const host: Host = { version: 0, listed: [BUILT] }
    serveCanvases(host)
    await seedCanvasChat(BUILT)
    const bot = (await db.profiles.get("bot-1"))!
    await drawCanvas([`/canvas/${BUILT}`], async () => {
      await until(
        () => nav() === `REPLACE:/canvas/${BUILT}/edit`,
        "the canvas to open on its edit address",
      )
      await until(() => Boolean(composerField()), "the chat the address draws")
      // The chat says nothing about the build: the empty page is the preview's own to say, and this
      // screen is where the reader types to the bot (ADR 0130, amended 2026-11-16).
      assert.doesNotMatch(text(), BUILDING_LINE, "and says nothing about the build")
      assert.ok(missing("[data-canvas-flip]"), "with no corner to flip by")
      assert.ok(labelled("button", "Back to Canvas"), "the list is what leads, with no page above it")
      assert.ok(missing('[aria-label="Back to the page"]'), "and no page is offered where there is none")
      assert.ok(
        missing('[aria-label="Open conversations"]'),
        "the drawer gives way to the way back to the list",
      )
      assert.ok(
        labelled("button", "Back to Canvas")!.compareDocumentPosition(find("h1")!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
        "and the way back is drawn before the title",
      )

      // The first version lands through the live record: the page becomes the lead, with nothing
      // reloaded and no corner invented.
      host.version = 1
      await act(async () => noteChange(connectionKey(bot), "canvas"))
      await until(() => Boolean(labelled("button", "Back to the page")), "the page to become the lead")
      assert.doesNotMatch(text(), BUILDING_LINE)
      assert.ok(missing("[data-canvas-flip]"), "and still no corner")
    })
  }
  const wide = async () => {
    // A display with three panes has the chat beside the page, so nothing is replaced and there is
    // nothing to lead with: the page that isn't there yet is the pane's own empty state — the Canvas
    // entry's icon over its line — and the chat beside it says nothing about the build.
    serveCanvases({ version: 0, listed: [BUILT] })
    await seedCanvasChat(BUILT)
    await drawCanvas([`/canvas/${BUILT}`], async () => {
      await until(() => Boolean(composerField()), "the lane's chat")
      assert.equal(nav(), `POP:/canvas/${BUILT}`, "a wide screen keeps the canvas's address")
      assert.ok(missing("[data-canvas-flip]"), "and the lane draws no flip")
      const chat = find("[data-canvas-chat]")!
      assert.equal(
        /\bborder-l\b/.test(chat.className),
        false,
        "the chat lane draws no border of its own: the page's inset is the only seam",
      )
      assert.doesNotMatch(
        chat.textContent ?? "",
        BUILDING_LINE,
        "the chat says nothing about the build",
      )

      const empty = find("[data-slot=canvas-empty]")
      assert.ok(empty, "the pane draws its empty state")
      const icon = empty.querySelector("svg")
      assert.ok(icon, "with the canvas icon in the middle")
      assert.match(icon!.getAttribute("class") ?? "", /\bsize-16\b/, "at the chat pane's own size")
      assert.match(icon!.getAttribute("class") ?? "", /\btext-muted-foreground\b/, "muted")
      assert.equal(icon!.getAttribute("aria-hidden"), "true", "and read as decoration")
      assert.match(text(), BUILDING_LINE, "over the words saying what it is doing")
      assert.ok(
        icon!.compareDocumentPosition(empty.querySelector("p")!) & Node.DOCUMENT_POSITION_FOLLOWING,
        "the icon over the line",
      )
      assert.equal(
        find("[data-canvas-page]")!.children.length,
        1,
        "and the pane draws nothing else beside it",
      )
    })

    // A bot that isn't answering says its own line in that same block, so the pane keeps one shape
    // whether the build is still out or the host stopped answering. A host that answers nothing at
    // all is what leaves the canvas's own read unanswered: the preview reads the page, not the list.
    serveCanvases({ version: 0, failAll: true, listed: [BUILT] })
    await refreshCanvas(BUILT).catch(() => undefined)
    await drawCanvas([`/canvas/${BUILT}`], async () => {
      await until(
        () => /isn't on this device, and its bot isn't answering/.test(text()),
        "the away sentence",
      )
      assert.ok(find("[data-slot=canvas-empty] svg"), "under the same icon")
      assert.doesNotMatch(text(), BUILDING_LINE, "and not called a build")
    })

    // A canvas that has a page is never called a build: a record known from a listing carries no page,
    // so while its document is still out the pane says it is reading, and once the page lands the pane
    // draws it and no empty state at all (ADR 0130, amended 2026-11-16).
    const VERSIONED = "c42"
    const host: Host = { version: 3, listed: [VERSIONED] }
    serveCanvases(host)
    await seedCanvasChat(VERSIONED)
    await refreshCanvases()
    let release: () => void = () => {}
    host.hold = () => new Promise<void>((done) => (release = done))
    const read = refreshCanvas(VERSIONED)
    await drawCanvas([`/canvas/${VERSIONED}`], async () => {
      await until(() => Boolean(find("[data-slot=canvas-empty]")), "the pane's empty state")
      assert.match(
        find("[data-canvas-page]")?.textContent ?? "",
        /Loading…/,
        "a page being read is not a page being built",
      )
      assert.doesNotMatch(text(), BUILDING_LINE, "and is not called a build")
      await act(async () => release())
      await read
      await until(() => Boolean(find("iframe[data-canvas-frame]")), "the page to draw")
      assert.ok(missing("[data-slot=canvas-empty]"), "and the empty page goes with it")
    })

    // The chat is the third pane, and the head folds it away: the page keeps the room, the device
    // keeps the choice, and the one control is the door back to a lane that is gone.
    await drawCanvas([`/canvas/${VERSIONED}`], async () => {
      await until(() => Boolean(composerField()), "the chat beside the page")
      assert.ok(find("[data-canvas-chat]"), "the chat stands beside the page")
      const fold = labelled("button", "Hide chat")
      assert.ok(fold, "the head draws the control that folds it away")
      assert.equal(fold!.getAttribute("aria-expanded"), "true", "and says the lane stands")
      await click(fold)
      await until(() => missing("[data-canvas-chat]"), "the chat to fold away")
      assert.ok(
        find("iframe[data-canvas-frame]"),
        "and the page keeps the room the chat gave up",
      )
      assert.ok(labelled("button", "Show chat"), "the same control now offers it back")
      assert.equal(
        (await db.settings.get("settings"))?.canvasChatHidden,
        true,
        "the fold is kept on this device",
      )
      await click(labelled("button", "Show chat")!)
      await until(() => Boolean(find("[data-canvas-chat]")), "the chat to come back")
      assert.equal(
        (await db.settings.get("settings"))?.canvasChatHidden,
        false,
        "and so is the way back",
      )
    })
  }
  try {
    await atWidth(390, phone)()
    await atWidth(1600, wide)()
  } finally {
    // The canvas store outlives a test, and the rest of this file opens c1 on a versioned page:
    // leave the version the host really holds behind.
    serveCanvases({ version: 3 })
    await refreshCanvas(CANVAS.id)
  }
})
test(
  "a page that leaves twice is told so, not drawn again for ever",
  atWidth(390, async () => {
    serveCanvases({ version: 3 })
    await seedCanvasChat("c1")
    const load = async () => {
      const frame = find("iframe[data-canvas-frame]") as HTMLIFrameElement | null
      if (!frame) return
      await act(async () => {
        frame.dispatchEvent(new Event("load"))
      })
    }
    await mount(
      <MemoryRouter initialEntries={["/canvas/c1"]}>
        <Routes>
          <Route path="/canvas/:id" element={<CanvasView />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(find("iframe[data-canvas-frame]")), "the frame to draw")
        // Each press is the page leaving. It is drawn again once — a new frame — and the escape after
        // that is spent, so the loop ends with the words rather than another frame.
        let drawnAgain = 0
        let previous = find("iframe[data-canvas-frame]")
        for (let press = 0; press < 6 && find("iframe[data-canvas-frame]"); press += 1) {
          await load()
          const now = find("iframe[data-canvas-frame]")
          if (now && now !== previous) drawnAgain += 1
          previous = now
        }
        assert.equal(drawnAgain, 1, "the page that left is drawn again, once")
        await until(
          () => Boolean(document.body.textContent?.includes("keeps trying to leave")),
          "the page that keeps leaving to be said so",
        )
        assert.ok(missing("iframe[data-canvas-frame]"), "the frame is not drawn again")
      },
    )
  }),
)

test(
  "a second canvas opens at its own top",
  atWidth(390, async () => {
    // One screen draws every canvas's address — it is not keyed on the id — so where the first page
    // was scrolled to must not be where the second one is built.
    serveCanvases({ version: 3 })
    await seedCanvasChat("c1", "c2")
    const frame = () => find("iframe[data-canvas-frame]") as HTMLIFrameElement | null
    const drawn = () => frame()?.getAttribute("srcdoc") ?? ""
    await mount(
      <MemoryRouter initialEntries={["/canvas/c1"]}>
        <Link to="/canvas/c2" data-open-c2>
          Second canvas
        </Link>
        <Routes>
          <Route path="/canvas/:id" element={<CanvasView />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => drawn().includes("<h1>Tip</h1>"), "the first canvas to draw")
        // The page says where it has been scrolled to, from its own window: a message from any other
        // window is not the canvas talking.
        const page = frame()?.contentWindow
        assert.ok(page, "the frame has a window of its own")
        await act(async () => {
          window.dispatchEvent(
            new window.MessageEvent("message", {
              data: { type: SCROLL_MESSAGE, scroll: 300 },
              source: page,
            }),
          )
        })
        await click(find("[data-open-c2]"))
        await until(() => drawn().includes("<h1>Canvas c2</h1>"), "the second canvas to open")
        assert.match(drawn(), /var at=0/, "the second canvas is built at its own top")
        assert.doesNotMatch(drawn(), /var at=300/)
      },
    )
  }),
)

test(
  "a canvas's page keeps its own data through the app",
  atWidth(390, async () => {
    // The served canvas carries a document of its own; a write from its frame goes to the host's
    // one route and the host's answer is what the page reads back, while another window's message
    // reaches no route at all.
    const host: Host = {
      version: 3,
      docs: [
        { collection: "items", id: "one", doc: { n: 1 }, at: 3 },
        { collection: "notes", id: "a", doc: "hi", at: 4 },
      ],
    }
    serveCanvases(host)
    await seedCanvasChat("c1")
    await mount(
      <MemoryRouter initialEntries={["/canvas/c1"]}>
        <Routes>
          <Route path="/canvas/:id" element={<CanvasView />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(find("iframe[data-canvas-frame]")), "the frame to draw")
        const page = (find("iframe[data-canvas-frame]") as HTMLIFrameElement).contentWindow
        assert.ok(page, "the frame has a window of its own")
        // What the app posts into the page, read the way the page's own listener reads it. A DOM
        // without a live srcdoc is no page to run the bridge in, so the answer is observed here.
        const posted: { reply: number; ok: boolean; value?: unknown }[] = []
        Object.defineProperty(page, "postMessage", {
          configurable: true,
          value: (data: { reply: number; ok: boolean; value?: unknown }) => posted.push(data),
        })
        const say = (data: unknown, source: MessageEventSource | null = page) =>
          act(async () => {
            window.dispatchEvent(new window.MessageEvent("message", { data, source }))
          })
        const put = (call: number, n: number) => ({
          type: BRIDGE_MESSAGE,
          call,
          method: "put",
          collection: "items",
          id: "one",
          doc: { n },
        })

        // A read from the frame is answered from the copy the served canvas carried.
        await say({ type: BRIDGE_MESSAGE, call: 1, method: "get", collection: "notes", id: "a" })
        await until(() => posted.length > 0, "the read answered from the copy")
        assert.deepEqual(posted[0], {
          type: BRIDGE_MESSAGE,
          reply: 1,
          ok: true,
          value: { collection: "notes", id: "a", doc: "hi", at: 4 },
        })

        // A message from another window is not the canvas talking.
        await say(put(2, 9), window)
        await settle()
        assert.deepEqual(host.calls, [], "no route is asked for another window's message")

        await say(put(3, 7))
        await until(() => (host.calls ?? []).length === 1, "the write to reach the host")
        assert.deepEqual(host.calls?.[0], {
          shape: "data.put",
          args: { collection: "items", id: "one", doc: { n: 7 } },
        })
        await until(() => posted.length > 1, "the host's answer to be posted back")
        assert.deepEqual(posted[1], {
          type: BRIDGE_MESSAGE,
          reply: 3,
          ok: true,
          value: { collection: "items", id: "one", doc: { n: 7 }, at: 100 },
        })

        // The host's answer is the copy the page reads: a read from the frame is answered with it.
        await say({ type: BRIDGE_MESSAGE, call: 4, method: "get", collection: "items", id: "one" })
        await until(() => posted.length > 2, "the read answered from the copy")
        assert.deepEqual(posted[2].value, {
          collection: "items",
          id: "one",
          doc: { n: 7 },
          at: 100,
        })
        assert.equal(host.calls?.length, 1, "a read never goes to the host")
      },
    )
  }),
)

test(
  "an open call from a canvas's page opens a link in the app, once, with no opener",
  atWidth(390, async () => {
    // A canvas's page has no way out of its frame but the app: the one call it makes without being
    // asked is a link the reader tapped, and the app opens it in a tab of its own.
    serveCanvases({ version: 3 })
    await seedCanvasChat("c1")
    // jsdom has no tabs, so the tab a screen asks for is what this test reads.
    const opened: { url: string; target?: string; features?: string }[] = []
    const real = window.open
    window.open = ((url: string | URL, target?: string, features?: string) => {
      opened.push({ url: String(url), target, features })
      return null
    }) as typeof window.open
    try {
      await mount(
        <MemoryRouter initialEntries={["/canvas/c1"]}>
          <Routes>
            <Route path="/canvas/:id" element={<CanvasView />} />
          </Routes>
        </MemoryRouter>,
        async () => {
          await until(() => Boolean(find("iframe[data-canvas-frame]")), "the frame to draw")
          const page = (find("iframe[data-canvas-frame]") as HTMLIFrameElement).contentWindow
          assert.ok(page, "the frame has a window of its own")
          const say = (data: unknown, source: MessageEventSource | null = page) =>
            act(async () => {
              window.dispatchEvent(new window.MessageEvent("message", { data, source }))
            })

          await say({
            type: BRIDGE_MESSAGE,
            call: 1,
            method: "open",
            url: "https://example.com/a",
          })
          await until(() => opened.length > 0, "the link to be opened")
          assert.deepEqual(opened, [
            { url: "https://example.com/a", target: "_blank", features: "noopener,noreferrer" },
          ])

          // Another window's open call is not the canvas talking, and a scheme the app refuses is
          // no link at all: neither opens anything.
          await say(
            { type: BRIDGE_MESSAGE, call: 2, method: "open", url: "https://example.com/elsewhere" },
            window,
          )
          await say({
            type: BRIDGE_MESSAGE,
            call: 3,
            method: "open",
            url: "javascript:alert(1)",
          })
          await settle()
          assert.equal(opened.length, 1, "only the frame's own http(s) link opened")
        },
      )
    } finally {
      window.open = real
    }
  }),
)

test(
  "a read that began before a write cannot put the old copy back",
  atWidth(390, async () => {
    // The page writes while a read is still out: that read carries the copy from before the tap, so
    // it is older than the one the write left and must not reinstate it.
    const host: Host = {
      version: 3,
      docs: [{ collection: "items", id: "one", doc: { n: 1 }, at: 3 }],
    }
    serveCanvases(host)
    await seedCanvasChat("c1")
    await mount(
      <MemoryRouter initialEntries={["/canvas/c1"]}>
        <Routes>
          <Route path="/canvas/:id" element={<CanvasView />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(find("iframe[data-canvas-frame]")), "the frame to draw")
        const page = (find("iframe[data-canvas-frame]") as HTMLIFrameElement).contentWindow
        assert.ok(page, "the frame has a window of its own")
        const posted: { reply: number; ok: boolean; value?: unknown }[] = []
        Object.defineProperty(page, "postMessage", {
          configurable: true,
          value: (data: { reply: number; ok: boolean; value?: unknown }) => posted.push(data),
        })
        const say = (data: unknown) =>
          act(async () => {
            window.dispatchEvent(new window.MessageEvent("message", { data, source: page }))
          })

        // A read the host is slow to answer, holding the copy the canvas opened with. The write waits
        // until the host has been asked, so the read really did begin first.
        let release: () => void = () => {}
        let asked = false
        host.hold = () => {
          asked = true
          return new Promise<void>((done) => (release = done))
        }
        const slow = refreshCanvas("c1")
        await until(() => asked, "the read to reach the host")

        await say({
          type: BRIDGE_MESSAGE,
          call: 1,
          method: "put",
          collection: "items",
          id: "one",
          doc: { n: 7 },
        })
        await until(() => (host.calls ?? []).length === 1, "the write to reach the host")
        await act(async () => release())
        await slow
        await settle()

        // The page reads its document back: what the write stored, not what the slow read carried.
        await say({ type: BRIDGE_MESSAGE, call: 2, method: "get", collection: "items", id: "one" })
        await until(() => posted.some((reply) => reply.reply === 2), "the read answered")
        assert.deepEqual(posted.find((reply) => reply.reply === 2)?.value, {
          collection: "items",
          id: "one",
          doc: { n: 7 },
          at: 100,
        })
      },
    )
  }),
)

test(
  "the list beside a canvas is what leads it, and a phone's page leads back to the list",
  async () => {
    serveCanvases({ version: 3 })
    await seedCanvasChat("c1")
    /** The page at its own address, with nothing else on screen. */
    const page = () => (
      <MemoryRouter initialEntries={["/canvas/c1"]}>
        <Routes>
          <Route path="/canvas/:id" element={<CanvasView />} />
        </Routes>
      </MemoryRouter>
    )
    // A phone draws one screen at a time, so the page is a rung below the list whatever the history
    // says: it leads there even where the app opened it, and the drawer gives way to that control.
    await atWidth(390, async () => {
      const history = atDepth(0)
      try {
        await mount(page(), async () => {
          await until(
            () => Boolean(document.querySelector("iframe[data-canvas-frame]")),
            "the canvas to draw",
          )
          assert.ok(labelled("button", "Back to Canvas"), "a phone's page leads back to the list")
          assert.ok(
            missing('[aria-label="Open conversations"]'),
            "and the drawer gives way to it",
          )
          assert.equal(pressBack(), "app", "a press with nothing behind arms the app's exit")
        })
      } finally {
        history.restore()
      }
    })()
    // 1440 with the sidebar open is the split width: the list keeps its lane and the page is the item
    // beside it, so a control back to the list would be the list answering itself. The head leads
    // with nothing at any depth, and the press is the list's own (ADR 0130, amended 2026-12-08).
    await atWidth(1440, async () => {
      for (const steps of [0, 1]) {
        const history = atDepth(steps)
        try {
          await mount(page(), async () => {
            await until(
              () => Boolean(document.querySelector("iframe[data-canvas-frame]")),
              "the canvas to draw",
            )
            assert.ok(
              missing('[aria-label="Back to Canvas"]'),
              "no way back is drawn where the lane already stands there",
            )
            assert.ok(
              labelled("button", "Open conversations")?.className.includes("md:hidden"),
              "and the drawer's button is the narrow screen's alone",
            )
            assert.equal(
              pressBack(),
              steps ? "screen" : "app",
              "the back press is the list's own, never a canvas opened before",
            )
          })
        } finally {
          history.restore()
        }
      }
    })()
  },
)

test(
  "a canvas opened as its own app is the page alone, edge to edge",
  atWidth(390, async () => {
    serveCanvases({ version: 3 })
    await seedCanvasChat("c1")
    // A shortcut's launch pushes the canvas onto the app's first address, so the screen has a step
    // behind it: an app of its own must still hand the press to the app, not step into the app.
    const history = atDepth(1)
    try {
      await mount(
        <MemoryRouter initialEntries={["/canvas/c1?standalone=1"]}>
          <Routes>
            <Route path="/canvas/:id" element={<CanvasView />} />
          </Routes>
        </MemoryRouter>,
        async () => {
          await until(
            () => Boolean(document.querySelector("iframe[data-canvas-frame]")),
            "the canvas to draw",
          )
          // A canvas's own icon opens its page as an app of its own: the page is the whole screen —
          // no head over it, no border or corner of the app's, and nothing inset (ADR 0233).
          assert.ok(missing("header"), "no head stands over the page")
          assert.ok(missing('[aria-label="Back to Canvas"]'), "no way back to the list")
          assert.ok(missing('[aria-label="Open conversations"]'), "and no drawer door")
          const frame = document.querySelector("iframe[data-canvas-frame]")
          assert.equal(frame?.className.includes("border"), false, "no border round the page")
          assert.equal(frame?.className.includes("rounded"), false, "nor a corner of the app's")
          const pane = document.querySelector("[data-canvas-page]")
          assert.equal(
            /\b(px-|pt-|pb-|p-)/.test(pane?.className ?? ""),
            false,
            "and nothing inset from the screen's edge",
          )
          // The first press is the page's own: it arms the exit and says so; the press it promised
          // leaves (ADR 0233).
          assert.equal(answerBackPress(), "screen", "the page takes the first press")
          assert.equal(answerBackPress(), "leave", "the press it promised leaves")
        },
      )
    } finally {
      history.restore()
    }
  }),
)

test(
  "a canvas's own app keeps no list beside the page where the app would draw one",
  atWidth(1440, async () => {
    serveCanvases({ version: 3 })
    await seedCanvasChat("c1")
    const history = atDepth(1)
    try {
      await mount(
        <MemoryRouter initialEntries={["/canvas/c1?standalone=1"]}>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/canvas/:id" element={<CanvasView />} />
            </Route>
          </Routes>
        </MemoryRouter>,
        async () => {
          await until(
            () => Boolean(document.querySelector("iframe[data-canvas-frame]")),
            "the canvas to draw",
          )
          assert.ok(missing('[data-slot="list-lane"]'), "the Canvas list keeps no lane beside it")
          // The app's own docked sidebar is a pane too, and a canvas that stands alone keeps none.
          assert.ok(missing("aside"), "and the app's sidebar stands beside no page of its own")
        },
      )
    } finally {
      history.restore()
    }
  }),
)

test(
  "a canvas's own app opens its chat without a way back either",
  atWidth(390, async () => {
    serveCanvases({ version: 3 })
    await seedCanvasChat("c1")
    const history = atDepth(1)
    try {
      await mount(
        <MemoryRouter initialEntries={["/canvas/c1/edit?standalone=1"]}>
          <Routes>
            <Route path="/canvas/:id/edit" element={<CanvasEdit />} />
          </Routes>
        </MemoryRouter>,
        async () => {
          await until(() => /A tip calculator/.test(text()), "the canvas's title")
          assert.ok(missing('[aria-label="Back to the page"]'), "no way back to the page")
          assert.ok(missing('[aria-label="Back to Canvas"]'), "no way back to the list")
          assert.ok(missing('[aria-label="Open conversations"]'), "and no drawer door")
          assert.equal(answerBackPress(), "screen", "the chat takes the first press")
          assert.equal(
            answerBackPress(),
            "leave",
            "and the press it promised leaves, never the canvas",
          )
        },
      )
    } finally {
      history.restore()
    }
  }),
)

test(
  "a canvas the list opened is led back to the list, and the back press steps there",
  atWidth(390, async () => {
    serveCanvases({ version: 3 })
    await seedCanvasChat("c1")
    const history = atDepth(1)
    try {
      await mount(
        <MemoryRouter initialEntries={["/canvas/c1"]}>
          <Routes>
            <Route path="/canvas/:id" element={<CanvasView />} />
          </Routes>
        </MemoryRouter>,
        async () => {
          await until(
            () => Boolean(document.querySelector("iframe[data-canvas-frame]")),
            "the canvas to draw",
          )
          const back = labelled("button", "Back to Canvas")
          assert.ok(back, "the way back to the list leads a canvas the list opened")
          assert.equal(
            back!.getAttribute("aria-label"),
            "Back to Canvas",
            "named for the screen it goes to",
          )
          assert.ok(
            missing('[aria-label="Open conversations"]'),
            "and the drawer is not drawn beside it",
          )
          assert.equal(pressBack(), "screen", "the canvas takes the press")
          assert.deepEqual(history.backs, [1], "and steps back to the list behind it")
          await click(back)
          assert.deepEqual(history.backs, [1, 1], "and its own control takes the same step")
        },
      )
    } finally {
      history.restore()
    }
  }),
)

/**
 * A canvas's delete, from the chat's `…`: the row, the question, and its own word — the one way the
 * page's head does not offer, since it holds no menu (G9).
 */
async function deleteFromChat() {
  await click(find('button[aria-label="Canvas options"]'))
  await until(() => Boolean(find('[data-bar-menu-item="delete"]')), "the chat's menu")
  await click(find('[data-bar-menu-item="delete"]'))
  await until(() => Boolean(document.querySelector('[role="alertdialog"]')), "the question")
  const yes = findText('[role="alertdialog"] button', "Delete")
  assert.ok(yes, "the question asks the canvas's own word")
  await click(yes)
}

test(
  "a canvas the bot is still building can be managed from its chat",
  atWidth(390, async () => {
    // A canvas with no version opens on the edit screen on a phone, and that is the only screen it
    // has: without the chat head's menu a reader could never archive it or delete it (ADR 0130).
    serveCanvases({ version: 0, listed: ["c1", "c9"] })
    await seedCanvasChat(CANVAS.id, "c9")
    const history = atDepth(0)
    try {
      await drawCanvas(["/canvas/c9/edit"], async () => {
        await until(() => Boolean(composerField()), "the chat to draw")
        assert.ok(
          find("[data-canvas-options-open]"),
          "the edit screen's title still opens the options",
        )
        assert.ok(
          find('button[aria-label="Canvas options"]'),
          "and its head trails the menu a canvas's actions live in",
        )
        await deleteFromChat()
        await until(() => nav() === "REPLACE:/canvas", "deleting to leave for the list")
        assert.ok(find("[data-canvas-list]"), "and the list is what is drawn")
      })
    } finally {
      history.restore()
    }
    // The rest of the file draws a versioned canvas again, from a host that answers one.
    serveCanvases({ version: 3 })
  }),
)

test(
  "deleting a canvas from its edit screen lands on the list",
  atWidth(390, async () => {
    // The canvas the reader is on is the one that just went, so the screen behind it is no screen:
    // deleting draws the list in this entry's place (ADR 0130).
    serveCanvases({ version: 2, listed: ["c1", "c7"] })
    await seedCanvasChat("c1", "c7")
    const history = atDepth(1)
    try {
      await drawCanvas(["/canvas/c7", "/canvas/c7/edit"], async () => {
        await until(() => Boolean(composerField()), "the edit screen to draw")
        await deleteFromChat()
        await until(() => nav() === "REPLACE:/canvas", "deleting to leave for the list")
        assert.deepEqual(history.backs, [], "and never stepping back to the canvas it deleted")
        assert.ok(find("[data-canvas-list]"), "the list is what is drawn")
      })
    } finally {
      history.restore()
    }
  }),
)

test(
  "the edit screen says a canvas is gone, and whose bot is away",
  atWidth(390, async () => {
    // The edit screen is the only screen a phone can draw of these two states, so it says them in
    // the preview's own words rather than drawing an empty chat (ADR 0130).
    serveCanvases({ version: 3 })
    await seedCanvasChat(CANVAS.id)
    await drawCanvas(["/canvas/c9/edit"], async () => {
      await until(() => /This canvas is gone/.test(text()), "the gone sentence")
    })
    // A host that doesn't answer: the preview's header says so, and the edit screen's is that row.
    // A record-only screen never asks for the page, so the away bot is a list that didn't answer.
    serveCanvases({ version: 3, failList: true })
    await drawCanvas(["/canvas/c2/edit"], async () => {
      await until(() => Boolean(find("[data-away]")), "the header to say its bot is away")
      assert.equal(find("[data-away]")!.textContent, awayLine(true, true))
    })
    // Leave the host answering for the rest of the file, which opens c2 on its own page.
    serveCanvases({ version: 3 })
    await refreshCanvas("c2")
  }),
)

test(
  "a canvas's chat nothing pushed still leads to the page, without a step to take",
  atWidth(390, async () => {
    // An address a browser took, or a phone sent here by the canvas's own: nothing stands behind the
    // chat, so the page is drawn in this entry's place rather than stepped to, and back from it is
    // the list (ADR 0130, amended).
    serveCanvases({ version: 3 })
    await seedCanvasChat(CANVAS.id)
    const history = atDepth(0)
    try {
      await drawCanvas([`/canvas/${CANVAS.id}/edit`], async () => {
        await until(() => Boolean(composerField()), "the chat to draw")
        const page = labelled("button", "Back to the page")
        assert.ok(page, "the head still leads with the page")
        assert.ok(missing('[aria-label="Open conversations"]'), "and the drawer gives way to it")
        await click(page)
        await until(() => Boolean(find("iframe[data-canvas-frame]")), "the page to be drawn")
        assert.equal(nav(), `REPLACE:/canvas/${CANVAS.id}`, "the page takes this entry's place")
        assert.deepEqual(history.backs, [], "and nothing is stepped back")
      })
    } finally {
      history.restore()
    }
  }),
)
test(
  "a canvas with no page yet is led back to the list it came from",
  atWidth(390, async () => {
    // A canvas the bot is still building has no corner control, so its head is the only way back —
    // and it leads to the list the reader came from (ADR 0130).
    serveCanvases({ version: 0, listed: ["c12"] })
    await seedCanvasChat("c12")
    const history = atDepth(1)
    try {
      await drawCanvas(["/canvas/c12"], async () => {
        await until(
          () => nav() === "REPLACE:/canvas/c12/edit",
          "the address to forward to the chat",
        )
        assert.deepEqual(history.backs, [], "forwarded in the list's own entry, never stepped to")
        const back = labelled("button", "Back to Canvas")
        assert.ok(back, "the way back to the list leads the screen")
        await click(back)
        assert.deepEqual(history.backs, [1], "and pressing it steps back to the list")
      })
    } finally {
      history.restore()
    }
    serveCanvases({ version: 3 })
  }),
)

/** Every one-canvas read the host was asked for: the page, which no record-only screen may ask for. */
const pageReads = (host: Host) =>
  (host.reads ?? []).filter((path) => /\/canvases\/[^/]+$/.test(path))

test(
  "the edit screen says a canvas no bot holds is gone",
  atWidth(390, async () => {
    // A canvas the bot's list doesn't name is one no bot holds, and the edit screen is the only
    // screen a phone can draw of that state — so it says so rather than drawing an empty chat.
    const host: Host = { version: 3, listed: [CANVAS.id] }
    serveCanvases(host)
    await seedCanvasChat(CANVAS.id)
    await drawCanvas(["/canvas/c5/edit"], async () => {
      await until(() => /This canvas is gone/.test(text()), "the gone sentence")
      assert.ok(missing('[data-canvas-flip="preview"]'), "with nothing to flip to")
      assert.equal(
        find('[data-slot="header-title"]')?.tagName,
        "H1",
        "the title is still the heading",
      )
      assert.ok(
        missing("[data-canvas-options-open]"),
        "and no control for a canvas that isn't there",
      )
      assert.equal(
        find('[data-slot="header-title"]')?.querySelector("button"),
        null,
        "the heading carries no button",
      )
    })
    assert.deepEqual(pageReads(host), [], "said from the list alone")
  }),
)

test(
  "the edit screen reads the record and never the page",
  atWidth(390, async () => {
    // The edit screen draws no page: a read of it is the list's sweep, never the document, which can
    // be 256 KB and is no fact the header or the chat reads. The record's title becoming the options'
    // door is what proves the sweep answered, on the screen's own first read.
    const host: Host = { version: 6 }
    // Whatever the screen before this one left in flight lands first, so the read counted here is
    // this screen's.
    await settle()
    serveCanvases(host)
    await seedCanvasChat(CANVAS.id)
    try {
      await drawCanvas([`/canvas/${CANVAS.id}/edit`], async () => {
        await until(() => Boolean(composerField()), "the edit screen to draw")
        await until(
          () => Boolean(find("[data-canvas-options-open]")),
          "the list's record to be drawn",
        )
        assert.equal(
          wordsOf(find('[data-slot="header-title"]')),
          CANVAS.title,
          "with the record's own title",
        )
        assert.ok(
          (host.reads ?? []).some((path) => /\/canvases$/.test(path)),
          "the list is what the screen reads",
        )
        assert.deepEqual(pageReads(host), [], "and the page is never asked for")
      })
    } finally {
      serveCanvases({ version: 3 })
      await refreshCanvas(CANVAS.id)
    }
  }),
)

test(
  "a created canvas's page draws once the list reports its first version",
  atWidth(390, async () => {
    // A start answers the record alone: the bot has written no page, so the answer carries none, and
    // the phone lands on that canvas's chat. The bot writes the first page next, and the list is what
    // reports it — a copy of the start's answer held as this canvas's page would shadow that record,
    // so the page's screen would see no page, replace its own address with the edit one, and the page
    // would never be drawn. A record with no document is no page to hold, and a copy older than the
    // list's record is no copy to serve.
    const host: Host = { version: 0, listed: ["c9"], created: "c9" }
    serveCanvases(host)
    await seedCanvasChat("c9")
    const bot = (await db.profiles.get("bot-1"))!
    const started = await startCanvas(bot, "A checklist for the deck")
    assert.equal(started.id, "c9", "the start's own canvas is the one that is read")
    assert.equal(started.version, 0, "a start answers a canvas with no version")
    assert.equal(started.html, "", "and no page to draw")

    // The first version lands on the host, and its record's clock with it: the list is the read that
    // says so, as the edit screen's own (a record-only screen) never asks for a page.
    host.version = 1
    host.at = 6
    await refreshCanvases()

    const drawn = () => find("iframe[data-canvas-frame]")?.getAttribute("srcdoc") ?? ""
    try {
      await drawCanvas([`/canvas/${started.id}`], async () => {
        await act(async () => noteChange(connectionKey(bot), "canvas"))
        assert.equal(nav(), "POP:/canvas/c9", "the canvas's own address is never replaced by Edit")
        await until(
          () => drawn().includes("<h1>Canvas c9</h1>"),
          "the first version's page to draw",
        )
        assert.ok(
          find("[data-canvas-options-open]"),
          "and the header opens the canvas's options, a version being drawn",
        )
      })
    } finally {
      // The store outlives a test: the rest of the file reads c1 at the version the host holds.
      serveCanvases({ version: 3 })
      await refreshCanvas(CANVAS.id)
    }
  }),
)

/** The Default model a bot holds: the model a canvas start names while the picker offers one. */
const DEFAULT_MODEL = { provider: "anthropic", model: "test/default" }

test("a canvas start names the bot's Default model only while the picker offers one", async () => {
  // A start is a run no reader asked for by picking, so the switch is the one thing that decides
  // whether it names the bot's Default model: off, Hermes runs its configured model; on, the
  // start is what it always was (ADR 0193). Read from the posted body, the way a start is asked.
  const host: Host = { version: 0, created: "c9" }
  serveCanvases(host)
  await seedCanvasChat(CANVAS.id)
  const bot = botProfile("canvas", { modelChoice: DEFAULT_MODEL })
  await db.profiles.put(bot)

  await startCanvas(bot, "A checklist for the deck", { choice: bot.modelChoice })
  assert.equal(host.starts!.length, 1, "the start posted one run body")
  const off = host.starts![0].body
  assert.equal(off?.model, undefined, "with the picker off the start names no model")
  assert.equal(off?.provider, undefined, "and no provider")

  await seedSettings({ developer: true, composerModelPicker: true })
  await startCanvas(bot, "A checklist for the deck", { choice: bot.modelChoice })
  assert.equal(host.starts!.length, 2, "the second start posted its own run body")
  const on = host.starts![1].body
  assert.equal(on?.model, DEFAULT_MODEL.model, "with it on the start names the Default model")
  assert.equal(on?.provider, DEFAULT_MODEL.provider, "and its provider")
})

/**
 * Pointing from the edit screen (flow F6, the phone's half): the edit screen draws no page, so its
 * Point row sends the reader to the page with pointing armed; the page answers the element under the
 * finger, and the chat that asked comes back holding it as a chip it can send or take off.
 */
test(
  "the edit screen's + sheet sends the reader to the page to point",
  atWidth(390, async () => {
    serveCanvases({ version: 3 })
    await seedCanvasChat(CANVAS.id)
    await drawCanvas([`/canvas/${CANVAS.id}/edit`], async () => {
      await until(() => Boolean(composerField()), "the edit screen to draw")
      assert.ok(labelled("button", "Back to the page"), "its head leads with the page")
      await click(find('button[aria-label="Add context"]'))
      await until(
        () => Boolean(find('button[aria-label="Point at the page"]')),
        "the + sheet to offer Point",
      )
      await click(find('button[aria-label="Point at the page"]'))
      // The row is not a flip: the address is replaced by the page's pointing one, so the reader
      // lands on the page with pointing armed and no step of this screen's left behind.
      assert.equal(
        nav(),
        `REPLACE:/canvas/${CANVAS.id}?point=1`,
        "the press replaces this screen with the page's pointing address",
      )
      await until(() => Boolean(find("[data-point-banner]")), "the page, waiting for a tap")
      assert.ok(find("iframe[data-canvas-frame]"), "the page itself is drawn")
      assert.ok(
        missing('button[aria-label="Back to the page"]'),
        "and the edit screen's leading control went with the screen it belonged to",
      )
    })
  }),
)

/**
 * Pointing from a canvas that stands as its own app: the chat arms the page's pointing address, and
 * that address must keep the flag — otherwise the page comes back with the app's way out on it.
 */
test(
  "a canvas's own app points at its page and keeps standing",
  atWidth(390, async () => {
    serveCanvases({ version: 3 })
    await seedCanvasChat(CANVAS.id)
    await drawCanvas([`/canvas/${CANVAS.id}/edit?standalone=1`], async () => {
      await until(() => Boolean(composerField()), "the edit screen to draw")
      assert.ok(missing('button[aria-label="Back to the page"]'), "with no way back")
      await click(find('button[aria-label="Add context"]'))
      await until(
        () => Boolean(find('button[aria-label="Point at the page"]')),
        "the + sheet to offer Point",
      )
      await click(find('button[aria-label="Point at the page"]'))
      assert.equal(
        nav(),
        `REPLACE:/canvas/${CANVAS.id}?point=1&standalone=1`,
        "the page's pointing address keeps the flag that says it stands alone",
      )
      await until(() => Boolean(find("[data-point-banner]")), "the page, waiting for a tap")
      assert.ok(missing('[aria-label="Back to Canvas"]'), "and still no way back to the list")
      assert.ok(missing('[aria-label="Open conversations"]'), "and no drawer door either")
    })
  }),
)

test(
  "the page opened to point says so, and answers with the chat's address",
  atWidth(390, async () => {
    serveCanvases({ version: 3 })
    await seedCanvasChat(CANVAS.id)
    // Cancel is the reader changing their mind: the chat they came from, and nothing kept.
    await drawCanvas([`/canvas/${CANVAS.id}?point=1`], async () => {
      await until(() => Boolean(find("[data-point-banner]")), "the line the address asks for")
      assert.match(wordsOf(find("[data-point-banner]")), /Tap an element on the page/)
      const inside = find("iframe[data-canvas-frame]")!.contentWindow!
      // The page is armed through the chat's own listener, and an arm that went out before its
      // script ran is said again when the page says it is ready.
      const told: { type?: string; watch?: boolean }[] = []
      ;(inside as unknown as { postMessage: unknown }).postMessage = (data: {
        type?: string
        watch?: boolean
      }) => told.push(data)
      await saysReady(inside)
      await until(
        () => told.some((one) => one.type === POINT_MESSAGE && one.watch === true),
        "the page to be told a point is armed",
      )
      await click(find("[data-point-banner] button")!)
      await until(
        () => nav() === `REPLACE:/canvas/${CANVAS.id}/edit`,
        "Cancel to leave for the chat",
      )
      assert.equal(takePoint(CANVAS.id), undefined, "and to keep nothing")
      assert.ok(missing("[data-point-banner]"), "with no banner left on the chat")
    })
    // A tap on the page is the answer: the chat it was picked for is drawn again, in its place.
    await drawCanvas([`/canvas/${CANVAS.id}?point=1`], async () => {
      await until(() => Boolean(find("iframe[data-canvas-frame]")), "the page to draw")
      await taps(find("iframe[data-canvas-frame]")!.contentWindow!, "The total", "#total")
      await until(
        () => nav() === `REPLACE:/canvas/${CANVAS.id}/edit`,
        "the answered element to leave for the chat",
      )
    })
    // A wide screen has the chat beside the page, so the ask names no screen to go to: the address is
    // put back to the canvas's own, and an old link leaves no banner over the lane's page.
    await atWidth(1600, async () => {
      await drawCanvas([`/canvas/${CANVAS.id}?point=1`], async () => {
        await until(
          () => nav() === `REPLACE:/canvas/${CANVAS.id}`,
          "the ask dropped where it is moot",
        )
        assert.ok(missing("[data-point-banner]"), "with no banner over the page")
        assert.ok(composerField(), "and the chat beside it still the place to point from")
      })
    })()
  }),
)

test(
  "an element picked on the page is the edit screen's chip, which can be taken off",
  atWidth(390, async () => {
    serveCanvases({ version: 3 })
    await seedCanvasChat(CANVAS.id)
    await drawCanvas([`/canvas/${CANVAS.id}/edit`], async () => {
      await until(() => Boolean(composerField()), "the edit screen to draw")
      await click(find('button[aria-label="Add context"]'))
      await until(
        () => Boolean(find('button[aria-label="Point at the page"]')),
        "the + sheet to offer Point",
      )
      await click(find('button[aria-label="Point at the page"]'))
      await until(() => Boolean(find("[data-point-banner]")), "the page opened to point")
      await taps(find("iframe[data-canvas-frame]")!.contentWindow!, "The total", "#total")
      // Back on the edit screen the element is already the field's chip — the reader keeps typing
      // around it, and the send takes it, which is what the chip on the field is for.
      await until(() => Boolean(composerField()), "the edit screen, drawn again")
      await until(
        () => find("[data-draft-point]")?.textContent?.includes("The total") ?? false,
        "the picked element to be the field's chip",
      )
      assert.equal(
        find("[data-draft-point]")!.getAttribute("title"),
        "#total",
        "with the selector that finds it again",
      )
      assert.ok(
        find('button[aria-label="Send"]')?.hasAttribute("disabled") === false,
        "a message carrying only a point can be sent",
      )
      await click(find('button[aria-label="Remove the point on The total"]'))
      await settle()
      assert.ok(missing("[data-draft-point]"), "the chip's cross takes it off the field")
      assert.ok(
        find('button[aria-label="Send"]')?.hasAttribute("disabled"),
        "and an empty field with no point has nothing to send",
      )
    })
  }),
)

test(
  "a canvas with no page offers no Point at all",
  atWidth(390, async () => {
    // There is nothing to point at until a version is drawn, so the edit screen — the only screen a
    // phone draws of a canvas with no version — offers no row that could only lead to an empty page.
    serveCanvases({ version: 0, listed: [CANVAS.id] })
    await seedCanvasChat(CANVAS.id)
    try {
      await drawCanvas([`/canvas/${CANVAS.id}/edit`], async () => {
        await until(() => Boolean(composerField()), "the edit screen to draw")
        await click(find('button[aria-label="Add context"]'))
        await until(() => Boolean(findText("button", "Camera")), "the + sheet to draw")
        assert.ok(
          missing('button[aria-label="Point at the page"]'),
          "a canvas with no page offers no Point",
        )
      })
    } finally {
      // The store outlives a test: the rest of the file draws c1 at the version the host holds.
      serveCanvases({ version: 3 })
      await refreshCanvas(CANVAS.id)
    }
  }),
)

test(
  "a chip taken on arrival survives the dev double render",
  atWidth(390, async () => {
    // The app draws under StrictMode in development, where a state initialiser is called twice: React
    // keeps the first answer, and the hand-over is one trip — the second call finds nothing and is
    // thrown away. A composer that drew its field from the second call would arrive empty in
    // development and full in a build, which is exactly the kind of difference no test in this tier
    // would otherwise see.
    serveCanvases({ version: 3 })
    await seedCanvasChat(CANVAS.id)
    keepPoint(CANVAS.id, { label: "The total", selector: "#total" })
    await mount(
      <StrictMode>
        <MemoryRouter initialEntries={[`/canvas/${CANVAS.id}/edit`]}>
          <Routes>
            <Route path="/canvas/:id/edit" element={<CanvasEdit />} />
          </Routes>
        </MemoryRouter>
      </StrictMode>,
      async () => {
        await until(() => Boolean(composerField()), "the edit screen to draw")
        await until(
          () => Boolean(find("[data-draft-point]")),
          "the chip the chat arrived with, drawn once",
        )
        assert.match(find("[data-draft-point]")!.textContent ?? "", /The total/)
        assert.equal(takePoint(CANVAS.id), undefined, "and the hand-over is spent, not re-readable")
      },
    )
  }),
)

test(
  "a page asking for leaflet draws its script, its stylesheet and its markers",
  atWidth(390, async () => {
    // Leaflet is the one library a page is handed more than a source: its stylesheet names its
    // images relative to itself, which a srcdoc page resolves nowhere, and its default marker's
    // images are named by its JavaScript rather than by its CSS. So the page draws leaflet's
    // stylesheet in its head, the setup right after the source, and every marker image as a `data:`
    // URI — which is what `img-src data:` already allows.
    const page = PAGE.replace(
      "<title>Tip</title>",
      '<title>Tip</title>\n    <script data-canvas-lib="leaflet"></script>',
    ).replace("<h1>Tip</h1>", '<h1>Tip</h1>\n    <div id="map" style="height: 240px"></div>')
    serveCanvases({ version: 3, page })
    await seedCanvasChat(CANVAS.id)
    try {
      await mount(
        <MemoryRouter initialEntries={[`/canvas/${CANVAS.id}`]}>
          <Routes>
            <Route path="/canvas/:id" element={<CanvasView />} />
          </Routes>
        </MemoryRouter>,
        async () => {
          // The screen draws the page it holds first, and this host's page lands after: the ask is
          // answered in the document the read answered with, so that is the one read here.
          await until(
            () =>
              (document.querySelector("iframe[data-canvas-frame]")?.getAttribute("srcdoc") ?? "")
                .includes("window.L="),
            "the page whose ask is answered to draw",
          )
          const srcdoc =
            document.querySelector("iframe[data-canvas-frame]")!.getAttribute("srcdoc") ?? ""
          // The ask is answered where the page put it, with leaflet's own source…
          assert.match(srcdoc, /window\.L=/, "leaflet's source takes the ask's place")
          assert.equal(srcdoc.includes("data-canvas-lib"), false, "and no ask is left behind")
          // …its stylesheet hoisted into the head, with every image a data: URI…
          const head = srcdoc.slice(srcdoc.indexOf("<head"), srcdoc.indexOf("</head>"))
          assert.match(head, /\.leaflet-container\b/, "leaflet's stylesheet is in the head")
          assert.equal(
            (head.match(/url\("data:image\/png;base64,/g) ?? []).length,
            3,
            "the stylesheet's three images are data: URIs",
          )
          assert.equal(/url\(images\//.test(srcdoc), false, "no relative image URL survives")
          assert.ok(
            head.indexOf(".leaflet-container") > head.indexOf("color-scheme"),
            "after the theme and the compiled classes",
          )
          assert.ok(
            head.indexOf(".leaflet-container") < head.indexOf("<title>Tip</title>"),
            "and before anything the page wrote, so the page's own style still wins",
          )
          // …and the default marker pointed at data: URIs of the same kind, right after the source.
          const setup = srcdoc.indexOf("L.Icon.Default.mergeOptions")
          assert.ok(setup > 0, "the setup prelude is in the document")
          assert.match(
            srcdoc.slice(setup),
            /^L\.Icon\.Default\.mergeOptions\(\{iconUrl:"data:image\/png;base64,[^"]+",iconRetinaUrl:"data:image\/png;base64,[^"]+",shadowUrl:"data:image\/png;base64,[^"]+"\}\)/,
            "the default marker's icon, retina image and shadow are data: URIs",
          )
          const opens = srcdoc.lastIndexOf("</script><script>", setup)
          assert.ok(
            opens > srcdoc.indexOf("window.L="),
            "the setup's script opens where the source's ends",
          )
          assert.match(
            srcdoc.slice(opens + "</script><script>".length, setup),
            /^\/\*[^<]*$/,
            "and nothing but the setup's own words sits between the source and the call",
          )
        },
      )
    } finally {
      // The store outlives a test: the rest of the file draws c1 at the version the host holds.
      serveCanvases({ version: 3 })
      await refreshCanvas(CANVAS.id)
    }
  }),
)

test(
  "a cold open reads the canvas before it calls it gone",
  laptop(async () => {
    // The phone opens a canvas it has never drawn, from a notification: the device holds the chat
    // that names the canvas and no record of the canvas itself, and the bot's list — read by the
    // open's own sweep — comes back without it for this answer.
    const host: Host = { version: 3, listed: ["c2"] }
    serveCanvases(host)
    await seedCanvasChat("c1")
    await drawCanvas(["/canvas/c1"], async () => {
      await until(() => Boolean(find("[data-canvas-page]")), "the screen to open")
      // The bot holds the canvas, and its own read answers it: what is on the screen while that
      // read is out is the one state a reader can be told, and never that the canvas is gone.
      await until(
        () => Boolean(find("iframe[data-canvas-frame]")),
        "the canvas's own read to answer and its page to be drawn",
      )
      assert.ok(
        !text().includes("This canvas is gone"),
        "a canvas the bot holds is never called gone",
      )
    })
  }),
)

test(
  "a canvas nobody could be asked about is read, not said to be away",
  atWidth(390, async () => {
    // A phone opens a canvas from a notification with nothing answering: no list, no chat that names
    // a bot, and no copy. Nothing has been asked about this canvas, so nothing may say its bot isn't
    // answering — the one true thing the screen knows is that it is reading.
    serveCanvases({ version: 3, failAll: true })
    await seedCanvasChat()
    await drawCanvas(["/canvas/c11"], async () => {
      await until(() => /Loading…/.test(text()), "the loading sentence")
      assert.ok(
        !/Host unreachable|You're offline/.test(text()),
        "and never that its bot is away, since nothing was asked of it",
      )
      assert.ok(!/This canvas is gone/.test(text()), "nor that the canvas is gone")
    })
  }),
)
