/**
 * The Chat list at the split width: the list keeps its lane and the item lane asks for one.
 *
 * The app's one list of every bot's chats (G3) is a list like any other, so where the width holds two
 * panes it stands in the list's 412px lane and the item lane says what is missing — "Pick a chat" —
 * until a row is opened. Which list stands beside a chat is the record's to say (`useChatsPane`): a
 * chat of either bot opens beside *this* list, and a second press takes the place of the first
 * rather than stacking above it, so a step back from it is still the list.
 *
 * A code session is a chat's address too, which is why the last case opens one: the pane is Code's,
 * asked before the Chat lane, and the list beside the session is Code's rather than every bot's chats.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { AppRoutes } from "@/App"
import { AppShell } from "@/components/app-shell"
import { db } from "@/lib/db"
import { ChatPage } from "@/routes/chat"
import { ChatsPage } from "@/routes/chats"

import {
  atWidth,
  botProfile,
  click,
  composerField,
  connection,
  find,
  findAll,
  json,
  laptop,
  missing,
  mount,
  Nav,
  nav,
  Path,
  path,
  seedSettings,
  until,
  wordsOf,
} from "./component-kit.tsx"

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

/** A chat of either bot, and a project session that is Code's and no row of the Chat list. */
const CHATS = [
  { id: "c-a", profileId: alpha.id, title: "Trip", at: 13 },
  { id: "c-b", profileId: beta.id, title: "Notes", at: 12 },
]

/** Two bots with a chat each, a Main that is no row of the merged list, and one code session. */
async function seed() {
  await seedSettings({ activeProfileId: alpha.id })
  await db.profiles.clear()
  await db.profiles.bulkPut([alpha, beta])
  await db.conversations.clear()
  await db.messages.clear()
  await db.conversations.bulkPut([
    ...CHATS.map((chat) => ({
      id: chat.id,
      profileId: chat.profileId,
      title: chat.title,
      titleEdited: true,
      hermesSessionId: `gots-${chat.id}`,
      createdAt: chat.at - 2,
      updatedAt: chat.at,
      changedAt: chat.at,
    })),
    {
      id: "main-a",
      profileId: alpha.id,
      title: "Main",
      titleEdited: true,
      main: true,
      hermesSessionId: "gots-main-a",
      createdAt: 1,
      updatedAt: 1,
      changedAt: 0,
    },
    {
      id: "s-1",
      profileId: alpha.id,
      title: "A session",
      hermesSessionId: "gots-s-1",
      projectId: "p-1",
      createdAt: 5,
      updatedAt: 6,
      changedAt: 6,
    },
  ])
  await db.messages.bulkPut(
    CHATS.map((chat) => ({
      id: `${chat.id}-said`,
      conversationId: chat.id,
      role: "user" as const,
      content: `${chat.title}, said`,
      status: "done" as const,
      createdAt: chat.at - 1,
    })),
  )
  globalThis.fetch = async () => json({})
}

/** The shell over the two addresses this step has: the Chat list and a chat of any bot's. */
const screen = (entry: string) => (
  <MemoryRouter initialEntries={[entry]}>
    <Path />
    <Nav />
    <Routes>
      <Route element={<AppShell />}>
        <Route path="chat" element={<ChatsPage />} />
        <Route path="c/:id" element={<ChatPage slot="route" />} />
        <Route path="new" element={<p data-new-start />} />
      </Route>
    </Routes>
  </MemoryRouter>
)

/**
 * The app's own route table at an address, so a bot's addresses are answered as the app answers them
 * — the redirects this step settles are the router's, not a screen's.
 */
const app = (entry: string | { pathname: string; state?: unknown }) => (
  <MemoryRouter initialEntries={[entry]}>
    <Path />
    <Nav />
    <AppRoutes />
  </MemoryRouter>
)

const LANE = '[data-slot="list-lane"]'
const ITEM = '[data-slot="item-lane"]'
/** The Chat list's empty item lane: the words the reader picked for a pane with nothing in it. */
const EMPTY = '[data-slot="chats-pane-empty"]'
const laneClass = () => find(LANE)?.getAttribute("class") ?? ""
/** The bar the lane wears, which names the list standing in it. */
const laneTitle = () => wordsOf(find(`${LANE} [data-slot="header-title"]`))
/** The row a pane's chat is, as the list marks it. */
const openRow = () => find(`${LANE} ul a[aria-current="page"]`)
/** A row's press, from the list's own lane. */
const row = (id: string) => find(`${LANE} ul a[href="/c/${id}"]`)

test(
  "the list keeps its lane and the item lane asks for one",
  laptop(async () => {
    localStorage.clear()
    await seed()
    await mount(screen("/chat"), async () => {
      await until(
        async () => findAll('[data-slot="chat-rows"] a[href^="/c/"]').length === 2,
        "the Chat list",
      )
      // The list stands in its lane, not the whole screen: the item lane has room to ask.
      assert.ok(find(LANE), "the Chat list keeps a lane at the split width")
      assert.match(laneClass(), /\bw-103\b/, "the 412px lane every list of the app's keeps")
      assert.equal(laneTitle(), "Chat", "and the lane holds the Chat list, named by its own bar")
      assert.equal(
        findAll('[data-slot="chat-rows"]').length,
        1,
        "the list is drawn once, not twice",
      )
      // The item lane says what is missing, in the same shape every empty pane of the app's wears.
      const empty = find(EMPTY)
      assert.ok(empty, "the item lane asks for a chat")
      assert.equal(
        empty?.closest(ITEM) !== null,
        true,
        "the words stand in the item lane rather than the list's",
      )
      assert.equal(wordsOf(empty), "Pick a chat", "with the words the reader picked")
      assert.ok(empty?.querySelector("svg"), "under a chat's mark")

      // A row opens its chat beside this list, as a push from the list's own screen.
      await click(row(CHATS[0].id))
      await until(async () => path() === `/c/${CHATS[0].id}`, "the row's own address")
      assert.equal(nav(), `PUSH:/c/${CHATS[0].id}`, "the row is a step off the list")
      assert.match(laneClass(), /\bw-103\b/, "and the list keeps its lane beside the chat")
      assert.equal(
        wordsOf(find(`${ITEM} [data-slot="header-title"]`)),
        "Trip",
        "which stands in the item lane",
      )
      assert.equal(laneTitle(), "Chat", "beside the Chat list, not the one bot's own")
      assert.equal(openRow()?.getAttribute("href"), `/c/${CHATS[0].id}`, "with its row marked open")
      assert.equal(missing(EMPTY), true, "and the lane no longer asking for a chat")

      // The other bot's chat takes the first's place: two rows are siblings, not steps.
      await click(row(CHATS[1].id))
      await until(async () => path() === `/c/${CHATS[1].id}`, "the second row's address")
      assert.equal(
        nav(),
        `REPLACE:/c/${CHATS[1].id}`,
        "a row pressed beside an open chat replaces it rather than stacking a second",
      )
      assert.match(laneClass(), /\bw-103\b/, "the lane stays through the switch")
      assert.equal(laneTitle(), "Chat", "the other bot's chat opens beside this list, not its own")
      assert.equal(openRow()?.getAttribute("href"), `/c/${CHATS[1].id}`, "the row now marked open")

      await click(find("[data-new-menu]"))
      await click(find('[data-picks] [aria-label="New chat"]'))
      await until(async () => path() === "/new", "New chat's own screen")
      assert.equal(nav(), "PUSH:/new", "a push: back returns to the rung it was pressed from")
      // The screen it starts a chat on is the list's item: the list keeps its lane and the new chat
      // screen stands in the item lane, as Code's New session stands beside Code's list.
      assert.match(laneClass(), /\bw-103\b/, "the list keeps its lane beside the screen it started")
      assert.equal(
        Boolean(find(`${ITEM} [data-new-start]`)),
        true,
        "which stands in the item lane rather than over the list",
      )
    })

    // Code is asked first, since a session's address is a chat's too: the lane is Code's.
    await mount(screen("/c/s-1"), async () => {
      await until(async () => laneTitle() === "Code", "Code's list beside the session")
      assert.equal(missing(EMPTY), true, "the Chat list's asking lane is no part of a session's")
      assert.equal(
        missing(`${LANE} [data-slot="chat-rows"]`),
        true,
        "nor are any bot's chats a row beside it",
      )
    })
  }),
)

/**
 * A device that still holds the retired `botChatV1` key: the key names no layout, so the Chat list
 * keeps its lane as it does for any device (ADR 0269).
 */
test(
  "the Chat list keeps its lane while the app holds the retired key",
  laptop(async () => {
    localStorage.clear()
    await seed()
    await db.settings.update("settings", { botChatV1: true } as never)
    await mount(screen("/chat"), async () => {
      await until(
        async () => findAll('[data-slot="chat-rows"] a[href^="/c/"]').length === 2,
        "the Chat list",
      )
      assert.ok(find(LANE), "the Chat list keeps its lane while the app holds the retired key")
      assert.match(laneClass(), /\bw-103\b/, "in the 412px lane every list of the app's keeps")
      assert.equal(laneTitle(), "Chat", "and the lane holds the Chat list")
    })
  }),
)

/**
 * A chat of a bot this device has turned off: its row is no row of the Chat list, since the list reads
 * the bots it shows (`listEnabledProfiles`). A chat reached another way — a notification, a reload —
 * must not raise that list's lane over a chat the lane would not draw, so the chat stands whole.
 */
test(
  "the Chat lane claims no chat of a bot this device has turned off",
  laptop(async () => {
    localStorage.clear()
    await seed()
    await db.profiles.update(alpha.id, { disabled: true })
    await mount(screen(`/c/${CHATS[0].id}`), async () => {
      await until(async () => Boolean(find('[data-slot="header-title"]')), "the chat")
      assert.equal(missing(LANE), true, "no list beside a chat that list does not draw")
      assert.equal(missing(EMPTY), true, "and no lane asking for one")
      assert.equal(
        wordsOf(find(`${ITEM} [data-slot="header-title"]`)),
        "Trip",
        "the chat stands whole",
      )
    })
  }),
)

/**
 * A room opened at split width: the app's one Chat list holds it as a row, so that list stands in the
 * lane beside it — and a screen whose list is already on screen keeps no way back to it.
 */
test(
  "a room beside the Chat list draws no back control",
  laptop(async () => {
    localStorage.clear()
    await seed()
    await db.conversations.put({
      id: "den",
      profileId: alpha.id,
      title: "The Den",
      hermesSessionId: "gots-den",
      createdAt: 5,
      updatedAt: 5,
      changedAt: 5,
      room: {
        id: "room-den",
        members: [{ memberId: "m-a", profile: "alpha", handle: "alpha", displayName: "Alpha" }],
      },
    })
    await mount(screen("/c/den"), async () => {
      await until(async () => laneTitle() === "Chat", "the Chat list standing beside the room")
      await until(
        async () => wordsOf(find(`${ITEM} [data-slot="header-title"]`)) === "The Den",
        "the room in the item lane",
      )
      // The room's own pane read answers a beat after the shell's, so the control's absence is waited
      // for rather than read off the frame the title lands on.
      await until(
        async () => !find('[data-slot="header-leading"] button[aria-label^="Back to "]'),
        "the room's bar to drop the way back onto a list already on screen",
      )
    })
  }),
)

/**
 * At one pane there is nothing to keep beside: `/chat` is the screen, drawn whole, with no lane and
 * nothing asking for a chat — the list the address has always drawn.
 */
test(
  "a phone draws the Chat list whole, with no lane asking for one",
  atWidth(390, async () => {
    localStorage.clear()
    await seed()
    await mount(screen("/chat"), async () => {
      await until(
        async () => findAll('[data-slot="chat-rows"] a[href^="/c/"]').length === 2,
        "the Chat list",
      )
      assert.equal(missing(LANE), true, "no list lane stands at one pane")
      assert.equal(missing(EMPTY), true, "and nothing asks for a chat beside the list")
      assert.equal(
        wordsOf(find('[data-slot="header-title"]')),
        "Chat",
        "the screen is the Chat list",
      )
      assert.deepEqual(
        findAll('[data-slot="chat-rows"] a[href^="/c/"]').map((row) => row.getAttribute("href")),
        CHATS.map((chat) => `/c/${chat.id}`),
        "with its rows, as they always drew",
      )
    })
  }),
)

/**
 * `/b/<bot>/sidechats` was a bot's own list address; the app draws one Chat list now, so the old
 * address lands it — or the tree where this device hides the list screens.
 */
test(
  "a bot's list address lands the Chat list, or Home when the list screens are hidden",
  atWidth(390, async () => {
    localStorage.clear()
    await seed()
    await mount(app(`/b/${alpha.id}/sidechats`), async () => {
      await until(async () => path() === "/chat", "the Chat list the address lands")
      assert.equal(
        nav(),
        "REPLACE:/chat",
        "stepped onto it, so back is not the bot's address again",
      )
    })
    // With no bot on the device Home stays the tree's address.
    await db.profiles.clear()
    await seedSettings({ activeProfileId: undefined, hideListScreens: true })
    await mount(app(`/b/${alpha.id}/sidechats`), async () => {
      await until(async () => path() === "/", "Home")
      assert.equal(nav(), "REPLACE:/", "one replace, straight to the tree")
    })
  }),
)

/** A bot with no Main at all opens on the chat it could not make: the door stays where it is. */
test(
  "a bot with no Main at all opens on the door at its own address",
  atWidth(390, async () => {
    localStorage.clear()
    await seed()
    await mount(app(`/b/${beta.id}`), async () => {
      await until(
        async () => Boolean(find("[data-slot='bot-door']")),
        "the bot's chat, drawn where it has no Main",
      )
      assert.equal(
        path(),
        `/b/${beta.id}`,
        "at the bot's own address rather than a settings page",
      )
    })
  }),
)

/**
 * A bot's doorway is the Chat list's item too (ADR 0222): the address itself claims that lane, so a
 * typed or bookmarked `/b/<bot>` at the split width draws the bot's door in the item lane rather than
 * taking the whole screen down and building it again besides. The lane is the cost ADR 0222 records —
 * it stands whatever address reached the door.
 */
test(
  "a bot's doorway keeps the Chat list's lane at the split width",
  laptop(async () => {
    localStorage.clear()
    await seed()
    await mount(app(`/b/${beta.id}`), async () => {
      await until(async () => laneTitle() === "Chat", "the Chat list beside the bot's door")
      assert.match(laneClass(), /\bw-103\b/, "in the 412px lane every list of the app's keeps")
      await until(
        async () => Boolean(find(`${ITEM} [data-slot="bot-door"]`)),
        "the bot's door in the item lane",
      )
      assert.equal(
        missing(`${ITEM} [data-slot="header-leading"] [aria-label="Back to Chat"]`),
        true,
        "and no way back to a list that is already on screen",
      )
    })
  }),
)

/**
 * The three screens a reader starts something on — New chat, New room and New session — are the
 * list's item, not a page of their own: at the split width the list keeps its lane and the new screen
 * stands in the item lane beside it, with no way back to a list already on screen. Code's New session
 * has always been drawn that way (`useCodePane` claims every address under `/code`); the Chat list's
 * two were the ones that took the whole screen.
 */
test(
  "a new screen stands in the item pane beside the list it was started from",
  laptop(async () => {
    localStorage.clear()
    await seed()
    await mount(app({ pathname: "/new", state: { from: "/chat" } }), async () => {
      await until(async () => laneTitle() === "Chat", "the Chat list standing beside New chat")
      assert.match(laneClass(), /\bw-103\b/, "in the 412px lane every list of the app's keeps")
      await until(
        async () => wordsOf(find(`${ITEM} [data-slot="header-title"]`)) === "New chat",
        "the new chat screen in the item lane",
      )
      assert.equal(
        missing(`${ITEM} [data-slot="header-leading"] [aria-label="Back to Chat"]`),
        true,
        "and no way back to a list that is already on screen",
      )
    })
    await mount(app({ pathname: "/new-room", state: { from: "/chat" } }), async () => {
      await until(async () => laneTitle() === "Chat", "the Chat list standing beside New room")
      await until(
        async () => wordsOf(find(`${ITEM} [data-slot="header-title"]`)) === "New room",
        "the new room screen in the item lane",
      )
      assert.equal(
        missing(`${ITEM} [data-slot="header-leading"] [aria-label="Back to Chat"]`),
        true,
        "and no way back to a list that is already on screen",
      )
    })
    await mount(app({ pathname: "/new", state: { from: "/code" } }), async () => {
      await until(async () => laneTitle() === "Code", "Code's list standing beside New session")
      await until(
        async () => wordsOf(find(`${ITEM} [data-slot="header-title"]`)) === "New chat",
        "the one start screen in the item lane, opened on a chat",
      )
      assert.equal(
        missing(`${ITEM} [data-slot="header-leading"] [aria-label="Back to Code"]`),
        true,
        "and no way back to a list that is already on screen",
      )
    })
  }),
)

/**
 * New room opened from the Chat list keeps its way back at one pane: the foot asks no bot, so the
 * room screen carries the list the press came from in its state, and the bar leads back to Chat
 * rather than falling to the drawer's door.
 */
test(
  "New room from the Chat list keeps its way back on a phone",
  atWidth(390, async () => {
    localStorage.clear()
    await seed()
    // A host of this case's own: the plugin's answer is remembered per connection for the page, and
    // the device the other cases seed answers without rooms — so this host is what offers New room.
    const host = connection("new-room-back")
    await db.profiles.bulkPut([
      { ...alpha, ...host },
      { ...beta, ...host },
    ])
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith("/plugins/gots/info"))
        return json({ name: "gots", features: ["chats", "rooms", "rooms_write"] })
      return json({})
    }
    await mount(app("/chat"), async () => {
      await until(async () => Boolean(find("[data-new-menu]")), "the foot")
      await click(find("[data-new-menu]"))
      await until(async () => Boolean(find("[data-picks]:not([inert])")), "the picks")
      await click(find('[data-picks] button[aria-label="New room"]'))
      await until(
        async () => wordsOf(find('[data-slot="header-title"]')) === "New room",
        "New room at one pane",
      )
      await until(
        async () => Boolean(find('[data-slot="header-leading"] [aria-label="Back to Chat"]')),
        "the bar leading back to the Chat list that opened it",
      )
    })
  }),
)

/**
 * A screen a reader starts something on stands its title at the list's step (ADR 0230). New chat,
 * New room and New session are their list's item rather than a page one rung down, so the step their
 * title is drawn at is the list's own, and the tag is what a DOM without layout can hold of it: the
 * run itself is the browser sweep's to measure (ADR 0019).
 */
test(
  "a screen a reader starts something on stands its title at the list's step",
  laptop(async () => {
    localStorage.clear()
    await seed()
    const started = [
      { entry: { pathname: "/new", state: { from: "/chat" } }, words: "New chat" },
      { entry: { pathname: "/new-room", state: { from: "/chat" } }, words: "New room" },
    ]
    for (const { entry, words } of started) {
      await mount(app(entry), async () => {
        const title = `${ITEM} [data-slot="header-title"]`
        await until(async () => wordsOf(find(title)) === words, `the bar of ${words}`)
        assert.equal(
          find(title)?.tagName,
          "H1",
          `${words} stands its title at the list's step, the screen's own h1`,
        )
      })
    }
  }),
)

/**
 * Developer's **Hide Chat, Projects and Code**: a chat opened at the split width draws no Chat lane
 * beside it, since the list that lane would hold is a hidden screen — the chat keeps the pane.
 */
test(
  "a hidden Chat list keeps no lane beside a chat",
  laptop(async () => {
    localStorage.clear()
    await seed()
    await seedSettings({ activeProfileId: alpha.id, hideListScreens: true })
    await mount(screen("/c/c-a"), async () => {
      await until(async () => Boolean(composerField()), "the chat's composer")
      assert.equal(path(), "/c/c-a", "the chat keeps the address it was opened at")
      assert.equal(missing(LANE), true, "and no list lane is drawn beside it")
    })
  }),
)
