/**
 * A project's row and the band's order as a rule: the key bots share a project by, the repos its row
 * names, the rows every answered connection makes, and where the pins stand. Run at the unit tier, so
 * the screen's order and its row are read here with no DOM (AGENTS.md).
 */
import assert from "node:assert/strict"
import test from "node:test"

import { botName } from "../src/lib/bot-name.ts"
import { connectionKey } from "../src/lib/connection.ts"
import {
  folderName,
  orderProjects,
  projectKey,
  projectList,
  reposOf,
  rowsOf,
} from "../src/lib/project-list.ts"

const HOUR = 3_600_000
const DAY = 86_400_000
const NOW = 1_800_000_000_000

/** Two bots on one server and key, and a second bot on a server of its own. */
const HERMES = { id: "hermes", name: "Hermes", baseUrl: "https://hermes.test", apiKey: "k1" }
const HERMES_TWIN = { ...HERMES, id: "hermes-two", name: "Hermes two" }
const STUDIO = { id: "studio", name: "Studio", baseUrl: "https://studio.test", apiKey: "k2" }

const folder = (patch) => ({ path: "", git: false, ...patch })

/** A project as `toProject` reads one: only the fields a row draws from are given here. */
const project = (id, patch = {}) => ({
  id,
  name: `Project ${id}`,
  description: null,
  createdAt: NOW - DAY,
  status: "ready",
  archived: false,
  folders: [],
  ...patch,
})

test("a row is keyed by its server and id, and shares that key with a twin bot", () => {
  const projects = [project("a")]
  const rows = rowsOf([HERMES, HERMES_TWIN], new Map([[connectionKey(HERMES), projects]]))
  assert.equal(rows.length, 1)
  assert.equal(rows[0].key, `${connectionKey(HERMES)}\na`)
  assert.equal(rows[0].profile.id, HERMES.id)
  assert.equal(rows[0].project, projects[0])
  assert.equal(
    projectKey(HERMES, "a"),
    `${connectionKey(HERMES)}\na`,
    "the key a session names it by",
  )
})

test("the rows are one per project of every connection that answered", () => {
  const rows = rowsOf(
    [HERMES, STUDIO],
    new Map([
      [connectionKey(HERMES), [project("a", { lastActiveAt: NOW - HOUR })]],
      [connectionKey(STUDIO), [project("b")]],
    ]),
  )
  assert.deepEqual(
    rows.map((row) => [row.key, row.at]),
    [
      [`${connectionKey(HERMES)}\na`, NOW - HOUR],
      [`${connectionKey(STUDIO)}\nb`, NOW - DAY],
    ],
  )
})

test("a row names the project's git folders, or every folder when none is a repo", () => {
  const mixed = [
    folder({ path: "/w/one", git: true, repo: "acme/one" }),
    folder({ path: "/w/notes", git: false, label: "notes" }),
  ]
  assert.deepEqual(reposOf(project("a", { folders: mixed })), { git: true, names: "acme/one" })

  const plain = [folder({ path: "/w/one", label: "one" }), folder({ path: "/w/two" })]
  assert.deepEqual(reposOf(project("b", { folders: plain })), { git: false, names: "one, two" })
  assert.deepEqual(reposOf(project("c")), { git: false, names: "" })
})

test("a folder is named by its repo, its label, else its path's last part", () => {
  assert.equal(folderName({ path: "/w/x", git: true, repo: "acme/x", label: "x" }), "acme/x")
  assert.equal(folderName({ path: "/w/x", git: false, label: "Work" }), "Work")
  assert.equal(folderName({ path: "/w/deep/thing" }), "thing")
})

test("the band pins first, the oldest pin on top, then the most recently active", () => {
  const rows = [
    // The older pin also moved longest ago, and the newer pin a moment ago: only the pin's own clock
    // can stand the older one on top, since activity alone would put the newer pin there.
    {
      key: "pin-oldest",
      project: project("pin-oldest", { pinnedAt: NOW - 2 * DAY }),
      at: NOW - 9 * DAY,
    },
    { key: "pin-newer", project: project("pin-newer", { pinnedAt: NOW - DAY }), at: NOW - 1_000 },
    { key: "recent", project: project("recent"), at: NOW - HOUR },
    { key: "stale", project: project("stale"), at: NOW - 30 * DAY },
  ]
  assert.deepEqual(
    orderProjects(rows).map((row) => row.key),
    ["pin-oldest", "pin-newer", "recent", "stale"],
    "the oldest pin is on top, then the pin made after it, then the rows by how recently they moved",
  )

  // A row with no pin clock at all is in the second band, however recently it moved: a pin is the
  // clock's presence, not a number, so nothing here reads a stored 0 as one.
  const unpinned = [
    { key: "pinned", project: project("pinned", { pinnedAt: NOW - 10 * DAY }), at: NOW - 10 * DAY },
    { key: "bare", project: project("bare", { pinnedAt: undefined }), at: NOW },
  ]
  assert.deepEqual(
    orderProjects(unpinned).map((row) => row.key),
    ["pinned", "bare"],
    "a project carrying no pin stands under every pin",
  )
})

test("the search finds a row by its name, its description, a repo or its bot", () => {
  const rows = orderProjects(
    rowsOf(
      [STUDIO],
      new Map([
        [
          connectionKey(STUDIO),
          [
            project("apollo", {
              name: "Apollo",
              description: "The sign-in flow",
              folders: [folder({ path: "/w/web", git: true, repo: "acme/web-console" })],
            }),
          ],
        ],
      ]),
    ),
  )
  const found = (query) =>
    projectList(
      rows,
      query,
      new Map([[STUDIO.id, botName(STUDIO)]]),
    ).map((row) => row.project.id)

  assert.deepEqual(found("Apollo"), ["apollo"], "the project's name")
  assert.deepEqual(found("sign in"), ["apollo"], "its description")
  assert.deepEqual(found("web console"), ["apollo"], "the name of a repo its row names")
  assert.deepEqual(found("Studio"), ["apollo"], "the bot's name, which the row itself never draws")
  assert.deepEqual(found("quasar"), [], "a word nobody carries finds nothing")
  assert.deepEqual(
    projectList(rows, "Studio").map((row) => row.project.id),
    [],
    "a search handed no names finds the project's own facts only",
  )
})

test("a search narrows the band without re-ordering it", () => {
  const band = orderProjects(
    rowsOf(
      [HERMES, STUDIO],
      new Map([
        [
          connectionKey(HERMES),
          [
            project("beta", {
              name: "Beta band",
              description: "A user took hold of it",
              lastActiveAt: NOW - HOUR,
            }),
          ],
        ],
        [
          connectionKey(STUDIO),
          [project("auth", { name: "Auth refactor", lastActiveAt: NOW - 2 * HOUR })],
        ],
      ]),
    ),
  )

  assert.deepEqual(
    band.map((row) => row.project.id),
    ["beta", "auth"],
    "the band reads the project that moved most recently first",
  )
  assert.deepEqual(
    projectList(band, "auth").map((row) => row.project.id),
    ["beta", "auth"],
    "a scattered match keeps the place the band gave it, under a better match that the band put below",
  )
})
