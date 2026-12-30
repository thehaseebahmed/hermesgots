/**
 * A bot's settings as a multi-step screen (ADR 0055): the rows it draws, the pages they open, and
 * the addresses that land where.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db } from "@/lib/db"
import { holdLive, holdOpening } from "@/lib/live"
import { MIN_PLUGIN_VERSION } from "@/lib/plugin-version"
import { SettingsPage } from "@/routes/settings"
import {
  Path,
  absent,
  GENERAL,
  botProfile,
  click,
  find,
  findAll,
  laptop,
  mediaHost,
  missing,
  mount,
  path,
  seedSettings,
  shutSheet,
  text,
  type,
  until,
  wordsOf,
} from "./component-kit.tsx"

/** Every feature the gated pages need, so a test starts from a host that has them all. */
const ALL = [
  "general_page",
  "terminal_page",
  "delegation_page",
  "browser_page",
  "tts_page",
  "stt_page",
  "vault_page",
  "llm_providers",
  "dictation",
  "mcps",
  "afk_picks",
  "skills",
]

const settings = (entry: string) => (
  <MemoryRouter initialEntries={[entry]}>
    <Path />
    <Routes>
      <Route path="/settings/:section?/:botId?/:tab?/:sub?" element={<SettingsPage />} />
    </Routes>
  </MemoryRouter>
)

/**
 * A bot of this test's own: what a connection's plugin answered is remembered for the page, so each
 * test names its own host and no answer leaks into the next.
 */
async function seed(
  name: string,
  features: string[] | "away",
  patch = {},
  host = {},
  settings: Parameters<typeof seedSettings>[0] = {},
) {
  await seedSettings(settings)
  await db.profiles.clear()
  await db.profiles.put(botProfile(name, patch))
  mediaHost({ features, general: GENERAL, ...host })
}

const rows = () => findAll("[data-bot-page]").map((row) => row.getAttribute("data-bot-page"))
const row = (segment: string) => find(`[data-bot-page="${segment}"]`)
/** Any heading the list still draws: ADR 0055 took them all out. */
const headings = () =>
  findAll(
    "[data-bot-settings-list] h1, [data-bot-settings-list] h2, [data-bot-settings-list] h3",
  ).map((heading) => heading.textContent)
/** The cards the list draws, each with the pages it holds. */
const cards = () =>
  findAll("[data-bot-settings-list] [data-settings-group]")
    .map((card) =>
      [...card.querySelectorAll("[data-bot-page]")].map((one) => one.getAttribute("data-bot-page")),
    )
    .filter((pages) => pages.length)
/** The icons a row wears: its page's own, and no chevron beside it. */
const iconsPerRow = () =>
  findAll("[data-bot-page]").map((one) => one.querySelectorAll("svg").length)
/** What a user reads on an element, with its spacing flattened. */
const back = () => find('button[aria-label="Back"]')
const titles = () => findAll("h1").map((heading) => heading.textContent)

test("Advanced is two sections: what the app owns, and what Hermes serves", async () => {
  await seed("list-order", ALL)
  await mount(settings("/settings/bots/bot-1/advanced"), async () => {
    assert.deepEqual(
      findAll("[data-bot-settings-list] > p").map((one) => wordsOf(one)),
      ["Gots", "Hermes"],
      "two captions, one a section",
    )
    assert.deepEqual(
      rows(),
      [
        "coding",
        "general",
        "terminal",
        "delegation",
        "browser-settings",
        "text-to-speech",
        "speech-to-text",
        "vault",
        "llm-providers",
      ],
      "the pages in their sections' order: Gots's, then Hermes's host tabs, then its providers",
    )
    assert.deepEqual(
      cards(),
      [
        ["coding"],
        [
          "general",
          "terminal",
          "delegation",
          "browser-settings",
          "text-to-speech",
          "speech-to-text",
          "vault",
          "llm-providers",
        ],
      ],
      "a card per group: Gots's own pages, then Hermes's",
    )
    assert.deepEqual(
      findAll("[data-bot-settings-list] [data-setting]").map((one) =>
        one.getAttribute("data-setting"),
      ),
      ["base-url", "server-key", "plugin", "connection"],
      "and the bot's own address, key, plugin and connection lead it, under Gots",
    )
    assert.deepEqual(
      findAll("[data-bot-page]").map((one) => one.textContent),
      [
        "CodingAway From Keyboard and this bot's pick budget",
        "GeneralModel, limits, session timeouts and update settings",
        "TerminalThe backend and the shell this bot's commands run in",
        "DelegationSubagent model, limits and approvals",
        "BrowserTimeouts, headed mode, the engine and the profiles",
        "Text-to-speechThe provider and the voice this bot speaks with",
        "Speech-to-textEvery setting the host's stt section declares",
        "VaultThe password managers this bot can read",
        "LLM ProvidersThe API keys this bot's providers use",
      ],
      "every row is its name over the line saying what it holds",
    )
    assert.deepEqual(headings(), [], "and no headings: a caption names a card, and none is a heading")
  })
})

test("a bot's own rows say how it is heard, under the plugin it is heard from", async () => {
  await seed("connection-row", ALL)
  /** The row's own words: its title, its word for the status, and the line under that word. */
  const heard = () => wordsOf(find('[data-setting="connection"]'))
  // A bot with no stream open and none on its way has no connection to report, and is not called
  // polling: nothing polls on its behalf.
  await mount(settings("/settings/bots/bot-1/advanced"), async () => {
    const row = find('[data-setting="connection"]')
    assert.equal(
      row?.previousElementSibling?.getAttribute("data-setting"),
      "plugin",
      "drawn directly under the plugin its host runs",
    )
    assert.ok(heard().startsWith("Connection"), "named for what it reports")
    assert.ok(heard().includes("Off (No stream open)"), "the status and its reason on one line")
    assert.ok(
      find('[data-setting="connection"] .text-muted-foreground'),
      "and a bot nothing is heard for reads muted",
    )
  })
  // A stream on its way is what polling reads as, in the warning tone: a colour says it before the
  // words do.
  const settling = holdOpening(botProfile("connection-row"))
  try {
    await mount(settings("/settings/bots/bot-1/advanced"), async () => {
      assert.ok(heard().includes("Polling (Stream connecting)"), "a stream still opening is polling")
      assert.ok(
        find('[data-setting="connection"] .text-warning'),
        "and wears the warning tone while its stream is missing",
      )
    })
  } finally {
    settling()
  }
  // With the stream held open the same row says push: it reports the store rather than guessing.
  const release = holdLive(botProfile("connection-row"))
  try {
    await mount(settings("/settings/bots/bot-1/bot"), async () => {
      assert.ok(heard().includes("Push (Stream open)"), "an open stream is what the row says")
      assert.ok(find('[data-setting="connection"] .text-primary'), "in the accent a value is")
      assert.equal(
        Boolean(find('[data-setting="connection"] .text-warning')),
        false,
        "and nothing of the warning's tone",
      )
      assert.equal(heard().includes("Polling"), false, "and nothing of the timer's word")
    })
  } finally {
    release()
  }
  // A bot turned off is the same answer as one with no key: there is no connection, and no timer —
  // even while this device holds a stream open for the host it shares a key with.
  await seed("connection-off", ALL, { disabled: true })
  const sibling = holdLive(botProfile("connection-off"))
  try {
    await mount(settings("/settings/bots/bot-1/bot"), async () => {
      assert.ok(heard().includes("Off (No stream open)"), "a bot turned off has no connection")
      assert.equal(heard().includes("Polling"), false, "and is not described as polling")
      assert.equal(heard().includes("Push"), false, "nor as a stream it does not have")
    })
  } finally {
    sibling()
  }
})

/** The page each feature gates, and the row that page would have drawn. */
const GATED = [
  { feature: "llm_providers", segment: "llm-providers", name: "LLM Providers" },
  { feature: "mcps", segment: "mcps", name: "MCP" },
  { feature: "skills", segment: "skills", name: "Skills" },
  { feature: "afk_picks", segment: "coding", name: "Coding" },
  { feature: "stt_page", segment: "speech-to-text", name: "Speech-to-text" },
  { feature: "delegation_page", segment: "delegation", name: "Delegation" },
  { feature: "terminal_page", segment: "terminal", name: "Terminal" },
  { feature: "browser_page", segment: "browser-settings", name: "Browser" },
  { feature: "tts_page", segment: "text-to-speech", name: "Text-to-speech" },
  { feature: "vault_page", segment: "vault", name: "Vault" },
] as const

for (const { feature, segment, name } of GATED) {
  test(`a host that withholds ${feature} draws no ${name} row, and its address lands on the bot's page`, async () => {
    await seed(
      `gate-${feature}`,
      ALL.filter((one) => one !== feature),
    )
    await mount(settings(`/settings/bots/bot-1/${segment}`), async () => {
      assert.ok(missing(`[data-bot-page="${segment}"]`), `no ${name} row on the settings card`)
      assert.equal(path(), "/settings/bots/bot-1", "the bot's own address, in place")
      assert.ok(find("[data-bot-profile]"), "and its profile is what is drawn")
    })
  })
}

test("with AFK off the bot's list has no Coding row, and its address lands on the bot's page", async () => {
  // Developer Settings' AFK switch, off: the host still advertises `afk_picks`, and AFK's page is
  // answered as one the host hasn't got (ADR 0254).
  await seed("afk-off", ALL, {}, {}, { afk: false })
  await mount(settings("/settings/bots/bot-1/advanced"), async () => {
    await until(async () => rows().length > 0, "the bot's pages")
    assert.equal(rows().includes("coding"), false, "no Coding row")
    assert.ok(row("general"), "and the rest of the pages stand")
  })
  await mount(settings("/settings/bots/bot-1/coding"), async () => {
    await until(async () => path() === "/settings/bots/bot-1", "the address landing on the bot's page")
    assert.ok(find("[data-bot-profile]"), "the bot's own page is drawn")
    assert.ok(missing("[data-pick-budget]"), "and no budget to set")
  })
})

test("a host that hasn't answered yet keeps the address, and draws the list meanwhile", async () => {
  await seed("gate-unknown", "away")
  await mount(settings("/settings/bots/bot-1/mcps"), async () => {
    assert.equal(path(), "/settings/bots/bot-1/mcps", "the address it was asked for stands")
    assert.ok(find("[data-bot-card]"), "and the bot's own page is drawn until it answers")
  })
})

test("the segments that named pages before the list land where those pages are now", async () => {
  await seed("old-chat", ALL)
  await mount(settings("/settings/bots/bot-1/chat"), async () => {
    assert.equal(
      path(),
      "/settings/bots/bot-1",
      "chat's page is gone, so its address is the bot's own now",
    )
    assert.ok(find("[data-bot-profile]"), "and its profile is what is drawn")
  })
  await seed("old-dictation", ALL)
  await mount(settings("/settings/bots/bot-1/dictation"), async () => {
    assert.equal(path(), "/settings/bots/bot-1/speech-to-text", "dictation is Speech-to-text")
    assert.deepEqual(titles(), ["Speech-to-text"], "and the screen is named for it")
  })
})

test("a bot's settings offers no Models page", async () => {
  await seed("models-gone", ALL)
  await mount(settings("/settings/bots/bot-1/advanced"), async () => {
    assert.ok(missing('[data-bot-page="models"]'), "no Models row among the list's rows")
  })
})

test("the address that named the Models page lands on the bot's list", async () => {
  await seed("models-address", ALL)
  await mount(settings("/settings/bots/bot-1/models"), async () => {
    assert.equal(path(), "/settings/bots/bot-1", "the bot's own address, in the one asked for")
    assert.ok(find("[data-bot-profile]"), "and its profile is what is drawn")
  })
})

test("an address naming no page of this bot's lands on its list", async () => {
  await seed("unknown-segment", ALL)
  await mount(settings("/settings/bots/bot-1/nonsense"), async () => {
    assert.equal(path(), "/settings/bots/bot-1", "the bot's own address")
    assert.ok(find("[data-bot-profile]"), "and its profile is what is drawn")
  })
})

test("a fourth segment that names no edit of its page lands on the page", async () => {
  await seed("unknown-edit", ALL)
  await mount(settings("/settings/bots/bot-1/general/nonsense"), async () => {
    assert.equal(path(), "/settings/bots/bot-1/general", "the page it was asked under")
    assert.deepEqual(titles(), ["General"], "which is drawn, in the entry the address had")
    assert.doesNotMatch(text(), /Cannot GET|no edit/, "and nothing says the address was wrong")
  })
})

test("a fourth segment under a page with no sub-screens lands on the page too", async () => {
  await seed("sub-under-none", ALL)
  await mount(settings("/settings/bots/bot-1/coding/nonsense"), async () => {
    assert.equal(path(), "/settings/bots/bot-1/coding", "Coding, the page the segment followed")
    assert.deepEqual(titles(), ["Coding"], "drawn without a sub-screen it doesn't have")
  })
})

test("an out-of-date plugin's banner is the profile's, and never the list's", async () => {
  await seed("banner-outdated", ALL, { pluginVersion: "0.1.0" }, { version: "0.1.0" })
  await mount(settings("/settings/bots/bot-1/advanced"), async () => {
    assert.doesNotMatch(
      text(),
      /Update this bot's plugin/,
      "a reader listing pages is not told to update",
    )
    assert.equal(rows().length, 9, "and every page row stands")
  })
})

test("on a phone a row pushes its page, and the page's back returns to the list", async () => {
  await seed("push", ALL)
  await mount(settings("/settings/bots/bot-1/advanced"), async () => {
    assert.deepEqual(
      titles(),
      ["A bot"],
      "the list is a screen of its own, named by the bot's own name",
    )
    await click(row("coding"))
    assert.equal(path(), "/settings/bots/bot-1/coding", "the page has an address of its own")
    assert.deepEqual(titles(), ["Coding"], "named for the page it opened")
    await click(back())
    assert.equal(path(), "/settings/bots/bot-1/advanced", "back returns to the list")
    assert.deepEqual(titles(), ["A bot"], "which is the bot's own name")
  })
})

test(
  "a bot's settings pane is titled with its own name, where a list would say its host",
  laptop(async () => {
    await seed("pane-namesake", ALL)
    // A namesake at another host, so a label would read `A bot (one)`.
    await db.profiles.put(
      botProfile("pane-elsewhere", { id: "bot-2", name: "A bot", createdAt: 2 }),
    )
    await mount(settings("/settings/bots/bot-1/advanced"), async () => {
      assert.deepEqual(
        titles(),
        ["A bot", "General"],
        "the pane is the bot's own screen, so it says the name and no host (ADR 0253)",
      )
    })
  }),
)

test(
  laptop(async () => {
    await seed("wide", ALL)
    await mount(settings("/settings/bots/bot-1/advanced"), async () => {
      assert.ok(find("[data-bot-settings-list]"), "the list is the pane the menu was in")
      absent('a[href="/settings/appearance"]')
      assert.deepEqual(titles(), ["A bot", "General"], "the bot's list beside General")

      await click(row("coding"))
      assert.equal(path(), "/settings/bots/bot-1/coding", "the address carries the segment")
      assert.ok(find("[data-bot-settings-list]"), "the list stays where it was")
      assert.deepEqual(titles(), ["A bot", "Coding"], "and the pane beside it swapped")
      assert.match(text(), /Pick budget/, "to the Coding page")
      assert.doesNotMatch(
        text(),
        /Fallback providers/,
        "and the chain is General's now, not theirs",
      )
    })
  }),
)

test("a page still holds what its page held, each setting over its value", async () => {
  await seed("pages-coding", ALL, { hostId: "host-1" })
  await mount(settings("/settings/bots/bot-1/coding"), async () => {
    assert.deepEqual(titles(), ["Coding"], "the Coding page")
    assert.ok(find("[data-bot-coding]"), "holding its own settings")
    assert.ok(find("[data-pick-budget]"), "each over the value it holds")
  })
})

test("the bot's own edit is its page's own screen, at an address of its own", async () => {
  await seed("pages-edit", ALL)
  await mount(settings("/settings/bots/bot-1/bot/base-url"), async () => {
    await until(async () => Boolean(find("#edit-api-url")), "the field")
    assert.deepEqual(
      titles(),
      ["Edit API URL"],
      "named for what the screen does, since the field holds the address",
    )
    assert.equal(path(), "/settings/bots/bot-1/bot/base-url", "at an address of its own")
    await click(findAll("button").find((one) => wordsOf(one) === "Cancel") ?? null)
    await until(async () => path() === "/settings/bots/bot-1/bot", "the page to come back")
    assert.ok(find("[data-bot-card]"), "the bot's own page, where the row that opened it stands")
  })

  // Every drill-in form says what it does, the host's own keys included.
  await seed("pages-edit-keyed", ALL)
  await mount(settings("/settings/bots/bot-1/general/timezone"), async () => {
    await until(async () => Boolean(find("#edit-timezone")), "the field")
    assert.deepEqual(titles(), ["Edit Timezone"], "a key's form is named the same way")
  })
})

test("the address that named the Name edit is the bot's page now", async () => {
  await seed("name-edit-gone", ALL)
  await mount(settings("/settings/bots/bot-1/bot/name"), async () => {
    assert.equal(path(), "/settings/bots/bot-1/bot", "the bot's own page, in place")
    assert.ok(missing("#edit-name"), "with no field for a name (ADR 0149)")
    assert.ok(find("[data-bot-card]"), "and the bot's own page where the card's page was")
  })
})

test("a back that would throw away typing asks first", async () => {
  await seed("pages-discard", ALL)
  await mount(settings("/settings/bots/bot-1/general/timezone"), async () => {
    await until(async () => Boolean(find("#edit-timezone")), "the field")
    await type(find("#edit-timezone"), "UTC")
    await click(back())
    assert.equal(path(), "/settings/bots/bot-1/general/timezone", "the back holds the screen")
    assert.ok(find("[role='alertdialog']"), "and asks before it throws the typing away")

    await click(
      findAll("[role='alertdialog'] button").find((one) => wordsOf(one) === "Keep editing") ?? null,
    )
    assert.equal(path(), "/settings/bots/bot-1/general/timezone", "keeping the edit stays in it")

    await click(back())
    await click(
      findAll("[role='alertdialog'] button").find((one) => wordsOf(one) === "Discard") ?? null,
    )
    assert.equal(path(), "/settings/bots/bot-1/general", "and discarding leaves")
  })
})

test(
  "an edit drawn as a card is a pop-up: closing it asks nothing",
  laptop(async () => {
    await seed("wide-edit", ALL)
    await mount(settings("/settings/bots/bot-1/general/timezone"), async () => {
      await until(async () => Boolean(find("#edit-timezone")), "the card's field")
      await type(find("#edit-timezone"), "typed-and-abandoned")
      // Clicking out of the card — Escape here — is the whole of saying no.
      await shutSheet(() => find('[role="dialog"]'))
      assert.equal(
        path(),
        "/settings/bots/bot-1/general",
        "the card closes onto the page it was opened over",
      )
      assert.ok(
        missing('[role="alertdialog"]'),
        "with nothing asked: closing a pop-up is the whole of saying no",
      )
      assert.equal(
        (await db.profiles.get("bot-1"))?.baseUrl,
        botProfile("wide-edit").baseUrl,
        "and nothing was written",
      )
    })
  }),
)

test("an untouched edit leaves without a word", async () => {
  await seed("pages-untouched", ALL)
  await mount(settings("/settings/bots/bot-1/general/timezone"), async () => {
    await until(async () => Boolean(find("#edit-timezone")), "the field")
    await click(back())
    assert.equal(
      path(),
      "/settings/bots/bot-1/general",
      "a form nobody typed in is a back, not a question",
    )
    assert.ok(missing('[role="alertdialog"]'), "with nothing to ask")
  })
})
