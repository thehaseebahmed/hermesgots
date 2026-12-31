/** The pure rules behind a bot's Threads: which chats are rows, how each row reads, and its groups. */
import assert from "node:assert/strict"
import test from "node:test"

import { pillFilter, todayGroups, type Thread } from "@/components/threads-data"
import { archiveClock, CHAT_FIELDS } from "@/lib/chat-sync"
import { botChat, botWords } from "@/lib/chats"
import type { Conversation } from "@/lib/db"
import { NO_RUNS, parseLiveRuns, reasonText, type LiveRuns } from "@/lib/live-runs"
import { lineupLines } from "@/lib/lineup-lines"
import { timeOf } from "@/lib/routine-plan"
import { laterToday } from "@/lib/routines-today"
import { groupOf, isArchived, isThread, threadOf, titleOf, whenOf } from "@/lib/threads"
import { timeLeft } from "@/lib/wait-text"
import { quoteText } from "@/lib/words"

const NOW = new Date(2026, 11, 15, 14, 30).getTime()
const HOUR = 3_600_000

const chat = (extra: Partial<Conversation> = {}): Conversation => ({
  id: "c1",
  profileId: "p1",
  hermesSessionId: "s1",
  title: "Plumber",
  createdAt: NOW - 2 * HOUR,
  updatedAt: NOW - HOUR,
  changedAt: NOW - HOUR,
  ...extra,
})

const runs = (extra: Partial<LiveRuns>): LiveRuns => ({ ...NO_RUNS, ...extra })

test("an unstarted New chat is no row, while a drafted one, a room and an archived chat are", () => {
  const minted = chat({ title: "New chat", updatedAt: NOW - 2 * HOUR })
  assert.equal(isThread(minted), false)
  assert.equal(isThread({ ...minted, draftAt: NOW }), true)
  assert.equal(isThread({ ...minted, room: { id: "r1" } }), true)
  assert.equal(isThread({ ...minted, archived: true }), true)
  assert.equal(isThread(chat({ main: true })), false)
  assert.equal(isThread(chat({ routine: "r1" })), false)
})

test("a chat an older device discarded reads as archived", () => {
  assert.equal(isArchived(chat({ discardedAt: NOW })), true)
  const row = threadOf(chat({ discardedAt: NOW }), NO_RUNS, NOW)
  assert.equal(row.archived, true)
  assert.equal([row].filter(pillFilter("Archived")).length, 1)
  assert.equal([row].filter(pillFilter("All")).length, 0)
})

test("a run held on an approval waits on the reader, and a waking session still works", () => {
  const held = threadOf(chat(), parseLiveRuns({ sessions: { s1: "waiting_for_approval" } }), NOW)
  assert.equal(held.state, "waiting")
  assert.equal(held.reason, "Needs approval to run a command")
  const waking = threadOf(chat(), parseLiveRuns({ waking: { s1: 1 } }), NOW)
  assert.equal(waking.state, "working")
  assert.equal(
    threadOf(chat(), parseLiveRuns({ sessions: { s1: "running" } }), NOW).line,
    "Working",
  )
  assert.equal(threadOf(chat(), runs({ subagents: { s1: 2 } }), NOW).line, "2 sub-agents at work")
})

test("a chat with a background job works and says so", () => {
  const job = (id: string) => ({ id, description: "pnpm dev" })
  const one = threadOf(chat({ lastLine: "Started it" }), runs({ jobs: { s1: [job("a")] } }), NOW)
  assert.equal(one.state, "working")
  assert.equal(one.line, "1 job running")
  const two = runs({ jobs: { s1: [job("a"), job("b")] } })
  assert.equal(threadOf(chat(), two, NOW).state, "working")
  assert.equal(threadOf(chat(), two, NOW).line, "2 jobs running")
  assert.equal(threadOf(chat(), { ...two, running: new Set(["s1"]) }, NOW).line, "2 jobs running")
  assert.equal(threadOf(chat({ archived: true, lastLine: "Done" }), NO_RUNS, NOW).line, "Done")
})

test("the plugin's live answer keeps only what this build knows how to say", () => {
  const read = parseLiveRuns({
    sessions: { a: "running", b: "waiting_for_approval", c: "stopping" },
    run_ids: { a: "r1", b: 4 },
    waiting: {
      a: { kind: "question", count: 2, project: "p" },
      b: { kind: "approval", command: "rm -rf node_modules\nmore" },
      c: { kind: "nonsense" },
    },
    subagents: { a: 1, b: 0 },
    waking: { c: 1, d: "x" },
    ended: { a: 5 },
  })
  assert.deepEqual([...read.running], ["a"])
  assert.deepEqual(read.runs, { a: "r1" })
  assert.deepEqual([...read.approval], ["b"])
  assert.deepEqual(Object.keys(read.waiting), ["a", "b"])
  assert.equal(read.waiting.a.project, "p")
  assert.deepEqual(read.subagents, { a: 1 })
  assert.deepEqual(read.waking, { c: 1 })
  assert.equal(reasonText(read.waiting.a), "2 questions to answer")
  assert.equal(reasonText(read.waiting.b), "Approve rm -rf node_modules")
  assert.equal(reasonText({ kind: "question", count: 1 }), "Awaiting your answer")
  assert.equal(reasonText({ kind: "plan" }), "Plan ready for review")
})

test("a row's title is the reader's, else Hermes's, else the placeholder", () => {
  assert.equal(titleOf(chat({ title: "Mine" })), "Mine")
  assert.equal(
    titleOf(chat({ title: "New chat", hermesTitle: "Plumber search" })),
    "Plumber search",
  )
  assert.equal(titleOf(chat({ title: "New chat" })), "New chat")
  assert.equal(titleOf(chat({ title: "New chat", titleEdited: true })), "New chat")
})

test("dates read as the app's own groups, rolling over at midnight", () => {
  const midnight = new Date(2026, 11, 15).getTime()
  assert.equal(groupOf(midnight + 1, NOW), "Today")
  assert.equal(groupOf(midnight - 1, NOW), "Yesterday")
  assert.equal(groupOf(midnight - 3 * 24 * HOUR, NOW), "This week")
  assert.equal(groupOf(new Date(2026, 11, 2).getTime(), NOW), "This month")
  assert.equal(groupOf(new Date(2026, 10, 2).getTime(), NOW), "November")
  assert.match(groupOf(new Date(2025, 10, 2).getTime(), NOW), /2025/)
  assert.equal(whenOf(midnight - 1, NOW), "Yesterday")
})

test("resolved sessions leave every pill; archived ones are under Archived alone", () => {
  const row = (extra: Partial<Thread>): Thread => ({
    id: "t",
    kind: "session",
    title: "t",
    line: "",
    when: "",
    day: 0,
    ...extra,
  })
  const resolved = row({ state: "resolved" })
  for (const pill of ["All", "Archived", "Code", "Unread"] as const)
    assert.equal(pillFilter(pill)(resolved), false, pill)
  assert.equal(pillFilter("Archived")(row({ archived: true })), true)
  assert.equal(pillFilter("Code")(row({ archived: true })), false)
})

test("a closed row's closedDay reads its close time, not its last message", () => {
  const old = { createdAt: NOW - 20 * HOUR, updatedAt: NOW - 10 * HOUR, changedAt: NOW - 30 * HOUR }
  assert.equal(
    threadOf(chat({ ...old, archived: true, archivedAt: NOW - HOUR }), NO_RUNS, NOW).closedDay,
    0,
  )
  assert.equal(
    threadOf(chat({ ...old, archived: true, archivedAt: NOW - HOUR }), NO_RUNS, NOW).closedAt,
    NOW - HOUR,
    "a closed row keeps its close time for Done's order",
  )
  assert.equal(
    threadOf(chat({ ...old, archived: true, archivedAt: NOW - 25 * HOUR }), NO_RUNS, NOW).closedDay,
    1,
  )
  assert.equal(
    threadOf(chat({ ...old, discardedAt: NOW - 25 * HOUR }), NO_RUNS, NOW).closedDay,
    1,
    "a legacy discard is still an archive, dated by when it was discarded",
  )
  assert.equal(
    threadOf(chat({ ...old, archived: true, changedAt: NOW - HOUR }), NO_RUNS, NOW).closedDay,
    undefined,
    "an archive with no clock stays undated rather than borrowing a later mark's clock",
  )
  const resolved = threadOf(chat({ ...old, projectId: "p1", resolvedAt: NOW - HOUR }), NO_RUNS, NOW)
  assert.equal(resolved.state, "resolved")
  assert.equal(resolved.closedDay, 0)
  assert.equal(resolved.closedAt, NOW - HOUR)
})

test("a pulled archive keeps one clock, and an older undated archive stays undated", () => {
  assert.ok((CHAT_FIELDS as readonly string[]).includes("archivedAt"), "the clock crosses sync")
  const live = chat()
  const archived = chat({ archived: true })
  const dated = chat({ archived: true, archivedAt: 5 })
  assert.equal(archiveClock({ archived: true, archivedAt: 9 }, live, NOW), 9, "its own clock wins")
  assert.equal(
    archiveClock({ archived: true }, live, NOW),
    NOW,
    "a fresh archive takes the record clock",
  )
  assert.equal(
    archiveClock({ archived: true }, dated, NOW),
    5,
    "a later pull keeps the clock this device already holds",
  )
  assert.equal(
    archiveClock({ archived: true }, archived, NOW),
    undefined,
    "an older archive with no clock is not dated by a later mark",
  )
  assert.equal(archiveClock({ archived: false }, dated, NOW), undefined, "unarchive clears it")
})

test("Today groups Working, Idle and Done apart, with closed rows out of Idle", () => {
  const rows: Thread[] = [
    { id: "a", kind: "chat", title: "", line: "", when: "", day: 0 },
    { id: "b", kind: "chat", title: "", line: "", when: "", day: 0, unread: true },
    { id: "c", kind: "chat", title: "", line: "", when: "", day: 0, state: "waiting" },
    { id: "d", kind: "chat", title: "", line: "", when: "", day: 0, state: "working" },
    { id: "e", kind: "chat", title: "", line: "", when: "", day: 1 },
    { id: "f", kind: "chat", title: "", line: "", when: "", day: 0, archived: true },
    {
      id: "g",
      kind: "chat",
      title: "",
      line: "",
      when: "",
      day: 0,
      archived: true,
      closedDay: 0,
    },
  ]
  const groups = todayGroups(rows)
  assert.deepEqual(
    groups.need.map((r) => r.id),
    ["c"],
  )
  assert.deepEqual(
    groups.working.map((r) => r.id),
    ["d"],
  )
  assert.deepEqual(
    groups.idle.map((r) => r.id),
    ["b", "a"],
    "today's finished threads, unread first",
  )
  assert.deepEqual(
    groups.done.map((r) => r.id),
    ["g"],
    "only resolved or archived threads closed today",
  )
})

test("Today's Done keeps threads resolved or archived today, and older closed ones stay out", () => {
  const rows: Thread[] = [
    { id: "live", kind: "chat", title: "", line: "", when: "", day: 0 },
    {
      id: "arch",
      kind: "chat",
      title: "",
      line: "",
      when: "",
      day: 8,
      archived: true,
      closedDay: 0,
    },
    {
      id: "archOld",
      kind: "chat",
      title: "",
      line: "",
      when: "",
      day: 0,
      archived: true,
      closedDay: 1,
    },
    {
      id: "res",
      kind: "session",
      title: "",
      line: "",
      when: "",
      day: 8,
      state: "resolved",
      closedDay: 0,
    },
    {
      id: "resOld",
      kind: "session",
      title: "",
      line: "",
      when: "",
      day: 0,
      state: "resolved",
      closedDay: 1,
    },
  ]
  const groups = todayGroups(rows)
  assert.deepEqual(
    groups.live.map((r) => r.id),
    ["live"],
    "closed rows stay out of All and the recent list",
  )
  assert.deepEqual(
    groups.idle.map((r) => r.id),
    ["live"],
    "today's live finished thread sits in Idle",
  )
  assert.deepEqual(
    groups.done.map((r) => r.id),
    ["arch", "res"],
    "resolved and archived today sit in Done",
  )
  const today = (ids: string[]) => {
    const g = todayGroups(rows.filter((r) => ids.includes(r.id)))
    return g.need.length + g.working.length + g.idle.length + g.done.length
  }
  assert.equal(today(["live"]), 1, "a live thread is something for today")
  assert.equal(today(["arch"]), 1, "a thread archived today is still something for today")
  assert.equal(today(["archOld", "resOld"]), 0, "what closed before today is not")
})

test("later today is the jobs due before midnight, soonest first, in any time the host writes", () => {
  assert.equal(timeOf(1_765_000_000), 1_765_000_000_000)
  assert.equal(timeOf(1_765_000_000_000), 1_765_000_000_000)
  assert.equal(timeOf("2026-12-15T16:00:00"), new Date(2026, 11, 15, 16).getTime())
  assert.equal(timeOf("soon"), undefined)
  const at = (h: number) => new Date(2026, 11, 15, h).toISOString()
  const rows = laterToday(
    [
      { id: "late", name: "Bins", next_run_at: at(20), schedule_display: "Daily at 20:00" },
      { id: "soon", next_run_at: at(16), schedule: { expr: "0 16 * * *" } },
      { id: "off", next_run_at: at(17), enabled: false },
      { id: "past", next_run_at: at(9) },
      { id: "tomorrow", next_run_at: new Date(2026, 11, 16, 9).toISOString() },
    ],
    NOW,
  )
  assert.deepEqual(
    rows.map((r) => [r.id, r.title, r.line]),
    [
      ["soon", "soon", "0 16 * * *"],
      ["late", "Bins", "Daily at 20:00"],
    ],
  )
})

test("a reply quoted into a new thread reads as a Markdown quote", () => {
  assert.equal(quoteText(" one\ntwo "), "> one\n> two\n\n")
})

test("a prompt that ran out needs the reader until the thread is opened", () => {
  const ranOut = { s1: { kind: "question" as const, at: NOW } }
  const row = (extra: Partial<Conversation>, over: Partial<LiveRuns> = {}) =>
    threadOf(chat(extra), runs({ ranOut, running: new Set(["s1"]), ...over }), NOW)
  const missed = row({ readAt: NOW - 1 })
  assert.equal(missed.state, "waiting", "though the bot works on")
  assert.equal(missed.reason, "Went ahead without you")
  assert.equal(row({ readAt: NOW }).state, "working", "opened since, it is only at work")
  const again = row({}, { waiting: { s1: { kind: "approval", command: "ls", endsAt: NOW + 5 } } })
  assert.equal(again.ranOut, undefined, "a newer prompt is the one to answer")
  assert.equal(again.endsAt, NOW + 5)
})

test("a prompt's time left is shorthand, and says when its words change", () => {
  const minute = 60_000
  const words = (ms: number) => timeLeft(ms).words
  assert.deepEqual(
    [-1, 59_999, minute, 59.9 * minute, 60 * minute, 47 * 60 * minute, 49 * 60 * minute].map(words),
    ["<1m left", "<1m left", "1m left", "59m left", "1h left", "1d left", "2d left"],
  )
  const { next } = timeLeft(4.5 * minute)
  assert.equal(words(4.5 * minute - (next ?? 0)), "3m left")
})

test("beside Today the places leave its waits to it, and Bots keeps its own", () => {
  const waiting: Thread = {
    id: "a",
    kind: "session",
    title: "",
    line: "",
    when: "",
    day: 0,
    state: "waiting",
  }
  const unread: Thread = { ...waiting, id: "b", state: undefined, unread: true }
  // A Main is in no list, so it is its own id: what Bots counts is never a row of Threads.
  const at = (today: boolean) =>
    lineupLines([{ ...waiting, unread: true }, unread], [{ ...waiting, id: "m" }], new Map(), today)
  assert.equal(at(false).code.line, "1 needs you", "the rail and the dock have no Today to say it")
  assert.equal(at(true).code.line, "1 unread", "a waiting row's news is Today's too")
  assert.equal(at(true).chat.line, "1 needs you", "a main chat is in no Today")
})

test("the bot's Chat opens its Main whatever state it is in", () => {
  // Main has no words yet and a call's chat is newer with a line: the bot's Chat is still Main.
  const main = chat({
    id: "main-p1-local-bot",
    title: "Bot Chat",
    main: true,
    hermesSessionId: "local-bot",
    createdAt: NOW,
    updatedAt: NOW,
    changedAt: NOW,
  })
  const call = chat({
    id: "call-1",
    title: "Call",
    hermesSessionId: "gots-call-1",
    createdAt: NOW,
    updatedAt: NOW + 1,
    changedAt: NOW,
    lastLine: "You: hey, can you help?",
  })
  assert.equal(botChat([main, call], "p1")?.id, main.id, "the bot's Chat is the Main")
})

test("a bot's row says its Main's words, else its newest chat's", () => {
  const main = chat({
    id: "main-p1-local-bot",
    title: "Bot Chat",
    main: true,
    hermesSessionId: "local-bot",
    createdAt: NOW,
    updatedAt: NOW,
    changedAt: NOW,
  })
  const older = chat({ id: "t1", updatedAt: NOW - 2 * HOUR, lastLine: "The older words" })
  const newer = chat({ id: "t2", updatedAt: NOW - HOUR, lastLine: "The newer words" })
  const room = chat({ id: "r1", updatedAt: NOW, lastLine: "The room's words", room: { id: "r1" } })
  assert.equal(
    botWords([main, older, newer, room], "p1"),
    "The newer words",
    "a silent Main leaves the bot's words in its newest own chat",
  )
  assert.equal(
    botWords([{ ...main, lastLine: "The Main's words" }, older, newer], "p1"),
    "The Main's words",
    "a Main with words of its own speaks for the bot",
  )
  assert.equal(botWords([main], "p1"), undefined, "a bot with no words anywhere says none")
})

test("a bot with no Main yet opens no other chat", () => {
  const older = chat({ id: "t1", updatedAt: NOW - 2 * HOUR, lastLine: "Yesterday" })
  const newer = chat({ id: "t2", updatedAt: NOW - HOUR, lastLine: "Today" })
  assert.equal(botChat([older, newer], "p1"), undefined, "the host's next list mints a Main")
})

test("a bot's row that stands for one of its chats is counted once", () => {
  const unread: Thread = { id: "a", kind: "chat", title: "", line: "", when: "", day: 0, unread: true }
  // The same chat, once as the bot's row and once as its own row of Threads.
  const at = (today: boolean) => lineupLines([unread], [{ ...unread }], new Map(), today)
  for (const today of [false, true]) {
    assert.equal(at(today).chat.line, "", "Bots says nothing Threads already says")
    assert.equal(at(today).threads.line, "1 unread", "the list that holds the chat says it")
  }
})
