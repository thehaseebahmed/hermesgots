/**
 * Developer's Speed test as drawn: a picked model comes with every provider that has it, Start waits
 * for one to be on and for a running test, the round's best is lit, a figure opens in place, and the
 * page opens on a bot whose host can run a test even when a Gots CLI host stands first.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { useState } from "react"

import type { ModelMenu } from "@/chat-next/api"
import { SpeedForm, SpeedResults } from "@/components/speed-test"
import { SpeedTestSettings } from "@/components/speed-test-settings"
import { db, type Profile } from "@/lib/db"
import { forgetPluginInfo } from "@/lib/plugin-info"
import { EMPTY_DRAFT, pickModel, type SpeedDraft, type SpeedTest } from "@/lib/speed-test"
import { click, mount, settle, until } from "./component-kit"

const MENU: ModelMenu = {
  providers: [
    { slug: "openrouter", name: "OpenRouter", models: ["anthropic/claude-sonnet-4.5"] },
    { slug: "anthropic", name: "Anthropic", models: ["claude-sonnet-4-5-20250929"] },
  ],
}

const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (one) => one.getAttribute("aria-label") === name || one.textContent?.trim().startsWith(name),
  ) ?? null

function Form({ busy, seen }: { busy?: boolean; seen: SpeedDraft[] }) {
  const [draft, setDraft] = useState<SpeedDraft>(EMPTY_DRAFT)
  seen.push(draft)
  return (
    <SpeedForm
      draft={draft}
      menu={MENU}
      onDraft={setDraft}
      onModel={() =>
        setDraft(
          pickModel(MENU, draft, { provider: "openrouter", model: "anthropic/claude-sonnet-4.5" }),
        )
      }
      onAdd={() => undefined}
      onStart={() => undefined}
      busy={busy}
    />
  )
}

const provider = (name: string) => document.querySelector(`[role="switch"][aria-label^="${name}"]`)

test("one pick puts every provider on, and Start counts what is left on", async () => {
  const seen: SpeedDraft[] = []
  await mount(<Form seen={seen} />, async () => {
    await settle()
    assert.equal(button("Start"), null, "there is nothing to start before a model")
    await click(button("Pick a model"))
    assert.equal(seen.at(-1)!.contestants.length, 2)
    assert.ok(button("Start 10 sessions"))
    await click(provider("Anthropic"))
    assert.deepEqual(
      seen.at(-1)!.contestants.map((one) => one.provider),
      ["openrouter"],
    )
    await click(button("More"))
    assert.ok(button("Start 6 sessions"))
    await click(provider("OpenRouter"))
    assert.equal((button("Start test") as HTMLButtonElement).disabled, true, "none is on")
  })
})

test("Start waits while a test runs", async () => {
  await mount(<Form seen={[]} busy />, async () => {
    await click(button("Pick a model"))
    assert.equal((button("Start") as HTMLButtonElement).disabled, true)
  })
})

const spread = (median: number) => ({ median, min: median, max: median, n: 1 })
const contestant = (slug: string, job: number): SpeedTest["contestants"][number] => ({
  provider: slug,
  model: "m",
  summary: {
    done: 2,
    passed: 2,
    counted: 2,
    fell_back: 0,
    job_s: spread(job),
    first_token_s: spread(1),
    tokens_per_s: null,
    cache: null,
    calls: null,
    tokens: 0,
    cost_usd: null,
    served_as: [],
  },
  sessions: [
    { n: 1, state: "passed" },
    { n: 2, state: "passed" },
  ],
})

test("the winner leads, each round's best is lit, and a figure opens to everyone's value", async () => {
  const done: SpeedTest = {
    id: "t",
    task: "ledger-v1",
    mode: "one",
    runs: 2,
    state: "finished",
    created_at: 0,
    finished_at: 1,
    done: 4,
    total: 4,
    probe: false,
    scores: {
      rounds: [
        { n: 1, scores: [70, 100], best: [1] },
        { n: 2, scores: [99, 95], best: [0] },
      ],
      final: [85, 98],
      won: [1, 1],
      weights: { job_s: 67, first_token_s: 33 },
    },
    contestants: [contestant("openrouter", 30), contestant("anthropic", 20)],
  }
  const opened: number[] = []
  await mount(
    <SpeedResults test={done} menu={MENU} onSessions={(at) => opened.push(at)} />,
    async () => {
      await settle()
      const text = (selector: string) =>
        [...document.querySelectorAll(selector)].map((one) => one.textContent ?? "")
      assert.match(text("[data-speed-winner]")[0], /Anthropic.*Won 1 of 2 rounds.*98/)
      assert.deepEqual(
        text("[data-speed-standing]").map((one) => one.replace(/\D/g, "")),
        ["98", "85"],
      )
      assert.deepEqual(text("[data-round-best]"), ["99 (best)", "100 (best)"])
      const values = text("[data-speed-value]")
      assert.equal(values.length, 2, "job time stands open")
      assert.match(values[0], /Anthropic.*20 s \(best\)/)
      await click(document.querySelector('[data-speed-figure="first_token_s"] button'))
      assert.match(text('[data-speed-figure="first_token_s"]')[0], /Tied with.*33% of the score/)
      assert.equal(
        document.querySelectorAll("[data-speed-value]").length,
        2,
        "one is open at a time",
      )
      await click(document.querySelectorAll("[data-speed-lane]")[1])
      assert.deepEqual(opened, [1])
    },
  )
})

afterEach(async () => {
  await db.profiles.clear()
  forgetPluginInfo()
})

const KEY = "test-key"

/** One bot as this device holds it, its key the same for every host here. */
function hostBot(host: string, name: string, runtime?: "claude"): Profile {
  const now = Date.now()
  return {
    id: `host:${host}`,
    name,
    baseUrl: `${host}/v1`,
    apiKey: KEY,
    hermesProfile: "default",
    ...(runtime ? { runtime } : {}),
    createdAt: now,
    updatedAt: now,
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

/** Each host's own `/info`, and no test yet: what the page asks on its way to the form. */
function stubHosts(answers: Record<string, { features: string[]; version?: string; runtime?: string }>) {
  const original = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
    const host = Object.keys(answers).find((one) => url.startsWith(one))
    if (!host) return json({ error: "unexpected" }, 404)
    if (url.endsWith("/info")) return json(answers[host])
    if (url.includes("/speed-tests")) return json({ tests: [] })
    if (url.includes("/models")) return json({ data: [], providers: [] })
    return json({}, 404)
  }) as typeof fetch
  return () => {
    globalThis.fetch = original
  }
}

test("the page opens on a bot whose host can run a test, though a Gots CLI host comes first", async () => {
  const cli = "http://100.64.0.2:8443"
  const hermes = "https://hermes.example.test:8642"
  await db.profiles.bulkPut([hostBot(hermes, "Hermes"), hostBot(cli, "Claude", "claude")])
  const restore = stubHosts({
    [cli]: { features: [], version: "0.1.0", runtime: "claude" },
    [hermes]: { features: ["speed_test"], version: "0.180.1" },
  })
  try {
    await mount(<SpeedTestSettings />, async () => {
      await until(
        () => document.body.textContent?.includes("Pick a model") === true,
        "the new test's form is drawn",
      )
      const text = document.body.textContent ?? ""
      assert.ok(text.includes("Hermes"), "the Bot row names the host that can run a test")
      assert.ok(!text.includes("Needs Gots plugin"), "the refusal is not drawn")
    })
  } finally {
    restore()
  }
})

test("when no host can run a test, the refusal keeps the Bot row", async () => {
  const cli = "http://100.64.0.2:8443"
  const codex = "http://127.0.0.1:8443"
  await db.profiles.bulkPut([hostBot(cli, "Claude", "claude"), hostBot(codex, "Codex", "codex")])
  const restore = stubHosts({
    [cli]: { features: [], version: "0.1.0", runtime: "claude" },
    [codex]: { features: [], version: "0.1.0", runtime: "codex" },
  })
  try {
    await mount(<SpeedTestSettings />, async () => {
      await until(
        () => document.body.textContent?.includes("races no providers") === true,
        "the refusal is drawn",
      )
      assert.ok(!document.body.textContent?.includes("Pick a model"))
      await click(button("Bot"))
      const text = document.body.textContent ?? ""
      assert.ok(text.includes("Codex"), "the sheet lists the other bot")
    })
  } finally {
    restore()
  }
})
