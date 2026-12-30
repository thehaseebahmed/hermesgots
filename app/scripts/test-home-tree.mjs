/**
 * Home's tree (`lib/home-tree.ts`): the rooms at the top, every agent's projects alphabetically and
 * then its chats by the last activity they had, a search that reveals the branch it matched in, the
 * one unread rule the rows wear, and the one mark a row leads with. Pure, so the unit tier runs it as
 * a rule.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  homeAge,
  homeHosts,
  homeMark,
  homeTree,
  narrowHome,
  sessionUnread,
  threadUnread,
} from "../src/lib/home-tree.ts"

const bot = (id, name, extra = {}) => ({
  id,
  name,
  botId: id,
  createdAt: 1,
  baseUrl: `https://${id}.example`,
  apiKey: "key",
  disabled: false,
  ...extra,
})

const alpha = bot("alpha", "Alpha")
const zeta = bot("zeta", "Zeta")

const row = (id, owner, extra = {}) => ({
  id,
  title: id,
  bot: owner,
  botName: owner.name,
  at: 10,
  pinned: false,
  ...extra,
})

const project = (key, owner, name, extra = {}) => ({
  key,
  profile: owner,
  at: 1,
  project: {
    id: key,
    name,
    description: null,
    createdAt: 1,
    status: "ready",
    archived: false,
    folders: [],
    ...extra,
  },
})

const session = (id, owner, key, title, extra = {}) => ({
  c: {
    id,
    profileId: owner.id,
    projectId: key,
    title,
    createdAt: 1,
    updatedAt: 2,
    pinned: false,
    ...extra,
  },
  key,
  state: "idle",
  ...extra.row,
})

const readPoint = () => 0

const build = (patch = {}) =>
  homeTree({
    bots: patch.bots ?? [alpha, zeta],
    rows: patch.rows ?? [],
    projects: patch.projects ?? [],
    sessions: patch.sessions ?? [],
    labels: new Map([
      [alpha.id, alpha.name],
      [zeta.id, zeta.name],
    ]),
    readPoint: patch.readPoint ?? readPoint,
    sort: patch.sort ?? { key: "name", dir: "asc" },
  })

test("rooms stand at the top once each, newest activity first, and are no agent's thread", () => {
  const tree = build({
    rows: [
      row("older", alpha, { room: { shown: [], more: 0 }, latest: 5 }),
      row("newer", alpha, { room: { shown: [], more: 0 }, latest: 20 }),
      row("again", zeta, { id: "newer", room: { shown: [], more: 0 }, latest: 20 }),
      row("talk", alpha, { latest: 30 }),
    ],
  })
  assert.deepEqual(
    tree.rooms.map((one) => one.id),
    ["newer", "older"],
  )
  assert.deepEqual(
    tree.agents.flatMap((agent) => agent.threads.map((one) => one.id)),
    ["talk"],
  )
})

test("an agent's chats stand by recent activity, and archived ones are no row of Home", () => {
  const tree = build({
    rows: [
      row("old", alpha, { latest: 5 }),
      row("new", alpha, { latest: 30 }),
      row("away", alpha, { latest: 50, archived: true }),
      row("other", zeta, { latest: 40 }),
    ],
  })
  const first = tree.agents.find((agent) => agent.bot.id === "alpha")
  assert.deepEqual(
    first.threads.map((one) => one.id),
    ["new", "old"],
  )
})

test("a pin leads an agent's chats, then a wait, then a run, then the rest", () => {
  // One ladder for every list of chats: what the reader pinned, what wants them, what runs, and what
  // rests — each band by its own clock. A pinned chat weeks old still leads a chat spoken in a minute
  // ago, because a pin is the reader's own word about where it belongs.
  const tree = build({
    rows: [
      row("pinned", alpha, { latest: 5, pinned: true }),
      row("newest", alpha, { latest: 100 }),
      row("waiting", alpha, { latest: 50, needs: "Approve a command" }),
      row("running", alpha, { latest: 40, streaming: true }),
      row("between", alpha, { latest: 60 }),
    ],
  })
  const first = tree.agents.find((agent) => agent.bot.id === "alpha")
  assert.deepEqual(
    first.threads.map((one) => one.id),
    ["pinned", "waiting", "running", "newest", "between"],
  )
  assert.equal(first.latest.updatedAt, 100, "and the agent reads as recent as its newest chat")
})

test("every project stands, alphabetical, with only its open sessions under it", () => {
  const maze = project("https://alpha.example\nmaze", alpha, "Maze")
  const home = project("https://alpha.example\nhome", alpha, "Smart Home")
  const closed = project("https://alpha.example\nclosed", alpha, "Put away", { archived: true })
  const tree = build({
    projects: [maze, home, closed],
    sessions: [
      session("m-slow", alpha, maze.key, "Slow"),
      session("m-fast", alpha, maze.key, "Fast", { updatedAt: 20 }),
      session("m-done", alpha, maze.key, "Done", { resolvedAt: 30 }),
      session("m-away", alpha, maze.key, "Away", { archived: true }),
      session("h-one", alpha, home.key, "One"),
    ],
  })
  const agent = tree.agents.find((one) => one.bot.id === "alpha")
  assert.deepEqual(
    agent.projects.map((folder) => folder.project.name),
    ["Maze", "Smart Home"],
  )
  assert.deepEqual(
    agent.projects[0].sessions.map((one) => one.c.id),
    ["m-fast", "m-slow"],
  )
  assert.deepEqual(
    agent.projects[1].sessions.map((one) => one.c.id),
    ["h-one"],
  )
})

test("a folder's sessions stand pinned, waiting, ready, running, idle", () => {
  // The same ladder, with Ready where a session can be one and a chat cannot: a pull request green.
  const maze = project("https://alpha.example\nmaze", alpha, "Maze")
  const tree = build({
    projects: [maze],
    sessions: [
      session("idle-new", alpha, maze.key, "Idle new", { updatedAt: 900 }),
      session("idle-old", alpha, maze.key, "Idle old", { updatedAt: 100 }),
      session("running", alpha, maze.key, "Running", { updatedAt: 50, row: { state: "working" } }),
      session("ready", alpha, maze.key, "Ready", { updatedAt: 40, row: { state: "ready" } }),
      session("waiting", alpha, maze.key, "Waiting", { updatedAt: 30, row: { state: "waiting" } }),
      session("pinned", alpha, maze.key, "Pinned", { updatedAt: 10, pinned: true }),
    ],
  })
  const agent = tree.agents.find((one) => one.bot.id === "alpha")
  assert.deepEqual(
    agent.projects[0].sessions.map((one) => one.c.id),
    ["pinned", "waiting", "ready", "running", "idle-new", "idle-old"],
    "each band by its own clock",
  )
})

test("a bot with no project and no chat still stands, and keeps its own place in the order", () => {
  const tree = build()
  assert.deepEqual(
    tree.agents.map((agent) => agent.label),
    ["Alpha", "Zeta"],
  )
  assert.deepEqual(tree.agents[1].projects, [])
  assert.deepEqual(tree.agents[1].threads, [])
})

test("an agent counts what needs the reader and what it has not read", () => {
  const tree = build({
    rows: [
      row("quiet", alpha, { at: 10, latest: 10 }),
      row("news", alpha, { at: 20, latest: 20, newsAt: 20 }),
      row("asks", alpha, { at: 30, latest: 30, newsAt: 30, needs: "Approve a command" }),
    ],
    readPoint: (id) => (id === "news" || id === "asks" ? 1 : undefined),
  })
  const agent = tree.agents.find((one) => one.bot.id === "alpha")
  assert.equal(agent.waiting, 1)
  assert.equal(agent.unread, 2)
  assert.equal(
    threadUnread(row("news", alpha, { newsAt: 20 }), () => 1),
    true,
  )
})

test("a session's dot is a run that finished, not a pull request's move", () => {
  const run = session("s", alpha, "k", "Work", { updatedAt: 50 })
  assert.equal(
    sessionUnread(run, () => 10),
    true,
    "the bot's words since the read point",
  )
  assert.equal(
    sessionUnread(run, () => 50),
    false,
    "and read at their own moment",
  )
  // A pull request that moved is activity, but no run finished: the dot stays off.
  const moved = session("p", alpha, "k", "Work", { updatedAt: 5, prs: [{ at: 90 }] })
  assert.equal(
    sessionUnread(moved, () => 10),
    false,
  )
})

test("a row's mark is one answer, and every mark the row earns outranks the rest", () => {
  // The order, top rule winning: a run in flight, a wait on the reader, news, a green pull request,
  // the reader's own pin, and the dotted circle a row at rest wears.
  assert.equal(homeMark({}), "idle")
  assert.equal(homeMark({ pinned: true }), "pinned")
  assert.equal(homeMark({ ready: true, pinned: true }), "ready", "a pull request over the pin")
  assert.equal(homeMark({ unread: true, ready: true, pinned: true }), "unread", "news over both")
  assert.equal(homeMark({ waiting: true, unread: true }), "waiting", "a wait over news")
  assert.equal(
    homeMark({ working: true, waiting: true }),
    "working",
    "a run over the wait it moved past",
  )
})

test("an age is minutes, hours, days and years, months counted in days", () => {
  const now = 1_000_000_000_000
  const ago = (ms) => homeAge(now - ms, now)
  assert.equal(ago(0), "<1m")
  assert.equal(ago(59_000), "<1m")
  assert.equal(ago(60_000), "1m")
  assert.equal(ago(59 * 60_000), "59m")
  assert.equal(ago(60 * 60_000), "1h")
  assert.equal(ago(23 * 3_600_000), "23h")
  assert.equal(ago(24 * 3_600_000), "1d")
  assert.equal(ago(59 * 86_400_000), "59d")
  assert.equal(ago(365 * 86_400_000), "1y")
  assert.equal(homeAge(now + 5_000, now), "<1m", "a clock ahead of this one is a minute old")
})
test("archived, resolved and discarded work stands nowhere in the tree", () => {
  const maze = project("https://alpha.example\nmaze", alpha, "Maze")
  const tree = build({
    projects: [maze],
    sessions: [
      session("open", alpha, maze.key, "Open"),
      session("resolved", alpha, maze.key, "Resolved", { resolvedAt: 30 }),
      session("discarded", alpha, maze.key, "Discarded", { discardedAt: 30 }),
      session("archived", alpha, maze.key, "Archived", { archived: true }),
    ],
  })
  const agent = tree.agents.find((one) => one.bot.id === "alpha")
  assert.deepEqual(
    agent.projects[0].sessions.map((one) => one.c.id),
    ["open"],
  )
})

test("an empty search is the whole tree and nothing to reveal", () => {
  const tree = build({ rows: [row("talk", alpha)] })
  const narrowed = narrowHome(tree, "  ")
  assert.equal(narrowed.tree, tree)
  assert.deepEqual(narrowed.reveal, { agents: [], projects: [] })
})

test("a search reaches an agent by its name and keeps its whole branch", () => {
  const maze = project("https://alpha.example\nmaze", alpha, "Maze")
  const tree = build({
    rows: [row("talk", alpha)],
    projects: [maze],
    sessions: [session("s", alpha, maze.key, "Work")],
  })
  const narrowed = narrowHome(tree, "alpha")
  assert.deepEqual(
    narrowed.tree.agents.map((agent) => agent.bot.id),
    ["alpha"],
  )
  assert.equal(narrowed.tree.agents[0].threads.length, 1)
  assert.equal(narrowed.tree.agents[0].projects.length, 1)
  assert.deepEqual(narrowed.reveal, { agents: ["alpha"], projects: [maze.key] })
})

test("a search below an agent keeps the agent, the folder and the chat that answered", () => {
  const maze = project("https://alpha.example\nmaze", alpha, "Maze")
  const home = project("https://alpha.example\nhome", alpha, "Smart Home")
  const tree = build({
    rows: [row("Market", alpha), row("Notes", alpha)],
    projects: [maze, home],
    sessions: [session("s", alpha, maze.key, "Fix the maze")],
  })
  const narrowed = narrowHome(tree, "maze")
  const agent = narrowed.tree.agents[0]
  assert.deepEqual(
    agent.threads.map((one) => one.id),
    [],
  )
  assert.deepEqual(
    agent.projects.map((folder) => folder.project.name),
    ["Maze"],
  )
  assert.deepEqual(narrowed.reveal, { agents: ["alpha"], projects: [maze.key] })
})

test("a search that matches nothing is an empty tree", () => {
  const tree = build({ rows: [row("talk", alpha)] })
  const narrowed = narrowHome(tree, "no such thing")
  assert.deepEqual(narrowed.tree.agents, [])
  assert.deepEqual(narrowed.tree.rooms, [])
})

const heads = (groups) =>
  groups.map((host) => [host.label, host.agents.map((agent) => agent.bot.id)])

test("agents are headed by host only where two hosts serve them, hosts ordered by name", () => {
  const onVps = bot("crumb", "Crumb", { baseUrl: "https://vps.example:8642/v1" })
  const onMini = bot("byte", "Byte", { baseUrl: "https://mini.local:8642/v1" })
  const alsoMini = bot("pip", "Pip", { baseUrl: "https://mini.local:8642/p/pip/v1" })
  const bots = [onVps, onMini, alsoMini]
  const tree = build({ bots })
  assert.deepEqual(heads(homeHosts(bots, tree.agents)), [
    ["mini", ["byte", "pip"]],
    ["vps", ["crumb"]],
  ])
  const one = [onMini, alsoMini]
  assert.deepEqual(heads(homeHosts(one, build({ bots: one }).agents)), [
    ["Agents", ["byte", "pip"]],
  ])
  assert.deepEqual(homeHosts(bots, []), [], "no agents, no group")
})

test("a heading names its host as a row's suffix does, told apart only against the other hosts", () => {
  const a = bot("a", "Alpha", { baseUrl: "https://hermes.domain.com/v1" })
  const b = bot("b", "Beta", { baseUrl: "https://hermes.example.com/v1" })
  const c = bot("c", "Cee", { baseUrl: "https://box.local:8642/v1" })
  const d = bot("d", "Dee", { baseUrl: "https://box.local:9000/v1" })
  const bots = [a, b, c, d]
  assert.deepEqual(
    homeHosts(bots, build({ bots }).agents).map((host) => host.label),
    ["box.local:8642", "box.local:9000", "domain", "example"],
  )
})

test("a search narrowed to one host keeps the headings, and a hostId is one host whatever its addresses", () => {
  const a = bot("a", "Alpha", { baseUrl: "https://a.example/v1" })
  const b = bot("b", "Beta", { baseUrl: "https://b.example/v1" })
  const tree = build({ bots: [a, b] })
  assert.deepEqual(heads(homeHosts([a, b], tree.agents.slice(0, 1))), [["a", ["a"]]])
  const linked = [
    bot("c", "Cee", { baseUrl: "https://x.example/v1", hostId: "h1" }),
    bot("d", "Dee", { baseUrl: "https://y.example/v1", hostId: "h1" }),
  ]
  // One hostId is one host, whatever addresses its bots answer at.
  assert.deepEqual(heads(homeHosts(linked, build({ bots: linked }).agents)), [
    ["Agents", ["c", "d"]],
  ])
})

test("a hand-added bot at a linked host's address joins that host, and a hostId needs no address", () => {
  const linked = bot("l", "Linked", { baseUrl: "https://x.example/v1", hostId: "h1" })
  const hand = bot("h", "Hand", { baseUrl: "https://x.example/v1" })
  const other = bot("o", "Other", { baseUrl: "https://y.example/v1" })
  const bots = [linked, hand, other]
  assert.deepEqual(heads(homeHosts(bots, build({ bots }).agents)), [
    ["x", ["h", "l"]],
    ["y", ["o"]],
  ])
  assert.deepEqual(
    heads(homeHosts([linked, hand], build({ bots: [linked, hand] }).agents)),
    [["Agents", ["h", "l"]]],
    "one host however it was added",
  )
  const bare = bot("b", "Bare", { baseUrl: "", hostId: "h9" })
  assert.deepEqual(heads(homeHosts([linked, bare], build({ bots: [linked, bare] }).agents)), [
    ["x", ["l"]],
    ["Agents", ["b"]],
  ])
})

test("a bot with no address or a scheme-less one still has a sensible host, and never a blank heading", () => {
  const typed = bot("t", "Typed", { baseUrl: "hermes.local:8642/v1" })
  const other = bot("o", "Other", { baseUrl: "https://other.example/v1" })
  const none = bot("n", "None", { baseUrl: "" })
  const bots = [typed, other, none]
  assert.deepEqual(heads(homeHosts(bots, build({ bots }).agents)), [
    ["hermes", ["t"]],
    ["other", ["o"]],
    ["Agents", ["n"]],
  ])
  assert.deepEqual(
    heads(homeHosts([typed, none], build({ bots: [typed, none] }).agents)),
    [["Agents", ["n", "t"]]],
    "an address-less bot is no second host",
  )
  const twoTyped = [typed, bot("u", "U", { baseUrl: "hermes.other:8642/v1" })]
  assert.deepEqual(
    heads(homeHosts(twoTyped, build({ bots: twoTyped }).agents)),
    [
      // One short name worn twice with no domain part to fall back on: the whole host says which.
      ["hermes.local:8642", ["t"]],
      ["hermes.other:8642", ["u"]],
    ],
    "two scheme-less addresses are two hosts",
  )
})

test("a bot reads by its own name, whatever host serves it", () => {
  const bots = [
    bot("one", "Hermes", { baseUrl: "https://a.domain.com/v1" }),
    bot("two", "Hermes", { baseUrl: "https://b.example.com/v1" }),
  ]
  const tree = () =>
    homeTree({
      bots,
      rows: [],
      projects: [],
      sessions: [],
      readPoint,
      sort: { key: "name", dir: "asc" },
    })
  assert.deepEqual(
    tree().agents.map((agent) => agent.label),
    ["Hermes", "Hermes"],
    "both read alike: the host a list says is its heading's, never a row's (ADR 0258)",
  )
})
