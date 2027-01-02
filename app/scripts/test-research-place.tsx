import { openPlaceWriter } from "./place-writer-kit"
/**
 * Research with a real bot: the host's missions on the home (what needs you, what is being read,
 * then the finished ones), a brief passed right from its card, a mission's page with its answer and
 * claims, and only the controls the host offers: Missed something? needs `research_followup`.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Profile } from "@/lib/db"
import { BotHubScreen } from "@/screens/bot-hub"
import { act } from "react"

import { click, find, installViewTransitions, mount, settle, until } from "./component-kit"

async function typeInto(input: Element | null, text: string) {
  assert.ok(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)
  await act(async () => {
    const proto =
      input instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype
    const set = Object.getOwnPropertyDescriptor(proto, "value")?.set
    set?.call(input, text)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

const T = Date.now()
const profile = (base: string): Profile => ({
  id: "p1",
  name: "Hermes",
  baseUrl: `https://${base}.invalid/v1`,
  apiKey: "own",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
})

const row = (more: Record<string, unknown>) => ({
  id: "r1",
  type: "learn",
  input: "How do transformers work?",
  title: "How transformers work",
  goal: "Understand attention",
  format: "guide",
  audience: "Just me",
  depth: "overview",
  outline: ["The basics"],
  source_kinds: ["docs"],
  stage: "delivered",
  error: null,
  formats: ["guide"],
  followups: [],
  suggestions: ["What is a KV cache?"],
  options: [],
  criteria: [],
  parts: [],
  terms: [],
  found: 9,
  claims: 30,
  written: 1,
  created_at: T - 3_600_000,
  updated_at: T - 3_000_000,
  ...more,
})
const DONE = row({})
const BRIEF = row({ id: "r2", title: "Home server", stage: "brief", formats: [] })
const READING = row({ id: "r3", title: "Rust or Go", stage: "reading", found: 3, claims: 5 })
const OPINION = row({
  id: "r4",
  type: "verify",
  title: "Tabs beat spaces",
  input: "Tabs beat spaces",
  stage: "brief",
  formats: [],
  uncheckable: "This is a matter of taste, so no source can settle it.",
})
const DETAIL = {
  ...DONE,
  ledger: {
    sources: [{ id: "s1", title: "The paper", url: "https://arxiv.org/abs/1706" }],
    claims: [
      {
        id: "c1",
        text: "Attention weighs every token.",
        source: "s1",
        snippet: "weighs",
        confidence: "supported",
      },
    ],
  },
  outputs: {
    guide: {
      sections: [
        {
          title: "The basics",
          paragraphs: [[{ text: "Attention weighs every token.", cites: ["c1"] }]],
        },
      ],
    },
  },
  revisions: [],
}

const main = () => find("main")?.textContent ?? ""
const body = () => document.body.textContent ?? ""
const button = (words: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === words) ?? null
const labelled = (label: string) => find(`button[aria-label="${label}"]`)
async function toggleReferences(expected: boolean) {
  await click(labelled("Mission options"))
  const toggle = document.querySelector('[role="menuitemcheckbox"]')
  assert.equal(toggle?.textContent?.trim(), "Show references")
  assert.equal(toggle?.getAttribute("aria-checked"), String(expected))
  await click(toggle)
  await settle()
}

type Odd = {
  broken?: boolean
  rows?: unknown[]
  unread?: boolean
  ready?: boolean
  reason?: string
  identity?: boolean
  detail?: Record<string, unknown>
  pointReply?: (part: string) => Record<string, unknown>
}

function host(features: string[], wrote: { url: string; body: unknown }[], more: Odd = {}) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (more.identity) {
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } })
      if (url.includes("/.netlify/identity/settings")) return json({ external: { github: true } })
      if (url.includes("/.netlify/identity/user"))
        return json({ id: "u1", email: "ada@example.com", user_metadata: {}, app_metadata: {} })
      if (url.includes("/.netlify/functions/account") && url.includes("route=owner"))
        return json({ owner: "acc-1" })
    }
    const at = url.indexOf("/api/plugins/gots")
    const path = at >= 0 ? url.slice(at + "/api/plugins/gots".length) : new URL(url).pathname
    if (init?.method === "POST") {
      if (path.startsWith("/research"))
        wrote.push({ url: path, body: JSON.parse(String(init?.body ?? "{}")) })
      if (path === "/research/r1/points" && more.pointReply)
        return new Response(
          JSON.stringify({ mission: more.pointReply(JSON.parse(String(init?.body ?? "{}")).part) }),
        )
      return new Response(JSON.stringify({ mission: { ...BRIEF, stage: "scope" } }))
    }
    if (path === "/info")
      return new Response(
        JSON.stringify({
          features,
          research: {
            ready: more.ready ?? true,
            reason: more.reason,
            writers: { model: true },
          },
        }),
      )
    if (path === "/research" && more.broken) return new Response("{}", { status: 500 })
    if (path === "/research")
      return new Response(
        JSON.stringify({ missions: [DONE, BRIEF, READING, ...(more.rows ?? [])], unavailable: "" }),
      )
    if (path === "/research/r1" && more.unread) return new Response("{}", { status: 500 })
    if (path === "/research/r1")
      return new Response(JSON.stringify({ mission: more.detail ?? DETAIL }))
    if (path === "/research/r2") return new Response(JSON.stringify({ mission: BRIEF }))
    if (path === "/research/r3") return new Response(JSON.stringify({ mission: READING }))
    if (path === "/research/r4") return new Response(JSON.stringify({ mission: OPINION }))
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
}

async function on(address: string, run: () => Promise<void>) {
  await mount(
    <MemoryRouter initialEntries={[address]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    run,
  )
}

async function withHost(
  base: string,
  features: string[],
  run: (wrote: { url: string; body: unknown }[]) => Promise<void>,
  more: Odd = {},
) {
  const wrote: { url: string; body: unknown }[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = host(features, wrote, more)
  try {
    await db.profiles.bulkPut([profile(base)])
    await run(wrote)
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
    localStorage.clear()
    document.cookie = "nf_jwt=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT"
  }
}

const settled = async () => {
  for (let i = 0; i < 4; i++) await settle()
}

test("Research draws what needs you, what is being read and what is finished", async () => {
  await withHost("home", ["research"], async (wrote) => {
    await on("/bot/p1/research", async () => {
      await settled()
      assert.match(main(), /1 needs you, 1 being researched\./)
      const needs = find('section[aria-label="Needs you"]')?.textContent ?? ""
      assert.match(needs, /Home server/)
      assert.match(needs, /Understand attention/)
      assert.match(
        find('section[aria-label="Being researched"]')?.textContent ?? "",
        /Rust or Go.*3 sources · 5 claims/,
      )
      assert.match(
        find('section[aria-label="Finished research"]')?.textContent ?? "",
        /How transformers work/,
      )
      await click(labelled("Confirm the brief for Home server"))
      await settled()
      assert.deepEqual(wrote.at(-1), {
        url: "/research/r2/brief",
        body: {
          title: "Home server",
          goal: "Understand attention",
          audience: "Just me",
          format: "guide",
          depth: "overview",
        },
      })
    })
  })
})

test("Research's row has the full box's controls and opens a start page; a start opens its mission", async () => {
  await withHost("startpage", ["research"], async (wrote) => {
    await on("/bot/p1/research", async () => {
      await settled()
      await until(() => Boolean(find("[data-place-launcher]")), "the row rests on the list")
      assert.equal(find("[data-start-row]"), null, "the kinds wait on the start page")
      assert.equal(
        find('[data-place-launcher] button[aria-label*="Add"]'),
        null,
        "no + the full box doesn't have",
      )
      assert.ok(
        find('[data-place-launcher] button[aria-label="Start research"]'),
        "its own end button",
      )
      await openPlaceWriter()
      // The blank new thread page's own parts: Back over the bot's coin and greeting.
      assert.ok(find("[data-start-coin]"), "the bot's coin stands on the start page")
      assert.ok(find('button[aria-label="Back to Research"]'))
      assert.ok(find("[data-start-row]"), "the kinds show on the start page")
      await typeInto(find('textarea[aria-label^="Start research"]'), "How do home servers work?")
      await click(labelled("Start research"))
      await settled()
      assert.equal(wrote.at(-1)?.url, "/research")
      await until(
        () => Boolean(find("[data-thread-coin]")),
        "the mission opens with the coin in its header",
      )
      assert.equal(find("[data-start-coin]"), null, "the start page is gone")
      assert.match(main(), /Home server/)
    })
  })
})

test("Back from Research's start page is the list again, with nothing started", async () => {
  await withHost("startback", ["research"], async (wrote) => {
    await on("/bot/p1/research", async () => {
      await settled()
      await openPlaceWriter()
      await click(find('button[aria-label="Back to Research"]'))
      await settled()
      await until(() => Boolean(find("[data-place-launcher]")), "the list's row is back")
      assert.match(main(), /1 needs you/)
      assert.deepEqual(wrote, [])
    })
  })
})

test("a host without Research says to update its plugin", async () => {
  await withHost("none", [], async () => {
    await on("/bot/p1/research", async () => {
      await settled()
      assert.match(main(), /doesn’t have Research yet/)
      assert.equal(labelled("Start research"), null)
    })
  })
})

test("a kind the host doesn't run says so and starts nothing", async () => {
  await withHost("kinds", ["research"], async (wrote) => {
    await on("/bot/p1/research", async () => {
      await settled()
      await openPlaceWriter()
      const startRadio = (name: string) =>
        [
          ...document.querySelectorAll(
            '[role="radiogroup"][aria-label="What to start"] [role="radio"]',
          ),
        ].find((b) => b.textContent?.trim() === name) ?? null
      await click(startRadio("Compare"))
      const box = find('textarea[aria-label="Start research: Compare"]')
      if (!(box instanceof HTMLTextAreaElement)) assert.fail("the box is on screen")
      assert.equal(box.placeholder, "Postgres or Cosmos DB?")
      await typeInto(box, "Rust or Go?")
      await click(labelled("Start research"))
      await settled()
      assert.deepEqual(wrote, [])
      await click(startRadio("Learn"))
      const learn = find('textarea[aria-label="Start research: Learn"]')
      if (!(learn instanceof HTMLTextAreaElement)) assert.fail("the learn box is on screen")
      assert.equal(learn.value, "Rust or Go?", "the words stay on a switch")
      assert.equal(learn.placeholder, "Explain how transformers work, starting from the basics")
      await click(labelled("Start research"))
      await settled()
      assert.deepEqual(wrote.at(-1), {
        url: "/research",
        body: { input: "Rust or Go?", type: "learn" },
      })
    })
  })
})

test("a mission header's coin opens the bot profile with the face morph", async () => {
  const vt = installViewTransitions()
  try {
    await withHost("coin", ["research"], async () => {
      await on("/bot/p1/research/r1", async () => {
        await settled()
        const coin = find('button[aria-label="Hermes’s profile"]')
        assert.ok(coin, "the mission header's coin is a profile button")
        assert.ok(coin.querySelector("[data-bot-face]"), "the coin is the face morph source")
        await click(coin)
        await settle()
        assert.ok(find('[aria-label="Profile sections"]'), "the profile opens")
        assert.equal(document.documentElement.dataset.morph, "face", "the move is a face morph")
        assert.equal(document.documentElement.dataset.morphDir, "forward", "forward opens it")
        await vt.endAll()
        assert.equal(document.documentElement.dataset.morph, undefined, "the flag clears")
      })
    })
  } finally {
    vt.restore()
  }
})

test("a host that can't research fades the row and says why", async () => {
  await withHost(
    "cant",
    ["research"],
    async () => {
      await on("/bot/p1/research", async () => {
        await settled()
        const row = find('[role="radiogroup"][aria-label="What to start"]')
        assert.equal(row?.getAttribute("aria-disabled"), "true", row?.outerHTML ?? "no row")
        assert.match(body(), /Hermes can’t research yet: no key/)
        assert.ok(find('textarea[aria-label="Start research: Learn"]'))
      })
    },
    { ready: false, reason: "no key" },
  )
})

test("a mission's page leads with its answer, each sentence carrying its claim", async () => {
  await withHost("page", ["research"], async () => {
    await on("/bot/p1/research/r1", async () => {
      await settled()
      assert.match(main(), /The basics/)
      assert.match(main(), /Attention weighs every token\./)
      await click(labelled("Mission options"))
      await settle()
      assert.match(body(), /Copy as Markdown/)
      assert.doesNotMatch(body(), /Missed something\?/)
      assert.doesNotMatch(body(), /Rewrite/)
    })
  })
})

test("a host that reads for more offers Research further directly, not in the Learn menu", async () => {
  await withHost("more", ["research", "research_followup"], async (wrote) => {
    await on("/bot/p1/research/r1", async () => {
      await settled()
      assert.ok(button("Research further"))
      await click(labelled("Mission options"))
      await settle()
      assert.doesNotMatch(body(), /Missed something\?/)
    })
    await on("/bot/p1/research/r1", async () => {
      await settled()
      await click(button("Research further"))
      await settle()
      const ask = [...document.querySelectorAll('[role="checkbox"]')].find((b) =>
        /What is a KV cache\?/.test(b.textContent ?? ""),
      )
      assert.ok(ask)
      await click(ask)
      await click(button("Research these"))
      await settled()
      assert.deepEqual(wrote, [
        { url: "/research/r1/followup", body: { questions: ["What is a KV cache?"] } },
      ])
    })
  })
})

test("a brief's page is a form for its kind, confirmed only when it's whole", async () => {
  await withHost("brief", ["research"], async (wrote) => {
    await on("/bot/p1/research/r2", async () => {
      await settled()
      const form = find('section[aria-label="Brief"]')
      assert.ok(form)
      assert.match(form.textContent ?? "", /Nothing is read until you confirm it/)
      const who = [...form.querySelectorAll("input")].find(
        (i) => (i as HTMLInputElement).value === "Just me",
      ) as HTMLInputElement | undefined
      assert.ok(who)
      assert.equal(button("Confirm brief")?.hasAttribute("disabled"), false)
      await typeInto(who, " ")
      assert.equal(button("Confirm brief")?.hasAttribute("disabled"), true)
      assert.match(form.textContent ?? "", /Say who it’s for/)
      await typeInto(who, "My team")
      await click(button("Confirm brief"))
      await settled()
      assert.equal(wrote.length, 1)
      assert.equal(wrote[0]!.url, "/research/r2/brief")
      assert.equal((wrote[0]!.body as { audience: string }).audience, "My team")
    })
  })
})

test("a mission being read shows how far it has got and asks nothing", async () => {
  await withHost("reading", ["research"], async (wrote) => {
    await on("/bot/p1/research/r3", async () => {
      await settled()
      assert.match(main(), /Rust or Go/)
      assert.ok(find('section[aria-label="Progress"]'))
      assert.equal(button("Confirm brief"), null)
      assert.equal(button("Start reading"), null)
      assert.equal(wrote.length, 0)
    })
  })
})

test("a fact-check the host can't settle says why and offers no Confirm", async () => {
  await withHost(
    "opinion",
    ["research"],
    async (wrote) => {
      await on("/bot/p1/research/r4", async () => {
        await settled()
        assert.match(body(), /a matter of taste, so no source can settle it/)
        assert.equal(button("Confirm brief"), null)
        assert.equal(wrote.length, 0)
      })
    },
    { rows: [OPINION] },
  )
})

test("a mission's page the host can't read says so, with a way back", async () => {
  await withHost(
    "lost",
    ["research"],
    async () => {
      await on("/bot/p1/research/r9", async () => {
        await settled()
        assert.ok(button("Back to Main chat"))
      })
    },
    { broken: true },
  )
})

test("a finished mission whose own read fails says so, not an empty answer", async () => {
  await withHost(
    "unread",
    ["research"],
    async () => {
      await on("/bot/p1/research/r1", async () => {
        await settled()
        assert.match(main(), /Couldn’t read this research/)
        assert.ok(button("Try again"))
        assert.doesNotMatch(main(), /See all/)
      })
    },
    { unread: true },
  )
})

test("a mission's navigation bar stays compact and its full title lives in the page", async () => {
  const title =
    "How transformers work when attention needs to consider a very long sequence of words, including positional encodings and the limits of context windows"
  await withHost(
    "header",
    ["research"],
    async () => {
      await on("/bot/p1/research/r1", async () => {
        await settled()
        await until(() => Boolean(find("main header")), "the page header draws")
        const head = find("main header")
        assert.ok(head, body())
        assert.equal(head.className, "flex items-center gap-3 px-3 py-2")
        assert.doesNotMatch(
          head.textContent ?? "",
          /How transformers work|Learn & understand|Hermes/,
        )
        assert.ok(head.querySelector('button[aria-label^="Back"]'))
        assert.ok(labelled("Mission options"))
        const heading = find("main h1")
        assert.equal(heading?.textContent, title)
        assert.ok(
          heading?.classList.contains("wrap-anywhere"),
          "an arbitrarily long word can break",
        )
        assert.equal(document.querySelectorAll("main h1").length, 1)
        const details = find('[aria-label="Mission details"]')
        assert.ok(details?.parentElement?.classList.contains("p-4"), "phone reading gutter")
        assert.ok(
          details?.parentElement?.parentElement?.classList.contains("-mx-4"),
          "the Hub gutter is not doubled",
        )
        assert.match(
          details?.textContent ?? "",
          /Learn & understand.*How transformers work.*Understand attention.*Hermes/,
        )
        assert.match(heading?.nextElementSibling?.textContent ?? "", /Understand attention/)
        assert.doesNotMatch(details?.textContent ?? "", /Your learning goal/)
        const coin = labelled("Hermes’s profile")
        assert.ok(coin, "the header carries the bot's coin as its profile button")
        assert.equal(coin.closest("header"), head, "the coin sits in the compact header")
      })
    },
    { detail: { ...DETAIL, title } },
  )
})

test("Share is hidden while signed out, in the header and the mission menu", async () => {
  await withHost("share-out", ["research"], async () => {
    await on("/bot/p1/research/r1", async () => {
      await settled()
      assert.equal(labelled("Share"), null)
      await click(labelled("Mission options"))
      await settle()
      assert.equal(button("Share"), null)
      assert.ok(button("Copy as Markdown"))
    })
  })
})

test("Share shows once signed in and opens the share sheet", async () => {
  const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url")
  const token = [
    b64({ alg: "HS256" }),
    b64({
      sub: "u1",
      email: "ada@example.com",
      exp: Math.floor(Date.now() / 1000) + 3600,
      user_metadata: {},
      app_metadata: { provider: "github" },
    }),
    "sig",
  ].join(".")
  document.cookie = `nf_jwt=${encodeURIComponent(token)}; path=/`
  await withHost(
    "share-in",
    ["research"],
    async () => {
      await on("/bot/p1/research/r1", async () => {
        await until(() => Boolean(labelled("Share")), "Share appears once signed in")
        await click(labelled("Share"))
        await until(
          () =>
            Boolean(find('[role="dialog"]')) &&
            body().includes("Read-only, for anyone with the link"),
          "the share sheet opens",
        )
      })
    },
    { identity: true },
  )
})

test("delivered Learn uses host data, hides references by default, and opens evidence", async () => {
  const detail = {
    ...DETAIL,
    formats: ["guide", "quiz", "glossary"],
    outputs: {
      ...DETAIL.outputs,
      quiz: {
        questions: [
          {
            question: "What weighs each token?",
            choices: ["Attention", "A database"],
            answer: 0,
            cite: "c1",
          },
        ],
      },
      glossary: { terms: [{ term: "Attention", definition: "Weighing tokens", cite: "c1" }] },
    },
  }
  await withHost(
    "workspace",
    ["research", "research_followup"],
    async () => {
      await on("/bot/p1/research/r1", async () => {
        await settled()
        assert.match(main(), /TL;DR/)
        assert.match(main(), /Attention weighs every token/)
        assert.equal(labelled("Claim 1"), null)
        await toggleReferences(false)
        assert.ok(labelled("Claim 1"))
        await toggleReferences(true)
        assert.equal(labelled("Claim 1"), null)
        await click(button("Practice"))
        await click(button("A database"))
        assert.match(main(), /Not quite/)
        assert.match(main(), /0 correct/)
        await click(button("View evidence"))
        await settle()
        assert.match(body(), /The paper/)
        await click(labelled("Close"))
        await settle()
        await click(button("Guide"))
        assert.equal(labelled("Claim 1"), null)
        await toggleReferences(false)
        await click(button("Sources"))
        assert.match(main(), /Evidence ledger/)
        assert.match(main(), /The paper/)
        await click(button("Guide"))
        assert.ok(labelled("Claim 1"), "the reference setting survives switching tabs")
      })
      await on("/bot/p1/research/r1", async () => {
        await settled()
        assert.ok(labelled("Claim 1"), "the preference survives reopening a mission")
        await toggleReferences(true)
        assert.equal(labelled("Claim 1"), null)
      })
    },
    { detail },
  )
})

test("Learn can make a missing format without another reading", async () => {
  await withHost("make-quiz", ["research"], async (wrote) => {
    await on("/bot/p1/research/r1", async () => {
      await settled()
      await click(button("Practice"))
      await click(button("Make quiz"))
      await settled()
      assert.deepEqual(wrote, [{ url: "/research/r1/formats", body: { format: "quiz" } }])
    })
  })
})

test("a glossary-only Learn delivery can be read before a guide is made", async () => {
  const detail = {
    ...DETAIL,
    format: "glossary",
    formats: ["glossary"],
    outputs: {
      glossary: { terms: [{ term: "Attention", definition: "Weighing tokens", cite: "c1" }] },
    },
  }
  await withHost(
    "glossary-only",
    ["research"],
    async (wrote) => {
      await on("/bot/p1/research/r1", async () => {
        await settled()
        assert.match(main(), /Weighing tokens/)
        assert.equal(labelled("Claim 1"), null)
        await toggleReferences(false)
        assert.ok(labelled("Claim 1"))
        assert.ok(button("Make guide"))
        assert.equal(wrote.length, 0)
      })
    },
    { detail },
  )
})

test("delivered Compare opens the approved workspace from host scores without writing to the host", async () => {
  const detail = {
    ...DETAIL,
    type: "compare",
    title: "Postgres or SQLite?",
    goal: "",
    format: "memo",
    formats: ["memo"],
    options: [
      { id: "pg", name: "Postgres" },
      { id: "sq", name: "SQLite" },
    ],
    criteria: [
      { id: "cost", name: "Cost", weight: 5 },
      { id: "offline", name: "Offline", weight: 1 },
    ],
    ledger: {
      sources: [{ id: "s1", title: "The paper", url: "https://arxiv.org/abs/1706" }],
      claims: [
        {
          id: "c1",
          text: "Postgres is less costly.",
          source: "s1",
          snippet: "cost",
          confidence: "supported",
        },
        {
          id: "c2",
          text: "SQLite works offline.",
          source: "s1",
          snippet: "offline",
          confidence: "uncertain",
        },
      ],
    },
    decision: {
      ranking: [
        { option: "pg", total: 83, ruled_out: false, thin: [] },
        { option: "sq", total: 67, ruled_out: false, thin: [] },
      ],
      leader: "pg",
      close: false,
    },
    outputs: {
      memo: {
        options: [
          { id: "pg", name: "Postgres", case: [], rebuttal: [] },
          { id: "sq", name: "SQLite", case: [], rebuttal: [] },
        ],
        scores: {
          pg: {
            cost: { score: 9, reason: "Lower cost.", claims: ["c1"], flagged: false },
            offline: { score: 5, reason: "A server is needed.", claims: ["c1"], flagged: false },
          },
          sq: {
            cost: { score: 6, reason: "Sync costs more.", claims: ["c1"], flagged: false },
            offline: {
              score: 10,
              reason: "Local copy works offline.",
              claims: ["c2"],
              flagged: false,
            },
          },
        },
        ruled_out: [],
        verdict: [[{ text: "Postgres fits today.", cites: ["c1"] }]],
        flip: [],
      },
    },
  }
  await withHost(
    "compare-workspace",
    ["research"],
    async (wrote) => {
      await on("/bot/p1/research/r1", async () => {
        await settled()
        assert.match(main(), /Research recommendation.*Postgres/)
        assert.doesNotMatch(main(), /Adjust priorities/)
        assert.equal(labelled("Claim 1"), null)
        await toggleReferences(false)
        assert.ok(labelled("Claim 1"))
        await click(button("Scorecard"))
        assert.equal(
          find('[aria-label="Criteria and scores"]')?.firstElementChild?.textContent,
          "Criteria and scores",
        )
        for (let i = 0; i < 4; i++) await click(labelled("Increase Offline importance"))
        for (let i = 0; i < 4; i++) await click(labelled("Decrease Cost importance"))
        assert.match(main(), /What-if ranking · original research unchangedSQLite/)
        await click(labelled("SQLite, Offline: 10 of 10"))
        assert.match(body(), /Local copy works offline/)
        assert.ok(labelled("Claim 2"))
        await click(button("SQLite works offline."))
        assert.match(body(), /couldn’t be read again to check it/)
        assert.match(body(), /The paper/)
        await click(labelled("Close"))
        await settle()
        await click(button("Sources"))
        const source = [...document.querySelectorAll("summary")].find((s) =>
          s.textContent?.includes("The paper"),
        )
        assert.ok(source)
        await click(source)
        assert.ok(button("Open source"))
        await click(button("Decision"))
        assert.match(main(), /Research recommendation.*Postgres/)
        assert.match(main(), /What-if ranking · original research unchangedSQLite/)
        await click(button("Reset"))
        assert.doesNotMatch(main(), /What-if ranking/)
        await toggleReferences(true)
        assert.equal(wrote.length, 0)
      })
    },
    { detail },
  )
})

test("delivered Verify uses the stored verdict, filters evidence and opens real claim sheets", async () => {
  const detail = {
    ...DETAIL,
    type: "verify",
    title: "Does dark mode save phone battery?",
    restatement: "Dark mode reduces battery use across display types.",
    revisions: [{ number: 1, reason: "first", at: T }],
    format: "verdict",
    formats: ["verdict"],
    parts: [
      { id: "p1", text: "OLED can save power." },
      { id: "p2", text: "LCD can save power." },
    ],
    searches: { for: ["OLED display test"], against: ["LCD display test"] },
    ledger: {
      sources: [{ id: "s1", title: "Display test", url: "https://example.invalid/display" }],
      claims: [
        {
          id: "c1",
          text: "OLED pixels use less power.",
          source: "s1",
          snippet: "OLED measurement",
          confidence: "supported",
          part: "p1",
          lane: "against",
          stance: "supports",
        },
        {
          id: "c2",
          text: "LCD owner reported savings.",
          source: "s1",
          snippet: "Unverified report",
          confidence: "uncertain",
          part: "p2",
          lane: "for",
          stance: "supports",
        },
      ],
    },
    outputs: {
      verdict: {
        checked_at: T,
        verdict: {
          label: "thin",
          why: "Only one independent source counted.",
          sources: 1,
          leads: 1,
          parts: [
            {
              part: "p1",
              stance: "thin",
              direction: "supports",
              supporting: 1,
              refuting: 0,
              for: ["c1"],
              against: [],
            },
            { part: "p2", stance: "cant_tell", supporting: 0, refuting: 0, for: [], against: [] },
          ],
        },
        tags: [
          { claim: "c1", part: "p1", stance: "supports" },
          { claim: "c2", part: "p2", stance: "supports" },
        ],
        change: [[{ text: "A second test would help.", cites: ["c1"] }]],
      },
    },
  }
  await withHost(
    "verify-workspace",
    ["research", "research_verify"],
    async (wrote) => {
      await on("/bot/p1/research/r1", async () => {
        await settled()
        assert.match(main(), /Dark mode reduces battery use across display types/)
        assert.match(main(), /Thin evidence/)
        assert.match(main(), /1 independent source counted/)
        assert.equal(labelled("Claim 1"), null)
        await toggleReferences(false)
        assert.ok(labelled("Claim 1"))
        const breakdown = find('[aria-label="Claim breakdown"]')
        const firstPart = [...(breakdown?.querySelectorAll("button") ?? [])].find((b) =>
          b.textContent?.includes("OLED can save power."),
        )
        await click(firstPart ?? null)
        assert.equal(button("Part 1")?.getAttribute("aria-pressed"), "true")
        assert.match(
          find('[aria-label="Supports"]')?.textContent ?? "",
          /OLED pixels use less power/,
        )
        await click(button("Part 2"))
        assert.match(find('[aria-label="Supports"]')?.textContent ?? "", /0 findings/)
        assert.match(find('[aria-label="Refutes"]')?.textContent ?? "", /0 findings/)
        const lead = [
          ...(find('[aria-label="Other findings"]')?.querySelectorAll("button") ?? []),
        ].find((b) => b.textContent?.includes("LCD owner reported savings."))
        await click(lead ?? null)
        assert.match(body(), /couldn’t be read again to check it/)
        assert.match(body(), /Not counted toward the verdict/)
        assert.match(body(), /Unverified report/)
        await click(labelled("Close"))
        await settle()
        await click(button("Sources"))
        const source = [...document.querySelectorAll("summary")].find((s) =>
          s.textContent?.includes("Display test"),
        )
        await click(source ?? null)
        assert.ok(button("Open source"))
        assert.match(find('[aria-label="Versions"]')?.textContent ?? "", /First version/)
        await click(button("Verdict"))
        assert.match(main(), /LCD display test/)
        await toggleReferences(true)
        assert.equal(wrote.length, 0)
      })
    },
    { detail },
  )
})

test("Verify without a stored verdict does not invent a supported verdict", async () => {
  await withHost(
    "verify-legacy",
    ["research", "research_verify"],
    async () => {
      await on("/bot/p1/research/r1", async () => {
        await settled()
        assert.match(main(), /No verdict recorded/)
        assert.equal(find('[aria-label="Verification workspace"]'), null)
      })
    },
    { detail: { ...DETAIL, type: "verify", formats: ["verdict"], outputs: {} } },
  )
})

test("delivered Visit opens the rich host guide and never locates places until Show map", async () => {
  const { VISIT_EXAMPLE } = await import("@/components/research-visit-example")
  const initial = structuredClone(VISIT_EXAMPLE)
  initial.outputs.visit.cover.page = "https://example.invalid/credited-picture"
  const detail = {
    ...initial,
    id: "r1",
    outputs: {
      visit: {
        ...initial.outputs.visit,
        located: [],
        places: initial.outputs.visit.places.map(({ point: _point, ...p }) => p),
        venues: initial.outputs.visit.venues.map(({ point: _point, ...p }) => p),
        stays: initial.outputs.visit.stays.map(({ point: _point, ...p }) => p),
      },
    },
  }
  await withHost(
    "visit-workspace",
    ["research", "research_visit", "research_visit_points"],
    async (wrote) => {
      await on("/bot/p1/research/r1", async () => {
        await settled()
        assert.match(main(), /At a glance/)
        assert.match(main(), /Hurghada, Red Sea, Egypt/)
        assert.match(main(), /March/)
        assert.equal(wrote.length, 0)
        assert.ok(find('img[alt="The Red Sea coast at sunset"]'))
        assert.ok(button("Stand-in drawing")?.classList.contains("min-h-11"))
        assert.equal(document.querySelectorAll('[aria-label="Visit workspace"]').length, 1)
        await click(button("See"))
        assert.ok(find('input[aria-label="Search places to see"]')?.classList.contains("text-base"))
        assert.match(main(), /El Mina Mosque/)
        assert.match(main(), /Day trips/)
        assert.equal(wrote.length, 0, "no host lookup just by browsing a part")
        await click(button("Day trips"))
        assert.match(main(), /Mons Porphyrites/)
        assert.doesNotMatch(main(), /El Mina Mosque/)
        await click(button("All"))
        const mosque = [...document.querySelectorAll("button")].find((b) =>
          b.textContent?.includes("El Mina Mosque"),
        )
        await click(mosque ?? null)
        assert.match(body(), /Practical details/)
        const fact = [...document.querySelectorAll("button")].find(
          (b) => b.textContent?.trim() === "EntryOutside prayer times",
        )
        await click(fact ?? null)
        assert.match(body(), /Visitors can enter outside prayer times/)
        await click(labelled("Close"))
        await settle()
        await click(button("Eat"))
        assert.match(main(), /Certified|certified/)
        assert.match(main(), /reported/)
        assert.match(main(), /2 venues left out/)
        await click(button("Stay"))
        const area = [...document.querySelectorAll("button")].find(
          (b) => b.textContent?.includes("Sakkala") && b.textContent.includes("First visits"),
        )
        await click(area ?? null)
        assert.match(body(), /Search holiday homes/)
        const nearby = [...document.querySelectorAll("button")].find((b) =>
          b.textContent?.trim().startsWith("See ·"),
        )
        await click(nearby ?? null)
        assert.match(main(), /Area: Sakkala/)
        assert.match(main(), /Hurghada Marina/)
        assert.doesNotMatch(main(), /El Mina Mosque/)
        await click(labelled("Clear area filter"))
        assert.match(main(), /El Mina Mosque/)
        assert.equal(wrote.length, 0)
        await click(button("Show map"))
        await settled()
        assert.deepEqual(wrote, [{ url: "/research/r1/points", body: { part: "places" } }])
        assert.match(main(), /Finding map points on the host/)
        await click(button("Hide map"))
        await click(button("Show map"))
        await settled()
        assert.equal(wrote.length, 1, "do not duplicate a pending lookup")
        if (button("Sources")) await click(button("Sources"))
        const sources = find('[aria-label="Visit sources"]')
        assert.ok(sources)
        await click(sources.querySelector("summary"))
        const storedClaim =
          sources.querySelector("details[open] button:not(:first-child)") ??
          sources.querySelector("details[open] button")
        assert.ok(storedClaim)
        assert.ok(find('[aria-label="Versions"]'))
      })
    },
    { detail, pointReply: () => detail },
  )
})

test("older Visit hosts keep an interactive list without requesting map points", async () => {
  const { VISIT_EXAMPLE } = await import("@/components/research-visit-example")
  const detail = {
    ...VISIT_EXAMPLE,
    id: "r1",
    outputs: {
      visit: {
        ...VISIT_EXAMPLE.outputs.visit,
        located: [],
        places: VISIT_EXAMPLE.outputs.visit.places.map(({ point: _point, ...p }) => p),
      },
    },
  }
  await withHost(
    "visit-old",
    ["research", "research_visit"],
    async (wrote) => {
      await on("/bot/p1/research/r1", async () => {
        await settled()
        await click(button("See"))
        assert.equal(button("Show map"), null)
        assert.match(main(), /El Mina Mosque/)
        assert.equal(wrote.length, 0)
      })
    },
    { detail },
  )
})

test("delivered Literature review is an interactive host-backed workspace, not a flattened report", async () => {
  const { REVIEW_EXAMPLE } = await import("@/components/research-review-example")
  const detail = { ...REVIEW_EXAMPLE, id: "r1" }
  await withHost(
    "review-workspace",
    ["research", "research_literature"],
    async (wrote) => {
      await on("/bot/p1/research/r1", async () => {
        await settled()
        assert.match(main(), /Sleep loss and working memory/)
        assert.match(main(), /Narrative review/)
        assert.match(main(), /Where findings differ/)
        assert.match(main(), /Abstract only/)
        assert.equal(labelled("Claim 4"), null)
        await toggleReferences(false)
        assert.ok(labelled("Claim 4"))
        const theme = [...document.querySelectorAll("button")].find(
          (b) => b.textContent?.trim() === "Explore papers for this theme",
        )
        await click(theme ?? null)
        assert.match(main(), /Theme: What a night without sleep/)
        const papers = find('[aria-label="Papers"]')
        assert.equal(papers?.querySelectorAll("details").length, 3)
        await click(labelled("Clear theme filter"))
        assert.equal(papers?.querySelectorAll("details").length, 7)
        await typeInto(find('input[aria-label="Search papers"]'), "shift workers")
        assert.match(papers?.textContent ?? "", /shift workers/)
        assert.equal(papers?.querySelectorAll("details").length, 1)
        await typeInto(find('input[aria-label="Search papers"]'), "")
        await click(button("Included · 4"))
        assert.equal(papers?.querySelectorAll("details").length, 4)
        const abstract = [...document.querySelectorAll("summary")].find((s) =>
          s.textContent?.includes("shift workers"),
        )
        await click(abstract ?? null)
        assert.match(abstract?.parentElement?.textContent ?? "", /Included · unsure/)
        const finding = [...(abstract?.parentElement?.querySelectorAll("button") ?? [])].find((b) =>
          b.textContent?.includes("Chronic short sleep did not change"),
        )
        await click(finding ?? null)
        assert.match(body(), /Checked against the abstract/)
        assert.match(body(), /Working memory accuracy did not differ/)
        await click(labelled("Close"))
        await settle()
        await click(button("Excluded · 2"))
        assert.equal(papers?.querySelectorAll("details").length, 2)
        const excluded = [...document.querySelectorAll("summary")].find((s) =>
          s.textContent?.includes("spatial memory in mice"),
        )
        await click(excluded ?? null)
        assert.match(
          excluded?.parentElement?.textContent ?? "",
          /Criterion not met: Human participants/,
        )
        await click(button("Not screened · 1"))
        assert.equal(papers?.querySelectorAll("details").length, 1)
        await click(button("Method"))
        assert.match(main(), /Search and eligibility/)
        assert.match(main(), /OpenAlex/)
        assert.match(main(), /Human participants/)
        assert.match(main(), /2 duplicates removed before screening/)
        assert.match(main(), /1 paper included despite uncertain eligibility/)
        assert.match(main(), /2 fields omitted when its quotation could not be checked/)
        assert.match(main(), /Copy references/)
        assert.match(main(), /First version/)
        const previousClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")
        let copied = ""
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: {
            writeText: async (value: string) => {
              copied = value
            },
          },
        })
        try {
          await click(button("Copy references"))
          assert.equal(
            copied,
            REVIEW_EXAMPLE.outputs.review.references.map((r) => r.text).join("\n\n"),
          )
          assert.ok(button("Copied"))
          await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 1550))
          })
          assert.ok(button("Copy references"))
          assert.equal(button("Copied"), null)
        } finally {
          if (previousClipboard) Object.defineProperty(navigator, "clipboard", previousClipboard)
          else Reflect.deleteProperty(navigator, "clipboard")
        }
        await toggleReferences(true)
        assert.equal(wrote.length, 0)
      })
    },
    { detail },
  )
})

test("Review method omits zero-count exception notes but preserves screening metrics", async () => {
  const { REVIEW_EXAMPLE } = await import("@/components/research-review-example")
  const detail = structuredClone({ ...REVIEW_EXAMPLE, id: "r1" })
  detail.funnel.duplicates = 0
  detail.funnel.unsure = 0
  detail.outputs.review.funnel.duplicates = 0
  detail.outputs.review.funnel.unsure = 0
  detail.outputs.review.dropped = 0
  await withHost(
    "review-zero-exceptions",
    ["research", "research_literature"],
    async () => {
      await on("/bot/p1/research/r1", async () => {
        await settled()
        await click(button("Method"))
        assert.match(main(), /Unique papers found/)
        assert.match(main(), /Screened/)
        assert.doesNotMatch(
          main(),
          /duplicates removed before screening|papers included despite uncertain eligibility|fields omitted when its quotation/,
        )
      })
    },
    { detail },
  )
})
