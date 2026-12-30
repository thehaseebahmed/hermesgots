/**
 * A reply types its text out word by word, and anything drawn after that text — a call's row, a
 * thought row, a gallery of images — waits until the words before it have finished typing, then takes
 * its place. Nothing appears under moving text, so nothing moves once it is drawn: a card that
 * arrived while the paragraph above it was still typing would be pushed down frame after frame,
 * which is the jitter a reader reported.
 *
 * The frames are the test's own: `requestAnimationFrame` is held here and pumped by hand, so what is
 * drawn on the frame a card arrives is read before any typing has run.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useEffect, useState, type ReactNode } from "react"

import { MessageItem } from "@/components/chat/message-item"
import type { Message, ToolEvent } from "@/lib/db"
import { TypingAnimationProvider } from "@/lib/typing-animation-provider"
import { json, missing, mount, seedSettings } from "./component-kit.tsx"

const BEFORE = "I read the parser first, then its blocks and the rows they are placed in. "
const AFTER = "Its blocks are what matter, and the words after a call are the ones that type."
const REPLY = BEFORE + AFTER
const GALLERY = "MEDIA:/var/log/disk-usage.png"

const call: ToolEvent = {
  toolCallId: "call-1",
  tool: "terminal",
  label: "ls",
  status: "completed",
  startedAt: 2,
  contentOffset: BEFORE.length,
}

function reply(patch: Partial<Message> = {}): Message {
  return {
    id: "reply-1",
    conversationId: "chat-1",
    role: "assistant",
    content: "",
    status: "streaming",
    createdAt: 2,
    ...patch,
  }
}

/** The words a run writes into the reply: the test puts them there, a frame at a time. */
let say: (message: Message) => void = () => {}

/** The reply as a streamed turn leaves it: empty first, then whatever the run has written. */
function Reply() {
  const [message, setMessage] = useState(reply())
  useEffect(() => {
    say = setMessage
  }, [])
  return <MessageItem message={message} />
}

/** The reply's parts as the screen draws them, in the order they stand, by what they say. */
function drawn(): { kind: string; text: string }[] {
  return [
    ...document.querySelectorAll(
      "[data-slot=markdown],[data-slot=tool-group],[data-slot=thinking-line]",
    ),
  ].map((part) => ({
    kind: part.getAttribute("data-slot") ?? "",
    text: (part.textContent ?? "").trim(),
  }))
}

const markdown = () => drawn().filter((part) => part.kind === "markdown")
const kinds = () => drawn().map((part) => part.kind)
const GALLERY_MARK = "[aria-label=Gallery]"
/** A progress reminder's row, and a steer's bubble: the two cards that used to ride the typing. */
const REMINDER = "[data-slot=progress-reminder]"
const STEER = "[data-slot=message][data-align=end]"

/** Frames the page has asked for and the test has not run yet. */
let pending: FrameRequestCallback[] = []
let clock = 1_000

/** Runs the frames the page has queued, each a frame's length after the one before it. */
async function pump(count = 1) {
  for (let step = 0; step < count; step += 1) {
    const waiting = pending
    pending = []
    clock += 34
    await act(async () => {
      for (const frame of waiting) frame(clock)
    })
  }
}

/** Runs frames until `done`, or gives up. */
async function pumpUntil(done: () => boolean, cap = 400) {
  for (let frame = 0; frame < cap; frame += 1) {
    if (done()) return
    await pump(1)
  }
}

/** Writes `message` into the reply, as a run's next words. */
const write = (message: Message) => act(async () => say(message))

async function draw(
  body: () => Promise<void>,
  /** Whatever the case wants around the reply: a provider of its own, for a switch it seeds. */
  around?: (reply: ReactNode) => ReactNode,
) {
  const frame = globalThis.requestAnimationFrame
  const cancel = globalThis.cancelAnimationFrame
  globalThis.requestAnimationFrame = (callback) => pending.push(callback)
  globalThis.cancelAnimationFrame = () => {}
  try {
    await mount(around ? around(<Reply />) : <Reply />, body)
  } finally {
    globalThis.requestAnimationFrame = frame
    globalThis.cancelAnimationFrame = cancel
    pending = []
  }
}

test("the words type out, and the card they lead into takes its place once they are done", async () => {
  await draw(async () => {
    // The reply arrives as a streamed turn does: its words, and the call they led into.
    await write(reply({ content: REPLY, tools: [call] }))

    assert.deepEqual(kinds(), [], "nothing is drawn before a frame has run")
    await pump(1)
    assert.deepEqual(kinds(), ["markdown"], "the words type, and the call waits for them")
    assert.ok(
      (markdown()[0]?.text ?? "").length < BEFORE.trim().length,
      "and the paragraph is not cut short for it",
    )

    await pumpUntil(() => kinds().includes("tool-group"))

    assert.deepEqual(
      kinds().slice(0, 2),
      ["markdown", "tool-group"],
      "the call takes its place once they are done",
    )
    assert.equal(markdown()[0]?.text, BEFORE.trim(), "under the whole paragraph, not part of it")

    await pump(1)
    const typed = markdown()[1]?.text ?? ""
    assert.ok(
      typed.length > 0 && typed.length < AFTER.trim().length,
      `and the words after the call type out under it (drawn "${typed}")`,
    )
  })
})

test("a gallery waits for its own words too", async () => {
  globalThis.fetch = (async () => json({})) as typeof fetch
  await draw(async () => {
    await write(reply({ content: `${BEFORE}${GALLERY}\n\n${AFTER}` }))

    await pump(1)
    assert.ok(missing(GALLERY_MARK), "the gallery is not drawn under words still typing")

    await pumpUntil(() => !missing(GALLERY_MARK))

    assert.ok(!missing(GALLERY_MARK), "it takes its place once the words before it are done")
    assert.equal(markdown()[0]?.text, BEFORE.trim(), "under the whole paragraph, not part of it")
  })
})

test("a thought waits with the call it led into, and its row takes its place once they are done", async () => {
  await draw(async () => {
    // ADR 0202: a reply's thinking reads in the work row that holds the call it led into, so the row
    // and the words wait on each other the same way a call's row does.
    await write(
      reply({
        content: REPLY,
        tools: [call],
        reasoningRuns: [{ text: "Read parse.ts first.", afterToolId: "call-1" }],
      }),
    )

    await pump(1)
    assert.deepEqual(
      kinds(),
      ["markdown"],
      "no work row is drawn under words still typing — not even one holding only the thought",
    )

    await pumpUntil(() => kinds().includes("tool-group"))
    assert.deepEqual(
      kinds().slice(0, 2),
      ["markdown", "tool-group"],
      "the row takes its place once the words are done, the thought inside it",
    )
  })
})

test("a thought whose call the reply never draws still takes its place", async () => {
  await draw(async () => {
    // The call this stretch followed is one the reply draws no row for — a question shown as a form,
    // or a call a compaction took. The rule's own fallback puts the row at the top.
    await write(
      reply({
        content: REPLY,
        reasoningRuns: [{ text: "Read parse.ts first.", afterToolId: "gone" }],
      }),
    )

    await pump(1)
    assert.deepEqual(
      kinds().slice(0, 2),
      ["tool-group", "markdown"],
      "the row is drawn, above the words, rather than dropped",
    )
  })
})

test("a reminder filed past the typing waits for it", async () => {
  await seedSettings({ developer: true, showProgressReminders: true })
  await draw(async () => {
    await write(
      reply({
        content: REPLY,
        reminders: [
          { note: "Stopped reading the log", contentOffset: BEFORE.length, toolsBefore: 0 },
        ],
      }),
    )
    // The device's switch is read once the reply holds a note; let that read land.
    await act(async () => {})

    await pump(1)
    assert.ok(missing(REMINDER), "the note is not drawn under words still typing")

    await pumpUntil(() => !missing(REMINDER))
    assert.ok(!missing(REMINDER), "it takes its place once the words before it are done")
  })
})

test("a steer waits for the words before it", async () => {
  await draw(async () => {
    await write(
      reply({
        content: REPLY,
        steers: [{ id: "steer-1", text: "hold on a moment", at: 3, contentOffset: BEFORE.length }],
      }),
    )

    await pump(1)
    assert.ok(missing(STEER), "the steer is not drawn under words still typing")

    await pumpUntil(() => !missing(STEER))
    assert.ok(!missing(STEER), "it takes its place once the words before it are done")
  })
})

test("a reply with no card types all of its text", async () => {
  await draw(async () => {
    await write(reply({ content: REPLY }))

    assert.equal(
      (markdown()[0]?.text ?? "").length,
      0,
      "no frame has run, so nothing of the newly written text stands yet",
    )

    await pump(1)
    const typed = markdown()[0]?.text ?? ""
    assert.ok(
      typed.length > 0 && typed.length < REPLY.trim().length,
      `the reply types out (drawn "${typed}")`,
    )

    await pump(240)
    assert.equal(markdown()[0]?.text, REPLY.trim(), "and reaches the end of what was written")
  })
})

test("a long paragraph types out in about a second and a half, so a card never waits long", async () => {
  await draw(async () => {
    const long = Array.from({ length: 600 }, (_, at) => `word${at}`).join(" ")
    await write(reply({ content: long }))

    await pump(45)
    assert.equal(markdown()[0]?.text, long, "the whole paragraph is typed within 45 frames")
  })
})

/**
 * Developer Settings' **Typing animation** switch, off (ADR 0262): the whole reply stands on the render
 * it arrives, and what it leads into takes its place in that same render — so the pacing that holds a
 * card back is not there to hold anything. Last in the file, because it seeds the switch and the cases
 * above it read the app as it ships.
 */
test("with the typing switch off, the words stand whole the frame they arrive", async () => {
  await seedSettings({ typingAnimation: false })
  await draw(
    async () => {
      await write(reply({ content: REPLY, tools: [call] }))
      // The switch is read from the settings row, so it answers a beat after the reply mounts.
      await act(async () => {})

      assert.deepEqual(
        kinds(),
        ["markdown", "tool-group", "markdown"],
        "the whole reply stands on the render it arrived, with no frame run at all",
      )
      assert.equal(markdown()[0]?.text, BEFORE.trim(), "its first paragraph whole")
      assert.equal(
        markdown()[1]?.text,
        AFTER.trim(),
        "and the words after the call, which the pacing would still be typing",
      )
    },
    (one) => <TypingAnimationProvider>{one}</TypingAnimationProvider>,
  )
  // Back to the state every other case here expects: this device ships with the typing on.
  await seedSettings({})
})
