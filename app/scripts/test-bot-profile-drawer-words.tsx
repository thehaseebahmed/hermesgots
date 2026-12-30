/**
 * A drawer dismissed with a file's words unsaved: the profile at 1024px stands in a pop-up over the
 * chat, and Escape, a swipe or the backdrop is how such a pop-up closes — none of which may take a
 * file's own text with it (ADR 0219). The file's back is the way out that asks.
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
  mount,
  path,
  seedSettings,
  type,
  until,
} from "./component-kit.tsx"

/** A host that names one Main for the bot, and answers its profile's three files. */
const host = (session: string): typeof fetch =>
  (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/info"))
      return json({ name: "gots", features: ["chats", "draft_text", "room_marks"] })
    if (url.pathname.includes("/plugins/gots/profile-files"))
      return json({
        files: [
          { id: "soul", path: "SOUL.md", text: "# Soul\n\nYou are **Sparrow**.", modified: 1 },
          { id: "user", path: "memories/USER.md", text: "The reader is Jack.", modified: null },
          { id: "memory", path: "memories/MEMORY.md", text: "", modified: null },
        ],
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

test(
  "a drawer dismissed with a file's words unsaved is refused, and the words stay",
  laptop(async () => {
    const bot = botProfile("drawer-words", {
      id: "bot-drawer-words",
      botId: "crumb",
      name: "Alpha",
      hermesProfile: "alpha",
      createdAt: 1,
    })
    await device(bot)
    globalThis.fetch = host("session-words")
    await mount(doorway(bot), async () => {
      await until(async () => path() === "/c/main-session-words", "the bot's Main")
      await until(async () => Boolean(titlePress()), "the bar's title")
      await click(titlePress())
      await until(async () => Boolean(find("[data-bot-profile]")), "the profile's drawer")

      await click(find('[data-profile-tab="profile"]'))
      await until(async () => Boolean(find('[data-profile-file-card="soul"]')), "the file's card")
      await click(find('[data-profile-file-card="soul"]'))
      await until(async () => Boolean(find("[data-profile-file-screen='soul']")), "the file's screen")

      const edit = () =>
        findAll("button").find((one) => one.getAttribute("aria-label") === "Edit") ?? null
      await until(async () => Boolean(edit()), "the pencil")
      await click(edit())
      const field = () => find("#profile-file-soul") as HTMLTextAreaElement | null
      await until(async () => Boolean(field()), "the field")
      await type(field()!, "# Soul\n\nHalf a thought")

      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      )
      await new Promise((done) => setTimeout(done, 50))
      assert.ok(
        find("[data-profile-file-screen='soul']"),
        "the drawer's file screen still stands",
      )
      assert.ok(
        find("[data-profile-file-screen='soul']")?.closest("[role='dialog']"),
        "inside the drawer it was opened in",
      )
      assert.equal(
        field()?.value,
        "# Soul\n\nHalf a thought",
        "with the words where they were typed",
      )
    })
  }),
)
