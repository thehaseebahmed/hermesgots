/**
 * The LLM Providers page: the API-key providers this bot's Hermes knows and the custom endpoints it
 * holds, each row saying which one it is and, as its value, the key the host masked itself — or
 * *Not set* where there is none. The value is the host's mask and never a key: the page is handed
 * `sk-o...c123` and draws it as it arrived, so nothing here derives, reveals or compares a key.
 *
 * A row opens one form for the whole slot. A provider's form holds its API key and, where the host's
 * catalog names a variable for one, the address it dials: the key field is named for its setting and
 * hints the mask the host made while a key is set and the variable it is written to while none is
 * (ADR 0265), so an empty field keeps the key that is there and only something typed over it is
 * written, while the address is filled with the value the host holds — a URL is not a secret — and
 * clearing it takes the override out again. `Save` is dead until there is something to send, and the
 * key's write comes first where both changed. An endpoint's form holds every setting the host keeps
 * for it — name, base URL, model, transport, the session-affinity header and the key — filled with
 * the values the row holds, and it posts the fields that differ plus the endpoint's id.
 *
 * The actions stand at the screen's foot on a phone: `Delete` / `Delete` on the left,
 * because the row holds something to delete, and `Cancel` in its place on a provider that holds no
 * key — where the back arrow is the only way out. `Delete` asks first; the answer is the host's
 * fresh block, or the host's own sentence when it refuses.
 *
 * A host on an older plugin advertises no `llm_providers`, so the page draws no row and its address
 * lands on the bot's own page — the gate every page over a host's own feature wears.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes, useNavigate } from "react-router"

import { SettingsPage } from "@/routes/settings"
import { db } from "@/lib/db"
import { holdsUnsavedChanges } from "@/lib/unsaved"
import {
  Path,
  botProfile,
  click,
  find,
  findAll,
  findText,
  json,
  labelled,
  missing,
  mount,
  path,
  refuseFirst,
  seedSettings,
  text,
  type,
  until,
  wordsOf,
} from "./component-kit.tsx"

type Provider = {
  slug: string
  label: string
  description: string
  /** The variable its key is written to — the form's field label. */
  env: string
  /** The variable a custom address is held in, or `""` where it dials one address. */
  base_url_env: string
  /** The address this bot holds, or `""` for the provider's own. */
  base_url: string
  masked: string | null
}
/** One custom endpoint, as the host's list answers it: every setting a form can change. */
type Endpoint = {
  id: string
  name: string
  base_url: string
  model: string
  /** The transport it pins (`api_mode` on the host), `""` for Automatic. */
  transport: string
  /** The header a proxy carries the conversation on, `""` for none. */
  affinity: string
  /** The variable its key is held in — the form's key field label. */
  key_env: string
  masked: string | null
}
type Block = { providers: Provider[]; endpoints: Endpoint[] }

/** What `GET llm-providers` answers: two providers, one with a key and one without. */
const BLOCK: Block = {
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
      // A provider with one address: the page draws no URL field for it at all.
      base_url_env: "",
      base_url: "",
      masked: null,
    },
  ],
  endpoints: [],
}

/**
 * The custom endpoints a host holds: one with a key and a transport, one without either but with a
 * session-affinity header. They draw under their own caption, and either one's row opens the form
 * that holds the whole setting.
 */
const ENDPOINTS: Endpoint[] = [
  {
    id: "local-llama",
    name: "Local Llama",
    base_url: "http://127.0.0.1:8080/v1",
    model: "llama-3.1-8b",
    transport: "chat_completions",
    affinity: "",
    key_env: "HERMES_CUSTOM_LOCAL_LLAMA_API_KEY",
    masked: "llam...0a1f",
  },
  {
    id: "work-gateway",
    name: "Work gateway",
    base_url: "https://llm.example.com/v1",
    model: "gpt-4o-mini",
    transport: "",
    affinity: "x-litellm-session-id",
    key_env: "HERMES_CUSTOM_WORK_GATEWAY_API_KEY",
    masked: null,
  },
]

/** The settings route, as the app draws it: the list, the page, and the address on screen. */
const settings = (entry: string) => (
  <MemoryRouter initialEntries={[entry]}>
    <Path />
    <BackStep />
    <Routes>
      <Route path="/settings/:section?/:botId?/:tab?/:sub?/:leaf?" element={<SettingsPage />} />
    </Routes>
  </MemoryRouter>
)

/**
 * The browser's own back, as a press: the entry before this one, its state and all. A page the app
 * pushes over this one is entered by a row's press, so this is the walk back to it.
 */
function BackStep() {
  const navigate = useNavigate()
  return (
    <button type="button" data-back onClick={() => void navigate(-1)}>
      Back
    </button>
  )
}
const back = () => find("[data-back]")

/** One request the fake host was sent, so a write's body can be read back. */
type Asked = { method: string; path: string; body: Record<string, unknown> | null }

/**
 * The mask this fake host makes of a key, the way `mask_secret` does: the first four and last four
 * characters, and `***` under its twelve-character floor. Made here because a mask is the host's.
 */
const maskOf = (key: string) => (key.length < 12 ? "***" : `${key.slice(0, 4)}...${key.slice(-4)}`)

/** The id the host slugs from an endpoint's name: lower case, a run of spaces as one `-`. */
const slugOf = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")

/**
 * The endpoint this fake host's model runs on, and the sentence it refuses to remove it with
 * (`llm_providers.remove_endpoint`): the endpoint by name, and the one thing that would let the
 * removal through. The plugin's own sentence, so the page is drawn exactly what a host sends.
 */
const RUNNING_ON = "local-llama"
const IN_USE = "This bot's model runs on Local Llama. Switch the model first."

/**
 * What the page says of a write whose answer carried no block: the write may have landed, but this
 * screen can't say so, so it says that instead of emptying the form over the old mask.
 */
const UNREAD_ANSWER =
  "This host's answer couldn't be read, so nothing here can say the write landed."

/**
 * A bot of this test's own over a faked host: what a connection's plugin answered is remembered for
 * the page, so each case names its own host and no answer leaks into the next. A key write lands on
 * the block that host answers next, an endpoint's write lands on its row, and every request is
 * recorded.
 */
async function seed(
  name: string,
  features: string[],
  block: Block = BLOCK,
  runningOn = RUNNING_ON,
  /** How many of its provider reads this host refuses before it answers with the block. */
  {
    readsRefused = 0,
    noBlock = false,
    refusesUrl = "",
  }: {
    readsRefused?: number
    noBlock?: boolean
    /** The address this host refuses, in its own sentence, or `""` where it takes any. */
    refusesUrl?: string
  } = {},
) {
  await seedSettings()
  await db.profiles.clear()
  await db.profiles.put(botProfile(name))
  const asks: Asked[] = []
  const refuseProviders = refuseFirst(
    readsRefused,
    "This bot's providers can't be read right now.",
  )
  // The refusals this host answered, by the status and the code it sent: the endpoint its model
  // runs on is the plan's 409 under `endpoint_in_use`, and the page draws its sentence anyway.
  const refusals: { status: number; code: string }[] = []
  let current = structuredClone(block)
  // Whether a write answers with the block at all: a host that answers `{object}` alone is what the
  // page must not read as a write that landed.
  let carriesBlock = true
  /** A write's answer: the block, or — where a case says so — an answer carrying none. */
  const answered = (next: Block) =>
    carriesBlock
      ? json({ object: "gots.llm_providers", llm: next })
      : json({ object: "gots.llm_providers" })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const pathname = new URL(String(input)).pathname
    const method = (init?.method ?? "GET").toUpperCase()
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null
    asks.push({ method, path: pathname, body })
    if (pathname.endsWith("/plugins/gots/info")) return json({ name: "gots", features })
    // A provider's key removed: the answer is the fresh block, that row unset — the same block the
    // read gives, which is what the screen draws again.
    const removal = pathname.match(/\/plugins\/gots\/llm-providers\/key\/([^/]+)$/)
    if (removal && method === "DELETE") {
      const target = decodeURIComponent(removal[1])
      current = {
        ...current,
        providers: current.providers.map((one) =>
          one.slug === target ? { ...one, masked: null } : one,
        ),
      }
      return answered(current)
    }
    if (pathname.endsWith("/plugins/gots/llm-providers/key") && method === "POST") {
      const target = String(body?.target ?? "")
      const masked = maskOf(String(body?.key ?? ""))
      // One route, one target: `custom:<id>` names an endpoint's key, anything else a provider's.
      current = target.startsWith("custom:")
        ? {
            ...current,
            endpoints: current.endpoints.map((one) =>
              one.id === target.slice("custom:".length) ? { ...one, masked } : one,
            ),
          }
        : {
            ...current,
            providers: current.providers.map((one) =>
              one.slug === target ? { ...one, masked } : one,
            ),
          }
      return answered(current)
    }
    if (pathname.endsWith("/plugins/gots/llm-providers/base-url") && method === "POST") {
      // A provider pointed at another address (plugin/llm_providers.py): the URL lands in the
      // variable the catalog names for it, and an empty one takes the override out again. The
      // answer is the block with the row saying which address it now dials.
      const target = String(body?.target ?? "")
      const base_url = String(body?.base_url ?? "")
      // The host refuses an address it couldn't dial (plugin/llm_providers.py), in its own words:
      // the screen shows that sentence rather than one of its own.
      if (refusesUrl && base_url.trim() === refusesUrl)
        return json({ error: { message: "base_url must include scheme and host" } }, 400)
      current = {
        ...current,
        providers: current.providers.map((one) =>
          one.slug === target ? { ...one, base_url } : one,
        ),
      }
      return answered(current)
    }
    if (pathname.endsWith("/plugins/gots/llm-providers") && method === "GET") {
      const refusal = refuseProviders()
      if (refusal) return refusal
      return json(
        noBlock ? { object: "gots.llm_providers" } : { object: "gots.llm_providers", llm: current },
      )
    }
    const endpointRemoval = pathname.match(/\/plugins\/gots\/llm-providers\/endpoints\/([^/]+)$/)
    if (endpointRemoval && method === "DELETE") {
      // A custom endpoint removed (plugin/llm_providers.py): the address names it, and the model
      // the bot runs on is the one refusal — deleting it would unpick the bot's model, so the
      // sentence says what to do first and nothing is deleted. Any other goes, key and all, and the
      // answer is the fresh block without its row.
      const id = decodeURIComponent(endpointRemoval[1])
      const held = current.endpoints.find((one) => one.id === id)
      if (!held)
        return json({ error: { message: `${id} isn't a custom endpoint this Hermes knows.` } }, 400)
      if (id === runningOn) {
        refusals.push({ status: 409, code: "endpoint_in_use" })
        return json({ error: { message: IN_USE, code: "endpoint_in_use" } }, 409)
      }
      current = { ...current, endpoints: current.endpoints.filter((one) => one.id !== id) }
      return answered(current)
    }
    if (pathname.endsWith("/plugins/gots/llm-providers/endpoints") && method === "POST") {
      // A custom endpoint written (plugin/llm_providers.py): with an `id` the body is a patch on
      // the row that id names — what it carries is written and what it leaves out is kept — and
      // without one the host adds the row it slugs from the name. Either way a key rides only when
      // one was typed, and the answer is the block with the row as the write left it.
      const words = (field: string, fallback: string) => {
        const sent = body?.[field]
        return typeof sent === "string" && sent.trim() ? sent.trim() : fallback
      }
      const typed = typeof body?.key === "string" ? body.key.trim() : ""
      const id = typeof body?.id === "string" ? body.id : ""
      if (id) {
        const held = current.endpoints.find((one) => one.id === id)
        if (!held)
          return json({ error: { message: `${id} isn't a custom endpoint this Hermes knows.` } }, 400)
        const next: Endpoint = {
          ...held,
          name: words("name", held.name),
          base_url: words("base_url", held.base_url),
          model: words("model", held.model),
          transport: "transport" in (body ?? {}) ? String(body?.transport ?? "") : held.transport,
          affinity: "affinity" in (body ?? {}) ? String(body?.affinity ?? "") : held.affinity,
          masked: typed ? maskOf(typed) : held.masked,
        }
        current = {
          ...current,
          endpoints: current.endpoints.map((one) => (one.id === id ? next : one)),
        }
        return answered(current)
      }
      const name = String(body?.name ?? "").trim()
      const added: Endpoint = {
        id: slugOf(name),
        name,
        base_url: String(body?.base_url ?? ""),
        model: String(body?.model ?? ""),
        transport: typeof body?.transport === "string" ? body.transport : "",
        affinity: typeof body?.affinity === "string" ? body.affinity : "",
        masked: typed ? maskOf(typed) : null,
      }
      return answered({ ...current, endpoints: [...current.endpoints, added] })
    }
    return json({}, 404)
  }) as typeof fetch
  return {
    asks,
    refusals,
    block: () => current,
    /** Every write answers `{object}` alone: an answer the page must not read as one that landed. */
    answersNoBlock: () => void (carriesBlock = false),
    /** The host's own state, changed out from under the page: what a fresh read now answers. */
    set: (next: Block) => void (current = next),
  }
}

/** The page itself, one provider's row on it, and the slot screens a row opens. */
const page = () => find("[data-bot-llm-providers]")
const providerRow = (slug: string) => find(`[data-setting="llm-provider-${slug}"]`)
const endpointRow = (id: string) => find(`[data-setting="llm-endpoint-${id}"]`)
const slot = () => find("[data-llm-provider-slot]")
/** The endpoint's form, which holds every setting the row does. */
const endpointForm = () => find("[data-llm-endpoint-form]")
/**
 * The provider's key field: the app's own `EditForm`, whose field is the only input on a key
 * screen. Its label names the provider, so the screen says whose key it is under a title that says
 * what the screen does.
 */
const keyField = () =>
  find("[data-llm-provider-slot] input[type=password]") as HTMLInputElement | null
/** The address field a provider's form draws where its catalog names a variable for one. */
const providerUrl = () => find("[data-llm-provider-base-url]") as HTMLInputElement | null
/** An endpoint's fields, by the setting each holds. */
const field = (name: string) => find(`[data-llm-endpoint-${name}]`) as HTMLInputElement | null
/** The transport, a pick: the control shows the choice it holds and opens the list. */
const transportField = () => find("[data-llm-endpoint-transport]")
const pick = (label: string) => findText("[data-pick-list] button", label)
/** The page's own `+`, and the form it opens: one field per thing a new endpoint needs. */
const addButton = () => find("[data-llm-add-endpoint]")
const addForm = () => find("[data-llm-endpoint-add]")
const nameField = () => find("[data-llm-endpoint-name]") as HTMLInputElement | null
const urlField = () => find("[data-llm-endpoint-base-url]") as HTMLInputElement | null
/** The form's actions: one bar, its left action and its Save. */
const saveButton = () =>
  findAll("[data-form-actions] button").find((one) => one.textContent?.trim() === "Save") ?? null
const leftAction = () =>
  findAll("[data-form-actions] button")
    .map((one) => one.textContent?.trim() ?? "")
    .find((label) => label !== "Save") ?? ""
const bar = () => find("[data-form-actions]")
const dialog = () => find('[role="alertdialog"]')
const dialogTitle = () => find('[data-slot="alert-dialog-title"]')?.textContent?.trim() ?? ""
const inDialog = (label: string) => findText('[role="alertdialog"] button', label)

/** A row's leaves, top to bottom: its title, its purpose line where it has one, and its value. */
const leaves = (element: Element | null) =>
  [...(element?.querySelectorAll("span") ?? [])].filter((span) => !span.querySelector("*"))
const lines = (element: Element | null) =>
  leaves(element).map((span) => span.textContent?.trim() ?? "")
const titleOf = (element: Element | null) => lines(element)[0] ?? ""
const valueOf = (element: Element | null) => lines(element).at(-1) ?? ""

test("a provider with a key shows its first and last four, one without shows Not set", async () => {
  await seed("providers", ["llm_providers"])
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(providerRow("openai")), "the host's providers")

    assert.ok(page(), "the LLM Providers page is what is drawn")
    assert.deepEqual(
      findAll("[data-bot-llm-providers] > p").map((one) => one.textContent?.trim()),
      ["Providers"],
      "one caption over the providers card",
    )
    assert.deepEqual(
      [...findAll("[data-bot-llm-providers] [data-setting]")].map(titleOf),
      ["Groq", "OpenAI"],
      "a row per provider, titled with its label, A to Z rather than in the host's order",
    )
    assert.equal(
      valueOf(providerRow("openai")),
      "sk-o...c123",
      "the key exactly as the host masked it: its first and last four",
    )
    assert.equal(valueOf(providerRow("groq")), "Not set", "a provider holding no key says so")
    assert.deepEqual(
      lines(providerRow("openai")),
      ["OpenAI", "GPT models, straight from OpenAI.", "sk-o...c123"],
      "a row is its label, the host's line about it, and the mask — nothing else",
    )
    assert.deepEqual(
      lines(providerRow("groq")),
      ["Groq", "Fast inference on Groq's hardware.", "Not set"],
      "and a provider with no key keeps its line, saying there is none",
    )
  })
})

test("a read the host refused says so, with a way to ask again, and the tap draws the providers", async () => {
  const host = await seed("providers-refused-once", ["llm_providers"], BLOCK, RUNNING_ON, {
    readsRefused: 1,
  })
  const reads = () =>
    host.asks.filter(
      (one) => one.method === "GET" && one.path.endsWith("/plugins/gots/llm-providers"),
    )

  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    const notice = '[data-bot-llm-providers] [role="alert"]'
    await until(async () => Boolean(find(notice)), "the refusal to be said")
    assert.equal(
      wordsOf(find(notice)),
      "This bot's providers can't be read right now.",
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
    assert.equal(reads().length, 1, "the page asked its block once, and was refused")

    await click(retry)
    await until(async () => Boolean(providerRow("openai")), "the host's providers")

    assert.deepEqual(
      reads().map((one) => one.method),
      ["GET", "GET"],
      "the tap asked the same route again, once",
    )
    assert.ok(missing(notice), "the notice goes with it")
    assert.equal(
      valueOf(providerRow("openai")),
      "sk-o...c123",
      "and the rows hold what the host gave",
    )
  })
})

test("a host that answers without its provider block says so, and offers no retry", async () => {
  await seed("providers-no-block", ["llm_providers"], BLOCK, RUNNING_ON, { noBlock: true })
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    const notice = '[data-bot-llm-providers] [role="alert"]'
    await until(async () => Boolean(find(notice)), "the answer")
    assert.equal(
      wordsOf(find(notice)),
      "This host doesn't list its LLM providers.",
      "the notice says what the host answered",
    )
    assert.ok(
      missing(`${notice} button`),
      "and no control asks again a question the host already answered",
    )
  })
})

test("an older plugin draws no LLM Providers row", async () => {
  // A host that predates the page: its `info` advertises every other gate and not this one.
  await seed("older-plugin", ["general_page", "dictation", "mcps"])
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    assert.ok(missing('[data-bot-page="llm-providers"]'), "no LLM Providers row in the list")
    assert.ok(!page(), "and no page behind it")
    assert.equal(path(), "/settings/bots/bot-1", "the address lands on the bot's own page")
    assert.ok(find("[data-bot-profile]"), "which is what is drawn")
  })
})

test("every row leads with its vendor's mark, and an unknown one with the picker's own glyph", async () => {
  // The mark column is the Model Selector's: the same `ProviderMark` draws both screens, so a
  // provider the app knows wears its artwork here and a provider it doesn't — a slug this build has
  // never heard of, or a custom endpoint named after nothing in particular — wears the same neutral
  // glyph the model picker puts in that column. A row never loses the column either way.
  await seed("marks", ["llm_providers"], { ...BLOCK, endpoints: ENDPOINTS })
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(providerRow("openai")), "the host's providers")

    const mark = (row: Element | null) =>
      row?.querySelector("[data-provider-mark]")?.getAttribute("data-provider-mark")
    assert.equal(mark(providerRow("openai")), "openai", "OpenAI's own mark, from its catalog slug")
    assert.equal(mark(providerRow("groq")), "none", "a slug this build has no artwork for")
    assert.equal(
      mark(endpointRow("work-gateway")),
      "none",
      "a custom endpoint named after nothing the app knows",
    )
    assert.equal(
      mark(endpointRow("local-llama")),
      "meta",
      "and one the picker's own words do resolve keeps that answer, wrong for a shelf or not",
    )
    // Somebody else's vector, in the row's own ink: the mark is drawn once, at the row's size.
    const drawn = providerRow("openai")?.querySelector("[data-provider-mark]")
    assert.equal(drawn?.getAttribute("viewBox"), "0 0 24 24", "the collection's own 24-unit box")
    assert.ok(drawn?.getAttribute("class")?.includes("size-5"), "at the row's own size")
    // The mark centres on the title and the line under it rather than on the whole row: it spans
    // those two grid rows, so a row's value line sits below the mark instead of beside its middle.
    const column = drawn?.parentElement
    assert.ok(column?.className.includes("row-span-2"), "the mark spans the title and its line")
    assert.ok(
      column?.className.includes("items-center"),
      "and is centred across the pair, not pinned to the title",
    )
  })
})

test("a custom endpoint named after a vendor wears that vendor's mark", async () => {
  // An endpoint the host named after what it serves — `Ollama Cloud` filed as `ollama-cloud` —
  // wears the vendor's mark, because that is the mark the model picker draws for it too.
  await seed("endpoint-mark", ["llm_providers"], {
    ...BLOCK,
    endpoints: [{ ...ENDPOINTS[0], id: "ollama-cloud", name: "Ollama Cloud" }],
  })
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(endpointRow("ollama-cloud")), "the host's custom endpoints")
    assert.equal(
      endpointRow("ollama-cloud")
        ?.querySelector("[data-provider-mark]")
        ?.getAttribute("data-provider-mark"),
      "ollama",
      "the vendor its id names",
    )
  })
})

test("the custom endpoints read A to Z by name, not in the host's order", async () => {
  // The host lists `Local Llama` before `Work gateway`; a reader looks for them the other way round.
  await seed("endpoint-order", ["llm_providers"], { ...BLOCK, endpoints: ENDPOINTS })
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(endpointRow("local-llama")), "the host's custom endpoints")
    assert.deepEqual(
      [...findAll('[data-bot-llm-providers] [data-setting^="llm-endpoint-"]')].map(titleOf),
      ["Local Llama", "Work gateway"],
      "the two of them, in name order",
    )
  })
})

// (a)
test("a provider's key field starts empty on its mask, and Save waits", async () => {
  await seed("slot", ["llm_providers"])
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(providerRow("openai")), "the host's providers")
    await click(providerRow("openai"))
    await until(async () => Boolean(slot()), "the provider's screen")

    assert.equal(
      path(),
      "/settings/bots/bot-1/llm-providers/key/openai",
      "the slot screen has an address of its own",
    )
    assert.equal(
      findAll("h1").map((heading) => heading.textContent).at(-1),
      "Edit OpenAI",
      "the screen's heading carries the verb and names whose key it is",
    )
    // The mask is the hint while a key is set: what is there is what the field says, and typing over
    // it is the only way to replace it (ADR 0265).
    assert.equal(keyField()?.value, "", "the field starts empty")
    assert.equal(
      keyField()?.getAttribute("placeholder"),
      "sk-o...c123",
      "and its hint is the key the host holds, masked",
    )
    assert.equal(
      find("[data-llm-provider-slot] label")?.textContent?.trim(),
      "API key",
      "the field is named for the setting, not the variable",
    )
    assert.equal(saveButton()?.disabled, true, "Save is dead until something is typed over it")
    // The same secret field every key in Settings is typed into: a show/hide toggle beside it.
    assert.ok(find('[aria-label="Show key"]'), "a show/hide toggle, as every key field has")
    // The shape the last one had, and the new one hasn't: a mask row above the form and a caption
    // over it both went with the form that holds the whole setting.
    assert.ok(missing('[data-setting="llm-provider-mask"]'), "no mask row stands above the form")
    assert.ok(!text().includes("Replace key"), "and no caption over it")
    assert.ok(!text().includes("New key"), "and no `New key` label")
  })
})

// (b)
test("a typed key is posted and the row reads the mask the host makes of it", async () => {
  const host = await seed("replace", ["llm_providers"])
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(providerRow("openai")), "the host's providers")
    await click(providerRow("openai"))
    await until(async () => Boolean(keyField()), "the key's field")

    await type(keyField(), "new-key-0000-zyxw")
    await until(async () => saveButton()?.disabled === false, "Save to wake for a typed key")
    await click(saveButton())
    await until(async () => host.asks.some((one) => one.method === "POST"), "the write")

    const write = host.asks.find((one) => one.method === "POST")
    assert.deepEqual(
      write?.body,
      { target: "openai", key: "new-key-0000-zyxw" },
      "one target, one typed key — and nothing else",
    )
    assert.ok(
      !JSON.stringify(write?.body).includes("sk-o...c123"),
      "the mask that was on screen never rides the write",
    )
    await until(
      async () => keyField()?.getAttribute("placeholder") === "new-...zyxw",
      "the field to read the mask the write answered",
    )
    assert.equal(keyField()?.value, "", "and the field is empty again, holding no key")
    assert.equal(saveButton()?.disabled, true, "with nothing to send until the next key is typed")
    assert.equal(leftAction(), "Delete", "and the key it just set is the one that can be deleted")
  })
})

// (b2)
test("a provider's form holds the address its catalog names a variable for", async () => {
  await seed("base-url-field", ["llm_providers"])
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(providerRow("openai")), "the host's providers")
    await click(providerRow("openai"))
    await until(async () => Boolean(slot()), "the provider's screen")

    assert.ok(providerUrl(), "the field the host's variable names")
    assert.equal(
      find('label[for="llm-provider-base-url"]')?.textContent?.trim(),
      "Base URL",
      "named for the setting, as the key's field is",
    )
    assert.equal(providerUrl()?.value, "", "empty: this bot holds no address of its own")
    assert.equal(
      providerUrl()?.getAttribute("placeholder"),
      "OPENAI_BASE_URL",
      "and hinted at with the variable it is written to",
    )
    assert.equal(saveButton()?.disabled, true, "Save waits for an address or a key")

    // A provider the catalog names no variable for dials one address, so its screen draws no field
    // rather than one whose every write the host would refuse.
    await click(back())
    await until(async () => Boolean(page()), "the page again")
    await click(providerRow("groq"))
    await until(async () => Boolean(slot()), "the other provider's screen")
    assert.ok(missing("[data-llm-provider-base-url]"), "no address field on a provider with one")
    assert.equal(
      findAll("[data-llm-provider-form] input").length,
      1,
      "the key is the whole of that form",
    )
  })
})

// (b3)
test("a typed address is posted to the provider's own variable", async () => {
  const host = await seed("base-url-write", ["llm_providers"])
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(providerRow("openai")), "the host's providers")
    await click(providerRow("openai"))
    await until(async () => Boolean(providerUrl()), "the address field")

    await type(providerUrl(), "https://gateway.example.com/v1")
    await until(async () => saveButton()?.disabled === false, "Save to wake for an address")
    await click(saveButton())
    await until(
      async () => host.asks.some((one) => one.path.endsWith("/llm-providers/base-url")),
      "the write",
    )

    const write = host.asks.find((one) => one.path.endsWith("/llm-providers/base-url"))
    assert.deepEqual(
      write?.body,
      { target: "openai", base_url: "https://gateway.example.com/v1" },
      "one target and the address — and no key at all",
    )
    await until(
      async () => providerUrl()?.value === "https://gateway.example.com/v1",
      "the form to read the address the write answered",
    )
    await until(async () => saveButton()?.disabled === true, "and Save to sleep again")
  })
})

// (b4)
test("an address the host holds is drawn, and clearing it takes the override out", async () => {
  // The address is not a secret, so the field opens on the one the bot holds: a reader edits or
  // clears it, rather than typing into an empty field that reads as *not set*.
  const held = {
    ...BLOCK,
    providers: BLOCK.providers.map((one) =>
      one.slug === "openai" ? { ...one, base_url: "https://proxy.example.com/v1" } : one,
    ),
  }
  const host = await seed("base-url-held", ["llm_providers"], held)
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(providerRow("openai")), "the host's providers")
    await click(providerRow("openai"))
    await until(async () => Boolean(providerUrl()), "the address field")

    assert.equal(providerUrl()?.value, "https://proxy.example.com/v1", "the address the bot holds")
    assert.equal(saveButton()?.disabled, true, "and nothing to write while it stands as it is")

    await type(providerUrl(), "")
    await until(async () => saveButton()?.disabled === false, "Save to wake for a cleared field")
    await click(saveButton())
    await until(
      async () => host.asks.some((one) => one.path.endsWith("/llm-providers/base-url")),
      "the write",
    )

    const write = host.asks.find((one) => one.path.endsWith("/llm-providers/base-url"))
    assert.deepEqual(
      write?.body,
      { target: "openai", base_url: "" },
      "an empty address, which is the host's own removal of the override",
    )
    await until(async () => providerUrl()?.value === "", "the field to read the block that answered")
    assert.equal(
      providerUrl()?.getAttribute("placeholder"),
      "OPENAI_BASE_URL",
      "and the variable it would be written to is the empty field's hint again",
    )
  })
})

// (b6)
test("an address the host refuses is said in its own words, and the field keeps what was typed", async () => {
  // A URL this host can't dial is refused by `write_base_url` before anything is written. The
  // sentence it sends stands on the screen, and the address stays where the reader typed it: a
  // refusal is not a reason to redraw the field over the address the host still holds.
  const typed = "https://gateway.example.com/v1"
  const host = await seed("base-url-refused", ["llm_providers"], BLOCK, RUNNING_ON, {
    refusesUrl: typed,
  })
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(providerRow("openai")), "the host's providers")
    await click(providerRow("openai"))
    await until(async () => Boolean(providerUrl()), "the address field")

    await type(providerUrl(), typed)
    await until(async () => saveButton()?.disabled === false, "Save to wake for an address")
    await click(saveButton())
    await until(async () => text().includes("scheme and host"), "the host's sentence")

    assert.equal(providerUrl()?.value, typed, "the address is still the one that was typed")
    assert.equal(providerUrl()?.getAttribute("placeholder"), "OPENAI_BASE_URL")
    assert.equal(
      host.asks.filter((one) => one.path.endsWith("/llm-providers/base-url")).length,
      1,
      "one write, and no retry behind the refusal",
    )
  })
})

// (b5)
test("a key and an address changed together are two writes, the key first", async () => {
  const host = await seed("key-and-url", ["llm_providers"])
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(providerRow("openai")), "the host's providers")
    await click(providerRow("openai"))
    await until(async () => Boolean(providerUrl()), "the address field")

    await type(keyField(), "new-key-0000-zyxw")
    await type(providerUrl(), "https://gateway.example.com/v1")
    await until(async () => saveButton()?.disabled === false, "Save to wake")
    await click(saveButton())
    await until(
      async () =>
        host.asks.filter((one) => one.method === "POST" && !one.path.endsWith("/base-url")).length >
        0,
      "the key's write",
    )

    const posts = host.asks.filter((one) => one.method === "POST")
    assert.deepEqual(
      posts.map((one) => one.path.replace("/api/plugins/gots", "")),
      ["/llm-providers/key", "/llm-providers/base-url"],
      "one write each, and the key's is the first: its refusal is the one a reader can act on",
    )
    assert.deepEqual(posts[0].body, { target: "openai", key: "new-key-0000-zyxw" })
    assert.deepEqual(posts[1].body, {
      target: "openai",
      base_url: "https://gateway.example.com/v1",
    })
    // Both landed, so the form is left holding nothing of what was typed: the mask it draws is the
    // host's new one, and the address is the one the host now holds.
    await until(
      async () => keyField()?.getAttribute("placeholder") === "new-...zyxw",
      "the mask the writes answered",
    )
    assert.equal(keyField()?.value, "", "the key the form was given is gone")
    assert.equal(providerUrl()?.value, "https://gateway.example.com/v1")
  })
})

// (b7)
test("an address survives a key's write landing before it was refused", async () => {
  // The two writes are one Save: the key's lands first and the address's is refused, which must
  // not redraw the address field over the old value — what the reader typed is still theirs to fix.
  const typed = "https://gateway.example.com/v1"
  const host = await seed("key-then-refused-url", ["llm_providers"], BLOCK, RUNNING_ON, {
    refusesUrl: typed,
  })
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(providerRow("openai")), "the host's providers")
    await click(providerRow("openai"))
    await until(async () => Boolean(providerUrl()), "the address field")

    await type(keyField(), "new-key-0000-zyxw")
    await type(providerUrl(), typed)
    await until(async () => saveButton()?.disabled === false, "Save to wake")
    await click(saveButton())
    await until(async () => text().includes("scheme and host"), "the host's sentence")

    assert.deepEqual(
      host.asks.filter((one) => one.method === "POST").map((one) => one.path.split("/").pop()),
      ["key", "base-url"],
      "both writes were asked, the key's first",
    )
    assert.equal(
      keyField()?.getAttribute("placeholder"),
      "new-...zyxw",
      "the key landed, so the field draws the mask the host made of it",
    )
    assert.equal(keyField()?.value, "", "and it holds no key of its own")
    assert.equal(providerUrl()?.value, typed, "the refused address is still what the reader typed")
  })
})

// (c)
test("an endpoint's form holds every setting with the values the row does", async () => {
  await seed("endpoint-form", ["llm_providers"], { ...BLOCK, endpoints: ENDPOINTS })
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(endpointRow("local-llama")), "the host's custom endpoints")
    await click(endpointRow("local-llama"))
    await until(async () => Boolean(endpointForm()), "the endpoint's form")

    assert.equal(
      path(),
      "/settings/bots/bot-1/llm-providers/key/custom%3Alocal-llama",
      "the address still names the endpoint's slot",
    )
    assert.equal(
      findAll("h1").map((heading) => heading.textContent).at(-1),
      "Edit Custom Provider",
      "and the heading carries the verb over the endpoint's whole shape",
    )
    assert.equal(field("name")?.value, "Local Llama", "its name")
    assert.equal(field("base-url")?.value, "http://127.0.0.1:8080/v1", "the base URL it runs on")
    assert.equal(field("model")?.value, "llama-3.1-8b", "the model it serves")
    assert.equal(
      transportField()?.textContent?.trim(),
      "Chat completions",
      "the transport it pins, in words",
    )
    assert.equal(field("affinity")?.value, "", "the session-affinity header it carries, if any")
    assert.equal(field("key")?.value, "", "the key field starts empty")
    assert.equal(
      field("key")?.getAttribute("placeholder"),
      "llam...0a1f",
      "and its hint is the key the host holds, masked",
    )
    assert.equal(saveButton()?.disabled, true, "Save is dead until one of them changes")

    await type(field("model"), "llama-3.1-70b")
    await until(async () => saveButton()?.disabled === false, "Save to wake for a changed field")
  })
})

// (d)
test("saving an endpoint posts the fields that changed and its id, and no key", async () => {
  const host = await seed("endpoint-save", ["llm_providers"], { ...BLOCK, endpoints: ENDPOINTS })
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(endpointRow("local-llama")), "the host's custom endpoints")
    await click(endpointRow("local-llama"))
    await until(async () => Boolean(endpointForm()), "the endpoint's form")

    await type(field("model"), "llama-3.1-70b")
    await until(async () => saveButton()?.disabled === false, "Save to wake for a changed model")
    await click(saveButton())
    await until(async () => host.asks.some((one) => one.method === "POST"), "the write")

    const write = host.asks.find((one) => one.method === "POST")
    assert.deepEqual(
      write?.body,
      { id: "local-llama", model: "llama-3.1-70b" },
      "the one field that differs, under the id of the row it edits — and no key at all",
    )
    assert.equal(
      field("model")?.value,
      "llama-3.1-70b",
      "the form reads the block the write answered, its model as the host now holds it",
    )
    await until(async () => saveButton()?.disabled === true, "and Save is dead again")
  })
})

// (e)
test("a typed key rides the endpoint's own write, and the row reads its new mask", async () => {
  const host = await seed("endpoint-key", ["llm_providers"], { ...BLOCK, endpoints: ENDPOINTS })
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(endpointRow("local-llama")), "the host's custom endpoints")
    await click(endpointRow("local-llama"))
    await until(async () => Boolean(endpointForm()), "the endpoint's form")

    // The transport is a pick, and picking one is a change the form would write.
    await click(transportField())
    await until(async () => Boolean(pick("Anthropic messages")), "the transport's choices")
    await click(pick("Anthropic messages"))
    assert.equal(transportField()?.textContent?.trim(), "Anthropic messages", "the pick it took")

    await type(field("key"), "endpoint-key-0000-0a1f")
    await until(async () => saveButton()?.disabled === false, "Save to wake for a typed key")
    await click(saveButton())
    await until(async () => host.asks.some((one) => one.method === "POST"), "the write")

    const write = host.asks.find((one) => one.method === "POST")
    assert.deepEqual(
      write?.body,
      {
        id: "local-llama",
        transport: "anthropic_messages",
        key: "endpoint-key-0000-0a1f",
      },
      "the transport that changed, the key that was typed, and the id — and no field that didn't",
    )
    await until(
      async () => field("key")?.getAttribute("placeholder") === "endp...0a1f",
      "the key field to read the mask the write answered",
    )
    assert.equal(field("key")?.value, "", "and to hold no key afterwards")

    await click(back())
    await until(async () => Boolean(page()), "the page again")
    await until(
      async () => valueOf(endpointRow("local-llama")) === "endp...0a1f",
      "the row to read the mask the host made",
    )
  })
})

// (f)
test("Delete stands where the slot holds something to delete, and asks before it goes", async () => {
  const host = await seed("delete", ["llm_providers"], { ...BLOCK, endpoints: ENDPOINTS })
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(providerRow("openai")), "the host's providers")

    // A provider holding a key: the bar's left action is the key's removal, and the way out is the
    // back arrow — so no Cancel is offered beside it.
    await click(providerRow("openai"))
    await until(async () => Boolean(keyField()), "the key's field")
    assert.equal(leftAction(), "Delete", "Delete leads the bar")
    assert.ok(
      !findAll("[data-form-actions] button").some((one) => one.textContent?.trim() === "Cancel"),
      "and no Cancel stands beside it",
    )
    assert.ok(bar()?.closest("form"), "the bar is inside the form whose Save it presses")

    const asked = host.asks.length
    await click(findText("[data-form-actions] button", "Delete"))
    await until(async () => Boolean(dialog()), "the question")
    assert.equal(dialogTitle(), "Remove OpenAI's key?", "which names the provider")
    await click(inDialog("Cancel"))
    await until(async () => !dialog(), "the question to shut")
    assert.equal(host.asks.length, asked, "and canceling it makes no request at all")
    assert.equal(
      keyField()?.getAttribute("placeholder"),
      "sk-o...c123",
      "the key is still the one that was there",
    )

    await click(findText("[data-form-actions] button", "Delete"))
    await until(async () => Boolean(dialog()), "the question again")
    await click(inDialog("Remove"))
    await until(
      async () => keyField()?.getAttribute("placeholder") === "OPENAI_API_KEY",
      "the answered block, where the variable is the hint again",
    )
    const deletes = host.asks.filter((one) => one.method === "DELETE")
    assert.equal(deletes.length, 1, "exactly one removal")
    assert.equal(deletes[0].path, "/api/plugins/gots/llm-providers/key/openai", "for that provider")
    assert.equal(deletes[0].body, null, "and no body: the address names what is removed")
    assert.equal(leftAction(), "Cancel", "and with nothing left to delete the bar offers Cancel")

    // An endpoint's form: the slot holds the endpoint and its key together, so Delete is
    // the left action wherever the endpoint is, and the back arrow is the way out.
    await click(back())
    await until(async () => Boolean(page()), "the page again")
    await click(endpointRow("work-gateway"))
    await until(async () => Boolean(endpointForm()), "the endpoint's form")
    assert.equal(leftAction(), "Delete", "Delete leads the bar")
    assert.ok(
      !findAll("[data-form-actions] button").some((one) => one.textContent?.trim() === "Cancel"),
      "and no Cancel beside it",
    )
    await click(findText("[data-form-actions] button", "Delete"))
    await until(async () => Boolean(dialog()), "the question")
    assert.equal(dialogTitle(), "Remove Work gateway?", "naming the endpoint it removes")
    await click(inDialog("Remove"))
    await until(async () => Boolean(page()), "the page the removal answers")

    assert.equal(path(), "/settings/bots/bot-1/llm-providers", "the screen is left behind")
    assert.ok(missing(endpointRow("work-gateway")), "the endpoint that went draws no row")
    assert.ok(endpointRow("local-llama"), "and the one that stayed still does")
  })
})

// (g)
test("a provider holding no key leads with Cancel, which leaves without a request", async () => {
  const host = await seed("cancel", ["llm_providers"])
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(providerRow("groq")), "the host's providers")
    await click(providerRow("groq"))
    await until(async () => Boolean(keyField()), "the key's field")

    assert.equal(leftAction(), "Cancel", "nothing here can be deleted, so Cancel leads the bar")
    const asked = host.asks.length
    await click(findText("[data-form-actions] button", "Cancel"))
    await until(async () => Boolean(page()), "the page again")
    assert.equal(path(), "/settings/bots/bot-1/llm-providers", "Cancel leaves the screen")
    // The page it lands on reads for itself — that is the page's business — but Cancel itself wrote
    // nothing: no write was ever asked, here or on the way out.
    assert.equal(host.asks.filter((one) => one.method !== "GET").length, 0, "no write was ever asked")
    assert.ok(
      host.asks.slice(asked).every((one) => one.method === "GET"),
      "and only the page's own read followed it",
    )
  })
})

// (h)
test("the actions stand in the form's foot, which fills the screen above them", async () => {
  await seed("foot", ["llm_providers"], { ...BLOCK, endpoints: ENDPOINTS })
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(endpointRow("local-llama")), "the host's custom endpoints")
    // The endpoint's form is the tallest one, so it is the one whose actions have to stay reachable.
    await click(endpointRow("local-llama"))
    await until(async () => Boolean(endpointForm()), "the endpoint's form")

    const form = endpointForm()!
    const foot = find("[data-form-foot]")
    assert.ok(foot, "the actions stand in a foot of the form's own")
    assert.equal(foot.parentElement, form, "inside the form")
    assert.equal(foot, form.lastElementChild, "as its last row, under every field")
    assert.ok(
      foot.className.includes("sticky") && foot.className.includes("bottom-0"),
      "stuck to the bottom of the screen the form is scrolled in",
    )
    const floor = foot?.className ?? ""
    assert.ok(
      floor.includes("pb-[max(2rem,env(safe-area-inset-bottom))]"),
      "with the page's own floor under the bar — 2rem, not the 0.75rem a composer stands on",
    )
    assert.ok(
      floor.includes("shrink-0"),
      "and a height it keeps, so a short form can't squeeze the bar onto the screen's edge",
    )
    assert.ok(
      form.className.includes("min-h-[calc(100dvh"),
      "and the form takes the screen's height, so the foot lands on its floor",
    )
    // jsdom lays nothing out — every box is 0×0 — so "inside the viewport at 390×844" cannot be
    // measured here (ADR 0019 sends geometry to the sweep). What this holds is the structure; the
    // screenshots at 390×844 are what show the bar on the screen's floor.
    assert.equal(
      document.documentElement.getBoundingClientRect().height,
      0,
      "jsdom gives no layout, so the geometry is proved by the sweep's screenshots",
    )
  })
})

test("removing the endpoint the model runs on is refused and deletes nothing", async () => {
  const host = await seed("remove-endpoint", ["llm_providers"], { ...BLOCK, endpoints: ENDPOINTS })
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(endpointRow("local-llama")), "the host's custom endpoints")
    await click(endpointRow("local-llama"))
    await until(async () => Boolean(endpointForm()), "the endpoint's form")

    await click(findText("[data-form-actions] button", "Delete"))
    await until(async () => Boolean(dialog()), "the question")
    assert.equal(dialogTitle(), "Remove Local Llama?", "and the question names the endpoint")
    await click(inDialog("Remove"))
    await until(async () => text().includes(IN_USE), "the host's sentence")

    assert.deepEqual(
      host.refusals,
      [{ status: 409, code: "endpoint_in_use" }],
      "the host refused under the plan's own status and code, and the page drew its sentence",
    )
    // The one removal, and the answer to it is the host's own words rather than the app's. Nothing
    // was deleted, so the screen and the fields it draws are exactly what they were.
    const deletes = host.asks.filter((one) => one.method === "DELETE")
    assert.equal(deletes.length, 1, "exactly one removal asked")
    assert.equal(
      deletes[0].path,
      "/api/plugins/gots/llm-providers/endpoints/local-llama",
      "for that endpoint, by its id",
    )
    assert.equal(deletes[0].body, null, "and no body: the address names what is removed")
    assert.ok(!dialog(), "the question is done — a retry can't succeed from this screen")
    assert.equal(
      path(),
      "/settings/bots/bot-1/llm-providers/key/custom%3Alocal-llama",
      "the screen stays where it was",
    )
    assert.equal(field("name")?.value, "Local Llama", "and the endpoint is still drawn, whole")
    assert.ok(
      host.block().endpoints.some((one) => one.id === "local-llama"),
      "nothing was deleted on the host either",
    )
  })
})

test("the plus opens a form that adds an endpoint's whole shape", async () => {
  const host = await seed("add", ["llm_providers"])
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(providerRow("openai")), "the host's providers")

    // The page's own way in: one `+` in the header, which opens the form as a sub-screen of its own.
    await click(addButton())
    await until(async () => Boolean(addForm()), "the add form")
    assert.equal(
      path(),
      "/settings/bots/bot-1/llm-providers/add",
      "the form has an address of its own",
    )
    assert.ok(
      findAll("h1").some((heading) => heading.textContent === "Add Custom Provider"),
      "and a title saying what it does",
    )
    assert.ok(
      !text().includes("Saved on this bot's Hermes"),
      "and no footnote under the key: the field's label is what it says",
    )

    // Save is dead until the form holds a whole endpoint: a name, a base URL, a model and a key.
    assert.equal(saveButton()?.disabled, true, "Save waits for a whole endpoint")
    await type(nameField(), "Home box")
    assert.equal(saveButton()?.disabled, true, "a name alone is no endpoint")
    await type(urlField(), "http://10.0.0.5:8080/v1")
    assert.equal(saveButton()?.disabled, true, "nor is a name and a URL")
    await type(field("model"), "qwen2.5")
    assert.equal(saveButton()?.disabled, true, "and nothing is saved without a key")
    await type(field("key"), "home-box-key-0000-abcd")
    await until(async () => saveButton()?.disabled === false, "Save to wake for a whole endpoint")

    await click(saveButton())
    await until(async () => Boolean(endpointRow("home-box")), "the new endpoint's row")

    const posts = host.asks.filter((one) => one.method === "POST")
    assert.equal(posts.length, 1, "one write, and no second")
    assert.deepEqual(
      posts[0].body,
      {
        name: "Home box",
        base_url: "http://10.0.0.5:8080/v1",
        model: "qwen2.5",
        key: "home-box-key-0000-abcd",
      },
      "the four fields the form holds, and nothing else: no transport and no header it wasn't given",
    )
    // The row is the block the write answered: this host's read still answers the page as it was
    // before the write, so a page that asked again rather than drawing that block would show no row.
    assert.equal(
      host.asks.filter(
        (one) => one.method === "GET" && one.path.endsWith("/plugins/gots/llm-providers"),
      ).length,
      1,
      "the page asked nothing more: the block the write answered is what it drew",
    )
    assert.equal(path(), "/settings/bots/bot-1/llm-providers", "and the form is left behind")
    assert.ok(missing("[data-llm-endpoint-add]"), "nothing of it is on the screen")
    assert.deepEqual(
      lines(endpointRow("home-box")),
      ["Home box", "http://10.0.0.5:8080/v1", "home...abcd"],
      "the new row: its name over the URL it dials, and its key as the host masked it",
    )
  })
})

test("a mask pasted into a key field keeps Save dead and asks nothing", async () => {
  const host = await seed("pasted-mask", ["llm_providers"])
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(providerRow("openai")), "the host's providers")
    await click(providerRow("openai"))
    await until(async () => Boolean(keyField()), "the key's field")

    // Every shape a mask arrives in, pasted whole: an elision with any length at either end, the
    // ellipsis a copy carries, the sentinel with its » lost, a redaction marker, and dots with a
    // space either side. None of them is a key, so none of them wakes Save.
    for (const shape of [
      "sk-abcd...123456",
      "sk-o\u2026c123",
      "\u00abredacted",
      "[redacted]",
      "sk-o ... c123",
    ]) {
      await type(keyField(), shape)
      assert.equal(saveButton()?.disabled, true, `${shape} is a mask's shape, not a key`)
    }
    // And the very string the row drew, pasted back, is refused as that string.
    const drawn = keyField()?.getAttribute("placeholder") ?? ""
    await type(keyField(), drawn)
    assert.equal(saveButton()?.disabled, true, `the mask the row drew (${drawn}) is never a key`)
    assert.ok(!host.asks.some((one) => one.method === "POST"), "and no write was ever asked")
  })
})

test("a write the host answers without its block is refused in place, keeping the key", async () => {
  const host = await seed("no-block", ["llm_providers"])
  host.answersNoBlock()
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(providerRow("openai")), "the host's providers")
    await click(providerRow("openai"))
    await until(async () => Boolean(keyField()), "the key's field")

    await type(keyField(), "new-key-0000-zyxw")
    await until(async () => saveButton()?.disabled === false, "Save to wake for a typed key")
    await click(saveButton())
    await until(async () => text().includes(UNREAD_ANSWER), "the sentence that it couldn't be read")

    // The answer held no block, so this screen can't say the write landed: the field keeps what was
    // typed, and the mask it drew is still the one it drew.
    assert.equal(keyField()?.value, "new-key-0000-zyxw", "the typed key stays in the field")
    assert.equal(
      keyField()?.getAttribute("placeholder"),
      "sk-o...c123",
      "and the key it drew is still the one it drew",
    )
    assert.equal(host.asks.filter((one) => one.method === "POST").length, 1, "one write, no retry")
  })
})

test("a removal the host answers without its block keeps its question up", async () => {
  const host = await seed("no-block-remove", ["llm_providers"])
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(providerRow("openai")), "the host's providers")
    await click(providerRow("openai"))
    await until(async () => Boolean(keyField()), "the key's field")

    host.answersNoBlock()
    await click(findText("[data-form-actions] button", "Delete"))
    await until(async () => Boolean(dialog()), "the question")
    await click(inDialog("Remove"))
    await until(async () => text().includes(UNREAD_ANSWER), "the sentence that it couldn't be read")

    assert.ok(dialog(), "the question stays up rather than reporting a removal it can't read")
    assert.equal(
      keyField()?.getAttribute("placeholder"),
      "sk-o...c123",
      "and the key is still drawn as it was",
    )
  })
})

test("an endpoint removal the host answers without its block stays on the screen", async () => {
  const host = await seed("no-block-endpoint", ["llm_providers"], {
    ...BLOCK,
    endpoints: ENDPOINTS,
  })
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(endpointRow("work-gateway")), "the host's custom endpoints")
    await click(endpointRow("work-gateway"))
    await until(async () => Boolean(endpointForm()), "the endpoint's form")

    host.answersNoBlock()
    await click(findText("[data-form-actions] button", "Delete"))
    await until(async () => Boolean(dialog()), "the question")
    await click(inDialog("Remove"))
    await until(async () => text().includes(UNREAD_ANSWER), "the sentence that it couldn't be read")

    // Leaving for the page would say the endpoint is gone; it isn't known to be, so the screen stays
    // with the sentence and the endpoint still drawn.
    assert.equal(
      path(),
      "/settings/bots/bot-1/llm-providers/key/custom%3Awork-gateway",
      "the screen stays where it was",
    )
    assert.equal(field("name")?.value, "Work gateway", "and the endpoint is still drawn")
    assert.ok(!dialog(), "the question is done, since a retry asks the same thing")
  })
})

test("a page returned to reads for itself rather than drawing the block a write left", async () => {
  const host = await seed("stale-block", ["llm_providers"])
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(providerRow("openai")), "the host's providers")

    // A write answers the page: the add form's block rides the navigation back to it.
    await click(addButton())
    await until(async () => Boolean(addForm()), "the add form")
    await type(nameField(), "Home box")
    await type(urlField(), "http://10.0.0.5:8080/v1")
    await type(field("model"), "qwen2.5")
    await type(field("key"), "home-box-key-0000-abcd")
    await until(async () => saveButton()?.disabled === false, "Save to wake for a whole endpoint")
    await click(saveButton())
    await until(async () => Boolean(endpointRow("home-box")), "the row the write answered")

    // The page is left, and the host answers differently: its key for OpenAI was replaced somewhere
    // else, and it holds the endpoint the add made.
    await click(providerRow("openai"))
    await until(async () => Boolean(slot()), "the provider's screen")
    host.set({
      providers: host
        .block()
        .providers.map((one) => (one.slug === "openai" ? { ...one, masked: "else...9876" } : one)),
      endpoints: [
        {
          id: "home-box",
          name: "Home box",
          base_url: "http://10.0.0.5:8080/v1",
          model: "qwen2.5",
          transport: "",
          affinity: "",
          masked: "home...abcd",
        },
      ],
    })
    const asked = host.asks.length
    await click(back())
    await until(async () => Boolean(page()), "the page again")

    assert.equal(path(), "/settings/bots/bot-1/llm-providers", "back lands on the page")
    await until(
      async () => valueOf(providerRow("openai")) === "else...9876",
      "the page to read for itself",
    )
    assert.ok(host.asks.length > asked, "it asked the host rather than drawing the block it kept")
    assert.equal(
      valueOf(endpointRow("home-box")),
      "home...abcd",
      "and the endpoint it drew is the host's, not the one the write left behind",
    )
  })
})

test("the add form holds a typed draft, as every other Settings form does", async () => {
  await seed("add-draft", ["llm_providers"])
  await mount(settings("/settings/bots/bot-1/llm-providers"), async () => {
    await until(async () => Boolean(providerRow("openai")), "the host's providers")
    await click(addButton())
    await until(async () => Boolean(addForm()), "the add form")

    assert.equal(holdsUnsavedChanges(), false, "an empty form holds nothing a back would lose")
    await type(nameField(), "Home box")
    await until(async () => holdsUnsavedChanges(), "the draft to be held")
    assert.equal(holdsUnsavedChanges(), true, "a typed field is a draft the back would throw away")
  })
})
