/**
 * A bot's doorway, `/b/<bot>`: it opens the bot's **Main**, and where this device holds none it asks
 * the host for that bot's chat list once — the read that makes the plugin mint a Main — and opens the
 * one that answer names (ADR 0182 left a Main with no door but its address; the Chat list's strip is
 * what presses it).
 *
 * Three cases, and they are the whole of the rule:
 *
 * - a host that answers a list carrying a Main: the door lands on it;
 * - a host that answers with no Main: the door asks once and draws the bot's chat anyway — its bar,
 *   its face, its name, and the sentence saying why there is no chat where the thread's rows would be
 *   (ADR 0221), with *Try again* to ask the host once more;
 * - a host the last chat-list pass could not reach: the door asks nothing on the way in — it is away,
 *   not Mainless — and draws the same screen.
 *
 * The screen a Mainless door draws follows ADR 0211's rule: the Main this device holds, else the Main
 * the host answers when asked, else nothing — and
 * one generic sentence for every way it ends, since a reader does not need the door's failures told
 * apart. A chat made by the app would not be the bot's chat, so none is made.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { Link, MemoryRouter } from "react-router"

import { AppRoutes } from "@/App"
import { ASKING_CHAT, NO_CHAT } from "@/components/chat/bot-door"
import { botMainPath, botPath } from "@/lib/bot-tabs"
import { db, type Profile } from "@/lib/db"
import { syncChatsOf } from "@/lib/sync"

import {
  Nav,
  Path,
  atWidth,
  botProfile,
  click,
  find,
  findAll,
  json,
  laptop,
  missing,
  mount,
  path,
  seedSettings,
  settle,
  until,
  withToasts,
} from "./component-kit.tsx"

/** The record a Main is, as the plugin lays it over a list: one chat of the bot's, flagged `main`. */
const mainRecord = (session: string) => ({
  at: 1_700_000_000_000,
  value: {
    title: "Bot Chat",
    hermesSessionId: session,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    main: true,
  },
})

/** How many times a host was asked for its chat list, counted before it answers, or fails to. */
let chats = 0

/**
 * A host answering the one route the merge reads, with what `list` says its chat list is; `away`
 * answers nothing at all, the way a bot that is not there does. The list is read on each ask, so a
 * case can answer one way and then another.
 */
const host = (list: () => Record<string, unknown>, away = false): typeof fetch =>
  (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/chats")) chats += 1
    if (away) throw new TypeError("fetch failed")
    if (url.pathname.endsWith("/plugins/gots/info"))
      return json({ name: "gots", features: ["chats", "draft_text", "room_marks"] })
    if (url.pathname.endsWith("/plugins/gots/chats"))
      return json({ object: "gots.chats", chats: list() })
    return json({})
  }) as typeof fetch

/** One bot on a host of its own, and a device holding nothing else. */
async function device(bot: Profile) {
  await seedSettings({ activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.conversations.clear()
  await db.messages.clear()
  chats = 0
}

const doorway = (bot: Profile) => (
  <MemoryRouter initialEntries={[`/b/${bot.id}`]}>
    <Path />
    <Nav />
    <AppRoutes />
  </MemoryRouter>
)

test("a bot's doorway opens the Main its host answers", async () => {
  const bot = botProfile("minting", {
    id: "bot-mint",
    botId: "crumb",
    name: "Alpha",
    hermesProfile: "alpha",
    createdAt: 1,
  })
  await device(bot)
  globalThis.fetch = host(() => ({ "main-mint-1": mainRecord("session-1") }))
  await mount(doorway(bot), async () => {
    await until(async () => path() === "/c/main-mint-1", "the bot's Main")
    assert.equal(chats, 1, "the host asked for its list once")
    const main = await db.conversations.get("main-mint-1")
    assert.equal(main?.main, true, "and the record it answered landed as the bot's Main")
  })
})

/** The chat the door draws where there is none, and the one sentence it says there. */
const doorUp = () => Boolean(find("[data-slot='bot-door']"))
const words = () => find("[data-bot-door-words]")?.textContent?.trim() ?? ""
/** The door once its host has answered: its words are the sentence that answer earned. */
const answered = async () => words() === NO_CHAT

/**
 * A bot whose host names no Main opens on the bot's chat drawn without one (ADR 0221): the bar that
 * names the bot over the sentence saying why, and no field, since there is nothing to send into. The
 * reader pressed a bot on their way into a conversation, so a settings page is not where they land —
 * and nothing is written, since a chat of the app's own would not be the bot's chat.
 */
test("a bot's own bar names it, where a list of bots says which host it is", async () => {
  const bot = botProfile("namesake", {
    id: "bot-one",
    botId: "crumb",
    name: "Hermes",
    baseUrl: "https://hermes.one.test/v1",
    createdAt: 1,
  })
  await device(bot)
  // The other host's bot, wearing the same name: both read `Hermes`, and the list says the host once.
  await db.profiles.put(
    botProfile("elsewhere", {
      id: "bot-two",
      name: "Hermes",
      baseUrl: "https://hermes.two.test/v1",
      createdAt: 2,
    }),
  )
  globalThis.fetch = host(() => ({}))
  await mount(doorway(bot), async () => {
    await until(answered, "the bot's chat, drawn without one")
    assert.equal(
      find("[data-slot='header-title']")?.textContent?.trim(),
      "Hermes",
      "the name its host gave it, with no host: this bar is the bot's own screen (ADR 0253)",
    )
  })
})

test("a Mainless bot's door draws its chat, saying why there is none", async () => {
  const bot = botProfile("mainless", {
    id: "bot-none",
    botId: "bubble",
    name: "Beta",
    hermesProfile: "beta",
    createdAt: 2,
  })
  await device(bot)
  globalThis.fetch = host(() => ({}))
  await withToasts(async (said) => {
    await mount(doorway(bot), async () => {
      await until(answered, "the bot's chat, drawn without one")
      assert.equal(chats, 1, "after asking its host once")
      assert.equal(path(), botMainPath(bot.id), "at the bot's own address, not a settings page")
      assert.equal(
        find("[data-slot='header-title']")?.textContent?.trim(),
        "Beta",
        "under a bar that names the bot",
      )
      assert.equal(words(), NO_CHAT, "saying why there is no chat")
      assert.equal(
        missing("[data-slot='bot-door'] [role='textbox']"),
        true,
        "and with no field, since there is nothing to send into",
      )
      assert.equal(
        await db.conversations.count(),
        0,
        "nothing made here: a chat of the app's is not the bot's chat",
      )
      assert.deepEqual(said, [], "and the screen says it, rather than a toast that leaves")
    })
  })
})

/**
 * The door stands from the press, before its host has answered (ADR 0222): a reader who pressed a bot
 * is not handed an empty pane while that ask is out, and the sentence the answer earns is not said
 * before the answer is in.
 */
test("a bot's door stands while its host is asked, saying so", async () => {
  const bot = botProfile("asked", {
    id: "bot-asked",
    botId: "wink",
    name: "Eta",
    hermesProfile: "eta",
    createdAt: 7,
  })
  await device(bot)
  // A host that takes its time over the one read the door makes, so the door is read mid-ask.
  const prompt = host(() => ({}))
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input instanceof Request ? input.url : input).includes("/plugins/gots/chats"))
      await new Promise((done) => setTimeout(done, 120))
    return prompt(input, init)
  }) as typeof fetch
  await mount(doorway(bot), async () => {
    await until(doorUp, "the door, before its host answers")
    assert.equal(words(), ASKING_CHAT, "saying its host is being asked")
    assert.equal(
      missing("[data-slot='bot-door'] [role='textbox']"),
      true,
      "and drawing no field, since there is nothing to send into yet",
    )
    await until(answered, "the sentence the host's answer earns")
  })
})

test("a bot whose ask cannot reach its host still draws the door", async () => {
  const bot = botProfile("broken", {
    id: "bot-broken",
    botId: "sunny",
    name: "Delta",
    hermesProfile: "delta",
    createdAt: 4,
  })
  await device(bot)
  globalThis.fetch = host(() => ({}), true)
  await mount(doorway(bot), async () => {
    await until(answered, "the bot's chat, drawn without one")
    assert.equal(chats, 1, "and it did ask, once")
    assert.equal(words(), NO_CHAT, "and says there is no chat")
  })
})

test("a bot the last pass found away draws the door without asking again", async () => {
  const bot = botProfile("away", {
    id: "bot-away",
    botId: "pixel",
    name: "Gamma",
    hermesProfile: "gamma",
    createdAt: 3,
  })
  await device(bot)
  globalThis.fetch = host(() => ({}), true)
  // The pass that finds it away is the one the app makes on its own, asked here directly so the door
  // is opened onto a device that already knows.
  await syncChatsOf([bot.id])
  await settle()
  chats = 0
  await mount(doorway(bot), async () => {
    await until(answered, "the bot's chat, drawn without one")
    assert.equal(chats, 0, "and no read of a host the device knows is away")
    assert.equal(words(), NO_CHAT, "and says there is no chat")
  })
})

/**
 * *Try again* is the door's one action: it asks the host once more, and a Main it answers opens the
 * chat the reader pressed for. Without it the screen would be the app's own dead end.
 */
test("*Try again* asks the host again, and a Main it answers opens", async () => {
  const bot = botProfile("retrying", {
    id: "bot-retry",
    botId: "nova",
    name: "Zeta",
    hermesProfile: "zeta",
    createdAt: 6,
  })
  await device(bot)
  // The host names no Main until the reader asks again, which is a host that mints one later — and
  // it takes its time over that answer, so the door standing under the press is what is read.
  let minted = false
  const prompt = host(() => (minted ? { "main-retry-1": mainRecord("session-retry") } : {}))
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input instanceof Request ? input.url : input).includes("/plugins/gots/chats"))
      await new Promise((done) => setTimeout(done, 60))
    return prompt(input, init)
  }) as typeof fetch
  await mount(doorway(bot), async () => {
    await until(answered, "the door, with no chat to open")
    minted = true
    await click(find("[data-bot-door-retry]"))
    // A retry that unmounted the door left a blank pane until the host answered (ADR 0221).
    assert.equal(doorUp(), true, "the door stays standing while the host is asked again")
    assert.equal(
      find("[data-bot-door-retry]")?.textContent?.trim(),
      "Trying…",
      "and its button says so",
    )
    await until(async () => path() === "/c/main-retry-1", "the Main the second ask answered")
    assert.equal(chats, 2, "after asking its host a second time")
  })
})

/**
 * The bar is the door's way into the bot: from 1024px the name opens the profile as the drawer it
 * opens over any of the bot's chats, so a reader who pressed a bot still reaches everything about it.
 */
test(
  "the door's name opens the bot's profile",
  laptop(async () => {
    const bot = botProfile("door-profile", {
      id: "bot-door-profile",
      botId: "lovey",
      name: "Eta",
      hermesProfile: "eta",
      createdAt: 7,
    })
    await device(bot)
    globalThis.fetch = host(() => ({}))
    await mount(doorway(bot), async () => {
      await until(doorUp, "the door")
      // From 1024px the Chat list's own bar stands beside the door's, so the title pressed is the
      // one naming the bot, never whichever bar happened to mount first.
      const title = () =>
        findAll("[data-slot='header-title']").find((node) => node.textContent?.trim() === "Eta")
      await until(async () => Boolean(title()), "the door's bar, named for the bot")
      await click(title()?.querySelector("button, a") ?? title() ?? null)
      await until(
        async () => Boolean(find("[data-bot-profile]")),
        "the bot's profile over the chat it could not open",
      )
      assert.equal(path(), botMainPath(bot.id), "with the same screen behind it")
      assert.ok(find("[data-bot-profile]")?.closest("[role='dialog']"), "in the drawer a laptop gets")
    })
  }),
)

/**
 * Below 1024px there is no drawer to open: the name is the profile's own address, exactly as it is
 * over any of the bot's chats, and the profile comes back to the door it was opened from.
 */
test(
  "the door's name opens the profile's address on a phone",
  atWidth(390, async () => {
    const bot = botProfile("door-phone", {
      id: "bot-door-phone",
      botId: "pip",
      name: "Theta",
      hermesProfile: "theta",
      createdAt: 8,
    })
    await device(bot)
    globalThis.fetch = host(() => ({}))
    await mount(doorway(bot), async () => {
      await until(doorUp, "the door")
      assert.equal(
        missing("[data-slot='bot-door'] [role='dialog']"),
        true,
        "with no drawer over a phone's screen",
      )
      // A screen's bar keeps the page's fill: only a pop-up's surface changes it (ADR 0221).
      assert.match(
        (find("[data-slot='bot-door'] header") as HTMLElement).className,
        /bg-background\/80/,
        "and the bar keeps the page's own surface, with no drawer to take another",
      )
      const press =
        find("[data-slot='header-title']")?.querySelector("button, a") ??
        find("[data-slot='header-title']")
      await click(press)
      await until(
        async () => path() === botPath(bot.id),
        "the profile's own address, as any chat of the bot's opens it",
      )
      await until(
        async () => Boolean(find("[data-bot-profile]")),
        "the profile drawn over the door",
      )

    })
  }),
)

/**
 * A kept address of a bot this device no longer holds has no door to draw: the settings menu is the
 * screen that can say so, and a blank pane is not.
 */
test("an address of a bot this device does not hold lands the settings menu", async () => {
  const bot = botProfile("gone", {
    id: "bot-gone",
    botId: "star",
    name: "Iota",
    hermesProfile: "iota",
    createdAt: 9,
  })
  await device(bot)
  globalThis.fetch = host(() => ({}))
  await mount(
    <MemoryRouter initialEntries={["/b/bot-not-here"]}>
      <Path />
      <Nav />
      <AppRoutes />
    </MemoryRouter>,
    async () => {
      await until(async () => path() === "/settings", "the settings menu")
      assert.equal(
        missing("[data-slot='bot-door']"),
        true,
        "and no door drawn for a bot that is gone",
      )
    },
  )
})

/**
 * A door belongs to one bot, and a changed id is a new visit: the one ask it makes must belong to the
 * bot whose address it is, or a second bot's door in the same mount would draw without asking its
 * host at all and never open the chat that host would have made (ADR 0221).
 */
test("a second bot's door asks its own host", async () => {
  const first = botProfile("door-first", {
    id: "bot-door-first",
    botId: "gem",
    name: "Kappa",
    hermesProfile: "kappa",
    createdAt: 10,
  })
  const second = botProfile("door-second", {
    id: "bot-door-second",
    botId: "bloom",
    name: "Lambda",
    hermesProfile: "lambda",
    createdAt: 11,
  })
  await device(first)
  await db.profiles.put(second)
  globalThis.fetch = host(() => ({}))
  await mount(
    <MemoryRouter initialEntries={[`/b/${first.id}`]}>
      <Path />
      <Nav />
      <Link to={`/b/${second.id}`} data-switch>
        to the other bot
      </Link>
      <AppRoutes />
    </MemoryRouter>,
    async () => {
      await until(doorUp, "the first bot's door")
      assert.equal(chats, 1, "the bot its address names asked its host once")
      await click(find("[data-switch]"))
      await until(
        async () => find("[data-slot='header-title']")?.textContent?.trim() === "Lambda",
        "the second bot's door",
      )
      assert.equal(chats, 2, "and the bot the address changed to asked its own")
    },
  )
})
