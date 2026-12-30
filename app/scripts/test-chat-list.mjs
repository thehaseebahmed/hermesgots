/**
 * A bot's chat list as a rule: what one row says, the order the rows are drawn in, and what a search
 * keeps. The screen draws exactly this (`components/chat/chat-list.tsx`), so an ordering, a line or a
 * search that went wrong is read here, with a seeded row and no DOM (AGENTS.md's unit tier).
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  chatAge,
  chatBand,
  chatList,
  chatRowOf,
  CHAT_FILTERS,
  filterChatRows,
  isListed,
  keptBots,
  MAIN_TITLE,
  mayArchive,
  orderChatRows,
  PIN_LIMIT,
  pinMarkOf,
  pinsOf,
} from "../src/lib/chat-list.ts"
import { botName } from "../src/lib/bot-name.ts"
import { roomRowOf } from "../src/lib/rooms.ts"

const HOUR = 3_600_000
const DAY = 86_400_000

/** A chat's record, as the list reads it: the fields it draws a row from. */
const chat = (id, at, patch = {}) => ({
  id,
  title: `Chat ${id}`,
  updatedAt: at,
  // A row's dot is the run that stopped (`newsAt`); a rule's fixture says one stopped when the chat
  // was last active, unless the case is about the two clocks differing.
  newsAt: at,
  ...patch,
})

/** The read point a list is asked with, read off a record as `read-point.ts` would answer it. */
function points(record = {}) {
  return (id) => record[id]
}

/** The newest message this device holds for a chat. */
const said = (text, at, patch = {}) => ({ content: text, createdAt: at, ...patch })

/** Two bots this device holds, and the names it calls them by (ADR 0258). */
const HERMES = { id: "hermes", name: "Hermes", baseUrl: "https://hermes.test" }
const STUDIO = { id: "studio", name: "Studio", baseUrl: "https://studio.test" }

/**
 * A row as the app's list draws one: a chat's row and the bot it is a chat of, named where the
 * rows are composed (`chat-rows.ts`). The one list draws rows of many bots, and the name rides the
 * row because the row draws no bot name at all (G4).
 */
const botRow = (id, at, bot, patch = {}, line = "") => ({
  ...chatRowOf(chat(id, at, patch), line ? said(line, at) : undefined),
  bot,
  botName: botName(bot),
})

test("a row's line is the bot's last word, and its time the chat's newest message", () => {
  const row = chatRowOf(chat("a", 100), said("the last thing said", 240))
  assert.equal(row.line, "the last thing said", "the line is the newest words")
  assert.equal(row.at, 240, "and its time is that message's, not the record's")
  assert.equal(row.title, "Chat a")
  assert.equal(row.id, "a")
})

test("a row says what the reader was told, and is placed by when it was told", () => {
  // The reader spoke last: the row's line is the bot's, and so is its clock — what the reader typed
  // is not news to them, and a chat is as new as the last thing received in it.
  const mine = said("now do the next thing please", 300, { role: "user" })
  const told = said("The build is green.", 240)
  const row = chatRowOf(chat("a", 100), mine, told)
  assert.equal(row.line, "The build is green.", "the line is the last thing received")
  assert.equal(row.at, 240, "and the row is ordered by when that arrived, not by the reply to it")
  // Two chats whose newest messages are both the reader's own, in the opposite order to the bot's:
  // the one the reader wrote in last is not the one above, since nothing has arrived in it since.
  const rows = [
    chatRowOf(
      chat("spoken-in-last", 100),
      said("a note", 500, { role: "user" }),
      said("said first", 200),
    ),
    chatRowOf(
      chat("answered-last", 100),
      said("a note", 250, { role: "user" }),
      said("said last", 400),
    ),
  ]
  assert.deepEqual(
    orderChatRows(rows).map((row) => row.id),
    ["answered-last", "spoken-in-last"],
    "the chat the bot answered most recently stands first",
  )
})

test("a chat the bot has not answered yet says the reader's own words", () => {
  // Nothing has come back, so the reader's message is all this chat has said.
  const mine = said("are you there?", 300, { role: "user" })
  assert.equal(chatRowOf(chat("a", 100), mine, undefined).line, "are you there?")
  assert.equal(
    chatRowOf(chat("a", 100), mine).line,
    "are you there?",
    "a row read in one go is the same",
  )
})

test("a row names the session its chat answers at, and whether a reply is still arriving", () => {
  // The list asks the host about this session, since a run started elsewhere shows in no message here.
  const row = chatRowOf(chat("a", 100, { hermesSessionId: "sess-1" }), said("Writing…", 240))
  assert.equal(row.session, "sess-1")
  assert.equal(row.streaming, undefined, "a finished reply is not a run in flight")
  assert.equal(
    chatRowOf(
      chat("a", 100, { hermesSessionId: "sess-1" }),
      said("Writ", 240, { status: "streaming" }),
    ).streaming,
    true,
    "a reply still streaming is",
  )
})

test("a chat nothing has been said in says so, and keeps its own clock", () => {
  const row = chatRowOf(chat("a", 100))
  assert.equal(
    row.line,
    "No messages yet",
    "nothing said yet, and the row says it rather than nothing",
  )
  assert.equal(row.at, 100, "so the row is placed by when the chat was made")
})

/** A record, as the listing rule reads one: its two clocks, and whatever mark or kind it carries. */
const standing = (patch = {}) => ({ createdAt: 1_000, updatedAt: 1_000, ...patch })

test("a chat nothing was said in is no row, and a word or a draft makes it one", () => {
  // The record a New chat press mints has its two clocks level, and they stay level until something is
  // sent in it — so stepping back from a chat the reader opened and left without a word leaves no row
  // behind (ADR 0158). This is a listing rule alone: the chat is still there to open, and the row comes
  // back the moment it has something to say. What only the device knows — a keystroke still queued, a
  // message a sync left behind a record that never moved — is `listingChats`' to add to this answer.
  assert.equal(isListed(standing()), false, "a chat whose clock never moved has said nothing")
  assert.equal(
    isListed(standing({ updatedAt: 1_001 })),
    true,
    "a word sent in it moves the clock past its making, which is what a started chat is",
  )
  assert.equal(
    isListed(standing({ draftAt: 1_500 })),
    true,
    "a saved draft is a word waiting to be sent, and every device sees it",
  )
})

test("Main and a room are never judged by it", () => {
  // Two kinds a rule about chats has no business hiding. Main is the bot's permanent chat, and a bot
  // that had not yet said anything in it would otherwise open on a list with no way in; a room's
  // record is the Host's and arrives with its own clock.
  assert.equal(isListed(standing({ main: true })), true, "a bot's Main is a row though it is empty")
  assert.equal(
    isListed(standing({ room: { id: "room-1", members: [] } })),
    true,
    "a room is nobody's chat, and never judged by a chat's rule",
  )
})

test("an archived row is never judged unstarted, whatever its clocks say", () => {
  // Archiving is an act the reader took on a row that may have nothing said in it yet, and the
  // Archived pill is the only way back to it: judged by the rule, such a row would be reachable from
  // nowhere (ADR 0158).
  assert.equal(
    isListed(standing({ archived: true })),
    true,
    "a chat nothing was said in and the reader put away is still a row",
  )
  assert.equal(
    isListed(standing({ archived: true, updatedAt: 1_001 })),
    true,
    "and one that was spoken in is a row with or without the mark",
  )
})

test("a chat nothing was said in is offered no way to put it away", () => {
  // A reader cannot archive a conversation that has not happened: the sheet that could put it away is
  // the only way back to it, so the control is not offered at all (ADR 0158).
  assert.equal(mayArchive(standing()), false, "an unstarted chat may not be archived")
  assert.equal(mayArchive(standing({ updatedAt: 1_001 })), true, "one that was spoken in may")
  assert.equal(mayArchive(standing({ draftAt: 1_500 })), true, "and so may one holding a draft")
  assert.equal(
    mayArchive(standing({ main: true, updatedAt: 1_001 })),
    false,
    "while a bot's Main is never put away, whatever it holds (G2)",
  )
  assert.equal(
    mayArchive(standing({ room: { id: "room-1", members: [] } })),
    true,
    "a room may, whatever its clocks say",
  )
  assert.equal(
    mayArchive(standing({ archived: true })),
    true,
    "and a row already put away is always offered the way back",
  )
})

test("a reply that waits on the reader says why, in Code's words", () => {
  const asking = said("Shall I?", 240, {
    clarify: { runId: "r", clarifyId: "c", questions: [{ id: "q", question: "Shall I?" }] },
  })
  assert.equal(chatRowOf(chat("a", 100), asking).needs, "Awaiting your answer", "a question waits")
  const answered = {
    ...asking,
    clarify: { ...asking.clarify, resolved: { answers: { q: "Yes" }, outcome: "submitted" } },
  }
  assert.equal(chatRowOf(chat("a", 100), answered).needs, undefined, "an answered one does not")
  const approved = said("Run it?", 240, {
    approval: {
      runId: "r",
      command: "rm -rf build",
      choices: [{ id: "once", label: "Allow once" }],
    },
  })
  assert.equal(
    chatRowOf(chat("a", 100), approved).needs,
    "Approve rm -rf build",
    "so does an approval",
  )
  assert.equal(
    chatRowOf(chat("a", 100)).needs,
    undefined,
    "a chat with nothing said is not waiting",
  )
})

test("two of the reader's questions are counted, not named", () => {
  const asking = said("Two things:", 240, {
    clarify: {
      runId: "r",
      clarifyId: "c",
      questions: [
        { id: "a", question: "Now?" },
        { id: "b", question: "Or later?" },
      ],
    },
  })
  assert.equal(chatRowOf(chat("a", 100), asking).needs, "2 questions to answer")
})

test("a chat whose newest row is the reader's own still waits on the reply above it", () => {
  const asking = said("Shall I?", 240, {
    clarify: { runId: "r", clarifyId: "c", questions: [{ id: "q", question: "Shall I?" }] },
  })
  const mine = said("yes, go on", 300, { role: "user" })
  assert.equal(
    chatRowOf(chat("a", 100), mine, asking).needs,
    "Awaiting your answer",
    "typing does not answer the reply that asked",
  )
  assert.equal(
    chatRowOf(chat("a", 100), mine).needs,
    undefined,
    "a row with no reply named asks its newest one",
  )
  assert.equal(
    chatRowOf(chat("a", 100), mine, asking).line,
    "Shall I?",
    "and the line is the reply that asked, not the reader's answer to it",
  )
})

test("pinned rows come first, and the rest by their last message", () => {
  const rows = [
    chatRowOf(chat("older", 100)),
    chatRowOf(chat("newest", 300)),
    chatRowOf(chat("pinned", 50, { pinned: true })),
    chatRowOf(chat("middle", 200)),
  ]
  assert.deepEqual(
    orderChatRows(rows).map((row) => row.id),
    ["pinned", "newest", "middle", "older"],
    "a pin lifts a quiet chat over a busy one, and the band under it reads newest first",
  )
})

test("a list's rows stand pinned, then what waits, then what runs, then the rest", () => {
  // The one ladder every list of chats and sessions reads: a pin, what wants the reader, a green pull
  // request (a session's, never a chat's), what runs, and what rests — each band by its own clock.
  const waiting = chatRowOf(
    chat("waiting", 50),
    said("Approve this?", 50, { approval: { resolved: false, command: "rm -rf build" } }),
  )
  const waitingNewer = chatRowOf(
    chat("waiting-newer", 60),
    said("Pick one", 60, { clarify: { resolved: false, questions: [{}] } }),
  )
  const running = chatRowOf(chat("running", 400), said("Writ", 400, { status: "streaming" }))
  const rows = [
    chatRowOf(chat("idle-old", 100)),
    chatRowOf(chat("idle-new", 500)),
    running,
    waiting,
    waitingNewer,
    chatRowOf(chat("pinned", 10, { pinned: true, pinnedAt: 1 })),
  ]
  assert.equal(chatBand(waiting), "waiting", "a question or an approval is what waits")
  assert.equal(chatBand(running), "running", "a reply still arriving is a run in flight")
  assert.equal(chatBand(rows[0]), "idle")
  assert.equal(
    chatBand(chatRowOf(chat("a", 1, { hermesSessionId: "s" })), "running"),
    "running",
    "and the host's run is one too, wherever it started",
  )
  const bandOf = (row) => (row.pinned ? "pinned" : chatBand(row))
  assert.deepEqual(
    orderChatRows(rows, "at", bandOf).map((row) => row.id),
    ["pinned", "waiting-newer", "waiting", "running", "idle-new", "idle-old"],
    "the ladder, and each band newest first",
  )
})

test("two chats last spoken in at one moment keep one order, whatever the reader's device", () => {
  const rows = [chatRowOf(chat("b", 200)), chatRowOf(chat("a", 200))]
  assert.deepEqual(
    orderChatRows(rows).map((row) => row.id),
    ["a", "b"],
  )
})

test("the pinned group keeps the order its pins were made, so the last pin sits at the bottom", () => {
  // A pin's place among the pins is the moment it was made, not what was last said in it: the row
  // pinned first stays on top even where another pinned row has been spoken in far more recently.
  const rows = [
    chatRowOf(chat("pinned-last", 900, { pinned: true, pinnedAt: 300 })),
    chatRowOf(chat("pinned-first", 100, { pinned: true, pinnedAt: 100 })),
    chatRowOf(chat("pinned-second", 700, { pinned: true, pinnedAt: 200 })),
    chatRowOf(chat("unpinned", 800)),
  ]
  assert.deepEqual(
    orderChatRows(rows).map((row) => row.id),
    ["pinned-first", "pinned-second", "pinned-last", "unpinned"],
    "the earliest pin is on top and the last pin is at the bottom of the pinned group",
  )
})

test("a row with no `pinnedAt` stands above one pinned later", () => {
  // Every pin written before the app kept the clock carries none, and must keep the top of the group
  // as the earliest rather than falling under every pin made since — which is what asks no migration.
  const rows = [
    chatRowOf(chat("pinned-yesterday", 900, { pinned: true, pinnedAt: 500 })),
    chatRowOf(chat("pinned-before-the-clock", 100, { pinned: true })),
  ]
  assert.deepEqual(
    orderChatRows(rows).map((row) => row.id),
    ["pinned-before-the-clock", "pinned-yesterday"],
    "a pin with no clock reads as the earliest, so it keeps the top of the group",
  )
})

test("two pins made at one moment fall back to the list's own order", () => {
  const tied = [
    chatRowOf(chat("quiet", 200, { pinned: true, pinnedAt: 500 })),
    chatRowOf(chat("busy", 300, { pinned: true, pinnedAt: 500 })),
  ]
  assert.deepEqual(
    orderChatRows(tied).map((row) => row.id),
    ["busy", "quiet"],
    "a tie on the moment falls back to the newest word said in them",
  )
  const same = [
    chatRowOf(chat("b", 200, { pinned: true, pinnedAt: 500 })),
    chatRowOf(chat("a", 200, { pinned: true, pinnedAt: 500 })),
  ]
  assert.deepEqual(
    orderChatRows(same).map((row) => row.id),
    ["a", "b"],
    "and one tied on both falls back to the id, so two devices draw one order",
  )
})

test("the unpinned band under the pins still reads newest first", () => {
  const rows = [
    chatRowOf(chat("unpinned-oldest", 100)),
    chatRowOf(chat("pin", 50, { pinned: true, pinnedAt: 10 })),
    chatRowOf(chat("unpinned-newest", 300)),
    chatRowOf(chat("unpinned-middle", 200)),
  ]
  assert.deepEqual(
    orderChatRows(rows).map((row) => row.id),
    ["pin", "unpinned-newest", "unpinned-middle", "unpinned-oldest"],
    "a pin's clock orders it among the pins only; the rows under them are still by their last word",
  )
})

test("a record an older plugin published for a run is a row like any other's", () => {
  // The row carries nothing of the kind any more: the runs are the routines section's, and a record
  // left by an older plugin is drawn by the rule every record is (ADR 0210). What it kept — the
  // delivery's first line and its clock — is dead data, so the row reads its own message instead.
  const row = chatRowOf(
    chat("routine-job-1-cron_1", 400, { routine: true, line: "The tide turns at 06:40" }),
    said("A message nobody wrote", 900),
  )
  assert.equal(row.routine, undefined, "no row says it is a run")
  assert.equal(row.line, "A message nobody wrote", "the row's line is its own message's")
  assert.equal(row.at, 900, "and its clock is that message's")
})

test("a search keeps a chat whose title or last line it finds, in the list's own order", () => {
  const rows = [
    chatRowOf(chat("one", 300, { title: "Trip to Lisbon" }), said("Booked the flights", 300)),
    chatRowOf(chat("two", 200, { title: "Dinner" }), said("We said eight", 200)),
    chatRowOf(chat("three", 100, { title: "Plans" }), said("See you then", 100)),
  ]
  assert.deepEqual(
    chatList(rows, "lisbon").map((row) => row.id),
    ["one"],
    "a title is searched",
  )
  assert.deepEqual(
    chatList(rows, "said eight").map((row) => row.id),
    ["two"],
    "and so is the line under it",
  )
  assert.deepEqual(
    chatList(rows, "plan").map((row) => row.id),
    ["three"],
    "a title's own letters are enough",
  )
  assert.deepEqual(
    chatList(rows, "").map((row) => row.id),
    ["one", "two", "three"],
    "an empty search keeps the list as it stands",
  )
  assert.deepEqual(chatList(rows, "zebra"), [], "and nothing matches what is not there")
})

test("a search never re-orders the rows it keeps", () => {
  const rows = [
    chatRowOf(chat("a", 50, { pinned: true, title: "Pinned plan" })),
    chatRowOf(chat("b", 300, { title: "Plan" })),
  ]
  assert.deepEqual(
    chatList(rows, "plan").map((row) => row.id),
    ["a", "b"],
    "the pinned row is still on top of the rows the search kept",
  )
})

test("a search naming the bot finds its chats", () => {
  // A row draws no bot name: the face is its identity and the title is the chat's own word (G4), so a
  // reader looking for "the chats of Hermes" has nothing on the row to type. The bot's name, as this
  // device calls it, is what the search reads instead, and it reaches the row where the rows are
  // composed (`chat-rows.ts`), since this rule imports no React. A row built here carries it the same
  // way the query hands it over.
  const rows = [
    botRow("plan", 300, HERMES, { title: "Dinner Friday" }, "the flights are booked"),
    botRow("deploy", 200, HERMES, { title: "Deploy notes" }, "the build is green"),
    botRow("letters", 100, STUDIO, { title: "Letters" }, "sent on Monday"),
  ]
  assert.deepEqual(
    chatList(rows, "hermes").map((row) => row.id),
    ["plan", "deploy"],
    "the bot's name keeps both of its chats, in the order the list already stands in",
  )
  assert.deepEqual(
    chatList(rows, "studio").map((row) => row.id),
    ["letters"],
    "and another bot's name keeps only that bot's chats",
  )
  assert.deepEqual(
    chatList(rows, "friday").map((row) => row.id),
    ["plan"],
    "a title still matches",
  )
  assert.deepEqual(
    chatList(rows, "green").map((row) => row.id),
    ["deploy"],
    "and so does a line",
  )
  // A pinned row is still on top of the rows the bot's name kept: a search narrows, it never re-orders.
  const pinned = [
    botRow("pinned", 50, HERMES, { title: "First thing", pinned: true }, "still working"),
    ...rows,
  ]
  assert.deepEqual(
    chatList(pinned, "hermes").map((row) => row.id),
    ["pinned", "plan", "deploy"],
    "the pinned row keeps the top of the rows the search kept",
  )
})

test("a row's age says how long ago today, and the date when that would not say it", () => {
  const now = Date.UTC(2026, 10, 10, 12)
  const today = chatAge(now - HOUR, now)
  const older = chatAge(now - 40 * DAY, now)
  assert.ok(today.length > 0, "a message from this morning reads as a time")
  assert.notEqual(today, older, "a message from weeks ago does not read the same")
  assert.ok(older.includes("2026"), "it names the date, so the year is not guessed at")
})

test("a row's line is the first line of a message's words, with its markdown taken out", () => {
  const cases = [
    ["**Done** and *done*", "Done and done"],
    ["`pnpm test` is green", "pnpm test is green"],
    ["See [the pull request](https://example.test/1) for it", "See the pull request for it"],
    ["# Plan\n\n**Step one**", "Plan"],
    ["- a bullet", "a bullet"],
    ["1. numbered", "numbered"],
    ["> quoted", "quoted"],
    ["~~gone~~ now", "gone now"],
    ["a \\* b", "a * b"],
    ["```ts\nconst x = 1\n```", "const x = 1"],
    ["![a chart](chart.png) says", "a chart says"],
    ["| a | b |\n| - | - |\n| 1 | 2 |", "a b"],
  ]
  for (const [text, words] of cases) {
    assert.equal(chatRowOf(chat("c", 1), said(text, 2)).line, words, text)
  }
})

test("a chat nothing has been said in says so, rather than drawing an empty line", () => {
  assert.equal(chatRowOf(chat("c", 1), said("", 2)).line, "No messages yet")
  assert.equal(chatRowOf(chat("c", 1)).line, "No messages yet")
})

/** A room's row, as the list reads one: its members' faces in place of a chat's icon. */
const roomRow = (id, at, patch = {}) => ({
  id,
  title: `Room ${id}`,
  at,
  pinned: false,
  room: { shown: ["a", "b"], more: 0 },
  ...patch,
})

test("a row carries its pin's clock and the archive mark from its record", () => {
  const row = chatRowOf(chat("a", 100, { pinned: true, pinnedAt: 700, archived: true }))
  assert.equal(row.pinnedAt, 700, "the row knows when it was pinned, which is what orders the pins")
  assert.equal(row.archived, true, "and whether it is archived, which is what the pill reads")
  assert.equal(
    chatRowOf(chat("b", 100)).archived,
    undefined,
    "a chat nobody archived carries nothing",
  )
  assert.equal(chatRowOf(chat("c", 100)).pinnedAt, undefined, "and one nobody pinned no clock")

  const room = roomRowOf(
    { id: "r", title: "A room", updatedAt: 5, pinned: true, pinnedAt: 40, archived: true },
    { shown: [], more: 0 },
  )
  assert.equal(room.archived, true, "and so does a room's, off the record's own fields")
  assert.equal(room.pinnedAt, 40)
})

test("a list's pins are the rows that carry one, and five is the most the app holds", () => {
  const rows = [
    chatRowOf(chat("pin-a", 100, { pinned: true, pinnedAt: 10 })),
    chatRowOf(chat("plain", 200)),
    roomRow("pin-room", 400, { pinned: true, pinnedAt: 20 }),
    chatRowOf(chat("pin-b", 300, { pinned: true })),
  ]
  assert.equal(PIN_LIMIT, 5, "five pins is the app's whole book")
  assert.deepEqual(
    pinsOf(rows).map((row) => row.id),
    ["pin-a", "pin-room", "pin-b"],
    "a room's pin counts with the chats' pins, and the rows keep the order they came in",
  )
  assert.deepEqual(pinsOf([chatRowOf(chat("only", 1))]), [], "and a list with no pins holds none")
})

test("a pin on an archived row is no pin the list counts", () => {
  // Archiving clears the pin in the same write, so this is a row a merge left behind: it is out of
  // the pinned group every list draws, and a pin the cap counted would be a pin no reader could see.
  const pins = [1, 2, 3, 4].map((n) =>
    chatRowOf(chat(`pin-${n}`, 100 + n, { pinned: true, pinnedAt: n })),
  )
  const behind = chatRowOf(
    chat("behind-the-pill", 900, { pinned: true, pinnedAt: 90, archived: true }),
  )
  assert.deepEqual(
    pinsOf([...pins, behind]).map((row) => row.id),
    ["pin-1", "pin-2", "pin-3", "pin-4"],
    "the pinned rows the list draws are the pins",
  )
})

test("an archived row is offered no pin, and neither is Main", () => {
  // The rule belongs to the mark, not to a screen: a pin on a row out of every list is a mark no list
  // could draw, so the bar's `…` is told to draw none.
  const behind = chat("behind-the-pill", 900, { pinned: true, pinnedAt: 90, archived: true })
  assert.equal(pinMarkOf(behind).offered, false, "an archived row is offered none")
  assert.equal(pinMarkOf(behind).checked, true, "though the mark it carries is still read")
  assert.equal(pinMarkOf(chat("plain", 1)).offered, true, "a row nobody archived is offered one")
  assert.equal(pinMarkOf(chat("pinned", 2, { pinned: true })).checked, true, "and reads its mark")
})

test("the pills stand in one order, Archived straight after Unread", () => {
  // The order is the rule's, not the screen's: a pill added to the list stands where this says, and
  // the row the reader's own hand set aside is one press past the rows that want them.
  assert.deepEqual(
    CHAT_FILTERS.map((entry) => entry.key),
    ["all", "unread", "archived", "chats", "rooms"],
    "All, Unread, Archived, then the two kinds",
  )
  const archived = CHAT_FILTERS[2]
  assert.equal(archived.label, "Archived", "wearing the word the row's own sheet uses")
  assert.equal(archived.empty, "No archived chats.", "and saying its emptiness in the app's voice")
})

test("the two kinds of row partition the list, and each pill keeps its own", () => {
  const rows = [chatRowOf(chat("chat", 300)), roomRow("room", 200)]
  const ids = (key) => filterChatRows(rows, key, points()).map((row) => row.id)
  assert.deepEqual(ids("all"), ["chat", "room"], "All keeps the list as it stands")
  assert.deepEqual(ids("chats"), ["chat"], "a chat is not a room")
  assert.deepEqual(ids("rooms"), ["room"])
  assert.equal(
    ["chats", "rooms"].reduce((count, key) => count + ids(key).length, 0),
    rows.length,
    "and every row is exactly one of the two",
  )
})

test("Unread is a row's read point, so a device that has read nothing has none", () => {
  const rows = [
    chatRowOf(chat("newer", 300)),
    chatRowOf(chat("older", 100)),
    roomRow("unmarked", 300),
  ]
  assert.deepEqual(
    filterChatRows(rows, "unread", points({ newer: 200, older: 400 })).map((row) => row.id),
    ["newer"],
    "activity newer than the read point is unread",
  )
  assert.deepEqual(
    filterChatRows(rows, "unread", points()).map((row) => row.id),
    [],
    "and a row read nowhere has no point to be newer than",
  )
})

test("every pill says what it says when it keeps nothing", () => {
  const said = Object.fromEntries(CHAT_FILTERS.map((entry) => [entry.key, entry.empty]))
  assert.deepEqual(Object.keys(said), ["all", "unread", "archived", "chats", "rooms"])
  for (const [key, empty] of Object.entries(said)) {
    assert.ok(empty && empty.endsWith("."), `${key} has a sentence of its own`)
  }
  assert.equal(new Set(Object.values(said)).size, 5, "and no two pills say the same thing")
  assert.equal(said.all, "No chats yet.", "All's is the list's own emptiness")
})

test("an archived row is kept by no pill but Archived, and found by no search but there", () => {
  // The archive mark is the one thing that takes a row out of every other pill, `all` among them —
  // which is what keeps it out of a search over any of them, since the pill narrows first. The two
  // rows below are All's and Unread's by their clocks and their read points, and are neither.
  const rows = [
    chatRowOf(chat("trip", 300, { title: "Trip to Lisbon" })),
    chatRowOf(chat("packed", 200, { title: "Trip packing", archived: true })),
    roomRow("old-room", 100, { title: "Trip room", archived: true }),
  ]
  const marks = { trip: 400, packed: 100, "old-room": 50 }
  const ids = (key, query = "") =>
    chatList(filterChatRows(rows, key, points(marks)), query).map((row) => row.id)

  assert.deepEqual(ids("archived"), ["packed", "old-room"], "Archived keeps what was set aside")
  for (const key of ["all", "unread", "chats", "rooms"]) {
    assert.deepEqual(
      ids(key).filter((id) => id === "packed" || id === "old-room"),
      [],
      `${key} keeps no archived row`,
    )
  }
  assert.deepEqual(ids("all"), ["trip"], "and All still holds the rows nobody archived")
  assert.deepEqual(ids("all", "trip"), ["trip"], "a search over All finds the live chat alone")
  assert.deepEqual(
    ids("unread", "packing"),
    [],
    "the words name the archived chat exactly, and a search over Unread reaches nothing",
  )
  assert.deepEqual(
    ids("archived", "packing"),
    ["packed"],
    "the pill's own search still works inside it",
  )
})

test("a filter narrows before the search, so a search inside a pill finds only that pill's rows", () => {
  const rows = [
    chatRowOf(chat("trip", 300, { title: "Trip to Lisbon" })),
    roomRow("trip-room", 200, { title: "Trip room" }),
    chatRowOf(chat("dinner", 100, { title: "Dinner" })),
  ]
  assert.deepEqual(
    chatList(filterChatRows(rows, "rooms", points()), "trip").map((row) => row.id),
    ["trip-room"],
    "the room is the only row both keep",
  )
  assert.deepEqual(
    chatList(filterChatRows(rows, "chats", points()), "trip").map((row) => row.id),
    ["trip"],
    "and a pill with rows the words do not find is the search's emptiness, not the pill's",
  )
})

/**
 * The bots standing over the Chat list are narrowed by the same pill as the rows under them (ADR
 * 0211): a bot is kept while the pill keeps something of its own, so Unread stands only the bots with
 * something unread. All keeps every bot, because the strip is a map of who there is rather than of who
 * has chats. A bot's Main is no row of this list, but its news is what its tile's dot says (ADR 0205),
 * so a Main counts here — a pill that hid a bot whose own tile wears the dot would draw a lie.
 */
test("a pill keeps the bots whose rows it keeps, and All keeps every bot", () => {
  const QUIET = { id: "quiet", name: "Quiet", baseUrl: "https://quiet.test" }
  const bots = [HERMES, STUDIO, QUIET]
  const rows = [
    botRow("trip", 300, HERMES, {}, "Booked the flights"),
    botRow("packed", 250, STUDIO, { archived: true }),
    { ...roomRow("den", 200), bot: STUDIO, botName: botName(STUDIO) },
  ]
  const mains = [
    {
      id: "main-hermes",
      profileId: HERMES.id,
      title: "Bot Chat",
      main: true,
      updatedAt: 400,
      newsAt: 400,
    },
    {
      id: "main-studio",
      profileId: STUDIO.id,
      title: "Bot Chat",
      main: true,
      updatedAt: 50,
      newsAt: 50,
    },
  ]
  const kept = (key, marks) => keptBots(bots, rows, mains, key, points(marks)).map((bot) => bot.id)

  assert.deepEqual(
    kept("all"),
    ["hermes", "studio", "quiet"],
    "All stands every bot, the one with nothing of its own among them",
  )
  assert.deepEqual(
    kept("unread", { trip: 300, packed: 250, "main-hermes": 400, "main-studio": 50 }),
    [],
    "a device that has read up to every clock keeps none of them",
  )
  assert.deepEqual(
    kept("unread", { trip: 300, packed: 250, "main-hermes": 400, "main-studio": 10 }),
    ["studio"],
    "and a bot whose Main is the one thing past its read point is the one kept",
  )
  assert.deepEqual(
    kept("archived", {}),
    ["studio"],
    "Archived keeps the bot holding what was set aside",
  )
  assert.deepEqual(kept("rooms", {}), ["studio"], "Rooms keeps the bot that seats one")
})

/**
 * Main is the bot's one permanent conversation, and it is the host's record: its title is Hermes's
 * ("Bot Chat"), and the app draws its own word over it rather than the host's, so a record that stops
 * being Main reads as its own thread rather than a second row called Main.
 */
test("Main's row says it is Main, and wears the app's word over the host's title", () => {
  const row = chatRowOf(
    chat("main-1", 100, { main: true, title: "Bot Chat" }),
    said("morning", 240),
  )
  assert.equal(MAIN_TITLE, "Main", "the word the UI draws over a Main record's own title")
  assert.equal(row.main, true, "the row knows it is the bot's Main")
  assert.equal(row.title, MAIN_TITLE, "and draws that word, not the host's title")
  assert.equal(row.line, "morning", "while the rest of the row is any chat's")
  assert.equal(row.at, 240)
  assert.equal(
    chatRowOf(chat("a", 100)).main,
    undefined,
    "an ordinary chat says nothing of the kind",
  )
  assert.equal(chatRowOf(chat("r", 100, { routine: true })).main, undefined, "and no record is")
})

/**
 * The two clocks a row carries: `at` is the newest word the bot sent — the received clock the flat
 * list has always ordered by — and `latest` is the newest message of either role, so a list can put
 * the chat the reader has just written in where they are, on top. One row, both answers, since both
 * come out of the one tail read.
 */
test("a row's latest is the newest message of either role, and the list orders by the clock given", () => {
  const rows = [
    chatRowOf(chat("answered", 100), said("said last", 400)),
    chatRowOf(
      chat("spoken-in-last", 100),
      said("now do the next thing", 500, { role: "user" }),
      said("said first", 200),
    ),
  ]
  assert.equal(rows[1].latest, 500, "the reader's own message is the newest thing in the chat")
  assert.equal(rows[1].at, 200, "while `at` stays the newest word the bot sent")
  assert.deepEqual(
    orderChatRows(rows, "latest").map((row) => row.id),
    ["spoken-in-last", "answered"],
    "the side list puts the chat the reader just wrote in on top",
  )
  assert.deepEqual(
    orderChatRows(rows).map((row) => row.id),
    ["answered", "spoken-in-last"],
    "and the flat list keeps the received clock, exactly as it stands today",
  )
  assert.deepEqual(
    chatList(rows, "", "latest").map((row) => row.id),
    ["spoken-in-last", "answered"],
    "a search cannot re-order what the clock put in place",
  )
})

test("a row past the bound carries no latest, and keeps the clock it has", () => {
  // Its tail is past `BOT_CHATS`, so no screen read it: the row knows only the record's clock, and
  // falls back to it rather than sinking to the bottom of a list ordered by `latest`.
  const past = chatRowOf(chat("past", 900))
  assert.equal(past.latest, undefined, "no tail was read, so no newest message is known")
  const rows = [
    past,
    chatRowOf(chat("spoken", 100), said("mine", 400, { role: "user" }), said("theirs", 50)),
  ]
  assert.deepEqual(
    orderChatRows(rows, "latest").map((row) => row.id),
    ["past", "spoken"],
    "an unread tail keeps the record's clock rather than becoming the oldest row",
  )
})

test("Main is offered no pin and no way to put it away", () => {
  // Both rules are read off the record, as every surface reads them.
  const main = chat("main-1", 100, { main: true, createdAt: 1 })
  assert.equal(mayArchive(main), false, "Main is never archived, though it is a listed chat")
  assert.equal(pinMarkOf(main).offered, false, "and is offered no pin at all")
  assert.equal(pinMarkOf(main).checked, false)
  const ordinary = chat("a", 100, { createdAt: 1 })
  assert.equal(mayArchive(ordinary), true, "a chat of the reader's own is offered both")
  assert.equal(pinMarkOf(ordinary).offered, true)
  assert.equal(chatRowOf(main).main, true, "and the row says which of the two it is")
})
