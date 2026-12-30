/**
 * A bot's profile, from 1024px (ADR 0219): the press on its chat's title opens it as a drawer over
 * the chat, which stays behind it, rather than leaving the conversation for a screen. Below 1024px
 * the same press is the address, and the profile is the screen.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter } from "react-router"

import { AppRoutes } from "@/App"
import { db, type Profile } from "@/lib/db"
import {
  Path,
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
  text,
  until,
} from "./component-kit.tsx"

/** A host that names one Main for the bot, and answers the rest of the reads with nothing. */
const host = (session: string): typeof fetch =>
  (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/info"))
      return json({
        name: "gots",
        // The bot reaches for MCP servers and skills, which is what makes the profile's
        // *Capabilities* card offer them (ADR 0219).
        features: [
          "chats",
          "draft_text",
          "room_marks",
          "mcps",
          "mcps_add",
          "mcps_write",
          "mcps_remove",
          "mcps_catalogue",
          "mcps_config",
          "mcps_tools",
          "skills",
        ],
      })
    if (url.pathname.endsWith("/plugins/gots/mcp"))
      return json({
        object: {
          servers: [
            { name: "github", state: "on", source: "config", health: { ok: true, tools: 78 } },
          ],
        },
      })
    if (url.pathname.endsWith("/plugins/gots/chats"))
      return json({
        object: "gots.chats",
        chats: {
          [`main-${session}`]: {
            at: 1_700_000_000_000,
            value: {
              title: "Bot Chat",
              hermesSessionId: session,
              createdAt: 1_700_000_000_000,
              updatedAt: 1_700_000_000_000,
              main: true,
            },
          },
        },
      })
    return json({})
  }) as typeof fetch

async function device(bot: Profile) {
  await seedSettings({ activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.conversations.clear()
  await db.messages.clear()
}

const doorway = (bot: Profile) => (
  <MemoryRouter initialEntries={[`/b/${bot.id}`]}>
    <Path />
    <AppRoutes />
  </MemoryRouter>
)

/**
 * The title block the bar draws for Main: the bot's own name, as the press onto its profile. Read inside
 * the item lane, since at a width with room the Chat list's own bar stands beside it, named "Chat".
 */
const titlePress = () =>
  find("[data-slot='item-lane'] [data-slot='header-title']")?.querySelector("button, a") ??
  (find("[data-slot='item-lane'] [data-slot='header-title']") as HTMLElement | null)

/** A control's own name, as a reader or a screen reader says it: its label, else the words it draws. */
const nameOf = (one: Element) => (one.getAttribute("aria-label") ?? one.textContent ?? "").trim()

test(
  "from 1024px the bot's name opens its profile as a drawer over the chat",
  laptop(async () => {
    const bot = botProfile("drawer", {
      id: "bot-drawer",
      botId: "crumb",
      name: "Alpha",
      hermesProfile: "alpha",
      createdAt: 1,
    })
    await device(bot)
    const calls: string[] = []
    const base = host("session-drawer")
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(String(input instanceof Request ? input.url : input))
      return base(input, init)
    }) as typeof fetch
    await mount(doorway(bot), async () => {
      await until(async () => path() === "/c/main-session-drawer", `the bot's Main ${calls.join(" ")}`)
      await until(async () => Boolean(titlePress()), "the bar's title")
      assert.ok(
        missing("[data-bot-profile]"),
        "nothing of the profile stands over the chat before it is asked",
      )

      await click(titlePress())
      await until(async () => Boolean(find("[data-bot-profile]")), "the profile's drawer")
      assert.equal(path(), "/c/main-session-drawer", "the chat is still the screen behind it")
      assert.match(text(), /Alpha/, "the drawer names the bot")
      assert.equal(
        find("[data-bot-profile]")?.closest("[data-popup-form]")?.getAttribute("data-popup-form"),
        "drawer",
        "and it is the side drawer a laptop gets, not a phone's sheet",
      )

      // One bar over one chat (ADR 0221): the profile's own, not the pop-up's empty strip above it
      // with a second close of its own.
      const dialog = find("[role='dialog']")!
      const bars = findAll("[role='dialog'] header")
      assert.equal(bars.length, 1, "one bar over the drawer")
      assert.ok(bars[0].closest("[data-bot-profile]"), "and it is the profile's own")
      const closes = findAll("[role='dialog'] button").filter((one) => nameOf(one) === "Close")
      assert.equal(closes.length, 1, "one close control, not two")
      assert.ok(closes[0].closest("[data-bot-profile]"), "and the profile's bar draws it")
      const named = document.getElementById(dialog.getAttribute("aria-labelledby") ?? "")
      assert.equal(named?.textContent, "Alpha", "while the drawer is still named the bot, for a reader")
      // The bar wears the surface it stands on: the drawer's own fill, not the page's behind it.
      assert.match(
        bars[0].className,
        /bg-popover\/80/,
        "and its fill is the drawer's, not the page's",
      )

      // The drawer is over the chat, so its own tabs move inside it: a tab press that changed the
      // address would take the chat away with it.
      await click(find('[data-profile-tab="profile"]'))
      await until(async () => Boolean(find("[data-profile-profile]")), "the profile's own tab")
      assert.equal(path(), "/c/main-session-drawer", "the chat is still the screen behind it")
      assert.equal(
        find("[data-bot-profile]")?.closest("[data-popup-form]")?.getAttribute("data-popup-form"),
        "drawer",
        "and the drawer still stands",
      )

      await click(find('[data-profile-tab="browser"]'))
      await until(async () => Boolean(find("[data-profile-browser]")), "the browser's tab")
      assert.equal(path(), "/c/main-session-drawer", "still the chat's address")

      // MCP is a page the profile reaches for, and it opens inside the drawer rather than leaving the
      // chat for its settings address (ADR 0221): the page's own bar and body, over the same chat.
      await click(find('[data-profile-tab="profile"]'))
      await until(async () => Boolean(find('[data-bot-page="mcps"]')), "the capability's row")
      await click(find('[data-bot-page="mcps"]'))
      await until(async () => Boolean(find("[data-mcp-tab]")), "the MCP page, in the drawer")
      assert.equal(path(), "/c/main-session-drawer", "with the chat's address unmoved")
      assert.equal(
        find("[data-bot-profile]")?.getAttribute("data-bot-profile-page"),
        "mcps",
        "the page drawn in the drawer it was opened from",
      )
      assert.equal(
        find("[data-bot-profile] h1")?.textContent?.trim(),
        "MCP",
        "under its own name",
      )
      assert.ok(find("[data-mcp-add]"), "with the page's own control in the bar")
      assert.match(
        (find("[data-bot-profile] header") as HTMLElement).className,
        /bg-popover\/80/,
        "and the page's bar on the drawer's own surface too",
      )

      // A server's own screen opens in the drawer too: the page is drawn over a chat, so no row of
      // it may move the address that chat stands at (ADR 0221).
      await click(find('[data-mcp="github"] button'))
      await until(async () => Boolean(find("[data-mcp-detail]")), "the server's own screen")
      assert.equal(path(), "/c/main-session-drawer", "with the chat's address")
      assert.equal(
        find("[data-bot-profile] h1")?.textContent?.trim(),
        "github",
        "titled with the server it is of",
      )

      // The first back leaves that screen for the page, the second the page for the profile.
      const backToPage = () =>
        findAll("button").find((one) => one.getAttribute("aria-label") === "Back")
      await click(backToPage())
      await until(
        async () => Boolean(find("[data-mcp-tab]")) && !find("[data-mcp-detail]"),
        "the MCP page, again",
      )
      assert.equal(path(), "/c/main-session-drawer", "the chat is still the address behind it")

      // Back returns to the profile, in the same drawer, where the reader left it.
      const back = findAll("button").find((one) => one.getAttribute("aria-label") === "Back")
      assert.ok(back, "a way back onto the profile")
      await click(back)
      await until(async () => Boolean(find("[data-profile-profile]")), "the profile, again")
      assert.equal(path(), "/c/main-session-drawer", "still the chat's address")
      assert.equal(
        find("[data-bot-profile]")?.getAttribute("data-bot-profile-page"),
        null,
        "and no page over it",
      )
    })
  }),
)

test(
  "the drawer names the bot itself, and says its host under the name",
  laptop(async () => {
    const bot = botProfile("drawer-namesake", {
      id: "bot-drawer",
      botId: "crumb",
      name: "Alpha",
      hermesProfile: "alpha",
      createdAt: 1,
      baseUrl: "https://hermes.domain.com/v1",
    })
    await device(bot)
    // A second bot wearing the same name at another host is what a list would say a host against.
    await db.profiles.put(
      botProfile("elsewhere", {
        id: "bot-elsewhere",
        name: "Alpha",
        baseUrl: "https://hermes.example.com/v1",
        createdAt: 2,
      }),
    )
    globalThis.fetch = host("session-namesake")
    await mount(doorway(bot), async () => {
      await until(async () => path() === "/c/main-session-namesake", "the bot's Main")
      await until(async () => Boolean(titlePress()), "the bar's title")
      await click(titlePress())
      await until(async () => Boolean(find("[data-bot-profile]")), "the profile's drawer")
      assert.equal(
        find("[data-bot-profile-name]")?.textContent?.trim(),
        "Alpha",
        "the bot, by its own name",
      )
      assert.equal(
        find("[data-bot-profile-host]")?.textContent?.trim(),
        "domain",
        "with the host its namesake makes worth saying under it",
      )
      const dialog = find("[role='dialog']")!
      const named = document.getElementById(dialog.getAttribute("aria-labelledby") ?? "")
      assert.equal(named?.textContent, "Alpha", "and the drawer is named the same way, for a reader")
    })
  }),
)
