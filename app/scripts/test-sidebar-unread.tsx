/**
 * The sidebar's unread badges: the news each main feature's row carries — Chat, Code, Research and
 * Meetings (ADR 0182's one badge per feature).
 *
 * Each row wears the dot an unread chat's row wears — `data-unread`, in the info blue, at the row's
 * end — when any item that row leads to is unread: every enabled bot's chats and the rooms they
 * seat for Chat; the started, unclosed project sessions for Code; every mission and meeting the bots
 * list for Research and Meetings. It is the same rule and the same clock the rest of the app reads a
 * dot by — the item's own activity (a chat's `updatedAt`, a session's last activity, a mission's or
 * meeting's `updated_at`) against the item's read point (`hasNews`): the later of this device's read
 * mark and the account's read status. An item read up to its newest write is no news at all, and one
 * read nowhere has no point to be past. The device's read marks are never carried themselves, and a
 * pulled status is never written into them (ADR 0188).
 *
 * Every case draws the sidebar itself over a seeded device, so the rows are read where a reader
 * reads them: the table's own rows, with nothing else on screen to count.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { ConversationList } from "@/components/conversation-list"
import { MeetingPage } from "@/routes/meetings"
import { MissionPage } from "@/routes/research"
import { RoutinesScreen } from "@/routes/routines"
import { db, type Conversation, type Profile } from "@/lib/db"
import { ROUTINE_DOT_MS } from "@/lib/freshness"
import { readMark } from "@/lib/read-marks"
import { acknowledgeRead, adoptReadState, readAt } from "@/lib/read-state"
import { noteRoutineState, useRoutineDotPass } from "@/lib/routine-dot"

import {
  botProfile,
  click,
  findAll,
  json,
  missing,
  mount,
  seedSettings,
  until,
  wordsOf,
} from "./component-kit.tsx"

const bot = botProfile("sidebar-unread", {
  id: "bot-1",
  name: "Mainly",
  hermesProfile: "main",
})

/**
 * A bot of its own for each feature whose list is read from a host: the plugin's `info` answer is
 * remembered per server for the page's whole life, so a bot another case asked with no plugin would
 * answer for this one too. One connection per feature keeps each test's fake host its own.
 */
const researchBot = botProfile("sidebar-unread-research", {
  id: "bot-research",
  name: "Researcher",
})
const meetingsBot = botProfile("sidebar-unread-meetings", {
  id: "bot-meetings",
  name: "Meeter",
})

/** The sidebar over an empty screen, which is the whole of what a case reads. */
const screen = () => (
  <MemoryRouter initialEntries={["/"]}>
    <ConversationList />
  </MemoryRouter>
)

/** A sidebar row, by the address the table gives it. */
const rowOf = (path: string) => document.querySelector(`a[href="${path}"]`)
/** The Chat row, by the address the table gives it. */
const chatRow = () => rowOf("/chat")
/** A row's unread mark, as the list draws it: the Chat row's unless another is named. */
const dotted = (path = "/chat") => Boolean(rowOf(path)?.querySelector("[data-unread]"))

/**
 * A chat's record: nothing has to have been said in it for the badge's clock to have moved. Its run
 * has stopped as of its last activity, which is what the row's dot is dated by (ADR 0267).
 */
const chatOf = (patch: Partial<Conversation> & { id: string; profileId: string }) =>
  ({
    title: "A chat",
    hermesSessionId: `gots-${patch.id}`,
    createdAt: 1,
    updatedAt: 500,
    newsAt: patch.newsAt ?? patch.updatedAt ?? 500,
    changedAt: 1,
    ...patch,
  }) as Conversation

/**
 * A device with these bots and nothing else on it. `meetings` turns Meetings' lab switch on, since
 * its row is drawn only under it.
 */
async function reset(profiles: Profile[] = [bot], meetings = false) {
  await seedSettings({ activeProfileId: bot.id, meetings })
  await db.profiles.clear()
  await db.profiles.bulkPut(profiles)
  await db.conversations.clear()
  await db.messages.clear()
  await db.drafts.clear()
  await db.roomLog.clear()
  globalThis.fetch = async () => json({})
}

/**
 * The bots' host, answering the one list each feature's news is read from: the plugin's features, the
 * missions and the meetings. `updated_at` is the clock each row's dot measures, as a chat's
 * `updatedAt` is.
 */
function host({
  missions = [],
  meetings = [],
}: {
  missions?: Record<string, unknown>[]
  meetings?: Record<string, unknown>[]
} = {}) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/info"))
      return json({ name: "gots", features: ["research", "meetings"] })
    if (url.pathname.endsWith("/plugins/gots/research"))
      return json({ missions, unavailable: null })
    if (url.pathname.endsWith("/plugins/gots/meetings"))
      return json({ meetings, unavailable: null })
    // One item, as its own screen reads it: the list's row, with what only the detail carries.
    const one = /\/plugins\/gots\/(research|meetings)\/([^/]+)$/.exec(url.pathname)
    if (one) {
      const id = decodeURIComponent(one[2])
      if (one[1] === "research") {
        const found = missions.find((mission) => mission.id === id)
        return json(found ? { mission: found } : {})
      }
      const found = meetings.find((meeting) => meeting.id === id)
      return json(found ? { meeting: { ...found, transcript: [], notes: null, chat: [] } } : {})
    }
    return json({})
  }) as typeof fetch
}

/** A mission as the plugin lists it: the stage and the clock are all the row's dot reads. */
const missionOf = (id: string, updatedAt: number) => ({
  id,
  type: "learn",
  input: "How do worktrees keep two branches apart?",
  title: "Worktrees, explained",
  goal: "Say how a worktree differs from a clone.",
  format: "guide",
  audience: "A developer",
  depth: "overview",
  outline: ["What a worktree is"],
  source_kinds: ["docs"],
  stage: "delivered",
  formats: ["guide"],
  found: 3,
  claims: 4,
  written: 1,
  created_at: 1,
  updated_at: updatedAt,
})

/** A meeting as the plugin lists it. */
const meetingOf = (id: string, updatedAt: number) => ({
  id,
  title: "A meeting",
  kind: "upload",
  stage: "ready",
  parts: 1,
  parts_stored: 1,
  parts_done: 1,
  duration: 60,
  created_at: 1,
  updated_at: updatedAt,
})

test("a drawn chat newer than its read status dots the Chat row", async () => {
  await reset()
  await db.conversations.put(chatOf({ id: "chat-1", profileId: bot.id }))
  acknowledgeRead("chat-1", 100)
  await mount(screen(), async () => {
    await until(async () => Boolean(chatRow()), "the Chat row")
    await until(dotted, "the row's mark")
    const dot = chatRow()?.querySelector("[data-unread]")
    assert.ok(dot, "the row wears the mark")
    assert.ok(dot.classList.contains("bg-info"), "in the blue an unread chat's row wears")
    assert.ok(dot.classList.contains("size-2"), "a small dot")
    assert.equal(chatRow()?.lastElementChild, dot, "at the end of the row, past its name")
    assert.equal(dot.getAttribute("aria-hidden"), "true", "the dot carries no words of its own")
    assert.ok(wordsOf(chatRow()).includes("New activity"), "and the words say it")
  })
})

test("a chat read up to its newest turn, never read anywhere, or never spoken in, draws no dot", async () => {
  await reset()
  await db.conversations.bulkPut([
    chatOf({ id: "read", profileId: bot.id, updatedAt: 500 }),
    // A chat read on no device holds no status, so nothing is behind one.
    chatOf({ id: "unmarked", profileId: bot.id, updatedAt: 600 }),
    // A chat nothing has been said in is no row of the list at all (ADR 0158), so it is no news.
    chatOf({ id: "unstarted", profileId: bot.id, createdAt: 700, updatedAt: 700 }),
  ])
  acknowledgeRead("read", 500)
  acknowledgeRead("unstarted", 100)
  await mount(screen(), async () => {
    await until(async () => Boolean(chatRow()), "the Chat row")
    assert.equal(dotted(), false, "activity at or behind the mark is read")
  })
})

test("reading the chat clears the row's dot", async () => {
  await reset()
  await db.conversations.put(chatOf({ id: "clear", profileId: bot.id }))
  acknowledgeRead("clear", 100)
  await mount(screen(), async () => {
    await until(dotted, "the dot before the chat is read")
    await act(async () => acknowledgeRead("clear", 500))
    await until(async () => !dotted(), "the dot to clear once the thread is read")
  })
})

test("a disabled bot's chat, and a Main, are no news the Chat row carries", async () => {
  // A bot turned off here draws no rows of the list, so its chats are nothing the Chat row's badge
  // leads to; and a Main is no row of the list at all (ADR 0182), whatever arrived in it.
  await reset([{ ...bot, disabled: true }])
  await db.conversations.put(chatOf({ id: "off-bot", profileId: bot.id }))
  acknowledgeRead("off-bot", 100)
  await mount(screen(), async () => {
    await until(async () => Boolean(chatRow()), "the Chat row")
    assert.equal(dotted(), false, "a disabled bot's chat is drawn nowhere")
  })

  await reset()
  await db.conversations.put(chatOf({ id: "main", profileId: bot.id, main: true }))
  acknowledgeRead("main", 100)
  await mount(screen(), async () => {
    await until(async () => Boolean(chatRow()), "the Chat row")
    assert.equal(dotted(), false, "a Main spends no row of the list")
  })
})

test("a run an older plugin published is no news, since it is no row", async () => {
  // The Chat row counts what the list draws, and a routine's run is not one of its rows any more
  // (ADR 0210): a record left behind still moves its own clock, and the badge does not read it.
  await reset()
  await db.conversations.put(
    chatOf({ id: "run-1", profileId: bot.id, routine: true, line: "A routine ran" }),
  )
  acknowledgeRead("run-1", 100)
  await mount(screen(), async () => {
    await until(async () => Boolean(chatRow()), "the Chat row")
    assert.equal(dotted(), false, "a run draws no dot on the Chat row")
  })
})

test("a room the list draws is news like a chat", async () => {
  await reset()
  await db.conversations.put({
    ...chatOf({ id: "room-1", profileId: bot.id }),
    room: {
      id: "room-1",
      members: [{ memberId: "m1", profile: "main", handle: "main", displayName: "Mainly" }],
    },
    roomNeeds: { at: 500 },
  })
  acknowledgeRead("room-1", 100)
  await mount(screen(), async () => {
    await until(dotted, "the dot a room's news draws")
  })
})

test("a started session newer than its read status dots the Code row, and reading it clears it", async () => {
  await reset()
  await db.conversations.bulkPut([
    chatOf({ id: "sess-1", profileId: bot.id, projectId: "p1", title: "A session" }),
    // Closed sessions draw no dot of their own, so they are no news the row carries either.
    chatOf({ id: "sess-closed", profileId: bot.id, projectId: "p1", resolvedAt: 400 }),
    // A session with nothing sent in it is no row of the list at all.
    chatOf({ id: "sess-empty", profileId: bot.id, projectId: "p1", createdAt: 700, updatedAt: 700 }),
  ])
  acknowledgeRead("sess-1", 100)
  acknowledgeRead("sess-closed", 100)
  acknowledgeRead("sess-empty", 100)
  await mount(screen(), async () => {
    await until(async () => Boolean(rowOf("/code")), "the Code row")
    await until(async () => dotted("/code"), "the Code row's mark")
    await act(async () => acknowledgeRead("sess-1", 500))
    await until(async () => !dotted("/code"), "the mark to clear once the session is read")
  })
})

test("a mission newer than its read status dots the Research row, and a read clears it", async () => {
  await reset([researchBot])
  // The second mission was never opened anywhere, so it holds no status to be past.
  host({ missions: [missionOf("m-1", 500), missionOf("m-unmarked", 600)] })
  acknowledgeRead("m-1", 100)
  await mount(screen(), async () => {
    await until(async () => Boolean(rowOf("/research")), "the Research row")
    await until(async () => dotted("/research"), "the Research row's mark")
    // A status written by opening the mission — here or on another device, since the account
    // carries it — is what clears the row.
    await act(async () => acknowledgeRead("m-1", 500))
    await until(async () => !dotted("/research"), "the mark to clear once the mission is read")
  })
})

test("a meeting newer than its read status dots the Meetings row, and the switch gates the row", async () => {
  await reset([meetingsBot], true)
  host({ meetings: [meetingOf("mt-1", 500)] })
  acknowledgeRead("mt-1", 100)
  await mount(screen(), async () => {
    await until(async () => Boolean(rowOf("/meetings")), "the Meetings row")
    await until(async () => dotted("/meetings"), "the Meetings row's mark")
  })

  // Switch off: the row is drawn nowhere, so it carries no news and its lists are not even read.
  await reset([meetingsBot], false)
  host({ meetings: [meetingOf("mt-1", 500)] })
  await mount(screen(), async () => {
    await until(async () => Boolean(rowOf("/chat")), "the Chat row")
    assert.ok(missing('a[href="/meetings"]'), "a switched-off row is drawn nowhere")
  })
})

test("opening a mission reports its read status, which the news the row stops carrying", async () => {
  await reset([researchBot])
  host({ missions: [missionOf("m-1", 500)] })
  await mount(
    <MemoryRouter initialEntries={["/research/m-1"]}>
      <Routes>
        <Route path="/research/:id" element={<MissionPage />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await until(async () => readAt("m-1") === 500, "the mission's read status")
      assert.equal(readMark("m-1"), 500, "and this device's mark written by the read")
    },
  )
})

test("each of the four rows wears the marker while its items hold what it has not seen", async () => {
  // One mount draws every row the request names, so the four answers are read where a reader reads
  // them: Chat's chats, Code's started sessions, Research's missions and Meetings' meetings, each an
  // item newer than its read point.
  await reset([bot, researchBot, meetingsBot], true)
  host({ missions: [missionOf("m-four", 500)], meetings: [meetingOf("mt-four", 500)] })
  await db.conversations.bulkPut([
    chatOf({ id: "chat-four", profileId: bot.id }),
    chatOf({ id: "sess-four", profileId: bot.id, projectId: "p1", title: "A session" }),
  ])
  acknowledgeRead("chat-four", 100)
  acknowledgeRead("sess-four", 100)
  acknowledgeRead("m-four", 100)
  acknowledgeRead("mt-four", 100)
  await mount(screen(), async () => {
    for (const path of ["/chat", "/code", "/research", "/meetings"]) {
      await until(() => Boolean(rowOf(path)), `the ${path} row`)
      await until(() => dotted(path), `the ${path} row's mark`)
      const dot = rowOf(path).querySelector("[data-unread]")
      assert.ok(dot.classList.contains("bg-info"), `${path} wears the info blue`)
      assert.ok(dot.classList.contains("size-2"), `${path} wears the 8px marker`)
      assert.equal(rowOf(path).lastElementChild, dot, `${path} wears it at the row's end`)
      assert.ok(wordsOf(rowOf(path)).includes("New activity"), `${path} says it in words at rest`)
    }
  })
})

test("the collapsed rail's name carries the news, since a label overrides the words inside the link", async () => {
  // On the rail there is no end of the row and no visible name: the marker hangs on the leading
  // mark's corner, and the link's own label is the only thing a reader who hears the list has. A
  // row with news says so in its name; a row without keeps its bare label.
  await reset([bot, researchBot, meetingsBot], true)
  host({ missions: [missionOf("m-four", 500)], meetings: [meetingOf("mt-four", 500)] })
  await db.conversations.bulkPut([
    chatOf({ id: "chat-four", profileId: bot.id }),
    chatOf({ id: "sess-four", profileId: bot.id, projectId: "p1", title: "A session" }),
  ])
  acknowledgeRead("chat-four", 100)
  acknowledgeRead("sess-four", 100)
  acknowledgeRead("m-four", 100)
  acknowledgeRead("mt-four", 100)
  await mount(
    <MemoryRouter initialEntries={["/"]}>
      <ConversationList collapsed />
    </MemoryRouter>,
    async () => {
      for (const path of ["/chat", "/code", "/research", "/meetings"]) {
        await until(() => Boolean(rowOf(path)), `the ${path} rail row`)
        const label = rowOf(path).getAttribute("aria-label")
        assert.match(label, /, new activity$/, `${path}'s name says it has news`)
        assert.ok(rowOf(path).querySelector("[data-unread]"), `${path} also wears the mark`)
      }
    },
  )

  await reset([bot], true)
  host({ missions: [], meetings: [] })
  await mount(
    <MemoryRouter initialEntries={["/"]}>
      <ConversationList collapsed />
    </MemoryRouter>,
    async () => {
      for (const [path, label] of [
        ["/chat", "Chat"],
        ["/code", "Code"],
        ["/research", "Research"],
        ["/meetings", "Meetings"],
      ] as const) {
        await until(() => Boolean(rowOf(path)), `the ${path} rail row`)
        assert.equal(
          rowOf(path).getAttribute("aria-label"),
          label,
          `${path} with nothing to report keeps its bare name`,
        )
        assert.equal(dotted(path), false, `${path} draws no mark`)
      }
    },
  )
})

test("a status the account carries clears the row here, and an older one never moves it back", async () => {
  await reset()
  await db.conversations.put(chatOf({ id: "chat-2", profileId: bot.id }))
  acknowledgeRead("chat-2", 100)
  await mount(screen(), async () => {
    await until(async () => dotted(), "the dot before the account's status")
    // Another device read the chat: the account's status is one of the two facts the row's read
    // point is made of, so the dot goes even though this device's own mark stands where it was.
    await act(async () => adoptReadState({ "chat-2": 500 }))
    await until(async () => !dotted(), "the dot to clear on the account's status")
    assert.equal(readMark("chat-2"), 100, "a pulled status is never adopted into the marks")
    // A status only moves forward, so a pass that pulled an older one changes nothing.
    await act(async () => adoptReadState({ "chat-2": 200 }))
    assert.equal(readAt("chat-2"), 500, "the later status stands")
  })
})

test("opening a meeting reports its read status, which the news the row stops carrying", async () => {
  await reset([meetingsBot], true)
  host({ meetings: [meetingOf("mt-2", 500)] })
  await mount(
    <MemoryRouter initialEntries={["/meetings/mt-2"]}>
      <Routes>
        <Route path="/meetings/:id" element={<MeetingPage />} />
      </Routes>
    </MemoryRouter>,
    async () => {
      await until(async () => readAt("mt-2") === 500, "the meeting's read status")
      assert.equal(readMark("mt-2"), 500, "and this device's mark written by the read")
    },
  )
})

/**
 * The bot's host as the Routines row's dot reads it: Hermes's jobs route for the slow pass, and the
 * plugin's own routes for the screen's read. `state.failing` is the one fact a case moves.
 */
const failingJob = {
  id: "job-1",
  name: "Morning watch",
  schedule_display: "Every day at 7:00",
  enabled: true,
  failure_streak: 2,
  last_status: "error",
}
const healthyJob = { ...failingJob, failure_streak: 0, last_status: "ok" }

function jobHost(state: { failing: boolean }) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/info")) return json({ name: "gots", features: [] })
    if (url.pathname.endsWith("/api/jobs"))
      return json({ jobs: [state.failing ? failingJob : healthyJob] })
    if (url.pathname.endsWith("/plugins/gots/cron/runs")) return json({ jobs: {} })
    return json({})
  }) as typeof fetch
}

/**
 * Waits for the screen's own async work with React watching: the dot's pass answers after a mount,
 * and its write is an app update like any other rather than a stray one.
 */
const shown = (check: () => Promise<boolean>, what: string) => act(async () => until(check, what))

/**
 * The sidebar as the app mounts it: `ConversationList` with the routines pass armed beside it, the
 * way `AppShell` arms it. A phone keeps the list in a drawer, so the pass is the shell's and not the
 * list's, and a case that reads the Routines row mounts it here.
 */
function Sidebar({ collapsed }: { collapsed?: boolean }) {
  useRoutineDotPass()
  return <ConversationList collapsed={collapsed} />
}

/** The sidebar and the one Routines screen, so a press on the row lands where a reader's would. */
const sidebarAndScreen = () => (
  <MemoryRouter initialEntries={["/"]}>
    <Sidebar />
    <Routes>
      <Route path="/routines" element={<RoutinesScreen />} />
    </Routes>
  </MemoryRouter>
)

test("the Routines row wears the dot while a bot is failing, wears none once a read says it is not, and opening the screen does not clear it", async () => {
  await reset()
  const state = { failing: true }
  jobHost(state)
  // A clock this case moves by a full pace between visits: each mount's pass is due without waiting
  // ten minutes, and every answer written is newer than the one before it (the record keeps the
  // newer answer per bot).
  const clock = { now: 1_760_000_000_000 }
  const realNow = Date.now
  Date.now = () => clock.now
  try {
    // This device last asked before the visit, and found nothing: old enough that the mount is due
    // a pass, so the mark the row first wears is the pass's own answer.
    noteRoutineState(bot.id, [], clock.now - ROUTINE_DOT_MS - 1)

    await mount(sidebarAndScreen(), async () => {
      await shown(async () => Boolean(rowOf("/routines")), "the Routines row")
      await shown(async () => dotted("/routines"), "the row's mark, from the pass")
      const row = rowOf("/routines")
      const dot = row?.querySelector("[data-unread]")
      assert.ok(dot, "the row wears the mark while a routine is failing")
      assert.ok(
        dot.classList.contains("bg-destructive"),
        "in the destructive ink a failure wears, not the blue an unread chat wears",
      )
      assert.ok(!dot.classList.contains("bg-info"), "which is not the unread marker's colour")
      assert.equal(row?.lastElementChild, dot, "at the row's end, past its name")
      assert.ok(
        wordsOf(row).includes("A routine is failing"),
        "and at rest the words say the state it holds, not that it has news",
      )

      // Opening the screen reads every bot again and reports what it read; a read is not a clearance.
      await click(row)
      await shown(
        async () =>
          findAll('[data-slot="routine-rows"] a').some((one) =>
            wordsOf(one).includes("Morning watch"),
          ),
        "the screen's routine",
      )
      assert.equal(dotted("/routines"), true, "opening the screen does not clear the dot")
    })

    // The host recovers, a full pace after the screen's last read: only an answer that finds nothing
    // failing may take the mark away, and the next mount's pass is due.
    clock.now += ROUTINE_DOT_MS
    state.failing = false
    await mount(sidebarAndScreen(), async () => {
      await shown(async () => Boolean(rowOf("/routines")), "the Routines row")
      await shown(async () => !dotted("/routines"), "the dot to go once a pass reads nothing failing")
    })

    // On the rail there is no row end to hang the dot's words from, so the row's own name carries the
    // state — and it is a state, not news: "a routine is failing", never "new activity".
    clock.now += ROUTINE_DOT_MS
    state.failing = true
    await mount(
      <MemoryRouter initialEntries={["/"]}>
        <Sidebar collapsed />
      </MemoryRouter>,
      async () => {
        await shown(async () => Boolean(rowOf("/routines")), "the Routines rail row")
        await shown(async () => dotted("/routines"), "the rail row's mark")
        assert.equal(
          rowOf("/routines")?.getAttribute("aria-label"),
          "Routines, a routine is failing",
          "the rail says the state the row holds, not that it has news",
        )
      },
    )
  } finally {
    Date.now = realNow
  }
})
