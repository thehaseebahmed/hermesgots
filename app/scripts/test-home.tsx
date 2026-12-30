/**
 * Home's screen (`routes/home.tsx`): the Rooms and Agents headings, a first visit with every agent
 * collapsed, an agent unfolding into its projects alphabetically and then its chats by recent
 * activity, a folder unfolding into its open sessions, the unread dot standing where the activity
 * would, the expansion kept on this device, and a search that opens the branch it matched in and
 * gives the reader's own arrangement back when it is cleared.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes, useLocation, useParams } from "react-router"

import { HomePage } from "@/routes/home"
import { db } from "@/lib/db"
import { readProjects } from "@/lib/projects"
import { serverConfig } from "@/lib/connection"
import { acknowledgeRead } from "@/lib/read-state"
import { HOME_OPEN_KEY } from "@/lib/home-open"
import { CHATS_SEARCH_FIELD_ID } from "@/components/list-foot"

import {
  atWidth,
  botProfile,
  click,
  find,
  findAll,
  findText,
  json,
  missing,
  mount,
  pressDown,
  projectWire,
  seedChats,
  type,
  until,
  wordsOf,
} from "./component-kit.tsx"

const MAZE = projectWire("p_maze", "Maze")
const HOME = projectWire("p_home", "Smart Home")

const alpha = botProfile("alpha", { id: "bot-alpha", botId: "crumb", name: "Alpha", createdAt: 1 })
const zeta = botProfile("zeta", { id: "bot-zeta", botId: "pixel", name: "Zeta", createdAt: 2 })

const session = (
  id: string,
  owner: string,
  projectId: string,
  title: string,
  at: number,
  patch: Record<string, unknown> = {},
) => ({
  id,
  profileId: owner,
  projectId,
  title,
  titleEdited: true,
  hermesSessionId: `gots-${id}`,
  createdAt: at - 10,
  updatedAt: at,
  ...patch,
})

const screen = () => (
  <MemoryRouter initialEntries={["/"]}>
    <Routes>
      <Route path="/" element={<HomePage />} />
      {/* The room screen a foot's New room opens: the address and the state it was handed. */}
      <Route path="/new-room" element={<RoomProbe />} />
      {/* The project a press opens: the address is what these cases read, not the page's own work. */}
      <Route path="/projects/:profileId/:projectId" element={<ProjectProbe />} />
    </Routes>
  </MemoryRouter>
)

/** The New room screen, drawn by the address and read for the state it was handed. */
function RoomProbe() {
  return <p data-slot="new-room-probe">{JSON.stringify(useLocation().state)}</p>
}

/** A project's page, drawn by its address alone — the assertion a made project is opened by. */
function ProjectProbe() {
  const { profileId, projectId } = useParams()
  return <p data-slot="project-probe">{`${profileId}/${projectId}`}</p>
}

/** One device as these cases need it: two bots, a project or two, chats and one open session. */
async function seed() {
  await seedChats(
    [
      {
        id: "a-old",
        profileId: alpha.id,
        title: "Older chat",
        at: 100,
        messages: [{ content: "Old word", at: 100, role: "assistant" }],
      },
      {
        id: "a-new",
        profileId: alpha.id,
        title: "Newer chat",
        at: 300,
        messages: [{ content: "New word", at: 300, role: "assistant" }],
      },
      {
        id: "z-chat",
        profileId: zeta.id,
        title: "Zeta chat",
        at: 200,
        messages: [{ content: "Zeta word", at: 200, role: "assistant" }],
      },
      { id: "a-main", profileId: alpha.id, title: "Bot Chat", main: true, at: 50 },
    ],
    { bots: [alpha, zeta], active: alpha.id },
  )
  await db.conversations.bulkPut([
    session("s-maze", alpha.id, "p_maze", "Maze work", 500),
    session("s-home", alpha.id, "p_home", "Home work", 400),
    // Closed or archived work is no row of the tree: only open sessions stand under a folder.
    session("s-res", alpha.id, "p_maze", "Resolved work", 600, { resolvedAt: 610 }),
    session("s-dis", alpha.id, "p_maze", "Discarded work", 620, { discardedAt: 630 }),
    session("s-arch", alpha.id, "p_home", "Archived work", 640, { archived: true }),
  ])
  // A chat read before its newest word is news, which is the dot's place at the row's end.
  acknowledgeRead("a-new", 100)
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/projects")) return json({ projects: [MAZE, HOME] })
    return json({})
  }) as typeof fetch
  await readProjects(serverConfig(alpha))
  localStorage.removeItem(HOME_OPEN_KEY)
}

const agents = () => findAll('[data-slot="home-agents"] > li')
const folders = () => findAll('[data-slot="home-folders"] > li')
const threads = () => findAll('[data-slot="home-threads"] > li')
const sessions = () => findAll('[data-slot="home-sessions"] > li')
const agentBody = () => findAll('[data-slot="home-agent-body"]')

test("a first visit draws Rooms and Agents, with every agent collapsed", async () => {
  await seed()
  await mount(screen(), async () => {
    await until(async () => agents().length === 2, "the agents")
    assert.deepEqual(
      agents().map((one) => {
        const name = one.querySelector('a [data-slot="home-agent-counts"]')?.previousSibling
        return wordsOf(name).replace(/New activity$/, "")
      }),
      ["Alpha", "Zeta"],
    )
    assert.equal(agentBody().length, 0)
    assert.equal(folders().length, 0)
    // A Main is no row of Home: the agent's own row is the way into it.
    assert.equal(
      threads().some((one) => wordsOf(one).includes("Bot Chat")),
      false,
    )
  })
})

test("an agent unfolds into its projects alphabetically, then its chats by recent activity", async () => {
  await seed()
  await mount(screen(), async () => {
    await until(async () => agents().length === 2, "the agents")
    assert.equal(
      agents()[0].firstElementChild?.className.includes("bg-muted hover:bg-muted"),
      false,
      "a closed agent's row is unshaded",
    )
    await click(find('button[aria-label="Expand Alpha"]'))
    await until(async () => folders().length > 0, "the folders")
    assert.ok(
      agents()[0].firstElementChild?.className.includes("bg-muted hover:bg-muted"),
      "and an opened one is shaded",
    )
    assert.deepEqual(
      folders().map((one) => wordsOf(one.querySelector("a"))),
      ["Maze", "Smart Home"],
    )
    const names = threads().map((one) => wordsOf(one))
    assert.ok(names[0].includes("Newer chat"), names[0])
    assert.ok(names[1].includes("Older chat"), names[1])
  })
})

test("the unread dot leads an unread chat, and its age still stands at the end", async () => {
  await seed()
  await mount(screen(), async () => {
    await until(async () => agents().length === 2, "the agents")
    await click(find('button[aria-label="Expand Alpha"]'))
    await until(async () => threads().length === 2, "the chats")
    const newer = threads().find((one) => wordsOf(one).includes("Newer chat"))
    const older = threads().find((one) => wordsOf(one).includes("Older chat"))
    assert.ok(
      newer?.querySelector('[data-slot="home-lead"] [data-unread]'),
      "the unread dot leads the row",
    )
    assert.ok(newer?.querySelector('[data-slot="row-when"]'), "and the age still stands at its end")
    assert.equal(
      older?.querySelector('[data-slot="home-lead"] [data-unread]'),
      null,
      "a read row leads with its chat mark",
    )
    assert.ok(older?.querySelector('[data-slot="row-when"]'), "and keeps its age")
    assert.match(
      wordsOf(older?.querySelector('[data-slot="row-when"]')),
      /^<1m$|^\d+[mhd y]$|^\d+y$/,
      "in the tree's short hand",
    )
    assert.ok(
      older?.querySelector('[data-slot="home-lead"] [data-slot="home-idle"]'),
      "a chat at rest leads with the dotted circle",
    )
    assert.equal(
      older?.querySelector('[data-slot="home-lead"] [data-slot="home-pinned"]'),
      null,
      "and no pin where the reader pinned nothing",
    )
    assert.ok(
      older?.querySelector("a")?.className.includes("items-center"),
      "its body centres on the mark's line",
    )
  })
})

test("a pinned row leads with its pin, and a ready session with its pull request's arrow", async () => {
  await seed()
  // A pin on each kind of chat: one read, and one whose news must still lead.
  await db.conversations.bulkUpdate([
    { key: "a-old", changes: { pinned: true, pinnedAt: 1 } },
    { key: "a-new", changes: { pinned: true, pinnedAt: 2 } },
  ])
  await db.conversations.bulkPut([
    session("s-pin", alpha.id, "p_maze", "Pinned work", 450, { pinned: true, pinnedAt: 3 }),
    session("s-wait", alpha.id, "p_maze", "Waiting work", 455, { planPending: true }),
    session("s-ready", alpha.id, "p_maze", "Ready work", 460, {
      prs: [
        {
          repo: "mock-user/maze",
          number: 7,
          title: "Raise the walls",
          state: "open",
          checks: "success",
          url: null,
          at: 470,
        },
      ],
    }),
  ])
  await mount(screen(), async () => {
    await until(async () => agents().length === 2, "the agents")
    await click(find('button[aria-label="Expand Alpha"]'))
    await until(async () => threads().length === 2, "the chats")
    const older = threads().find((one) => wordsOf(one).includes("Older chat"))
    const newer = threads().find((one) => wordsOf(one).includes("Newer chat"))
    assert.ok(
      older?.querySelector('[data-slot="home-lead"] [data-slot="home-pinned"]'),
      "a pinned chat leads with the pin in place of the dotted circle",
    )
    assert.equal(
      older?.querySelector('[data-slot="home-lead"] [data-slot="home-idle"]'),
      null,
      "and the dotted circle gives way to it",
    )
    assert.ok(
      newer?.querySelector('[data-slot="home-lead"] [data-unread]'),
      "a pinned chat with news keeps the dot: pinning hides nothing",
    )
    assert.equal(
      newer?.querySelector('[data-slot="home-lead"] [data-slot="home-pinned"]'),
      null,
      "so the pin waits for the read",
    )

    await click(find('button[aria-label="Expand Maze"]'))
    await until(async () => sessions().length === 4, "the sessions")
    const pinned = sessions().find((one) => wordsOf(one).includes("Pinned work"))
    const waiting = sessions().find((one) => wordsOf(one).includes("Waiting work"))
    const ready = sessions().find((one) => wordsOf(one).includes("Ready work"))
    const quiet = sessions().find((one) => wordsOf(one).includes("Maze work"))
    assert.ok(
      pinned?.querySelector('[data-slot="home-lead"] [data-slot="home-pinned"]'),
      "a pinned session leads with the pin",
    )
    assert.ok(
      waiting?.querySelector('[data-slot="home-lead"] [data-slot="home-waiting"]'),
      "a session a plan waits on leads with the alert",
    )
    assert.ok(
      ready?.querySelector('[data-slot="home-lead"] [data-slot="home-ready"]'),
      "and a ready one with its pull request's arrow",
    )
    assert.equal(
      ready?.querySelector('[data-slot="home-lead"] [data-slot="home-idle"]'),
      null,
      "in place of the dotted circle",
    )
    assert.ok(
      quiet?.querySelector('[data-slot="home-lead"] [data-slot="home-idle"]'),
      "while a session at rest keeps the dotted circle",
    )
  })
})

test("a chat leads with what it is doing: the loader while it runs, the alert while it waits", async () => {
  await seed()
  // The bot's answer in the newer chat is still arriving; the older chat's last answer asks for an
  // approval, so it waits. Both are the row's own state, not news, and a wait outranks a run.
  await db.messages.update("a-new-0", { status: "streaming" })
  await db.messages.put({
    id: "a-old-0",
    conversationId: "a-old",
    role: "assistant",
    content: "Run the suite?",
    status: "done",
    createdAt: 400,
    approval: { resolved: false, command: "pnpm test" },
  })
  await mount(screen(), async () => {
    await until(async () => agents().length === 2, "the agents")
    await click(find('button[aria-label="Expand Alpha"]'))
    await until(async () => threads().length === 2, "the chats")
    const [first, second] = threads()
    assert.ok(wordsOf(first).includes("Older chat"), `the waiting chat leads (${wordsOf(first)})`)
    assert.ok(
      first.querySelector('[data-slot="home-lead"] [data-slot="home-waiting"]'),
      "with the alert, since a question outranks a run",
    )
    assert.ok(wordsOf(second).includes("Newer chat"), "and the running one follows it")
    assert.ok(
      second.querySelector('[data-slot="home-lead"] [data-slot="spinner"]'),
      "with the loader",
    )
    assert.equal(
      second.querySelector('[data-slot="home-lead"] [data-slot="home-idle"]'),
      null,
      "in place of the dotted circle",
    )
  })
})

test("an agent's row reads how much work stands under it", async () => {
  await seed()
  await mount(screen(), async () => {
    await until(async () => agents().length === 2, "the agents")
    assert.equal(
      wordsOf(agents()[0].querySelector('[data-slot="home-agent-counts"]')),
      "2 Projects, 2 Threads",
      "Alpha's projects and chats, counted",
    )
    assert.equal(
      wordsOf(agents()[1].querySelector('[data-slot="home-agent-counts"]')),
      "2 Projects, 1 Thread",
      "and Zeta's, each word with its own number",
    )
    assert.equal(
      wordsOf(agents()[0].querySelector('[data-slot="home-unread-count"]')),
      "1 unread",
      "Alpha's one unread chat, counted before its fold",
    )
    assert.equal(
      agents()[1].querySelector('[data-slot="home-unread-count"]'),
      null,
      "and no count on an agent with nothing unread",
    )
  })
})

test("a folder and its agent count the sessions this device has not read", async () => {
  await seed()
  // Maze work has moved since this device read it, so the folder and its agent both know.
  acknowledgeRead("s-maze", 100)
  await mount(screen(), async () => {
    await until(async () => agents().length === 2, "the agents")
    await click(find('button[aria-label="Expand Alpha"]'))
    await until(async () => folders().length > 0, "the folders")
    const maze = folders().find((one) => wordsOf(one).includes("Maze"))
    assert.equal(
      wordsOf(maze?.querySelector('[data-slot="home-unread-count"]')),
      "1 unread",
      "the folder counts its unread session",
    )
    assert.equal(
      wordsOf(agents()[0].querySelector('[data-slot="home-unread-count"]')),
      "2 unread",
      "and the agent counts its chat and its session",
    )
  })
})

test("a folder opens its project and unfolds only its open sessions", async () => {
  await seed()
  await mount(screen(), async () => {
    await until(async () => agents().length === 2, "the agents")
    await click(find('button[aria-label="Expand Alpha"]'))
    await until(async () => folders().length > 0, "the folders")
    const maze = folders().find((one) => wordsOf(one).includes("Maze"))
    assert.equal(maze?.querySelector("a")?.getAttribute("href"), "/projects/bot-alpha/p_maze")
    await click(find('button[aria-label="Expand Maze"]'))
    await until(async () => sessions().length === 1, "the sessions")
    assert.ok(wordsOf(sessions()[0]).includes("Maze work"), wordsOf(sessions()[0]))
    assert.equal(sessions()[0].querySelector("a")?.getAttribute("href"), "/c/s-maze")
  })
})

test("the expansion is kept on this device for the next visit", async () => {
  await seed()
  await mount(screen(), async () => {
    await until(async () => agents().length === 2, "the agents")
    await click(find('button[aria-label="Expand Alpha"]'))
    await until(async () => folders().length > 0, "the folders")
  })
  const kept = JSON.parse(localStorage.getItem(HOME_OPEN_KEY) ?? "{}")
  assert.deepEqual(kept.agents, ["bot-alpha"])
  await mount(screen(), async () => {
    await until(async () => agentBody().length === 1, "the agent left open")
    assert.ok(find('[data-slot="home-folders"]'), "its projects are open too")
  })
})

test("a search opens the branch it matched in and gives the arrangement back", async () => {
  await seed()
  await atWidth(1440, async () => {
    await mount(screen(), async () => {
      await until(async () => agents().length === 2, "the agents")
      await click(find('button[aria-label="Expand Alpha"]'))
      await until(async () => folders().length > 0, "the folders")
      await click(find('button[aria-label="Expand Maze"]'))
      await until(async () => sessions().length === 1, "the sessions")

      await type(find(`#${CHATS_SEARCH_FIELD_ID}`), "maze")
      await until(async () => agents().length === 1, "the one agent")
      assert.deepEqual(
        folders().map((one) => wordsOf(one.querySelector("a"))),
        ["Maze"],
      )
      assert.equal(threads().length, 0)

      await type(find(`#${CHATS_SEARCH_FIELD_ID}`), "")
      await until(async () => agents().length === 2, "the whole tree")
      assert.ok(agentBody().length === 1, "Alpha is open again")
      assert.ok(find('[data-slot="home-sessions"]'), "Maze is open again")
    })
  })
})

/** The tree with Alpha unfolded, which is where every selection case starts. */
async function unfold() {
  await until(async () => agents().length === 2, "the agents")
  await click(find('button[aria-label="Expand Alpha"]'))
  await until(async () => threads().length === 2, "the chats")
}

const counting = () => wordsOf(find('[data-slot="selection-count"]'))
const rowOf = (text: string) => threads().find((one) => wordsOf(one).includes(text))
const pickOf = (text: string) => rowOf(text)?.querySelector("[data-slot=row-pick]")
const off = (verb: string) => {
  const button = find(`[data-slot="select-${verb}"]`)
  assert.ok(button, `the bar draws ${verb}`)
  return button.hasAttribute("disabled") || button.getAttribute("aria-disabled") === "true"
}

test("a held finger on a row starts a selection, and the bar takes the foot's place", async () => {
  await seed()
  await mount(screen(), async () => {
    await unfold()
    await pressDown(rowOf("Newer chat")?.querySelector("a"))
    await until(async () => Boolean(find('[data-slot="selection-bar"]')), "the selection bar")
    assert.equal(counting(), "1 selected", "the row the finger was held on is picked")
    assert.equal(
      pickOf("Newer chat")?.getAttribute("aria-pressed"),
      "true",
      "and the row itself says so",
    )
    assert.ok(
      find('[data-slot="selection-count"]')?.closest('[data-slot="header-row"]'),
      "the count stands in the bar's own row",
    )
    assert.ok(missing('button[aria-label="Home options"]'), "and the screen's menu gave way to it")
    assert.ok(find('[data-slot="list-foot"]'), "and the foot stands where it always did")
  })
})

test("Select opens the mode empty, a press picks, and a mixed pick greys Resolve out", async () => {
  await seed()
  await mount(screen(), async () => {
    await unfold()
    await click(find('button[aria-label="Home options"]'))
    await until(async () => Boolean(find('[data-bar-menu-item="select"]')), "the menu's Select")
    await click(find('[data-bar-menu-item="select"]'))
    await until(async () => Boolean(find('[data-slot="selection-bar"]')), "the selection bar")
    assert.equal(counting(), "0 selected", "nothing is picked by the Select alone")
    assert.ok(find('[data-slot="select-archive"]'), "and the bar stands")

    // A chat, and then a code session: the two kinds a mixed pick is made of.
    await click(pickOf("Newer chat"))
    await until(async () => counting() === "1 selected", "the chat picked")
    await click(find('button[aria-label="Expand Maze"]'))
    await until(async () => sessions().length === 1, "the folder's sessions")
    await click(sessions()[0].querySelector("[data-slot=row-pick]"))
    await until(async () => counting() === "2 selected", "the session picked")

    assert.equal(off("resolve"), true, "Resolve is greyed: a chat is never resolved")
    assert.equal(off("archive"), false, "Archive stands for both")
    assert.equal(off("delete"), false, "and so does Delete")
  })
})

test("Archive takes the picked rows off the tree and leaves the rest", async () => {
  await seed()
  await mount(screen(), async () => {
    await unfold()
    await pressDown(rowOf("Newer chat")?.querySelector("a"))
    await until(async () => counting() === "1 selected", "the pick")
    // The bar's verbs follow the records its own read answers, so the press waits for it to land.
    await until(async () => !off("archive"), "the bar's verbs")
    await click(find('[data-slot="select-archive"]'))
    await until(async () => threads().length === 1, "the chat gone from the tree")
    assert.ok(!wordsOf(find('[data-slot="home-threads"]')).includes("Newer chat"))
    assert.ok(find('[data-slot="list-foot"]'), "and the foot is back, the mode put away")
    assert.equal((await db.conversations.get("a-new"))?.archived, true, "the mark is on the row")
    assert.equal((await db.conversations.get("a-old"))?.archived, undefined, "the rest untouched")
  })
})

test("Cancel leaves the mode and hands the foot back", async () => {
  await seed()
  await mount(screen(), async () => {
    await unfold()
    await pressDown(rowOf("Older chat")?.querySelector("a"))
    await until(async () => Boolean(find('[data-slot="selection-bar"]')), "the selection bar")
    await click(find('button[aria-label="Leave the selection"]'))
    await until(async () => Boolean(find('[data-slot="list-foot"]')), "the foot back")
    assert.ok(missing('[data-slot="selection-bar"]'), "and the bar gone")
    assert.ok(Boolean(rowOf("Older chat")?.querySelector("a")), "with the row a link again")
  })
})

/**
 * One device holding this bot alone, and the Host that answers its plugin's `info` with these features,
 * its projects with the wire rows it was given, and a project made on it with the row it starts — the
 * posts it took, so a test can read what Create sent.
 */
async function footDevice(
  bot: ReturnType<typeof botProfile>,
  features: string[],
  { projects = [MAZE], created = projectWire("p_made", "Made") }: {
    projects?: ReturnType<typeof projectWire>[]
    created?: ReturnType<typeof projectWire>
  } = {},
) {
  await seedChats([], { bots: [bot], active: bot.id })
  const posts: Record<string, unknown>[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/info")) return json({ name: "gots", features })
    if (url.pathname.endsWith("/plugins/gots/projects") && init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)))
      return json({ object: "gots.project", ...created }, 202)
    }
    if (url.pathname.endsWith("/plugins/gots/projects")) return json({ projects })
    if (url.pathname.endsWith("/plugins/gots/github")) return json({ connected: false })
    return json({})
  }) as typeof fetch
  localStorage.removeItem(HOME_OPEN_KEY)
  return { posts }
}

/** The picks' labels, top of the cluster first: New chat stands nearest the thumb. */
const picks = () =>
  findAll("[data-picks] button[aria-label]").map((one) => one.getAttribute("aria-label"))

/**
 * Home's foot is the tree's pick (ADR 0141): New project stands above New room above New chat, and the
 * sheet its press opens is the screen's.
 */
test("Home's foot offers New project above New room, and opens the project sheet", async () => {
  const shop = botProfile("foot-shop", {
    id: "bot-shop",
    botId: "shop",
    name: "Shop",
    hermesProfile: true,
  })
  await footDevice(shop, ["rooms_write", "projects"])
  await mount(screen(), async () => {
    await until(async () => agents().length === 1, "the tree")
    await click(find('[data-slot="list-foot"] [data-new-menu]'))
    await until(async () => Boolean(find("[data-picks]:not([inert])")), "the picks")
    assert.deepEqual(picks(), ["New project", "New room", "New chat"], "the project's pick at the top")
    await click(find('[data-picks] button[aria-label="New project"]'))
    await until(async () => Boolean(find("#project-name")), "the New project sheet")
    assert.ok(missing("[data-picks]:not([inert])"), "and the picks put away behind it")
  })
})

/**
 * New room is a plain pill that opens the room screen, where the seats pick the bots: Home asks no bot
 * of its own, and the tree stays the rung behind the press.
 */
test("Home's New room opens the room screen, with no bot asked for", async () => {
  const shop = botProfile("foot-shop", {
    id: "bot-shop",
    botId: "shop",
    name: "Shop",
    hermesProfile: true,
  })
  await footDevice(shop, ["rooms_write"])
  await mount(screen(), async () => {
    await until(async () => agents().length === 1, "the tree")
    await click(find('[data-slot="list-foot"] [data-new-menu]'))
    await until(async () => Boolean(find("[data-picks]:not([inert])")), "the picks")
    await click(find('[data-picks] button[aria-label="New room"]'))
    await until(async () => Boolean(find('[data-slot="new-room-probe"]')), "the room screen")
    assert.ok(missing("[data-bot-picker]"), "no bot is asked for on Home")
    assert.equal(
      JSON.parse(find('[data-slot="new-room-probe"]')?.textContent ?? "null")?.home,
      true,
      "and the room opens with Home's lane",
    )
  })
})

test("where no Host can make a project, New project still says what one needs", async () => {
  const plain = botProfile("foot-plain", { id: "bot-plain", botId: "plain", name: "Plain" })
  await footDevice(plain, [])
  await mount(screen(), async () => {
    await until(async () => agents().length === 1, "the tree")
    await click(find('[data-slot="list-foot"] [data-new-menu]'))
    await until(async () => Boolean(find("[data-picks]:not([inert])")), "the picks")
    assert.deepEqual(
      picks(),
      ["New project", "New chat"],
      "the project's pick stands where no room is offered",
    )
    await click(find('[data-picks] button[aria-label="New project"]'))
    await until(async () => Boolean(findText('[role="dialog"]', "New project")), "the sheet")
    assert.match(wordsOf(find("[data-popup-form]")), /Gots plugin/, "it says what a project needs")
    assert.ok(missing("#project-name"), "and offers no form to fill in")
  })
})

/**
 * A Host that hasn't answered yet may still name `projects`, so the sheet says it is looking rather
 * than telling the reader they need a plugin they may already have (`features.ts`: a host that is
 * away has said nothing, which is not the same as answering "no").
 */
test("while a Host may still answer for projects, the sheet says it is looking", async () => {
  const slow = botProfile("foot-slow", { id: "bot-slow", botId: "slow", name: "Slow" })
  await footDevice(slow, ["projects"])
  // The plugin's own answer never lands: every other read still does.
  const answers = globalThis.fetch
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/plugins/gots/info")) return new Promise<Response>(() => {})
    return answers(input, init)
  }) as typeof fetch

  await mount(screen(), async () => {
    await until(async () => agents().length === 1, "the tree")
    await click(find('[data-slot="list-foot"] [data-new-menu]'))
    await until(async () => Boolean(find("[data-picks]:not([inert])")), "the picks")
    await click(find('[data-picks] button[aria-label="New project"]'))
    await until(async () => Boolean(findText('[role="dialog"]', "New project")), "the sheet")
    assert.match(
      wordsOf(find("[data-popup-form]")),
      /Checking your bots/,
      "it says it is looking, not that the reader has no plugin",
    )
    assert.doesNotMatch(wordsOf(find("[data-popup-form]")), /Gots plugin/, "and claims nothing yet")
  })
})

/**
 * A project made on Home is opened, not left on the tree: the sheet hands the host's own row back, so
 * the press lands on the project's page with the tree beside it (ADR 0236).
 */
test("a project made from Home opens its page", async () => {
  const maker = botProfile("foot-maker", { id: "bot-maker", botId: "maker", name: "Maker" })
  const { posts } = await footDevice(maker, ["projects"], {
    created: projectWire("p_atlas", "Atlas"),
  })
  await mount(screen(), async () => {
    await until(async () => agents().length === 1, "the tree")
    await click(find('[data-slot="list-foot"] [data-new-menu]'))
    await until(async () => Boolean(find("[data-picks]:not([inert])")), "the picks")
    await click(find('[data-picks] button[aria-label="New project"]'))
    await until(async () => Boolean(find("#project-name")), "the sheet")

    await type(find("#project-name"), "Atlas")
    await click(findText('[role="dialog"] button', "Create project"))
    await until(async () => Boolean(find('[data-slot="project-probe"]')), "the project's page")
    assert.equal(
      wordsOf(find('[data-slot="project-probe"]')),
      `${maker.id}/p_atlas`,
      "the project the host made, on the bot it was made for",
    )
    assert.deepEqual(posts, [{ name: "Atlas", repos: [] }], "and the name the reader typed")
  })
})

test("Home's `…` offers no Link a host", async () => {
  await seed()
  await mount(screen(), async () => {
    await until(async () => agents().length === 2, "the agents")
    await click(find('button[aria-label="Home options"]'))
    await until(async () => Boolean(find('[data-bar-menu-item="select"]')), "the menu's Select")
    assert.ok(missing('[data-bar-menu-item="link"]'), "and no link row beside it")
  })
})

const headings = () =>
  findAll('[data-slot="home-hosts"] section[aria-label]').map((one) =>
    one.getAttribute("aria-label"),
  )

test("two hosts head their agents by host, and one host keeps the single Agents heading", async () => {
  await seed()
  await mount(screen(), async () => {
    await until(async () => agents().length === 2, "the agents")
    assert.deepEqual(headings(), ["alpha", "zeta"])
    // Two rows of one name read alike: the host stands over them as a heading (ADR 0249, ADR 0258).
    await db.profiles.bulkUpdate([
      { key: alpha.id, changes: { name: "Hermes" } },
      { key: zeta.id, changes: { name: "Hermes" } },
    ])
    await until(
      async () => agents().every((one) => wordsOf(one.querySelector("a")).startsWith("Hermes")),
      "the shared name",
    )
    const names = agents().map((one) => wordsOf(one.querySelector("a")))
    assert.ok(
      names.every((name) => !name.includes("(")),
      names.join(),
    )
  })
  await seed()
  await db.profiles.update(zeta.id, { baseUrl: alpha.baseUrl })
  await mount(screen(), async () => {
    await until(async () => agents().length === 2, "the agents again")
    assert.deepEqual(headings(), ["Agents"])
  })
})
