// The Gots plugin's canvases (canvases.py), for the mock Hermes server. MOCK_CANVAS=0 serves a
// plugin from before them — no routes, no `canvas` feature.

import { randomUUID } from "node:crypto"

import { hostGrant, inOrder, isHostGrant } from "../src/lib/canvas-bridge.ts"

const KEEP = 20
const DATA_BYTES = 1024 * 1024
const NAME_CHARS = 64
// The plugin's own cap (`plugin/canvases.py`) and its one-line rule: a title is cut here too.
const TITLE_CHARS = 60
// The mark a pinned canvas's row draws (#1065): one lucide icon's name or one emoji — the plugin's
// own rule, mirrored here so a flow's write is answered as the host would answer it.
const MARK_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const MARK_CHARS = 40
const isMark = (mark) =>
  mark.length <= MARK_CHARS && (MARK_NAME.test(mark) || !/[\p{L}\p{N}\s]/u.test(mark))

function titleOf(text) {
  const flat = String(text).trim().split(/\s+/).join(" ")
  return flat.length > TITLE_CHARS ? `${flat.slice(0, TITLE_CHARS - 1)}…` : flat
}

const escapeHtml = (text) =>
  String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/**
 * What the mock's bot writes: a page in the app's own theme tokens, its count and box kept in the
 * canvas's own data through the page's bridge, and a Leave button that asks to go to an outside URL.
 */
function page(prompt, title, version, edited) {
  const promptText = escapeHtml(prompt)
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>${title}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <!-- The page asks for two libraries by name, so the app has to answer each ask where it stands,
         and each one is a source of its own rather than the same chunk. -->
    <script data-canvas-lib="chart"></script>
    <script data-canvas-lib="d3"></script>
    <style>
      body { margin: 0; padding: 24px; background: var(--background); color: var(--foreground);
             font-family: system-ui, sans-serif; }
      h1 { margin: 0 0 8px; font-size: 24px; letter-spacing: -0.02em; }
      p { margin: 0 0 16px; color: var(--muted-foreground); }
      .card { padding: 16px; border: 1px solid var(--border); border-radius: var(--radius);
              background: var(--card); }
      .card + .card { margin-top: 12px; }
      .value { font-size: 40px; font-weight: 600; color: var(--primary); font-variant-numeric: tabular-nums; }
      .row { display: flex; align-items: center; gap: 12px; }
      .row label { display: flex; min-height: 44px; flex: 1; align-items: center; gap: 10px; font-size: 16px; }
      .row input { width: 22px; height: 22px; accent-color: var(--primary); }
      button { min-height: 44px; padding: 0 20px; border: 0; border-radius: 999px;
               background: var(--primary); color: var(--primary-foreground); font-size: 16px; }
    </style>
  </head>
  <body>
    <h1>Deck checklist</h1>
    <p>${promptText}</p>
    <div class="card row">
      <label><input type="checkbox" id="done"> Done</label>
      <button id="leave">Leave</button>
    </div>
    <div class="card">
      <div class="value" id="value">0</div>
      <p>Version ${version} of this canvas, drawn from what its bot wrote.</p>
      ${edited ? `<p id="edited">${escapeHtml(edited)}</p>` : ""}
      <button id="add">Add one</button>
    </div>
    <div class="card">
      <p id="found">The host's files, not searched yet.</p>
      <button id="search">Search the files</button>
    </div>
    <script>
      (function () {
        var value = document.getElementById("value");
        var show = function (n) { value.textContent = String(n); };
        // The page's second ask, used rather than only defined: d3 draws on the element it was
        // handed, so a page that asked for two libraries is drawn with both of them.
        d3.select(value).attr("data-drawn-by", "d3");
        var store = window.canvas.data;
        // The count is the canvas's, not the page's: it opens at what the host kept, and each tap
        // is one write the app takes to the host.
        store.list("counter").then(function (rows) {
          for (var i = 0; i < rows.length; i += 1) {
            if (rows[i].id === "value" && rows[i].doc && typeof rows[i].doc.n === "number") {
              show(rows[i].doc.n);
            }
          }
        }).catch(function () {});
        document.getElementById("add").addEventListener("click", function () {
          var n = Number(value.textContent) + 1;
          show(n);
          // A write the host refused is the one case the bridge's error path exists for: without a
          // word here the page draws a number the host never kept.
          store.put("counter", "value", { n: n }).catch(function (error) {
            console.error("canvas data:", error);
          });
        });
        var box = document.getElementById("done");
        store.list("checks").then(function (rows) {
          for (var i = 0; i < rows.length; i += 1) {
            if (rows[i].id === "done" && rows[i].doc && rows[i].doc.done === true) {
              box.checked = true;
            }
          }
        }).catch(function (error) {
          console.error("canvas data:", error);
        });
        box.addEventListener("change", function () {
          store.put("checks", "done", { done: box.checked }).catch(function (error) {
            console.error("canvas data:", error);
          });
        });
        document.getElementById("leave").addEventListener("click", function () {
          location.href = "https://example.com/gone";
        });
        // The page's one declared tool: its first call is the reader's to answer, and the answer is
        // kept on the host, so the second search never asks again.
        var found = document.getElementById("found");
        document.getElementById("search").addEventListener("click", function () {
          window.canvas.tool.call("files.search", { q: "notes" }).then(function (answer) {
            var hits = answer && answer.hits ? answer.hits.length : 0;
            found.textContent = hits + " found for " + String((answer && answer.query) || "notes") + ".";
          }).catch(function (error) {
            found.textContent = String((error && error.message) || error);
          });
        });
      })();
    </script>
  </body>
</html>`
}

/**
 * The pages a flow seeds by name (`POST /__mock/canvas`), differing in nothing but the libraries
 * their head asks for: what a visit fetches is the asks' own, so two of these compared are the
 * page's cost and not the app's.
 */
const FIXTURES = {
  // A page that asks for no library at all, drawn from the platform alone.
  plain: { title: "No libraries", asks: [] },
  // Three asks by name, each one used below, so what arrived is proved by what the page drew. Named
  // for how many, not for one of them: `three` is itself a library a canvas may ask for.
  many: { title: "Three libraries", asks: ["chart", "d3", "date"] },
}

/**
 * A fixture's page: a heading, a line saying what it drew with, and one script tag per name it
 * asks for. Every check is `typeof`, so a page drawn without a library it asked for still draws —
 * it names the hole rather than throwing, which is what a request count has to be read beside.
 */
function fixturePage({ title, asks }) {
  const head = asks.map((name) => `    <script data-canvas-lib="${name}"></script>`).join("\n")
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>${title}</title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
      body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; }
      h1 { margin: 0 0 8px; font-size: 20px; }
    </style>
${head}
  </head>
  <body>
    <h1>${title}</h1>
    <p id="drawn">nothing</p>
    <script>
      (function () {
        var words = [];
        if (typeof Chart === "function") words.push("chart");
        if (typeof d3 === "object" && typeof d3.select === "function") {
          d3.select("#drawn").attr("data-drawn-by", "d3");
          words.push("d3");
        }
        if (typeof dayjs === "function") words.push("date");
        document.getElementById("drawn").textContent = words.join(" ") || "nothing";
      })();
    </script>
  </body>
</html>`
}

/**
 * A canvas's record, as the host keeps one: the same fields filled the same way whether a flow
 * seeded the canvas or a chat asked for it, so a field added here reaches both.
 */
function newCanvas({ title, prompt, version, versions, tools }) {
  const chatId = randomUUID()
  const now = Date.now()
  return {
    id: `c_${randomUUID().slice(0, 8)}`,
    title,
    session_id: `gots-${chatId}`,
    chat_id: chatId,
    version,
    pinned: false,
    archived: false,
    // The reader's own answer about the OKF vault, as the plugin keeps it on the record: off until
    // they turn it on for this canvas.
    vault: false,
    // Nothing until a version is written: a canvas still being built draws its own mark.
    image: null,
    // The mark the sidebar row draws (#1065): absent until the user chooses one, which is the app's
    // own frame mark.
    mark: null,
    at: now,
    created_at: now,
    versions,
    docs: [],
    tools,
    grants: [],
    prompt,
    // A canvas the mock made through its create route is one whose requests are builds (ADR 0170),
    // as the app's start says with `builds` — so its lane draws builds. A seeded fixture is a canvas
    // from before builds and keeps its own chat's lane.
    builds: false,
    /** The builds this canvas has published, newest first, as `builds.py`'s listing answers them. */
    buildRows: [],
  }
}

/**
 * Seeds one fixture as a canvas at its first version, so a flow can open a page whose asks it
 * knows without waiting for a bot to write one: the page is the fixture's and nothing else is.
 */
export function seedCanvas(store, name) {
  const fixture = FIXTURES[name]
  if (!fixture) return null
  const canvas = newCanvas({
    title: fixture.title,
    prompt: fixture.title,
    version: 1,
    versions: [{ version: 1, html: fixturePage(fixture), tools: [] }],
    tools: [],
  })
  store.canvases.set(canvas.id, canvas)
  // By its session too, as the host indexes one: a flow that opens a seeded canvas's chat and sends
  // an edit has to find the canvas it belongs to.
  store.bySession?.set(canvas.session_id, canvas)
  return canvas
}

/** The open build as the plugin answers it, with when it entered the step it is in. */
const buildAnswer = (b) => ({ ...b, since: b.steps?.at(-1)?.start ?? b.created_at })

export function createCanvasStore(host) {
  const { transcripts, note, nextRowId, stopRun } = host
  const canvases = new Map()
  // The canvas a run's session edits, so a turn in a chat finds its canvas without walking them all.
  const bySession = new Map()

  const said = new Set()

  const askedAt = (canvas) => {
    const asked = (transcripts.get(canvas.session_id) ?? [])
      .filter((row) => row.role === "user" && !said.has(row.id))
      .at(-1)
    return typeof asked?.timestamp === "number" ? Math.round(asked.timestamp * 1000) : undefined
  }

  const say = (canvas, words) => {
    const rows = transcripts.get(canvas.session_id) ?? []
    const id = nextRowId()
    said.add(id)
    rows.push({
      id,
      session_id: canvas.session_id,
      timestamp: Date.now() / 1000,
      role: "user",
      content: words,
    })
    transcripts.set(canvas.session_id, rows)
  }

  /**
   * The greatest version stored under the record's pointer, as the plugin's `_greatest_below` reads:
   * the number itself, or null when nothing sits below the pointer.
   */
  const below = (c) => {
    // A restore stands for the version it copied, so the one under it is what an undo restores
    // (ADR 0177, `_undo_target`).
    const drawn = c.versions.find((v) => v.version === c.version)
    const from = drawn?.restored_from ?? c.version
    const under = c.versions.filter((v) => v.version < from).map((v) => v.version)
    return under.length ? Math.max(...under) : null
  }

  // A listing carries the record and no document, so no `can_undo`: only the one-canvas answer does,
  // as the plugin's own `listing` answers — and no grants either, since the plugin's listing answers
  // a record alone. The answers ride the one-canvas answer, which is what a screen draws.
  const summary = (c) => ({
    id: c.id,
    title: c.title,
    session_id: c.session_id,
    chat_id: c.chat_id,
    version: c.version,
    pinned: c.pinned,
    archived: c.archived,
    vault: c.vault,
    image: c.image ?? null,
    mark: c.mark ?? null,
    at: c.at,
    created_at: c.created_at,
    // A record says whether its requests are builds (ADR 0170), and the plugin's listing carries it:
    // the edit screen draws this row alone, so the lane's choice has to be on it — and the build
    // working in it, so its phase and activity line draw there too.
    builds: Boolean(c.builds),
    // A page from outside this bot (canvases.py `foreign`): its reads of the bot's own ask first.
    foreign: Boolean(c.foreign),
    // The newest clock among its documents, null with none, as the plugin's record answers it: what a
    // device compares its last sweep against.
    docs_at: c.docs.length ? Math.max(...c.docs.map((row) => row.at ?? 0)) : null,
    ...(c.source ? { source: c.source } : {}),
    ...(c.build ? { build: buildAnswer(c.build) } : {}),
  })

  // The pointer's version, not the newest stored one: an undo moves the pointer back and leaves the
  // versions above it stored but unreachable, as the plugin does. The canvas's data rides the
  // answer, ordered as the host orders it.
  const full = (c) => {
    const current = c.versions.find((v) => v.version === c.version)
    const earlier = below(c)
    return {
      ...summary(c),
      html: current?.html ?? "",
      tools: current?.tools ?? [],
      // The reader's answers ride the one-canvas answer: a record the list carries has no room for
      // them, and the options read the canvas they change.
      grants: c.grants ?? [],
      written_at: current?.at ?? c.at,
      can_undo: earlier !== null,
      // The oldest version the host still keeps, so the lane never works it out from a count.
      kept_from: c.versions.length ? Math.min(...c.versions.map((v) => v.version)) : c.version,
      ...(current?.restored_from ? { restored_from: current.restored_from } : {}),
      data: inOrder(c.docs),
      ...(c.builds ? { builds: true } : {}),
      // The build working now, as the plugin's one-canvas read answers it (`builds.read`): its
      // session, its phase and the line saying what it is doing.
      ...(c.build ? { build: buildAnswer(c.build) } : {}),
    }
  }

  // The record alone, plus whether a version sits under the drawn one: what the plugin's update route
  // answers, so a client that renamed or pinned a canvas keeps the page it already draws.
  const record = (c) => ({ ...summary(c), can_undo: below(c) !== null })

  return { canvases, bySession, summary, record, full, below, askedAt, say, note, stopRun }
}

/**
 * The picture a canvas's tile draws, as the plugin keeps one: a single inline image, made here from
 * the canvas's own name and version, so a tile is visibly that canvas's rather than a shared mark.
 */
function picture(canvas) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240"><rect width="320" height="240" fill="#0d2b22"/><rect x="24" y="28" width="272" height="120" rx="12" fill="#123d2f"/><circle cx="72" cy="188" r="10" fill="#2f7d5f"/><text x="96" y="194" fill="#7ee2b8" font-family="ui-sans-serif, sans-serif" font-size="20">${escapeHtml(canvas.title).slice(0, 24)}</text></svg>`
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`
}

/**
 * The line a build's phase says while it is in it, as `builds.py`'s ACTIVITY says it: the five
 * phases the host records, worded as the host words them. A lane drawn against this mock says what
 * a real host's lane says, so a copy that drifts is a copy a reader is shown.
 */
const ACTIVITY = {
  planning: "Planning the change",
  waiting: "Waiting for your approval",
  building: "Building the page",
  checking: "Checking the rendered page",
  publishing: "Publishing the version",
}

/**
 * How long the mock's check takes. A visit's window is half-open in whole seconds (the app floors
 * both edges), so a check that ended in the second it began would hold no turn at all: the publish
 * that follows is held a beat, and the report it wrote is in the visit's window. The beat is also
 * the window a flow reads the lane in while the build works, so it is long enough for a browser to
 * be in it.
 */
const CHECK_MS = 3000

/**
 * What the mock's check answered: this host has no browser, so the one thing it can read is the page
 * it just wrote, and the page it writes always holds its heading and its box. The report names the
 * version it read, so one build's step is told from another's in a lane's sheet.
 */
function checkOf(version) {
  const words = [
    CHECK_OPENING,
    "",
    "Tests:",
    `- version ${version} drew its heading and its box: passed`,
    "",
    "Fix what failed and write the page again, or reply with the change summary if nothing " +
      "needs changing.",
  ].join("\n")
  return { flag: "passing", words }
}

/** The line the plugin's report opens on (`builds.REPORT_OPENING`), which the app draws it by. */
const CHECK_OPENING = "The canvas's draft was checked on the rendered page."

function place(build, phase, at) {
  const open = build.steps.findLast((step) => step.end === undefined)
  if (open?.phase !== phase) {
    if (open) open.end = at
    build.steps.push({ phase, start: at })
  }
  build.phase = phase
  build.activity = ACTIVITY[phase] ?? null
  build.at = at
}

function openBuild(store, canvas, request) {
  if (!canvas.builds) return
  // A turn already working on the canvas opened its build as it started, so its end carries on in it.
  if (canvas.build) return
  const at = Date.now()
  const asked = Math.min(store.askedAt(canvas) ?? at, at)
  canvas.build = {
    id: `b_${randomUUID().slice(0, 8)}`,
    // This mock holds no session of a build's own: a canvas's work runs in its chat.
    session: canvas.session_id,
    phase: "planning",
    activity: ACTIVITY.planning,
    requests: [typeof request === "string" && request ? request : canvas.prompt],
    steps: [{ phase: "planning", start: asked }],
    at,
    created_at: asked,
  }
  place(canvas.build, "building", at)
}

/**
 * The build working now, as the lane's listing answers it: the same row a published build is, with
 * the visits it has made so far and nothing it has not published yet.
 */
function workingRow(build) {
  return {
    id: build.id,
    session: build.session,
    phase: build.phase,
    activity: build.activity ?? null,
    requests: build.requests,
    summary: null,
    flag: null,
    version: null,
    steps: build.steps,
    at: build.at,
    created_at: build.created_at,
  }
}

/**
 * Checks the working build, then publishes what it wrote as one version, as builds.py does: the page
 * moves only when the check is over, so a Stop before then leaves it where it was.
 */
function publishBuild(store, canvas, edited) {
  const build = canvas.build
  // A second write while the check runs is this build's too, and the version carries the newest.
  const checking = build.edited !== undefined
  build.edited = edited
  if (checking) return
  const at = Date.now()
  place(build, "checking", at)
  const check = checkOf(canvas.version + 1)
  build.steps.at(-1).flag = check.flag
  store.say(canvas, check.words)
  setTimeout(() => {
    if (canvas.build !== build) return
    const edited = build.edited
    commitVersion(canvas, edited)
    const done = Date.now()
    place(build, "publishing", done)
    build.steps.at(-1).end = done
    canvas.buildRows.unshift({
      id: build.id,
      session: build.session,
      phase: "published",
      activity: null,
      requests: build.requests,
      summary: edited
        ? `The page now says ${edited.replace(/[.!?]+$/, "")}.`
        : "The page is written.",
      flag: check.flag,
      version: canvas.version,
      steps: build.steps,
      at: done,
      created_at: build.created_at,
    })
    canvas.build = null
    store.note("canvas", canvas.session_id)
  }, CHECK_MS)
}

/**
 * Writes the canvas's next version, as `canvases.py`'s `_commit` does: the page is built from what
 * the version was asked to say, on top of every version kept (ADR 0177). The canvas's data — the
 * box, the count — sits outside the versions, so a new one opens with what the reader left.
 */
function commitVersion(canvas, edited) {
  canvas.version += 1
  canvas.at = Date.now()
  canvas.versions = canvas.versions.filter((one) => one.version < canvas.version)
  canvas.image = picture(canvas)
  canvas.versions.push({
    version: canvas.version,
    html: page(canvas.prompt, canvas.title, canvas.version, edited),
    tools: canvas.tools,
  })
  if (canvas.versions.length > KEEP) canvas.versions.shift()
}

/** A write: the open build's to check and publish, or a version at once where the canvas has none. */
function writeVersion(store, canvas, words) {
  const edited = typeof words === "string" ? words.replace(/\s+/g, " ").trim().slice(0, 200) : ""
  if (canvas.build) publishBuild(store, canvas, edited)
  else commitVersion(canvas, edited)
}

/**
 * A turn starting in a canvas's own chat: the build opens now, as the plugin opens one when a request
 * reaches the canvas, so a screen sees it working for as long as the turn runs, and Stop can end the
 * run it names.
 */
export function startCanvasTurn(store, sessionId, words, runId) {
  const canvas = store.bySession.get(sessionId)
  if (!canvas?.builds) return
  openBuild(store, canvas, words)
  if (canvas.build) canvas.build.runId = runId
  store.note("canvas", canvas.session_id)
}

/**
 * The version a turn in a canvas's own chat writes: the mock's stand-in for the bot calling
 * `canvas_edit`, the tool a real canvas session is equipped with (`canvases.py`).
 */
export function editCanvasSession(store, sessionId, words) {
  const canvas = store.bySession.get(sessionId)
  if (!canvas) return null
  openBuild(store, canvas, words)
  writeVersion(store, canvas, words)
  return canvas
}

const GALLERY_PAGE = (title, body) =>
  `<!doctype html><html><head><title>${title}</title></head><body style="font-family:system-ui;padding:24px"><h1>${title}</h1><p>${body}</p></body></html>`
/** What the store's index would list, each with the page it installs. */
const GALLERY = [
  {
    slug: "habit-tracker",
    title: "Habit tracker",
    summary: "Tick off each day you kept a habit, and see your streaks.",
    category: "Personal",
    version: "1.0.0",
    size: 18_420,
    mark: null,
    image: null,
    tools: [],
    requires: { plugin: "0.129.0" },
    html: GALLERY_PAGE("Habit tracker", "Tick off a day."),
  },
  {
    slug: "tip-splitter",
    title: "Tip splitter",
    summary: "Split a restaurant bill and its tip between friends.",
    category: "Money",
    version: "1.2.0",
    size: 9_100,
    mark: null,
    image: null,
    tools: [],
    requires: { plugin: "0.129.0" },
    html: GALLERY_PAGE("Tip splitter", "Split the bill."),
  },
  {
    slug: "kanban-board",
    title: "Kanban board",
    summary: "Cards in columns, dragged from To do to Done.",
    category: "Work",
    version: "2.0.0",
    size: 31_800,
    mark: null,
    image: null,
    tools: [],
    needs: "99.0.0",
    requires: { plugin: "99.0.0" },
    html: GALLERY_PAGE("Kanban board", "Drag a card."),
  },
]

/** A newer version the store has published since the mock started, by slug (`POST /__mock/gallery`),
 * laid over the seeded entry so a flow's publish never outlives it. */
const PUBLISHED = new Map()
/** The seeded entries by slug, so a read is one lookup rather than a walk per entry. */
const BY_SLUG = new Map(GALLERY.map((entry) => [entry.slug, entry]))
const listed = (slug) => {
  const entry = BY_SLUG.get(slug)
  return entry && { ...entry, ...(PUBLISHED.get(slug) ?? {}) }
}
/** The plugin the mock's host reports (`mock-hermes.mjs` reads the same variable). */
const PLUGIN_VERSION = process.env.MOCK_PLUGIN_VERSION || "0.29.1"
/** The store's rule for a version being past another (`gallery.is_newer`): by number where both
 * read as one, else wherever they differ. */
const versionTuple = (value) => {
  const found = /^(\d+)\.(\d+)\.(\d+)/.exec(String(value).trim())
  return found ? found.slice(1).map(Number) : null
}
const past = (ahead, held) => {
  for (let at = 0; at < 3; at += 1) if (ahead[at] !== held[at]) return ahead[at] > held[at]
  return false
}
const isNewer = (latest, current) => {
  const ahead = versionTuple(latest)
  const held = versionTuple(current)
  return ahead && held ? past(ahead, held) : latest !== current
}
/** What an entry's `requires.plugin` means for this host (`canvas_transfer.needs_newer`): a
 * requirement that doesn't read as a version is never newer, which is the opposite fallback. */
const needsNewer = (requires, held) => {
  const needed = versionTuple(requires)
  const mine = versionTuple(held)
  return Boolean(needed && mine && past(needed, mine))
}

export async function handleCanvas(
  req,
  res,
  path,
  { json, readBody, noteEvent, sessions, openChat, mcpServers },
  store,
) {
  const gallery =
    path === "/api/plugins/gots/gallery" ||
    path === "/api/plugins/gots/gallery/install" ||
    path === "/__mock/gallery"
  if (!path.startsWith("/api/plugins/gots/canvases") && !gallery) return false
  const { canvases, bySession, summary, full, below } = store
  const fail = (status, message, code) =>
    json(res, status, { error: { message, ...(code ? { code } : {}) } })
  /** A foreign canvas at version 1 with its chat, as an import and a Gallery install both make one. */
  const importAsForeign = ({ title, html, tools, mark, docs, summary, profileId, source }) => {
    const canvas = newCanvas({ title, prompt: "", version: 1, versions: [], tools })
    canvas.versions = [{ version: 1, html, tools, at: canvas.at, summary }]
    canvas.builds = true
    canvas.foreign = true
    if (source) canvas.source = source
    if (mark) canvas.mark = mark
    canvas.docs = docs.map((one) => ({
      collection: one.collection,
      id: one.id,
      doc: one.doc,
      at: canvas.at,
    }))
    canvases.set(canvas.id, canvas)
    bySession.set(canvas.session_id, canvas)
    openChat?.({
      chatId: canvas.chat_id,
      sessionId: canvas.session_id,
      profileId: profileId ?? null,
      title,
      canvasId: canvas.id,
      at: canvas.at,
    })
    noteEvent("canvas", canvas.session_id)
    return { ...full(canvas), documents: canvas.docs.length }
  }
  // The mock's entries carry no hash, since nothing here fetches a package.
  if (path === "/api/plugins/gots/gallery") {
    json(res, 200, {
      object: "gots.gallery",
      canvases: GALLERY.map(({ slug }) => {
        const { html: _, ...entry } = listed(slug)
        return entry
      }),
    })
    return true
  }
  if (path === "/api/plugins/gots/gallery/install" && req.method === "POST") {
    const body = await readBody(req)
    const entry = listed(body?.slug)
    if (!entry) return (fail(404, "The Gallery has no canvas by that name."), true)
    json(res, 201, {
      object: "gots.canvas",
      canvas: importAsForeign({
        title: entry.title,
        html: entry.html,
        tools: entry.tools ?? [],
        mark: entry.mark,
        docs: [],
        summary: "Installed from the Gallery.",
        profileId: body?.profile_id,
        source: { store: "https://mock.gallery", slug: entry.slug, version: entry.version, commit: "mock" },
      }),
    })
    return true
  }
  if (path === "/__mock/gallery" && req.method === "POST") {
    const body = (await readBody(req)) ?? {}
    const entry = GALLERY.find((one) => one.slug === body.slug)
    if (!entry || (body.version !== null && typeof body.version !== "string"))
      return (fail(400, "Name a slug and a version, or null to reset it."), true)
    if (body.version === null) PUBLISHED.delete(entry.slug)
    else
      PUBLISHED.set(entry.slug, {
        version: body.version,
        html: GALLERY_PAGE(entry.title, `Version ${body.version}.`),
        ...(Array.isArray(body.tools) ? { tools: body.tools } : {}),
      })
    json(res, 200, { ok: true })
    return true
  }
  const query = new URL(req.url ?? "/", "http://mock").searchParams
  const docsNone = query.get("docs") === "none"
  /** The tail every version the lane keeps shares: the record moves onto a new number, the page is
   * written, the lane gets its row, and the canvas answers as it now is (restoreTo and the Gallery
   * update both end here, as `canvases._store` and `_written` do on the host). */
  const publishNext = (canvas, { version, lane }) => {
    canvas.version += 1
    canvas.at = Date.now()
    canvas.versions.push({ ...version, version: canvas.version })
    if (canvas.versions.length > KEEP) canvas.versions.shift()
    if (canvas.builds && lane) {
      canvas.buildRows.unshift({
        phase: "published",
        activity: null,
        requests: [],
        flag: null,
        ...lane,
        id: `${lane.kind}-${canvas.version}`,
        version: canvas.version,
        at: canvas.at,
        created_at: canvas.at,
      })
      canvas.buildRows = canvas.buildRows.filter(
        (row) => !(row.restored_from || row.updated_to) || row.version > canvas.version - KEEP,
      )
    }
    noteEvent("canvas", canvas.session_id)
    const answer = full(canvas)
    if (docsNone) delete answer.data
    json(res, 200, { object: "gots.canvas", canvas: answer })
  }
  // A Gallery canvas's update (gallery.py `check`/`update`): the newer version the store lists, and
  // its page written as the next version — refused while a build works, as the plugin refuses it.
  const updating = /^\/api\/plugins\/gots\/canvases\/([^/]+)\/update$/.exec(path)
  if (updating) {
    const canvas = canvases.get(decodeURIComponent(updating[1]))
    if (!canvas) return (fail(404, "There is no such canvas."), true)
    if (!canvas.source) return (fail(409, "This canvas didn't come from the Gallery."), true)
    const entry = listed(canvas.source.slug)
    const moved = entry && isNewer(entry.version, canvas.source.version)
    const needed = entry && needsNewer(entry.requires?.plugin, PLUGIN_VERSION)
    if (req.method !== "POST") {
      json(res, 200, {
        object: "gots.canvas_update",
        current: canvas.source.version,
        listed: Boolean(entry),
        ...(moved ? { latest: entry.version } : {}),
        ...(moved && needed ? { needs: entry.requires.plugin } : {}),
      })
      return true
    }
    if (!entry) return (fail(404, "The Gallery no longer lists this canvas."), true)
    if (!moved) return (fail(409, `This canvas is already version ${canvas.source.version}.`), true)
    if (needed)
      return (fail(409, `This version needs plugin ${entry.requires.plugin} or newer.`), true)
    if (canvas.build)
      return (fail(409, "A build is working on this canvas. Update it once the build has finished."), true)
    const summary = `Updated from the Gallery to version ${entry.version}.`
    canvas.source = { ...canvas.source, version: entry.version }
    canvas.foreign = true
    publishNext(canvas, {
      version: { html: entry.html, tools: entry.tools ?? [], summary },
      lane: { kind: "update", summary, updated_to: entry.version },
    })
    return true
  }
  /** Whether the version the pointer names declared ``tool``. */
  const declared = (canvas, tool) => {
    const current = canvas.versions.find((v) => v.version === canvas.version)
    return (current?.tools ?? []).includes(tool)
  }

  // A collection and a document id are names the page sends, as the plugin checks them: 1 to 64
  // characters, with no control character.
  const name = (value, what) => {
    if (typeof value !== "string" || !value || [...value].length > NAME_CHARS) {
      return { error: `A document's ${what} is a name of 1 to ${NAME_CHARS} characters.` }
    }
    for (const character of value) {
      const code = character.codePointAt(0)
      if (code < 32 || code === 127) {
        return { error: `A document's ${what} can't hold a control character.` }
      }
    }
    return { name: value }
  }

  // A page's own data: the canvas's store, written without consent, as the plugin's call route
  // answers it. The cap is the whole of a canvas's data and a write past it is refused whole.
  const call = /^\/api\/plugins\/gots\/canvases\/([^/]+)\/call$/.exec(path)
  if (call) {
    const canvas = canvases.get(decodeURIComponent(call[1]))
    if (!canvas) {
      fail(404, "There is no such canvas.")
      return true
    }
    if (req.method !== "POST") {
      fail(405, "A page's call is a POST.")
      return true
    }
    const body = (await readBody(req)) ?? {}
    const shape = body.shape
    const args = body.args && typeof body.args === "object" ? body.args : {}
    // The host's four free reads (ADR 0114): no declaration and no consent, answered from what the
    // mock holds, with a stub account and one routine so a page has something to draw.
    // Each read answers the shape the app's own screens draw: a provider's usage, a routine per job
    // as the host projects one, the projects, and this bot's chats newest first.
    const reads = {
      usage: () => ({
        provider: "anthropic",
        plan: "Pro",
        windows: [
          { label: "Session", used_percent: 12, resets_at: null, detail: null, scope: "account" },
        ],
      }),
      routines: () => ({
        routines: [
          {
            id: "r_morning",
            name: "Morning brief",
            enabled: true,
            schedule_display: "Every day at 8",
          },
        ],
      }),
      projects: () => ({ projects: [] }),
      sessions: () => ({ sessions: (sessions ? sessions() : []).slice(0, 50) }),
    }
    const read = typeof shape === "string" && Object.hasOwn(reads, shape) ? reads[shape] : undefined
    if (read) {
      // A foreign page's read waits on the reader's answer under `host.<shape>`, as the plugin's
      // `may_read` decides; a page this bot wrote reads freely.
      if (canvas.foreign) {
        const answer = (canvas.grants ?? []).find((row) => row.tool === hostGrant(shape))
        if (!answer) {
          fail(
            403,
            `This canvas came from outside this bot, so reading its ${shape} waits on the user's answer.`,
            "consent_required",
          )
          return true
        }
        if (!answer.allowed) {
          fail(403, `The user did not allow this canvas to read its bot's ${shape}.`, "denied")
          return true
        }
      }
      json(res, 200, { object: "gots.canvas.call", result: read() })
      return true
    }
    // A declared tool: refused undeclared, then asked about, then refused or called as the reader
    // answered. The codes match the plugin's, so the app's consent hold is exercised by the mock.
    if (typeof shape === "string" && shape.includes(".") && !shape.startsWith("data.")) {
      const tool = shape
      if (!declared(canvas, tool)) {
        fail(403, `This canvas never declared ${tool}.`, "not_declared")
        return true
      }
      const answer = (canvas.grants ?? []).find((row) => row.tool === tool)
      if (!answer) {
        fail(
          403,
          `This canvas's page was never allowed to call ${tool}: its first call is the user's to answer.`,
          "consent_required",
        )
        return true
      }
      if (!answer.allowed) {
        fail(403, `The user did not allow this canvas's page to call ${tool}.`, "denied")
        return true
      }
      json(res, 200, {
        object: "gots.canvas.call",
        result: { tool, query: typeof args.q === "string" ? args.q : null, hits: [] },
      })
      return true
    }
    if (shape !== "data.put" && shape !== "data.remove") {
      fail(501, `This host cannot call ${JSON.stringify(shape)} for a canvas.`)
      return true
    }
    const collection = name(args.collection, "collection")
    if (collection.error) {
      fail(400, collection.error)
      return true
    }
    const id = name(args.id, "id")
    if (id.error) {
      fail(400, id.error)
      return true
    }
    if (shape === "data.remove") {
      const removed = canvas.docs.some(
        (row) => row.collection === collection.name && row.id === id.name,
      )
      canvas.docs = canvas.docs.filter(
        (row) => row.collection !== collection.name || row.id !== id.name,
      )
      // Every device with this canvas open sweeps it again, as the plugin notes a write that moved a row.
      if (removed) noteEvent("canvas_docs", canvas.session_id)
      json(res, 200, {
        object: "gots.canvas.call",
        result: { collection: collection.name, id: id.name, removed },
      })
      return true
    }
    // A stored null is a value, so whether a document was sent decides rather than what it holds.
    const doc = "doc" in args ? args.doc : null
    const value = JSON.stringify(doc)
    if (value === undefined) {
      fail(
        400,
        "A document has to be JSON: a canvas's data is stored as JSON, so every value in a " +
          "document has to be one.",
      )
      return true
    }
    let size = Buffer.byteLength(value, "utf8")
    for (const row of canvas.docs) {
      if (row.collection === collection.name && row.id === id.name) continue
      size += Buffer.byteLength(row.collection, "utf8") + Buffer.byteLength(row.id, "utf8")
      size += Buffer.byteLength(JSON.stringify(row.doc), "utf8")
    }
    size += Buffer.byteLength(collection.name, "utf8") + Buffer.byteLength(id.name, "utf8")
    if (size > DATA_BYTES) {
      fail(
        400,
        `A canvas's data is capped at 1 MB; this write would make it ${Math.ceil(size / 1024)} KB. Remove something first.`,
      )
      return true
    }
    const result = {
      collection: collection.name,
      id: id.name,
      doc: JSON.parse(value),
      at: Date.now(),
    }
    canvas.docs = [
      ...canvas.docs.filter((row) => row.collection !== collection.name || row.id !== id.name),
      result,
    ]
    noteEvent("canvas_docs", canvas.session_id)
    json(res, 200, { object: "gots.canvas.call", result })
    return true
  }

  // The reader's answer about a declared tool, kept on the canvas for every device, as the plugin's
  // own grants route does. The answer is the canvas as it now is, so the options redraw at once.
  const grants = /^\/api\/plugins\/gots\/canvases\/([^/]+)\/grants$/.exec(path)
  if (grants) {
    const canvas = canvases.get(decodeURIComponent(grants[1]))
    if (!canvas) {
      fail(404, "There is no such canvas.")
      return true
    }
    if (req.method !== "POST") {
      fail(405, "A grant is a POST.")
      return true
    }
    const body = (await readBody(req)) ?? {}
    if (typeof body.tool !== "string" || !body.tool) {
      fail(400, "A grant names the tool it answers for.")
      return true
    }
    // A foreign page's read of the bot's own is answered under its host grant without being
    // declared, as the plugin's `grant` takes it.
    if (
      !(canvas.foreign && isHostGrant(body.tool)) &&
      !declared(canvas, body.tool) &&
      !(canvas.grants ?? []).some((row) => row.tool === body.tool)
    ) {
      fail(403, `This canvas never declared ${body.tool}.`, "not_declared")
      return true
    }
    const granted = { tool: body.tool, allowed: Boolean(body.allow), at: Date.now() }
    canvas.grants = [
      ...(canvas.grants ?? []).filter((row) => row.tool !== body.tool),
      granted,
    ].sort((one, two) => (one.tool < two.tool ? -1 : 1))
    json(res, 200, { object: "gots.canvas.grant", grant: granted, grants: canvas.grants })
    return true
  }

  // A canvas as one file and back (canvas_transfer.py): the export is the page the record points
  // at, and an import is a foreign canvas at version 1 with no run queued.
  const exported = /^\/api\/plugins\/gots\/canvases\/([^/]+)\/export$/.exec(path)
  if (exported && req.method === "GET") {
    const canvas = canvases.get(decodeURIComponent(exported[1]))
    if (!canvas) return (fail(404, "There is no such canvas."), true)
    const current = canvas.versions.find((v) => v.version === canvas.version)
    if (!current)
      return (fail(409, "This canvas has no page yet, so there is nothing to export."), true)
    // One compact file, weighed once: the summary's size is the bytes an export with data ships.
    const file = (data) =>
      JSON.stringify({
        format: 1,
        kind: "gots-canvas",
        canvas: { title: canvas.title, ...(canvas.mark ? { mark: canvas.mark } : {}) },
        page: { html: current.html, tools: current.tools ?? [] },
        requires: { plugin: "0.129.0" },
        memory: "",
        tests: [],
        ...(data
          ? { data: canvas.docs.map(({ collection, id, doc }) => ({ collection, id, doc })) }
          : {}),
      })
    if (query.get("summary") === "1") {
      json(res, 200, {
        object: "gots.canvas.export",
        summary: {
          documents: canvas.docs.length,
          bytes: Buffer.byteLength(file(true)),
          max_bytes: 9 * 1024 * 1024,
          max_docs: 20000,
        },
      })
      return true
    }
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
    })
    res.end(file(query.get("data") === "1"))
    return true
  }
  if (path === "/api/plugins/gots/canvases/import" && req.method === "POST") {
    const body = await readBody(req)
    const pkg = body?.package
    if (!pkg || pkg.kind !== "gots-canvas")
      return (fail(400, "This file isn't a Gots canvas."), true)
    if (pkg.format > 1)
      return (
        fail(
          400,
          "This canvas was exported by a newer Gots than this bot runs. Update the bot's plugin and import it again.",
        ),
        true
      )
    const html = pkg.page?.html
    if (typeof html !== "string" || !/^\s*<!doctype html/i.test(html))
      return (
        fail(400, "This canvas's page can't be imported: A canvas is a whole document."),
        true
      )
    const tools = Array.isArray(pkg.page?.tools) ? pkg.page.tools : []
    const made = importAsForeign({
      title: titleOf(pkg.canvas?.title ?? "Canvas"),
      html,
      tools,
      mark: typeof pkg.canvas?.mark === "string" ? pkg.canvas.mark : null,
      docs: Array.isArray(pkg.data) ? pkg.data : [],
      summary: "Imported from a file.",
      profileId: body?.profile_id,
    })
    json(res, 201, {
      object: "gots.canvas",
      canvas: made,
      // The host's rule: a tool's server is the part before its first dot.
      unmet_tools: mcpServers
        ? tools.filter((tool) => !mcpServers().includes(tool.split(".")[0]))
        : null,
    })
    return true
  }

  if (path === "/api/plugins/gots/canvases") {
    if (req.method === "GET") {
      const list = [...canvases.values()].sort((a, b) => b.at - a.at).map(summary)
      json(res, 200, { object: "gots.canvases", canvases: list })
      return true
    }
    const body = await readBody(req)
    {
      const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : ""
      if (!prompt) return (fail(400, "A canvas needs a prompt to build it from."), true)
      const title = titleOf(prompt)
      // The chat the canvas is edited in is the one `new_chats.open_thread` makes: an app-kind id, a
      // session named for it, the canvas's own name marked `titleEdited`, and `canvasId` so no list
      // or card ever draws it (canvases.py's `create`).
      const canvas = newCanvas({
        title,
        prompt,
        version: 0,
        versions: [],
        // One declared tool, so the canvas's options have a row and a page that calls it (from a
        // devtools console, or a canvas someone edits) meets the consent dialog.
        tools: ["files.search"],
      })
      // The app says this canvas's requests are builds when it knows the feature (ADR 0170), and the
      // mock answers it: its lane then draws builds, and each version it writes is one of them.
      canvas.builds = body?.builds === true
      openBuild(store, canvas, prompt)
      const { chat_id: chatId } = canvas
      canvases.set(canvas.id, canvas)
      bySession.set(canvas.session_id, canvas)
      openChat?.({
        chatId,
        sessionId: canvas.session_id,
        profileId: body?.profile_id ?? null,
        title,
        canvasId: canvas.id,
        opener: prompt,
        at: canvas.at,
      })
      // The gap is what lets a wide screen draw version 0 — the Canvas icon over "Canvas is building…"
      // — before the page lands, with room for a phone to reach its chat's edit screen in the meantime.
      setTimeout(() => {
        // A first build stopped before it wrote anything leaves the canvas with no page.
        if (canvas.builds && !canvas.build) return
        writeVersion(store, canvas)
        noteEvent("canvas", canvas.session_id)
      }, 2500)
      json(res, 202, { object: "gots.canvas", canvas: full(canvas) })
      return true
    }
  }

  // A restore copies a kept version forward as the next one, and Undo is a restore of the version
  // before (ADR 0177, `canvases.restore`): refused while a build works, or for the version drawn.
  // A restore copies a kept version forward as the next one, and Undo is a restore of the version
  // before (ADR 0177, `canvases.restore`), refused in the plugin's order: the version drawn, then
  // one no longer kept, then a build at work. `?docs=none` leaves the canvas's data off the answer.
  const restoreTo = (canvas, number) => {
    if (number === canvas.version) {
      fail(409, `Version ${number} is the one this canvas draws now.`)
      return
    }
    const source = canvas.versions.find((v) => v.version === number)
    if (!source) {
      fail(404, `Version ${number} is no longer kept.`)
      return
    }
    if (canvas.build) {
      fail(409, "A build is working on this canvas. Restore a version once it has finished.")
      return
    }
    publishNext(canvas, {
      version: { ...source, restored_from: number },
      lane: { kind: "restore", summary: `Restored version ${number}.`, restored_from: number },
    })
  }

  const undo = /^\/api\/plugins\/gots\/canvases\/([^/]+)\/undo$/.exec(path)
  if (undo) {
    const canvas = canvases.get(decodeURIComponent(undo[1]))
    if (!canvas) {
      fail(404, "There is no such canvas.")
      return true
    }
    if (req.method !== "POST") {
      fail(405, "Undo is a POST.")
      return true
    }
    const earlier = below(canvas)
    if (earlier === null) {
      fail(409, "This canvas has no earlier version to undo to.")
      return true
    }
    restoreTo(canvas, earlier)
    return true
  }

  const kept = /^\/api\/plugins\/gots\/canvases\/([^/]+)\/versions\/([^/]+)(\/restore)?$/.exec(path)
  if (kept) {
    const canvas = canvases.get(decodeURIComponent(kept[1]))
    if (!canvas) {
      fail(404, "There is no such canvas.")
      return true
    }
    const number = Number(kept[2])
    if (!Number.isInteger(number) || number < 1) {
      fail(400, `A version is a whole number from 1; '${kept[2]}' is not one.`)
      return true
    }
    if (kept[3]) {
      if (req.method !== "POST") fail(405, "A restore is a POST.")
      else restoreTo(canvas, number)
      return true
    }
    const found = canvas.versions.find((v) => v.version === number)
    if (!found) {
      fail(404, `Version ${number} is no longer kept.`)
      return true
    }
    json(res, 200, {
      object: "gots.canvas.version",
      version: {
        version: number,
        html: found.html,
        tools: found.tools ?? [],
        written_at: found.at ?? canvas.at,
        ...(found.restored_from ? { restored_from: found.restored_from } : {}),
        current: number === canvas.version,
      },
    })
    return true
  }

  // A build's approve and stop (ADR 0170, G6). Stop ends the working build with nothing published,
  // as builds.py's `stop` does, and stops the run it names. This mock never makes a plan wait, so
  // approve answers the plugin's refusal for a build whose plan isn't waiting.
  const build = /^\/api\/plugins\/gots\/canvases\/([^/]+)\/build\/(approve|stop)$/.exec(path)
  if (build) {
    const canvas = canvases.get(decodeURIComponent(build[1]))
    if (!canvas) {
      fail(404, "There is no such canvas.")
      return true
    }
    if (req.method !== "POST") {
      fail(405, "A build's approve and stop are POSTs.")
      return true
    }
    const open = canvas.build
    if (!open) {
      fail(409, "This canvas has no build open.")
      return true
    }
    if (build[2] === "approve") {
      fail(409, "This build's plan isn't waiting for approval.")
      return true
    }
    const at = Date.now()
    place(open, "stopped", at)
    open.steps.at(-1).end = at
    canvas.build = null
    canvas.buildRows.unshift({ ...workingRow(open), phase: "stopped", activity: null, at })
    if (open.runId) store.stopRun?.(open.runId)
    noteEvent("canvas", canvas.session_id)
    json(res, 200, { object: "gots.canvas.build", build: { ...workingRow(open), phase: "stopped" } })
    return true
  }

  const buildsPath = /^\/api\/plugins\/gots\/canvases\/([^/]+)\/builds$/.exec(path)
  if (buildsPath) {
    const canvas = canvases.get(decodeURIComponent(buildsPath[1]))
    if (!canvas) {
      fail(404, "There is no such canvas.")
      return true
    }
    if (req.method !== "GET") {
      fail(405, "A canvas's builds are a GET.")
      return true
    }
    // A canvas from before builds answers an empty list rather than a refusal: its lane falls back to
    // its own chat, which is what the app draws for a record with no `builds` flag anyway. The build
    // working now is a row of the list too, as `builds.py`'s `builds_of` answers every build the
    // canvas has: the lane draws the block it is in while it works, and a list of finished ones alone
    // would leave that block undrawn until the build ended. Publishing moves the same row into the
    // published list, so no build is drawn twice.
    json(res, 200, {
      object: "gots.canvas.builds",
      builds: [...(canvas.build ? [workingRow(canvas.build)] : []), ...(canvas.buildRows ?? [])],
    })
    return true
  }

  const match = /^\/api\/plugins\/gots\/canvases\/([^/]+)$/.exec(path)
  if (!match) return false
  const canvas = canvases.get(decodeURIComponent(match[1]))
  if (!canvas) {
    fail(404, "There is no such canvas.")
    return true
  }

  if (req.method === "POST") {
    const body = (await readBody(req)) ?? {}
    if (
      !["title", "pinned", "archived", "vault", "image", "mark", "foreign"].some(
        (field) => field in body,
      )
    ) {
      fail(
        400,
        "A canvas's update names what changes: a title, pinned, archived, vault, image, mark, or foreign.",
      )
      return true
    }
    if ("foreign" in body) {
      if (body.foreign !== false) {
        fail(
          400,
          "A canvas becomes foreign only when it is imported; trusting one is foreign false.",
        )
        return true
      }
      canvas.foreign = false
      // Trusting it lets go of the answers its reads were asked under, as the plugin does.
      canvas.grants = (canvas.grants ?? []).filter((row) => !isHostGrant(row.tool))
    }
    if ("title" in body) {
      if (typeof body.title !== "string" || !body.title.trim()) {
        fail(400, "A canvas's title is a line of text; this one is blank.")
        return true
      }
      const title = body.title.trim()
      canvas.title = titleOf(title)
    }
    for (const field of ["pinned", "archived", "vault"]) {
      if (!(field in body)) continue
      if (typeof body[field] !== "boolean") {
        fail(
          400,
          `A canvas's ${field} is true or false; this one is ${JSON.stringify(body[field])}.`,
        )
        return true
      }
      canvas[field] = body[field]
    }
    if ("image" in body) {
      if (typeof body.image !== "string" || (body.image && !body.image.startsWith("data:image/"))) {
        fail(400, "A canvas's image is an inline picture, as a data URL.")
        return true
      }
      canvas.image = body.image || null
    }
    // The host's own rule (`canvases.py`'s `_mark`): one lucide icon's name or one emoji. An empty
    // string clears it.
    if ("mark" in body) {
      if (typeof body.mark !== "string" || !isMark(body.mark)) {
        fail(
          400,
          "A canvas's mark is one icon's name, as lucide writes it, or one emoji — not a word.",
        )
        return true
      }
      canvas.mark = body.mark || null
    }
    canvas.at = Date.now()
    noteEvent("canvas", canvas.session_id)
    json(res, 200, { object: "gots.canvas", canvas: store.record(canvas) })
    return true
  }

  if (req.method === "DELETE") {
    canvases.delete(canvas.id)
    bySession.delete(canvas.session_id)
    noteEvent("canvas", canvas.session_id)
    json(res, 200, { object: "gots.canvas.deleted", deleted: true, id: canvas.id })
    return true
  }

  if (req.method !== "GET") {
    fail(405, "A canvas is read with a GET, changed with a POST and removed with a DELETE.")
    return true
  }
  json(res, 200, { object: "gots.canvas", canvas: full(canvas) })
  return true
}
