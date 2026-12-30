/**
 * The Chat list: one screen of every enabled bot's chats and rooms, at `/chat`.
 *
 * It is the shared list body (`components/chat/chat-list.tsx`) with the app's own words and pills —
 * "Chat" over the list and nothing leading to a bot, the five pills All, Unread, Archived, Chats and
 * Rooms, and no Routines pill, since a run is not a conversation — and its rows are every enabled
 * bot's chats and the rooms they seat, read as one list. A bot's **Main** is no row of it (G7), and a
 * room two bots seat is one row, drawn once, carrying the first bot asked that seats it. The order is
 * flat: the pins on top in the order they were made, then everything else by when each chat last moved
 * at all — the row's `latest` clock, the Side Chat List's, and not the reply's `at` — with no day
 * heading over them.
 *
 * The first case draws the app's own route table, so the address itself is what is under test: a
 * build without `/chat` lands on the chat screen's fallback and this list is nowhere.
 *
 * A row is its bot's, drawn the way Code's rows are: what the row *is* takes the disc — a chat's
 * bubble, Main's home — and the bot's face stands on the
 * corner, where a wait's alert and a working run's spinner leave it too; a room keeps its members'
 * cluster in the disc's place. No row draws the bot's name as words, so the search is what finds a
 * chat by it: the label the query puts on each row is read beside the title and line.
 *
 * A routine's run is no row of it, and a record an older plugin published for one is left out (ADR
 * 0210).
 *
 * The strip over the rows answers the pills with them (ADR 0211): Unread stands only the bots with
 * something unread, a pill keeping nothing stands no bot, and All keeps everyone.
 *
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes, useLocation } from "react-router"

import { AppRoutes } from "@/App"
import { CHATS_PATH, NEW_CHAT_PATH, NEW_ROOM_PATH } from "@/lib/list-screens"
import { readBotChats, readBotsChats } from "@/lib/chat-rows"
import { db, type Conversation } from "@/lib/db"
import { acknowledgeRead } from "@/lib/read-state"
import { ChatsPage } from "@/routes/chats"

import {
  Nav,
  Path,
  botProfile,
  click,
  connection,
  find,
  findAll,
  findText,
  json,
  missing,
  mount,
  nav,
  path,
  seedSettings,
  text,
  type,
  until,
  wordsOf,
} from "./component-kit.tsx"

/**
 * Two bots on one host: a room's members are Hermes profiles on the Host that holds the room, so the
 * pair a room seats has to answer at one origin.
 */
const alpha = botProfile("shared", {
  id: "bot-a",
  botId: "crumb",
  name: "Alpha",
  hermesProfile: "alpha",
  createdAt: 1,
})
const beta = botProfile("shared", {
  id: "bot-b",
  botId: "bubble",
  name: "Beta",
  hermesProfile: "beta",
  createdAt: 2,
})

/** A chat's rows: what was said in it, oldest first, each dated when it landed. */
interface Said {
  content: string
  at: number
  role?: "assistant" | "user"
}

interface Seed {
  id: string
  profileId: string
  title: string
  /** The record's own clock. */
  at: number
  pinned?: boolean
  /** The bot's own Main thread: permanent, and no row of this list. */
  main?: boolean
  /** A room both bots seat: the Host's record, read once for the list. */
  room?: boolean
  /** Put away by the reader: a row only the Archived pill draws. */
  archived?: boolean
  /** A reply that waits on the reader: the question its newest row asked. */
  waits?: "clarify"
  /** The newest reply is still arriving, so the row has a run in flight to draw. */
  streaming?: boolean
  /** A run an older plugin published as a record: no row of any list (ADR 0210). */
  routine?: string
  /** A room whose log ends asking the reader: the member named in the needs-you line. */
  needs?: string
  said?: Said[]
}

const MAIN = "main-a"
const ROOM = "den"

async function seed(chats: Seed[]) {
  await seedSettings({ activeProfileId: alpha.id })
  await db.profiles.clear()
  await db.profiles.bulkPut([alpha, beta])
  await db.conversations.clear()
  await db.messages.clear()
  await db.conversations.bulkPut(
    chats.map((one) => ({
      id: one.id,
      profileId: one.profileId,
      title: one.title,
      pinned: one.pinned,
      ...(one.main ? { main: true } : {}),
      ...(one.archived ? { archived: true } : {}),
      ...(one.room
        ? {
            room: {
              id: `room-${one.id}`,
              members: [
                { memberId: "m-alpha", profile: "alpha", handle: "alpha", displayName: "Alpha" },
                { memberId: "m-beta", profile: "beta", handle: "beta", displayName: "Beta" },
              ],
            },
          }
        : {}),
      hermesSessionId: `gots-${one.id}`,
      createdAt: one.at,
      updatedAt: one.at,
      // A seeded chat settled as of its last moment: the run that said its last row stopped here.
      newsAt: one.at,
      changedAt: one.at,
      ...(one.routine ? { routine: true, line: one.routine } : {}),
      // The mark is stamped at the record's own clock, so the list does not read the room's page for
      // a row whose log this device is already said to have drawn.
      ...(one.needs ? { roomNeeds: { at: one.at, seq: 2, name: one.needs } } : {}),
    })),
  )
  await db.messages.bulkPut(
    chats.flatMap((one) => {
      const said = one.said ?? []
      const newest = said.length - 1
      return said.map((row, index) => ({
        id: `${one.id}-${index}`,
        conversationId: one.id,
        role: row.role ?? ("assistant" as const),
        content: row.content,
        status: (one.streaming && index === newest ? "streaming" : "done") as "streaming" | "done",
        createdAt: row.at,
        ...(one.waits && index === newest
          ? {
              clarify: {
                runId: "run-1",
                clarifyId: "ask-1",
                questions: [{ id: "q1", question: row.content }],
              },
            }
          : {}),
      }))
    }),
  )
  globalThis.fetch = (async () => json({})) as typeof fetch
}

/**
 * The device this list is read over: two bots, each with a chat, a bot's Main, a shared room, and a
 * pin on the oldest chat of the second bot. `trip` has the newest *word* (the reader's own, at 400)
 * while `notes` has the newest reply (350), so an order read by the reply's clock and one read by
 * when the chat last moved part ways — and the list is the one that follows the move.
 */
const device = (): Seed[] => [
  {
    id: MAIN,
    profileId: alpha.id,
    title: "Bot Chat",
    at: 900,
    main: true,
    said: [{ content: "Morning", at: 900 }],
  },
  {
    id: "trip",
    profileId: alpha.id,
    title: "Trip to Lisbon",
    at: 300,
    said: [
      { content: "Booked the flights", at: 300 },
      { content: "Lovely, thanks", at: 400, role: "user" },
    ],
  },
  {
    id: "notes",
    profileId: beta.id,
    title: "Notes from the call",
    at: 350,
    said: [{ content: "Move the standup an hour later", at: 350 }],
  },
  {
    id: "recipe",
    profileId: beta.id,
    title: "Recipe",
    at: 100,
    pinned: true,
    said: [{ content: "Salt first, then the stock", at: 100 }],
  },
  { id: ROOM, profileId: alpha.id, title: "The Den", at: 50, room: true },
]

/** The chats the list draws, in the order it draws them. */
const rowIds = () =>
  findAll('[data-slot="chat-rows"] a[href^="/c/"]').map((row) =>
    (row.getAttribute("href") ?? "").slice(3),
  )
const rowOf = (id: string) =>
  findAll('[data-slot="chat-rows"] a[href^="/c/"]').find(
    (row) => row.getAttribute("href") === `/c/${id}`,
  ) ?? null
/** The bot strip's doors, in the order it draws them: each tile is a door into its bot. */
const strip = () => findAll('[data-slot="bot-tile"]')
const tileOf = (id: string) => strip().find((tile) => tile.getAttribute("data-bot") === id) ?? null

/** The mark a row wears where a chat's disc stands: the disc, or a room's cluster in its place. */
const markOf = (id: string) =>
  rowOf(id)?.querySelector('[data-slot="row-mark"] > span > :first-child') ?? null
/** The face on the mark's corner: the bot a chat row belongs to, in every state. */
const cornerLabel = (id: string) =>
  rowOf(id)
    ?.querySelector('[data-slot="row-mark"] span.absolute [role="img"]')
    ?.getAttribute("aria-label") ?? null
const filterPill = (label: string) =>
  findAll('[role="group"][aria-label="Filter chats"] button').find(
    (one) => (one.textContent ?? "").trim() === label,
  ) ?? null
const pills = () =>
  findAll('[role="group"][aria-label="Filter chats"] button').map((one) =>
    (one.textContent ?? "").trim(),
  )
const bar = (slot: string) => findAll(`[data-slot="header-${slot}"]`)[0] ?? null

test("every bot's chats and rooms, once, newest first", async () => {
  await seed(device())
  await mount(
    <MemoryRouter initialEntries={["/chat"]}>
      <Path />
      <Nav />
      <AppRoutes />
    </MemoryRouter>,
    async () => {
      await until(async () => rowIds().length > 1, "every bot's chats and rooms")
      assert.deepEqual(
        rowIds(),
        ["recipe", "trip", "notes", ROOM],
        "the pin on top, then by when each chat last moved at all",
      )
      // The order is the one the row's `latest` clock makes: `trip`'s reply (300) is older than
      // `notes`' (350), and the reader's own word in `trip` (400) is what puts it first.
      assert.ok(
        (rowOf("trip")!.compareDocumentPosition(rowOf("notes")!) &
          Node.DOCUMENT_POSITION_FOLLOWING) !==
          0,
        "the chat last moved at all stands above one whose reply is newer",
      )
      // Both bots' chats are rows of the one list.
      assert.ok(rowOf("trip") && rowOf("notes"), "rows of two bots, in one list")
      // A room two bots seat is one row, not one per bot.
      assert.equal(
        rowIds().filter((id) => id === ROOM).length,
        1,
        "a room seated by both bots is drawn once",
      )
      // A bot's Main is not a row of this list, however new it is.
      assert.ok(
        missing(`[data-slot="chat-rows"] a[href="/c/${MAIN}"]`),
        "and no bot's Main among the rows",
      )
      // The bots stand over the list as one row of doors (G1): each its picture over its name, A–Z by
      // the name this device says for it, and each a way into the bot's chat — the Main's own address
      // where this device holds one, the bot's doorway where it does not (ADR 0222).
      assert.deepEqual(
        strip().map((tile) => tile.getAttribute("href")),
        [`/c/${MAIN}`, `/b/${beta.id}`],
        "the bots, A–Z by name, each a way into its chat",
      )
      assert.deepEqual(strip().map(wordsOf), ["Alpha", "Beta"], "each tile says the bot's name")
      assert.deepEqual(
        strip().map((tile) => tile.querySelector('[role="img"]')?.getAttribute("aria-label")),
        ["Crumb", "Bubble"],
        "and wears the bot's own picture",
      )

      // The bar names the list, and nothing on it leads to a bot: no face, no title link, and the one
      // control trailing it is the `…` that links a host — the runs switch it used to hold is gone
      // with the runs.
      assert.equal(wordsOf(bar("title")), "Chat", "the bar's own word")
      assert.ok(missing('[data-slot="header-title"] a'), "and not a link to a bot")
      assert.ok(missing('[data-slot="header-row"] img'), "with no bot's face beside it")
      assert.ok(missing('[data-slot="header-actions"] a'), "and no way to a bot trailing it")
      assert.deepEqual(
        findAll('[data-slot="header-actions"] button').map((one) => one.getAttribute("aria-label")),
        ["Chat options"],
        "one `…` of its own, which links a host",
      )

      // The five pills this list holds, and no Routines among them.
      assert.deepEqual(
        pills(),
        ["All", "Unread", "Archived", "Chats", "Rooms"],
        "the five, in order",
      )
      await click(filterPill("Rooms"))
      await until(async () => rowIds().length === 1, "the room the pill keeps")
      assert.deepEqual(rowIds(), [ROOM], "and a pill narrows the rows it names")
    },
  )
})

/**
 * The device the tiles' news is read over: each bot's Main, one with a word the reader has not read
 * and one read up to its newest — and a side chat of the read one that moved later still, since a
 * bot's news is its Main's and nothing else's (Q3).
 */
const manned = (): Seed[] => [
  {
    id: MAIN,
    profileId: alpha.id,
    title: "Bot Chat",
    at: 900,
    main: true,
    said: [{ content: "Morning", at: 900 }],
  },
  {
    id: "main-b",
    profileId: beta.id,
    title: "Bot Chat",
    at: 350,
    main: true,
    said: [{ content: "Afternoon", at: 350 }],
  },
  {
    id: "later-b",
    profileId: beta.id,
    title: "Later",
    at: 800,
    said: [{ content: "Something new", at: 800 }],
  },
]

test("a bot's tile wears the dot for its own Main's news and for nothing else", async () => {
  await seed(manned())
  // Alpha's Main moved after the reader last had it in front of them; Beta's is read up to its newest
  // word, and the side chat that moved after it is no part of the dot. A Main read nowhere is behind
  // nothing, as no dot anywhere in the app is (ADR 0110).
  acknowledgeRead(MAIN, 800)
  acknowledgeRead("main-b", 350)
  await mount(screen(), async () => {
    await until(async () => strip().length === 2, "the bots over the list")
    assert.ok(
      tileOf(alpha.id)?.querySelector("[data-unread]"),
      "a bot whose Main is unread wears the app's dot",
    )
    assert.equal(
      tileOf(alpha.id)?.getAttribute("aria-label"),
      "Alpha, new activity",
      "and says so in the one name it is spoken as",
    )
    assert.equal(
      tileOf(beta.id)?.querySelector("[data-unread]"),
      null,
      "a bot whose Main is read wears none, whatever moved in its other chats",
    )
    assert.equal(
      tileOf(beta.id)?.getAttribute("aria-label"),
      null,
      "and is spoken as its name alone",
    )
  })
})

/**
 * The bots over the rows answer the pill too (ADR 0211). The strip is a map of the doors under the
 * rows, so a pill that narrows the rows narrows the doors: under Unread the one bot whose chat is
 * unread stands, the one whose chats are all read does not, and a pill keeping nothing stands no bot
 * at all. All is the pill that keeps every bot, which is where a bot with nothing to show is reached.
 */
const split = (): Seed[] => [
  {
    id: "read-a",
    profileId: alpha.id,
    title: "Read through",
    at: 300,
    said: [{ content: "That is done", at: 300 }],
  },
  {
    id: "new-b",
    profileId: beta.id,
    title: "Something new",
    at: 200,
    said: [{ content: "Have a look", at: 200 }],
  },
  {
    id: "packed-b",
    profileId: beta.id,
    title: "Packed away",
    at: 100,
    archived: true,
    said: [{ content: "Old news", at: 100 }],
  },
]

test("a pill narrows the bots over the rows", async () => {
  await seed(split())
  // Alpha's one chat is read up to its newest word; Beta's newest chat is not.
  acknowledgeRead("read-a", 300)
  acknowledgeRead("new-b", 100)
  await mount(screen(), async () => {
    await until(async () => strip().length === 2, "the bots over the list")
    await click(filterPill("Unread"))
    await until(async () => rowIds().length === 1, "the chat the pill keeps")
    assert.deepEqual(rowIds(), ["new-b"], "the pill keeps the unread chat")
    assert.deepEqual(
      strip().map((tile) => tile.getAttribute("data-bot")),
      [beta.id],
      "and stands the one bot holding it, and no other",
    )

    await click(filterPill("Archived"))
    await until(async () => rowIds().length === 1, "the archived chat")
    assert.deepEqual(rowIds(), ["packed-b"], "Archived keeps what was put away")
    assert.deepEqual(
      strip().map((tile) => tile.getAttribute("data-bot")),
      [beta.id],
      "and the bot holding it",
    )

    // A pill the device holds nothing for stands no bot: the strip goes with the rows.
    await click(filterPill("Rooms"))
    await until(async () => rowIds().length === 0, "the rooms the device has none of")
    assert.equal(strip().length, 0, "no bot stands over an empty pill")

    // All keeps every bot, including the one the pill before left with no rows of its own.
    await click(filterPill("All"))
    await until(async () => rowIds().length === 2, "the rows nobody archived")
    assert.deepEqual(
      strip().map((tile) => tile.getAttribute("data-bot")),
      [alpha.id, beta.id],
      "and every bot stands again",
    )
  })
})

/**
 * A tile is a way into the bot's chat (ADR 0211, ADR 0222): the Main's own address where this device
 * holds one, which opens it without asking anyone; the bot's doorway where it holds none, which asks
 * the host to mint a Main. A press over a chat that exists mints nothing either way.
 */
test("a bot's tile opens its chat and mints nothing over one it has", async () => {
  await seed(device())
  await mount(
    <MemoryRouter initialEntries={["/chat"]}>
      <Path />
      <Nav />
      <AppRoutes />
    </MemoryRouter>,
    async () => {
      await until(async () => strip().length === 2, "the bots over the list")
      assert.equal(
        tileOf(alpha.id)?.getAttribute("href"),
        `/c/${MAIN}`,
        "a tile opens the chat this device holds, at that chat's own address",
      )
      assert.equal(
        tileOf(beta.id)?.getAttribute("href"),
        `/b/${beta.id}`,
        "and the bot with no chat is still its doorway's",
      )
      assert.equal(tileOf(alpha.id)?.getAttribute("aria-pressed"), null, "a door is no state")
      const before = await db.conversations.count()
      await click(tileOf(alpha.id))
      await until(async () => path() === `/c/${MAIN}`, "the bot's Main")
      assert.equal(
        await db.conversations.count(),
        before,
        "and no chat is minted over one that exists",
      )
    },
  )
})

/**
 * A tile is plain at rest (ADR 0211): its face and its name are the whole of what it is, and a
 * background under every one of them read as a band of cards lying over the list. It takes one on
 * hover, under a mouse, and on focus, from a keyboard, so the tile a press lands on is the one the
 * eye can see. The small card keeps its background, since there it is what marks a choice.
 */
test("a bot's tile is plain until it is pointed at", async () => {
  await seed(device())
  await mount(screen(), async () => {
    await until(async () => strip().length === 2, "the bots over the list")
    const classes = tileOf(alpha.id)?.getAttribute("class") ?? ""
    assert.doesNotMatch(classes, /\bbg-card\b/, "no card under a tile at rest")
    assert.match(classes, /\bhover:bg-muted\b/, "a background under the mouse")
    assert.match(classes, /\bfocus-visible:bg-muted\b/, "and under the keyboard's focus")
  })
})

/**
 * The chats and rooms the list draws stand under a heading that names them (G2): one word over the
 * rows, and none while a pill keeps nothing — a heading over an empty list names nothing.
 */
test("the chats stand under a Threads heading", async () => {
  await seed(device())
  await mount(screen(), async () => {
    await until(async () => rowIds().length === 4, "every bot's chats and rooms")
    const heading = find('section[aria-label="Threads"] h2')
    assert.ok(heading, "a heading over the rows")
    assert.equal(wordsOf(heading).includes("Threads"), true, "that says what the rows are")
    // The heading carries the count it names, as the Side Chat List's heading does.
    assert.equal(wordsOf(heading).includes("4"), true, "with the rows it names counted beside it")
    await click(filterPill("Archived"))
    await until(async () => rowIds().length === 0, "the rows the pill keeps")
    assert.ok(
      missing('section[aria-label="Threads"] h2'),
      "no heading over rows the list is not drawing",
    )
  })
})

/** The list at its own address, with a stub in the place a chat opens. */
const screen = () => (
  <MemoryRouter initialEntries={["/chat"]}>
    <Path />
    <Nav />
    <Routes>
      <Route path="chat" element={<ChatsPage />} />
      <Route path="c/:id" element={<p data-chat />} />
    </Routes>
  </MemoryRouter>
)

test("the search narrows by a title, a line or the bot's name, and a row opens its chat", async () => {
  await seed(device())
  await mount(screen(), async () => {
    await until(async () => rowIds().length === 4, "every bot's chats and rooms")
    // At the one-pane width the field is the foot's: the circle opens it, as it does on a bot's list.
    await click(find("[data-search-toggle]"))
    await until(async () => Boolean(find("#chats-search")), "the foot's field")
    await type(find("#chats-search"), "standup")
    await until(async () => rowIds().length === 1, "the row the line keeps")
    assert.deepEqual(rowIds(), ["notes"], "a line is searched, as a bot's list searches it")
    await type(find("#chats-search"), "recipe")
    await until(async () => rowIds().length === 1, "the row the title keeps")
    assert.deepEqual(rowIds(), ["recipe"], "and so is a title")
    // A row draws no bot name, so the bot's name is the one word left to find its chats by: the label
    // the query puts on each row (`useBotRows`), read here off the screen rather than the rule. The
    // matcher is Code's, forgiving of letters in order (ADR 0097), so another bot's row can trail a
    // loose match — what this reads is that the bot's own rows are the ones kept first, in the list's
    // order.
    await type(find("#chats-search"), "alpha")
    await until(async () => rowIds()[0] === "trip", "the rows the bot's name keeps")
    assert.deepEqual(
      rowIds().slice(0, 2),
      ["trip", ROOM],
      "the bot's name keeps its own chat and the room it seats, above anything it only scatters into",
    )
    await type(find("#chats-search"), "beta")
    await until(async () => rowIds().length === 4, "the rows the other bot's name keeps")
    assert.deepEqual(
      rowIds().slice(0, 2),
      ["recipe", "notes"],
      "and the other bot's name keeps its rows, the pinned one still on top",
    )
    await type(find("#chats-search"), "")

    await until(async () => rowIds().length === 4, "the whole list again")
    await click(rowOf("notes"))
    await until(async () => path() === "/c/notes", "the chat the row opens")
    assert.equal(nav(), "PUSH:/c/notes", "a push: the list stays the rung behind it")
  })
})

/**
 * The device the row's identity is read over: a quiet chat of each bot, a wait, a run in flight, a
 * routine's delivery, and the room both bots seat. Their titles and lines name neither bot, so a row's
 * words say nothing the face is saying.
 */
const identity = (): Seed[] => [
  {
    id: "calm",
    profileId: alpha.id,
    title: "Trip to Lisbon",
    at: 400,
    said: [{ content: "Booked the flights", at: 400 }],
  },
  {
    id: "asking",
    profileId: beta.id,
    title: "Notes from the call",
    at: 300,
    waits: "clarify",
    said: [{ content: "Shall I send it?", at: 300 }],
  },
  {
    id: "working",
    profileId: alpha.id,
    title: "Recipe",
    at: 200,
    streaming: true,
    said: [{ content: "Salt first, then the stock", at: 200 }],
  },
  {
    id: "nightly",
    profileId: beta.id,
    title: "Nightly tidy",
    at: 100,
    routine: "Tidied 14 files",
  },
  { id: ROOM, profileId: alpha.id, title: "The Den", at: 50, room: true },
]

test("a chat's disc keeps its icon and its bot stands on the corner", async () => {
  await seed(identity())
  await mount(screen(), async () => {
    await until(async () => rowIds().length === 4, "every bot's chats and rooms")

    // A chat at rest is drawn as Code's rows and a routine's are: what it is takes the disc, and
    // whose it is stands on the corner.
    assert.ok(
      markOf("calm")?.querySelector("svg.lucide-message-circle"),
      "a quiet chat wears the chat's bubble in the disc",
    )
    assert.equal(cornerLabel("calm"), "Alpha", "with its bot's face on the corner")
    assert.match(
      markOf("calm")?.getAttribute("class") ?? "",
      /\bbg-muted\b/,
      "and the app's grey disc, since a quiet row wants nothing of the reader",
    )

    // The three states take the disc, and the face never leaves the corner.
    assert.ok(markOf("asking")?.querySelector("svg.lucide-circle-alert"), "a wait takes the disc")
    assert.equal(cornerLabel("asking"), "Beta", "and its bot's face stays on the corner")
    assert.ok(
      markOf("working")?.querySelector('[data-slot="spinner"]'),
      "a working run takes the disc",
    )
    assert.equal(cornerLabel("working"), "Alpha", "and its bot's face stays on the corner")
    // A run an older plugin published is no row at all: the routines section is where a run is read.
    assert.ok(missing('a[href="/c/nightly"]'), "a routine's record draws no row")

    // A room is nobody's bot, so its cluster of members stands where a face would, and the cluster is
    // the row's one named picture.
    assert.equal(
      markOf(ROOM)?.querySelectorAll("[data-room-faces] img").length,
      2,
      "a room keeps its members' faces in the mark's place",
    )
    assert.equal(
      markOf(ROOM)?.getAttribute("aria-label"),
      "Alpha, Beta",
      "as one picture named for them",
    )
    assert.equal(cornerLabel(ROOM), null, "and no bot's face on its corner")

    // The face is the name: no row draws the bot's name as words, so nothing says it twice.
    for (const id of ["calm", "asking", "working"])
      assert.doesNotMatch(wordsOf(rowOf(id)), /\bAlpha\b|\bBeta\b/, `no bot name in ${id}'s row`)
  })
})

test("a run an older plugin published is no row of the list", async () => {
  await seed(identity())
  await mount(screen(), async () => {
    await until(async () => rowIds().length === 4, "every bot's chats and rooms")
    assert.ok(missing('a[href="/c/nightly"]'), "the run's record is no row")
    assert.deepEqual(
      findAll('[data-slot="header-actions"] button').map((one) => one.getAttribute("aria-label")),
      ["Chat options"],
      "and only the list's own `…` trails the bar, which hides no run",
    )
    // The search cannot find one either, since the row was never drawn to be found.
    await click(find("[data-search-toggle]"))
    await until(async () => Boolean(find("#chats-search")), "the foot's field")
    await type(find("#chats-search"), "nightly")
    await until(async () => rowIds().length === 0, "the search over a row that is not here")
    assert.match(text(), /No chats match\./, "a run's title answers no search")
  })
})

/**
 * A row draws no bot name, so the name it *announces* is the one word left for a screen reader — and
 * it has to be the name this device calls the bot, the one the search and the pickers use (ADR 0258).
 * Two hosts seal "Hermes", and both read "Hermes": the host a list says is its heading's, never a
 * row's.
 */
test("a row announces the bot's own name, not a host beside it", async () => {
  const hostA = botProfile("host-a", {
    id: "bot-a",
    botId: "crumb",
    name: "Hermes",
    hermesProfile: "a",
    createdAt: 1,
  })
  const hostB = botProfile("host-b", {
    id: "bot-b",
    botId: "bubble",
    name: "Hermes",
    hermesProfile: "b",
    createdAt: 2,
  })
  await seedSettings({ activeProfileId: hostA.id })
  await db.profiles.clear()
  await db.profiles.bulkPut([hostA, hostB])
  await db.conversations.clear()
  await db.messages.clear()
  await db.conversations.bulkPut([
    {
      id: "rest",
      profileId: hostA.id,
      title: "Trip to Lisbon",
      hermesSessionId: "s-rest",
      createdAt: 10,
      updatedAt: 20,
      changedAt: 20,
    },
    {
      id: "waits",
      profileId: hostB.id,
      title: "Notes from the call",
      hermesSessionId: "s-waits",
      createdAt: 10,
      updatedAt: 30,
      changedAt: 30,
    },
  ])
  await db.messages.bulkPut([
    {
      id: "rest-said",
      conversationId: "rest",
      role: "assistant" as const,
      content: "Booked the flights",
      status: "done" as const,
      createdAt: 20,
    },
    {
      id: "waits-said",
      conversationId: "waits",
      role: "assistant" as const,
      content: "Shall I send it?",
      status: "done" as const,
      createdAt: 30,
      clarify: {
        runId: "run-1",
        clarifyId: "ask-1",
        questions: [{ id: "q1", question: "Shall I send it?" }],
      },
    },
  ])
  globalThis.fetch = (async () => json({})) as typeof fetch
  await mount(screen(), async () => {
    await until(async () => rowIds().length === 2, "both bots' chats")
    assert.equal(
      cornerLabel("rest"),
      "Hermes",
      "the face on a quiet row's corner announces the name the app says for that bot",
    )
    assert.equal(
      cornerLabel("waits"),
      "Hermes",
      "and so does the face a state leaves on the corner: two namesakes read alike",
    )
  })
})

/**
 * The list reads the tails of the newest fifty rows it draws — and a bot's **Main** is no row of it
 * (G7), so a Main must spend none of those slots: a slot spent on one is a chat the reader can see
 * drawn with no line at all.
 *
 * Three bots' Mains are the newest records on the device here, over fifty chats of one bot: on a read
 * that tailed the merged set and dropped Mains afterwards, the three oldest chats drew no line.
 */
test("a bot's Main spends none of the slots the list reads a tail in", async () => {
  const third = botProfile("shared", {
    id: "bot-c",
    botId: "pixel",
    name: "Gamma",
    hermesProfile: "gamma",
    createdAt: 3,
  })
  const chats: Seed[] = Array.from({ length: 50 }, (_, n) => ({
    id: `c-${n}`,
    profileId: alpha.id,
    title: `Chat ${n}`,
    at: 10 + n,
    said: [{ content: `Said ${n}`, at: 10 + n }],
  }))
  const mains: Seed[] = [alpha, beta, third].map((bot, n) => ({
    id: `main-${bot.id}`,
    profileId: bot.id,
    title: "Bot Chat",
    at: 900 + n,
    main: true,
    said: [{ content: "A word in Main", at: 900 + n }],
  }))
  await seed([...chats, ...mains])
  await db.profiles.put(third)
  await mount(screen(), async () => {
    await until(async () => rowIds().length === 50, "the fifty chats the list draws")
    const lines = findAll('[data-slot="chat-rows"] a[href^="/c/"] [data-slot="row-line"]').map(
      wordsOf,
    )
    assert.equal(lines.length, 50, "one line for every row drawn")
    assert.deepEqual(
      lines.filter((line) => line === "No messages yet"),
      [],
      "and every one of them read its tail: no Main spent a slot",
    )
    assert.ok(
      rowIds().every((id) => !mains.some((main) => main.id === id)),
      "while no bot's Main is drawn at all",
    )
  })
})

/**
 * A room's disc is its members' faces — the cluster is the app's mark for a room, not a bot's face —
 * so a room that needs the reader draws no alert over it. What it says instead is the sentence, in the
 * warning line where the line stands: the same anatomy a chat's wait wears, minus the icon it has no
 * face to move to the corner.
 */
test("a room that needs the reader keeps its cluster and says so in the warning line", async () => {
  await seed([
    { id: ROOM, profileId: alpha.id, title: "The Den", at: 50, room: true, needs: "Beta" },
  ])
  await mount(screen(), async () => {
    await until(async () => rowIds().length === 1, "the room's row")
    await until(
      async () => /Beta needs you — reply in the room\./.test(wordsOf(rowOf(ROOM))),
      "the room's needs-you line",
    )
    assert.equal(
      markOf(ROOM)?.querySelectorAll("[data-room-faces] img").length,
      2,
      "the cluster stands in the mark's place",
    )
    assert.equal(
      markOf(ROOM)?.querySelector("svg.lucide-circle-alert"),
      null,
      "and no alert takes a disc a room does not have",
    )
    assert.match(
      wordsOf(rowOf(ROOM)),
      /Beta needs you — reply in the room\./,
      "while the line says what the room needs",
    )
    assert.match(
      rowOf(ROOM)?.querySelector('[data-slot="row-line"]')?.getAttribute("class") ?? "",
      /\btext-warning\b/,
      "in the warning tone every wait is drawn in",
    )
  })
})

/**
 * A bot turned off on this device: it draws no row, and it is no answer to "which bot?" either. The
 * other two bots are the ones the list already draws.
 */
const gamma = botProfile("shared", {
  id: "bot-c",
  botId: "pixel",
  name: "Gamma",
  hermesProfile: "gamma",
  createdAt: 3,
  disabled: true,
})

/**
 * The host this screen is read over: one that advertises a room can be made, so the foot offers New
 * room beside New chat. Nothing else is asked of it — the rows are this device's own records.
 */
const roomsHost = (async (input: RequestInfo | URL) => {
  const url = new URL(String(input))
  if (url.pathname.endsWith("/plugins/gots/info"))
    return json({ name: "gots", features: ["chats", "rooms", "rooms_write"] })
  return json({})
}) as typeof fetch

/** The screen a pick lands on: the state the move carried there, so a test reads the bot it kept. */
const Landed = () => <p data-landed>{JSON.stringify(useLocation().state)}</p>

/** The list at its own address, with what each of the foot's picks opens standing in for a screen. */
const startScreen = () => (
  <MemoryRouter initialEntries={["/chat"]}>
    <Path />
    <Nav />
    <Routes>
      <Route path="chat" element={<ChatsPage />} />
      <Route path="c/:id" element={<Landed />} />
      <Route path="new-chat" element={<Landed />} />
      <Route path="new-room" element={<Landed />} />
    </Routes>
  </MemoryRouter>
)

/** The foot's own `+`, and the two picks it rises above it. */
const newMenu = () => find("[data-new-menu]")
const pick = (label: string) => find(`[data-picks] [aria-label="${label}"]`)

/** The state a landing screen was handed, read back as the object the app wrote. */
const landed = () => JSON.parse(find("[data-landed]")?.textContent ?? "null")

test("New chat opens the new chat screen", async () => {
  await seed(device())
  const before = await db.conversations.count()
  await mount(startScreen(), async () => {
    await until(async () => rowIds().length === 4, "every bot's chats and rooms")
    assert.equal(await db.conversations.count(), before, "nothing is made by drawing the list")

    await click(newMenu())
    await click(pick("New chat"))
    await until(async () => path() === NEW_CHAT_PATH, "the New chat screen")
    assert.equal(nav(), `PUSH:${NEW_CHAT_PATH}`, "a push: the Chat list stays the rung behind it")
    assert.ok(missing("[data-bot-picker]"), "and no bot is asked for before it opens")
    assert.equal(await db.conversations.count(), before, "the press writes nothing")
  })
})

test("New room opens the room screen, with no bot asked for from the foot", async () => {
  await seed(device())
  // The bots on a host that answers rooms, so the foot offers New room at all.
  await db.profiles.bulkPut([
    { ...alpha, ...connection("starting") },
    { ...beta, ...connection("starting") },
    gamma,
  ])
  globalThis.fetch = roomsHost
  await mount(startScreen(), async () => {
    await until(async () => rowIds().length === 4, "every bot's chats and rooms")
    const held = await db.conversations.count()

    await until(async () => Boolean(pick("New room")), "the foot's New room")
    await click(newMenu())
    await click(pick("New room"))
    await until(async () => path() === NEW_ROOM_PATH, "the room screen New room opens")
    assert.equal(nav(), `PUSH:${NEW_ROOM_PATH}`, "a push: the Chat list stays the rung behind it")
    assert.ok(missing("[data-bot-picker]"), "and no bot is asked for from the foot")
    assert.equal(await db.conversations.count(), held, "a room is made by that screen, not here")
    assert.deepEqual(
      landed(),
      { from: CHATS_PATH },
      "and the list it came from rides the state, so the way back lands on Chat",
    )
  })
})

/**
 * The reads `fn` makes of the conversations table, by the door it came through: one walk of the
 * `updatedAt` index is `{ where: 0, orderBy: 1 }`, and a read per bot is one `where` each. The gates
 * count the table's own doors rather than the rows, so the number is the work a list's read costs.
 */
async function conversationReads(fn: () => Promise<unknown>) {
  const table = db.conversations
  const count = { where: 0, orderBy: 0 }
  const real = { where: table.where, orderBy: table.orderBy }
  table.where = function (...args: unknown[]) {
    count.where += 1
    return (real.where as (...one: unknown[]) => unknown).apply(table, args)
  } as typeof table.where
  table.orderBy = function (...args: unknown[]) {
    count.orderBy += 1
    return (real.orderBy as (...one: unknown[]) => unknown).apply(table, args)
  } as typeof table.orderBy
  try {
    await fn()
  } finally {
    Reflect.deleteProperty(table, "where")
    Reflect.deleteProperty(table, "orderBy")
  }
  return count
}

test("the merged read is one walk of the index, and keeps the order it holds", async () => {
  // Two bots' chats, one instant they share — the walk breaks the tie by id, descending, exactly as
  // the sort it replaces did — and two records no list draws: a chat the host marked hidden, and a
  // project session. The set's order is the index's, which is what lets one walk answer every bot.
  await seed([
    { id: "alpha-old", profileId: alpha.id, title: "Alpha old", at: 100 },
    { id: "tie-alpha", profileId: alpha.id, title: "Alpha tie", at: 300 },
    { id: "beta-new", profileId: beta.id, title: "Beta new", at: 400 },
    { id: "tie-beta", profileId: beta.id, title: "Beta tie", at: 300 },
  ])
  await db.conversations.bulkPut([
    {
      id: "hidden",
      profileId: beta.id,
      title: "Worked in, unasked",
      hermesSessionId: "gots-hidden",
      hidden: true,
      createdAt: 1,
      updatedAt: 500,
      changedAt: 1,
    },
    {
      id: "session",
      profileId: alpha.id,
      projectId: "project-1",
      title: "A session",
      hermesSessionId: "gots-session",
      createdAt: 1,
      updatedAt: 450,
      changedAt: 1,
    },
  ])
  const order = (rows: readonly Conversation[]) => rows.map((row) => row.id)

  let merged: Conversation[] = []
  const reads = await conversationReads(async () => {
    merged = await readBotsChats([alpha.id, beta.id])
  })
  assert.deepEqual(
    order(merged),
    ["beta-new", "tie-beta", "tie-alpha", "alpha-old"],
    "newest first, a tie by id descending, and a hidden chat and a project session left out",
  )
  assert.deepEqual(
    reads,
    { where: 0, orderBy: 1 },
    "one walk of the updatedAt index, not a read per bot",
  )

  // The single bot's read is the same order it answered before the merged one existed: the sidebar
  // reads it live, so it takes the set's one-element case and nothing of its own.
  assert.deepEqual(
    order(await readBotChats(alpha.id)),
    ["tie-alpha", "alpha-old"],
    "one bot, exact",
  )
})

/**
 * The bar's `…` is the app's one place to link another host now that Settings lists none: one row,
 * *Link a host*, opening the sheet the setup wizard's last step draws.
 */
test("the Chat list's `…` links a host", async () => {
  await seed(device())
  await mount(startScreen(), async () => {
    await until(async () => rowIds().length === 4, "the chats")
    assert.ok(missing('[role="dialog"]'), "no sheet before it is asked for")
    await click(find('button[aria-label="Chat options"]'))
    await until(async () => Boolean(find('[data-bar-menu-item="link"]')), "the menu's one row")
    assert.equal(wordsOf(find('[data-bar-menu-item="link"]')), "Link a host", "which links a host")
    await click(find('[data-bar-menu-item="link"]'))
    await until(async () => Boolean(findText('[role="dialog"]', "Link a host")), "the link sheet")
  })
})
