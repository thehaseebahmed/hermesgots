/**
 * A bot's own page, over a seeded device database and a faked host (ADR 0055, ADR 0104, ADR 0143):
 * what the bot is under the caption *Bot* — its switches, the plugin its host runs, its profile, and
 * how it connects — with no heading at all, every setting a title over the line saying what it is for
 * and the value it holds in the accent colour, "Not set" where it holds nothing, a value's tap
 * opening its edit as a pushed screen and its pick as a bottom sheet, and the write each lands at the
 * fetch boundary. The settings behind it — every other page's row — sit in one card under *Settings*,
 * which the list's own test holds.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { useLiveQuery } from "dexie-react-hooks"
import { useState } from "react"
import { MemoryRouter, Route, Routes, useParams } from "react-router"

import { BotSettingsPage } from "@/components/bot-settings"
import { BotProfile } from "@/components/bot-profile"
import { Screen } from "@/components/settings-chrome"
import { useReadAttempt } from "@/lib/read-attempt"
import { botSubOf } from "@/lib/bot-subs"
import { botTabOf } from "@/lib/bot-tabs"
import { db } from "@/lib/db"
import {
  Path,
  absent,
  botProfile,
  click,
  find,
  findAll,
  json,
  labelled,
  laptop,
  missing,
  mount,
  path,
  refuseFirst,
  seedSettings,
  type,
  until,
  wordsOf,
} from "./component-kit.tsx"

/** General draws the host's Subagent model only where its plugin advertises the override. */
const FEATURES = ["delegation_model"]

const DELEGATION = {
  fields: [
    { key: "delegation.backend", kind: "string" as const, section: "" },
    { key: "delegation.compression_threshold_tokens", kind: "number" as const, section: "" },
    { key: "delegation.inherit_mcp_toolsets", kind: "boolean" as const, section: "" },
    { key: "delegation.max_iterations", kind: "number" as const, section: "" },
    { key: "delegation.max_summary_chars", kind: "number" as const, section: "" },
    { key: "delegation.child_timeout_seconds", kind: "number" as const, section: "" },
    {
      key: "delegation.reasoning_effort",
      kind: "select" as const,
      section: "",
      options: ["", "low", "high"],
    },
    { key: "delegation.max_concurrent_children", kind: "number" as const, section: "" },
    { key: "delegation.independent_completions", kind: "boolean" as const, section: "" },
    { key: "delegation.max_spawn_depth", kind: "number" as const, section: "" },
    { key: "delegation.orchestrator_enabled", kind: "boolean" as const, section: "" },
    { key: "delegation.oneshot_max_children", kind: "number" as const, section: "" },
    { key: "delegation.subagent_auto_approve", kind: "boolean" as const, section: "" },
    {
      key: "delegation.surface_child_process_notifications",
      kind: "boolean" as const,
      section: "",
    },
  ],
  values: {},
  defaults: {
    "delegation.backend": "default",
    "delegation.compression_threshold_tokens": 0,
    "delegation.inherit_mcp_toolsets": true,
    "delegation.max_iterations": 250,
    "delegation.max_summary_chars": 24000,
    "delegation.child_timeout_seconds": 0,
    "delegation.reasoning_effort": "",
    "delegation.max_concurrent_children": 10,
    "delegation.independent_completions": false,
    "delegation.max_spawn_depth": 1,
    "delegation.orchestrator_enabled": true,
    "delegation.oneshot_max_children": 2,
    "delegation.subagent_auto_approve": false,
    "delegation.surface_child_process_notifications": false,
  },
}

/** The host's General block, as its schema offers it: a key at the top level and one in a section. */
const HOST_GENERAL = {
  fields: [
    { key: "timezone", kind: "string" as const, section: "" },
    { key: "session.terminal_continue", kind: "boolean" as const, section: "session" },
  ],
  values: { timezone: "Europe/London" },
  defaults: {},
}

function LivePage() {
  const { tab, sub } = useParams()
  const profile = useLiveQuery(() => db.profiles.get("bot-1"), [])
  if (!profile) return null
  // The bot's page is its profile; its edits are addressed under its own segment.
  if (!tab)
    return (
      <div data-general-page>
        <BotProfile key={profile.id} profile={profile} tab="profile" />
      </div>
    )
  const shown = botTabOf(tab) ?? "bot"
  return (
    <Screen title={shown}>
      <div data-general-page>
        <BotSettingsPage
          key={profile.id}
          profile={profile}
          tab={shown}
          sub={botSubOf(shown, sub)}
        />
      </div>
    </Screen>
  )
}

const general = (entry = "/settings/bots/bot-1") => (
  <MemoryRouter initialEntries={[entry]}>
    <Path />
    <Routes>
      <Route path="/settings/bots/:botId/:tab?/:sub?" element={<LivePage />} />
    </Routes>
  </MemoryRouter>
)

type Sent = { method: string; path: string; body: Record<string, unknown> | null }

/**
 * A host answering the plugin's `info` (its features and version), the delegation route and its
 * models, and recording every request it was sent.
 */
function host({
  features = FEATURES,
  version = "0.81.0" as string | null,
  models = ["own-model", "cheap-model"],
  away = false,
  noDelegation = false,
  customDelegation = false,
  generalRefusals = 0,
  noGeneral = false,
}: {
  features?: string[]
  version?: string | null
  models?: string[]
  /** A host that hasn't answered at all: no feature list, so no page has a gate to read. */
  away?: boolean
  /** A host whose schema carries no delegation category, so its page can't be read. */
  noDelegation?: boolean
  /** A host whose delegation section points at an endpoint written by hand. */
  customDelegation?: boolean
  /** How many of its General settings reads this host refuses before it answers with the block. */
  generalRefusals?: number
  /** A host whose schema carries no General block, so its page reads as an answer without one. */
  noGeneral?: boolean
} = {}) {
  const calls: Sent[] = []
  const refuseGeneral = refuseFirst(
    generalRefusals,
    "This bot's config.yaml can't be read right now.",
  )
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const method = (init?.method ?? "GET").toUpperCase()
    const body = init?.body ? JSON.parse(String(init.body)) : null
    calls.push({ method, path: url.pathname, body })
    if (url.pathname.endsWith("/plugins/gots/info"))
      return away
        ? json({ error: { message: "Not home." } }, 503)
        : json({ name: "gots", version, features })
    if (url.pathname.endsWith("/plugins/gots/general")) {
      const refusal = refuseGeneral()
      if (refusal) return refusal
      return json(noGeneral ? {} : { general: HOST_GENERAL })
    }
    if (url.pathname.endsWith("/plugins/gots/delegation-settings"))
      return noDelegation
        ? json({ error: { message: "No delegation category." } }, 501)
        : json({ object: "gots.delegation_settings", delegation: DELEGATION })
    if (url.pathname.endsWith("/plugins/gots/delegation"))
      return json({
        delegation: body ? body.delegation : null,
        ...(customDelegation && !body ? { custom: true } : {}),
      })
    if (url.pathname.endsWith("/api/model/options"))
      return json({
        model: "own-model",
        provider: "openrouter",
        providers: [
          {
            slug: "openrouter",
            name: "OpenRouter",
            is_current: true,
            authenticated: true,
            models,
          },
        ],
      })
    return json({})
  }
  return { calls, fetch: fetch as unknown as typeof globalThis.fetch }
}

/**
 * A bot of this test's own: what a connection's plugin answered is remembered for the page, so each
 * test names its own host and no answer leaks into the next.
 */
async function seed(
  name: string,
  patch = {},
  features: string[] = FEATURES,
  options: Parameters<typeof host>[0] = {},
) {
  await seedSettings()
  await db.profiles.clear()
  await db.profiles.put(botProfile(name, patch))
  const server = host({ ...options, features })
  globalThis.fetch = server.fetch
  return server.calls
}

/** What a user reads on an element, with its spacing flattened. */
const page = () => find("[data-general-page]")
/** Where a string sits on the page, for asking what comes before what. */
const at = (needle: string) => wordsOf(page()).indexOf(needle)
/** Any heading the page still draws: the captions replaced them. */
const headings = () =>
  findAll("[data-general-page] h1, [data-general-page] h2, [data-general-page] h3").map((one) =>
    one.textContent?.trim(),
  )
/** A caption: the muted line standing over a card of its own. */
const caption = (title: string) =>
  findAll("[data-general-page] p").find((one) => one.textContent?.trim() === title) ?? null
/** The card a caption names: what follows it. */
const card = (title: string) => caption(title)?.nextElementSibling ?? null
/** The rows of a card, in the order it draws them. */
const rowsIn = (title: string) =>
  [...(card(title)?.querySelectorAll("[data-setting]") ?? [])].map((one) =>
    one.getAttribute("data-setting"),
  )
/** A setting's row, and what a user reads on it. */
const row = (id: string) => find(`[data-setting="${id}"]`)
const rowText = (id: string) => wordsOf(row(id))
/** The value a row holds, in the accent colour. */
const accent = (id: string) => row(id)?.querySelector(".text-primary")?.textContent ?? null
/** A button the page draws, by the words on it. */
const button = (label: string) =>
  findAll("[data-general-page] button").find((one) => wordsOf(one) === label) ?? null

/** The bottom sheet a pick opens on a phone: its list of buttons, and the choices it offers. */
const sheet = (label: string) => find(`[data-pick-list="${label}"]`)
const choices = (label: string) => findAll(`[data-pick-list="${label}"] li > button`)
const choice = (label: string, name: string) =>
  choices(label).find((one) => wordsOf(one) === name) ?? null
/** A model a model pick offers, in the sheet it opened. */
const modelOption = (name: string) =>
  findAll("[role=radio]").find((one) => wordsOf(one) === name) ?? null
/** Opens a setting's pick, and waits for the sheet it opens. */
async function openPick(id: string) {
  await click(row(id))
  await until(
    async () =>
      Boolean(find("[data-pick-list]")) ||
      Boolean(find("[data-bot-image]")) ||
      Boolean(find("[role=radiogroup]")),
    "the pick's sheet",
  )
}

test("the profile keeps the bot's brain, and nothing of its settings pages", async () => {
  await seed("general-old-groups", { hostId: "host-1" })
  await mount(general(), async () => {
    assert.equal(
      (find("[data-bot-profile] h1") ?? find("[data-general-page] h1"))?.textContent,
      "A bot",
      "the profile's one heading is the bot's name",
    )
    // The switch that hides the bot is its host's page's (ADR 0250): the profile holds the brain and
    // the way out. Muting is the bar's menu now, and the plugin, the image and the connection are the
    // bot's own page under `Advanced`.
    const profile = wordsOf(find("[data-profile-profile]"))
    assert.doesNotMatch(profile, /Enabled/, "no switch of the bot's own on its profile")
    for (const gone of ["Mute notifications", "Bot Profile", "Image", "Plugin", "API base URL"])
      assert.doesNotMatch(profile, new RegExp(gone), `nothing of ${gone} on the profile`)
    assert.match(profile, /Model/, "and the brain's model under the files")
    assert.match(profile, /Fallback model/)
  })
})

test("the models rows hold what the bot thinks with, and nothing else", async () => {
  await seed("general-values", { botId: "pixel" })
  await mount(general(), async () => {
    assert.equal(rowText("brain-model").startsWith("Model"), true, "the model row is named")
    assert.doesNotMatch(rowText("brain-model"), /thinks with/, "with no line under it")
    assert.equal(
      rowText("brain-fallback").startsWith("Fallback model"),
      true,
      "and the fallback's is named too",
    )
    assert.doesNotMatch(rowText("brain-fallback"), /when that model fails/, "with no line either")
    assert.ok(missing('[data-setting="name"]'), "no Name row: the name is the host's")
    assert.ok(
      missing('[data-setting="plugin"]'),
      "and the plugin is the bot's own page, under Advanced",
    )
    assert.ok(missing('[data-setting="image"]'), "the picture is the face above the files")
  })
})


test("a setting that holds nothing says Not set, muted, and nothing is typed into", async () => {
  await seed("general-empty", { apiKey: "" })
  await mount(general(), async () => {
    assert.equal(rowText("brain-fallback"), "Fallback modelNot set", "a fallback nothing set says so")
    assert.equal(accent("brain-fallback"), null, "and the words are not in the accent colour")
    absent('[data-general-page] input:not([type="checkbox"])', "no card holds a text box")
    absent("[data-general-page] textarea", "and nothing else on the page is typed into")
  })
})


test("an unlinked bot is asked for its address and key on its own page, and a linked one is not", async () => {
  await seed("general-unlinked", {}, [])
  await mount(general("/settings/bots/bot-1/bot"), async () => {
    assert.ok(row("base-url"), "an unlinked bot's own address")
    assert.ok(row("server-key"), "and its own key")
    absent('[data-setting="subagent-model"]', "and no subagent model row on the bot's own page")
  })

  await seed("general-linked", { hostId: "host-1" }, [])
  await mount(general("/settings/bots/bot-1/bot"), async () => {
    absent('[data-setting="base-url"]', "the host knows its address")
    absent('[data-setting="server-key"]', "and holds the key")
    assert.ok(!caption("Hermes"), "a linked bot has no Hermes card at all")
  })
})


test("the Hermes card is the unlinked bot's own address and key, and a linked bot has none", async () => {
  await seed("general-delegation", { hostId: "host-1" })
  await mount(general("/settings/bots/bot-1/bot"), async () => {
    assert.ok(!row("base-url"), "a linked bot has no address of its own to set")
    assert.ok(!row("server-key"), "nor a key")
    assert.deepEqual(
      findAll("[data-bot-card] [data-setting]").map((one) => one.getAttribute("data-setting")),
      ["plugin", "connection"],
      "only the plugin it runs, and how this device hears it",
    )
  })

  await seed("general-address", {}, [])
  await mount(general("/settings/bots/bot-1/bot"), async () => {
    assert.deepEqual(
      findAll("[data-bot-card] [data-setting]").map((one) => one.getAttribute("data-setting")),
      ["base-url", "server-key", "plugin", "connection"],
      "an unlinked bot's address, its key, the plugin it runs and how it is heard — in that order",
    )
  })
})


test("Cancel writes nothing at all, and returns to the page", async () => {
  await seed("general-name-cancel")
  await mount(general("/settings/bots/bot-1/bot"), async () => {
    await click(row("base-url"))
    await type(find("#edit-api-url"), "http://typed-and-abandoned.test/v1")
    await click(button("Cancel"))
    assert.equal(
      (await db.profiles.get("bot-1"))?.baseUrl,
      botProfile("general-name-cancel").baseUrl,
      "the profile is untouched",
    )
    // Coming back is a step of its own, taken once the screen has settled: a bare read here loses
    // the race when the whole tier runs together.
    await until(async () => path() === "/settings/bots/bot-1/bot", "the page to come back")
    assert.equal(path(), "/settings/bots/bot-1/bot", "and the page is back")
  })
})


test("the API key's edit masks the key, and Save waits for a change", async () => {
  await seed("general-key-edit")
  await mount(general("/settings/bots/bot-1/bot/server-key"), async () => {
    const field = find("#edit-api-key") as HTMLInputElement | null
    assert.ok(field, "the key's own field")
    assert.equal(field?.getAttribute("type"), "password", "the key is masked while it is typed")
    assert.ok(find('[aria-label="Show key"]'), "with the way to show it")
    assert.equal(
      (button("Save") as HTMLButtonElement | null)?.disabled,
      true,
      "and nothing to save until it moves",
    )

    await click(find('[aria-label="Show key"]'))
    assert.equal(find("#edit-api-key")?.getAttribute("type"), "text", "the toggle shows the key")
    assert.ok(find('[aria-label="Hide key"]'), "and offers to hide it again")

    await type(find("#edit-api-key"), "new-key")
    assert.equal(
      (button("Save") as HTMLButtonElement | null)?.disabled,
      false,
      "a change can be saved",
    )
    await click(button("Save"))
    assert.equal((await db.profiles.get("bot-1"))?.apiKey, "new-key", "and the write lands")
    // Save writes, then leaves: the way back is a tick after the write, and asserting the address
    // straight away read the old one under a loaded runner (this test failed that way on main).
    await until(async () => path() === "/settings/bots/bot-1/bot", "the page to come back")
    assert.equal(path(), "/settings/bots/bot-1/bot", "back on the page")
  })
})

test("the profile's face opens the bot characters as pictures, and a pick is written", async () => {
  await seed("general-image-pick")
  await mount(general(), async () => {
    await click(find("[data-profile-image]"))
    const pictures = () => findAll("[data-bot-image]")
    await until(async () => pictures().length > 1, "the characters, drawn as pictures")
    assert.ok(
      pictures().find((one) => wordsOf(one) === "Bubble"),
      "each by the name it is called",
    )

    await click(pictures().find((one) => wordsOf(one) === "Bubble") ?? null)
    assert.equal((await db.profiles.get("bot-1"))?.botId, "bubble", "the pick lands on the bot")
    await until(async () => pictures().length === 0, "the picker to close behind the pick")
  })
})


test("a host that refuses the Delegation page says so, and draws no Subagent row", async () => {
  await seed("general-no-delegation", { hostId: "host-1" }, [...FEATURES, "delegation_page"], {
    noDelegation: true,
  })
  await mount(general("/settings/bots/bot-1/delegation"), async () => {
    await until(async () => Boolean(find('[role="alert"]')), "the refusal to be said")
    assert.equal(find('[role="alert"]')?.textContent, "No delegation category.")
    absent('[data-setting="subagent-model"]', "and no row is drawn over a page that can't be read")
  })
})

/**
 * A bot switched to on one connection: both answer at one address and key, so the page is the same
 * instance across the swap. Keyed by the bot it draws, it starts that bot's own read and waits, so
 * neither the refusal nor the row of the bot before it stands over the page (#992).
 */
test("a bot switched to on one connection draws nothing of the bot before it", async () => {
  await seedSettings()
  await db.profiles.clear()
  const address = "http://one.test/v1"
  const first = botProfile("A bot", { id: "bot-1", baseUrl: address, apiKey: "key" })
  const second = botProfile("B bot", { id: "bot-2", baseUrl: address, apiKey: "key" })
  await db.profiles.bulkPut([first, second])

  // The first bot's page cannot be read; the second's answer is still on its way when the page is
  // asked what it draws, which is the moment the bot before it would show.
  const refuseDelegation = refuseFirst(1, "No delegation category.", 501)
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/info"))
      return json({ name: "gots", version: "0.81.0", features: [...FEATURES, "delegation_page"] })
    if (url.pathname.endsWith("/plugins/gots/delegation-settings")) {
      const refusal = refuseDelegation()
      if (refusal) return refusal
      await new Promise((resolve) => setTimeout(resolve, 100))
      return json({ object: "gots.delegation_settings", delegation: DELEGATION })
    }
    return json({})
  }) as unknown as typeof globalThis.fetch

  /** The page, with the bot beneath it swapped the way the route's own param swaps it. */
  function Switched() {
    const [profile, setProfile] = useState(first)
    return (
      <>
        <button type="button" onClick={() => setProfile(second)}>
          To B
        </button>
        <BotSettingsPage profile={profile} tab="delegation" />
      </>
    )
  }

  await mount(
    <MemoryRouter initialEntries={["/settings/bots/bot-1/delegation"]}>
      <Switched />
    </MemoryRouter>,
    async () => {
      await until(async () => Boolean(find('[role="alert"]')), "the first bot's refusal")
      assert.equal(find('[role="alert"]')?.textContent, "No delegation category.")

      await click(findAll("button").find((one) => wordsOf(one) === "To B") ?? null)
      assert.equal(
        find('[role="alert"]')?.textContent ?? null,
        null,
        "the refusal of the bot before it is not on the page",
      )
      absent(
        '[data-setting="subagent-model"]',
        "and neither is the row it would have drawn, before the answer lands",
      )
    },
  )
})

test("a delegation section pointing at a hand-written endpoint reads Custom", async () => {
  await seed("general-custom-delegation", { hostId: "host-1" }, [...FEATURES, "delegation_page"], {
    customDelegation: true,
  })
  await mount(general("/settings/bots/bot-1/delegation"), async () => {
    await until(async () => Boolean(row("subagent-model")), "the Delegation page's first row")
    assert.equal(accent("subagent-model"), "Custom", "an endpoint the host runs on says Custom")
  })
})

test("the Delegation page's Subagent model row opens the host's models, and a pick is written to the host", async () => {
  const calls = await seed("general-subagent-pick", { hostId: "host-1" }, [
    ...FEATURES,
    "delegation_page",
  ])
  await mount(general("/settings/bots/bot-1/delegation"), async () => {
    await until(async () => Boolean(row("subagent-model")), "the Delegation page's first row")
    assert.deepEqual(
      [...(find("[data-bot-delegation]")?.querySelectorAll("[data-setting]") ?? [])].map((one) =>
        one.getAttribute("data-setting"),
      ),
      ["subagent-model", ...DELEGATION.fields.map((field) => field.key)],
      "the model leads, then the host's own keys, with no caption between",
    )
    assert.equal(accent("subagent-model"), "Current Model", "nothing set says Current Model")

    await openPick("subagent-model")
    assert.ok(modelOption("cheap-model"), "the host's models, in a sheet")
    await click(modelOption("cheap-model"))

    const write = calls.find(
      (one) => one.method === "POST" && one.path.endsWith("/plugins/gots/delegation"),
    )
    assert.deepEqual(
      write?.body,
      { delegation: { provider: "openrouter", model: "cheap-model" } },
      "the pick is the delegation model the host is sent",
    )
    assert.equal(
      accent("subagent-model"),
      "openrouter/cheap-model",
      "and the row shows what the host now holds",
    )
  })
})

test("a read the host refused says so, with a way to ask again, and the tap draws the page", async () => {
  const calls = await seed(
    "general-refused-once",
    { hostId: "host-1" },
    [...FEATURES, "general_page"],
    { generalRefusals: 1 },
  )
  const reads = () => calls.filter((one) => one.path.endsWith("/plugins/gots/general"))

  await mount(general("/settings/bots/bot-1/general"), async () => {
    const notice = '[data-bot-general] [role="alert"]'
    await until(async () => Boolean(find(notice)), "the refusal to be said")
    assert.match(
      wordsOf(find(notice)),
      /config\.yaml can't be read right now/,
      "the notice holds the host's own sentence",
    )

    const retry = labelled(`${notice} button`, "Try again")
    assert.ok(retry, "and one control offering to ask the same read again")
    assert.equal(
      retry.getAttribute("title"),
      "Try again",
      "an icon, so the words it is named are what a reader hears",
    )
    assert.equal(wordsOf(retry), "", "and no label is drawn beside it")
    assert.equal(reads().length, 1, "the page asked its General settings once, and was refused")

    await click(retry)
    await until(async () => Boolean(row("timezone")), "the page's rows")

    assert.deepEqual(
      reads().map((one) => one.method),
      ["GET", "GET"],
      "the tap asked the same route again, once",
    )
    absent(notice, "the notice goes with it")
    assert.equal(accent("timezone"), "Europe/London", "and the rows draw what the host holds")
  })
})

test("a host that answers without its General block says so, and offers no retry", async () => {
  await seed("general-no-block", { hostId: "host-1" }, [...FEATURES, "general_page"], {
    noGeneral: true,
  })
  await mount(general("/settings/bots/bot-1/general"), async () => {
    const notice = '[data-bot-general] [role="alert"]'
    await until(async () => Boolean(find(notice)), "the answer")
    assert.equal(
      wordsOf(find(notice)),
      "This host doesn't carry its General settings.",
      "the notice says what the host answered",
    )
    absent(`${notice} button`, "and no control asks again a question the host already answered")
  })
})

test("the bot's own page names the plugin its host runs, and asks nothing else about its connection", async () => {
  const calls = await seed(
    "plugin-named",
    { hostId: "host-1", pluginVersion: "0.120.0" },
    FEATURES,
    { version: "0.81.0" },
  )
  await mount(general("/settings/bots/bot-1/bot"), async () => {
    await until(() => rowText("plugin") === "Plugin version0.81.0", "the plugin's answer")
    assert.equal(accent("plugin"), "0.81.0", "the row holds the version the host runs")

    await until(
      async () => (await db.profiles.get("bot-1"))?.pluginVersion === "0.81.0",
      "the stored version to follow the host's answer",
    )
    // The banner is the profile's, so this page only has to hold the version it read.
    assert.equal(accent("plugin"), "0.81.0", "the version the host runs, on the row")

    // The claim is about what the page asks, not how many times a mount runs it: the app mounts its
    // effects twice in development, and the harness does not.
    const info = calls.filter((one) => one.path.endsWith("/plugins/gots/info"))
    assert.ok(info.length >= 1, "opening the page asked its plugin's info")
    assert.deepEqual(
      calls.filter((one) => one.path.endsWith("/health")),
      [],
      "and asked nothing about its connection",
    )
    assert.deepEqual(
      calls.filter((one) => one.path.endsWith("/models")),
      [],
      "nor for its models",
    )
  })
})

test("a host that answers without a plugin says No plugin, and nothing is written", async () => {
  await seed("plugin-absent", { hostId: "host-1", pluginVersion: "0.1.0" }, FEATURES, {
    version: null,
  })
  await mount(general("/settings/bots/bot-1/bot"), async () => {
    await until(() => rowText("plugin") === "Plugin versionNo plugin", "the host's answer")
    assert.equal(accent("plugin"), null, "an absence reads muted rather than as a value")
    // The host said it runs no plugin, so the version this device stored is gone: the banner that
    // read it cannot keep asking for an update on an answer that says otherwise.
    await until(
      async () => (await db.profiles.get("bot-1"))?.pluginVersion === undefined,
      "the stored version to go with the plugin it named",
    )
    assert.doesNotMatch(
      wordsOf(page()),
      /Update this bot's plugin/,
      "and no banner on this page to say otherwise",
    )
  })
})

test("a plugin answer still owed draws no value line at all", async () => {
  await seed("plugin-owed", { hostId: "host-1" }, FEATURES, { away: true })
  await mount(general("/settings/bots/bot-1/bot"), async () => {
    assert.equal(
      rowText("plugin"),
      "Plugin version",
      "the row names the plugin and holds nothing yet",
    )
    assert.equal(
      row("plugin")?.querySelector(".text-primary") ?? null,
      null,
      "with no value line to read",
    )
  })
})

test("a bot's page offers no routines row", async () => {
  await seed("routines-door", { hostId: "host-1" })
  await mount(general(), async () => {
    absent("[data-bot-routines]", "no Routines row on the bot's page")
    assert.equal(
      findAll("a").some((one) => wordsOf(one).startsWith("Routines")),
      false,
      "and no row wearing the name under another id",
    )
    assert.equal(path(), "/settings/bots/bot-1", "the page it was asked for, drawn as it was")
  })

  // The page is the same list beside a pane, so the row is no more there either.
  await laptop(async () => {
    await mount(general(), async () => {
      absent("[data-bot-routines]", "the row is not drawn beside the pane")
    })
  })()
})
