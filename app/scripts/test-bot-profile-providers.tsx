/**
 * A bot's providers on its profile (ADR 0256): the model providers it thinks with and the speech
 * providers it can hear a take with, listed at the end of the profile tab, each row opening the
 * screen that holds that provider's key and, where the host reads one, its address.
 *
 * The host is faked at the boundary the app already talks to: `llm-providers` for the catalog,
 * `speech` for the `stt` block, and one route per write. A key only ever reaches the screen as the
 * mask the fake host made of it, so nothing here reads, derives or compares one.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { SettingsPage } from "@/routes/settings"
import { db } from "@/lib/db"
import {
  Path,
  botProfile,
  click,
  find,
  findAll,
  findText,
  json,
  labelled,
  laptop,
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

type Provider = {
  slug: string
  label: string
  description: string
  env: string
  base_url_env: string
  base_url: string
  masked: string | null
}

/** What `GET llm-providers` answers: one provider with a key, one without, one with only an address. */
const LLM = {
  providers: [
    {
      slug: "openai",
      label: "OpenAI",
      description: "GPT models, straight from OpenAI.",
      env: "OPENAI_API_KEY",
      base_url_env: "OPENAI_BASE_URL",
      base_url: "",
      masked: "sk-o...c123",
    },
    {
      slug: "groq",
      label: "Groq",
      description: "Fast inference on Groq's hardware.",
      env: "GROQ_API_KEY",
      // One address of its own: the screen draws no address field for it.
      base_url_env: "",
      base_url: "",
      masked: null,
    },
    {
      slug: "zai",
      label: "z.ai",
      description: "A gateway of your own.",
      env: "ZAI_API_KEY",
      base_url_env: "ZAI_BASE_URL",
      base_url: "http://box:8080/v1",
      masked: null,
    },
  ] as Provider[],
  endpoints: [],
}

/** One speech provider, as the host's `stt` block lists it. */
type Voice = {
  name: string
  env?: string
  masked?: string | null
  key_set?: boolean
  base_url?: string
}

/** The `stt` block's providers, as `GET speech` answers them: one keyed, one bare, one with an address. */
const STT_PROVIDERS: Voice[] = [
  { name: "openai", env: "OPENAI_API_KEY", masked: "sk-o...c123", key_set: true, base_url: "" },
  { name: "groq", env: "GROQ_API_KEY", key_set: false },
  { name: "elevenlabs", env: "ELEVENLABS_API_KEY", key_set: false, base_url: "http://mine:9000" },
]

/** A host's speech record: only what the profile's section and its screen read is filled in. */
const speech = (providers = STT_PROVIDERS) => ({
  model: "small",
  models: [],
  cleanup: { model: null, allowed: true, reason: null, level: "light" },
  hearing: { sent: false },
  stt: {
    values: { "stt.local.model": "small" },
    defaults: { "stt.local.model": "base", "stt.enabled": true },
    providers,
  },
})

/** The features a host advertises when it can list and write both halves. */
const FEATURES = ["llm_providers", "speech_model", "stt_settings", "stt_keys"]

/** The mask this fake host makes of a key, as `mask_secret` does. */
const maskOf = (key: string) => (key.length < 12 ? "***" : `${key.slice(0, 4)}...${key.slice(-4)}`)

type Asked = { method: string; path: string; body: Record<string, unknown> | null }

/**
 * A bot of this test's own over a faked host, answering every route the section and its screen ask.
 * Each case names its own host, so no answer leaks into the next.
 */
async function seed(
  name: string,
  {
    features = FEATURES,
    providers = LLM.providers,
    voices = STT_PROVIDERS,
    refuses = "",
  }: {
    features?: string[]
    providers?: Provider[]
    voices?: Voice[]
    /** The sentence a read is refused with, in the host's own words, or `""` where it answers. */
    refuses?: string
  } = {},
) {
  await seedSettings()
  await db.profiles.clear()
  await db.profiles.put(botProfile(name))
  const asks: Asked[] = []
  let llm = { providers: structuredClone(providers), endpoints: [] }
  let stt = structuredClone(voices)
  const block = () => ({ object: "gots.llm_providers", llm })
  // The read answers the whole speech record; a write answers the `stt` block alone, as the
  // plugin's own key and address routes do.
  const speechRecord = () => ({ object: "gots.speech", speech: speech(stt) })
  const sttAnswer = () => ({ object: "gots.stt", stt: speech(stt).stt })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const pathname = new URL(String(input)).pathname
    const method = (init?.method ?? "GET").toUpperCase()
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null
    asks.push({ method, path: pathname, body })
    if (pathname.endsWith("/plugins/gots/info")) return json({ name: "gots", features })
    if (refuses && pathname.endsWith("/plugins/gots/llm-providers"))
      return json({ error: { message: refuses } }, 500)
    if (refuses && pathname.endsWith("/plugins/gots/speech"))
      return json({ error: { message: refuses } }, 500)
    if (pathname.endsWith("/plugins/gots/llm-providers") && method === "GET") return json(block())
    if (pathname.endsWith("/plugins/gots/llm-providers/key") && method === "POST") {
      const target = String(body?.target ?? "")
      const masked = maskOf(String(body?.key ?? ""))
      llm = {
        ...llm,
        providers: llm.providers.map((one) => (one.slug === target ? { ...one, masked } : one)),
      }
      return json(block())
    }
    const removal = pathname.match(/\/plugins\/gots\/llm-providers\/key\/([^/]+)$/)
    if (removal && method === "DELETE") {
      const target = decodeURIComponent(removal[1])
      llm = {
        ...llm,
        providers: llm.providers.map((one) => (one.slug === target ? { ...one, masked: null } : one)),
      }
      return json(block())
    }
    if (pathname.endsWith("/plugins/gots/llm-providers/base-url") && method === "POST") {
      const target = String(body?.target ?? "")
      const base_url = String(body?.base_url ?? "")
      llm = {
        ...llm,
        providers: llm.providers.map((one) => (one.slug === target ? { ...one, base_url } : one)),
      }
      return json(block())
    }
    if (pathname.endsWith("/plugins/gots/speech") && method === "GET") return json(speechRecord())
    if (pathname.endsWith("/plugins/gots/stt/key") && method === "POST") {
      const provider = String(body?.provider ?? "")
      const masked = maskOf(String(body?.key ?? ""))
      stt = stt.map((one) =>
        one.name === provider ? { ...one, masked, key_set: true } : one,
      )
      return json(sttAnswer())
    }
    const keyRemoval = pathname.match(/\/plugins\/gots\/stt\/key\/([^/]+)$/)
    if (keyRemoval && method === "DELETE") {
      const provider = decodeURIComponent(keyRemoval[1])
      stt = stt.map((one) =>
        one.name === provider ? { ...one, masked: null, key_set: false } : one,
      )
      return json(sttAnswer())
    }
    if (pathname.endsWith("/plugins/gots/stt/base-url") && method === "POST") {
      const provider = String(body?.provider ?? "")
      const base_url = String(body?.base_url ?? "")
      stt = stt.map((one) => (one.name === provider ? { ...one, base_url } : one))
      return json(sttAnswer())
    }
    return json({})
  }) as typeof fetch
  return { asks }
}

/** The profile's last tab, at the address the app keeps it at. */
const settings = (entry: string) => (
  <MemoryRouter initialEntries={[entry]}>
    <Path />
    <Routes>
      <Route path="/settings/:section?/:botId?/:tab?/:sub?/:leaf?" element={<SettingsPage />} />
    </Routes>
  </MemoryRouter>
)

/** The screen's own way back: a press, since a sub-screen replaces the entry it was opened from. */
const back = () => labelled("button", "Back")

const profile = () => find("[data-profile-profile]")
/** Every row of the section, in the order it draws them, by the name each is marked with. */
const rowNames = () =>
  findAll("[data-profile-providers] [data-setting]").map((one) => one.getAttribute("data-setting"))
const providerRow = (target: string) => find(`[data-setting="provider-${target}"]`)
/** The captions over the section's cards, in the order they stand. */
const captions = () =>
  findAll("[data-profile-providers] > p").map((one) => one.textContent?.trim() ?? "")
const screen = (target: string) => find(`[data-provider-screen="${target}"]`)
const keyField = () => find("[data-provider-key]") as HTMLInputElement | null
const addressField = () => find("[data-provider-base-url]") as HTMLInputElement | null
const sheetRow = (target: string) => find(`[data-provider-pick="${target}"] button`)
const dialog = () => find('[role="alertdialog"]')
const inDialog = (label: string) => findText('[role="alertdialog"] button', label)
const save = () => findText("[data-form-actions] button", "Save")

test("the profile lists the providers the bot holds in one card, Add Provider last", async () => {
  await seed("holds")
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(providerRow("llm:openai")), "the model provider's row")
    assert.ok(profile(), "the profile's own tab is what draws it")
    assert.deepEqual(
      rowNames(),
      ["provider-llm:openai", "provider-llm:zai", "provider-stt:elevenlabs", "provider-stt:openai", "provider-add"],
      "what the bot holds, A to Z in each list, then the row that adds one",
    )
    assert.deepEqual(captions(), ["Providers"], "one caption over every provider the bot holds")
    assert.equal(
      find("[data-profile-providers] [data-settings-group]")?.querySelectorAll("[data-setting]").length,
      rowNames().length,
      "every row — the providers and the one that adds one — stands in the one card",
    )
    assert.ok(
      missing('[data-setting="provider-llm:groq"]'),
      "a provider the bot was never given is no row",
    )
    assert.ok(missing('[data-setting="provider-stt:groq"]'), "and neither is an ungiven voice")
    assert.equal(
      providerRow("llm:openai")?.textContent?.includes("sk-o...c123"),
      true,
      "a row's value is the mask the host made, drawn as it arrived",
    )
    assert.equal(
      providerRow("llm:zai")?.textContent?.includes("http://box:8080/v1"),
      true,
      "a provider held by its address alone says the address it dials, not that nothing is set",
    )
    assert.equal(
      findAll("[data-profile-providers] input").length,
      0,
      "no text box sits inside a settings card",
    )
  })
})

test("the profile draws its providers last, above Delete bot", async () => {
  await seed("last")
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(providerRow("llm:openai")), "the provider row")
    const capabilities = findAll("[data-profile-profile] > p").find(
      (one) => wordsOf(one) === "Capabilities",
    )
    const providers = find("[data-profile-providers]")
    const models = find('[data-setting="brain-model"]')
    const remove = findAll("button").find((one) => wordsOf(one) === "Delete bot")
    assert.ok(capabilities, "the capabilities caption")
    assert.ok(providers, "the providers section")
    assert.ok(models, "the models section")
    assert.ok(remove, "Delete bot at the foot")
    assert.ok(
      capabilities!.compareDocumentPosition(providers!) & Node.DOCUMENT_POSITION_FOLLOWING,
      "the providers stand after the capabilities",
    )
    assert.ok(
      providers!.compareDocumentPosition(remove!) & Node.DOCUMENT_POSITION_FOLLOWING,
      "and above Delete bot",
    )
  })
})

test("at 1440px a row opens the form as a card over the profile, not a screen of its own", async () => {
  await seed("card")
  await mount(
    settings("/settings/bots/bot-1/profile"),
    laptop(async () => {
      await until(async () => Boolean(providerRow("llm:openai")), "the provider's row")
      await click(providerRow("llm:openai"))
      await until(
        async () => Boolean(find('[data-provider-card="llm:openai"]')),
        "the form's card",
      )
      assert.equal(
        find("[data-profile-providers]") !== null,
        true,
        "the profile the row stands on is still behind it",
      )
      assert.equal(
        keyField()?.getAttribute("placeholder"),
        "sk-o...c123",
        "and the card holds the form, the mask the host made as its hint",
      )
      assert.equal(
        path(),
        "/settings/bots/bot-1/bot/provider/llm%3Aopenai",
        "the address names the provider whose form stands over the tab, as an edit card's does",
      )
      await type(keyField(), "sk-a-typed-key")
      // A card is closed rather than committed: Escape takes it, and the app's own rule says a pop-up
      // asks nothing of a form it never wrote.
      await shutSheet(() => find('[data-provider-card="llm:openai"]'))
      assert.ok(missing('[role="alertdialog"]'), "with no question over a pop-up that wrote nothing")
    }),
  )
})

test("at 1440px a key saved in the card reaches the section it stands over", async () => {
  const host = await seed("card-saves")
  await mount(
    settings("/settings/bots/bot-1/profile"),
    laptop(async () => {
      await until(async () => Boolean(find('[data-setting="provider-add"]')), "the row that adds one")
      await click(find('[data-setting="provider-add"]'))
      await until(async () => Boolean(sheetRow("llm:groq")), "the sheet's providers")
      await click(sheetRow("llm:groq"))
      await until(async () => Boolean(find('[data-provider-card="llm:groq"]')), "Groq's card")
      await type(keyField(), "gsk-a-whole-new-key")
      await click(save())
      await until(
        async () =>
          host.asks.filter((one) => one.path.endsWith("/plugins/gots/llm-providers/key")).length > 0,
        "the key's write",
      )
      // The profile stood under the card the whole time, so it is the section's own read that has to
      // ask again: nothing remounts it when the card closes.
      await until(async () => Boolean(providerRow("llm:groq")), "the provider on the profile behind")
      assert.equal(
        providerRow("llm:groq")?.textContent?.includes("gsk-...-key"),
        true,
        "with the mask the host made of the key",
      )
    }),
  )
})

test("a voice holding a model provider's key says so on its row, and asks before taking it", async () => {
  await seed("shares")
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(providerRow("stt:openai")), "the voice's row")
    assert.equal(
      providerRow("stt:openai")?.textContent?.includes("OpenAI (speech-to-text)"),
      true,
      "one key serves two rows, so the card names the kind the second one is",
    )
    await click(providerRow("stt:openai"))
    await until(async () => Boolean(screen("stt:openai")), "the voice's screen")
    // The mask in the field is the key, and the label says which variable it lives in: a sentence
    // under it saying so again is the explanatory copy the app does not carry.
    assert.ok(
      missing("[data-provider-shared-key]"),
      "the form says nothing of it — the mask and the label are already the whole of it",
    )
    await click(findText("[data-form-actions] button", "Delete"))
    await until(async () => Boolean(dialog()), "the question that removes it")
    assert.equal(
      dialog()?.textContent?.includes("removing it takes it from both"),
      true,
      "and the removal still says whose key it would take, since that is what the press costs",
    )
  })
})

test("a row opens its provider's screen: its settings named, their variables hinted", async () => {
  await seed("opens")
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(providerRow("llm:openai")), "the model provider's row")
    await click(providerRow("llm:openai"))
    await until(async () => Boolean(screen("llm:openai")), "OpenAI's screen")
    // A field is called what it holds, and its hint says which key it writes: the mask while one is
    // set, the variable where none is (ADR 0265).
    assert.equal(find("label[for='provider-key']")?.textContent, "API key")
    assert.equal(keyField()?.getAttribute("placeholder"), "sk-o...c123", "the key that is there")
    assert.equal(keyField()?.value, "", "and the field holds nothing to write")
    assert.equal(
      addressField()?.getAttribute("data-provider-base-url"),
      "base-url",
      "the address's own field, where the host names a variable for it",
    )
    assert.equal(addressField()?.value, "", "filled with what the bot holds")
    assert.equal(
      find("label[for='provider-base-url']")?.textContent,
      "Base URL",
      "named for the setting rather than the variable",
    )
    assert.equal(
      addressField()?.getAttribute("placeholder"),
      "OPENAI_BASE_URL",
      "which is the hint the address field carries",
    )
    await click(back())
    await until(async () => Boolean(profile()), "the profile again")
    await click(providerRow("stt:elevenlabs"))
    await until(async () => Boolean(screen("stt:elevenlabs")), "the voice's screen")
    assert.equal(addressField()?.value, "http://mine:9000", "the address this bot holds")
    assert.equal(
      addressField()?.getAttribute("placeholder"),
      "stt.elevenlabs.base_url",
      "a voice's address is hinted at with its own path",
    )
  })
})

test("a voice's key writes to its own route, and its address to the voice's own block", async () => {
  const host = await seed("voice")
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(providerRow("stt:openai")), "the voice's row")
    await click(providerRow("stt:openai"))
    await until(async () => Boolean(screen("stt:openai")), "the voice's screen")
    assert.equal(
      addressField()?.value,
      "",
      "the address field a voice that takes one draws, holding nothing",
    )
    await type(keyField(), "sk-a-whole-new-key")
    await click(save())
    await until(
      async () => host.asks.some((one) => one.path.endsWith("/plugins/gots/stt/key")),
      "the key's write",
    )
    const written = host.asks.find((one) => one.path.endsWith("/plugins/gots/stt/key"))
    assert.deepEqual(written?.body, { provider: "openai", key: "sk-a-whole-new-key" })
    await until(
      async () => keyField()?.getAttribute("placeholder") === "sk-a...-key",
      "the mask the host made of it",
    )
    await type(addressField(), "http://mine:9100/v1")
    await click(save())
    await until(
      async () => host.asks.some((one) => one.path.endsWith("/plugins/gots/stt/base-url")),
      "the address's write",
    )
    assert.deepEqual(
      host.asks.find((one) => one.path.endsWith("/plugins/gots/stt/base-url"))?.body,
      { provider: "openai", base_url: "http://mine:9100/v1" },
      "a voice's address goes to the voice's own route",
    )
  })
})

test("the Add Provider sheet lists every provider, and a pick configures one the bot never had", async () => {
  const host = await seed("adds")
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(find('[data-setting="provider-add"]')), "the row that adds one")
    await click(find('[data-setting="provider-add"]'))
    await until(async () => Boolean(sheetRow("llm:groq")), "the sheet's providers")
    assert.ok(sheetRow("llm:zai"), "every provider the catalog lists, configured or not")
    assert.ok(sheetRow("stt:groq"), "and every voice the host declares")
    assert.equal(
      sheetRow("llm:openai")?.textContent?.includes("sk-o...c123"),
      true,
      "a provider the bot already holds says the key it holds",
    )
    await click(sheetRow("llm:groq"))
    await until(async () => Boolean(screen("llm:groq")), "Groq's screen")
    assert.ok(missing("[data-provider-base-url]"), "groq dials an address of Hermes's own")
    await type(keyField(), "gsk-a-whole-new-key")
    await click(save())
    await until(
      async () => host.asks.some((one) => one.path.endsWith("/plugins/gots/llm-providers/key")),
      "the key's write",
    )
    assert.deepEqual(
      host.asks.find((one) => one.path.endsWith("/plugins/gots/llm-providers/key"))?.body,
      { target: "groq", key: "gsk-a-whole-new-key" },
    )
    await click(back())
    await until(async () => Boolean(profile()), "the profile again")
    await until(
      async () => Boolean(providerRow("llm:groq")),
      "the provider it was given, on the profile it was given from",
    )
    assert.equal(
      providerRow("llm:groq")?.textContent?.includes("gsk-...-key"),
      true,
      "with the mask the host made of the key",
    )
  })
})

test("an address is written where the host reads one, and clearing it takes it back off", async () => {
  const host = await seed("address")
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(providerRow("llm:zai")), "the provider holding an address")
    await click(providerRow("llm:zai"))
    await until(async () => Boolean(screen("llm:zai")), "its screen")
    assert.equal(addressField()?.value, "http://box:8080/v1", "the address the bot holds")
    await type(addressField(), "https://gateway.example/v1")
    await click(save())
    await until(
      async () => host.asks.some((one) => one.path.endsWith("/plugins/gots/llm-providers/base-url")),
      "the address's write",
    )
    assert.deepEqual(
      host.asks.find((one) => one.path.endsWith("/plugins/gots/llm-providers/base-url"))?.body,
      { target: "zai", base_url: "https://gateway.example/v1" },
    )
    await until(
      async () => addressField()?.value === "https://gateway.example/v1",
      "the address the write left",
    )
    // Cleared: the host takes the override out and the provider dials its own address again.
    await type(addressField(), "")
    await click(save())
    await until(
      async () =>
        host.asks.filter((one) => one.path.endsWith("/plugins/gots/llm-providers/base-url"))
          .length === 2,
      "the second write",
    )
    assert.equal(
      host.asks.filter((one) => one.path.endsWith("/plugins/gots/llm-providers/base-url"))[1]?.body
        ?.base_url,
      "",
      "an empty address is a write of its own, not an omission",
    )
  })
})

test("Delete asks first, and a key removed takes its row off the profile", async () => {
  const host = await seed("removes")
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(providerRow("llm:openai")), "the provider holding a key")
    await click(providerRow("llm:openai"))
    await until(async () => Boolean(screen("llm:openai")), "its screen")
    await click(findText("[data-form-actions] button", "Delete"))
    await until(async () => Boolean(dialog()), "the question")
    assert.match(dialog()?.textContent ?? "", /Remove OpenAI's key\?/, "which names the provider")
    const asked = host.asks.length
    await click(inDialog("Cancel"))
    await until(async () => !dialog(), "the question to shut")
    assert.equal(host.asks.length, asked, "and canceling it makes no request at all")
    await click(findText("[data-form-actions] button", "Delete"))
    await until(async () => Boolean(dialog()), "the question again")
    await click(inDialog("Remove"))
    await until(
      async () => keyField()?.getAttribute("placeholder") === "OPENAI_API_KEY",
      "the answered block, where the hint is the variable again",
    )
    await click(back())
    await until(async () => Boolean(profile()), "the profile again")
    await until(async () => !providerRow("llm:openai"), "the row to go with the key")
    assert.ok(providerRow("llm:zai"), "and the one beside it to stay")
  })
})

test("a host that can list its voices but not write their keys offers neither, and names them not", async () => {
  // `stt_settings` without `stt_keys`: the host declares the providers and takes no key, so there is
  // no screen behind a row — and a sheet offering one would lead to a form whose Save the host refuses.
  await seed("no-keys", { features: ["llm_providers", "speech_model", "stt_settings"] })
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(profile()), "the profile")
    await until(async () => Boolean(find('[data-setting="provider-add"]')), "the row that adds one")
    assert.ok(missing('[data-setting="provider-stt:openai"]'), "no voice's row")
    await click(find('[data-setting="provider-add"]'))
    await until(async () => Boolean(sheetRow("llm:openai")), "the sheet's model providers")
    assert.ok(missing('[data-provider-pick="stt:openai"]'), "and no voice in the sheet")
  })
})

test("a read the host refused says so in its own words, with a way to ask again", async () => {
  const refuses = "This bot's Hermes is restarting."
  await seed("refused", { refuses })
  await mount(settings("/settings/bots/bot-1/bot/provider/llm:openai"), async () => {
    await until(async () => text().includes(refuses), "the host's own sentence")
    assert.ok(
      !text().includes("no provider by that name"),
      "not the sentence a name the host never listed gets",
    )
    assert.ok(labelled("button", "Try again"), "and the read can be asked again")
  })
})

test("a host that lists neither kind draws no section at all", async () => {
  await seed("nothing", { features: [] })
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(profile()), "the profile")
    assert.ok(missing("[data-profile-providers]"), "no section, and so no row that adds one")
  })
})

test("a voice reads the vendor's name, not the slug its host files it under", async () => {
  await seed("names")
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(providerRow("stt:elevenlabs")), "the voice's row")
    assert.equal(
      providerRow("stt:elevenlabs")?.textContent?.startsWith("ElevenLabs"),
      true,
      "`elevenlabs` is the host's slug for a vendor that spells itself ElevenLabs",
    )
  })
})

test("a reader stepping in and out of providers asks the host once for each list", async () => {
  const host = await seed("cached")
  const reads = (tail: string) =>
    host.asks.filter((one) => one.method === "GET" && one.path.endsWith(tail)).length
  const speechReads = () => reads("/plugins/gots/speech")
  const llmReads = () => reads("/plugins/gots/llm-providers")
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(providerRow("stt:elevenlabs")), "the voice's row")
    assert.equal(speechReads(), 1, "the profile asks for the speech block once")
    assert.equal(llmReads(), 1, "and for the model providers once")
    await click(providerRow("stt:elevenlabs"))
    await until(async () => Boolean(screen("stt:elevenlabs")), "the voice's screen")
    await click(back())
    await until(async () => Boolean(profile()), "the profile again")
    await click(providerRow("llm:openai"))
    await until(async () => Boolean(screen("llm:openai")), "the model provider's screen")
    assert.equal(speechReads(), 1, "a form draws the answer the profile already holds")
    assert.equal(llmReads(), 1, "and the catalog is not read again for it")
  })
})

test("returning to the profile keeps the speech answer it read a minute ago", async () => {
  const host = await seed("kept")
  const reads = (tail: string) =>
    host.asks.filter((one) => one.method === "GET" && one.path.endsWith(tail)).length
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(providerRow("stt:elevenlabs")), "the voice's row")
    assert.equal(reads("/plugins/gots/speech"), 1, "the profile reads its speech once")
    assert.equal(reads("/plugins/gots/llm-providers"), 1, "and its model providers once")
  })
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(providerRow("stt:elevenlabs")), "the voice's row again")
    assert.equal(reads("/plugins/gots/speech"), 1, "the next mount draws the kept answer")
    assert.equal(reads("/plugins/gots/llm-providers"), 1, "and the model list is kept too")
  })
})

test("a voice's key written on its screen stands in for the next read", async () => {
  const host = await seed("kept-write")
  const speechReads = () =>
    host.asks.filter((one) => one.method === "GET" && one.path.endsWith("/plugins/gots/speech"))
      .length
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(providerRow("stt:elevenlabs")), "the voice's row")
    await click(providerRow("stt:elevenlabs"))
    await until(async () => Boolean(screen("stt:elevenlabs")), "its screen")
    await type(keyField(), "el-a-kept-key")
    await click(save())
    await until(
      async () => keyField()?.getAttribute("placeholder") === "el-a...-key",
      "the mask the host made of the key",
    )
  })
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(
      async () => providerRow("stt:elevenlabs")?.textContent?.includes("el-a...-key") === true,
      "the key the write landed on the next mount",
    )
    assert.equal(speechReads(), 1, "the kept answer is the write's, so the host is not asked")
  })
})

test("a voice's key written on its screen reaches the row the profile draws", async () => {
  await seed("voice-lands")
  await mount(settings("/settings/bots/bot-1/profile"), async () => {
    await until(async () => Boolean(providerRow("stt:elevenlabs")), "the voice's row")
    await click(providerRow("stt:elevenlabs"))
    await until(async () => Boolean(screen("stt:elevenlabs")), "its screen")
    // The mask the host answers with is what the section behind draws, and the write is the only
    // thing that moved it: nothing between the screen and the row read the route again.
    await type(keyField(), "el-a-whole-new-key")
    await click(save())
    await until(
      async () => keyField()?.getAttribute("placeholder") === "el-a...-key",
      "the mask the host made of the key",
    )
    await click(back())
    await until(async () => Boolean(profile()), "the profile again")
    assert.equal(
      providerRow("stt:elevenlabs")?.textContent?.includes("el-a...-key"),
      true,
      "the section draws the key the form just wrote",
    )
  })
})
