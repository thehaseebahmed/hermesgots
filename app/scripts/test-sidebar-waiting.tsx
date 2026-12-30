/**
 * What the sidebar's Waiting for input section lists: every session that waits on the user, whatever
 * kind it is — a project's session, a plain chat, a canvas's chat — read from the one shared poll of
 * every bot's `runs/live`. The section is the one place a reader looks for what needs them, so a
 * session it leaves out is a session nobody answers.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { ConversationList } from "@/components/conversation-list"
import { ChatPage } from "@/routes/chat"
import { chatOnScreen, connectionKey, noteChange } from "@/lib/live"
import { db } from "@/lib/db"
import { readLiveRuns } from "@/lib/waiting"
import { acknowledgeRead } from "@/lib/read-state"

import {
  Path,
  botProfile,
  find,
  json,
  missing,
  mount,
  seedSettings,
  settle,
  until,
  wordsOf,
} from "./component-kit.tsx"

const bot = botProfile("bot-main", { id: "bot-1", name: "Mainly" })

/** A host whose `runs/live` answers what the test hands it, changeable while the app is open. */
function serveLive(answer: () => Record<string, unknown>) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    if (url.pathname.endsWith("/info")) return json({ version: "0.114.0", features: ["canvas"] })
    if (url.pathname.endsWith("/plugins/gots/runs/live")) return json(answer())
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch
}

async function seed() {
  await seedSettings({ activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.conversations.clear()
}

/** A conversation of the bot's, of any kind, whose Hermes session waits. */
async function seedSession(
  id: string,
  hermesSessionId: string,
  title: string,
  extra: Record<string, unknown> = {},
) {
  await db.conversations.put({
    id,
    profileId: bot.id,
    title,
    hermesSessionId,
    createdAt: 3,
    updatedAt: 4,
    // A seeded chat's run has stopped as of its last moment, which is what its dot is dated by
    // (ADR 0267).
    newsAt: 4,
    changedAt: 3,
    ...extra,
  })
}

const sidebar = () => (
  <MemoryRouter initialEntries={["/"]}>
    <Path />
    <ConversationList />
  </MemoryRouter>
)

const waitingNav = () => find('nav[aria-labelledby="waiting-heading"]')
/** The Chat row's news dot: the sidebar's own read of a chat's unread state. */
const chatRow = () => find('a[href="/chat"]')
const chatDot = () => find('a[href="/chat"] [data-unread]')

test("a project session that waits on a question is listed in Waiting for input", async () => {
  await seed()
  serveLive(() => ({ waiting: { "gots-waiting-project": { kind: "question", count: 1 } } }))
  await seedSession("waiting-project", "gots-waiting-project", "A project session that waits", {
    projectId: "a-project",
  })
  await mount(sidebar(), async () => {
    await until(async () => Boolean(waitingNav()?.querySelector("a")), "the waiting row")
    assert.match(wordsOf(waitingNav()), /A project session that waits/)
  })
})

test("a waiting row wears the mark a Code row does, and none of its extras", async () => {
  await seed()
  serveLive(() => ({ waiting: { "gots-marked": { kind: "question", count: 1 } } }))
  await seedSession("waiting-marked", "gots-marked", "A session that waits")
  await mount(sidebar(), async () => {
    await until(async () => Boolean(waitingNav()?.querySelector("a")), "the waiting row")
    const row = waitingNav()!.querySelector("a")!
    // The row's leading mark is the app's row mark — the 40px disc a Code row wears, holding the
    // glyph of what the row is doing: here, the question the session waits on.
    const mark = row.querySelector('[data-slot="row-mark"]')
    assert.ok(mark, "the row draws the shared row mark")
    assert.ok(
      mark!.querySelector("svg.lucide-message-circle-question-mark"),
      "with the reason's own glyph in its disc",
    )
    // A Code row's extras stay with Code: this is not a session's row, so it is two lines — the title
    // and the reason — and nothing after them, with no pin and no bot's face on the corner.
    const lines = row.querySelector('[data-slot="row-mark"]')?.nextElementSibling
    assert.equal(lines?.children.length, 2, "the title and the reason, and nothing after them")
    assert.equal(row.querySelector('svg.lucide-pin'), null, "nor a pin")
    assert.equal(
      row.querySelector('[data-slot="row-mark"] span.absolute [role="img"]'),
      null,
      "and no bot's face on the corner",
    )
  })
})

test("a side chat that waits on an approval is listed in Waiting for input", async () => {
  await seed()
  serveLive(() => ({
    waiting: { "gots-waiting-chat": { kind: "approval", command: "rm -rf build" } },
  }))
  await seedSession("waiting-chat", "gots-waiting-chat", "A chat that waits")
  await mount(sidebar(), async () => {
    await until(async () => Boolean(waitingNav()), "the waiting section")
    assert.match(wordsOf(waitingNav()), /A chat that waits/, "the chat is where the reader looks")
  })
})

test("a canvas chat that waits on a question is listed in Waiting for input", async () => {
  await seed()
  serveLive(() => ({ waiting: { "gots-waiting-canvas": { kind: "question", count: 2 } } }))
  await seedSession("waiting-canvas", "gots-waiting-canvas", "A canvas chat that waits", {
    canvasId: "p1",
  })
  await mount(sidebar(), async () => {
    await until(async () => Boolean(waitingNav()), "the waiting section")
    assert.match(wordsOf(waitingNav()), /A canvas chat that waits/, "the canvas chat is listed")
  })
})

test("a side chat that starts waiting while the app is open is listed, with no notification", async () => {
  await seed()
  let waiting: Record<string, unknown> = {}
  serveLive(() => ({ waiting }))
  await seedSession("waiting-live", "gots-waiting-live", "A chat that starts waiting")
  await mount(sidebar(), async () => {
    assert.ok(
      missing('nav[aria-labelledby="waiting-heading"]'),
      "nothing waits yet, so the section is not drawn",
    )
    // The host's run begins holding a question, and the events stream says runs changed: the app is
    // open, so no push reaches this device — the poll's own answer is what the sidebar reads.
    waiting = { "gots-waiting-live": { kind: "question", count: 1 } }
    await act(async () => noteChange(connectionKey(bot), "runs"))
    await until(async () => Boolean(waitingNav()?.querySelector("a")), "the waiting row")
    assert.match(wordsOf(waitingNav()), /A chat that starts waiting/)
  })
})

test("a session that starts waiting as another stops is listed, with no notification", async () => {
  await seed()
  let waiting: Record<string, unknown> = {
    "gots-waiting-a": { kind: "question", count: 1 },
  }
  serveLive(() => ({ waiting }))
  await seedSession("waiting-a", "gots-waiting-a", "The session that stops waiting", {
    projectId: "a-project",
  })
  await seedSession("waiting-b", "gots-waiting-b", "The session that starts waiting", {
    projectId: "a-project",
  })
  await mount(sidebar(), async () => {
    await until(async () => Boolean(waitingNav()?.querySelector("a")), "the first waiting row")
    assert.match(wordsOf(waitingNav()), /The session that stops waiting/)
    // One session is answered and another's run starts waiting, all while the app is open: the
    // section follows the poll's answer, not the rows it happened to read the first time.
    waiting = { "gots-waiting-b": { kind: "approval", command: "rm -rf build" } }
    await act(async () => noteChange(connectionKey(bot), "runs"))
    await until(
      async () => wordsOf(waitingNav()).includes("The session that starts waiting"),
      "the new waiting row",
    )
    assert.ok(
      !wordsOf(waitingNav()).includes("The session that stops waiting"),
      "the answered session is gone",
    )
  })
})

test("a run that ends while the app is open dots the Chat row", async () => {
  await seed()
  // This device has read the chat as of its last turn, so its row starts clear.
  acknowledgeRead("chat-run", 4)
  let live: Record<string, unknown> = {
    sessions: { "gots-run-1": "running" },
    run_ids: { "gots-run-1": "run-1" },
  }
  serveLive(() => live)
  await seedSession("chat-run", "gots-run-1", "A chat whose run ends")
  await mount(sidebar(), async () => {
    await until(async () => Boolean(chatRow()), "the Chat row")
    assert.ok(missing("[data-unread]"), "nothing new yet: the run is still in flight")
    // The run ends on the host and the stream says runs changed. A session leaving the run map is not
    // an end (a host's gap looks the same), so the host answers the moment it ended, and the Chat
    // row's own unread mark is what says the run is done (ADR 0220).
    live = { sessions: {}, run_ids: {}, ended: { "gots-run-1": Date.now() } }
    await act(async () => noteChange(connectionKey(bot), "runs"))
    await until(async () => Boolean(chatDot()), "the Chat row's unread dot")
    const row = await db.conversations.get("chat-run")
    assert.equal(row!.changedAt, 3, "the write stays on this device: sync carries no record of it")
  })
})

test("a project session's run that ends leaves the Chat row to Code's list (ADR 0110)", async () => {
  await seed()
  acknowledgeRead("session-run", 4)
  let live: Record<string, unknown> = {
    sessions: { "gots-run-2": "running" },
    run_ids: { "gots-run-2": "run-2" },
  }
  serveLive(() => live)
  await seedSession("session-run", "gots-run-2", "A session whose run ends", {
    projectId: "a-project",
  })
  await mount(sidebar(), async () => {
    await until(async () => Boolean(chatRow()), "the Chat row")
    live = { sessions: {}, run_ids: {}, ended: { "gots-run-2": Date.now() } }
    await act(async () => noteChange(connectionKey(bot), "runs"))
    // A session is no chat of the Chat list: its news is Code's row's, which reads the same clock
    // this move writes. Dotting the Chat row for it would send the reader to a list that cannot
    // draw the session (ADR 0110).
    // The news is dated by the record's own `newsAt`, which is the clock this move writes and the
    // one a dot reads (ADR 0267).
    await until(
      async () => (await db.conversations.get("session-run"))!.newsAt! > 4,
      "the clock moved",
    )
    assert.ok(
      missing('a[href="/chat"] [data-unread]'),
      "the Chat row stays clear of a session's news",
    )
    // The clock that moved is Code's news, so Code's row is the one that wears the dot (ADR 0182's
    // one badge per feature) — still never the Chat row's, whose list cannot draw the session.
    // The dot is drawn from a live query over the records, so it lands a tick after the write.
    await until(
      async () => Boolean(find('a[href="/code"] [data-unread]')),
      "Code's row's dot",
    )
    assert.ok(find('a[href="/code"] [data-unread]'), "Code's row carries it")
  })
})

test("a late answer from an older read is not read as a run that ended", async () => {
  await seed()
  acknowledgeRead("chat-order", 4)
  // The host holds each read until the test lets it go, so the two can land in either order. The
  // shared poll's read is asked first and left before the run began, so it answers "nothing runs";
  // the fresh read asked while it is out sees the run in flight.
  const release: Array<() => void> = []
  let reads = 0
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    if (url.pathname.endsWith("/info")) return json({ version: "0.114.0", features: ["canvas"] })
    if (url.pathname.endsWith("/plugins/gots/runs/live")) {
      reads += 1
      const asked = reads
      await new Promise<void>((done) => release.push(done))
      return json(asked === 1 ? { sessions: {} } : { sessions: { "gots-order-1": "running" } })
    }
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch
  await seedSession("chat-order", "gots-order-1", "A chat whose run is in flight")
  await mount(sidebar(), async () => {
    await until(async () => Boolean(chatRow()), "the Chat row")
    // Ask afresh, as a screen about to act on "no run" does, and let the newer answer land first:
    // the older one, arriving after it, is the stale half of the pair.
    const fresh = readLiveRuns({ baseUrl: bot.baseUrl, apiKey: bot.apiKey }, { join: false })
    await until(async () => release.length === 2, "both reads held at the host")
    await act(async () => {
      release[1]()
      release[0]()
    })
    await fresh
    await settle()
    // The run is in flight on the newer answer, so nothing ended: reading the older answer against
    // it would dot the Chat row for a run that is still working.
    assert.equal(
      (await db.conversations.get("chat-order"))!.updatedAt,
      4,
      "the stale answer moved no clock",
    )
    assert.ok(missing("[data-unread]"), "and the Chat row holds no dot for it")
  })
})

test("the chat the reader has open keeps its own clock", async () => {
  await seed()
  acknowledgeRead("chat-open", 4)
  let live: Record<string, unknown> = {
    sessions: { "gots-open-1": "running" },
    run_ids: { "gots-open-1": "run-1" },
  }
  let reads = 0
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    if (url.pathname.endsWith("/info")) return json({ version: "0.114.0", features: ["canvas"] })
    if (url.pathname.endsWith("/plugins/gots/runs/live")) {
      reads += 1
      return json(live)
    }
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch
  await seedSession("chat-open", "gots-open-1", "A chat the reader has open")
  await db.messages.put({
    id: "chat-open-0",
    conversationId: "chat-open",
    role: "user",
    content: "Is it done?",
    status: "done",
    createdAt: 4,
  })
  await mount(
    <MemoryRouter initialEntries={["/c/chat-open"]}>
      <Path />
      <Routes>
        <Route path="/c/:id" element={<ChatPage slot="route" />} />
      </Routes>
      <ConversationList />
    </MemoryRouter>,
    async () => {
      // The chat's own screen — chat-next, the one every callable chat opens on — is what marks
      // the chat on screen, so the poll's write has to know it.
      await until(async () => chatOnScreen("chat-open"), "the chat marked on screen")
      const before = reads
      live = { sessions: {}, run_ids: {} }
      await act(async () => noteChange(connectionKey(bot), "runs"))
      await until(async () => reads > before, "the poll to have read the host again")
      await settle()
      const row = await db.conversations.get("chat-open")
      assert.equal(row!.updatedAt, 4, "the open chat's clock is the thread's own to move")
      assert.equal(row!.changedAt, 3, "and no write left this device for it")
    },
  )
})
