/**
 * A bot's entry, and where it lands: `/b/<bot>` is a doorway onto the bot's **Main** chat — one
 * permanent conversation per bot, published by the plugin as the record carrying `main` — so Home
 * lands a reader in a conversation rather than on a list to choose from. Its old
 * list address (`/b/<bot>/sidechats`) lands the app's one Chat list, and a bot this device holds no
 * Main for draws its chat without one where its address stands.
 *
 * Main is a chat like the others (G3, G13): its bar keeps the context ring every chat draws, and its
 * title names the bot and leads to its settings page rather than opening an Edit sheet. The last
 * cases hold that.
 *
 * The flat list and its Developer switch are deleted (ADR 0162): a device that kept the stored flag
 * lands on the bot's Main like every other, and the Developer page offers no layout switch. The case
 * before the sidebar's holds that.
 *
 * The sidebar's rows are one table (`lib/sidebar-layout.ts`): the features, then the canvases the
 * reader pinned. The cases before the last hold that Canvas is drawn whatever a record still holds,
 * and which rows wear the pill; the last holds all of them at once, in their order — the one thing
 * those never pinned.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { AppRoutes } from "@/App"
import { AppShell } from "@/components/app-shell"
import { ConversationList } from "@/components/conversation-list"
import { db, type Settings } from "@/lib/db"
import { LAST_OPEN_KEY, writeLastOpen } from "@/lib/last-open"
import { ChatPage } from "@/routes/chat"
import { DeveloperSettings } from "@/routes/settings"

import {
  Nav,
  Path,
  SwitchTo,
  absentText,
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
  path,
  seedSettings,
  servePinnedCanvases,
  text,
  until,
} from "./component-kit.tsx"

const bot = botProfile("bot-main", { id: "bot-1", name: "Mainly" })
const MAIN = "main-bot-1"
/** A chat of the bot's that is not its Main: what a row of the list opens. */
const SIDE = "side-bot-1"

/**
 * The bot's Main, as a device already holds it: the flag is the plugin's and the title is the host's,
 * which no screen draws (Main is the app's own word for it).
 */
const mainRow = () => ({
  id: MAIN,
  profileId: bot.id,
  title: "Bot Chat",
  main: true,
  hermesSessionId: `gots-${MAIN}`,
  createdAt: 10,
  updatedAt: 10,
  newsAt: 10,
  changedAt: 0,
})

/** A chat beside Main, said in, so it is a row of the list. */
const sideRow = () => ({
  id: SIDE,
  profileId: bot.id,
  title: "A side chat",
  hermesSessionId: `gots-${SIDE}`,
  createdAt: 20,
  updatedAt: 30,
  newsAt: 30,
  changedAt: 30,
})

async function seed(
  rows: ReturnType<typeof mainRow>[] = [],
  patch: {
    developer?: boolean
    meetings?: boolean
    /** Developer's **Hide Chat, Projects and Code** switch. */
    hideListScreens?: boolean
  } = {},
) {
  await seedSettings({
    activeProfileId: bot.id,
    ...patch,
  })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.messages.clear()
  await db.conversations.clear()
  if (rows.length) await db.conversations.bulkPut(rows)
}

/** The app's own screens at an address: the route table and the shell this step changes. */
const app = (at: string) => (
  <MemoryRouter initialEntries={[at]}>
    <Path />
    <Nav />
    <AppRoutes />
  </MemoryRouter>
)

test("a bot's address is its Main chat, in place of the entry it opened", async () => {
  await seed([mainRow(), sideRow()])
  globalThis.fetch = async () => json({})
  await mount(app(`/b/${bot.id}`), async () => {
    await until(async () => path() === `/c/${MAIN}`, "the bot's Main")
    assert.equal(
      nav(),
      `REPLACE:/c/${MAIN}`,
      "the chat's own address taken in the bot's place, so back from Main is the app",
    )
  })
})

test("the app opens on Home, not in a bot's chat", async () => {
  await seed([mainRow(), sideRow()])
  globalThis.fetch = async () => json({})
  await mount(app("/"), async () => {
    await until(async () => Boolean(find('[data-slot="home-agents"]')), "Home's tree")
    assert.equal(path(), "/", "Home, the app's front door, not the active bot's Main")
    assert.equal(
      await db.conversations.count(),
      2,
      "and no chat made on the way: the two the device already held",
    )
  })
})

test("Home draws the tree while the app holds the retired key", async () => {
  await seed([mainRow(), sideRow()])
  await db.settings.update("settings", { botChatV1: true } as never)
  globalThis.fetch = async () => json({})
  await mount(app("/"), async () => {
    await until(
      async () => path() !== "/" || Boolean(find('[data-slot="home-agents"]')),
      "the screen `/` lands on",
    )
    assert.equal(path(), "/", "the retired key does not send Home to the active bot's Main")
    assert.ok(find('[data-slot="home-agents"]'), "Home draws its tree")
    assert.equal(await db.conversations.count(), 2, "and no chat is made on the way")
  })
})

test("a bot with no Main yet draws its chat, without one, where its address stands", async () => {
  // A device that has never met a plugin publishing one: there is no chat to land on, so the door
  // draws the chat the reader pressed for anyway, saying why there is none (ADR 0221), rather than
  // leaving their conversation for a settings page.
  await seed([sideRow()])
  globalThis.fetch = async () => json({})
  await mount(app(`/b/${bot.id}`), async () => {
    await until(
      async () => Boolean(find("[data-slot='bot-door']")),
      "the bot's chat, drawn where it has no Main",
    )
    assert.equal(path(), `/b/${bot.id}`, "at its own address")
    assert.equal(
      await db.conversations.filter((chat) => Boolean(chat.main)).count(),
      0,
      "the app mints no Main of its own: the plugin is Main's only writer",
    )
  })
})

test("a chat's way back names the Chat list", async () => {
  // The control is worded by the list it lands on, the app's one Chat list, which belongs to no bot.
  const back = (label: string) => find(`button[aria-label="${label}"]`)
  await seed([mainRow(), sideRow()])
  globalThis.fetch = async () => json({})
  await mount(app(`/c/${SIDE}`), async () => {
    await until(async () => Boolean(back("Back to Chat")), "the chat's way back")
    assert.equal(
      missing('button[aria-label="Back to Mainly"]'),
      true,
      "worded by the list it lands on, which is no bot of its own",
    )
    await click(back("Back to Chat"))
    await until(async () => path() === "/chat", "the Chat list the chat stands in")
    assert.equal(
      nav(),
      "REPLACE:/chat",
      "stepped onto where nothing opened the chat, rather than leaving the app",
    )
  })
})

test("a Main draws as a chat, with the way back to its list", async () => {
  await seed([mainRow(), sideRow()])
  globalThis.fetch = async () => json({})
  await mount(app(`/c/${MAIN}`), async () => {
    const back = () => find('button[aria-label="Back to Chat"]')
    await until(async () => Boolean(back()), "Main's way back")
    await click(back() as Element)
    await until(async () => path() === "/chat", "the Chat list the chat stands in")
    assert.equal(nav(), "REPLACE:/chat", "stepped onto the list its way back names")
  })
})

test("with nothing stored the app lands the Chat list, and draws no bot row", async () => {
  // Nothing stored is the new UX (ADR 0182): the bot has no Main to open and no bot's list of its own,
  // so the app's one Chat list is where the reader lands — and nothing is made for them on the way.
  await seed([])
  globalThis.fetch = async () => json({})
  await mount(app("/"), async () => {
    await until(async () => findAll('[data-slot="home-agents"] > li').length === 1, "Home's agent")
    assert.equal(path(), "/", "Home, which holds the bot and no chat")
    assert.equal(
      await db.conversations.count(),
      0,
      "a bot with nothing to open draws its tree rather than making a chat for it",
    )
  })
  await mount(
    <MemoryRouter initialEntries={["/"]}>
      <ConversationList />
    </MemoryRouter>,
    async () => {
      await until(
        async () => Boolean(find('a[href="/chat"]')),
        "the Chat row, which is the way to the list",
      )
      assert.equal(
        findAll("a").some((row) => row.getAttribute("href") === `/b/${bot.id}`),
        false,
        "and no bot row: Settings is the only door to a bot",
      )
      assert.ok(!findText("button", "New chat"), "no New chat button beside the rows")
    },
  )
})

test("a chat open remembers where the reader is", async () => {
  await seed([mainRow()])
  localStorage.removeItem(LAST_OPEN_KEY)
  globalThis.fetch = async () => json({})
  const before = Date.now()
  await mount(app(`/c/${MAIN}`), async () => {
    await until(async () => Boolean(composerField()) || Boolean(find("header")), "the chat")
    const raw = localStorage.getItem(LAST_OPEN_KEY)
    assert.ok(raw, "a chat open remembers the conversation the app last drew")
    const { id, at } = JSON.parse(raw!)
    assert.equal(id, MAIN, "the chat the reader is in")
    assert.ok(at >= before && at <= Date.now(), "with the clock it was drawn at")
  })
})

test("a conversation left after the hour is stamped again as the reader leaves it", async () => {
  await seed([mainRow()])
  globalThis.fetch = async () => json({})
  await mount(
    <MemoryRouter initialEntries={[`/c/${MAIN}`]}>
      <Path />
      <Nav />
      <SwitchTo to="/" />
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<p data-home />} />
          <Route path="c/:id" element={<ChatPage slot="route" />} />
        </Route>
      </Routes>
    </MemoryRouter>,
    async () => {
      await until(async () => Boolean(composerField()) || Boolean(find("header")), "the chat")
      // The reader stays past the hour: the memory the screen wrote on the way in is old now, so only
      // the leave can put them back where they were.
      writeLastOpen(MAIN, undefined, Date.now() - 2 * 60 * 60 * 1000)
      const before = Date.now()
      await click(find("[data-switch]"))
      await until(async () => path() === "/", "the tree")
      const { id, at } = JSON.parse(localStorage.getItem(LAST_OPEN_KEY)!)
      assert.equal(id, MAIN, "the conversation the reader left")
      assert.ok(
        at >= before,
        "stamped again as they left it, so Home opens it rather than the bot's Main",
      )
    },
  )
})

test("a device that kept the flat flag lands on the new UX, and the page offers no Bot Chat v1", async () => {
  // The flat list is gone, and its key with it: `legacyChat` decides nothing, and the layout the
  // switch names is Bot Chat v1 under a key of its own (ADR 0182). A device that turned the old switch
  // on lands on the new UX as every other does — its bot's Main, with the Chat list beside it.
  await seed([mainRow(), sideRow()])
  await db.table("settings").update("settings", { legacyChat: true })
  globalThis.fetch = async () => json({})
  await mount(app(`/b/${bot.id}`), async () => {
    await until(async () => path() === `/c/${MAIN}`, "the bot's Main")
    assert.equal(
      nav(),
      `REPLACE:/c/${MAIN}`,
      "the stored flag hands the address to no other screen",
    )
    assert.ok(
      missing('[data-slot="side-chats-button"]'),
      "and Main is a chat with the Chat list beside it, not a bot's entry with a control onto a list",
    )
  })
  // The Developer page offers no layout switch, and nothing of the list it lost.
  await mount(
    <MemoryRouter initialEntries={["/settings/developer"]}>
      <DeveloperSettings />
    </MemoryRouter>,
    async () => {
      await until(async () => Boolean(find('[role="switch"]')), "the Developer page's switches")
      assert.ok(missing("#legacy-chat"), "no switch under the retired key")
      assert.equal(
        text().includes("Flat chat list"),
        false,
        "and nothing on the page names the list the app has lost",
      )
      assert.ok(missing("#bot-chat-v1"), "and the retired layout's own switch is gone")
      absentText("label", "Bot Chat v1")
    },
  )
})

test("the sidebar's Canvas row is drawn whatever a record still holds", async () => {
  await seed()
  // A record from a build that still had the Canvas switch: the key stays and nothing reads it.
  const stored = await db.settings.get("settings")
  await db.settings.put({ ...stored!, canvas: false } as Settings)
  globalThis.fetch = async () => json({})
  await mount(
    <MemoryRouter initialEntries={["/"]}>
      <ConversationList />
    </MemoryRouter>,
    async () => {
      await until(async () => Boolean(find('a[href="/canvas"]')), "the Canvas row")
      assert.equal(
        find('a[href="/canvas"]')?.textContent?.includes("Labs"),
        true,
        "drawn, and wearing the pill a lab feature wears",
      )
    },
  )
})

test("the sidebar draws Canvas and Research with the pill whatever a record holds", async () => {
  // ADR 0199: the master's off is gone and Canvas has no switch of its own, so neither key is read
  // again. A device that stored both off still draws both lab rows, still wearing the pill.
  await seed()
  const stored = await db.settings.get("settings")
  await db.settings.put({ ...stored!, labs: false, canvas: false } as Settings)
  globalThis.fetch = async () => json({})
  await mount(
    <MemoryRouter initialEntries={["/"]}>
      <ConversationList />
    </MemoryRouter>,
    async () => {
      const row = (href: string) => find(`nav[aria-label="Main"] a[href="${href}"]`)
      await until(async () => Boolean(row("/canvas")), "the Canvas row")
      for (const href of ["/canvas", "/research"]) {
        assert.ok(row(href), `${href} is drawn, the stored key deciding nothing`)
        assert.equal(row(href)?.textContent?.includes("Labs"), true, `${href} still wears the pill`)
      }
    },
  )
})

test("the sidebar marks the lab features with the pill, and its own screens with none", async () => {
  await seed([], { meetings: true })
  globalThis.fetch = async () => json({})
  await mount(
    <MemoryRouter initialEntries={["/"]}>
      <ConversationList />
    </MemoryRouter>,
    async () => {
      const row = (href: string) => find(`a[href="${href}"]`)
      await until(async () => Boolean(row("/meetings")), "the Meetings row")
      for (const href of ["/canvas", "/meetings", "/research"]) {
        const mark = row(href)
        assert.ok(mark, `${href} is drawn`)
        assert.equal(mark.textContent?.includes("Labs"), true, `${href} wears the pill`)
      }
      for (const href of ["/projects", "/code", "/routines"]) {
        const own = row(href)
        assert.ok(own, `${href} is drawn`)
        assert.equal(own.textContent?.includes("Labs"), false, `${href} is no lab feature`)
      }
    },
  )
})

const mainRows = () => findAll('nav[aria-label="Main"] a')

const pinnedRow = () => find('nav[aria-label="Main"] a[data-canvas-pinned]')

const rowName = (row: Element) => (row.textContent ?? "").replace("Labs", "").trim()

test("the sidebar draws today's rows, in today's order, with today's labels", async () => {
  await seed([], { meetings: true })
  servePinnedCanvases()
  await mount(
    <MemoryRouter initialEntries={["/"]}>
      <ConversationList />
    </MemoryRouter>,
    async () => {
      await until(async () => Boolean(pinnedRow()), "the pinned canvas's row")
      assert.deepEqual(
        mainRows().map((row) => row.getAttribute("href")),
        [
          "/",
          "/chat",
          "/projects",
          "/code",
          "/routines",
          "/research",
          "/meetings",
          "/canvas",
          "/canvas/p1",
        ],
        "today's rows, in today's order: the features, then the pin the reader keeps at their foot",
      )
      assert.deepEqual(
        mainRows().map((row) => row.getAttribute("data-sidebar-row")),
        [
          "home",
          "chat",
          "projects",
          "code",
          "routines",
          "research",
          "meetings",
          "canvas",
          "canvas:p1",
        ],
        "each row named by the id the record files it under, resting as it is in the mode",
      )
      assert.deepEqual(
        mainRows()
          .filter((row) => row.textContent?.includes("Labs"))
          .map((row) => row.getAttribute("href")),
        ["/research", "/meetings", "/canvas"],
        "the pill on the lab features, in the order the sidebar draws them, and on no other row",
      )
      assert.deepEqual(
        mainRows().map(rowName),
        [
          "Home",
          "Chat",
          "Projects",
          "Code",
          "Routines",
          "Research",
          "Meetings",
          "Canvas",
          "A pinned timetable",
        ],
        "and today's labels, the pin wearing the canvas's own title",
      )
      assert.ok(
        mainRows().every((row) => row.classList.contains("min-h-11")),
        "each one the 44px row",
      )
    },
  )
  // The same rows collapsed to the icon rail: no name drawn, so each row carries its own for a
  // reader who hears the list rather than sees it.
  await mount(
    <MemoryRouter initialEntries={["/"]}>
      <ConversationList collapsed />
    </MemoryRouter>,
    async () => {
      await until(async () => Boolean(pinnedRow()), "the pinned canvas's row")
      assert.deepEqual(
        mainRows().map((row) => row.getAttribute("aria-label")),
        [
          "Home",
          "Chat",
          "Projects",
          "Code",
          "Routines",
          "Research",
          "Meetings",
          "Canvas",
          "A pinned timetable",
        ],
        "the rail's labels, in the same order",
      )
      assert.ok(
        mainRows().every((row) => row.classList.contains("size-11")),
        "each one the 44px rail row",
      )
    },
  )
})

test("the switch takes Chat, Projects and Code out of the sidebar", async () => {
  // Developer's **Hide Chat, Projects and Code**: the three list screens' rows go, and every other
  // row keeps the place it had (the case above draws them all with the switch off).
  await seed([], { hideListScreens: true, meetings: true })
  // No canvas this device's host answers with: a pin is a host's read, and the case before this one
  // left that host standing.
  globalThis.fetch = async () => json({})
  await mount(
    <MemoryRouter initialEntries={["/"]}>
      <ConversationList />
    </MemoryRouter>,
    async () => {
      await until(async () => Boolean(find('a[href="/routines"]')), "the sidebar's rows")
      assert.deepEqual(
        mainRows().map((row) => row.getAttribute("href")),
        ["/", "/routines", "/research", "/meetings", "/canvas"],
        "the three list screens' rows are gone, and the rest stand where they stood",
      )
    },
  )
})

test("a settings row that never wrote the switch hides the three screens", async () => {
  // The default is the smaller app, so the field's absence — not a stored true — is what a device
  // meets first. The suite seeds an explicit off for the cases about the screens; this one takes it
  // back out.
  await seed([], { meetings: true })
  const row = await db.settings.get("settings")
  if (row) {
    delete row.hideListScreens
    await db.settings.put(row)
  }
  globalThis.fetch = async () => json({})
  await mount(
    <MemoryRouter initialEntries={["/"]}>
      <ConversationList />
    </MemoryRouter>,
    async () => {
      await until(async () => Boolean(find('a[href="/routines"]')), "the sidebar's rows")
      assert.deepEqual(
        mainRows().map((row) => row.getAttribute("href")),
        ["/", "/routines", "/research", "/meetings", "/canvas"],
        "no Chat, Projects or Code row on a row that never wrote the switch",
      )
    },
  )
})

test("the Developer page offers the switch, on until this device turns it off", async () => {
  await seed([], { developer: true })
  // The suite seeds an explicit off; this case reads the default a fresh device meets.
  const stored = await db.settings.get("settings")
  if (stored) {
    delete stored.hideListScreens
    await db.settings.put(stored)
  }
  globalThis.fetch = async () => json({})
  await mount(
    <MemoryRouter initialEntries={["/settings/developer"]}>
      <DeveloperSettings />
    </MemoryRouter>,
    async () => {
      await until(async () => Boolean(find('[role="switch"]')), "the Developer page's switches")
      const row = findAll("[data-settings-group] label").find((label) =>
        label.textContent?.includes("Hide Chat, Projects and Code"),
      )
      const toggle = row?.querySelector('[role="switch"]') ?? null
      assert.ok(toggle, "the switch is offered")
      assert.equal(
        toggle.getAttribute("aria-checked"),
        "true",
        "and it is on by default: the row never wrote it",
      )
    },
  )
})

test("a hidden list screen's address lands Home", async () => {
  // The three list screens are refused by their own addresses, so a kept link, a redirect or a
  // notification naming one lands the tree rather than a screen this device hides.
  await seed([], { hideListScreens: true })
  globalThis.fetch = async () => json({})
  for (const at of ["/chat", "/projects", "/code"]) {
    await mount(app(at), async () => {
      await until(async () => path() === "/", `${at} lands Home`)
      assert.equal(nav(), "REPLACE:/", `${at} is replaced by Home, so back is no hidden screen`)
    })
  }
})

test("a chat's way back reads Back to Home and lands there while the list screens are hidden", async () => {
  // The Chat list is a hidden screen, so the control a chat draws names the tree it lands on rather
  // than a list this device does not draw.
  await seed([mainRow(), sideRow()], { hideListScreens: true })
  globalThis.fetch = async () => json({})
  await mount(app(`/c/${SIDE}`), async () => {
    const back = () => find('button[aria-label="Back to Home"]')
    await until(async () => Boolean(back()), "the chat's way back")
    assert.equal(missing('button[aria-label="Back to Chat"]'), true, "the hidden list is not named")
    await click(back() as Element)
    await until(async () => path() === "/", "Home")
    assert.equal(nav(), "REPLACE:/", "and the press lands the tree, not a bounced address")
  })
})

test("a bot's old list address lands Home while the list screens are hidden", async () => {
  // `/b/<bot>/sidechats` is the old address that lands the app's Chat list: hidden, it lands the
  // tree rather than the screen this device refuses.
  await seed([mainRow(), sideRow()], { hideListScreens: true })
  globalThis.fetch = async () => json({})
  await mount(app(`/b/${bot.id}/sidechats`), async () => {
    await until(async () => path() === "/", "Home")
    assert.equal(nav(), "REPLACE:/", "one replace, straight to the tree")
  })
})

test("Main's bar keeps its bot title and profile press, and draws no Side Chat List control", async () => {
  // Main draws as a chat: its bar keeps the bot's name and the press onto its settings, and the
  // context ring stands where the Side Chat List control once did.
  await seed([mainRow(), sideRow()])
  globalThis.fetch = async () => json({})
  await mount(app(`/c/${MAIN}`), async () => {
    const title = () => find('[data-slot="header-title"] a')
    await until(async () => Boolean(title()), "Main's title")
    assert.equal((title()?.textContent ?? "").trim(), bot.name, "the bot's own name")
    assert.equal(
      title()?.getAttribute("href"),
      `/settings/bots/${bot.id}`,
      "the title presses onto the bot's settings page",
    )
    assert.ok(missing('[data-slot="side-chats-button"]'), "no Side Chat List control in the bar")
    assert.equal(
      findAll('[data-slot="header-actions"] button[aria-label^="Context"]').length,
      1,
      "the context ring every chat's bar keeps",
    )
    assert.ok(missing("[data-chat-settings-open]"), "and no press that opens an Edit sheet")
    await click(title())
    await until(async () => path() === `/settings/bots/${bot.id}`, "the settings page")
    assert.ok(missing("[data-chat-name]"), "no sheet came with it")
  })
})

test("a Main on the current screen draws the same bar: its ring and title press", async () => {
  // A bot with an address but no key cannot be called, so its chats open on the current screen rather
  // than chat-next — and that bar must say the same thing about Main as the other one does.
  await seedSettings({ activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put({ ...bot, apiKey: undefined })
  await db.messages.clear()
  await db.conversations.clear()
  await db.conversations.bulkPut([mainRow(), sideRow()])
  globalThis.fetch = async () => json({})
  await mount(app(`/c/${MAIN}`), async () => {
    await until(async () => Boolean(find("header")), "the chat's bar")
    await until(async () => Boolean(find('[data-slot="header-title"] a')), "Main's title press")
    assert.ok(missing('[data-slot="side-chats-button"]'), "no Side Chat List control in the bar")
    assert.equal(
      findAll('[data-slot="header-actions"] button[aria-label^="Context"]').length,
      1,
      "the context ring every chat's bar keeps",
    )
    assert.equal(
      find('[data-slot="header-title"] a')?.getAttribute("href"),
      `/settings/bots/${bot.id}`,
      "with the title leading to the bot's settings page here too",
    )
  })
})

test(
  "at the split width Main keeps its ring and no Side Chat List control",
  laptop(async () => {
    await seed([mainRow(), sideRow()])
    globalThis.fetch = async () => json({})
    await mount(app(`/c/${MAIN}`), async () => {
      await until(async () => Boolean(find('[data-slot="header-actions"]')), "Main's bar")
      assert.ok(missing('[data-slot="side-chats-button"]'), "no Side Chat List control in the bar")
      assert.equal(
        findAll('[data-slot="header-actions"] button[aria-label^="Context"]').length,
        1,
        "and Main keeps the context ring every chat draws at this width",
      )
    })
  }),
)
