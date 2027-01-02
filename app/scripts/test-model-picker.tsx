/**
 * The model picker's leading column wears each provider's own artwork: the vendor's logo for a
 * provider the app knows, and a neutral glyph for a host's own endpoint, never a first letter.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { ModelChooser, ModelPill } from "@/components/model-picker"
import { speechDetail, speechMenu, speechOf, speechPick } from "@/lib/speech-host"
import { click, find, mount, until } from "./component-kit"

const MENU = {
  providers: [
    { slug: "openai", name: "OpenAI", models: ["gpt-4o"] },
    { slug: "custom:my-router", name: "My Router", models: ["local"] },
  ],
}

const rowNamed = (name: string) =>
  [...document.querySelectorAll("button")].find((button) => button.textContent?.includes(name)) ??
  null

const markOf = (button: Element | null) =>
  button?.querySelector("[data-provider-mark]")?.getAttribute("data-provider-mark") ?? null

const tileOf = (button: Element | null) =>
  (button?.querySelector("[data-provider-mark]")?.parentElement as HTMLElement | null) ?? null

test("the model picker draws a provider's logo instead of its first letter", async () => {
  await mount(
    <ModelChooser
      botName="Hermes"
      menu={MENU}
      recent={[]}
      onPick={() => undefined}
      onRefresh={() => undefined}
      onClose={() => undefined}
    />,
    async () => {
      const openai = rowNamed("OpenAI")
      assert.equal(markOf(openai), "openai", "OpenAI's provider row wears its own logo")
      assert.equal(
        openai?.querySelector("[data-provider-mark]")?.parentElement?.textContent,
        "",
        "the tile holds the logo, not the first letter",
      )
      assert.equal(
        markOf(rowNamed("My Router")),
        "none",
        "a provider with no artwork wears the neutral glyph",
      )
      const backgrounds = [...(tileOf(openai)?.classList ?? [])].filter((name) =>
        name.startsWith("bg-"),
      )
      assert.deepEqual(
        backgrounds,
        ["bg-muted"],
        "every provider's tile keeps the same neutral grey, never a random colour",
      )
      const scores = [...document.querySelectorAll("p")].find((p) =>
        p.textContent?.startsWith("Scores: LLMBenchmark Index"),
      )
      assert.ok(
        scores?.classList.contains("text-center"),
        "the LLMBenchmark Index score note is centred",
      )
      const source = scores?.querySelector("a")
      assert.equal(
        source?.getAttribute("href"),
        "https://llmbenchmark.ai",
        "the score note names its source",
      )
      assert.equal(source?.textContent, "LLMBenchmark Index", "with the index's name as the link")
      assert.match(
        scores?.textContent ?? "",
        /^Scores: LLMBenchmark Index, \d{1,2} [A-Z][a-z]{2} \d{4}$/,
        "and the date of the shipped snapshot",
      )

      await click(openai)
      assert.equal(
        markOf(rowNamed("gpt-4o")),
        "openai",
        "the provider's model rows wear the same logo",
      )
    },
  )
})

test("the loading model list shows its real section headings", async () => {
  await mount(
    <ModelChooser
      botName="Hermes"
      menu={{ providers: [{ slug: "acme", name: "Acme", models: ["model-a"] }] }}
      recent={[{ provider: "acme", model: "model-a" }]}
      none={null}
      refreshing
      onPick={() => undefined}
      onRefresh={() => undefined}
      onClose={() => undefined}
    />,
    async () => {
      const text = find('[data-skeleton="model-picker"]')?.textContent ?? ""
      assert.match(text, /Recent/, "the loading list shows the Recent heading itself")
      assert.match(text, /Providers/, "the loading list shows the Providers heading itself")
      assert.equal(
        document.querySelectorAll('[data-skeleton="model-picker"] [data-skeleton-row]').length,
        2,
        "one recent row and one provider row stand under the real headings",
      )
    },
  )
})

test("the model skeleton matches the providers onscreen and defaults to three", async () => {
  const providers = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      slug: `provider-${i}`,
      name: `Provider ${i}`,
      models: [`model-${i}`],
    }))
  const skeletonRows = () =>
    document.querySelectorAll('[data-skeleton="model-picker"] [data-skeleton-row]').length
  const chooser = (menu: typeof MENU | undefined, refreshing = false) => (
    <ModelChooser
      botName="Hermes"
      menu={menu}
      recent={[]}
      refreshing={refreshing}
      onPick={() => undefined}
      onRefresh={() => undefined}
      onClose={() => undefined}
    />
  )

  for (const count of [5, 10])
    await mount(chooser({ providers: providers(count) }, true), async () => {
      assert.equal(
        skeletonRows(),
        count,
        `a refresh with ${count} providers draws ${count} skeleton rows`,
      )
    })

  await mount(chooser(undefined), async () => {
    assert.equal(skeletonRows(), 3, "the first read draws three skeleton rows")
  })
})

test("the composer's chooser shows no model scores and its pill wears the provider mark with no score", async () => {
  const menu = {
    model: "claude-opus-4-5",
    providers: [{ slug: "anthropic", name: "Anthropic", models: ["claude-opus-4-5"] }],
  }
  await mount(
    <>
      <ModelPill
        model="claude-opus-4-5"
        provider="anthropic"
        providerName="Anthropic"
        open={false}
        onClick={() => undefined}
      />
      <ModelChooser
        botName="Hermes"
        menu={menu}
        recent={[]}
        scores={false}
        onPick={() => undefined}
        onRefresh={() => undefined}
        onClose={() => undefined}
      />
    </>,
    async () => {
      const pill = find('button[aria-label^="Model:"]')
      assert.equal(
        pill?.firstElementChild?.getAttribute("data-provider-mark"),
        "anthropic",
        "the pill starts with its provider's mark",
      )
      assert.equal(
        pill?.getAttribute("aria-label"),
        "Model: claude-opus-4-5",
        "the pill's name carries no score",
      )
      assert.equal(pill?.textContent, "claude-opus-4-5", "and no score stands at its end")
      const text = document.body.textContent ?? ""
      assert.doesNotMatch(
        text,
        /LLMBenchmark|BenchLM|best 53/,
        "no score note, best score or own-row score in the chooser",
      )
      assert.doesNotMatch(
        find('[aria-label^="claude-opus-4-5,"]')?.getAttribute("aria-label") ?? "",
        /LLMBenchmark|BenchLM/,
        "and no score in a model row's name",
      )
    },
  )
})

test("the pill drops leading model path segments instead of ellipsizing its name", async () => {
  const realRect = HTMLElement.prototype.getBoundingClientRect
  const realClient = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth")
  const realScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollWidth")
  const textWidth = (el: Element) => (el.textContent?.length ?? 0) * 10
  let available = 300
  HTMLElement.prototype.getBoundingClientRect = function () {
    const width = this.hasAttribute?.("data-model-measure") ? textWidth(this) : 0
    return {
      width,
      height: 0,
      top: 0,
      left: 0,
      right: width,
      bottom: 0,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect
  }
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get() {
      return this.getAttribute?.("data-slot") === "model-name" ? available : 0
    },
  })
  Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
    configurable: true,
    get() {
      return this.getAttribute?.("data-slot") === "model-name" ? textWidth(this) : 0
    },
  })
  const pill = () => (
    <ModelPill
      model="litellm/anthropic/claude-sonnet-5.5"
      provider="anthropic"
      providerName="Anthropic"
      open={false}
      onClick={() => undefined}
    />
  )
  try {
    available = 400
    await mount(pill(), async () => {
      assert.equal(
        find('button[aria-label^="Model:"]')?.textContent,
        "litellm/anthropic/claude-sonnet-5.5",
        "the whole name stays when it fits",
      )
    })
    available = 300
    await mount(pill(), async () => {
      const button = find('button[aria-label^="Model:"]')
      assert.equal(
        button?.textContent,
        "anthropic/claude-sonnet-5.5",
        "the first trim drops the leading vendor segment",
      )
      assert.equal(
        button?.getAttribute("aria-label"),
        "Model: litellm/anthropic/claude-sonnet-5.5",
        "the accessible name keeps the whole model",
      )
    })
    available = 200
    await mount(pill(), async () => {
      assert.equal(
        find('button[aria-label^="Model:"]')?.textContent,
        "claude-sonnet-5.5",
        "the second trim drops the provider segment",
      )
    })
  } finally {
    HTMLElement.prototype.getBoundingClientRect = realRect
    if (realClient) Object.defineProperty(HTMLElement.prototype, "clientWidth", realClient)
    else delete (HTMLElement.prototype as { clientWidth?: unknown }).clientWidth
    if (realScroll) Object.defineProperty(HTMLElement.prototype, "scrollWidth", realScroll)
    else delete (HTMLElement.prototype as { scrollWidth?: unknown }).scrollWidth
  }
})

test("the model selector carries the thinking levels when it is given them", async () => {
  const picked: string[] = []
  let closed = 0
  const menu = {
    providers: [{ slug: "anthropic", name: "Anthropic", models: ["claude-opus-4-5"] }],
  }
  await mount(
    <ModelChooser
      botName="Hermes"
      menu={menu}
      recent={[]}
      thinking={{ level: "medium", onPick: (one) => picked.push(one) }}
      onPick={() => undefined}
      onRefresh={() => undefined}
      onClose={() => {
        closed += 1
      }}
    />,
    async () => {
      const row = find('button[aria-label="Effort: Medium"]')
      assert.ok(row, "the Effort row names the level in effect")
      await click(row)
      await until(() => find('[role="menuitemradio"]') !== null, "the levels open")
      assert.ok(find('button[aria-label="All models"]'), "with a way back to the models")
      const low = [...document.querySelectorAll('[role="menuitemradio"]')].find((one) =>
        (one.textContent ?? "").startsWith("Low"),
      )
      await click(low ?? null)
      assert.deepEqual(picked, ["low"], "picking a level hands it back")
      assert.equal(closed, 1, "and closes the selector")
    },
  )
})

test("a list LLMBenchmark Index doesn't rank carries a detail line instead of a score", async () => {
  const picked: unknown[] = []
  const read = speechOf({
    speech: {
      model: "base",
      models: [
        { name: "base", size_mb: 145, in_use: true, measured: { realtime: 12.5 } },
        { name: "small", size_mb: 484, in_use: false, recommended: true },
      ],
      provider: { name: "local", cloud: false },
      stt: {
        values: {},
        defaults: {},
        provider: { name: "local", explicit: null, reason: null },
        providers: [],
        choices: [{ name: "local" }, { name: "groq", key_set: false }],
        models: { local: [], groq: ["whisper-large-v3"] },
      },
    },
  })
  await mount(
    <ModelChooser
      botName="Hermes"
      title="Speech to text"
      menu={speechMenu(read)}
      none={null}
      recent={[]}
      chosen={speechPick(read)}
      detail={(provider, model) => speechDetail(read, provider, model)}
      ranked={false}
      onPick={(pick) => picked.push(pick)}
      onRefresh={() => undefined}
      onClose={() => undefined}
    />,
    async () => {
      const text = document.body.textContent ?? ""
      assert.doesNotMatch(
        text,
        /LLMBenchmark|BenchLM/,
        "no score and no sort for a list it never ranked",
      )
      assert.equal(
        [...document.querySelectorAll('[role="dialog"] button')].some((b) =>
          b.textContent?.includes("Groq"),
        ),
        false,
        "a provider whose key the host doesn't hold is not offered",
      )
      await click(rowNamed("Local"))
      const base = find('[aria-label="base, Local"]')
      assert.match(
        base?.textContent ?? "",
        /145 MB · 13× realtime · In use/,
        "the row says its cost",
      )
      assert.match(
        find('[aria-label="small, Local"]')?.textContent ?? "",
        /484 MB · Recommended/,
        "a recommended model says so where it is not the one in play",
      )
      assert.ok(base?.classList.contains("bg-primary/10"), "the model hearing takes is ticked")
      await click(find('[aria-label="small, Local"]'))
      assert.deepEqual(picked, [{ provider: "local", model: "small" }])
    },
  )
})

test("speech guide's refresh anchor is the exact button; its model list is separate", async () => {
  let refreshed = 0
  await mount(
    <ModelChooser
      setupAnchor="host-stt-model-picker"
      botName="Hermes"
      menu={MENU}
      recent={[]}
      onPick={() => undefined}
      onRefresh={() => refreshed++}
      onClose={() => undefined}
    />,
    async () => {
      const refresh = find('[data-setup-anchor="host-stt-model-picker"]')
      const list = find('[data-setup-anchor="host-stt-model-list"]')
      assert.equal(refresh?.tagName, "BUTTON")
      assert.equal(refresh?.getAttribute("aria-label"), "Ask Hermes for its models again")
      assert.ok(list?.contains(rowNamed("OpenAI")))
      assert.ok(!list?.contains(refresh))
      assert.equal(refresh?.parentElement?.hasAttribute("data-setup-anchor"), false)
      await click(refresh)
      assert.equal(refreshed, 1)
    },
  )
})

test("ordinary model picker exposes no speech guide anchors", async () => {
  await mount(
    <ModelChooser
      botName="Hermes"
      menu={MENU}
      recent={[]}
      onPick={() => undefined}
      onRefresh={() => undefined}
      onClose={() => undefined}
    />,
    async () => {
      assert.equal(find("[data-setup-anchor]"), null)
    },
  )
})

test("speech guide list follows actual provider and model counts rather than growing with the viewport", async () => {
  for (const count of [1, 2, 4]) {
    const providers = Array.from({ length: count }, (_, n) => ({
      slug: `provider-${n}`,
      name: `Provider ${n}`,
      models: Array.from({ length: count }, (_, m) => `model-${m}`),
    }))
    await mount(
      <ModelChooser
        setupAnchor="host-stt-model-refresh"
        botName="Hermes"
        menu={{ providers }}
        none={null}
        ranked={false}
        recent={[]}
        onPick={() => undefined}
        onRefresh={() => undefined}
        onClose={() => undefined}
      />,
      async () => {
        const assertList = () => {
          const content = find('[data-setup-anchor="host-stt-model-list"]')
          const viewport = find('[data-setup-clip="host-stt-model-list"]')
          assert.ok(content)
          assert.equal(content.parentElement, viewport)
          assert.ok(viewport?.classList.contains("overflow-y-auto"))
          assert.ok(!viewport?.hasAttribute("data-setup-anchor"))
          assert.ok(content.classList.contains("shrink-0"))
          assert.ok(!content.classList.contains("flex-auto"))
          assert.equal(content.querySelectorAll("button").length, count)
          return content
        }
        const providersList = assertList()
        assert.match(providersList.textContent ?? "", /Providers/)
        await click(providersList.querySelector("button"))
        const modelsList = assertList()
        assert.equal(
          modelsList.querySelector("button")?.getAttribute("aria-label"),
          "model-0, Provider 0",
        )
        await click(find('[aria-label="All providers"]'))
        assert.match(assertList().textContent ?? "", /Providers/)
      },
    )
  }
})

test("loading, empty and failed speech lists anchor their real status content, not placeholder viewport", async () => {
  for (const menu of [undefined, { providers: [] }, null]) {
    await mount(
      <ModelChooser
        setupAnchor="host-stt-model-refresh"
        botName="Hermes"
        menu={menu}
        none={null}
        ranked={false}
        recent={[]}
        onPick={() => undefined}
        onRefresh={() => undefined}
        onClose={() => undefined}
      />,
      async () => {
        const content = find('[data-setup-anchor="host-stt-model-list"]')
        assert.ok(content)
        assert.ok(content.classList.contains("shrink-0"))
        assert.ok(!content.classList.contains("flex-auto"))
        assert.equal(content.parentElement, find('[data-setup-clip="host-stt-model-list"]'))
        assert.equal(content.querySelectorAll("button").length, 0)
        if (menu === undefined) assert.equal(content.getAttribute("role"), "status")
        else if (menu === null) assert.match(content.textContent ?? "", /Couldn’t read/)
        else assert.match(content.textContent ?? "", /lists no other models/)
        assert.equal(find('[data-setup-anchor="host-stt-model-refresh"]')?.tagName, "BUTTON")
      },
    )
  }
})
