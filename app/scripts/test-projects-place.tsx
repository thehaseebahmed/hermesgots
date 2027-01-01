/**
 * Projects with a real bot: the server's projects as a gallery that says which need you, and one
 * project's board from its sessions, their pull requests and the issues ready for the bot. Merge
 * stays out of the app, and the … menu writes to the host.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { setLayout } from "@/lib/layout-choice"
import { db, type Conversation, type Profile } from "@/lib/db"
import { monthYearOf } from "@/lib/project-board"
import { BotHubScreen } from "@/screens/bot-hub"
import { absent, click, find, leave, mount, settle } from "./component-kit"

// One bot at a time is what these screens show; Lineup, the default, has tests of its own.
setLayout("spotlight")

const T = Date.now()
/** The stamp each session card shows for its `T - 60_000` update, whatever month the run is in. */
const UPDATED = `Updated ${monthYearOf(T - 60_000)}`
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
const session = (id: string, title: string, over: Partial<Conversation> = {}): Conversation => ({
  id,
  profileId: "p1",
  hermesSessionId: `s-${id}`,
  title,
  projectId: "gots",
  createdAt: T - 3_600_000,
  updatedAt: T - 60_000,
  changedAt: T - 60_000,
  ...over,
})

const PROJECTS = [
  {
    id: "gots",
    name: "Gots",
    description: "The app over my agents",
    created_at: (T - 86_400_000 * 30) / 1000,
    status: "ready",
    folders: [{ path: "/w/hermesgots", git: true, repo: "gotsfather/hermesgots", branch: "main" }],
  },
  {
    id: "pending:garden",
    name: "Smart garden",
    created_at: T / 1000,
    status: "cloning",
    folders: [
      { path: "/w/a", git: true, repo: "gotsfather/smart-garden", status: "cloning" },
      { path: "/w/b", git: true, repo: "gotsfather/garden-sensors", status: "queued" },
    ],
  },
]

const main = () => find("main")?.textContent ?? ""
const button = (words: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === words) ?? null

/** A host with projects, one session whose pull request is ready, and one issue ready for Hermes. */
function host(
  features: string[],
  wrote: { url: string; body: unknown }[],
  down = false,
  projects: unknown[] = PROJECTS,
) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const path = url.slice(url.indexOf("/api/plugins/gots") + "/api/plugins/gots".length)
    if (init?.method === "POST" || init?.body) {
      wrote.push({ url: path, body: JSON.parse(String(init?.body ?? "{}")) })
      return new Response(JSON.stringify({ ok: true }))
    }
    if (path === "/info") return new Response(JSON.stringify({ features }))
    if (path === "/projects")
      return down ? new Response("", { status: 502 }) : new Response(JSON.stringify({ projects }))
    if (path === "/runs/live")
      return new Response(JSON.stringify({ sessions: { "s-run": "running" } }))
    if (path.startsWith("/prs?"))
      return new Response(
        JSON.stringify({
          prs: {
            "s-ready": [
              {
                repo: "gotsfather/hermesgots",
                number: 212,
                title: "Roster on tablet",
                state: "open",
                checks: "success",
                url: "https://github.com/thehaseebahmed/hermesgots/pull/212",
              },
            ],
          },
        }),
      )
    if (path === "/sessions/s-ready/todos")
      return new Response(JSON.stringify({ progress: { done: 1, total: 3 } }))
    if (path === "/sessions/s-run/todos") return new Response(JSON.stringify({}))
    if (path === "/projects/gots/tasks")
      return new Response(
        JSON.stringify({
          ready: [{ repo: "gotsfather/hermesgots", number: 231, title: "Dark mode for Canvas" }],
          blocked: [],
        }),
      )
    if (path === "/projects/gots/library")
      return new Response(
        JSON.stringify({
          folders: [
            {
              name: "roster-tablet",
              files: [
                { name: "roster-open.png", path: "/l/roster-open.png", at: T - 1000 },
                { name: "plan.md", path: "/l/plan.md", at: T - 2000 },
              ],
            },
          ],
        }),
      )
    return new Promise(() => undefined)
  }) as typeof fetch
}

const ALL = ["projects", "prs_batch", "project_tasks", "library", "project_usage", "project_repos", "github"]

/** Projects at an address with this host and these sessions; the host and rows go when it ends. */
async function onProjects(
  at: string,
  {
    features = ALL,
    sessions = [],
    projects = PROJECTS,
    profiles,
    down = false,
  }: {
    features?: string[]
    sessions?: Conversation[]
    projects?: unknown[]
    profiles?: Profile[]
    down?: boolean
  },
  run: (wrote: { url: string; body: unknown }[]) => Promise<void>,
) {
  const wrote: { url: string; body: unknown }[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = host(features, wrote, down, projects)
  try {
    await db.profiles.bulkPut(profiles ?? [profile(at.replaceAll("/", "-"))])
    await db.conversations.bulkPut(sessions)
    await mount(
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await settle()
        await run(wrote)
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
}

test("the gallery says which project needs you, and a cloning one says how far along it is", async () => {
  await onProjects(
    "/bot/p1/projects",
    { sessions: [session("ready", "Roster on tablet"), session("run", "Smoother drawer")] },
    async (wrote) => {
      assert.match(main(), /1 project needs you, 1 session working/)
      assert.doesNotMatch(
        find("main h1")?.parentElement?.textContent ?? "",
        / · On /,
        "the subtitle names no host",
      )
      const gots = find('button[aria-label="Gots: needs you"]')
      assert.ok(gots, "Gots's card wears what it needs")
      assert.match(gots?.textContent ?? "", /1 needs you1 working/)
      assert.match(gots?.textContent ?? "", /Latest: Roster on tablet · #212 checks passed/)
      const garden = find('button[aria-label="Smart garden: cloning"]')
      assert.match(garden?.textContent ?? "", /Cloning 1 of 2 repositories/)
      assert.ok(button("New project"), "New project is at hand")
      await click(find('button[aria-label="Stop making Smart garden"]'))
      await settle()
      assert.deepEqual(wrote.at(-1), { url: "/projects/pending%3Agarden/remove", body: {} })
    },
  )
})

test("gallery cards reserve the same three rows for every project state", async () => {
  const quiet = { ...PROJECTS[0], status: "ready", folders: [] }
  await onProjects(
    "/bot/p1/projects",
    {
      projects: [
        PROJECTS[0],
        PROJECTS[1],
        { ...quiet, id: "quiet", name: "Quiet with a description" },
        { ...quiet, id: "empty", name: "Empty", description: null },
        { ...quiet, id: "active", name: "Active without a description", description: null },
      ],
      sessions: [
        session("ready", "Roster on tablet"),
        session("run", "Smoother drawer", { projectId: "active" }),
      ],
    },
    async () => {
      const cards = [...document.querySelectorAll("[data-project-card]")]
      assert.equal(cards.length, 5)
      for (const tile of cards) {
        assert.match(tile.getAttribute("class") ?? "", /h-\[176px\]/)
        assert.ok(tile.classList.contains("w-full"))
        assert.ok(tile.classList.contains("rounded-3xl"))
      }
      for (const card of cards) {
        assert.equal(card.children.length, 3, "every state has a header, activity and footer slot")
        assert.match(card.getAttribute("class") ?? "", /grid-rows-\[52px_48px_36px\]/)
        assert.ok(card.querySelector("[data-project-activity]"))
        assert.ok(card.classList.contains("pb-2"), "reduce the fixed bottom padding")
        assert.ok(
          card.querySelector("[data-project-footer]")?.classList.contains("justify-center"),
          "center the single-line footer in its reserved slot",
        )
      }
      const empty = find('button[aria-label="Empty: quiet"]')!
      assert.equal(
        empty.querySelector("[data-project-activity]")?.textContent?.trim(),
        "No active work",
      )
      assert.ok(
        find('button[aria-label="Active without a description: working"]')?.textContent?.includes(
          "1 working",
        ),
      )
      assert.match(
        find('button[aria-label="Quiet with a description: quiet"]')?.textContent ?? "",
        /The app over my agents/,
      )
      assert.match(
        find('button[aria-label="Smart garden: cloning"]')?.textContent ?? "",
        /Cloning 1 of 2 repositories/,
      )
    },
  )
})

test("a project's board: a pull request to look at, what runs, an issue ready, and the … menu", async () => {
  await onProjects(
    "/bot/p1/projects",
    {
      sessions: [
        session("ready", "Roster on tablet", {
          task: {
            number: 212,
            labels: ["app", "bug", "docs", "extra"],
            label_colors: { "app": "1d76db", bug: "d73a4a" },
          },
        }),
        session("run", "Smoother drawer"),
      ],
    },
    async (wrote) => {
      await click(find('button[aria-label="Gots: needs you"]'))
      await settle()
      await settle()
      const needs = find('section[aria-label="Needs you"]')?.textContent ?? ""
      assert.match(needs, /#212Roster on tablet/)
      assert.match(needs, /appbugdocs\+1 label1\/3/)
      assert.ok(
        find('[data-label-color="#1d76db"]'),
        "the label colour from the task record reaches the card dot",
      )
      assert.ok(find('[data-label-color="#d73a4a"]'))
      assert.match(needs, /Updated /)
      assert.ok(needs.includes(UPDATED), `the card says ${UPDATED}`)
      assert.ok(
        find('button[aria-label="Pull requests: Roster on tablet"]'),
        "the card's PR icon replaces the old action pill",
      )
      assert.equal(find('button[aria-label^="Open on GitHub"]'), null)
      assert.doesNotMatch(needs, /\bMerge\b/)
      assert.doesNotMatch(needs, /ready to merge/i)
      assert.ok(
        (find('section[aria-label="Working"]')?.textContent ?? "").includes(
          `SessionSmoother drawer${UPDATED}`,
        ),
        `the working row says ${UPDATED}`,
      )
      assert.match(
        find('section[aria-label="To do"]')?.textContent ?? "",
        /#231Dark mode for Canvas/,
      )
      assert.match(main(), /Made lately/)
      assert.ok(button("All 2 files"))
      absent('input[aria-label^="Ask Hermes"]', "no box until a session can start here")

      await click(find('button[aria-label="Project options"]'))
      await click(find('[role="menuitem"][aria-label="Pin"]') ?? button("Pin"))
      await settle()
      assert.deepEqual(wrote.at(-1), { url: "/projects/gots", body: { pinned: true } })

      await click(button("Smoother drawer"))
      await settle()
      assert.ok(find('button[aria-label="Back to Projects"]'), "the session opens as a thread")
      await click(find('button[aria-label="Back to Projects"]'))
      await leave()
      assert.ok(find('section[aria-label="Needs you"]'), "and Back is the board again")
    },
  )
})

test("the ready issues lane draws when the host advertises project_tasks", async () => {
  await onProjects(
    "/bot/p1/projects/gots",
    {
      features: ALL,
      sessions: [session("ready", "Roster on tablet")],
    },
    async () => {
      assert.match(
        find('section[aria-label="To do"]')?.textContent ?? "",
        /#231Dark mode for Canvas/,
        "the project's ready issues draw in the To do lane",
      )
    },
  )
})

test("a project's board draws no Merge even where the host offers session_merge", async () => {
  await onProjects(
    "/bot/p1/projects/gots",
    { sessions: [session("ready", "Roster on tablet")], features: [...ALL, "session_merge"] },
    async (wrote) => {
      const needs = find('section[aria-label="Needs you"]')?.textContent ?? ""
      assert.ok(needs.includes(`Roster on tablet1/3${UPDATED}`), `the card says ${UPDATED}`)
      assert.doesNotMatch(main(), /\bMerge\b/, "no Merge act anywhere on the board")
      assert.equal(
        [...document.querySelectorAll("button")].filter((b) => b.textContent?.includes("Merge")).length,
        0,
      )
      assert.equal(wrote.filter((w) => w.url.endsWith("/merge")).length, 0)
    },
  )
})

test("a board opened by its address while the projects can't be read says so, with a way back", async () => {
  await onProjects("/bot/p1/projects/gots", { down: true }, async () => {
    await settle()
    assert.ok(find('button[aria-label="Back to Main chat"]'), "the way back")
    assert.match(main(), /Couldn’t reach/)
    assert.ok(button("Try again"), "and Try again")
  })
})

/** Hermes and Scout on one host: two profiles on the same server, as a shared-projects host has. */
const sharedProfiles = (host = "shared"): Profile[] => [
  {
    ...profile(host),
    id: "p1",
    name: "Hermes",
    hermesProfile: "default",
    baseUrl: `https://${host}.invalid/v1`,
  },
  {
    ...profile(host),
    id: "p2",
    name: "Scout",
    hermesProfile: "scout",
    botId: "p2",
    baseUrl: `https://${host}.invalid/p/scout/v1`,
  },
]

test("project cards name the agents attached when the host shares projects", async () => {
  const projects = [
    { ...PROJECTS[0], agents: ["default", "scout"] },
    { ...PROJECTS[1], agents: ["default"] },
  ]
  await onProjects(
    "/bot/p1/projects",
    {
      features: [...ALL.filter((f) => f !== "github"), "project_agents"],
      sessions: [session("ready", "Roster on tablet")],
      projects,
      profiles: sharedProfiles("shared"),
    },
    async () => {
      const shared = find('button[aria-label="Gots: needs you, agents: Hermes, Scout"]')
      assert.ok(shared, "the shared project's card names both agents")
      const coins = shared?.querySelector("[data-project-agent-coins]")
      assert.equal(coins?.getAttribute("title"), "Hermes, Scout")
      assert.ok(coins?.closest("[data-project-footer]"), "bot faces sit at the right of the footer")
      assert.equal(coins?.children.length, 2, "draw the actual two attached profiles")
      assert.match(
        shared?.querySelector("[data-project-age]")?.textContent?.trim() ?? "",
        /^· (?:now|[0-9]+m ago)$/,
      )
      const descriptionId = shared?.getAttribute("aria-describedby")
      assert.ok(descriptionId, "latest news is the accessible description")
      const description = document.getElementById(descriptionId)
      assert.match(description?.textContent ?? "", /^Latest:/)
      assert.doesNotMatch(
        description?.textContent ?? "",
        /Hermes, Scout/,
        "the agents already named by the accessible label are not announced twice",
      )
      assert.match(description?.textContent ?? "", /(?:just now|[0-9]+ minutes? ago)/)
      assert.doesNotMatch(
        shared?.textContent ?? "",
        /Hermes, Scout/,
        "the roster names are not a second line",
      )
      const solo = find('button[aria-label="Smart garden: cloning"]')
      assert.ok(solo, "a solo project keeps its plain label")
      assert.doesNotMatch(solo?.textContent ?? "", /Hermes|Scout/)
      assert.doesNotMatch(main(), /see these too/, "no host-wide sharing line")
      await click(button("New project"))
      await settle()
      assert.doesNotMatch(document.body.textContent ?? "", /will see it too/)
    },
  )
})

test("a host without shared projects keeps the host-wide sharing line", async () => {
  await onProjects(
    "/bot/p1/projects",
    { sessions: [session("ready", "Roster on tablet")], profiles: sharedProfiles("legacy") },
    async () => {
      assert.match(main(), /Scout sees these too/)
      assert.ok(find('button[aria-label="Gots: needs you"]'), "the card names no agents")
    },
  )
})

test("a shared project's board names the agents it belongs to", async () => {
  await onProjects(
    "/bot/p1/projects/gots",
    {
      features: [...ALL, "project_agents"],
      sessions: [session("ready", "Roster on tablet")],
      projects: [{ ...PROJECTS[0], agents: ["default", "scout"] }, PROJECTS[1]],
      profiles: sharedProfiles("board"),
    },
    async () => {
      assert.match(main(), /Agents: Hermes, Scout/)
    },
  )
})

test("a shared project's board lists each attached bot's sessions with that bot's coin", async () => {
  await onProjects(
    "/bot/p1/projects/gots",
    {
      features: [...ALL, "project_agents"],
      sessions: [
        session("ready", "Roster on tablet"),
        session("scout-design", "Scout’s design", { profileId: "p2", hermesSessionId: "s-scout" }),
      ],
      projects: [{ ...PROJECTS[0], agents: ["default", "scout"] }, PROJECTS[1]],
      profiles: sharedProfiles("coins"),
    },
    async () => {
      assert.match(main(), /Scout’s design/)
      const scoutCard = find('section[aria-label="Working"]')
      assert.ok(scoutCard, "Scout's resting session is on the board")
      assert.ok(find('[role="img"][aria-label^="Scout"]'), "a session card wears its bot's coin")
      assert.ok(
        find('[role="img"][aria-label^="Hermes"]'),
        "the other bot's session wears its own coin",
      )
    },
  )
})

test("a disabled local bot's session keeps its coin and its local switch", async () => {
  const profiles = sharedProfiles("disabled-scout").map((one) =>
    one.id === "p2" ? { ...one, disabled: true } : one,
  )
  await onProjects(
    "/bot/p1/projects/gots",
    {
      features: [...ALL, "project_agents"],
      sessions: [
        session("ready", "Roster on tablet"),
        session("scout-design", "Scout’s design", { profileId: "p2", hermesSessionId: "s-scout" }),
      ],
      projects: [{ ...PROJECTS[0], agents: ["default", "scout"] }, PROJECTS[1]],
      profiles,
    },
    async () => {
      assert.match(main(), /Scout’s design/)
      assert.ok(
        find('[role="img"][aria-label^="Scout"]'),
        "the disabled local bot's session wears its coin",
      )
      await click(find('button[aria-label="Project bots: Hermes, Scout"]'))
      await settle()
      assert.equal(
        find('[role="switch"][aria-label="Include Scout"]')?.getAttribute("aria-checked"),
        "true",
      )
      assert.doesNotMatch(
        document.body.textContent ?? "",
        /not paired on this device/,
        "a locally disabled bot is still a local bot",
      )
    },
  )
})

test("a project's bots are added and removed from its sheet", async () => {
  await onProjects(
    "/bot/p1/projects/gots",
    {
      features: [...ALL, "project_agents"],
      projects: [{ ...PROJECTS[0], agents: ["default"] }, PROJECTS[1]],
      profiles: sharedProfiles("add-bots"),
    },
    async (wrote) => {
      await click(find('button[aria-label="Project options"]'))
      await click(find('[role="menuitem"][aria-label="Bots"]') ?? button("Bots"))
      await settle()
      assert.ok(find('[role="dialog"][aria-label="Bots on this project"]'), "the bots sheet opens")
      const hermes = find('[role="switch"][aria-label="Include Hermes"]')
      const scout = find('[role="switch"][aria-label="Include Scout"]')
      assert.ok(hermes && scout, "each bot on the host has a switch")
      assert.equal(hermes?.getAttribute("aria-checked"), "true")
      assert.equal(scout?.getAttribute("aria-checked"), "false")
      await click(hermes!)
      await settle()
      assert.equal(
        hermes?.getAttribute("aria-checked"),
        "true",
        "the last attached bot cannot be removed",
      )
      await click(scout!)
      await settle()
      await click(button("Save"))
      await settle()
      await settle()
      assert.deepEqual(wrote.at(-1), {
        url: "/projects/gots/agents",
        body: { agents: ["default", "scout"] },
      })
    },
  )
})

test("a project's bots are removed from its sheet, keeping at least one", async () => {
  await onProjects(
    "/bot/p1/projects/gots",
    {
      features: [...ALL, "project_agents"],
      projects: [{ ...PROJECTS[0], agents: ["default", "scout"] }, PROJECTS[1]],
      profiles: sharedProfiles("remove-bots"),
    },
    async (wrote) => {
      await click(find('button[aria-label="Project options"]'))
      await click(find('[role="menuitem"][aria-label="Bots"]') ?? button("Bots"))
      await settle()
      const hermes = find('[role="switch"][aria-label="Include Hermes"]')
      const scout = find('[role="switch"][aria-label="Include Scout"]')
      assert.equal(hermes?.getAttribute("aria-checked"), "true")
      assert.equal(scout?.getAttribute("aria-checked"), "true")
      await click(scout!)
      await settle()
      assert.equal(scout?.getAttribute("aria-checked"), "false")
      await click(hermes!)
      await settle()
      assert.equal(
        hermes?.getAttribute("aria-checked"),
        "true",
        "the last remaining bot stays attached and cannot be switched off",
      )
      await click(button("Save"))
      await settle()
      await settle()
      assert.deepEqual(wrote.at(-1), {
        url: "/projects/gots/agents",
        body: { agents: ["default"] },
      })
    },
  )
})
