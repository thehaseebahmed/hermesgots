/**
 * The Marketplace with a real bot, over a faked host: an add from its first press to its tick, what
 * an add stops on (a value, a scan's warning, a sign-in), removing, a server of the reader's own, and
 * the address a sign-in comes back to, and the Gallery's canvases, which came here from Canvas.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"
import { ThemeProvider } from "next-themes"
import { Toaster } from "sonner"

import { BOTS } from "@/components/bots"
import { Coins } from "@/components/market-parts"
import { db, type Profile } from "@/lib/db"
import { MARKET_JOB_MS } from "@/lib/freshness"
import { setLayout } from "@/lib/layout-choice"
import { LineupScreen } from "@/screens/lineup-hub"
import { marketHeld, marketKey, marketSnapshot } from "@/lib/market-store"
import { marketAt } from "@/lib/market-features"
import { marketItem, marketJobs } from "@/lib/market-host"
import { deliverSignIn, handedOver, handoffFor, returnOf, startSignIn } from "@/lib/mcp-access"
import { BotHubScreen } from "@/screens/bot-hub"
import { MarketPlace } from "@/screens/market-place"

import { click, mount, settle, until } from "./component-kit"

type Raw = Record<string, unknown>
const SKILL = {
  id: "skill:o/creative/pixel",
  kind: "skill",
  name: "Pixel art",
  does: "Draws",
  by: "Hermes",
}
const SERVER = {
  id: "mcp:com.notion/mcp",
  kind: "mcp",
  name: "Notion",
  does: "Notes",
  by: "notion.com",
}
const KEYED = {
  ...SERVER,
  id: "mcp:com.github/mcp",
  name: "GitHub",
  needs: [{ name: "GITHUB_TOKEN", label: "GitHub token", secret: true, optional: false }],
}
const CANVAS = {
  id: "canvas:pocket",
  kind: "canvas",
  name: "Pocket",
  does: "Saves links",
  by: "Gots Gallery",
  canvasMark: "bookmark",
  screens: 2,
}
const LISTED = [SKILL, SERVER, KEYED, CANVAS]

const profile = (base: string, id = "p1", name = "Hermes"): Profile => ({
  id,
  name,
  baseUrl: `https://${base}.invalid/v1`,
  apiKey: "own",
  model: "",
  botId: id,
  createdAt: 1,
  updatedAt: 1,
})

/** A host with the marketplace's routes. `ends` says how each listing's add settles. */
function host(ends: Record<string, Raw>, features = ["market", "market_skills", "market_mcp"]) {
  // Two bots' hosts are told apart by their address (`place`), so one's never answers for the other.
  const hosts = new Map<string, { added: Raw[]; jobs: Raw[] }>()
  const writes: { at: string; route: string; body: Raw }[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const route = url.pathname.split("/plugins/gots")[1] ?? url.pathname
    const whose = url.host.includes("-p2") ? "p2" : "p1"
    const mine = hosts.get(whose) ?? { added: [], jobs: [] }
    hosts.set(whose, mine)
    const json = (body: unknown, status = 200) => Response.json(body as object, { status })
    if (route === "/info") return json({ version: "0.170.0", features })
    const body = init?.body ? (JSON.parse(String(init.body)) as Raw) : undefined
    if (body) writes.push({ at: url.host, route, body })
    const has = () => json({ items: mine.added, missing: [], jobs: mine.jobs })
    if (route === "/market")
      return json({ covers: [], shelves: [{ id: "all", title: "Start here", items: LISTED }] })
    if (route === "/market/item")
      return json(LISTED.find((one) => one.id === url.searchParams.get("id")))
    if (route === "/market/added") return has()
    if (route === "/market/add" && body) {
      mine.jobs = [{ id: body.id, state: "adding" }]
      return json(mine.jobs[0])
    }
    if (route === "/market/jobs") {
      mine.jobs = mine.jobs.map((job) => {
        const id = String(job.id)
        const last = writes.filter((one) => one.route === "/market/add").at(-1)?.body
        const end = last?.anyway ? { state: "added" } : (ends[id] ?? { state: "added" })
        if (end.state === "added" || end.state === "signin")
          mine.added.push({ ...LISTED.find((one) => one.id === id), local: "it", on: true })
        return { id, ...end }
      })
      return json({ jobs: mine.jobs })
    }
    if (route === "/market/remove") {
      mine.added = []
      mine.jobs = []
      return has()
    }
    if (route === "/market/screen") {
      writes.push({ at: url.host, route, body: Object.fromEntries(url.searchParams) })
      return new Response(new Blob(["RIFF"], { type: "image/webp" }))
    }
    if (route === "/mcp/custom") return json({})
    if (route === "/canvases/import" && body)
      return json(
        {
          object: "gots.canvas",
          canvas: { id: "c1", title: "Imported", version: 1, at: 1, foreign: true },
          unmet_tools: [],
        },
        201,
      )
    if (route === "/mcp/notion/access")
      return json({ object: { access: { url: "https://notion.example/authorize?state=s1" } } })
    if (route === "/mcp/notion/access/callback") return json({})
    return json({ error: { message: "No such route" } }, 404)
  }) as typeof fetch
  return {
    writes,
    giveJob: (job: Raw, who = "p1") => {
      const mine = hosts.get(who) ?? { added: [], jobs: [] }
      mine.jobs.push(job)
      hosts.set(who, mine)
    },
    /** Something a bot already has. */
    give: (item: Raw, who = "p1") => {
      const mine = hosts.get(who) ?? { added: [], jobs: [] }
      mine.added.push(item)
      hosts.set(who, mine)
    },
    of: (route: string) => writes.filter((one) => one.route === route).map((one) => one.body),
  }
}

/** The place reads its host off the profile of its bot's id. */
const BOT = { ...BOTS[0], id: "p1", name: "Hermes", host: "Hermes’s host" }
const SCOUT = { ...BOTS[1], id: "p2", name: "Scout", host: "Scout’s host" }

const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name,
  ) ?? null
const says = (words: string) => (document.body.textContent ?? "").includes(words)
const type = async (field: Element | null, value: string) => {
  assert.ok(field, "the field is on screen")
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value)
    field.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}

let round = 0
/** The place at an address, over a bot of its own, since what a host answered is held by its name. */
async function place(
  address: string,
  body: (base: string) => Promise<void>,
  bots = [BOT],
  theme?: "light" | "dark",
) {
  const base = `market${++round}`
  await db.profiles.clear()
  for (const { id, name } of bots)
    await db.profiles.put(profile(id === "p1" ? base : `${base}-${id}`, id, name))
  const [under, search = ""] = address.split("?")
  // The hub's own two layers, which the search box and the sheets are drawn in.
  const slots = { dock: document.createElement("div"), over: document.createElement("div") }
  document.body.append(slots.dock, slots.over)
  try {
    const screen = (
      <>
        <Toaster />
        <MarketPlace
          bots={bots}
          at={marketAt(under || undefined, search)!}
          onVisit={() => undefined}
          onTab={() => undefined}
          onBack={() => undefined}
          slots={slots}
        />
      </>
    )
    await mount(
      theme ? (
        <ThemeProvider
          attribute="class"
          defaultTheme={theme}
          enableSystem={false}
          storageKey={`gots-next:test-market-${base}`}
          scriptProps={{ type: "application/json" }}
        >
          {screen}
        </ThemeProvider>
      ) : (
        screen
      ),
      async () => {
        await until(
          () =>
            says("Pixel art") ||
            says("Notion") ||
            says("pinned") ||
            says("Pocket") ||
            says("can’t add") ||
            (address === "downloads" && says("Downloads")),
          "the place is read",
        )
        await body(base)
      },
    )
  } finally {
    slots.dock.remove()
    slots.over.remove()
    await db.profiles.clear()
  }
}

/** An add's end is read on the job beat, which is longer than `until` waits for. */
async function ended(ok: () => boolean, words: string) {
  await act(async () => new Promise((resolve) => setTimeout(resolve, MARKET_JOB_MS)))
  await until(ok, words)
}

test("a listing is added on the host, and its row ends on a tick", async () => {
  const at = host({})
  await place("", async () => {
    await click(button("Add Pixel art"))
    assert.deepEqual(at.of("/market/add"), [
      { id: SKILL.id, values: {}, anyway: false, profile_id: "p1" },
    ])
    await ended(() => !button("Add Pixel art") && !button("Adding Pixel art"), "the add lands")
    assert.ok(button("Pixel art"), "it stands under Installed")
    assert.ok(button("Add Notion"), "nothing else was added")
  })
})

test("a value a listing needs is asked for before anything is sent", async () => {
  const at = host({})
  await place("", async () => {
    await click(button("Add GitHub"))
    await until(() => says("GitHub token"), "the sheet asks")
    assert.deepEqual(at.of("/market/add"), [])
    assert.ok((button("Add") as HTMLButtonElement).disabled, "an empty needed value can't be added")
    const field = document.querySelector('[role="dialog"] input')
    assert.equal(field?.getAttribute("type"), "password")
    await type(field, "ghp_x")
    await click(button("Add"))
    assert.deepEqual(at.of("/market/add"), [
      { id: KEYED.id, values: { GITHUB_TOKEN: "ghp_x" }, anyway: false, profile_id: "p1" },
    ])
  })
})

test("a scan's warning is read before it can be passed, and a refusal can't be", async () => {
  const findings = [{ what: "Pipes a download", where: "setup.sh" }]
  const at = host({ [SKILL.id]: { state: "scan", findings } })
  await place("", async () => {
    await click(button("Add Pixel art"))
    await ended(() => says("Pipes a download"), "the scan's sheet")
    await click(button("Add anyway"))
    assert.deepEqual(
      at.of("/market/add").map((one) => one.anyway),
      [false, true],
    )
  })
  host({ [SKILL.id]: { state: "refused", findings } })
  await place("", async () => {
    await click(button("Add Pixel art"))
    await ended(() => says("Hermes won’t add Pixel art"), "the refusal")
    assert.equal(button("Add anyway"), null)
  })
})

test("a server that signs you in opens its sign-in once it is added", async () => {
  host({ [SERVER.id]: { state: "signin", server: "notion" } })
  await place("", async () => {
    await click(button("Add Notion"))
    await ended(() => says("Sign in to Notion"), "the sign-in sheet")
  })
})

test("what the bot has is removed from its own page, after asking", async () => {
  const at = host({})
  await place("", async () => {
    await click(button("Add Pixel art"))
    await ended(() => Boolean(button("Pixel art")), "it is added")
  })
  await place(`item?id=${encodeURIComponent(SKILL.id)}`, async () => {
    await until(() => Boolean(button("Remove from Hermes")), "its page offers to remove it")
    await click(button("Remove from Hermes"))
    assert.deepEqual(at.of("/market/remove"), [], "it asks first")
    await click(button("Remove"))
    assert.deepEqual(at.of("/market/remove"), [{ id: SKILL.id, local: "it" }])
    await until(() => Boolean(button("Add to Hermes")), "it can be added again")
  })
})

/** Ticks bots in the sheet that asks which ones, then its Done. */
async function give(...names: string[]) {
  const rows = [...document.querySelectorAll<HTMLButtonElement>('[role="checkbox"]')]
  for (const name of names) {
    const row = rows.find((one) => one.textContent?.startsWith(name))
    assert.ok(row && !row.disabled, `${name} can be picked`)
    if (row.getAttribute("aria-checked") !== "true") await click(row)
  }
  await click(button(`Add to ${names.join(", ")}`))
}

test("Lineup asks which bots an add is for, and shows the ones that have it", async () => {
  const at = host({})
  const lineup = [BOT, SCOUT]
  await place(
    "",
    async (base) => {
      await click(button("Add Pixel art"))
      assert.deepEqual(at.of("/market/add"), [], "nothing is added before a bot is picked")
      assert.ok((button("Pick a bot first") as HTMLButtonElement).disabled)
      await give("Scout")
      const to = at.writes.filter((one) => one.route === "/market/add").map((one) => one.at)
      assert.deepEqual(to, [`${base}-p2.invalid`])
      await ended(() => Boolean(button("Pixel art, on Scout")), "installed says who has it")
      await click(button("Add Pixel art to another bot"))
      const has = [...document.querySelectorAll('[role="checkbox"]')].find((one) =>
        one.textContent?.startsWith("Scout"),
      ) as HTMLButtonElement
      assert.ok(has.disabled && has.textContent?.includes("Has it"))
      await give("Hermes")
      await ended(() => Boolean(button("Pixel art, on Hermes, Scout")), "one row for both")
    },
    lineup,
  )
})

test("a key is asked for once and given to every bot picked", async () => {
  const at = host({})
  await place(
    "",
    async (base) => {
      await click(button("Add GitHub"))
      await give("Hermes", "Scout")
      await until(() => says("GitHub token"), "the sheet asks")
      assert.ok(says("For Hermes and Scout"))
      await type(document.querySelector('[role="dialog"] input'), "ghp_x")
      await click(button("Add"))
      const adds = at.writes.filter((one) => one.route === "/market/add")
      assert.deepEqual(adds.map((one) => one.at).toSorted(), [
        `${base}-p2.invalid`,
        `${base}.invalid`,
      ])
      for (const { body } of adds) assert.deepEqual(body.values, { GITHUB_TOKEN: "ghp_x" })
    },
    [BOT, SCOUT],
  )
})

test("two bots stopped by the same finding are asked about once, and signed in one by one", async () => {
  const findings = [{ what: "Pipes a download", where: "setup.sh" }]
  const at = host({
    [SKILL.id]: { state: "scan", findings },
    [SERVER.id]: { state: "signin", server: "notion" },
  })
  await place(
    "",
    async () => {
      await click(button("Add Pixel art"))
      await give("Hermes", "Scout")
      await ended(() => says("For Hermes and Scout"), "one sheet for both")
      await click(button("Add anyway"))
      const again = at.of("/market/add").filter((one) => one.anyway)
      assert.equal(again.length, 2)
      await click(button("Add Notion"))
      await give("Hermes", "Scout")
      await ended(() => says("Sign in to Notion"), "a sign-in opens")
      const first = says("For Hermes") ? "Hermes" : "Scout"
      await click(button("Not now"))
      await until(
        () => says(`For ${first === "Hermes" ? "Scout" : "Hermes"}`),
        "the other bot's follows",
      )
    },
    [BOT, SCOUT],
  )
})

test("a sign-in is offered only where the host can start it", async () => {
  const at = host({})
  for (const [local, access] of [
    ["open", true],
    ["pinned", false],
  ] as const)
    at.give({
      id: `own:${local}`,
      kind: "mcp",
      name: local,
      local,
      on: true,
      state: "needs_access",
      access,
    })
  await place("added", async () => {
    assert.ok(button("Sign in: open"))
    assert.equal(button("Sign in: pinned"), null)
    assert.ok(says("Needs a sign-in on its host"))
  })
})

test("what is installed is narrowed by kind and by bot, and a server of your own is among the servers", async () => {
  const at = host({})
  at.give({ ...SKILL, local: "pixel", on: true })
  at.give({ ...SERVER, local: "notion", on: true, state: "failed", reason: "502 from its host" })
  await place(
    "added",
    async () => {
      await until(() => says("Pixel art") && says("Notion"), "both are listed")
      const tab = (name: string) =>
        [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(
          (one) => one.textContent === name,
        ) ?? null
      await click(tab("Skills"))
      assert.ok(says("Pixel art") && !says("Notion") && !says("Add your own server"))
      await click(tab("MCP servers"))
      assert.ok(!says("Pixel art") && says("Notion") && says("Add your own server"))
      await click(tab("All"))
      await click(button("Installed on all bots. Change"))
      const pick = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      await click(pick.find((one) => one.textContent === "Scout") ?? null)
      assert.ok(says("Nothing installed on Scout yet."))
      assert.ok(!says("Pixel art"))
    },
    [BOT, SCOUT],
  )
})

test("Installed shows its selected kind and bot from the address", async () => {
  const at = host({})
  at.give({ ...SKILL, local: "pixel", on: true }, "p1")
  at.give({ ...SERVER, local: "notion", on: true }, "p2")
  await place(
    "added?tab=skills&bot=p1",
    async () => {
      await until(() => says("Pixel art"), "the skill is listed")
      assert.ok(says("Hermes"), "the bot filter selects Hermes")
      assert.ok(button("Installed on Hermes. Change"), "the filter names Hermes")
      assert.ok(!says("Notion"), "only skills on Hermes are shown")
      const skills = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(
        (one) => one.textContent === "Skills",
      )
      assert.equal(skills?.getAttribute("aria-selected"), "true", "Skills is the kind")
    },
    [BOT, SCOUT],
  )
  const again = host({})
  again.give({ ...SKILL, local: "pixel", on: true }, "p1")
  again.give({ ...SERVER, local: "notion", on: true }, "p2")
  await place(
    "added?bot=p2",
    async () => {
      await until(() => says("Notion"), "the server is listed")
      assert.ok(button("Installed on Scout. Change"), "the filter names Scout")
      assert.ok(!says("Pixel art"), "only Scout's things are shown")
    },
    [BOT, SCOUT],
  )
})

test("Installed lists every skill and plugin server with only the controls the host offers", async () => {
  const at = host({})
  const essential = {
    ...SKILL,
    id: "own:skill/pixel",
    name: "Pixel art",
    local: "pixel",
    on: true,
    switchable: false,
    removable: false,
  }
  const notes = {
    ...SERVER,
    id: "own:notes",
    name: "Notion plugin",
    does: "",
    local: "notes",
    on: true,
    state: "plugin",
    switchable: false,
    removable: false,
  }
  at.give(essential)
  at.give(notes)
  await place("added", async () => {
    await until(() => says("Pixel art") && says("Notion plugin"), "both are listed")
    assert.equal(
      document.querySelector('[role="switch"][aria-label="Use Pixel art"]'),
      null,
      "no switch the host cannot honour",
    )
    assert.equal(
      document.querySelector('[role="switch"][aria-label="Use Notion plugin"]'),
      null,
      "no switch for a plugin server",
    )
  })
  const second = host({})
  second.give(notes)
  await place(`item?id=${encodeURIComponent(notes.id)}`, async () => {
    await until(() => says("Notion plugin"), "its page opens")
    assert.equal(button("Remove from Hermes"), null, "no bin the host cannot honour")
    assert.equal(
      document.querySelector('[role="switch"][aria-label="Use Notion plugin on Hermes"]'),
      null,
      "no switch on its page either",
    )
  })
})

test("removing a bot's own skill says it is deleted from its host", async () => {
  const at = host({})
  const own = {
    ...SKILL,
    id: "own:skill/pixel",
    name: "Pixel art",
    local: "pixel",
    on: true,
    switchable: true,
    removable: true,
  }
  at.give(own)
  await place(`item?id=${encodeURIComponent(own.id)}`, async () => {
    await until(() => Boolean(button("Remove from Hermes")), "its page offers to remove it")
    await click(button("Remove from Hermes"))
    await until(
      () =>
        (document.querySelector('[role="alertdialog"]')?.textContent ?? "").includes(
          "deleted from the bot’s host",
        ),
      "the confirmation names the host deletion",
    )
  })
})

test("what went wrong on a bot is read in full from its row", async () => {
  const at = host({})
  at.give({ ...SERVER, local: "notion", on: true, state: "failed", reason: "502 from its host" })
  await place(`item?id=${encodeURIComponent(SERVER.id)}`, async () => {
    await until(() => Boolean(button("What went wrong on Hermes")), "the row has the mark")
    await click(button("What went wrong on Hermes"))
    await until(
      () => document.querySelector('[role="dialog"]')?.textContent === "502 from its host",
      "the whole of it opens",
    )
  })
})

test("a fourth bot's coin is counted when the stack has no room for it", async () => {
  await mount(<Coins bots={BOTS.slice(0, 4)} />, async () => {
    assert.equal(document.querySelectorAll('[role="img"] svg').length, 2)
    assert.ok(says("+2"))
  })
  await mount(<Coins bots={BOTS.slice(0, 3)} />, async () => {
    assert.equal(document.querySelectorAll('[role="img"] svg').length, 3)
  })
})

test("a phone's header is the menu and the title, with no bot's face and no app search", async () => {
  host({})
  await db.profiles.put(profile("markethub"))
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/market"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => says("Pixel art"), "the place is read")
        assert.equal(document.querySelector("main h1")?.textContent, "Marketplace")
        assert.ok(button("Open the menu"))
        assert.equal(button("Search Hermes"), null)
        assert.equal(document.querySelector('button[aria-label^="Hermes"]'), null)
      },
    )
  } finally {
    await db.profiles.clear()
  }
})

test("a host without the marketplace says so and offers nothing", async () => {
  host({}, [])
  await place("", async () => {
    assert.ok(says("Hermes’s host can’t add from the marketplace yet."))
    assert.equal(document.querySelector('[type="search"]'), null)
  })
})

test("a value the host says nothing about is read as secret and needed", () => {
  const item = marketItem({ ...SERVER, needs: [{ name: "X", default: "leak" }] })
  assert.deepEqual(item?.needs, [{ name: "X", label: "X", secret: true }])
  assert.equal(marketItem({ ...SERVER, kind: "theme" }), undefined)
})

test("a sign-in comes back to the bot and server it was started for, and nowhere else", async () => {
  const at = host({})
  const one = profile("signin")
  await db.profiles.put(one)
  try {
    const open = await startSignIn(one, "p1", "notion", "https://app.example")
    assert.equal(open, "https://notion.example/authorize?state=s1")
    const back = "https://app.example/mcp/callback/notion?code=c&state=s1"
    assert.deepEqual(returnOf(back), { name: "notion", state: "s1" })
    assert.equal(handedOver(handoffFor(back)), back)
    assert.equal(handedOver("gots://share?url=x"), undefined)

    const stranger = await deliverSignIn(back.replace("state=s1", "state=s2"))
    assert.equal(stranger.kind, "unclaimed")
    const other = await deliverSignIn(back.replace("/notion?", "/linear?"))
    assert.equal(other.kind, "refused")
    assert.deepEqual(at.of("/mcp/notion/access/callback"), [], "neither reached the host")

    assert.deepEqual(await deliverSignIn(back), { kind: "landed", profileId: "p1", name: "notion" })
    assert.deepEqual(at.of("/mcp/notion/access/callback"), [{ url: back }])
    assert.equal((await deliverSignIn(back)).kind, "unclaimed", "a code is spent once")
  } finally {
    await db.profiles.clear()
  }
})

const CANVAS_HOST = ["market", "market_skills", "market_canvases"]

test("a canvas's page shows its screenshots, each asked of the host in the app's theme", async () => {
  const at = host({}, CANVAS_HOST)
  const make = URL.createObjectURL
  URL.createObjectURL = (() => "blob:screen") as typeof URL.createObjectURL
  try {
    for (const theme of ["light", "dark"] as const) {
      // These are two different installations. Let the previous hub release its shared profile query.
      await settle()
      const before = at.of("/market/screen").length
      await place(
        `item?id=${encodeURIComponent(CANVAS.id)}`,
        async () => {
          await until(
            () => document.querySelectorAll('img[alt^="Pocket, screenshot"]').length === 2,
            "both screenshots are drawn",
          )
          const asked = at.of("/market/screen").slice(before)
          assert.deepEqual(
            asked.map((one) => [one.id, one.n, one.theme]),
            [
              [CANVAS.id, "1", theme],
              [CANVAS.id, "2", theme],
            ],
          )
        },
        [BOT],
        theme,
      )
    }
  } finally {
    URL.createObjectURL = make
  }
})

test("a Gallery canvas is added like any listing, for the bot the app names", async () => {
  const at = host({}, CANVAS_HOST)
  await place("", async () => {
    await click(button("Add Pocket"))
    assert.deepEqual(at.of("/market/add"), [
      { id: CANVAS.id, values: {}, anyway: false, profile_id: "p1" },
    ])
    await ended(() => !button("Add Pocket") && !button("Adding Pocket"), "the add lands")
    await until(() => says("It runs locked down until you trust it."), "it says it is locked down")
  })
  await place(`item?id=${encodeURIComponent(CANVAS.id)}`, async () => {
    await until(() => says("Installed on"), "its page lists the bot that has it")
    assert.equal(button("Remove from Hermes"), null, "a canvas is deleted from Canvas, not here")
    assert.equal(document.querySelector('[role="switch"]'), null, "a canvas has no switch")
  })
})

test("Canvases has its own pill and a canvas file is imported to the bot from it", async () => {
  const at = host({}, CANVAS_HOST)
  await place("?tab=canvases", async () => {
    const pills = [...document.querySelectorAll('[role="tab"]')].map((one) => one.textContent)
    assert.deepEqual(pills, ["All", "Skills", "Canvases"])
    const importer = () =>
      [...document.querySelectorAll("button")].find((b) =>
        b.textContent?.startsWith("Import a canvas file"),
      ) ?? null
    await until(() => Boolean(importer()), "a file no store lists comes in here")
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')
    assert.ok(input, "the file picker is on the page")
    const file = new File([JSON.stringify({ format: 1, page: {} })], "pocket.json", {
      type: "application/json",
    })
    await click(importer())
    await act(async () => {
      Object.defineProperty(input, "files", { value: [file], configurable: true })
      input.dispatchEvent(new Event("change", { bubbles: true }))
    })
    await until(() => at.of("/canvases/import").length === 1, "the file is sent")
    assert.deepEqual(at.of("/canvases/import")[0], {
      profile_id: "p1",
      package: { format: 1, page: {} },
    })
    await until(() => says("Imported. It runs locked down"), "it says it came in")
  })
})

test("a host that can't hold canvases shows no Canvases pill", async () => {
  host({})
  await place("", async () => {
    const pills = [...document.querySelectorAll('[role="tab"]')].map((one) => one.textContent)
    assert.ok(!pills.includes("Canvases"))
    assert.ok(!says("Import a canvas file"))
  })
})

test("Canvas jobs parse only actual nonnegative bytes and supported stages", () => {
  const [job] = marketJobs([
    {
      id: CANVAS.id,
      state: "adding",
      download: {
        phase: "downloading",
        title: "Pocket",
        total: 4096,
        received: 1024,
      },
    },
  ])
  assert.equal(job.download?.received, 1024)
  assert.equal(job.download?.total, 4096)
  assert.equal(
    marketJobs([
      {
        id: CANVAS.id,
        state: "adding",
        download: { phase: "downloading", total: -1, received: 3 },
      },
    ])[0].download?.received,
    undefined,
  )
  assert.equal(marketJobs([{ id: CANVAS.id, state: "adding" }])[0].download, undefined)
})

test("Downloads reopens running host jobs and retries only the failed bot", async () => {
  const progress = {
    phase: "downloading",
    title: "Pocket",
    total: 8 * 1024 * 1024,
    received: 2 * 1024 * 1024,
  }
  const ends = { [CANVAS.id]: { state: "adding", download: progress } }
  const at = host(ends, CANVAS_HOST)
  at.giveJob({ id: CANVAS.id, state: "adding", download: progress })
  at.giveJob({ id: CANVAS.id, state: "failed", reason: "Connection lost" }, "p2")
  await place(
    "downloads",
    async () => {
      await until(() => says("25%") && says("Connection lost"), "the host's jobs are shown")
      assert.equal(
        document.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow"),
        "25",
      )
      assert.ok(says("2 MB / 8 MB"))
      assert.ok(says("Hermes") && says("Scout"))
      await click(button("Retry Pocket for Scout"))
      assert.deepEqual(at.of("/market/add"), [
        { id: CANVAS.id, values: {}, anyway: false, profile_id: "p2" },
      ])
      await until(
        () =>
          document.querySelector('ul[aria-label="Downloading"]')?.children.length === 2 &&
          !button("Retry Pocket for Scout"),
        "retry is tracked",
      )
    },
    [BOT, SCOUT],
  )
})

test("Downloads button advertises running Canvas jobs without counting skills", async () => {
  const at = host({}, CANVAS_HOST)
  at.giveJob({ id: CANVAS.id, state: "adding" })
  at.giveJob({ id: SKILL.id, state: "adding" })
  await place("?tab=canvases", async () => {
    await until(() => Boolean(button("Downloads, 1 active")), "one Canvas job is in the indicator")
    assert.ok(!button("Downloads, 2 active"))
  })
})

test("the actual Marketplace opens Downloads, follows bytes and sees the host finish", async () => {
  const end: Record<string, Raw> = {
    [CANVAS.id]: {
      state: "adding",
      download: { phase: "downloading", title: "Pocket", total: 4096, received: 1024 },
    },
  }
  const at = host(end, CANVAS_HOST)
  at.giveJob({ id: CANVAS.id, ...end[CANVAS.id] })
  await db.profiles.put(profile("marketdownloadhub"))
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/market"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(button("Downloads, 1 active")), "the host job reaches the dock")
        await click(button("Downloads, 1 active"))
        await until(
          () => document.querySelector("main h1")?.textContent === "Downloads",
          "real nested route",
        )
        await until(() => says("25%"), "live byte progress")
        end[CANVAS.id] = {
          state: "adding",
          download: { phase: "downloading", title: "Pocket", total: 4096, received: 3072 },
        }
        await ended(() => says("75%"), "progress advances from jobs")
        end[CANVAS.id] = { state: "added" }
        await ended(
          () => says("Recently installed") && !document.querySelector('[role="progressbar"]'),
          "the host completes",
        )
        assert.equal(at.of("/market/add").length, 0, "opening Downloads issues no installs")
      },
    )
  } finally {
    await db.profiles.clear()
  }
})

test("older inventory cannot erase a newer jobs response; pending starts cannot be replayed", () => {
  const key = marketKey({ baseUrl: "https://fixture.invalid", apiKey: "one" })
  assert.notEqual(key, marketKey({ baseUrl: "https://fixture.invalid", apiKey: "two" }))
  const [active] = marketJobs([{ id: CANVAS.id, state: "adding", download: { phase: "checking" } }])
  const [failed] = marketJobs([{ id: CANVAS.id, state: "failed" }])
  const held = {
    ...marketHeld(key),
    jobsAt: 2,
    starting: [active.id],
    added: { items: [], jobs: [active] },
  }
  assert.deepEqual(marketSnapshot(held, 1, [], []).added?.jobs, [active])
  assert.deepEqual(marketSnapshot(held, 3, [failed]).added?.jobs, [active])
  assert.deepEqual(marketSnapshot({ ...held, starting: [] }, 3, [failed]).added?.jobs, [failed])
})

test("a lost Canvas start response reconciles with the host without reporting failure or starting it again", async () => {
  const at = host({}, CANVAS_HOST)
  at.giveJob({ id: CANVAS.id, state: "failed", reason: "Offline" })
  const served = globalThis.fetch
  let release!: () => void
  const pause = new Promise<void>((go) => {
    release = go
  })
  globalThis.fetch = async (input, init) => {
    const response = await served(input, init)
    if (String(input).endsWith("/market/add")) {
      await pause
      throw new TypeError("Lost start response")
    }
    return response
  }
  await place("downloads", async () => {
    await until(() => Boolean(button("Retry Pocket for Hermes")), "initial failure")
    const retry = button("Retry Pocket for Hermes")!
    await act(async () => {
      retry.click()
      retry.click()
    })
    await until(() => says("Preparing"), "the slow start stays reserved")
    assert.equal(at.of("/market/add").length, 1)
    await act(async () => release())
    await until(() => says("Installing…"), "the host confirms the older plugin's active job")
    assert.ok(!says("Lost start response"))
    assert.ok(!document.querySelector('[role="progressbar"]'), "no made-up percentage")
    assert.ok(!button("Retry Pocket for Hermes"))
  })
})

test("Lineup's Marketplace opens Downloads for all bots and retries only the owner", async () => {
  const at = host({}, CANVAS_HOST)
  at.giveJob({ id: CANVAS.id, state: "failed", reason: "Offline" }, "p2")
  at.giveJob({
    id: "canvas:roam",
    state: "adding",
    download: { phase: "downloading", title: "Roam", total: 100, received: 42 },
  })
  await db.profiles.bulkPut([
    profile("downloadslineup"),
    profile("downloadslineup-p2", "p2", "Scout"),
  ])
  setLayout("lineup")
  try {
    await mount(
      <MemoryRouter initialEntries={["/all/market?tab=canvases"]}>
        <Routes>
          <Route path="/all/*" element={<LineupScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(button("Downloads, 1 active")), "Lineup's Downloads action")
        await click(button("Downloads, 1 active"))
        await until(
          () => says("42%") && Boolean(button("Retry Pocket for Scout")),
          "one feed, two owners",
        )
        await click(button("Retry Pocket for Scout"))
        assert.deepEqual(at.of("/market/add"), [
          { id: CANVAS.id, values: {}, anyway: false, profile_id: "p2" },
        ])
      },
    )
  } finally {
    setLayout("spotlight")
    await db.profiles.clear()
  }
})
