/**
 * The browser screen's door when there is no page to draw: the sentence, and the host's own reason
 * for not showing one on the line under it.
 *
 * A host that can't says why in its words (`info`'s `browser_reason`, ADR 0225), and a host that is
 * away has said nothing at all: it is not a host that answered without the feature, and the screen
 * says the one it heard rather than the one it didn't.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter } from "react-router"

import { db, type Profile } from "@/lib/db"
import { BrowserPage } from "@/routes/browser"

import { botProfile, find, json, missing, mount, seedSettings, until, wordsOf } from "./component-kit.tsx"

/** The pane, as the reader reads it: the sentence and the reason under it. */
const pane = () => wordsOf(find('[data-slot="browser-empty"]'))

/** One bot on a host of its own, and a device holding nothing else. */
async function device(bot: Profile) {
  await seedSettings({ activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
}

/** The page at the address a profile's Browser tab opens it at: the bot rides `?bot=`. */
const screen = (bot: Profile) => (
  <MemoryRouter initialEntries={[`/browser?bot=${bot.id}`]}>
    <BrowserPage botId={bot.id} />
  </MemoryRouter>
)

test("a host that answered without the browser is told so", async () => {
  const bot = botProfile("no-browser", { id: "bot-none", botId: "crumb", createdAt: 1 })
  await device(bot)
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/info"))
      return json({ name: "gots", features: ["chats", "context"] })
    return json({})
  }) as typeof fetch

  await mount(screen(bot), async () => {
    await until(async () => pane().includes("can't show a browser"), "the pane saying so")
    assert.match(pane(), /can't show a browser\./, "the host answered without the feature")
    assert.doesNotMatch(pane(), /no-browser\.test/, "and no address stands under it")
    missing("[data-browser-why]", "a host that gave no reason has no subtext")
  })
})

/**
 * A host that can't says why, in its own words (`info`'s `browser_reason`), and the pane quotes them:
 * "can't show a browser" alone leaves a reader with nothing to fix (ADR 0225).
 */
test("a host that says why it can't is quoted in the pane", async () => {
  const bot = botProfile("sandboxed", { id: "bot-sandbox", botId: "crumb", createdAt: 3 })
  await device(bot)
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/info"))
      return json({
        name: "gots",
        features: ["chats"],
        browser_reason:
          "the terminal runs in a \"docker\" sandbox, and the browser's port is not reachable from there",
      })
    return json({})
  }) as typeof fetch

  await mount(screen(bot), async () => {
    await until(async () => Boolean(find("[data-browser-why]")), "the host's reason")
    assert.match(pane(), /can't show a browser\./, "the sentence stands alone")
    assert.equal(
      wordsOf(find("[data-browser-why]")),
      'the terminal runs in a "docker" sandbox, and the browser\'s port is not reachable from there',
      "and the host's words follow as subtext",
    )
    assert.doesNotMatch(pane(), /sandboxed\.test/, "with no address under them")
  })
})

/**
 * A host that never answers is not a host that answered "no": the app cannot tell a dead host from a
 * dead device, so the pane says nobody answered rather than claiming the host can't.
 */
test("a host that answered nothing is told apart from one that refused", async () => {
  const bot = botProfile("quiet", { id: "bot-quiet", botId: "bubble", createdAt: 2 })
  await device(bot)
  globalThis.fetch = (async () => {
    throw new TypeError("fetch failed")
  }) as typeof fetch

  await mount(screen(bot), async () => {
    await until(async () => pane().includes("didn't answer"), "the pane saying nobody answered")
    assert.doesNotMatch(pane(), /can't show a browser/, "no claim about a host that said nothing")
    missing("[data-browser-why]", "and nothing to explain, since it said nothing")
  })
})
