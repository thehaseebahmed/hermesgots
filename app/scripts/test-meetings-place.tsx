import { openPlaceWriter } from "./place-writer-kit"
/**
 * Meetings with a real bot: the host's meetings on the home (in progress, every open to-do, then by
 * week), a meeting's page with its summary and topics, and only the controls the host offers: ticking
 * a to-do needs `meeting_todo_done`, asking needs `meetings_ask`.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"
import { act } from "react"

import { startOfDay } from "@/lib/days"
import { db, type Profile } from "@/lib/db"
import { BotHubScreen } from "@/screens/bot-hub"
import { click, find, installViewTransitions, mount, settle, until } from "./component-kit"

const T = Date.now()
// An hour ago, but never before today, so it lands in This week even early on a Monday.
const MADE = Math.max(T - 3_600_000, startOfDay(T))
const profile = (base: string): Profile => ({
  id: "p1",
  name: "Hermes",
  baseUrl: `https://${base}.invalid/v1`,
  apiKey: "own",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
})

const row = (more: Record<string, unknown>) => ({
  id: "m1",
  title: "Pricing review",
  project_id: "",
  kind: "audio",
  stage: "ready",
  parts: 3,
  parts_stored: 3,
  parts_done: 3,
  error: "",
  duration: 1800,
  created_at: MADE,
  updated_at: T - 3_000_000,
  done_items: [],
  audio: false,
  ...more,
})
const READY = row({})
const GOING = row({
  id: "m2",
  title: "Standup",
  stage: "transcribing",
  parts_done: 1,
  created_at: T - 600_000,
})
const DETAIL = {
  ...READY,
  transcript: [
    { at: 5, text: "Let's start with the price." },
    { at: 700, text: "The launch moves a week." },
  ],
  notes: {
    summary: "We kept the price and moved the launch a week.",
    key_points: [],
    decisions: [{ text: "Keep the price", cites: ["00:05"] }],
    action_items: [
      { text: "Email the partners", owner: "Sam", cites: ["11:40"] },
      { text: "Check the numbers", owner: "Owner not stated", cites: [] },
    ],
    open_questions: [],
    topics: [
      { title: "Price", start: 0, end: 600, summary: "Kept as it is" },
      { title: "Launch", start: 600, end: 1800, summary: "Moved a week" },
    ],
  },
  chat: [],
}

const main = () => find("main")?.textContent ?? ""
const button = (words: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === words) ?? null
const labelled = (label: string) => find(`button[aria-label="${label}"]`)

/** Answers a route its own way; undefined leaves it to the usual fake. */
type Answer = (path: string, init?: RequestInit) => Promise<Response> | Response | undefined

function host(features: string[], wrote: { url: string; body: unknown }[], answer?: Answer) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const at = url.indexOf("/api/plugins/gots")
    const path = at >= 0 ? url.slice(at + "/api/plugins/gots".length) : new URL(url).pathname
    const own = answer?.(path, init)
    if (own) {
      if (init?.method === "POST")
        wrote.push({ url: path, body: JSON.parse(String(init.body ?? "{}")) })
      return own
    }
    if (init?.method === "POST" || init?.method === "DELETE") {
      wrote.push({ url: path, body: JSON.parse(String(init?.body ?? "{}")) })
      return new Response(JSON.stringify({ meeting: DETAIL }))
    }
    if (path === "/info") return new Response(JSON.stringify({ features }))
    if (path === "/meetings")
      return new Response(JSON.stringify({ meetings: [READY, GOING], unavailable: "" }))
    if (path === "/meetings/m1") return new Response(JSON.stringify({ meeting: DETAIL }))
    if (path === "/meetings/m2") return new Response(JSON.stringify({ meeting: GOING }))
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
}

async function on(address: string, body: () => Promise<void>) {
  await mount(
    <MemoryRouter initialEntries={[address]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    body,
  )
}

async function withHost(
  base: string,
  features: string[],
  body: (wrote: { url: string; body: unknown }[]) => Promise<void>,
  answer?: Answer,
) {
  const wrote: { url: string; body: unknown }[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = host(features, wrote, answer)
  try {
    await db.profiles.bulkPut([profile(base)])
    await body(wrote)
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
    localStorage.clear()
  }
}

const settled = async () => {
  for (let i = 0; i < 4; i++) await settle()
}

test("Meetings draws what is on its way, every open to-do and the meetings by week", async () => {
  await withHost("home", ["meetings", "meeting_todo_done"], async (wrote) => {
    await on("/bot/p1/meetings", async () => {
      await settled()
      assert.match(main(), /2 to-dos from your meetings\./)
      const going = find('section[aria-label="In progress"]')?.textContent ?? ""
      assert.match(going, /Standup/)
      assert.match(going, /Transcribing · 2 of 3/)
      const todos = find('section[aria-label="To do from your meetings"]')?.textContent ?? ""
      assert.match(todos, /Email the partners/)
      assert.match(todos, /Check the numbers/)
      assert.match(find('section[aria-label="This week"]')?.textContent ?? "", /Pricing review/)
      await click(labelled("Mark done: Email the partners"))
      await settle()
      assert.deepEqual(wrote.at(-1), { url: "/meetings/m1/done", body: { item: 0, done: true } })
    })
  })
})

test("a host that can't keep a done mark shows no tick", async () => {
  await withHost("notick", ["meetings"], async () => {
    await on("/bot/p1/meetings", async () => {
      await settled()
      assert.match(main(), /Email the partners/)
      assert.equal(labelled("Mark done: Email the partners"), null)
    })
  })
})

test("a host without Meetings says to update its plugin", async () => {
  await withHost("none", [], async () => {
    await on("/bot/p1/meetings", async () => {
      await settled()
      assert.match(main(), /doesn’t have Meetings yet/)
      assert.equal(button("Record"), null)
    })
  })
})

test("Meetings starts Record, Upload and Ask from the bottom box", async () => {
  await withHost("startbox", ["meetings", "meetings_ask"], async () => {
    await on("/bot/p1/meetings", async () => {
      await settled()
      await openPlaceWriter()
      const radios = [
        ...document.querySelectorAll(
          '[role="radiogroup"][aria-label="What to start"] [role="radio"]',
        ),
      ]
      assert.deepEqual(
        radios.map((b) => b.textContent?.trim()),
        ["Record", "Upload", "Ask"],
      )
      const box = () =>
        [...document.querySelectorAll("textarea")].at(-1) as HTMLTextAreaElement | undefined
      const hidden = (el: Element | null) =>
        el?.parentElement?.getAttribute("aria-hidden") === "true"
      assert.equal(box()?.getAttribute("aria-label"), "Record a meeting")
      assert.equal(box()?.placeholder, "Hermes writes it up")
      assert.ok(labelled("Project: No project"))
      assert.equal(hidden(labelled("Project: No project")), false, "Record's target shows by default")
      assert.ok(labelled("Start recording"))
      assert.equal(labelled("Start recording")?.textContent?.trim(), "", "the record button is the dot alone")

      await click(radios[1])
      await settle()
      assert.equal(radios[0].getAttribute("aria-hidden"), "true")
      assert.equal(radios[2].getAttribute("aria-hidden"), "true")
      assert.equal(box()?.getAttribute("aria-label"), "Upload a meeting")
      assert.equal(box()?.placeholder, "A recording or a transcript")
      assert.ok(button("Choose"))
      assert.equal(hidden(labelled("Project: No project")), false)

      await click(radios[1])
      await settle()
      assert.equal(radios[0].getAttribute("aria-checked"), "true")
      assert.equal(radios[0].getAttribute("aria-hidden"), null)
      assert.equal(radios[2].getAttribute("aria-hidden"), null)
      assert.equal(box()?.getAttribute("aria-label"), "Record a meeting")

      await click(radios[2])
      await settle()
      assert.equal(box()?.getAttribute("aria-label"), "Ask about this meeting")
      assert.equal(box()?.placeholder, "Ask about this meeting")
      assert.ok(labelled("Meeting: Pricing review"))
      assert.equal(hidden(labelled("Meeting: Pricing review")), false)
      assert.equal(
        (find('form button[type="submit"]') as HTMLButtonElement | null)?.disabled,
        true,
        "Ask stands in the box, muted until there are words",
      )

      await click(radios[2])
      await settle()
      assert.equal(radios[0].getAttribute("aria-checked"), "true", "Ask backs out to Record")
      assert.equal(box()?.getAttribute("aria-label"), "Record a meeting")
    })
  })
})

test("Meetings Ask sends to the picked meeting", async () => {
  await withHost(
    "askmeet",
    ["meetings", "meetings_ask"],
    async (wrote) => {
      await on("/bot/p1/meetings", async () => {
        await settled()
        await openPlaceWriter()
        const radios = [
          ...document.querySelectorAll(
            '[role="radiogroup"][aria-label="What to start"] [role="radio"]',
          ),
        ]
        assert.equal(radios.length, 3, "the start row is drawn")
        await click(radios[2])
        await settle()
        const target = labelled("Meeting: Pricing review")
        assert.ok(
          target,
          `the meeting chip shows the first written-up meeting: ${[
            ...document.querySelectorAll('button[aria-label^="Meeting:"]'),
          ].map((b) => b.getAttribute("aria-label"))}`,
        )
        await click(target)
        await settle()
        assert.ok(find('[role="radiogroup"][aria-label="Meeting"]'), "the meeting picker opens")
        const pick = [...document.querySelectorAll('[role="radio"]')].find(
          (b) => b.textContent?.includes("Design crit") ?? false,
        )
        assert.ok(pick, "the picker lists Design crit")
        await click(pick)
        await settle()
        assert.ok(labelled("Meeting: Design crit"), "the chip names the picked meeting")
        const box = find('textarea[aria-label="Ask about this meeting"]')
        if (!(box instanceof HTMLTextAreaElement)) assert.fail("the ask box is on screen")
        await act(async () => {
          const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
          set?.call(box, "What did we decide?")
          box.dispatchEvent(new Event("input", { bubbles: true }))
        })
        await settle()
        const submit = find('form button[type="submit"]')
        assert.ok(submit, "the Ask button shows once there are words")
        await click(submit)
        await settled()
        assert.deepEqual(wrote.at(-1), {
          url: "/meetings/m3/ask",
          body: { question: "What did we decide?" },
        })
      })
    },
    (path, init) => {
      const other = row({ id: "m3", title: "Design crit" })
      if (path === "/meetings" && init?.method !== "POST")
        return new Response(
          JSON.stringify({ meetings: [READY, other, GOING], unavailable: "" }),
        )
      if (path === "/meetings/m3") return new Response(JSON.stringify({ meeting: other }))
      return undefined
    },
  )
})

test("a host that can't transcribe fades Record and says why", async () => {
  await withHost(
    "canthear",
    ["meetings"],
    async () => {
      await on("/bot/p1/meetings", async () => {
        await settled()
        await openPlaceWriter()
        const rowButton = [
          ...document.querySelectorAll(
            '[role="radiogroup"][aria-label="What to start"] [role="radio"]',
          ),
        ][0]
        assert.equal(rowButton?.getAttribute("aria-disabled"), "true")
        assert.equal(labelled("Start recording")?.getAttribute("aria-disabled"), "true")
        const box = find('[data-slot="composer-box"]')
        assert.match(
          box?.textContent ?? "",
          /Hermes can’t transcribe audio\. Upload a transcript instead\./,
          "the error stands inside the composer box, not above it",
        )
        assert.ok(box?.querySelector('[role="alert"]'), "marked as an alert inside the box")
      })
    },
    (path, init) =>
      path === "/meetings" && init?.method !== "POST"
        ? new Response(
            JSON.stringify({
              meetings: [READY, GOING],
              unavailable: "the host has no speech model",
            }),
          )
        : undefined,
  )
})

test("a meeting's page leads with its summary, and asks about it", async () => {
  await withHost("page", ["meetings", "meetings_ask"], async (wrote) => {
    await on("/bot/p1/meetings/m1", async () => {
      await settled()
      assert.match(
        find('section[aria-label="Summary"]')?.textContent ?? "",
        /kept the price and moved the launch/,
      )
      const topics = find('section[aria-label="Topics"]')?.textContent ?? ""
      assert.match(topics, /Price.*Launch/)
      await click(button("What did we decide?"))
      await settle()
      assert.deepEqual(wrote.at(-1), {
        url: "/meetings/m1/ask",
        body: { question: "What did we decide?" },
      })
    })
  })
})

test("a meeting header's coin opens the bot profile with the face morph", async () => {
  const vt = installViewTransitions()
  try {
    await withHost("coin", ["meetings"], async () => {
      for (const path of ["/bot/p1/meetings/m1", "/bot/p1/meetings/m2"]) {
        await on(path, async () => {
          await settled()
          const coin = find('button[aria-label="Hermes’s profile"]')
          assert.ok(coin, `${path}: the meeting header's coin is a profile button`)
          assert.ok(coin.querySelector("[data-bot-face]"), `${path}: the coin is the face morph source`)
          await click(coin)
          await settle()
          assert.ok(find('[aria-label="Profile sections"]'), `${path}: the profile opens`)
          assert.equal(document.documentElement.dataset.morph, "face", `${path}: the move is a face morph`)
          assert.equal(document.documentElement.dataset.morphDir, "forward", `${path}: forward opens it`)
          await vt.endAll()
          assert.equal(document.documentElement.dataset.morph, undefined, `${path}: the flag clears`)
        })
      }
    })
  } finally {
    vt.restore()
  }
})

test("a meeting whose notes couldn't be read says so instead of staying on the skeleton", async () => {
  await withHost(
    "readfail",
    ["meetings"],
    async () => {
      await on("/bot/p1/meetings/m1", async () => {
        await settled()
        assert.match(main(), /Couldn’t read this meeting from/)
        assert.ok(button("Try again"), "it offers a retry")
        assert.equal(main().includes("Reading the notes…"), false, "the skeleton is gone")
        assert.equal(find('[data-skeleton="rows"]'), null, "no loading blocks remain")
      })
    },
    (path) => (path === "/meetings/m1" ? new Response("{}", { status: 500 }) : undefined),
  )
})

test("a meeting whose host returned no notes says so instead of staying on the skeleton", async () => {
  await withHost(
    "nonotes",
    ["meetings"],
    async () => {
      await on("/bot/p1/meetings/m1", async () => {
        await settled()
        assert.match(main(), /No notes were written for this meeting\./)
        assert.equal(main().includes("Reading the notes…"), false, "the skeleton is gone")
        assert.equal(find('[data-skeleton="rows"]'), null, "no loading blocks remain")
        assert.equal(find('section[aria-label="Summary"]'), null, "there is no summary card")
      })
    },
    (path) =>
      path === "/meetings/m1"
        ? new Response(JSON.stringify({ meeting: { ...DETAIL, notes: null } }))
        : undefined,
  )
})

const refused = () =>
  new Response(JSON.stringify({ error: "Host refused: no done mark" }), { status: 500 })

test("a Done the host refuses brings the to-do back", async () => {
  await withHost(
    "refuse",
    ["meetings", "meeting_todo_done"],
    async () => {
      await on("/bot/p1/meetings", async () => {
        await settled()
        await click(labelled("Mark done: Email the partners"))
        await settled()
        assert.ok(labelled("Mark done: Email the partners"), "the to-do is back")
      })
    },
    (path) => (path === "/meetings/m1/done" ? refused() : undefined),
  )
})

test("a second Done pressed while the first is on its way still goes", async () => {
  let release = () => {}
  const first = new Promise<Response>((done) => {
    release = () => done(new Response(JSON.stringify({ meeting: DETAIL })))
  })
  let sent = 0
  await withHost(
    "queue",
    ["meetings", "meeting_todo_done"],
    async (wrote) => {
      await on("/bot/p1/meetings", async () => {
        await settled()
        await click(labelled("Mark done: Email the partners"))
        await click(labelled("Mark done: Check the numbers"))
        await settle()
        release()
        await settled()
        const done = wrote.filter((w) => w.url === "/meetings/m1/done").map((w) => w.body)
        assert.deepEqual(done, [
          { item: 0, done: true },
          { item: 1, done: true },
        ])
      })
    },
    (path) => (path === "/meetings/m1/done" && sent++ === 0 ? first : undefined),
  )
})

test("a meeting's page says so when the host can't list meetings", async () => {
  await withHost(
    "lost",
    ["meetings"],
    async () => {
      await on("/bot/p1/meetings/m1", async () => {
        await settled()
        assert.match(main(), /Couldn’t reach .*, so this meeting can’t open/)
        assert.ok(button("Back to Main chat"))
      })
    },
    (path) => (path === "/meetings" ? new Response("{}", { status: 500 }) : undefined),
  )
})

test("an unsent recording isn't called all written up", async () => {
  await db.meetingChunks.put({
    recordingId: "r1",
    index: 0,
    blob: new Blob(["voice"], { type: "audio/webm" }),
  })
  await db.meetingRecordings.put({
    id: "r1",
    profileId: "p1",
    type: "audio/webm",
    ms: 60_000,
    startedAt: T - 600_000,
    at: T - 540_000,
  })
  try {
    await withHost(
      "unsent",
      ["meetings"],
      async () => {
        await on("/bot/p1/meetings", async () => {
          await settled()
          assert.doesNotMatch(main(), /All written up/)
          assert.match(main(), /1 recording not sent\./)
          assert.doesNotMatch(main(), /Record or upload a meeting to get a summary/)
        })
      },
      (path) =>
        path === "/meetings"
          ? new Response(JSON.stringify({ meetings: [], unavailable: "" }))
          : undefined,
    )
  } finally {
    await db.meetingRecordings.clear()
    await db.meetingChunks.clear()
  }
})

test("leaving Meetings mid-recording closes the microphone and keeps what was heard", async () => {
  const realMedia = Object.getOwnPropertyDescriptor(navigator, "mediaDevices")
  const realRecorder = (globalThis as { MediaRecorder?: unknown }).MediaRecorder
  let stopped = 0
  let opened = 0
  class FakeRecorder {
    static isTypeSupported = (type: string) => type === "audio/webm"
    state = "inactive"
    mimeType = "audio/webm"
    private heard: Record<string, ((event: { data: Blob }) => void)[]> = {}
    start() {
      this.state = "recording"
    }
    stop() {
      this.state = "inactive"
      for (const one of this.heard.dataavailable ?? [])
        one({ data: new Blob(["voice"], { type: "audio/webm" }) })
      for (const one of this.heard.stop ?? []) one({ data: new Blob() })
    }
    addEventListener(type: string, listener: (event: { data: Blob }) => void) {
      ;(this.heard[type] ??= []).push(listener)
    }
  }
  const track = { stop: () => void stopped++, addEventListener() {} }
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: async () => {
        opened++
        return { getTracks: () => [track], getAudioTracks: () => [track] }
      },
    },
  })
  ;(globalThis as { MediaRecorder?: unknown }).MediaRecorder = FakeRecorder
  try {
    await withHost("leave", ["meetings"], async () => {
      await on("/bot/p1/meetings", async () => {
        await settled()
        // The resting row's Record carries its intent: the start page opens and records there.
        await until(() => Boolean(find("[data-place-launcher]")), "the resting row")
        assert.equal(opened, 0, "the row itself records nothing")
        await click(find('[data-place-launcher] button[aria-label="Start recording"]'))
        await until(() => opened === 1, "the start page's full box starts the recording")
        await settled()
        assert.ok(find("[data-start-coin]"), "it records on the start page")
        assert.equal(find('[role="dialog"][aria-label="Recording a meeting"]'), null)
        assert.ok(labelled("Stop recording"), "the box shows Stop while recording")
        assert.match(document.body.textContent ?? "", /Recording 00:00/)
        assert.ok(find('[role="radiogroup"][aria-label="What to start"]'), "the row stays")
        await click(find('button[aria-label="Back to Meetings"]'))
        await settled()
        assert.ok(labelled("Stop recording"), "back on the list, the meeting still records")
        const chat = [...document.querySelectorAll('nav[aria-label="Places"] button')].find(
          (b) => b.getAttribute("aria-label") === "Chat" || b.textContent?.trim() === "Chat",
        )
        assert.ok(chat, "a way to another place")
        await click(chat)
        await settled()
        assert.equal(stopped, 1, "the microphone is closed")
        assert.equal(await db.meetingRecordings.count(), 1, "what was heard stays on the device")
      })
    })
  } finally {
    if (realMedia) Object.defineProperty(navigator, "mediaDevices", realMedia)
    else delete (navigator as { mediaDevices?: unknown }).mediaDevices
    ;(globalThis as { MediaRecorder?: unknown }).MediaRecorder = realRecorder
    await db.meetingRecordings.clear()
    await db.meetingChunks.clear()
  }
})

test("a saved recording's sound reads back in the order it was heard", async () => {
  const { savedRecordingFile, forgetRecording } = await import("@/lib/meeting-recorder")
  await db.meetingChunks.bulkPut([
    { recordingId: "r2", index: 1, blob: new Blob(["heard second"]) },
    { recordingId: "r2", index: 0, blob: new Blob(["heard first, "]) },
  ])
  const row = { id: "r2", profileId: "p1", type: "audio/webm", ms: 1, startedAt: T, at: T }
  await db.meetingRecordings.put(row)
  try {
    const file = await savedRecordingFile(row)
    assert.equal(await file.text(), "heard first, heard second")
    await forgetRecording("r2")
    assert.equal(await db.meetingChunks.count(), 0, "its sound goes with it")
  } finally {
    await db.meetingRecordings.clear()
    await db.meetingChunks.clear()
  }
})
