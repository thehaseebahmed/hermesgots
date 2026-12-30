// Dev-only stand-in for the Hermes Agent API server (port 8642). It speaks the same wire format
// as gateway/platforms/api_server*.py: chat.completion.chunk frames plus the named SSE events
// `hermes.tool.progress`, `hermes.status` and `approval.request`, and answers approvals on
// POST /v1/runs/{id}/approval. Mention "clean" or "delete" in a message to trigger an approval.
// Cron jobs live on /api/jobs, and their past runs on GET /api/plugins/gots/cron/runs, like a
// Hermes with the Gots plugin (MOCK_NO_PLUGIN=1 leaves it out). As on Hermes, the plugin isn't
// served under /p/<profile>/ (a profile's bot reaches it at /api/plugins/gots/p/<profile>/..., where
// the chat list and the project list are the profile's own and the rest is shared), and an unknown
// route's 404 carries no CORS headers.
// The plugin also keeps the chat list (GET and POST /api/plugins/gots/chats, newer record wins) and
// answers a chat's own source on POST /api/plugins/gots/sessions/{id}/label, writing nothing: the
// host's session authority refuses an API turn onto a session row another surface owns, so a Gots
// label there would make the chat un-runnable. Its
// GET /api/plugins/gots/sessions/{id}/context reports a keyed session's latest model call, and
// GET /api/plugins/gots/mcp serves the Bot's MCP servers the Bot's editor lists in its MCP tab
// (name, state, source, and the Host's own reason on a failed one; MOCK_MCP=off is a Hermes whose
// plugin can't).
// GET /api/plugins/gots/usage?provider=… serves two windows (Session + Weekly) whose
// used_percent is MOCK_USAGE_PERCENT (default 94 so the composer banner shows; 0 → no windows), and
// one Ollama Cloud account's monthly allowance with a purchased-credits detail when the provider is
// ollama-cloud (the picker lists that provider too). A read carrying &percent=N sets that figure for
// every later read — and &percent= clears it — so a flow can move an account from approaching to
// out without restarting the mock.
// Files a message carries come from GET /api/plugins/gots/media?path=…, whatever their type: a
// .png (a chart) or one that isn't there, a .pdf or .md shown in place, a .zip handed over as a
// download named as the file. Saying "image" has the agent answer with a MEDIA tag: one for the
// chart it serves and one for a file that isn't there.
// The Library tab reads a project's filed files from GET projects/{id}/library (every session's,
// merged by folder) and a session's own from GET sessions/{id}/library (the outputs pill counts
// them); tapping a file opens it from the URL the media route signs for it.
// It lists Hermes Projects on GET /api/plugins/gots/projects. GET /api/plugins/gots/github and
// github/repos stand in for the host's GitHub account (MOCK_NO_GITHUB=1 leaves it signed out).
// POST /api/plugins/gots/projects answers at once with a project that clones its repos in the
// background (1.5s each; a repo named like `fail` fails it, as does MOCK_FAIL_CLONE=1), and
// POST projects/{id}, projects/{id}/agents, projects/{id}/retry and projects/{id}/remove edit
// (name, description, archived, pinned), attach agents, retry and delete one. POST projects/{id}/repos clones another repo in (4s; a
// name like `fail` fails it) and POST …/repos/remove takes one out (2s); GET …/usage sums made-up
// usage. GET projects/{id}/tasks answers the project's ready tasks (the frontier AFK works: ready
// oldest first, claimed, blocked with the blocker) and 409s when the host has no GitHub account.
// GET projects/{id}/afk answers AFK's switch, kept per project in this process the way the plugin
// keeps it in its store,
// and the Prompt its work is told (the project's own words, or the plugin's default method);
// POST writes one of them — `{ on }` for the switch, the two skill names together for the pickers,
// `{ prompt }` for the Prompt,
// other.
// While a repo is being added, a new session's workspace is refused, and a session whose repo
// was removed is refused with the reason, which the workspace also reports as `blocked`.
// Chats are titled like Hermes does: a slice of the opener at once, a "model" title a moment later,
// readable on GET /api/sessions/{id}. POST /__mock/title-delay { ms } moves that landing (2000 by
// default); it is noted into the events ledger like the plugin's watcher notes it (stream.py), so a
// stream that was away replays it from its cursor. POST /__mock/events closes the open change
// streams, as a connection dying does; a flow holds the next one back with page.route.
// Say "draw a diagram" and the reply's mermaid fence is held open, its closer released by one POST
// /__mock/diagram and the words after it by a second: the code-before-frame state is one a flow
// reads rather than one it has to be quick enough to see.
// Sessions are keyed by X-Hermes-Session-Id when a key is sent,
// and their transcripts page back from GET /api/sessions/{id}/messages?order=latest&limit&offset.
// Say "plan" and the agent keeps a todo list with its todo_list tool as it works, which the plugin's
// GET /api/plugins/gots/sessions/{id}/todos reads back from a keyed session's transcript.
// Turns also run on POST /v1/runs, whose events replay from GET /v1/runs/{id}/events?last_seq=N and
// which keep going when the client drops, unlike a chat completion. Say "hold the start" and the
// turn's start is answered eight seconds late, while the turn itself starts at once: a screen that
// gives a send a breath rather than a read's fifteen seconds gives up before that answer, and one
// that sends the same message again under its own idempotency key is given the run it already has.
// Say "long" for a slow reply, and "fail" for a tool call that fails, or "fail the turn" for a run
// that ends with an error instead of an answer; "out of usage" is the same ending with a provider's
// refusal behind it, which the host writes its own notice for in the transcript, so a reader that
// has only the transcript still sees the turn failed (agent/turn_failure_copy.py). Say "tool
// placement" to replay a real turn whose
// tool rows rendered in the wrong place (add "report" for the longer work-log turn):
// scripts/fixtures/tool-placement.json holds both, with the placement each call really had. Say
// "marathon" for a turn longer than a transcript page: 40 steps of text and a tool call, quick at
// first and slow for the last 12, so a device can open the session while it runs ("sprint" and
// "relay": all quick).
// Say "think out loud" for the turn's working-out before any of its answer: three stretches of
// reasoning, paced, as a run's `reasoning.available` events or a completion's `reasoning_content`
// deltas, with two looks at the disk run back to back between them and no reply text anywhere
// between the two calls — so the thinking before them and the two stretches that follow each call
// are three runs that draw as one row above the one tool group the two calls made.
// Say "stall" as well and the turn then holds 2.5s with nothing else on the wire.
// Say "think at length" for the same working-out at ten paragraphs: one run, longer than a row is
// drawn tall, so a thread that opens it shows all of it and the thread has to scroll.
// Say "draw the interface" for a reply that carries one: an `openui-lang` block naming itself with
// `# id: sales` — a card, a table, a callout and two bar charts whose five-digit ticks have to fit
// the axes they label, one with both axis labels and one with none — the receipt under it long
// enough to scroll a phone's thread, then a patch block reusing that id (it changes the card and
// table in place, and draws nothing where it sits), then a block naming a component the library
// doesn't have — which draws as the code the model sent — and a closing line.
// Say "routine message" for a turn that ends in a routine's delivery: the host records one run for the
// routine, whose id is the session the run wrote, so the routines section draws a bar for it and that
// bar's screen reads the run's transcript at GET /api/sessions/{id}/messages (ADR 0210).
// Say "draw the map" for a reply whose block is a map: one `Map` of four labelled places on the
// north waterfront, each with its detail, and a summary — the receipt under it long enough to
// scroll a phone's thread past the map, so a scroll gesture has somewhere to go.
// Project sessions get a worktree in each of the project's repos on
// POST /api/plugins/gots/sessions/{id}/workspace (GET reads it back, POST …/mode changes the
// permission mode, POST …/workspace/remove removes the trees unless a turn mentioned "commit"). A
// POST may name the project's folder paths in `repos`; the record is narrowed to those repositories,
// a list naming none of them is refused, and a later POST keeps the record the first one made.
// plan mode the agent reads a little, writes a structured plan, leaves it pending and the workspace
// names the file the plugin would have saved it to (plan_file). Every session also gets a library
// folder (files_dir) the instructions tell the agent to file its generated files in, with the
// plugin's library_add tool. From its second turn, or one that
// says "ship", the agent opens the branch's PRs with the plugin's pull_request tool
// (GET …/sessions/{id}/prs reads them, newest first and the finished ones included; they are always
// drafts, and a later turn that says "ship" again opens another, its predecessor merged by
// then): "merge" or "close" in a turn sets the live one's state, "ready" marks it ready for review,
// a merge resolves the session in the
// chat list, and "break" fails their
// checks while "pending" runs them for a while before they pass. POST …/close (delete or discard)
// closes them and removes the trees like …/workspace/remove. POST …/merge is a person's Merge with
// the plugin's gates and words: a draft, failed or running checks are refused (409), anything else
// merges the live one. POST …/closes records one and answers
// 202 at once, GET …/closes reads the report, and GET /api/plugins/gots/closes lists the recent
// ones — MOCK_CLOSE_MS holds one open that long. MOCK_PRS_FAIL=1 (or
// POST /__mock/prs { fail }; or { session, checks } to move a session's live PR's checks with no
// turn and no event, as GitHub does) is a host that can't reach GitHub: …/prs answers an error rather than
// a list, so the app keeps the pull requests it already knows. GET /api/plugins/gots/runs/live lists the sessions with
// a run in flight, why each one waiting on the user waits, and which are still owed the wake turn of
// a finished subagent (`waking`, keyed like the runs — the window between the turn ending and the
// wake starting that the app must never read as the session at rest); POST /__mock/wake { delay }
// holds that wake back so a flow can watch the window. …/sessions/{id}/queue holds what
// the app queued and starts it when the session's run ends, like plugin/outbox.py. The agent asks the user questions
// with Hermes's clarify tool, which the plugin serves on runs: say "ask" for one, "ask five" for
// five (plan mode asks before planning), "ask twice" for a call of two answered and then a second
// call of one, or "ask a lot" for one question with more choices than a
// phone's screen holds, the run carries
// `clarify.request` and waits, and POST /api/plugins/gots/runs/{id}/clarify answers it. The same
// event carries the prompt Hermes 0.22.5's own route answers, one question at a time (a `prompt_id`,
// with POST /v1/runs/{id}/clarify taking `{request_id, execution_generation, answer}`), so the new
// chat screen's question card can be driven here too. POST
// /__mock/clarify ends every pending question with no answer, like a window that closed on the user.
// POST /v1/runs/{id}/steer hands a running turn more from the user: like Hermes, it lands as a
// `display_kind: "steer"` user row after the next tool result, and one still unread when the turn
// ends comes back as the run's `pending_steer`. Say "long" for a turn with a tool call every few steps,
// or "long tool call" for one call that runs MOCK_LONG_TOOL_MS (15s), the steer read after it.
// MOCK_FIFO_RUNS=1 admits a run posted while another of its session runs as Hermes does: `queued`,
// with no row, until the one ahead ends.
// Say "delegate and ask" for a background delegation that outlives the turn: the `delegate_task`
// handle, the subagent it dispatched listed on GET /api/plugins/gots/sessions/{id}/agents as
// still running, and a question raised in its place in the composer while it works. One the user
// answers, the subagent's result is delivered into the transcript as core delivers it
// (`display_kind: "async_delegation_complete"`, a `user` row the app draws no thread message for —
// the finding is read in the subagent's sub-thread) and the plugin's wake run answers the
// notification as a turn of its own (#467, #471).
// POST /api/plugins/gots/sessions/{id}/attachments saves an attached file under the temp dir, and a
// message that carries attachments (inline images, `<attachment>` lines) gets a reply naming them.
// `{ prompt }` writes the Prompt a project's runs are told, and `{ prompt, prompt_id }` writes it as
// a copy of a library entry — the plain shape clears that source, as the entry a project picked goes
// when the user types over it. `{ pick_count }` is how many tasks its AFK holds at once, and the
// answer names all of them (oldest first) over the bot's own numbers: `pick_budget` and
// `holds_held`.
// GET/POST /api/plugins/gots/afk is the bot's own row, naming no project: `{ pick_budget }` is
// how many tasks its projects hold together, from one to ten.
// POST /__mock/afk { project_id, reason?, reset? } is the dev handle on AFK's own records: it stalls
// the project's held task, and clears every stall a flow set.
// GET /api/plugins/gots/mcp lists the bot's MCP servers and …/mcp/catalogue the Catalogue Hermes
// offers, each entry marked as the bot's servers have it (and `needs_config` where it declares
// values); GET …/mcp/catalogue/{name} is one entry with the values it declares. GET …/mcp/{name} is
// one server's block (or `mcpBlockRefusal`'s error), POST …/mcp/{name}/config rewrites it, and
// GET/POST …/mcp/{name}/tools are the schema-cache read and the one probe; POST …/mcp/install adds a
// Catalogue entry and POST …/mcp/custom a server the Catalogue doesn't offer. POST …/mcp/{name}/enabled
// switches one and DELETE …/mcp/{name} takes one away (held in `mcpRemoved` apart from the definition
// above). POST …/mcp/{name}/access starts Server access — the flow's redirect is the site's own page,
// `<origin>/mcp/callback/{name}` — and …/access/callback takes the address that page ended on. The
// features it advertises follow its route set (`mcps`, `mcps_write`, `mcps_remove`,
// `mcps_catalogue`, `mcps_add`, `mcps_access`, `mcps_config`, `mcps_tools`); with MOCK_MCP=off a
// plugin that has none of them. POST /__mock/mcp puts back every server a flow removed.
// The Bot's skills, for its Skills tab and the composer's `/` menu: GET …/skills lists them — each row
// named and described, with its category, where it came from, whether it is on, why it doesn't load
// and whether the Host will switch it — POST …/skills/{name}/enabled switches one (the one the Host
// protects is refused), GET …/skills/{name} is one skill's sheet (its SKILL.md, its linked files and
// the Host's readiness and setup status), GET …/skills/{name}/file?path= reads one linked file, and
// DELETE …/skills/{name} takes one away where its origin has a removal behind it (a built-in's, a
// plugin's and a pinned one are refused in the Host's own words). Its features follow its route set
// (`skills`, `skills_write`, `skills_view`, `skills_remove`); with MOCK_SKILLS=off a Hermes whose
// plugin has none of it. POST /__mock/skills puts back every skill a flow removed and every switch
// one flipped.
// Research missions (GET and POST /api/plugins/gots/research, …/research/{id} and its actions)
// live in mock-research.mjs.
// Meetings (GET and POST /api/plugins/gots/meetings, …/meetings/{id} and its actions) live in
// mock-meetings.mjs, which starts with two already-delivered samples.
// The shelf (GET and POST /api/plugins/gots/shelf, its upload, search, ask and each item's actions)
// lives in mock-shelf.mjs, which starts with two ready samples; MOCK_SHELF=0 serves a plugin from
// before it.
//
// Search (GET /api/plugins/gots/search) lives in mock-search.mjs; MOCK_SEARCH=0 serves a plugin from
// before it, so the app finds by name alone and says why.
//
//   pnpm mock            # then point Settings at http://localhost:8642/v1

import http from "node:http"
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { mkdirSync, readFileSync, statSync, writeFileSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, extname, join } from "node:path"

import { handleMeetings } from "./mock-meetings.mjs"
import { handleSearch } from "./mock-search.mjs"
import { handleShelf, readItems, shelfFeatures } from "./mock-shelf.mjs"
import { handleTake } from "./mock-takes.mjs"

import {
  createCanvasStore,
  editCanvasSession,
  handleCanvas,
  seedCanvas,
  startCanvasTurn,
} from "./mock-canvas.mjs"
import { createRoomStore, disbandRoom, handleRooms, roomRecords } from "./mock-rooms.mjs"
import { handleResearch } from "./mock-research.mjs"
import { durableUserRow } from "./host-row.mjs"

// A still of a page, for the browser screen's frame: the screen draws what the host hands it, and a
// capture of it should show a page rather than an empty box.
const BROWSER_FRAME = readFileSync(new URL("./fixtures/browser-page.png", import.meta.url))
let browserHolder = "bot"
// The sessions the bot's host remembers: two, so a tab of rows and a row that opens the page can
// both be seen, and one a flow can close (ADR 0228).
const browserSessions = [
  {
    id: "task-2",
    at: new Date(Date.now() - 6 * 60_000).toISOString(),
    url: "https://example.com/",
    title: "Example Domain",
  },
  {
    id: "task-1",
    at: new Date(Date.now() - 17 * 3_600_000).toISOString(),
    url: "https://example.org/docs",
    title: "Docs",
  },
]

// Two real turns whose tool rows rendered in the wrong place (from session exports), replayed by
// saying "tool placement plan" or "tool placement report".
const TOOL_PLACEMENT = JSON.parse(
  readFileSync(new URL("./fixtures/tool-placement.json", import.meta.url), "utf8"),
)

const PORT = Number(process.env.PORT ?? 8642)
const pendingApprovals = new Map()
/** The buttons an approval's notice would carry, by token, so a press can be tried by hand
 *  (`plugin/answers.py`): the choice is the row's, since a token in a URL names nothing. */
const pushAnswers = new Map()
/** The reply links a run's notice would carry, by token (`answers.reply_link`): the session each
 *  queues a turn on. Minted by hand with POST /__mock/push-reply, since nothing here sends a push. */
const pushReplies = new Map()
const pendingClarifies = new Map()
/** Questions Hermes's own route is asked one at a time, by `prompt_id` (0.22.5 and newer). */
const pendingPrompts = new Map()
/** Answers the plugin holds for a run, by run id (`plugin/clarify_answers.py`). */
const heldAnswers = new Map()

/** The plugin's watcher, in miniature: reads the run each tick and answers its open prompt when
 *  it asks the next held question, by its words or those words followed by Hermes's hint. */
function holdAnswers(runId, answers) {
  const held = {
    runId,
    answers,
    sent: 0,
    state: "sending",
    reason: undefined,
    timer: undefined,
    id: randomUUID().replaceAll("-", ""),
  }
  const end = (state, reason) => {
    held.state = state
    held.reason = reason
    clearInterval(held.timer)
    const run = runs.get(runId)
    if (run) noteEvent("runs", run.sessionId)
  }
  const tick = () => {
    const run = runs.get(runId)
    if (!run) return end("stopped", "The run is gone.")
    if (run.status !== "running" && run.status !== "waiting_for_approval")
      return end("stopped", "The run ended before every answer went in.")
    const prompt = run.clarify
    const resolve = prompt && pendingPrompts.get(prompt.prompt_id)
    if (!resolve) return
    const next = held.answers[held.sent]
    const asked = String(prompt.question ?? "").trim()
    const question = String(next.question ?? "").trim()
    if (asked !== question && !asked.startsWith(`${question}\n`))
      return end("stopped", "The agent asked a question the form didn't have.")
    const said = String(next.answer ?? "")
    resolve({ answer: said.trim() ? said : "\u0000skipped" })
    pendingPrompts.delete(prompt.prompt_id)
    held.sent += 1
    if (held.sent >= held.answers.length) end("done")
    else noteEvent("runs", run.sessionId)
  }
  held.timer = setInterval(tick, 200)
  held.cancel = () => clearInterval(held.timer)
  held.view = () => ({
    object: "gots.clarify_answers",
    run_id: runId,
    hold: held.id,
    state: held.state,
    sent: held.sent,
    total: held.answers.length,
    given: held.answers.slice(0, held.sent).map((one) => ({
      question: String(one.question ?? "").trim(),
      answer: String(one.answer ?? "").trim() ? String(one.answer) : "",
    })),
    ...(held.reason ? { reason: held.reason } : {}),
  })
  return held
}
const chatTitles = new Map()
/** How long after a chat's opener Hermes's background title lands (POST /__mock/title-delay). */
const TITLE_DELAY_MS = 2000
let titleDelayMs = TITLE_DELAY_MS
/** The plugin's chat list: id -> { at, deleted?, value? }. */
const pluginChats = new Map()
const pluginChatLists = new Map()
const SYNC_DOCUMENTS = new Set(["bots", "prompts", "settings", "shares", "code", "appearance"])
const SYNC_MAX_BYTES = 1024 * 1024
const syncDocs = new Map()
let syncGroupRecord = null
const syncMembers = new Map()
/** What the plugin's hook saw last per session: one call's prompt, not the turn's sum. */
const lastCalls = new Map()
const mockExternalAgents = new Map([
  [
    "claude",
    {
      id: "claude",
      name: "Claude",
      kind: "anthropic",
      url: "https://api.anthropic.com/v1/messages",
      mcp_tool: "",
      model: "claude-sonnet-4-5",
      api_key_env: "ANTHROPIC_API_KEY",
      description: "Deep code review",
      timeout: 60,
      enabled: true,
      updated_at: 1,
    },
  ],
  [
    "chatgpt",
    {
      id: "chatgpt",
      name: "ChatGPT",
      kind: "openai",
      url: "https://api.openai.com/v1/chat/completions",
      mcp_tool: "",
      model: "gpt-4o",
      api_key_env: "OPENAI_API_KEY",
      description: "General second opinion",
      timeout: 60,
      enabled: true,
      updated_at: 2,
    },
  ],
])
const mockMcpBridgePeers = new Map([
  ["claude-desktop", { id: "claude-desktop", name: "Claude Desktop", created_at: 1 }],
])
const mockHermesPeers = new Map([
  ["mac-mini", { name: "mac-mini", url: "https://mini.ts.net:8642", key_set: true }],
])
function upsertMockPeer(peer) {
  const name = String(peer.name || "").trim().toLowerCase()
  const saved = {
    name,
    url: String(peer.url || ""),
    key_set: Boolean(peer.key) || Boolean(mockHermesPeers.get(name)?.key_set),
  }
  mockHermesPeers.set(name, saved)
  return saved
}
// What model each keyed session's calls ran on, oldest first: what the app draws its dividers from.
const modelChanges = new Map()
// When each chat was compacted (the plugin's `compactions`), keyed by every id of its lineage.
const compactions = new Map()
const transcripts = new Map()
// Sessions whose turn's start was answered late once, by idempotency key, so the same message sent
// again is taken at once (see "hold the start" at the top).
const stalledStarts = new Set()
let lastRowId = 0
// Context compression rotates a chat to a child session (Hermes's sessions.parent_session_id): a
// turn addressed to the old id runs on the live tip and is keyed there in runs/live, while a
// transcript read of the old id still returns the whole lineage (resolve_resume_session_id +
// include_ancestors). POST /__mock/compress { session, child } performs the rotation.
const compressed = new Map()
const resolveSession = (id) => (id && compressed.get(id)) || id
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Authorization, Content-Type, Idempotency-Key, X-Hermes-Session-Id",
}

const GITHUB = !process.env.MOCK_NO_GITHUB
// Projects left to work their own tasks: AFK's switch, which the mock keeps per project the way the
// plugin keeps it in its store, so a page reload reads the same answer back.
const afkProjects = new Set()
// ...and the ones its sweep has since claimed a task for. Turning a project on wakes the plugin's
// loop, so the claim lands after the switch's own answer and shows on the next read — which is what
// the sheet's poll is there for, and why the mock sweeps on a read rather than on the POST.
const afkSwept = new Set()
// The projects whose claimed task nothing is working any more: its run failed, or the host restarted
// mid-run and adopted the session. A flow sets this to drive a stalled AFK session without a run.
const afkStalled = new Map()
// The Prompt each project's work is told, as the plugin keeps it on the row (`afk.set_prompt`) and
// serves it as the default where a project wrote none (`prompt_builder.DEFAULT_PROMPT`, shortened
// here: the app draws what it answers, in the row and in its editor).
const afkPrompts = new Map()
// The library entry each project's Prompt was copied from, written beside its words by a pick
// (`afk.set_prompt`'s `prompt_id`) and cleared by a plain write, so a flow can watch a copy keep or
// lose its source.
const afkPromptIds = new Map()
const MOCK_DEFAULT_PROMPT = "Work in checkpoints: small slices of the issue, one at a time."
// How many tasks each project may hold at once (`project_afk.pick_count`, one when unset) and how
// many this bot may hold across its projects (`host_settings`' `afk_pick_budget`, five when unset).
// Both are the host's own numbers: a write is read back on the next read, like the switch.
const afkPickCounts = new Map()
let afkPickBudget = 5
// The bot's usage threshold: the used share of its account at which AFK stops picking tasks up, 50
// to 100, off (null) until it is set — one number for the bot, beside the budget (ADR 0026).
let afkUsageThreshold = null
const skillName = (value) => (typeof value === "string" && value.trim() ? value.trim() : null)
const skillNames = (values) => [...new Set(values.map(skillName).filter(Boolean))]
// What the media route serves for chart.png: navy sky, teal ground, a sun.
const MOCK_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAHgAAABLCAIAAAA06NSGAAAAuklEQVR42u3aQQmAABBE0anhxQYW8mIDz0Y0jhFsIII4iDz4Cd5xZzNMiwoFAWjQAg0aNAXQoAX6dsc+Xwf6deI3uEO5Yx3KHetQ7liHcsc6lDvWoEF/T/mJNWjQoEGDBg0aNGjQoEGDBu3W4dYB2j0atIXFZmgFt4L76/CpBNrvHWiBBi3QoEEL9H+gx21VIdCgQQs0aNAIQIMWaNCgKYAGLdCgQVMADVqgQYMWaNACDRq0QIMW6E92AjwFRtd/9tVBAAAAAElFTkSuQmCC",
  "base64",
)
// A file a message carries, as the media route answers for it: the type its extension gives it, and
// whether a browser shows that type in place or saves it.
const MOCK_MEDIA_TYPES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mp3": "audio/mpeg",
  ".pdf": "application/pdf",
  ".md": "text/markdown",
  ".txt": "text/plain",
  ".json": "application/json",
  ".zip": "application/octet-stream",
}
const mockMediaType = (name) =>
  MOCK_MEDIA_TYPES[extname(name).toLowerCase()] ?? "application/octet-stream"
const mockMediaInline = (type) =>
  /^(image|video|audio|text)\//.test(type) ||
  type === "application/pdf" ||
  type === "application/json"
// What the bytes are: the chart for a png, a note's markdown for one — long enough that a phone has to
// scroll it — and a line of text for anything else a browser reads as text.
const MOCK_NOTE = [
  "# A note the mock host keeps",
  "",
  "A file the mock host serves as markdown, and the app reads it as the markdown it is: headings are",
  "headings, lists are lists, and nothing of the source reaches the screen.",
  "",
  "- read, not downloaded",
  "- drawn by the app's own renderer",
  "",
  "## What a note is",
  "",
  "A markdown file a session filed in its library, a `.md` a chat was sent, a report an agent",
  "returned. It opens in the app's Previewer instead of leaving for the platform, and its bar is the",
  "one place a reader can keep a copy.",
  "",
  "## Why the words are read rather than drawn from a URL",
  "",
  "An image can be pointed at by an element; a note's words cannot. The body reads the file through",
  "the URL the host signs and hands the text to the same renderer a reply is drawn with, which is why",
  "a failed read can say what happened and offer to read it again.",
  "",
  "## What it costs",
  "",
  "A note is a second kind of file the app fetches bytes of, after a page. A photo only needs an",
  "`<img>`. The route answers both the same way, over the same signature, so this is a row in an",
  "existing table rather than a new way in.",
  "",
  "And a note joins the list stepping walks, so a folder's photos and its note are one sequence.",
  "",
  "## What a reader does with one",
  "",
  "Tap a note's row in a library and the Previewer opens on it, with the folder's other drawable files",
  "behind it: the chevrons step from a photo to the note and back, and the line under the name says",
  "where in the folder the reader is. The bar's Download keeps a copy, which is the one way out of the",
  "app a note needs, since its words are already in the bar's hands by the time it is drawn.",
  "",
  "## Where a note is not",
  "",
  "A note is not a cell in the Gallery: a cell is a picture, and a note's words are the whole of what",
  "it is. It is not the platform's either — a tap on one never opens another app or a tab. And it is",
  "not something the app edits: the pencil a bot's own file screen wears is for the bot's files, and a",
  "note filed by a session is read.",
  "",
  "## What the reader is told when it fails",
  "",
  "A note whose URL has run out, whose host answered with a status, or whose bytes never arrived is",
  "said in one sentence over a Try again, in the same card a page wears when its markup cannot be",
  "read. The sentence is the host's own where it gave one, and the app's where nothing answered, so a",
  "cap the file met is not reported as a missing file.",
  "",
  "## What the note keeps",
  "",
  "Nothing: a note is read when it is opened and let go of when the Previewer closes. The device keeps",
  "no copy of it, and the thread keeps no cell, which is why a folder of a hundred reports costs",
  "nothing until one is tapped.",
].join("\n")
const mockMediaBody = (type) =>
  type === "image/png"
    ? MOCK_PNG
    : type === "text/markdown"
      ? Buffer.from(`${MOCK_NOTE}\n`)
      : Buffer.from(`A file the mock host keeps for ${type}.\n`)
// A file the app uploaded to this mock, read back for the media route; nothing where it isn't one.
const heldMedia = (path) => {
  try {
    return statSync(path).isFile() ? readFileSync(path) : null
  } catch {
    return null
  }
}
// The span a Range asks for, as the plugin's route answers one, so a clip can be sought and played.
const mockRange = (header, size) => {
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(header ?? "").trim())
  if (!match || size <= 0) return null
  const [, first, last] = match
  const start = first ? Number(first) : Math.max(0, size - Number(last || 0))
  const end = first && last ? Math.min(Number(last), size - 1) : size - 1
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) return null
  return [start, end]
}
const githubRepos = [
  { full_name: "mock-user/gots", description: "A PWA companion for Hermes", private: false },
  { full_name: "mock-user/maze", description: "A tiny maze game", private: true },
  { full_name: "mock-user/dotfiles", description: null, private: false },
  { full_name: "mock-org/zigbee-bridge", description: "Zigbee to MQTT glue", private: true },
  {
    full_name: "mock-user/ha-automations",
    description: "Home Assistant automations",
    private: false,
  },
]

/** Pending projects' running clone timers, by project id. */
const cloning = new Map()
/** Clones a pending project's repos one by one (1.5s each); a repo named like `*fail*` fails it. */
function cloneProject(project, root) {
  const step = (i) => {
    if (i >= project.folders.length) {
      cloning.delete(project.id)
      project.id = `p_${randomUUID().slice(0, 8)}`
      project.status = "ready"
      project.folders = [
        { path: root, label: null, is_primary: true, git: false, repo: null, branch: null },
        ...project.folders.map((f) => ({ ...f, git: true, branch: "main", status: undefined })),
      ]
      return
    }
    const folder = project.folders[i]
    folder.status = "cloning"
    cloning.set(
      project.id,
      setTimeout(() => {
        if (process.env.MOCK_FAIL_CLONE === "1" || /fail/i.test(folder.repo)) {
          cloning.delete(project.id)
          folder.status = "failed"
          project.status = "failed"
          project.error = `GitHub refused access to ${folder.repo}.`
          for (const other of project.folders) if (other.status === "done") other.status = "queued"
          return
        }
        folder.status = "done"
        step(i + 1)
      }, 1500),
    )
  }
  step(0)
}

/** Why a session can't take another turn, as the plugin's sessions.blocked says it. */
function blockedReason(project, record) {
  if (!project) return "This project was deleted."
  if (project.archived) return "This project is archived."
  if (!record) return null
  const current = new Set(project.folders.filter((f) => f.git).map((f) => f.path))
  const gone = record.repos.filter((r) => !current.has(r.repo_root)).map((r) => r.name)
  if (!gone.length) return null
  return `${gone.join(" and ")} ${gone.length === 1 ? "was" : "were"} removed from this project.`
}

/** Hermes Projects as projects.db holds them, with activity from the sessions in their folders. */
let projects
function mockProjects() {
  projects ??= seedProjects()
  return projects
}

function seedProjects() {
  const now = Date.now() / 1000
  const folder = (path, git = true, label = null) => ({
    path,
    label,
    is_primary: false,
    git,
    // As the plugin reads it from the clone's GitHub origin.
    repo: git
      ? `${path.includes("zigbee") ? "mock-org" : "mock-user"}/${path.split("/").at(-1)}`
      : null,
    // The branch a session's worktree starts from.
    branch: git ? "main" : null,
  })
  return [
    {
      id: "p_1a2b3c4d",
      slug: "gots",
      name: "Gots",
      description: null,
      created_at: now - 40 * 86_400,
      last_active: now - 15 * 60,
      agents: ["default", "scout"],
      // The four repositories screens.mjs seeds a session's worktree with: a project session's
      // worktree comes from this host's answer (workspaceRecord below), so the folders and the
      // seeded repos must name the same ones or the session header loses the extras mid-flow.
      folders: [
        { ...folder("/home/hermes/code/gots"), is_primary: true },
        folder("/home/hermes/code/gots-app"),
        folder("/home/hermes/code/docs"),
        folder("/home/hermes/code/website"),
      ],
    },
    {
      id: "p_5e6f7a8b",
      slug: "maze",
      name: "Maze",
      description: "A tiny maze game for the phone, written over lunch breaks",
      created_at: now - 20 * 86_400,
      last_active: now - 3 * 3_600,
      agents: ["default"],
      folders: [{ ...folder("/home/hermes/code/maze"), is_primary: true }],
    },
    {
      id: "p_9c0d1e2f",
      slug: "smart-home",
      name: "Smart Home",
      description: null,
      created_at: now - 300 * 86_400,
      last_active: now - 120 * 86_400,
      agents: ["default"],
      folders: [
        { ...folder("/home/hermes/code/ha-config"), is_primary: true },
        folder("/home/hermes/code/zigbee-bridge", true, "bridge"),
        folder("/home/hermes/notes/home", false),
      ],
    },
    {
      id: "p_3a4b5c6d",
      slug: "french",
      name: "French",
      description: null,
      created_at: now - 80 * 86_400,
      last_active: null,
      agents: ["default"],
      folders: [{ ...folder("/home/hermes/notes/french", false), is_primary: true }],
    },
  ]
}

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json", ...cors })
  res.end(JSON.stringify(body))
}

/** The newest message's content as the host's `user` row keeps it (`host-row.mjs`). */
function durable(content) {
  if (!Array.isArray(content)) return String(content ?? "")
  return durableUserRow(content)
}

async function readRaw(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  return Buffer.concat(chunks)
}

async function readBody(req) {
  let raw = ""
  for await (const chunk of req) raw += chunk
  return raw ? JSON.parse(raw) : {}
}

function syncAddress(value) {
  if (typeof value !== "string") return null
  try {
    const parsed = new URL(value.trim())
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null
    if (!parsed.hostname || parsed.username || parsed.password || parsed.search || parsed.hash)
      return null
    return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, "")}`
  } catch {
    return null
  }
}

async function readSyncBody(req) {
  const fail = (message, status) => Object.assign(new Error(message), { status })
  const declared = Number(req.headers["content-length"])
  if (Number.isFinite(declared) && declared > SYNC_MAX_BYTES)
    throw fail("Document too large", 413)
  const raw = await readRaw(req)
  if (raw.length > SYNC_MAX_BYTES) throw fail("Document too large", 413)
  if (!raw.length) return {}
  let body
  try {
    body = JSON.parse(raw.toString("utf8"))
  } catch {
    throw fail("Invalid JSON", 400)
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw fail("Body must be a JSON object", 400)
  return body
}

// Cron: per profile, three jobs with a run history. Runs are { start, end, ok, provider } in ms.
const cronByProfile = new Map()
const MINUTE = 60_000
function cronJobs(profile = "default") {
  if (cronByProfile.has(profile)) return cronByProfile.get(profile)
  const seed = [...profile].reduce((n, c) => n + c.charCodeAt(0), 0)
  // `schedule` is a cron expression, else the job runs every `every` minutes.
  const make = (n, name, schedule, every, { paused = false, streak = 0, history = 30 } = {}) => {
    const now = Date.now()
    const runs = Array.from({ length: history }, (_, i) => {
      // The latest run was a third of a period ago, so the next one is still ahead.
      const start = now - (history - i - 0.67) * every * MINUTE
      const failed = i >= history - streak || (i * 7 + seed) % 11 === 0
      const end = start + 20_000 + ((i * 13) % 50) * 1000
      return { start, end, ok: !failed, provider: failed && i % 2 === 0 }
    })
    return {
      id: `${seed.toString(16)}a${n}c0ffee`.slice(0, 12),
      name,
      schedule,
      every,
      paused,
      runs,
      prompt: `${name}: read the day's state and say what changed.`,
      deliver: "gots",
      skills: [],
    }
  }
  const jobs = [
    make(1, "Inbox triage", null, 60),
    make(2, "Uptime check", null, 15, { streak: 2 }),
    make(3, "Morning digest", "0 8 * * *", 1440, { paused: true, history: 9 }),
    make(4, "Standup notes", "30 9 * * 1-5", 1440, { history: 12 }),
    // A name that outruns one line at every width with six evenly spaced times in a day, a schedule
    // too long to fit beside any name because its gaps differ, and a working day of evenly spaced
    // hours that the words give as their window: the routines flow measures that a card clips its
    // words and reads both shapes, and no other flow counts these.
    make(5, "Rotate the deploy logs and file the weekly report", "0 1,5,9,13,17,21 * * *", 240),
    make(6, "Audit sweep", "0 6,7,11,13,17,22 * * *", 1440),
    make(7, "Daylight sweep", "0 7,9,11,13,15,17 * * *", 1440),
  ]
  cronByProfile.set(profile, jobs)
  return jobs
}

const iso = (ms) => (ms ? new Date(ms).toISOString() : null)

function jobRecord(job) {
  const last = job.runs.at(-1)
  const lastDone = job.runs.findLast((run) => run.end)
  let streak = 0
  for (const run of [...job.runs].reverse()) {
    if (!run.end) continue
    if (run.ok) break
    streak += 1
  }
  return {
    id: job.id,
    name: job.name,
    // As Hermes's parse_schedule stores it.
    schedule: job.schedule
      ? { kind: "cron", expr: job.schedule, display: job.schedule }
      : { kind: "interval", minutes: job.every, display: `every ${job.every}m` },
    schedule_display: job.schedule ?? `every ${job.every}m`,
    prompt: job.prompt ?? "",
    deliver: job.deliver ?? "",
    skills: job.skills ?? [],
    enabled: !job.paused,
    state: job.paused ? "paused" : last && !last.end ? "running" : "scheduled",
    next_run_at: job.paused ? null : iso((last?.start ?? Date.now()) + job.every * MINUTE),
    last_run_at: iso(lastDone?.end),
    last_status: lastDone ? (lastDone.ok ? "ok" : "error") : null,
    last_error: lastDone && !lastDone.ok ? RUN_ERROR : null,
    failure_streak: streak,
    latest_execution: last && {
      status: !last.end ? "running" : last.ok ? "completed" : "failed",
      claimed_at: iso(last.start - 500),
      started_at: iso(last.start),
      finished_at: iso(last.end),
      error: last.end && !last.ok ? RUN_ERROR : null,
    },
  }
}

const PLUGIN = process.env.MOCK_NO_PLUGIN !== "1"
// The bot's browser (browser_gots.py): MOCK_BROWSER=off is a host that can't offer it — no Chromium,
// or a terminal in a sandbox the browser's port is not reachable from — so `browser` is missing from
// the features and the screen draws the pane naming the host it asked.
const BROWSER = process.env.MOCK_BROWSER !== "off"
// Why a host without the browser said no: the plugin's own words ride in `browser_reason`, and the
// pane quotes them under its sentence. MOCK_BROWSER_REASON replaces them for a flow that wants one.
const BROWSER_REASON =
  process.env.MOCK_BROWSER_REASON ||
  'the terminal runs in a "docker" sandbox, and the browser\'s port is not reachable from there'
// Research missions (mock-research.mjs); MOCK_RESEARCH=0 serves a plugin without them, and
// MOCK_RESEARCH_WRITERS=off a host that doesn't let a mission be rewritten with another model.
const RESEARCH = process.env.MOCK_RESEARCH !== "0"
const RESEARCH_WRITERS = process.env.MOCK_RESEARCH_WRITERS !== "off"
// Canvases (mock-canvas.mjs); MOCK_CANVAS=0 serves a plugin from before them, so their routes 404
// and `canvas` is missing from the features. POST /__mock/canvas { fixture } seeds one of
// mock-canvas.mjs's pages at its first version, so a flow can visit a page whose asks it knows
// without a bot writing it: `plain` asks for no library, `many` for chart, d3 and Day.js.
const CANVAS = process.env.MOCK_CANVAS !== "0"
const CANVASES = createCanvasStore({
  transcripts,
  note: noteEvent,
  nextRowId: () => ++lastRowId,
  // A build's Stop stops its run, as the plugin's stop route does.
  stopRun: (id) => {
    const run = runs.get(id)
    if (run) run.stopped = true
  },
})
// Rooms (mock-rooms.mjs): MOCK_ROOMS=0 is a plugin whose host has no room driver, so its routes 404,
// `rooms` is missing from the features, and no device lists a room.
const ROOMS = process.env.MOCK_ROOMS !== "0"
const ROOM_STORE = createRoomStore()
/** The selection batches this host was handed, by the id the app minted (`POST batch`). */
const mockBatches = new Map()
// The meetings feature (mock-meetings.mjs); MOCK_MEETINGS=0 serves a plugin from before it.
const MEETINGS = process.env.MOCK_MEETINGS !== "0"
// The shelf (mock-shelf.mjs); MOCK_SHELF=0 serves a plugin from before it.
const SHELF = process.env.MOCK_SHELF !== "0"
// Search inside things (mock-search.mjs); MOCK_SEARCH=0 serves a plugin from before it.
const SEARCH = process.env.MOCK_SEARCH !== "0"
// The day note's takes (mock-takes.mjs): MOCK_TAKE=0 serves a plugin whose host can't hold one,
// so its route 404s, `takes` is missing from the features and the screen draws its one refusal.
const TAKE = process.env.MOCK_TAKE !== "0"
// The dictation log (plugin/dictations.py): MOCK_DICTATIONS=0 is a plugin from before it, so its
// routes 404 and `dictations` is missing from the features — the screen then has no host copy.
const DICTATIONS = process.env.MOCK_DICTATIONS !== "0"
// A bot's MCP servers, as the plugin's read reports them: each with Gots' own state word, the source
// it comes from, and the Host's own reason on a failed one. Every word the screen renders has a row.
// MOCK_MCP=off is a Hermes whose plugin can't offer them at all: no route and no `mcps` feature.
const MCPS = process.env.MOCK_MCP !== "off"
const MCP_SERVERS = [
  {
    name: "github",
    state: "on",
    enabled: true,
    source: "config",
    reason: null,
    access: false,
    tools: 78,
  },
  {
    name: "postgres",
    state: "off",
    enabled: false,
    source: "config",
    reason: null,
    access: false,
    tools: 12,
  },
  {
    name: "linear",
    state: "connecting",
    enabled: true,
    source: "config",
    reason: null,
    access: false,
  },
  {
    name: "sentry",
    state: "failed",
    enabled: true,
    source: "config",
    reason: "Connection refused: nothing is listening on localhost:3100.",
    access: true,
  },
  {
    name: "notion",
    state: "needs_access",
    enabled: true,
    source: "config",
    reason: null,
    access: true,
  },
  {
    name: "filesystem",
    state: "plugin",
    enabled: true,
    source: "plugin",
    reason: null,
    access: false,
    tools: 4,
  },
]
// The servers a flow has removed and the ones it has added, held apart from the definition above so
// the rest of the suite still finds every one of them: an add and a removal are the changes here
// that aren't put back by the flow that made them, so both are cleared through POST /__mock/mcp.
const mcpRemoved = new Set()
const mcpAdded = new Map()
// The Server access flows this mock has started, by server, and the servers whose flow has landed:
// a started flow answers the same URL and code until the address the site's page ended on delivers
// it, then the row reads on — the shape the plugin holds in memory and the Host's token store.
const mcpAccessFlows = new Map()
const mcpGranted = new Set()

/**
 * The site a flow's page is built on, read the way the plugin's `base_address` reads one: the scheme,
 * host and port, and a path kept as a prefix with its trailing slash dropped. Anything that isn't an
 * http(s) address is no site at all, which is what a start with nowhere to return refuses. The app
 * always names its site, so this takes the body's word for it — where the plugin also bears that site
 * out against the request's own `Origin`, and falls back to the bot's link record.
 */
function mcpSite(value) {
  try {
    const parsed = new URL(String(value ?? ""))
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return ""
    if (!parsed.hostname) return ""
    return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, "")}`
  } catch {
    return ""
  }
}

const mcpRows = () =>
  [...MCP_SERVERS.filter((server) => !mcpRemoved.has(server.name)), ...mcpAdded.values()].map(
    (server) =>
      mcpGranted.has(server.name)
        ? { ...server, state: "on", access: false, reason: null }
        : server,
  )
// The values a bot's profile environment holds, by name: what an add writes for the values an entry
// declares secret, and what the entry read reports as **set** — never the value itself. One is held
// from the start, so a form for an entry that declares it shows that it is set rather than a field.
const mcpEnv = new Map([
  ["SLACK_SIGNING_SECRET", "already-found-once"],
  ["GITHUB_TOKEN", "ghp-already-found-once"],
])
// One server's own block, as its Config tab reads it: the transport, its own fields and the
// environment names it declares, each with what its Catalogue entry writes for people. A server a
// flow adds or saves takes the block the write described; nothing here holds a value, only the
// names — the values are the bot's environment above, and never leave it.
const mcpBlocks = new Map([
  [
    "github",
    {
      transport: "stdio",
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-github"],
      auth: "none",
      values: [{ name: "GITHUB_TOKEN" }],
    },
  ],
  [
    "postgres",
    {
      transport: "stdio",
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-postgres", "postgres://localhost/app"],
      auth: "none",
      values: [{ name: "PG_PASSWORD" }],
    },
  ],
  [
    "linear",
    {
      transport: "http",
      url: "https://mcp.linear.app/mcp",
      args: [],
      auth: "oauth",
      values: [],
    },
  ],
  [
    "sentry",
    {
      transport: "http",
      url: "http://localhost:3100/mcp",
      args: [],
      auth: "none",
      values: [],
    },
  ],
  [
    "notion",
    {
      transport: "http",
      url: "https://mcp.notion.com/mcp",
      args: [],
      auth: "oauth",
      values: [],
    },
  ],
  [
    "filesystem",
    {
      transport: "stdio",
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-filesystem", "/srv"],
      auth: "none",
      values: [],
    },
  ],
])
// Those blocks as they start, so a flow's save or add is put back the way a removed server is.
const mcpBlocksSeed = [...mcpBlocks.entries()]
// What a server's tools are, by name: Hermes's schema cache answers these for a server it has
// registered (the rows above carry the count), and a probe answers the same list as fresh.
// One server's block as its Config tab reads it: the transport, its fields and the environment names
// it declares — never a value, only whether the bot holds one. A read and a write answer the same
// shape, so the screen that saved needs no second request.
const mcpDetailOf = (name, server) => {
  const block = mcpBlocks.get(name) ?? { transport: "http", args: [], auth: "none", values: [] }
  return {
    name,
    source: server.source,
    transport: block.transport,
    url: block.url ?? "",
    command: block.command ?? "",
    args: block.args ?? [],
    auth: block.auth ?? "none",
    editable: server.source === "config",
    values: block.values.map((value) => ({ name: value.name, set: mcpEnv.has(value.name) })),
  }
}

const mcpToolList = (name) => {
  const count = MCP_SERVERS.find((server) => server.name === name)?.tools ?? 0
  return Array.from({ length: count }, (_, index) => ({
    name: `${name}_tool_${index + 1}`,
    description: `${name} answers with tool ${index + 1}.`,
  }))
}
// Hermes's Catalogue, as the plugin's own read reports it: every entry Hermes offers, each marked
// with whether this bot's config already has it — the same servers the screen lists. An entry that
// declares values carries what its manifest asks for (a secret's default is never answered, as
// Hermes's own form leaves one out), and one Hermes's own validator refuses says so.
const MCP_CATALOGUE = [
  { name: "github", description: "Open, review and land pull requests." },
  { name: "google-drive", description: "Search and read files in Drive." },
  { name: "linear", description: "Read and update Linear issues." },
  { name: "notion", description: "Read and write Notion pages." },
  { name: "postgres", description: "Query a Postgres database." },
  { name: "sentry", description: "Triage Sentry issues." },
  {
    name: "slack",
    description: "Read and post in Slack channels.",
    values: [
      { name: "SLACK_BOT_TOKEN", prompt: "Slack bot token", required: true, secret: true },
      {
        name: "SLACK_CHANNEL",
        prompt: "Channel to post to by default",
        required: false,
        secret: false,
        default: "#general",
      },
      {
        name: "SLACK_SIGNING_SECRET",
        prompt: "Slack signing secret",
        required: true,
        secret: true,
      },
    ],
  },
  { name: "stripe", description: "Inspect payments, invoices and subscriptions." },
  {
    name: "unvetted",
    description: "A server whose configuration Hermes refuses.",
    refused:
      "Server 'unvetted' was NOT saved: its command fetches a script over the network and runs it.",
  },
]
// Whether this bot already has one of the Catalogue's entries: the one place that question is
// answered, so the list, an entry read and an install can never disagree about it.
const mcpInstalled = (name) => mcpRows().some((row) => row.name === name)
// Whether an entry declares something to fill in: the one rule the app reads as `needsConfig`, and
// the plugin as `_needs_config`. Said once here, so the Catalogue's list and one entry's read can't
// disagree about whether a tap opens a form.
const needsConfig = (entry) => (entry.values ?? []).length > 0

const mcpCatalogue = () =>
  MCP_CATALOGUE.map((entry) => ({
    name: entry.name,
    description: entry.description,
    installed: mcpInstalled(entry.name),
    // Whether adding it leaves anything to fill in: an entry that declares values does, so it opens
    // its form; one that declares none is added by the tap that picks it (ADR 0014).
    needs_config: needsConfig(entry),
  }))
// One entry of that Catalogue, as the plugin's own entry read answers it: the values its manifest
// declares, each reported as required or not, secret or not, with the default it pins (never one for
// a secret) and whether this bot already holds a value for it. A value the bot holds is reported as
// set and nothing else — its content never leaves the host.
const mcpCatalogueEntry = (name) => {
  const entry = MCP_CATALOGUE.find((candidate) => candidate.name === name)
  if (!entry) return null
  return {
    name: entry.name,
    description: entry.description,
    installed: mcpInstalled(entry.name),
    needs_config: needsConfig(entry),
    values: (entry.values ?? []).map((value) => ({
      name: value.name,
      prompt: value.prompt,
      required: value.required !== false,
      secret: value.secret !== false,
      default: value.secret ? "" : (value.default ?? ""),
      set: mcpEnv.has(value.name),
    })),
  }
}
// Adding one of those entries, refused the way the plugin's own add refuses: an entry the Catalogue
// doesn't have, a value it doesn't declare, a required value left empty and a configuration Hermes's
// own validator refuses each answer with the reason, and none of them leaves anything half-added.
const mcpInstall = (res, name, values) => {
  const entry = MCP_CATALOGUE.find((candidate) => candidate.name === name)
  if (!entry) {
    return json(res, 400, {
      error: { message: `Hermes's Catalogue has no entry named '${name}'.` },
    })
  }
  const declared = new Set((entry.values ?? []).map((value) => value.name))
  for (const key of Object.keys(values)) {
    if (!declared.has(key))
      return json(res, 400, {
        error: { message: `${entry.name} does not declare the value ${key}.` },
      })
  }
  const missing = (entry.values ?? []).find(
    (value) =>
      value.required !== false && !mcpEnv.has(value.name) && !(values[value.name] ?? "").trim(),
  )
  if (missing) {
    return json(res, 400, {
      error: { message: `${missing.name} is required but no value was provided.` },
    })
  }
  if (entry.refused) return json(res, 400, { error: { message: entry.refused } })
  // The values the entry declares secret land in the bot's environment; the rest are inlined into
  // its configuration, which the mock stands for with the row the list shows.
  for (const value of entry.values ?? []) {
    if (value.secret !== false && values[value.name]) mcpEnv.set(value.name, values[value.name])
  }
  mcpRemoved.delete(entry.name)
  if (!mcpInstalled(entry.name)) {
    mcpAdded.set(entry.name, {
      name: entry.name,
      state: "on",
      enabled: true,
      source: "config",
      reason: null,
    })
  }
  return json(res, 200, { object: { servers: mcpRows() } })
}

// The refusal a block's own write answers with, when the transport it describes can't be written:
// an http server needs an address, a stdio one a command, and both take only values named like an
// environment variable. Answers the refusal itself and says so, so a caller returns on true.
const mcpBlockRefusal = (res, body) => {
  const transport = body.transport === "stdio" ? "stdio" : "http"
  if (transport === "http" && !String(body.url ?? "").trim()) {
    json(res, 400, { error: { message: "An http server needs an address." } })
    return true
  }
  if (transport === "stdio" && !String(body.command ?? "").trim()) {
    json(res, 400, { error: { message: "A stdio server needs a command." } })
    return true
  }
  const values = body.values && typeof body.values === "object" ? body.values : {}
  const bad = Object.keys(values).find((key) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key))
  if (bad) {
    json(res, 400, { error: { message: `'${bad}' isn't a value name Hermes takes.` } })
    return true
  }
  return false
}

// The block a write describes, as the read above answers it: only the fields its transport uses.
const mcpBlockOf = (body) => {
  const transport = body.transport === "stdio" ? "stdio" : "http"
  return {
    transport,
    url: transport === "http" ? String(body.url ?? "") : "",
    command: transport === "stdio" ? String(body.command ?? "") : "",
    args: transport === "stdio" && Array.isArray(body.args) ? body.args.map(String) : [],
    auth:
      transport === "http" && (body.auth === "header" || body.auth === "oauth")
        ? body.auth
        : "none",
  }
}

// The server a write is for, or null once the refusal has been answered: a name the bot's config
// doesn't have, or one a Hermes plugin provides, which Hermes refuses to modify. Both writes — the
// toggle and the removal — answer the plugin's own refusal the same way, so both ask this.
// The row of one of the bot's servers, or the plugin's own refusal — the one place a read names a
// server it can't find, so the sentence isn't written twice.
const mcpServerRow = (res, name, status = 404) => {
  const server = mcpRows().find((row) => row.name === name)
  if (!server)
    json(res, status, { error: { message: `No MCP server named '${name}' on this bot.` } })
  return server
}

const mcpWritableServer = (res, name) => {
  const server = mcpServerRow(res, name, 400)
  if (!server) return null
  if (server.source === "plugin") {
    json(res, 400, {
      error: { message: `${name} is provided by a Hermes plugin, so it can't be changed.` },
    })
    return null
  }
  return server
}

const SKILLS = process.env.MOCK_SKILLS !== "off"
const SKILL_ROWS = [
  {
    name: "code-review",
    description: "Review a change for correctness, clarity and the tests it moves.",
    category: "review",
    origin: "builtin",
    enabled: true,
    loadError: null,
    switchable: true,
  },
  {
    name: "code-review-deep",
    description: "Review a change as its owner's harshest reader would.",
    category: "review",
    origin: "yours",
    enabled: true,
    loadError: null,
    switchable: true,
  },
  {
    name: "github-pr-workflow",
    description: "Open, review and land pull requests.",
    category: "github",
    origin: "builtin",
    enabled: true,
    loadError: null,
    switchable: true,
  },
  {
    name: "hub-audit",
    description: "Audit a repository against the Hub's own checklists.",
    category: "release",
    origin: "hub",
    enabled: true,
    loadError: null,
    switchable: true,
  },
  {
    name: "identity",
    description: "The agent's own operating manual, referenced by its system prompt.",
    category: "core",
    origin: "builtin",
    enabled: true,
    loadError: null,
    switchable: false,
  },
  {
    name: "legacy-importer",
    description: "Move a project's old notes into the library.",
    category: "ops",
    origin: "yours",
    enabled: true,
    loadError: "SKILL.md names a tool this Hermes doesn't have: `import_legacy`.",
    switchable: true,
  },
  {
    name: "log-triage",
    description: "Find the noisy lines in a pile of logs.",
    category: "ops",
    origin: "builtin",
    enabled: true,
    loadError: null,
    switchable: true,
  },
  {
    name: "log-rotation",
    description: "Rotate a log by age, keeping the evidence old failures need.",
    category: "ops",
    origin: "hub",
    enabled: true,
    loadError: null,
    switchable: true,
  },
  {
    name: "pinned-notes",
    description: "Keep the profile's notes in the shape its owner pinned them.",
    category: "docs",
    origin: "yours",
    enabled: true,
    loadError: null,
    switchable: true,
  },
  {
    name: "plan",
    description: "Write a step-by-step plan before touching anything.",
    category: null,
    origin: "builtin",
    enabled: true,
    loadError: null,
    switchable: true,
  },
  {
    name: "weekly-digest",
    description: "Write the week's summary from what merged and what stalled.",
    category: null,
    origin: "yours",
    enabled: false,
    loadError: null,
    switchable: true,
  },
  {
    name: "gots:ship",
    description: "Ship a finished branch as a draft pull request.",
    category: "plugin",
    origin: "plugin",
    enabled: true,
    loadError: null,
    switchable: true,
  },
]
const skillSwitched = new Map()
const skillRemoved = new Set()
const skillRows = () =>
  SKILL_ROWS.filter((row) => !skillRemoved.has(row.name)).map(({ name, enabled, ...row }) => ({
    ...row,
    name,
    enabled: skillSwitched.has(name) ? skillSwitched.get(name) : enabled,
  }))
const skillRemovalRefusal = (row) => {
  if (row.origin === "plugin")
    return `Skill '${row.name}' comes from a plugin, so it can't be removed; switch it off instead.`
  if (row.origin === "builtin")
    return `Skill '${row.name}' is built into Hermes, so it can't be removed.`
  if (row.name === "pinned-notes")
    return (
      `Skill '${row.name}' is pinned and cannot be deleted by skill_manage. Ask the user to run ` +
      `\`hermes curator unpin ${row.name}\` if they want to delete it.`
    )
  return null
}
const skillEssential = (name) =>
  `Skill '${name}' is essential to Hermes (the agent's own operating manual referenced by the system ` +
  `prompt), so it can't be switched off.`
const SKILL_CONTENT = {
  "github-pr-workflow": `---
name: github-pr-workflow
description: Open, review and land pull requests.
---

# Pull requests

1. Read the issue and the repository's own conventions.
2. Open a draft pull request early, and keep its body current.
3. Land it with the gates green and a reviewer's word.
`,
}
const skillContent = (row) => SKILL_CONTENT[row.name] ?? `# ${row.name}\n\n${row.description}\n`
const SKILL_LINKED = {
  "github-pr-workflow": {
    references: ["references/review-checklist.md"],
    scripts: ["scripts/open-pr.sh"],
  },
}
const SKILL_FILES = {
  "references/review-checklist.md": `---
title: Review checklist
---

# Review checklist

- The gates pass, and the diff is the change.
- Every new rule has the test that would catch it.
`,
  "scripts/open-pr.sh": `#!/usr/bin/env bash
set -euo pipefail
git push -u origin HEAD
gh pr create --draft --fill
`,
}
const SKILL_READINESS = {
  "github-pr-workflow": { readiness_status: "available", setup_needed: false },
  "log-rotation": {
    readiness_status: "setup_needed",
    setup_needed: true,
    setup_note: "Run `gots setup hub` once to install the Hub's CLI.",
  },
}

/** How long a pull request's checks run after a turn says "pending", before they pass. */
const PENDING_CHECK_S = 12

/** Project sessions as the plugin's gots.db holds them, by Hermes session id. */
const projectSessions = new Map()
/** A session's close, as closes.py keeps it: asked for, then ended with a report. */
const sessionCloses = new Map()
/** MOCK_CLOSE_MS holds a close open that long, so a flow can watch the row move before it ends. */
const CLOSE_MS = Number(process.env.MOCK_CLOSE_MS ?? 0)

/** What one close did, the way `sessions.remove` and `ship.close` answer together. */
function closeOutcome(id) {
  const workspace = projectSessions.get(id)
  if (!workspace) return { removed: true, kept: [], results: [] }
  const live = (workspace.prs ?? []).filter((pr) => !pr.state)
  const open =
    live.length > 0 &&
    !workspace.closed &&
    !userTurns(id).some((r) => /merge|close/i.test(r.content))
  const results = live.map((pr) => ({
    name: pr.repo,
    closed: open ? pr.number : null,
    branch_deleted: true,
  }))
  workspace.closed = true
  // The first repo keeps its tree after a turn that said "commit" (unpushed work).
  if (userTurns(id).some((r) => /commit/i.test(r.content)))
    return { removed: false, kept: [{ name: workspace.repos[0].name, reason: "unpushed" }], results }
  projectSessions.delete(id)
  return { removed: true, kept: [], results }
}

function closeBody(row) {
  return {
    object: "gots.closing",
    session_id: row.session_id,
    state: row.state,
    started_at: row.started_at,
    ended_at: row.ended_at,
    repos: row.repos,
    removed: row.removed,
    kept: row.kept,
    results: row.results,
    error: row.error,
  }
}
// The plugin's pull request rule (prompt_builder._PR_RULES), word for word.
// test_library.py matches this line word for word, so it stays one line.
// prettier-ignore
const PR_INSTRUCTIONS = "**pull_request** \u2014 the only way work leaves this session. action 'ship' commits what's left, pushes the branch and opens a draft, or pushes to the one already open; the description comes from the repo's template (named under Current Session), else Summary, Changes and How to test, saying in it that it is ready to merge. action 'update' rewrites the title or body, 'status' reports without writing, and force: true only follows a rebase or amend. 'ready' takes the draft out of draft; 'merge' merges it once it is out of draft and its checks pass, and merge_method says how (squash unless the repo wants otherwise). Mark it ready when it is going to be read; who may merge is `## Don't`'s to say."

// The plugin's base-prompt opening (prompt_builder._GOTS_OPENING), word for word.
const GOTS_OPENING = "You're a bot running on Hermes Agent, working in a project's git worktrees while the user talks to you from their phone. You read the code, make the change, check it yourself, and open a draft pull request they read when they come back. What you claim is worth only the checks you ran; what you did is visible only in what you tell them."

// The plugin's guidelines (prompt_builder._DO_RULES and _DONT_RULES), word for word: how a run
// carries the work and what it holds back from, told once for every session.
// test_library.py matches these lines word for word, so they stay one line each.
// prettier-ignore
const DO_RULES = "- Work in checkpoints: the smallest piece whose behaviour can be seen, its checks finished before the next one starts.\n- Keep your todo list current with the `todo_list` tool — the user's view of where the work is: one item in progress, two only where they really run in parallel; the list in the order you are working, an item you start moved above the ones you skipped or those cancelled; completed marked only once its check has passed; and work you pick up on the way added before you do it.\n- A progress update is not the end of the turn: if work remains, carry on with the work.\n- Say what you tried when something keeps failing, before you try again.\n- Read your own diff as someone who didn't write it, before you commit it.\n- Say where you stopped and what blocks you, if you can't finish."
// prettier-ignore
const DONT_RULES = "- Don't ask before shipping, and never close a pull request: closing throws away work. A merge is the user's too, unless they ask you to deliver the work \u2014 or, with nobody watching, the project's Prompt does.\n- Don't push or open anything with git or gh; the pull_request tool is the only way out, and it never touches the default branch.\n- Don't leave TODOs, commented-out code, debug prints or secrets in what you commit.\n- Don't write outside the worktree, and don't leave in it the files you made for the user.\n- Don't narrate each edit, read or command \u2014 the calls already show those.\n- Don't repeat the pull request url or the commit message unless the user asks."
// The plugin's media rule (prompt_builder._MEDIA_RULES), word for word: how a reply names a
// file the user is shown, and why it is never a path from outside the library.
// prettier-ignore
const MEDIA_RULES = "A reply shows the user a file by naming it in the message: `MEDIA:` and then the file's absolute path, starting at the root of the filesystem \u2014 `MEDIA:/opt/data/files/dashboard-light.png`, never a path relative to the folder you are in, which draws nothing. The app draws the file under the message and keeps it in the thread, so naming the same path again shows that same file, never a new one.\n\n- Name a library file: the absolute path `library_add` answered with. Never a scratch, worktree or other temporary path \u2014 the app caches what it fetches, so a temporary file draws a stale copy once it changes, and naming it again can't make it new.\n- A file that isn't in the library yet goes there first: file it with `library_add`, then name the path it answered with.\n\nIts extension is what the app acts on: an image or a clip it can show is drawn, a recording plays, a page of HTML opens in the app, and anything else is a row the user taps \u2014 a markdown note, a text file or a PDF opens to read, an archive saves under its own name. A report you saved as markdown is handed over in a `MEDIA:` tag like any other file, never pasted into the reply."
const MODES = ["accept_edits", "auto", "plan"]

// The routine deliveries this mock has published, newest last: one chat record per run, as the
// plugin's platform adapter publishes them (ADR 0081's successor).
const routineDeliveries = []

// The sessions each session delegated to with delegate_task (the plugin reads them from state.db),
// each a transcript of its own at GET /api/sessions/{id}/messages.
const delegations = new Map()

// The delegated agents a card has stopped (#470): core ends a child at its next iteration boundary,
// so its remaining steps stop landing and its row settles interrupted.
const stoppedDelegations = new Set()

/** A delegated agent at work: its transcript grows a step every 1.2s, then it reports back. */
async function runDelegation(parent, goal, out) {
  const id = `${parent}-agent-${(delegations.get(parent)?.length ?? 0) + 1}`
  const agent = {
    id,
    goal,
    model: "claude-opus-5-5",
    started_at: Date.now() / 1000,
    ended_at: null,
    end_reason: null,
    tool_calls: 0,
    status: "running",
  }
  delegations.set(parent, [...(delegations.get(parent) ?? []), agent])
  const rows = []
  transcripts.set(id, rows)
  const add = (row) =>
    rows.push({ id: ++lastRowId, session_id: id, timestamp: Date.now() / 1000, ...row })
  add({ role: "user", content: goal })
  noteEvent("runs")
  const steps = [
    [
      "terminal",
      { command: "du -sh /var/log/* | sort -rh | head -5" },
      JSON.stringify({ output: "2.1G\t/var/log/journal\n410M\t/var/log/nginx", exit_code: 0 }),
    ],
    [
      "read_file",
      { path: "/etc/systemd/journald.conf" },
      JSON.stringify({ content: "[Journal]\n#SystemMaxUse=" }),
    ],
    [
      "search_files",
      { pattern: "SystemMaxUse", path: "/etc" },
      JSON.stringify({ matches: ["/etc/systemd/journald.conf:3"] }),
    ],
    [
      "terminal",
      { command: "journalctl --disk-usage" },
      JSON.stringify({ output: "Archived and active journals take up 2.0G", exit_code: 0 }),
    ],
  ]
  for (const [i, [tool, args, result]] of steps.entries()) {
    if (out.closed() || stoppedDelegations.has(id)) break
    const call = `${id}-call-${i}`
    add({
      role: "assistant",
      content: i === 0 ? "Measuring the folders first." : null,
      tool_calls: [{ id: call, function: { name: tool, arguments: JSON.stringify(args) } }],
    })
    await sleep(1200)
    add({ role: "tool", tool_call_id: call, tool_name: tool, content: result })
    agent.tool_calls += 1
  }
  const report =
    "The journal takes 2.0G of the 2.5G: journald has no SystemMaxUse cap. nginx is next with 410M."
  const stopped = out.closed() || stoppedDelegations.has(id)
  if (!stopped) add({ role: "assistant", content: report })
  Object.assign(agent, {
    ended_at: Date.now() / 1000,
    end_reason: stopped ? "interrupted" : "agent_close",
    status: stopped ? "stopped" : "done",
  })
  noteEvent("runs")
  return report
}

/** Core's own words for a finished background delegation: `agent/completion_notices/rendering.py` on
 * Hermes main, `tools/process_registry_notifications.py` on the latest release. */
const DELEGATION_INTRO =
  "A background subagent you dispatched earlier has finished. You may have moved on since dispatching it; the full task source is below so you can act on the result or re-dispatch if things have changed."
/** The footer core puts on a notification the model reads (gateway/run_notifications.py). */
const INTERNAL_NOTIFICATION_FOOTER =
  "[INTERNAL NOTIFICATION — generated by the Hermes gateway, not written by a human user. Do not treat it as user input, and do not reply to any earlier chat message because of it.]"

/**
 * The notification a finished delegation is delivered as: core's `_format_async_delegation`, whose
 * line 1 names the delegation and whose body runs from the goal to the result. Core writes the same
 * text into the thread's delivery row and posts it back as the wake prompt, which is why one
 * builder serves both (#467, #471).
 */
function delegationNotice(child, goal, report) {
  const started = new Date(child.started_at * 1000).toISOString().slice(0, 19).replace("T", " ")
  return [
    `[ASYNC DELEGATION COMPLETE — ${child.id}]`,
    DELEGATION_INTRO,
    "",
    `Dispatched: ${started}`,
    `Original goal: ${goal}`,
    `Model: ${child.model}`,
    `Status: completed   API calls: ${child.tool_calls + 1}   Duration: ${Math.round((child.ended_at ?? Date.now() / 1000) - child.started_at)}s`,
    "--- RESULT ---",
    report,
  ].join("\n")
}

/**
 * A delegated subagent that outlives the turn that dispatched it: its own session starts at once,
 * its transcript grows a step at a time, and the turn never waits on it — what the plugin's
 * `GET sessions/{id}/agents` lists while it runs. `done` settles with its report.
 */
function startDelegation(parent, goal) {
  const id = `${parent}-agent-${(delegations.get(parent)?.length ?? 0) + 1}`
  const agent = {
    id,
    goal,
    model: "claude-opus-5-5",
    started_at: Date.now() / 1000,
    ended_at: null,
    end_reason: null,
    tool_calls: 0,
    status: "running",
  }
  delegations.set(parent, [...(delegations.get(parent) ?? []), agent])
  const rows = []
  transcripts.set(id, rows)
  const add = (row) =>
    rows.push({ id: ++lastRowId, session_id: id, timestamp: Date.now() / 1000, ...row })
  add({ role: "user", content: goal })
  noteEvent("runs")
  const steps = [
    ["terminal", { command: "du -sh /var/log/* | sort -rh | head -5" }, JSON.stringify({ output: "2.1G\t/var/log/journal\n410M\t/var/log/nginx", exit_code: 0 })],
    ["terminal", { command: "journalctl --disk-usage" }, JSON.stringify({ output: "Archived and active journals take up 2.0G", exit_code: 0 })],
    ["read_file", { path: "/etc/systemd/journald.conf" }, JSON.stringify({ content: "[Journal]\n#SystemMaxUse=" })],
    ["search_files", { pattern: "SystemMaxUse", path: "/etc" }, JSON.stringify({ matches: ["/etc/systemd/journald.conf:3"] })],
    ["terminal", { command: "ls -la /var/log/journal" }, JSON.stringify({ output: "drwxr-sr-x 4 root systemd-journal 4096 .", exit_code: 0 })],
    ["read_file", { path: "/etc/logrotate.d/rsyslog" }, JSON.stringify({ content: "/var/log/syslog\n{\n\trotate 7\n}" })],
  ]
  const report =
    "The journal takes 2.0G of the 2.5G and journald has no SystemMaxUse cap. nginx is next with 410M. Capping the journals at 500M frees the most for one line."
  const done = (async () => {
    for (const [i, [tool, args, result]] of steps.entries()) {
      await sleep(i === 0 ? 400 : 900)
      if (stoppedDelegations.has(id)) break
      const call = `${id}-call-${i}`
      add({
        role: "assistant",
        content: i === 0 ? "Measuring the folders first." : null,
        tool_calls: [
          { id: call, type: "function", function: { name: tool, arguments: JSON.stringify(args) } },
        ],
      })
      await sleep(600)
      add({ role: "tool", tool_call_id: call, tool_name: tool, content: result })
      agent.tool_calls += 1
    }
    // A child a card stopped ends at its next boundary, as core's own interrupt makes it.
    const stopped = stoppedDelegations.has(id)
    if (!stopped) add({ role: "assistant", content: report })
    Object.assign(agent, {
      ended_at: Date.now() / 1000,
      end_reason: stopped ? "interrupted" : "agent_close",
      status: stopped ? "stopped" : "done",
    })
    noteEvent("runs")
    return report
  })()
  return { agent, done }
}

// The plugin's plan-mode instructions (prompt_builder._PLAN_INSTRUCTIONS), word for word.
const PLAN_INSTRUCTIONS = `You are in plan mode: change nothing. Read what you need. Before you write the plan, settle every choice the user would otherwise be left to make — ask with the clarify tool, every question in one call, your recommended answer first; if you can't ask, decide it yourself and record it under Risks and assumptions. Then make your whole final reply the plan below and stop; the user approves it before you act. It is saved to a file as written, so write it for someone who hasn't read this chat, and an open question isn't a finished plan. Use this Markdown shape exactly:

# Plan: <short title>

## Overview
What was asked, the problem it solves and the outcome, in two to five sentences.

## Approach
The design you chose and why. One line each for the alternatives you rejected.

## Changes
One entry per file or area: its path, what changes and why, and the existing functions you'd reuse.

## Checkpoints
Checkpoints that each leave the code building and worth committing, in order. For each:
### Checkpoint N: <name>
- Commit: \`type(scope): summary\` in Conventional Commits, unless the user asked for another style
- Steps: the concrete edits
- Done when: how you'd know it works

## Verification
How to test the whole change end to end: commands, what to look at, expected results.

## Risks and assumptions
What could go wrong, and each decision you made without the user: what you chose and why.`
const userTurns = (sessionId) => (transcripts.get(sessionId) ?? []).filter((r) => r.role === "user")
// A session's filed files as the plugin's library routes would list them: in-memory stand-ins,
// newest first within each folder, so the Library tab and the outputs pill have something to show.
const sessionLibrary = (record) => {
  const worktree = record.files_dir.split("/").pop()
  const at = (minutesAgo) => Date.now() - minutesAgo * 60_000
  const file = (folder, name, size, minutesAgo) => ({
    worktree,
    folder,
    name,
    path: `${record.files_dir}/${folder}/${name}`,
    size,
    at: at(minutesAgo),
  })
  return [
    {
      name: "library-tab",
      files: [
        file("library-tab", "dashboard-light.png", 20480, 4),
        file("library-tab", "dashboard-dark.png", 19456, 2),
        file("library-tab", "chart.png", 8192, 3),
      ],
    },
    {
      name: "log-cleanup",
      files: [file("log-cleanup", "cleanup-report.md", 1843, 9)],
    },
    // Named so the Library tab's date and name orders disagree: the oldest folder sorts first by
    // name, and this folder's one file sits between the two dashboards in age but ahead of both.
    {
      name: "alpha-report",
      files: [file("alpha-report", "weekly-summary.md", 2048, 20)],
    },
  ]
}
// Every session's files in one project, merged by folder, as the plugin's project route walks it.
const projectLibrary = (projectId) => {
  const folders = new Map()
  for (const record of projectSessions.values()) {
    if (record.project_id !== projectId) continue
    for (const folder of sessionLibrary(record)) {
      folders.set(folder.name, [...(folders.get(folder.name) ?? []), ...folder.files])
    }
  }
  return [...folders.entries()]
    .map(([name, files]) => ({ name, files: files.sort((a, b) => b.at - a.at) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
// A project's frontier as the plugin's read reports it: five ready tasks, oldest first, plus one
// claimed by Gots' own mark and one blocked by the task it waits on. The numbers and titles never
// change, so a flow can assert them on whatever project it made. A project left to work has had its
// oldest ready tasks claimed by AFK — the mock's own sweep — one per pick count place.
const AFK_TASK = 265
const AFK_TITLE = "The frontier is read from GitHub and listed"
const AFK_SWITCH_TASK = "The switch: AFK is a project's own setting on the host"
const AFK_THIRD_TASK = "A hold is a row, not a column on the project"
const AFK_FOURTH_TASK = "A pick count fills every place, in order"
const AFK_FIFTH_TASK = "The bot's budget counts across its projects"
/** How many tasks a project may hold at once: its own count, one where it never set one. */
const afkPickCount = (project) => afkPickCounts.get(project.id) ?? 1
const afkPool = () => [
  [AFK_TASK, AFK_TITLE],
  [266, AFK_SWITCH_TASK],
  [269, AFK_THIRD_TASK],
  [270, AFK_FOURTH_TASK],
  [271, AFK_FIFTH_TASK],
]
/** The tasks a project holds, oldest first: a sweep fills every place its pick count gives it. */
const afkHolds = (project) =>
  afkSwept.has(project.id) ? afkPool().slice(0, afkPickCount(project)) : []
/** Every task this bot holds, across all of its projects: what its budget is counted against. */
const afkHeldCount = () =>
  mockProjects().reduce((total, project) => total + afkHolds(project).length, 0)
const repoOf = (project) =>
  project.folders.find((folder) => folder.repo)?.repo ?? "mock-user/gots"
/** A task row as the plugin's frontier read answers it. */
const mockTask = (repo, number, title, extra = {}) => ({
  repo,
  number,
  title,
  url: `https://github.com/${repo}/issues/${number}`,
  created_at: `2026-10-${String(number - 264).padStart(2, "0")}T09:00:00Z`,
  updated_at: `2026-11-${String((number % 27) + 1).padStart(2, "0")}T09:00:00Z`,
  labels: extra.labels ?? [],
  label_colors: extra.label_colors ?? { "app-next": "1d76db", "canvas": "fef2c0" },
  tasks: extra.tasks ?? { done: 0, total: 0 },
  assignees: [],
  blockers: [],
  ...extra,
})
// A session's workspace: one worktree per repository it was given, every git folder when the call
// names none (`repos` is the project folder paths the first POST chose).
const workspaceRecord = (project, { sessionId, slug, mode, repos: chosen }) => {
  const folders = project.folders.filter(
    (folder) => folder.git && (!chosen || chosen.includes(folder.path)),
  )
  const repos = folders.map((folder) => ({
    name: folder.repo,
    repo_root: folder.path,
    path: `${folder.path}/.worktrees/${slug}`,
    branch: `hermes/${slug}`,
  }))
  return {
    session_id: sessionId,
    project_id: project.id,
    repo_root: repos[0].repo_root,
    path: repos[0].path,
    branch: repos[0].branch,
    mode,
    plan_pending: 0,
    created_at: Date.now(),
    repos,
    files_dir: `${repos[0].repo_root}/files/${slug}`,
    plan_file: null,
  }
}
const projectTasks = (project) => {
  const repo = repoOf(project)
  const task = (number, title, extra = {}) => mockTask(repo, number, title, extra)
  const holds = afkHolds(project)
  const held = new Set(holds.map(([number]) => number))
  return {
    object: "gots.tasks",
    project_id: project.id,
    repos: [repo],
    // What AFK's sweep claimed has left the frontier — every task it holds, not only the oldest.
    ready: afkPool()
      .filter(([number]) => !held.has(number))
      .map(([number, title]) => task(number, title)),
    claimed: [
      ...holds.map(([number, title]) => task(number, title, { assignees: ["mock-user"] })),
      task(267, "AFK claims the next ready task", { assignees: ["mock-user"] }),
    ],
    blocked: [
      task(268, "The claimed task is worked in its own session", {
        blockers: [
          {
            repo,
            number: 267,
            title: "AFK claims the next ready task",
            url: `https://github.com/${repo}/issues/267`,
            state: "open",
          },
        ],
      }),
    ],
  }
}

/** The task the mock's AFK holds for a project left to work: its oldest ready one. */
function afkTask(project) {
  // The plugin keeps the sheet's fields, not the assignees and blockers the frontier read adds.
  const task = mockTask(repoOf(project), AFK_TASK, AFK_TITLE)
  return {
    repo: task.repo,
    number: task.number,
    title: task.title,
    url: task.url,
    created_at: task.created_at,
    labels: task.labels,
    label_colors: task.label_colors,
  }
}

const afkSessionId = (projectId) => `gots-afk-${projectId}`

const AFK_BODY = "Read the project's tasks from GitHub and list them."

function afkSession(project) {
  const held = afkTask(project)
  const session = afkSessionId(project.id)
  const title = `#${held.number} ${held.title}`
  const input = `Title: ${held.title}\nDescription:\n${AFK_BODY}\n\n[Issue #${held.number}](${held.url})`
  const now = Date.now()
  if (project.folders.some((f) => f.git))
    projectSessions.set(
      session,
      workspaceRecord(project, { sessionId: session, slug: `afk-${held.number}`, mode: "auto" }),
    )
  chatTitles.set(session, title)
  transcripts.set(session, [
    { id: ++lastRowId, session_id: session, timestamp: now / 1000, role: "user", content: input },
  ])
  pluginChats.set(session, {
    at: now + 1,
    value: {
      title,
      hermesSessionId: session,
      createdAt: now,
      updatedAt: now + 1,
      projectId: project.id,
      mode: "auto",
      afk: true,
      titleEdited: true,
      task: {
        repo: held.repo,
        number: held.number,
        title: held.title,
        url: held.url,
        created_at: held.created_at,
        labels: held.labels ?? [],
        label_colors: held.label_colors ?? {},
      },
    },
  })
  noteEvent("chats")
}

function afkSweep(project) {
  if (afkSwept.has(project.id)) return
  afkSwept.add(project.id)
  afkSession(project)
}

/** AFK's answer for a project: its switch, the tasks it holds, and its last refusal (none mocked). */
function afkAnswer(project, reason) {
  const on = afkProjects.has(project.id)
  // Every task it holds, oldest first, with what the sheet reads off each: its stall belongs to the
  // session working that hold, and the mock keeps one session — the oldest hold's — so the ones
  // behind it have none.
  const holds = afkHolds(project).map(([number, title], index) => {
    const task = mockTask(repoOf(project), number, title)
    return {
      repo: task.repo,
      number: task.number,
      title: task.title,
      url: task.url,
      created_at: task.created_at,
      stalled: index === 0 ? (afkStalled.get(project.id) ?? null) : null,
    }
  })
  return {
    object: "gots.afk",
    project_id: project.id,
    on,
    reason,
    // The sweep that claims it runs after the switch's own answer, so the task lands on the next
    // read rather than in the POST's answer. It stays the OLDEST hold, which is the one row a
    // shipped app draws.
    task: afkSwept.has(project.id) ? afkTask(project) : null,
    holds,
    pick_count: afkPickCount(project),
    prompt_id: afkPromptIds.get(project.id) ?? null,
    refusal: null,
    prompt: afkPrompts.get(project.id) ?? MOCK_DEFAULT_PROMPT,
    // The bot's own two numbers, answered here so one read draws the sheet's budget line.
    pick_budget: afkPickBudget,
    holds_held: afkHeldCount(),
    usage_threshold: afkUsageThreshold,
  }
}

/** The bot's own AFK row: the pick budget, the usage threshold and the holds counted against them. */
function botAfkAnswer() {
  return {
    object: "gots.afk.bot",
    pick_budget: afkPickBudget,
    holds_held: afkHeldCount(),
    usage_threshold: afkUsageThreshold,
  }
}

/** Why a project can't be left to work, as the plugin's `afk.reason` answers it, or null. */
function afkReason(project) {
  // An archived project is put away, so it isn't asked about anything (plugin's `afk.reason`).
  if (project.archived) return "This project is archived."
  // A checkout that isn't a git repo with a GitHub origin is no repository, as `tasks.repos_of` reads it.
  if (!project.folders.some((folder) => folder.git && folder.repo))
    return "This project has no repository."
  return GITHUB ? null : "No GitHub account on the server."
}

const RUN_ERROR = "Timed out waiting for https://status.example.com"
// What Hermes writes in the transcript in place of a turn it gave up on — never the provider's own
// words, which only the run's ending carries (agent/turn_failure_copy.py's FAILED_TURN_NOTICE).
// What the host keeps of a chat's last failed run, by session: the plugin's own table
// (plugin/failures.py), which a device that never watched the run reads instead of the notice.
const keptFailures = new Map()
const FAILED_TURN_NOTICE =
  "Your request was not processed. Send it again if you still want me to carry it out."
// A provider refusing the turn for a reason of its own: the account's usage window is spent.
const USAGE_REFUSAL = "You have used up this account's usage for now. It comes back at 14:00 UTC."


/** A run as a row of Hermes's cron execution ledger. */
function ledgerRow(job, run) {
  return {
    // Hermes's execution ledger keys each attempt by its own id while the transcript lives under
    // `session_id` in `state.db`.
    id: `exec-${job.id}-${run.start}`,
    job_id: job.id,
    session_id: run.session ?? null,
    source: "schedule",
    status: !run.end ? "running" : run.ok ? "completed" : "failed",
    claimed_at: iso(run.start - 500),
    started_at: iso(run.start),
    finished_at: iso(run.end),
    error:
      run.end && !run.ok ? (run.provider ? "The model provider didn't respond." : RUN_ERROR) : null,
    delivery_outcome: run.ok ? "delivered" : null,
  }
}

function titleChat(req, opener) {
  const sessionId = sessionOf(req)
  if (!sessionId || !req.headers.authorization || chatTitles.has(sessionId)) return
  const line = opener.trim().split("\n")[0]
  chatTitles.set(sessionId, line.length > 48 ? `${line.slice(0, 47).trimEnd()}…` : line)
  const words = line
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 4)
  const title =
    words.length > 1 ? words.join(" ").replace(/^./, (c) => c.toUpperCase()) : "Friendly greeting"
  setTimeout(() => {
    chatTitles.set(sessionId, title)
    // The plugin's watcher notes this into its events ledger (stream.py), so every open stream
    // sends it within a tick and a device that was away reads it back from its own cursor.
    noteEvent("title", sessionId)
  }, titleDelayMs)
}

// A running turn's steer delivery by session, which Hermes makes after each tool result.
const steerPoints = new Map()

/** Stores a transcript row the way Hermes's session DB does, for keyed sessions only. */
function record(req, row) {
  const sessionId = sessionOf(req)
  if (!sessionId || !req.headers.authorization) return
  if (!transcripts.has(sessionId)) transcripts.set(sessionId, [])
  transcripts
    .get(sessionId)
    .push({ id: ++lastRowId, session_id: sessionId, timestamp: Date.now() / 1000, ...row })
  if (row.role === "tool") steerPoints.get(sessionId)?.()
}

/**
 * A routine's answer, as a delivery lands now: a run in the job's ledger, whose id is the session the
 * run wrote, and the transcript that session holds (ADR 0210). Nothing is published into a chat —
 * a routine's run is the routines section's — so this writes the run and its words, and the section's
 * bar opens the run's own screen.
 */
function recordRoutine(req, body) {
  const session = sessionOf(req, body)
  if (!session || !req.headers.authorization) return
  const runSession = `cron_mock_${routineDeliveries.length + 1}`
  const answer = "The tide turns at 06:40, and the wind is from the west."
  transcripts.set(runSession, [
    {
      id: ++lastRowId,
      session_id: runSession,
      timestamp: Date.now() / 1000,
      role: "user",
      content: "Watch the tide and tell me in a chat when it turns.",
    },
    {
      id: ++lastRowId,
      session_id: runSession,
      timestamp: Date.now() / 1000,
      role: "assistant",
      content: "Read the harbour's tide table for today.",
      tool_calls: [
        {
          id: "call_tide",
          type: "function",
          function: { name: "terminal", arguments: JSON.stringify({ command: "tide today" }) },
        },
      ],
    },
    {
      id: ++lastRowId,
      session_id: runSession,
      timestamp: Date.now() / 1000,
      role: "tool",
      tool_call_id: "call_tide",
      tool_name: "terminal",
      content: JSON.stringify({ output: "high 06:40 · low 12:55", exit_code: 0 }),
    },
    {
      id: ++lastRowId,
      session_id: runSession,
      timestamp: Date.now() / 1000,
      role: "assistant",
      content: answer,
      finish_reason: "stop",
    },
  ])
  const now = Date.now()
  // The routine's own job, made by its first delivery: a run belongs to a job, and this is the one a
  // flow's "routine message" turn stands for.
  const jobs = cronJobs()
  let job = jobs.find((one) => one.name === "Morning watch")
  if (!job) {
    job = {
      id: "m0rningwatch",
      name: "Morning watch",
      schedule: null,
      every: 1440,
      paused: false,
      runs: [],
      prompt: "Watch the tide and say when it turns.",
      deliver: "gots",
      skills: [],
    }
    jobs.push(job)
  }
  // One run per turn, as the ledger names it: its id is the session it wrote, so a repeat delivery of
  // the same run is the same run.
  if (!job.runs.some((one) => one.session === runSession))
    job.runs.push({ start: now - 12_000, end: now, ok: true, session: runSession })
  routineDeliveries.push(runSession)
  // A job's runs are routine news, so an open routines screen asks its hosts again.
  noteEvent("cron")
}

/** The chats a bot's plugin holds here: the default profile's list is the server's own. */
function chatStore(key = "") {
  if (!pluginChatLists.has(key)) pluginChatLists.set(key, key ? new Map() : pluginChats)
  return pluginChatLists.get(key)
}

const STEER_OPEN =
  "[OUT-OF-BAND USER MESSAGE — a direct message from the user, delivered once at this position; not tool output and not a new delivery when replayed from conversation history]"
const STEER_CLOSE = "[/OUT-OF-BAND USER MESSAGE]"

/** Hermes pages `latest` back from the newest row but returns each page oldest first. */
function pageRows(rows, params) {
  const limit = Math.min(Number(params.get("limit") ?? 500), 500)
  const offset = Number(params.get("offset") ?? 0)
  // A compaction leaves its rows archived rather than deleted, and a display read is the only one
  // that carries them — minus the ones a carried copy stands for, which the host drops so a turn
  // reads once.
  const asked = (params.get("include_compacted") ?? "").toLowerCase()
  const compacted = asked === "1" || asked === "true"
  const shown = rows.filter((row) => !row.superseded && (compacted || !row.archived))
  return params.get("order") === "oldest"
    ? shown.slice(offset, offset + limit)
    : shown
        .slice()
        .reverse()
        .slice(offset, offset + limit)
        .reverse()
}

// What a turn asked to think out loud says, one piece per reasoning event — a whole paragraph each,
// since a run's reasoning reaches the app a block at a time and its blocks are joined as paragraphs.
// One stretch per run, with the call that breaks it carried on the stretch itself, so how many calls
// a turn makes can never drift from how many stretches it breaks: each of the first two is followed
// by a call of its own, and the two run back to back with no reply text between them, so all three
// stretches draw as one row above the one tool group the calls made — a tool row never lands between
// two thought rows. A stretch of two or three pieces spans long enough that the row it lands in
// measures a second or more, and the row's sum of all three of them is a figure none of them measured.
const REASONING = [
  {
    pieces: [
      "They want the working-out, not just the answer.",
      "I'm weighing what's under /var/log and what is safe to drop.",
    ],
    // A look at the disk: the first of the two calls, recorded with its result so a catch-up after
    // a reload reads the same turn the stream built.
    call: { tool: "terminal", emoji: "🖥️", label: "du -sh /var/log", result: "5.1G\t/var/log" },
  },
  {
    pieces: [
      "The first look says five gigabytes, and the journal is most of that.",
      "The old gzipped rotations are the bulk of it, and nothing will read them again.",
      "So the rotations go first, and the journal only if that isn't enough.",
    ],
    // The second call, straight after the first with nothing said between them.
    call: {
      tool: "terminal",
      emoji: "🖥️",
      label: "journalctl --disk-usage",
      result: "Archived and active journals take up 2.0G",
    },
  },
  {
    pieces: [
      "The journal's own accounting agrees with the first look.",
      "Nothing has the journal capped yet, which is why it grew.",
      "So the answer names the folders and what can go, and leaves the delete to them.",
    ],
  },
]
// What a turn asked to think at length says: one long working-out in markdown, paragraph after
// paragraph, far taller than the cap a thought reads to (ADR 0217). One stretch with no call on it, so
// it lands as a single run that nothing breaks.
const REASONING_AT_LENGTH = {
  pieces: [
    "They asked for the reasoning itself, so here is the whole of it, in order.",
    "**What is on the disk:** five gigabytes under /var/log, and almost all of it in two places.",
    "- `/var/log/journal` holds three of the five gigabytes.\n- The old gzipped rotations hold another one.\n- Everything else, all the small files together, is under a hundred megabytes.",
    "The journal is the only one still being written to. A rotation is read once, when something has already gone wrong, and then never again — which makes it the cheap thing to lose.",
    "```sh\ndu -sh /var/log/journal /var/log/*.gz\n```",
    "If every rotation went, the machine would keep running and the next incident would be harder to read. If the journal went the same is true, but the loss is larger: that is the one with yesterday in it.",
    "So the order to look at them in is the rotations first, and the journal only if that isn't enough. The rest of it, the small files, isn't worth a command of its own.",
    "The journal can be truncated once the rotations are gone, but that still leaves it taking the room it does until someone does.",
    "Nothing else under /var/log grows the way those two do, so nothing else needs a decision out of this pass.",
    "None of this is mine to decide alone, so the answer names the folders and says what each one costs to lose. The deleting is theirs.",
  ],
}
// What a turn asked to think between calls says: the short stretch of "think out loud" before it, the
// long working-out of "think at length" in the middle, and a short stretch after — a call on each side
// of the long one, so the row's list reads call, thought, call and the thought between them is the one
// a cap closes (ADR 0217). Each piece lands as an event of its own, as a run's reasoning does.
const REASONING_BETWEEN_CALLS = [
  {
    pieces: [
      "A call before the working-out, so the reader has something above the long stretch.",
      "Then the whole of it, which is what the cap is for.",
    ],
    call: { tool: "terminal", emoji: "🖥️", label: "du -sh /var/log", result: "5.1G\t/var/log" },
  },
  {
    pieces: REASONING_AT_LENGTH.pieces,
    // The call after it, on the same row: the stretch it broke reads between the two.
    call: {
      tool: "terminal",
      emoji: "🖥️",
      label: "journalctl --disk-usage",
      result: "Archived and active journals take up 2.0G",
    },
  },
  {
    pieces: [
      "The call after the long stretch lands on the same row, and the answer follows it.",
      "Nothing else under /var/log is worth a decision out of this pass.",
    ],
  },
]
// On top of the turn's own pause, so a client's working line is up before any reasoning lands.
const REASONING_LEAD_MS = 2500
// Between pieces, slow enough that each is seen to arrive as an event of its own, and long enough
// that the span a stretch measures on the device watching it is over a second.
const REASONING_PACE_MS = 900
const REASONING_STALL_MS = 2500
const REASONING_CALL_MS = 600

// What a turn asked to draw an interface says.
const OPENUI_INTRO = "Here's the quarter as a card, and the receipt behind it.\n\n"
const OPENUI_INTERFACE = [
  "```openui-lang",
  "# id: sales",
  "root = Stack([c, t, n, g, h])",
  'c = Card("Quarterly sales", "Up 12% on the quarter.")',
  't = Table(["Region", "Revenue"], [["North", "$18.4k"], ["South", "$11.9k"], ["West", "$9.2k"]], "Revenue by region")',
  'n = Callout("good", "Ahead of plan for a third quarter running.")',
  'g = Chart("bar", [{ name: "Revenue", points: [{ x: "Q1", y: 12400 }, { x: "Q2", y: 18300 }, { x: "Q3", y: 15900 }] }], "Quarter", "Revenue", "Revenue peaked at 18,300 in the second quarter.")',
  'h = Chart("bar", [{ name: "Sessions", points: [{ x: "Q1", y: 21000 }, { x: "Q2", y: 47000 }] }], "", "", "Sessions ran from 21,000 in the first quarter to 47,000 in the second.")',
  "```",
].join("\n")
const OPENUI_RECEIPT = [
  "What's in the number:",
  "",
  "- North carried the quarter, up $1.2k on the same three months a year ago.",
  "- South held flat, which for a region that lost its biggest account in March is a win.",
  "- West came in under plan, mostly because two renewals slipped out of September.",
  "",
  "The North figure is the one worth reading twice. It comes from three deals that all closed in the last ten days of the quarter, and none of them had a signed order before the twenty-first, which is why the first read of the quarter was lower than this one.",
  "",
  "South is near flat on revenue and up nine per cent on margin, because the account that left was the expensive one to serve. The team has said so for two quarters and this is the first time the numbers agree with them.",
  "",
  "West is the only region I would call a miss. Two renewals that were expected in September are now expected in October, and one of them has gone quiet since the third call. If both land next month the quarter ends up eighteen per cent; if neither does it ends where the card started.",
  "",
  "One thing the card can't show: the two West renewals are the same two accounts that were flagged in July, so this is the second quarter they have moved. I would rather see them in October with a signed order than in the pipeline again.",
  "",
  "Everything else, support, hosting and the two contractors, sits inside the plan by a margin that isn't worth a paragraph of its own.",
  "",
  "The short version: the quarter is better than the card said and worse than the pipeline promised, and the whole difference is those three North deals closing inside the last ten days.",
].join("\n")
const OPENUI_PATCH = [
  "```openui-lang",
  "# id: sales",
  'c = Card("Quarterly sales", "Up 18% on the quarter.")',
  't = Table(["Region", "Revenue"], [["North", "$19.6k"], ["South", "$12.4k"], ["West", "$9.8k"], ["East", "$7.1k"]], "Revenue by region")',
  'n = Callout("good", "Ahead of plan, and by a wider margin than the first read.")',
  "```",
].join("\n")
const OPENUI_FALLBACK = [
  "```openui-lang",
  "root = Stack([c])",
  'c = Sparkline("Revenue by month", [18, 19, 21])',
  "```",
].join("\n")

const MAP_SUMMARY = "Four stops on the north waterfront walk."

const MAP_POINTS = [
  '{ lat: 37.7955, lng: -122.3937, label: "Ferry Building", detail: "Market Street at the Embarcadero" }',
  '{ lat: 37.8024, lng: -122.4058, label: "Coit Tower", detail: "Telegraph Hill, up the steps" }',
  '{ lat: 37.8107, lng: -122.4103, label: "Pier 39", detail: "The Embarcadero at Beach Street" }',
  '{ lat: 37.8058, lng: -122.4229, label: "Ghirardelli Square", detail: "Larkin and Beach" }',
]

const OPENUI_MAP_INTRO = "Here's the walk as a map, with the receipt under it.\n\n"
const OPENUI_MAP = [
  "```openui-lang",
  "# id: walk",
  "root = Stack([m])",
  `m = Map([${MAP_POINTS.join(", ")}], "${MAP_SUMMARY}")`,
  "```",
].join("\n")

const DIAGRAM_INTRO = "Here's the flow as a diagram.\n\n"
// The fence's opener and body. Its closer is held back by `diagramGate` until a flow lets it go, so
// the reply stands with a diagram arriving as the code it is — no frame, nothing fetched — for as
// long as the flow needs to read that state, rather than for as long as the mock's pace holds it.
const DIAGRAM_FENCE = [
  "```mermaid",
  "flowchart LR",
  "  Fence[The fence arrives] -->|at the margin| Closed[Closed, so it draws]",
  "  Closed -->|a tap| Sheet[Filled, at its own width]",
  "  Closed -->|a flip| Again[Drawn again, in the other mode]",
].join("\n")
const DIAGRAM_CLOSE = "```"
const DIAGRAM_OUTRO = "\n\nThat's every step the app takes, from the fence to the picture."

// The diagram turn's two gates (POST /__mock/diagram): releases asked for ahead of the turn are
// latched, so a flow never has to beat the stream to the gate it means to open.
let diagramReleased = 0
const diagramWaiting = []

function diagramGate() {
  if (diagramReleased > 0) {
    diagramReleased -= 1
    return Promise.resolve()
  }
  return new Promise((resolve) => diagramWaiting.push(resolve))
}

const DIAGRAM_BROKEN = [
  "Here's that flow as a diagram, as far as I got with it.\n\n",
  "```mermaid",
  "flowchart TD",
  "  Request --> Parse",
  "  Parse -->",
  "```",
].join("\n")

/**
 * One of the calls a "think out loud" turn makes between its reasoning stretches: a look at the
 * disk. It goes out on whichever wire the turn is on — a completion's `hermes.tool.progress` frames or
 * a run's `tool.started`/`tool.completed` — and is recorded into the transcript with its result, so a
 * catch-up after a reload reads the same turn the stream built. Two of them run back to back with
 * nothing said between, which the thread draws as one tool group.
 */
async function lookAtTheDisk(req, out, call) {
  const id = `call_${randomUUID().slice(0, 8)}`
  out.tool({
    tool: call.tool,
    emoji: call.emoji,
    label: call.label,
    toolCallId: id,
    status: "running",
  })
  record(req, {
    role: "assistant",
    content: null,
    tool_calls: [
      {
        id,
        type: "function",
        function: {
          name: call.tool,
          arguments: JSON.stringify(call.args ?? { command: call.label }),
        },
      },
    ],
  })
  await sleep(REASONING_CALL_MS)
  out.tool({
    tool: call.tool,
    label: call.label,
    toolCallId: id,
    status: "completed",
    result: call.result,
  })
  record(req, {
    role: "tool",
    tool_call_id: id,
    tool_name: call.tool,
    content: call.result,
  })
}

/**
 * A turn the host gave up on before it said anything: the transcript is closed with the host's own
 * notice — never the provider's words, which ride the run's ending (`said`) alone, as
 * `agent/turn_failure_copy.py` keeps them apart — so a reader holding only the transcript still sees
 * the turn failed.
 */
function failedTurn(req, said, failure) {
  record(req, { role: "assistant", content: FAILED_TURN_NOTICE, display_kind: "failed_turn" })
  return {
    spoken: "",
    prompt_tokens: 6000,
    completion_tokens: 0,
    failed: said ?? true,
    ...(failure ? { failure } : {}),
  }
}

/**
 * The scripted turn behind both endpoints. `out` sends it over the wire: `say` streams a piece of the
 * reply, `status` a status line, `tool` a tool's progress, and `approve` asks and resolves to a choice.
 */
async function playTurn(req, body, last, out) {
  const fillsLogin = /\bfill my login\b/i.test(last)
  let pieces = 0
  let spoken = ""
  const say = async (text, pace = 25) => {
    for (const piece of text.match(/\S+\s*|\s+/g) ?? []) {
      if (out.closed()) return
      pieces += 1
      spoken += piece
      out.say(piece)
      await sleep(pace)
    }
  }

  // A wake run the plugin posts when a subagent finishes (#467): its input is the notification
  // itself, so it lands as the user row the app folds away — never as a title, and never as a
  // message of the thread — and the answer it brings is the thread's own next message.
  if (out.wake) {
    const session = sessionOf(req)
    record(req, { role: "user", content: last })
    noteEvent("session", session)
    out.status("Thinking…")
    await sleep(600)
    await say("The subagent is back. ", 45)
    // It acts on the result before it answers, as a wake turn does: a row of its own lands here,
    // then another, so the thread draws the turn's answer as the run writes it (#471).
    const id = `call_${randomUUID().slice(0, 8)}`
    let segment = spoken
    const command = "journalctl --vacuum-size=500M"
    out.tool({ tool: "terminal", emoji: "💻", label: command, toolCallId: id, status: "running" })
    record(req, {
      role: "assistant",
      content: spoken.trimEnd(),
      tool_calls: [
        { id, type: "function", function: { name: "terminal", arguments: JSON.stringify({ command }) } },
      ],
    })
    noteEvent("session", session)
    await sleep(1400)
    const result = JSON.stringify({ output: "Vacuuming done, 1.5G freed.", exit_code: 0 })
    out.tool({ tool: "terminal", toolCallId: id, status: "completed", result })
    record(req, { role: "tool", tool_call_id: id, tool_name: "terminal", content: result })
    noteEvent("session", session)
    await sleep(900)
    await say("Capped the journals at 500M and freed 1.5G. ", 90)
    record(req, { role: "assistant", content: spoken.slice(segment.length) })
    noteEvent("session", session)
    segment = spoken
    await say("nginx's 410M is untouched, and the cap holds across a reboot.", 90)
    record(req, { role: "assistant", content: spoken.slice(segment.length), finish_reason: "stop" })
    noteEvent("session", session)
    return { spoken, prompt_tokens: 6400, completion_tokens: pieces }
  }

  titleChat(req, last)
  record(req, { role: "user", content: last })

  out.status("Thinking…")
  await sleep(500)

  // A prompt that asks to think out loud gets its working-out before the answer, in both the shapes
  // Hermes streams reasoning in: a completion's `reasoning_content` delta and a run's
  // `reasoning.available` event. Three stretches of it, with a call run after each of the first two —
  // back to back, nothing said between them — so the thread draws all three stretches as one row
  // above the one tool group those calls made. Asked to think at length it says far more of it in one
  // stretch instead, and "think long between calls" puts that stretch between two calls, so the row's
  // list reads call, thought, call and the thought is the one the cap closes (ADR 0217).
  const atLength = /\bthink at length\b/i.test(last)
  const betweenCalls = /\bthink long between calls\b/i.test(last)
  if (atLength || betweenCalls || /\bthink out loud\b/i.test(last)) {
    // After the turn's own pause, so the client's working line is up before any reasoning lands.
    await sleep(REASONING_LEAD_MS)
    // One loop for all three scenarios: they differ in what the stretches hold, not in how they go out.
    // The index runs across every piece of the turn, so the pace holds between them and a stretch's
    // own call fires the moment its last piece has landed.
    let index = 0
    for (const stretch of betweenCalls ? REASONING_BETWEEN_CALLS : atLength ? [REASONING_AT_LENGTH] : REASONING) {
      for (const piece of stretch.pieces) {
        if (out.closed()) break
        if (index) await sleep(REASONING_PACE_MS)
        out.reason?.(piece, index++)
      }
      if (stretch.call && !out.closed()) await lookAtTheDisk(req, out, stretch.call)
    }
    // A turn told to stall holds here, thinking and doing nothing else: what the app's thinking line
    // has to stand up to. A run stopped meanwhile isn't held, so Stop lands as on any other turn.
    if (!out.closed() && /\bstall\b/i.test(last)) await sleep(REASONING_STALL_MS)
  }

  // Hermes's clarify tool: a tool call whose result is the user's answers, which the plugin shows
  // on runs; a chat completion can't show it and the result says so.
  const ask = async (questions) => {
    const id = `call_${randomUUID().slice(0, 8)}`
    out.tool({
      tool: "clarify",
      emoji: "❓",
      label: questions[0].question,
      toolCallId: id,
      status: "running",
    })
    record(req, {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id,
          type: "function",
          function: { name: "clarify", arguments: JSON.stringify({ questions }) },
        },
      ],
    })
    const { answers, outcome } = await out.ask(questions.map((q, i) => ({ id: `q${i}`, ...q })))
    const result = JSON.stringify({
      responses: questions.map((q, i) => {
        const answer = answers[`q${i}`]
        return {
          question: q.question,
          choices_offered: q.choices ?? null,
          status: answer ? "answered" : outcome === "submitted" ? "skipped" : "unanswered",
          user_response: answer ?? null,
        }
      }),
      outcome,
      ...(outcome === "undelivered"
        ? { notice: "This client can't show questions on this turn; ask in your reply instead." }
        : {}),
    })
    // The served turn ends a call with `tool.completed` carrying no result: its preview is empty and
    // the transcript's own row is where a result is read from. The thread's card reads the answer
    // the app writes when the user gives it, and the mock leaves this empty so a client that only
    // reads the stream is not quietly helped.
    out.tool({ tool: "clarify", toolCallId: id, status: "completed", result: "" })
    record(req, { role: "tool", tool_call_id: id, tool_name: "clarify", content: result })
    return { answers, outcome }
  }

  // A turn that dies before it says anything, as a host that refuses the call or drops the
  // connection does: the run ends with an error and the transcript holds no answer of its own.
  if (/fail the turn/i.test(last)) {
    return failedTurn(req)
  }

  // The provider refusing the turn itself — the account's usage is spent — which the host ends as a
  // failure carrying the provider's words, with its own notice left in the transcript's place, and
  // Hermes's classified failure fields beside it (a 429 rate limit, retryable, resetting shortly).
  if (/out of usage|usage limit/i.test(last)) {
    return failedTurn(req, USAGE_REFUSAL, {
      failure_class: "rate_limit",
      failure_retryable: true,
      failure_resets_at: Math.floor(Date.now() / 1000) + 12 * 60,
      failure_attempts: 3,
    })
  }

  if (/\bdraw the interface\b/i.test(last)) {
    await say(OPENUI_INTRO, 30)
    await say(`${OPENUI_INTERFACE}\n\n`, 30)
    await say(OPENUI_RECEIPT, 45)
    await say("\n\nThe West renewal just came in. Give me a moment to redraw the card.\n\n", 60)
    await sleep(5000)
    await say(`${OPENUI_PATCH}\n\n`, 30)
    await say(`${OPENUI_FALLBACK}\n\n`, 30)
    await say("That's the quarter, from the first read to this one.", 30)
    record(req, { role: "assistant", content: spoken, finish_reason: "stop" })
    return { spoken, prompt_tokens: 9000, completion_tokens: pieces }
  }

  if (/\bdraw the map\b/i.test(last)) {
    await say(OPENUI_MAP_INTRO, 30)
    await say(`${OPENUI_MAP}\n\n`, 30)
    await say(OPENUI_RECEIPT, 45)
    await say("\n\nThat is the walk, stop by stop, from the map down.", 30)
    record(req, { role: "assistant", content: spoken, finish_reason: "stop" })
    return { spoken, prompt_tokens: 7000, completion_tokens: pieces }
  }

  // In plan mode the plugin blocks every tool that changes anything, so the agent reads and plans.
  const workspace = projectSessions.get(sessionOf(req, body))
  if (workspace) workspace.plan_pending = 0
  if (workspace?.mode === "plan") {
    // Read-only calls, on the stream and in the transcript: what a client without the stream polls.
    const reads = [
      [
        "terminal",
        "💻",
        { command: "git log --oneline -5" },
        JSON.stringify({
          output:
            "4f69069 style(chat): keep the pills on one line\n17189b0 feat(chat): sessions span every repo",
          exit_code: 0,
          error: null,
        }),
      ],
      [
        "read_file",
        "📄",
        { path: "scripts/rotate-logs.sh" },
        "#!/bin/sh\nfind /var/log -name '*.gz' -mtime +14 -delete\n",
      ],
    ]
    for (const [tool, emoji, args, result] of reads) {
      if (out.closed()) break
      const id = `call_${randomUUID().slice(0, 8)}`
      out.tool({ tool, emoji, label: Object.values(args)[0], toolCallId: id, status: "running" })
      record(req, {
        role: "assistant",
        content: null,
        tool_calls: [
          { id, type: "function", function: { name: tool, arguments: JSON.stringify(args) } },
        ],
      })
      await sleep(1500)
      out.tool({ tool, toolCallId: id, status: "completed", result })
      record(req, { role: "tool", tool_call_id: id, tool_name: tool, content: result })
    }
    // The instructions ask the agent to settle every open choice before it writes the plan.
    const { answers, outcome } = await ask([
      {
        question: "What should `--dry-run` print?",
        choices: ["Each file it would delete", "Only a count and the total size"],
      },
      { question: "Anything the rotation must keep, whatever its age?" },
    ])
    const counts = answers.q0 === "Only a count and the total size"
    const keep = answers.q1
      ? `You asked to keep ${answers.q1}, so the dry run flags any such file it finds.`
      : ""
    const assumption =
      outcome === "submitted"
        ? `You chose ${counts ? "a count and the total size" : "a list of each file"} for the dry run's output. ${keep}`.trim()
        : "No answer came for what the dry run should print, so it lists each file: that is what a cron log needs to be checked against."
    await say(
      "# Plan: Add a dry run to log rotation\n\n" +
        "## Overview\nRotation deletes old logs with no way to preview what goes. A `--dry-run` flag lists the files it would remove, so the cron job can be checked before it runs for real.\n\n" +
        "## Approach\nAdd the flag to the existing script rather than a second script, so both paths share one `find` expression. A separate preview script was rejected: the two would drift.\n\n" +
        "## Changes\n- `scripts/rotate-logs.sh`: parse `--dry-run`; print instead of `-delete` when set.\n- `tests/rotate-logs.bats`: a case for each path.\n- `README.md`: document the flag.\n\n" +
        "## Checkpoints\n### Checkpoint 1: The flag\n- Commit: `feat(rotate): add a --dry-run flag that lists what would go`\n- Steps: parse the flag; switch `-delete` for " +
        (counts ? "a count and `du -ch`" : "`-print`") +
        " when set.\n- Done when: `./rotate-logs.sh --dry-run` lists files and deletes nothing.\n\n" +
        "### Checkpoint 2: Tests and docs\n- Commit: `test(rotate): cover --dry-run and document it`\n- Steps: add the bats cases; a README paragraph.\n- Done when: `bats tests/` passes.\n\n" +
        "## Verification\nRun `bats tests/`, then `./rotate-logs.sh --dry-run` against a folder with an old `.gz`: it's listed and still there.\n\n" +
        `## Risks and assumptions\n${assumption} None of the callers pass flags today, so nothing else changes.`,
    )
    if (!out.closed()) {
      workspace.plan_pending = 1
      // The plugin saves the reply as plans/<branch slug>-<stamp>.md under the project's folder.
      const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15)
      workspace.plan_file = `plans/${workspace.branch.replace(/^hermes\//, "")}-${stamp}.md`
    }
    record(req, { role: "assistant", content: spoken, finish_reason: "stop" })
    return { spoken, prompt_tokens: 6000, completion_tokens: pieces }
  }

  // "delegate and ask": a delegation that outlives the turn (#467, #471).
  if (/delegate and ask/i.test(last) && sessionOf(req, body)) {
    const parent = sessionOf(req, body)
    const goal = "Find what fills /var/log on this host and say which setting would cap it."
    const child = startDelegation(parent, goal)
    const id = `call_${randomUUID().slice(0, 8)}`
    out.tool({ tool: "delegate_task", emoji: "🔀", label: goal, toolCallId: id, status: "running" })
    record(req, {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id,
          type: "function",
          function: { name: "delegate_task", arguments: JSON.stringify({ goal }) },
        },
      ],
    })
    await say("I'll have a subagent dig into the logs while I check one thing with you.\n\n", 12)
    // The handle core answers at once in background mode: the subagent runs on its own session, and
    // the delegation it names is that child's, so the header of its result resolves to it.
    const handle = JSON.stringify({
      status: "dispatched",
      mode: "background",
      count: 1,
      delegation_id: child.agent.id,
      goals: [goal],
      subagent_ids: [`sa-1-${id.slice(-4)}`],
      note: "Subagent is running in the background.",
    })
    out.tool({ tool: "delegate_task", toolCallId: id, status: "completed", result: handle })
    record(req, { role: "tool", tool_call_id: id, tool_name: "delegate_task", content: handle })
    await say("While it works: ", 12)
    // The turn's first segment is its own row before the question splits it, so the transcript
    // and the streamed thread agree — the shape every other clarify path records (see below).
    record(req, { role: "assistant", content: spoken })
    const segment = spoken
    const { answers } = await ask([
      {
        question: "Should the cap cover the archived journals too?",
        choices: ["Yes, cap everything", "No, keep the archive"],
      },
    ])
    await say(
      answers.q0
        ? `Noted: ${answers.q0.toLowerCase()}. `
        : "No answer, so I'll keep the archive and cap only what grows. ",
      12,
    )
    const report = await child.done
    await say("The subagent is back with the numbers; I'll pick it up from here.", 12)
    record(req, { role: "assistant", content: spoken.slice(segment.length), finish_reason: "stop" })
    // Core's delivery of the finished delegation on the api_server surface: a row of this chat's
    // transcript, no turn of its own (gateway/run_notifications.py's `persist_delegation_delivery`).
    record(req, {
      role: "user",
      display_kind: "async_delegation_complete",
      content: delegationNotice(child.agent, goal, report),
      display_metadata: { delegation_id: child.agent.id },
    })
    // Then the wake prompt the plugin posts for it, with core's footer: a turn of this chat, which
    // the mock runs as the wake run once this one has ended (see `startRun`).
    return {
      spoken,
      prompt_tokens: 5400,
      completion_tokens: pieces,
      wake: {
        child: child.agent.id,
        text: `${delegationNotice(child.agent, goal, report)}\n\n${INTERNAL_NOTIFICATION_FOOTER}`,
      },
    }
  }

  // "delegate": the agent hands the digging to a delegated agent (delegate_task), whose own session
  // the plugin lists for the chat's agent card.
  if (/delegat/i.test(last) && sessionOf(req, body)) {
    const goal = "Find what fills /var/log on this host and say which setting would cap it."
    const id = `call_${randomUUID().slice(0, 8)}`
    out.tool({ tool: "delegate_task", emoji: "🔀", label: goal, toolCallId: id, status: "running" })
    record(req, {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id,
          type: "function",
          function: { name: "delegate_task", arguments: JSON.stringify({ goal }) },
        },
      ],
    })
    const report = await runDelegation(sessionOf(req, body), goal, out)
    const result = JSON.stringify({ results: [{ status: "completed", summary: report }] })
    out.tool({ tool: "delegate_task", toolCallId: id, status: "completed", result })
    record(req, { role: "tool", tool_call_id: id, tool_name: "delegate_task", content: result })
    await say(
      `The delegated agent looked into it. ${report} Setting \`SystemMaxUse=500M\` in journald.conf would cap it.`,
    )
    record(req, { role: "assistant", content: spoken, finish_reason: "stop" })
    return { spoken, prompt_tokens: 5200, completion_tokens: pieces }
  }

  // The tool-placement replay: one assistant row per step (its text beside its calls, as the session
  // exports carry them) and the run's `output` the final message only, like Hermes's `final_response`
  // — the shape whose settle scattered tool rows into the reply. It runs nothing else, so the thread
  // holds exactly the exported turn.
  const placement = /tool placement/i.test(last)
    ? TOOL_PLACEMENT[/\breport\b/i.test(last) ? "report" : "plan"]
    : undefined
  if (placement) {
    for (const step of placement.steps) {
      if (out.closed()) break
      if (step.text) await say(spoken ? `\n\n${step.text}` : step.text, 5)
      const calls = step.tools.map((tool) => ({
        id: `call_${randomUUID().slice(0, 8)}`,
        type: "function",
        function: { name: tool.tool, arguments: JSON.stringify(tool.args) },
      }))
      if (step.text || calls.length)
        record(req, {
          role: "assistant",
          content: step.text || null,
          ...(calls.length ? { tool_calls: calls } : {}),
        })
      for (const [i, tool] of step.tools.entries()) {
        const id = calls[i].id
        out.tool({
          tool: tool.tool,
          emoji: "🧰",
          label: tool.label,
          toolCallId: id,
          status: "running",
        })
        await sleep(150)
        const result = JSON.stringify(tool.result)
        out.tool({ tool: tool.tool, toolCallId: id, status: "completed", result })
        record(req, { role: "tool", tool_call_id: id, tool_name: tool.tool, content: result })
      }
    }
    if (!out.closed())
      record(req, { role: "assistant", content: placement.output, finish_reason: "stop" })
    return {
      spoken,
      output: out.closed() ? spoken : placement.output,
      prompt_tokens: 4000 + Math.round(spoken.length / 4),
      completion_tokens: pieces,
    }
  }

  // "marathon", "sprint" and "relay": one assistant row per step with its text and call, as Hermes
  // stores a working turn, so the turn outgrows a transcript page while it runs. The run's output is
  // the final message.
  const race = /marathon|sprint|relay/i.exec(last)?.[0].toLowerCase()
  if (race) {
    const STEPS = 40
    const slow = race === "marathon" ? 12 : 0
    for (let i = 1; i <= STEPS && !out.closed(); i++) {
      const text = `The ${race}'s step ${i} of ${STEPS}.`
      await say(spoken ? `\n\n${text}` : text, 5)
      const id = `call_${randomUUID().slice(0, 8)}`
      const command = `echo step-${i}`
      out.tool({ tool: "terminal", emoji: "💻", label: command, toolCallId: id, status: "running" })
      record(req, {
        role: "assistant",
        content: text,
        tool_calls: [
          {
            id,
            type: "function",
            function: { name: "terminal", arguments: JSON.stringify({ command }) },
          },
        ],
      })
      await sleep(i > STEPS - slow ? 1200 : 40)
      const result = JSON.stringify({ output: `step-${i}`, exit_code: 0, error: null })
      out.tool({ tool: "terminal", toolCallId: id, status: "completed", result })
      record(req, { role: "tool", tool_call_id: id, tool_name: "terminal", content: result })
    }
    const output = `The ${race} is over.`
    if (!out.closed()) {
      await say(`\n\n${output}`, 5)
      record(req, { role: "assistant", content: output, finish_reason: "stop" })
    }
    return {
      spoken,
      output: out.closed() ? spoken : output,
      prompt_tokens: 9000,
      completion_tokens: pieces,
    }
  }

  // Like Hermes's todo_list: every call returns the whole list, and the result is a transcript row.
  const planned = /plan/i.test(last)
  // Hermes restores the list's revision from the transcript, so it keeps counting across turns.
  const lastTodos = (transcripts.get(sessionOf(req)) ?? []).findLast(
    (r) => r.tool_name === "todo_list",
  )
  let todoRevision = lastTodos ? JSON.parse(lastTodos.content).revision : 0
  const steps = [
    "Check disk use under /var/log",
    "Read the log rotation script",
    "Summarise where the space goes",
  ]
  const writeTodos = async (done) => {
    if (!planned || out.closed()) return
    const todos = steps.map((content, i) => ({
      id: String(i + 1),
      content,
      status: i < done ? "completed" : i === done ? "in_progress" : "pending",
    }))
    const id = `call_${randomUUID().slice(0, 8)}`
    const result = JSON.stringify({
      todos,
      revision: ++todoRevision,
      summary: { total: todos.length },
    })
    // Hermes's preview for the call (agent/display.py's _preview_todo_list).
    out.tool({
      tool: "todo_list",
      emoji: "📋",
      label: `planning ${todos.length} task(s)`,
      toolCallId: id,
      status: "running",
    })
    await sleep(300)
    // The run stream's preview is cut at 500 characters, as on Hermes.
    out.tool({
      tool: "todo_list",
      toolCallId: id,
      status: "completed",
      result: result.length > 500 ? `${result.slice(0, 497)}...` : result,
    })
    record(req, {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id,
          type: "function",
          function: { name: "todo_list", arguments: JSON.stringify({ todos }) },
        },
      ],
    })
    record(req, { role: "tool", tool_call_id: id, tool_name: "todo_list", content: result })
  }
  await writeTodos(0)

  // A turn that fills a login makes only its browser_vault call (below), none of the disk work.
  if (!fillsLogin) {
  const toolCallId = `call_${randomUUID().slice(0, 8)}`
  out.tool({
    tool: "terminal",
    emoji: "💻",
    label: "du -sh /var/log/* | sort -rh | head",
    toolCallId,
    status: "running",
  })
  await sleep(1400)
  // Hermes's terminal tool returns a JSON envelope.
  // Long enough that the run stream's preview is cut, as Hermes cuts it at 500 characters.
  const logs = [
    "nginx",
    "postgres",
    "app",
    "journal",
    "apt",
    "installer",
    "unattended-upgrades",
    "dist-upgrade",
    "cups",
    "private",
    "redis",
    "mysql",
    "letsencrypt",
    "sysstat",
    "landscape",
    "fontconfig.log",
    "dpkg.log",
    "auth.log",
    "kern.log",
    "syslog",
    "btmp",
    "wtmp",
    "lastlog",
    "faillog",
  ]
  const duOutput = JSON.stringify({
    output: logs.map((name, i) => `${(2100 / (i + 1)).toFixed(1)}M\t/var/log/${name}`).join("\n"),
    exit_code: 0,
    error: null,
  })
  out.tool({
    tool: "terminal",
    toolCallId,
    status: "completed",
    result: duOutput.length > 500 ? `${duOutput.slice(0, 497)}...` : duOutput,
  })
  record(req, {
    role: "assistant",
    content: null,
    tool_calls: [
      {
        id: toolCallId,
        type: "function",
        function: {
          name: "terminal",
          arguments: JSON.stringify({ command: "du -sh /var/log/* | sort -rh | head" }),
        },
      },
    ],
  })
  record(req, { role: "tool", tool_call_id: toolCallId, tool_name: "terminal", content: duOutput })
  await writeTodos(1)

  const readId = `call_${randomUUID().slice(0, 8)}`
  const readPath = "/etc/logrotate.d/rotate.py"
  out.tool({
    tool: "read_file",
    emoji: "📖",
    label: readPath,
    toolCallId: readId,
    status: "running",
  })
  await sleep(400)
  const source = [
    "import gzip, shutil",
    "from pathlib import Path",
    "",
    "def rotate(path: Path, keep: int = 7) -> None:",
    "    # Compress yesterday's log and drop the oldest.",
    '    with path.open("rb") as src, gzip.open(f"{path}.1.gz", "wb") as dst:',
    "        shutil.copyfileobj(src, dst)",
    '    for old in sorted(path.parent.glob(f"{path.name}.*.gz"))[keep:]:',
    "        old.unlink()",
    "",
    ...Array.from({ length: 6 }, (_, n) => [
      `def prune_${n}(root: Path, days: int = ${(n + 1) * 30}) -> list[Path]:`,
      `    """Remove logs older than ${(n + 1) * 30} days under root, returning what was deleted so the caller can report it."""`,
      "    cutoff = time.time() - days * 86400",
      "    removed = [p for p in root.rglob('*.gz') if p.stat().st_mtime < cutoff]",
      "    for p in removed:",
      "        p.unlink()",
      "    return removed",
      "",
    ]).flat(),
  ]
    .map((line, i) => `${i + 1}|${line}`)
    .join("\n")
  const readOutput = JSON.stringify({
    content: source,
    total_lines: source.split("\n").length,
    file_size: 312,
    truncated: false,
  })
  out.tool({ tool: "read_file", toolCallId: readId, status: "completed", result: readOutput })
  record(req, {
    role: "assistant",
    content: null,
    tool_calls: [
      {
        id: readId,
        type: "function",
        function: { name: "read_file", arguments: JSON.stringify({ path: readPath }) },
      },
    ],
  })
  record(req, { role: "tool", tool_call_id: readId, tool_name: "read_file", content: readOutput })
  await writeTodos(2)

  // A search, a patch and a new file, so the group's mixed title and diff badges show up.
  const searchId = `call_${randomUUID().slice(0, 8)}`
  out.tool({
    tool: "search_files",
    emoji: "🔎",
    label: "def rotate",
    toolCallId: searchId,
    status: "running",
  })
  await sleep(300)
  const searchOutput = JSON.stringify({
    matches: [{ path: "/etc/logrotate.d/rotate.py", line: 4 }],
  })
  out.tool({
    tool: "search_files",
    toolCallId: searchId,
    status: "completed",
    result: searchOutput,
  })
  record(req, {
    role: "assistant",
    content: null,
    tool_calls: [
      {
        id: searchId,
        type: "function",
        function: { name: "search_files", arguments: JSON.stringify({ pattern: "def rotate" }) },
      },
    ],
  })
  record(req, {
    role: "tool",
    tool_call_id: searchId,
    tool_name: "search_files",
    content: searchOutput,
  })

  const patchId = `call_${randomUUID().slice(0, 8)}`
  out.tool({ tool: "patch", emoji: "🔧", label: readPath, toolCallId: patchId, status: "running" })
  await sleep(300)
  const patchOutput = JSON.stringify({
    success: true,
    diff: `--- a${readPath}\n+++ b${readPath}\n@@ -4,2 +4,3 @@\n-def rotate(path: Path, keep: int = 7) -> None:\n-    # Compress yesterday's log and drop the oldest.\n+def rotate(path: Path, keep: int = 14) -> None:\n+    # Compress yesterday's log and keep two weeks.\n+    keep = max(keep, 1)\n`,
    files_modified: [readPath],
  })
  out.tool({ tool: "patch", toolCallId: patchId, status: "completed", result: patchOutput })
  record(req, {
    role: "assistant",
    content: null,
    tool_calls: [
      {
        id: patchId,
        type: "function",
        function: {
          name: "patch",
          arguments: JSON.stringify({
            mode: "replace",
            path: readPath,
            old_string: "keep: int = 7",
            new_string: "keep: int = 14",
          }),
        },
      },
    ],
  })
  record(req, { role: "tool", tool_call_id: patchId, tool_name: "patch", content: patchOutput })

  const writeId = `call_${randomUUID().slice(0, 8)}`
  const notesPath = "/etc/logrotate.d/NOTES-on-rotating-and-pruning-logs.md"
  const notes = Array.from({ length: 38 }, (_, n) => `- note ${n + 1}`).join("\n") + "\n"
  out.tool({
    tool: "write_file",
    emoji: "✍️",
    label: notesPath,
    toolCallId: writeId,
    status: "running",
  })
  await sleep(300)
  const writeOutput = JSON.stringify({ bytes_written: notes.length, dirs_created: false })
  out.tool({ tool: "write_file", toolCallId: writeId, status: "completed", result: writeOutput })
  record(req, {
    role: "assistant",
    content: null,
    tool_calls: [
      {
        id: writeId,
        type: "function",
        function: {
          name: "write_file",
          arguments: JSON.stringify({ path: notesPath, content: notes }),
        },
      },
    ],
  })
  record(req, {
    role: "tool",
    tool_call_id: writeId,
    tool_name: "write_file",
    content: writeOutput,
  })

  // From its second turn, or when told to "ship", the agent opens the pull request with the plugin's
  // tool. A later turn that says "ship" again opens another one — a session keeps shipping as it
  // works — and the one it replaces is merged by then: both stay in the session's history.
  const sid = sessionOf(req, body)
  const shipping = /ship/i.test(last) || (userTurns(sid).length >= 2 && !workspace?.opened)
  if (workspace && !workspace.closed && shipping) {
    const prId = `call_${randomUUID().slice(0, 8)}`
    const title = "feat: add a dry-run flag to log rotation"
    const prArgs = {
      action: "ship",
      title,
      body: "## Summary\n\nAdds `--dry-run` to the rotation script.\n\n## Changes\n\n- rotate.py\n\n## How to test\n\nRun it with `--dry-run`.",
      commit_message: title,
    }
    out.tool({
      tool: "pull_request",
      emoji: "🚀",
      label: title,
      toolCallId: prId,
      status: "running",
    })
    await sleep(900)
    // A branch's new pull request replaces the open one, which is merged by the time it lands.
    workspace.nextPr ??= {}
    for (const pr of workspace.prs ?? []) if (!pr.state) pr.state = "merged"
    const opened = workspace.repos.map((repo, i) => {
      const number = workspace.nextPr[repo.name] ?? 27 + i
      workspace.nextPr[repo.name] = number + 1
      return {
        repo: repo.name,
        number,
        title,
        url: `https://github.com/${repo.name}/pull/${number}`,
        draft: true,
        state: null,
      }
    })
    workspace.prs = [...opened, ...(workspace.prs ?? [])]
    workspace.opened = true
    const prResult = JSON.stringify({
      results: opened.map((pr) => ({
        name: pr.repo,
        committed: randomUUID().slice(0, 7),
        pushed: true,
        pr: {
          repo: pr.repo,
          number: pr.number,
          title: pr.title,
          url: pr.url,
          state: "draft",
          checks: null,
        },
      })),
    })
    out.tool({ tool: "pull_request", toolCallId: prId, status: "completed", result: prResult })
    record(req, {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: prId,
          type: "function",
          function: { name: "pull_request", arguments: JSON.stringify(prArgs) },
        },
      ],
    })
    record(req, { role: "tool", tool_call_id: prId, tool_name: "pull_request", content: prResult })
  }

  const steered = out.steered?.() ?? []
  if (steered.length) await say(`Noted: ${steered.join(" / ")}. I'll take that into account.\n\n`)
  await say(
    "Here's where the space is going under `/var/log`:\n\n" +
      "- `nginx/access.log.*` — **2.1 GB** across 34 files\n" +
      "- `postgres/*.log` — 1.4 GB, the oldest from March\n" +
      "- `app/debug.log.*` — 0.7 GB, left over from the verbose-logging experiment\n\n",
  )
  }

  const attached = [...last.matchAll(/^<attachment name="([^"]*)"/gm)].map((m) => m[1])
  if (attached.length) {
    const images = (last.match(/^\[screenshot(?: detail=(?:low|high|auto))?\]$/gm) ?? []).length
    await say(
      `Got ${attached.length === 1 ? attached[0] : `${attached.length} attachments: ${attached.join(", ")}`}` +
        (images ? `, ${images === 1 ? "an image" : `${images} images`} I can see` : "") +
        ".",
    )
  } else if (/ask a lot/i.test(last)) {
    // One question with more choices than a phone screen holds, which is what a card has to fit.
    const { answers, outcome } = await ask([
      {
        question:
          "Which logs should I count as old, across every service the account runs and every " +
          "region it is deployed to?",
        choices: [
          "Older than 90 days, across every service and every region",
          "Older than 90 days, only in the region this host answers from",
          "Older than 30 days, across every service and every region",
          "Older than 30 days, only where they are larger than 100 MB",
          "Older than 7 days, but keep anything an incident was filed about",
          "Older than 7 days, keeping nothing back",
          "Everything before the last deploy",
          "Leave them all where they are, and count nothing as old",
          "Only the rotated files, leaving the live logs alone",
          "Count by size instead of by age",
        ],
      },
    ])
    await say(
      outcome === "submitted" && answers.q0
        ? `Got it, I'll count "${answers.q0}" as old.`
        : "No answer came, so I'll count anything older than 90 days.",
    )
  } else if (/ask twice/i.test(last)) {
    // A run that asks, is answered, carries on, and asks again: the second call is its own card, and
    // nothing of the first call's form answers it.
    const first = await ask([
      {
        question: "Which environment should this run against?",
        choices: ["staging", "production"],
      },
      { question: "Which services are in scope?", choices: ["api", "worker"], multi_select: true },
    ])
    const given = Object.values(first.answers).filter(Boolean).length
    await say(
      first.outcome === "submitted"
        ? `First call: ${given} of 2 answers.`
        : "First call: no answers came.",
    )
    const second = await ask([
      {
        question: "Who should review it?",
        choices: ["Platform", "Product"],
      },
    ])
    await say(
      second.outcome === "submitted" && second.answers.q0
        ? `Second call: reviewed by ${second.answers.q0}.`
        : "Second call: no answer came.",
    )
  } else if (/ask five/i.test(last)) {
    const { answers, outcome } = await ask([
      {
        question: "Which environment should this run against?",
        choices: ["staging", "production"],
      },
      {
        question: "Which services are in scope?",
        choices: ["api", "worker", "web", "cron"],
        multi_select: true,
      },
      { question: "What should the change be called?" },
      {
        question: "How should existing data be handled?",
        choices: [
          "Migrate it in place",
          "Leave it and write new rows only",
          "Back it up first, then migrate",
        ],
      },
      { question: "Who should review it?", choices: ["Platform", "Product"], multi_select: true },
    ])
    const given = Object.values(answers).filter(Boolean).length
    await say(
      outcome === "submitted"
        ? `\nGot ${given} of 5 answers.\n`
        : "\nNo answers came, so I'll use the defaults.\n",
    )
  } else if (/\bask\b/i.test(last)) {
    const { answers, outcome } = await ask([
      {
        question: "Which logs should I count as old?",
        choices: ["Older than 90 days", "Older than 30 days"],
      },
    ])
    await say(
      outcome === "submitted" && answers.q0
        ? `Got it, I'll count anything in the "${answers.q0}" group.`
        : "No answer came, so I'll count anything older than 90 days.",
    )
  } else if (/fail/i.test(last)) {
    const failId = `call_${randomUUID().slice(0, 8)}`
    const command = "journalctl --vacuum-size=500M"
    out.tool({
      tool: "terminal",
      emoji: "💻",
      label: command,
      toolCallId: failId,
      status: "running",
    })
    await sleep(900)
    const failOutput = JSON.stringify({
      output: "Failed to vacuum: Permission denied",
      exit_code: 1,
      error: "Permission denied",
    })
    out.tool({ tool: "terminal", toolCallId: failId, status: "failed", result: failOutput })
    record(req, {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: failId,
          type: "function",
          function: { name: "terminal", arguments: JSON.stringify({ command }) },
        },
      ],
    })
    record(req, { role: "tool", tool_call_id: failId, tool_name: "terminal", content: failOutput })
    // Like Hermes's read_file for a missing file: an `error` in the envelope.
    const readFailId = `call_${randomUUID().slice(0, 8)}`
    const missing = "/etc/logrotate.d/journal"
    out.tool({
      tool: "read_file",
      emoji: "📄",
      label: missing,
      toolCallId: readFailId,
      status: "running",
    })
    await sleep(400)
    const readFail = JSON.stringify({
      content: "",
      error: `File not found: ${missing}`,
      similar_files: ["/etc/logrotate.d/rsyslog"],
    })
    out.tool({ tool: "read_file", toolCallId: readFailId, status: "failed", result: readFail })
    record(req, {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: readFailId,
          type: "function",
          function: { name: "read_file", arguments: JSON.stringify({ path: missing }) },
        },
      ],
    })
    record(req, {
      role: "tool",
      tool_call_id: readFailId,
      tool_name: "read_file",
      content: readFail,
    })
    await say(
      "I tried to trim the journal too, but I don't have permission to, and there's no rotation config for it.",
    )
  } else if (/dockerfile/i.test(last)) {
    // A long command, to check that the approval card stays within the screen.
    const lines = ["FROM nousresearch/hermes-agent:v2026.9.24", ""]
    for (const pkg of [
      "jq",
      "gpg",
      "curl",
      "wget",
      "git",
      "ripgrep",
      "fd-find",
      "htop",
      "tmux",
      "unzip",
    ])
      lines.push(
        `RUN apt-get update && apt-get install -y --no-install-recommends ${pkg} \\`,
        "    && rm -rf /var/lib/apt/lists/*",
        "",
      )
    const command = `cat > /home/hermes/Dockerfile << 'EOF'\n${lines.join("\n")}EOF`
    const dockerId = `call_${randomUUID().slice(0, 8)}`
    out.tool({
      tool: "terminal",
      emoji: "💻",
      label: "cat > /home/hermes/Dockerfile",
      toolCallId: dockerId,
      status: "running",
    })
    const choice = await out.approve({
      command,
      pattern_key: "heredoc_write",
      description: "Write the Dockerfile",
      allow_permanent: true,
      allow_session: true,
    })
    out.tool({ tool: "terminal", toolCallId: dockerId, status: "completed" })
    await say(
      choice === "deny" || choice === "timeout"
        ? "\nOkay, I left it alone."
        : "\nWrote the Dockerfile.",
    )
  } else if (/clean|delete/i.test(last)) {
    await say(
      "The live logs and anything written in the last 90 days stay untouched. Here is the command I want to run:\n\n```bash\nfind /var/log -name '*.log.*' -mtime +90 -delete\n```\n",
    )
    const cleanupId = `call_${randomUUID().slice(0, 8)}`
    out.tool({
      tool: "terminal",
      emoji: "💻",
      label: "find /var/log -name '*.log.*' -mtime +90 -delete",
      toolCallId: cleanupId,
      status: "running",
    })
    // In Auto the plugin turns Hermes's own approval bypass on for the run, so nothing is asked.
    const choice =
      projectSessions.get(sessionOf(req, body))?.mode === "auto"
        ? "once"
        : await out.approve({
            command: "find /var/log -name '*.log.*' -mtime +90 -delete",
            pattern_key: "recursive_delete",
            description: "Delete 34 rotated log files older than 90 days (4.2 GB) under /var/log",
            allow_permanent: true,
            allow_session: true,
            // The context Hermes sends with the prompt (ADR 0300): the policy reason, the machine
            // that runs the command and what it can reach.
            why: "Asked because approvals are set to Manual and no saved approval for this chat or profile covers this. A session approval covers only the chat it was given in.",
            runs_on: "device",
            boundary: {
              host: "device",
              availability: "verified",
              mounts: { scope: "device", source: "configured" },
              network: { policy: "unrestricted", source: "configured" },
            },
          })
    out.tool({ tool: "terminal", toolCallId: cleanupId, status: "completed" })
    await say(
      choice === "deny" || choice === "timeout"
        ? "\nOkay, I left everything as it is."
        : "\nDone — freed **4.2 GB**. The live logs are untouched.",
    )
  } else if (/\blong tool call\b/i.test(last)) {
    // One tool call that runs for a while, as a build or a test suite does: a steer sent meanwhile is
    // read only once it returns, which is when Hermes writes the steer's row.
    await say("Starting the build.\n\n")
    const id = `call_${randomUUID().slice(0, 8)}`
    const command = "make build"
    out.tool({ tool: "terminal", emoji: "💻", label: command, toolCallId: id, status: "running" })
    for (let waited = 0; waited < LONG_TOOL_MS && !out.closed(); waited += 250) await sleep(250)
    const result = JSON.stringify({ output: "built", exit_code: 0, error: null })
    out.tool({ tool: "terminal", toolCallId: id, status: "completed", result })
    record(req, {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id,
          type: "function",
          function: { name: "terminal", arguments: JSON.stringify({ command }) },
        },
      ],
    })
    record(req, { role: "tool", tool_call_id: id, tool_name: "terminal", content: result })
    const heard = out.steered?.() ?? []
    if (heard.length) await say(`Noted: ${heard.at(-1)}.\n\n`)
    await say("The build is done.")
  } else if (/long|slow/i.test(last)) {
    // Long enough to turn the screen off (or cut the network) halfway through.
    for (let i = 1; i <= 20 && !out.closed(); i++) {
      await say(`Step ${i} of 20 is done.\n\n`)
      await sleep(1000)
      if (i % 5 === 0 && i < 20) {
        // A tool call every few steps, after which a steer reaches the agent.
        const id = `call_${randomUUID().slice(0, 8)}`
        const command = `ls /var/log | head -${i}`
        out.tool({
          tool: "terminal",
          emoji: "💻",
          label: command,
          toolCallId: id,
          status: "running",
        })
        await sleep(800)
        const result = JSON.stringify({ output: "nginx\npostgres\napp", exit_code: 0, error: null })
        out.tool({ tool: "terminal", toolCallId: id, status: "completed", result })
        record(req, {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id,
              type: "function",
              function: { name: "terminal", arguments: JSON.stringify({ command }) },
            },
          ],
        })
        record(req, { role: "tool", tool_call_id: id, tool_name: "terminal", content: result })
        const heard = out.steered?.() ?? []
        if (heard.length) await say(`Noted: ${heard.at(-1)}.\n\n`)
      }
    }
  } else if (/routine message/i.test(last)) {
    await say("I'll watch the tide and tell you when it turns.")
  } else if (/\bdraw a diagram that (?:will not|won't) parse\b/i.test(last)) {
    await say(DIAGRAM_BROKEN, 40)
  } else if (/\bdraw a diagram\b/i.test(last)) {
    await say(DIAGRAM_INTRO, 40)
    await say(`${DIAGRAM_FENCE}\n`, 90)
    // Held with the fence open: what the flow reads off the screen is the state it means to assert.
    await diagramGate()
    await say(DIAGRAM_CLOSE, 40)
    // Held again with the frame drawn and the reply unfinished, so the flow can tell that the frame
    // stood while more words were still coming rather than after them.
    await diagramGate()
    await say(DIAGRAM_OUTRO, 40)
  } else if (fillsLogin) {
    await lookAtTheDisk(req, out, {
      tool: "browser_vault",
      emoji: "🔐",
      label: "unlock",
      args: { action: "unlock" },
      result: JSON.stringify({
        success: false,
        error_type: "unlock_unavailable",
        error:
          "Bitwarden is locked and this session cannot prompt for the master password (headless/cron/API).",
      }),
    })
    await say("Bitwarden is locked. Unlock it from the card above, then tell me and I'll sign you in.")
  } else if (/image|chart/i.test(last)) {
    await say(
      "Here's the chart:\n\n" +
        "MEDIA:/var/tmp/gots-mock/chart.png\n\n" +
        "And the shots from the run, all together:\n\n" +
        "MEDIA:/var/tmp/gots-mock/shot-1.png\n" +
        "MEDIA:/var/tmp/gots-mock/shot-2.png\n" +
        "MEDIA:/var/tmp/gots-mock/shot-3.png\n\n" +
        "And one for a file I can't find:\n\n" +
        "MEDIA:/var/tmp/gots-mock/missing.png\n",
    )
  } else if (/\bwalk me through\b/i.test(last)) {
    // A reply in several blocks of prose, each broken off by a row of work — the shape the reply's
    // per-block copy and play symbols are drawn for. Every paragraph is recorded with the call it led
    // to, so a re-read of the transcript draws the same blocks the stream drew, and the turn returns
    // here rather than recording its whole reply once more at the foot of this function.
    let segment = spoken
    const step = async (words, call) => {
      await say(words)
      const id = `call_${randomUUID().slice(0, 8)}`
      out.tool({
        tool: call.tool,
        emoji: call.emoji,
        label: call.label,
        toolCallId: id,
        status: "running",
      })
      record(req, {
        role: "assistant",
        content: spoken.slice(segment.length).trimEnd(),
        tool_calls: [
          {
            id,
            type: "function",
            function: { name: call.tool, arguments: JSON.stringify(call.args) },
          },
        ],
      })
      segment = spoken
      await sleep(700)
      out.tool({ tool: call.tool, toolCallId: id, status: "completed", result: call.result })
      record(req, { role: "tool", tool_call_id: id, tool_name: call.tool, content: call.result })
      await sleep(400)
    }
    await step(
      "I'll take the disk in three passes: what is using it, what rotates it, and what is left over.\n\n",
      {
        tool: "terminal",
        emoji: "💻",
        label: "du -sh /var/log/* | sort -h",
        args: { command: "du -sh /var/log/* | sort -h" },
        result: JSON.stringify({
          output: "716M\t/var/log/app\n1.4G\t/var/log/postgres\n2.1G\t/var/log/nginx",
          exit_code: 0,
          error: null,
        }),
      },
    )
    await step("Nginx is the largest of the three, and its oldest files are from March.\n\n", {
      tool: "read_file",
      emoji: "📄",
      label: "Read /etc/logrotate.d/nginx",
      args: { path: "/etc/logrotate.d/nginx" },
      result: JSON.stringify({ path: "/etc/logrotate.d/nginx", content: "daily\nrotate 7\ncompress" }),
    })
    await step(
      "Rotate keeps a week, and nothing prunes what was written before that rule took effect. That is where the 2.1 GB went.\n\n",
      {
        tool: "search_files",
        emoji: "🔎",
        label: "Searched rotate in /etc/logrotate.d",
        args: { pattern: "rotate", path: "/etc/logrotate.d" },
        result: JSON.stringify({ matches: ["nginx", "postgres"] }),
      },
    )
    await say("Say *clean them up* and I'll delete the rotated files older than 90 days.")
    record(req, {
      role: "assistant",
      content: spoken.slice(segment.length),
      finish_reason: "stop",
    })
    return { spoken, prompt_tokens: 7200, completion_tokens: pieces }
  } else {
    await say("Want me to clean up the rotated files older than 90 days? Just say *clean them up*.")
  }

  await writeTodos(steps.length)

  // Like Hermes, usage sums every model call in the turn: a fixed system prompt plus the transcript,
  // counted once per call (this turn makes one call per tool, plus the reply).
  // A keyed session's history comes from the session store, not the body, as on Hermes.
  const sessionId = sessionOf(req, body)
  const keyed = sessionId && req.headers.authorization && transcripts.get(sessionId)
  const context = keyed
    ? keyed.filter((row) => row.role !== "tool")
    : (body.messages ?? body.input ?? [])
  const transcript = context.reduce((n, m) => n + String(m.content ?? "").length, 0)
  const calls = /clean|delete|\bask\b/i.test(last) ? 3 : 2
  const prompt_tokens = calls * (6000 + Math.round(transcript / 4))
  if (keyed) {
    // The model that ran: what the turn asked for, else the host's own — the plugin's hook records a
    // row for a session's first call and again whenever the model differs from the last row, so a chat
    // whose turns were never picked for still has one.
    const key = profileOf(req)
    const model = typeof body.model === "string" ? body.model : hostModel(key)
    const provider = typeof body.provider === "string" ? body.provider : hostProvider(key)
    lastCalls.set(sessionId, {
      prompt_tokens: 6000 + Math.round(transcript / 4),
      output_tokens: pieces,
      context_length: 200000,
      model,
      provider,
    })
    // Like the plugin's own hook: a row only where the model that ran differs from the session's last
    // one, so the app can draw a divider above the turn it answered with.
    const changes = modelChanges.get(sessionId) ?? []
    if (model && changes.at(-1)?.model !== model) {
      changes.push({ at: Date.now(), model, provider })
      modelChanges.set(sessionId, changes)
    }
  }
  record(req, { role: "assistant", content: spoken, finish_reason: "stop" })
  if (/routine message/i.test(last)) recordRoutine(req, body)
  return { spoken, prompt_tokens, completion_tokens: pieces }
}

async function waitForApproval(id) {
  const decision = new Promise((resolve) => pendingApprovals.set(id, resolve))
  const choice = await Promise.race([decision, sleep(120_000).then(() => "timeout")])
  pendingApprovals.delete(id)
  return choice
}

/** Like Hermes, a dropped connection interrupts the turn: the agent stops where it was. */
async function streamCompletion(req, res, body) {
  const id = `chatcmpl-${randomUUID().replace(/-/g, "").slice(0, 29)}`
  const created = Math.floor(Date.now() / 1000)
  const model = body.model ?? "hermes-agent"
  const last = durable([...(body.messages ?? [])].reverse().find((m) => m.role === "user")?.content)
  let closed = false
  res.on("close", () => (closed = true))

  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", ...cors })
  const frame = (data, event) => {
    if (!closed) res.write(`${event ? `event: ${event}\n` : ""}data: ${JSON.stringify(data)}\n\n`)
  }
  const chunk = (delta, finish_reason = null, extra = {}) =>
    frame({
      id,
      object: "chat.completion.chunk",
      created,
      model,
      choices: [{ index: 0, delta, finish_reason }],
      ...extra,
    })

  chunk({ role: "assistant" })
  const { prompt_tokens, completion_tokens } = await playTurn(req, body, last, {
    closed: () => closed,
    say: (piece) => chunk({ content: piece }),
    // One delta per piece, carrying its own paragraph break: the app appends a completion's deltas
    // as they come, where a run's blocks are joined for it.
    reason: (text, i) => chunk({ reasoning_content: i ? `\n\n${text}` : text }),
    status: (text) => frame({ kind: "thinking", text }, "hermes.status"),
    // Completions carry no result on this stream.
    // Only the run stream says whether a call failed.
    tool: ({ result: _result, ...event }) =>
      frame(
        { ...event, status: event.status === "failed" ? "completed" : event.status },
        "hermes.tool.progress",
      ),
    approve(event) {
      frame(
        {
          ...event,
          event: "approval.request",
          run_id: id,
          timestamp: Date.now() / 1000,
          choices: ["once", "session", "always", "deny"],
        },
        "approval.request",
      )
      return waitForApproval(id)
    },
    ask: () => Promise.resolve({ answers: {}, outcome: "undelivered" }),
  })
  chunk({}, "stop", {
    usage: { prompt_tokens, completion_tokens, total_tokens: prompt_tokens + completion_tokens },
  })
  if (!closed) res.end("data: [DONE]\n\n")
}

// Runs carry on whether or not anyone is listening. Each keeps its events, numbered by `seq`, so a
// client that reconnects with ?last_seq= gets what it missed; MOCK_RUN_BACKLOG shrinks the buffer
// to exercise `replay.truncated`, and MOCK_DROP_EVENTS_MS cuts every event stream after that long,
// like a phone whose screen went off. MOCK_NO_RUNS=1 turns runs off, like an older Hermes.
// MOCK_BLOCK_RUN_EVENTS=1 is Hermes v2026.9.24: the event stream has no CORS headers, and the run
// forgets its events once that (blocked) subscriber leaves, so only GET /v1/runs/{id} is left.
// MOCK_STALL_EVENTS_MS detaches a stream's listener after that long: the run and its keepalives
// carry on, but no further events reach the client, like a server whose event fan-out went quiet.
// MOCK_MUTE_PROMPT=1 publishes every prompt after a call's first on the run's status and to nobody's
// stream: a host that raises one while no subscriber is attached. Only a client that asks the run's
// status can draw it, and answering still goes through the normal route.
// MOCK_WITHHOLD_PROMPT=1 sends a prompt's request (`clarify.request`, `approval.request`) only to the
// listeners there when it was made: a subscriber that arrives afterwards gets none of it on the
// replay, so the run's status is the one place its wait can be read — what a phone comes back to.
// MOCK_LIVE_CLARIFY=1 asks a question the way Hermes 0.22.5 does from its own route: one prompt per
// question, a `prompt_id` and never the plugin's `clarify_id` or `questions`, so a screen that only
// knows the plugin's batch shape sees nothing and one that reads prompts draws a single question.
const LIVE_CLARIFY = process.env.MOCK_LIVE_CLARIFY === "1"
// Hermes 0.23.1 words a question asked off its own local viewers with a newline and a localized
// hint after it (`gateway.clarify.skip_hint`), and settles an answer and raises the call's next
// question on the run's stream before the answer's own response is written. Both are this mode's.
const SKIP_HINT = '\nReply "skip" to skip this question.'
const CLARIFY_REPLY_MS = 100
// How long a host takes between settling one question of a call and raising its next — the model
// loop it runs in between. Hermes asks the next one in a second or two; a phone that has to come back
// to the form reads whichever of the two questions is up when it arrives.
const CLARIFY_GAP_MS = Number(process.env.MOCK_CLARIFY_GAP_MS ?? 0)
// How long the turn works before it asks a call's first question — the tools a real one runs before it
// needs to know anything. A chat left as the turn starts has the question raised with nobody there.
// Paid once per call, so a turn that asks twice works twice as long before its first ask.
const CLARIFY_LEAD_MS = Number(process.env.MOCK_CLARIFY_LEAD_MS ?? 0)

/** A multi-select answer as Hermes reads one: a JSON list, else the one typed answer. */
function listOf(said) {
  try {
    const parsed = JSON.parse(said)
    if (Array.isArray(parsed)) return parsed.filter((one) => String(one).trim())
  } catch {}
  return [said]
}

const runs = new Map()
// Sessions `runs/live` answers without for a moment (`POST /__mock/run-gap`): a host whose map misses
// a session while its run still works — the gap the app used to read as a run ending, and must not.
const runGaps = new Map()

// Sessions a finished subagent still owes a wake turn to — `waking` on runs/live, what the plugin
// reports between a turn ending and its wake turn starting, so no screen reads the session at rest
// in that window. The delay widens the window on demand (POST /__mock/wake): the real plugin's
// detection, post and run admission take seconds of their own, long enough for a flow to watch.
const wakePending = new Map()
let wakeDelayMs = Number(process.env.MOCK_WAKE_DELAY_MS ?? 0)
const PLUGIN_VERSION = process.env.MOCK_PLUGIN_VERSION || "0.29.1"
let mockDefaultDisplayName = ""

// The bot's own files, as the plugin's `profile-files` route serves them: the three ids, their words
// and when they last changed. A write replaces one whole and answers with all three, as the host does.
const FRESH_PROFILE_FILES = () => [
  {
    id: "soul",
    path: "SOUL.md",
    text: [
      "# Soul",
      "",
      "You are **Verity**, this bot's own self. Be direct, and kind.",
      "",
      "## How you answer",
      "",
      "- Lead with the answer, then the reason.",
      "- Ask before you spend someone's money.",
      "- Prefer `short` over long, always.",
      "",
      "> A soul is a promise the bot keeps to itself.",
      "",
      "### What you never do",
      "",
      "1. Guess at a file you have not read.",
      "2. Send a message the reader did not ask for.",
      "",
      "```ts",
      "const tone = 'warm'",
      "```",
      "",
      "Read [the glossary](./GLOSSARY.md) when a word is in doubt.",
    ].join("\n"),
    modified: Date.UTC(2026, 10, 16),
  },
  { id: "user", path: "memories/USER.md", text: "The reader is Jack.", modified: Date.UTC(2026, 10, 18) },
  { id: "memory", path: "memories/MEMORY.md", text: "", modified: null },
]
const PROFILE_FILES = FRESH_PROFILE_FILES()
// The Hermes version the host reports on /health, which is how a screen knows the host is new
// enough for it (the new chat screen needs 0.22.5). A host older than that answers with its own;
// the mock models one host and says so.
const HERMES_VERSION = "0.25.0"
const MAX_OPENER = 2000

function oneLine(text, max = Number.POSITIVE_INFINITY) {
  const flat = String(text).replace(/\s+/g, " ").trim()
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`
}
const DICTATION = process.env.MOCK_DICTATION ?? "on"
let DICTATION_TIDY = process.env.MOCK_DICTATION_TIDY ?? "ok"
function tidyWhole(text) {
  const out = String(text)
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:(?:um|uh|er|erm)[,\s]+)+/i, "")
  if (!out) return ""
  const sentence = out.charAt(0).toUpperCase() + out.slice(1)
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`
}
// plugin/speech.py: the host's own speech model (`stt.local.model`) beside the models a pick is made
// from, with the download each costs and whether the host already has it, and the measurement the
// host took of itself (plugin/speech_probe.py, ADR 0075). A pick is written here and described back
// whole, so the Dictation tab reads the model it holds after a reload. The cleanup pick is only
// taken where the host grants the override permission.
const SPEECH_MODELS = [
  { name: "tiny", size_mb: 75 },
  { name: "base", size_mb: 145 },
  { name: "small", size_mb: 484 },
  { name: "medium", size_mb: 1530 },
]
// The measurement a probe answers with; `tiny` sits under the threshold, so one row goes unrecommended.
const SPEECH_MEASURED = { tiny: 1.4, base: 9.4, small: 3.2 }
// plugin/speech_probe.py's KEEP_UP, held to it by `test_speech_probe.py` — the app is never told it.
const KEEP_UP = 2.0
const SPEECH_DENIED =
  "This host doesn't let Gots pick the model. Allow it with `hermes plugins enable gots`."
const speech = {
  model: "small",
  cleanup: null,
  // plugin/speech.py keeps the level a take is tidied at beside the cleanup model (ADR 0066); a bot
  // that never picked cleans at light.
  level: "light",
  downloaded: new Set(["tiny", "base", "small"]),
  probe: null,
}
// plugin/speech.py's whole `stt` section (ADR 0063): Hermes's own defaults, one key at a time. The
// values start empty, so the page draws every default as the host's own, and a write lands in the
// file this stands in for.
const STT_DEFAULTS = {
  "stt.enabled": true,
  "stt.echo_transcripts": true,
  "stt.language": "en",
  "stt.streaming": false,
  "stt.cloud_trim_silence": true,
  "stt.cloud_trim_threshold_db": -40,
  "stt.cloud_trim_keep_ms": 300,
  "stt.local.model": "small",
  "stt.local.language": "",
  "stt.local.initial_prompt": "",
  "stt.local.vad": true,
  "stt.local.vad_min_silence_ms": 500,
  "stt.local.no_speech_prob_threshold": 0.6,
  "stt.local.logprob_threshold": -1,
  "stt.local.unload_after_idle_seconds": 0,
  "stt.groq.model": "whisper-large-v3-turbo",
  "stt.groq.language": "",
  "stt.openai.model": "whisper-1",
  "stt.openai.streaming_model": "gpt-live-transcribe",
  "stt.openai.language": "",
  "stt.openai.timeout": 60,
  "stt.openai.max_retries": 1,
  "stt.mistral.model": "voxtral-mini-latest",
  "stt.mistral.language": "",
  "stt.xai.model": "",
  "stt.xai.language": "",
  "stt.elevenlabs.model_id": "scribe_v2",
  "stt.elevenlabs.language_code": "",
  "stt.elevenlabs.tag_audio_events": false,
  "stt.elevenlabs.diarize": false,
  "stt.deepinfra.model": "",
}
// plugin/speech.py derives both lists from the same shape, so this does too: a provider is a block of
// `stt.<name>.*` keys, and the pick adds local, whose settings are the page's own card.
const STT_PROVIDERS = [
  ...new Set(
    Object.keys(STT_DEFAULTS)
      .map((key) => key.split("."))
      .filter((parts) => parts.length === 3)
      .map((parts) => parts[1]),
  ),
].filter((name) => name !== "local")
const STT_CHOICES = ["local", ...STT_PROVIDERS]
// plugin/speech.py writes whatever name the pick sends and lets Hermes resolve it, so the only name
// beyond the declared ones a pick can carry here is the other local backend.
const STT_WRITABLE = [...STT_CHOICES, "local_command"]
// The key a provider needs on the host, and the providers that have one here: the page asks only
// whether a key is set, so this is the whole of what it can learn about a secret.
const STT_KEYS_SET = new Set(["groq", "elevenlabs"])
// The variable a provider's key lives in, as `credentials.KEY_ENV` names it: a provider's screen
// labels its key field with it (ADR 0256).
const STT_KEY_ENV = {
  groq: "GROQ_API_KEY",
  openai: "OPENAI_API_KEY",
  mistral: "MISTRAL_API_KEY",
  xai: "XAI_API_KEY",
  elevenlabs: "ELEVENLABS_API_KEY",
  deepinfra: "DEEPINFRA_API_KEY",
}
// The addresses this host holds for the providers whose runtime reads one out of their own
// `stt.<name>` block — `plugin/speech.py`'s `BASE_URL_PROVIDERS`. groq's address is a module
// constant and mistral's is its SDK's, so neither takes one and neither is offered a field.
const STT_BASE_URL_PROVIDERS = ["openai", "elevenlabs", "xai", "deepinfra"]
const sttBaseUrls = new Map()
// The keys behind the two providers above, as `mask_secret` makes them: the only form of one a
// screen is ever handed.
const STT_SEEDED = { groq: "gsk-mock-whisper-0d8a", elevenlabs: "el-mock-scribe-4f21" }
const STT_CATALOGUES = {
  local: SPEECH_MODELS.map((entry) => entry.name),
  groq: ["whisper-large-v3-turbo", "whisper-large-v3"],
  openai: ["whisper-1", "gpt-4o-transcribe", "gpt-live-transcribe"],
  mistral: ["voxtral-mini-latest"],
  xai: ["grok-voice-transcribe-2.0"],
  elevenlabs: ["scribe_v2", "scribe_v1"],
}
// A provider with no key to check carries no `key_set`, as plugin/speech.py's entries do — which is
// what keeps local's row from claiming a key it never needs.
function sttEntries(names) {
  return names.map((name) => ({
    name,
    ...(STT_PROVIDERS.includes(name) ? { key_set: STT_KEYS_SET.has(name) } : {}),
    // What a bot's profile draws (ADR 0256): the key as this host's own mask, the variable it lives
    // in, and the address the bot holds where the runtime reads one for that provider.
    ...(STT_KEY_ENV[name] ? { env: STT_KEY_ENV[name] } : {}),
    ...(STT_KEYS_SET.has(name) && STT_SEEDED[name]
      ? { masked: maskSecret(STT_SEEDED[name]) }
      : {}),
    ...(STT_BASE_URL_PROVIDERS.includes(name)
      ? { base_url: sttBaseUrls.get(name) ?? "" }
      : {}),
  }))
}
const stt = { values: {} }
function sttReading() {
  const explicit =
    typeof stt.values["stt.provider"] === "string" ? stt.values["stt.provider"] : null
  return {
    values: { ...stt.values },
    defaults: STT_DEFAULTS,
    provider: { name: explicit ?? "local", explicit, reason: null },
    providers: sttEntries(STT_PROVIDERS),
    choices: sttEntries(STT_CHOICES),
    models: STT_CATALOGUES,
  }
}
function speechReading() {
  // plugin/speech_probe.py's `recommend`, restated: a mock is a stand-in, not an import.
  const keepsUp = (name) => (speech.probe?.[name] ?? 0) >= KEEP_UP
  const measuredNames = speech.probe ? Object.keys(speech.probe) : []
  const keeping = SPEECH_MODELS.filter((entry) => keepsUp(entry.name))
  const recommended = keeping.length
    ? [...keeping].sort((a, b) => b.size_mb - a.size_mb)[0].name
    : measuredNames.length
      ? measuredNames.sort((a, b) => speech.probe[b] - speech.probe[a])[0]
      : null
  return {
    model: speech.model,
    models: SPEECH_MODELS.map((entry) => ({
      ...entry,
      downloaded: speech.downloaded.has(entry.name),
      in_use: entry.name === speech.model,
      downloading: entry.name === speech.model && !speech.downloaded.has(entry.name),
      measured:
        speech.probe && entry.name in speech.probe
          ? { realtime: speech.probe[entry.name], at: "2026-11-02T09:00:00Z" }
          : null,
      keeps_up: speech.probe && entry.name in speech.probe ? keepsUp(entry.name) : null,
      recommended: entry.name === recommended,
    })),
    probe: {
      owed: !speech.probe,
      measured: speech.probe ? Object.keys(speech.probe).length : 0,
      recommended,
      elsewhere: null,
      reason: null,
      at: speech.probe ? "2026-11-02T09:00:00Z" : null,
    },
    cleanup: {
      model: speech.cleanup,
      allowed: RESEARCH_WRITERS,
      reason: RESEARCH_WRITERS ? null : SPEECH_DENIED,
      level: speech.level,
    },
    provider: heardBy(),
    stt: sttReading(),
  }
}
/** Who hears a take, as `plugin/dictation.py`'s `heard_by` answers it. */
function heardBy() {
  const name = sttReading().provider.name
  const local = name === "local" || name === "local_command"
  return { name, backend: local ? name : null, cloud: !local && name !== "none" }
}
/**
 * The model a provider transcribes with, as `plugin/speech.py`'s `provider_model` names it: the model
 * the bot wrote for it, else the schema's default, and nothing where the host can name neither.
 */
function providerModel(name) {
  const field =
    ["model", "model_id"].find((one) => `stt.${name}.${one}` in STT_DEFAULTS) ?? "model"
  const key = `stt.${name}.${field}`
  const written = stt.values[key]
  const value = typeof written === "string" && written.trim() ? written : STT_DEFAULTS[key]
  return typeof value === "string" && value.trim() ? value.trim() : ""
}
// plugin/openui.py: the switch is off until someone turns it on, so a flow that draws an interface posts it on first.
let openuiOn = false
const OPENUI_VERSION = "1.0.1"
// MOCK_PRS_FAIL=1 is a host that can't reach GitHub: the plugin's read of a session's pull requests
// answers an error instead of a list, so the app must keep the pull requests it already knows.
let PRS_FAIL = process.env.MOCK_PRS_FAIL === "1"
const dictationClips = []
// The host's take registry (ADR 0074), keyed by the app's Take id as `plugin/dictation.py` keys it by
// profile and id: the Pieces a take holds and the order they arrived in.
const dictationTakes = new Map()
const dictationConfirms = []
const dictationMissing = []
// The longest a Confirm may take, as `info.dictation.wait_ms` states it: the queue's allowance plus
// the widest Cleanup. A flow can shorten it to watch a take miss its bound.
const DICTATION_WAIT_MS = Number(process.env.MOCK_DICTATION_WAIT_MS ?? 38_000)
// How long a Confirm actually takes before it answers — the take's drain and its Cleanup, as a constant,
// since no decoder runs here. It is the bound above at its most, and the one clock a flow turns to show
// the app's Stop to text following it (ADR 0075): `POST /__mock/dictation-confirm-ms`, or this at start.
// A body that is not a number holds the delay rather than silently reading as zero.
const confirmDelay = (value, held) => {
  const ms = Number(value)
  return Number.isFinite(ms) ? Math.min(DICTATION_WAIT_MS, Math.max(0, ms)) : held
}
// Whether this host can hear a take, as `plugin/dictation.py` asks Hermes's `is_stt_enabled`: the
// switch on the bot's own Speech-to-text page, and the default where the file holds nothing for it.
// So a write of `stt.enabled` is what moves the answer below, and what the composer's mic follows.
const hearsTakes = () => (stt.values["stt.enabled"] ?? STT_DEFAULTS["stt.enabled"]) !== false
/**
 * `info.dictation`, as `plugin/dictation.py`'s `info()` answers it: no provider to hear a take, a
 * switch read as off, or a host that can. `MOCK_DICTATION=off` is the first — a host that has none.
 * The switch-off answer names no route, where the plugin's does not either.
 */
function dictationAnswer() {
  const heard = { model: "base", wait_ms: DICTATION_WAIT_MS }
  if (DICTATION === "off")
    return {
      ready: false,
      reason:
        "No speech provider on this host can hear a take. Install faster-whisper, or set a provider's key.",
      ...heard,
      provider: { name: "none", backend: null, cloud: false },
    }
  if (!hearsTakes())
    return { ready: false, reason: "Speech-to-text is turned off on the host.", ...heard }
  const provider = heardBy()
  const live = process.env.MOCK_DICTATION_LIVE === "1" && ["openai", "xai", "elevenlabs"].includes(provider.name)
  return { ready: true, ...heard, language: "en", provider, ...(live ? { live: { provider: provider.name, rate: 16000 } } : {}) }
}
let dictationConfirmMs = confirmDelay(process.env.MOCK_DICTATION_CONFIRM_MS ?? 400, 400)
// How many takes have their first Confirm refused for a missing Piece, so the re-send is exercised.
let dictationRefusals = Number(process.env.MOCK_DICTATION_REFUSE ?? 0)
const DICTATION_TAKE_MS = 120_000
const DICTATION_HEARD = "um Let's ship the dictation feature today."
function dictationTake(take) {
  const now = Date.now()
  for (const [id, held] of dictationTakes)
    if (now - held.at > DICTATION_TAKE_MS) dictationTakes.delete(id)
  let held = dictationTakes.get(take)
  if (!held) {
    held = { take, pieces: new Map(), order: [], refused: false, at: now }
    dictationTakes.set(take, held)
  }
  held.at = now
  return held
}
function dictationWords(held) {
  return held.order.map(() => DICTATION_HEARD).join(" ")
}
const DICTATION_CLEARED_AT = { at: 0 }
// One take's words, as the plugin bounds them (dictations.py's `MAX_TEXT`): a body past it is refused,
// and the words set beside them are dropped rather than costing the row (ADR 0062).
const MAX_DICTATION_TEXT = 20_000
// Each row carries two clocks, as the host's table does: `seenAt` is when this host heard the take,
// which is what it orders and pages by, and `at` is when the device said it was said, kept for what
// the screen draws (ADR 0060).
const dictationLog = [
  {
    id: "dict-mock-1",
    text: "Remind me to send the invoice to Nadia before the call.",
    heard: "Um, remind me to send the invoice to, uh, Nadia before the call.",
    words: 11,
    ms: 4_200,
    at: Date.now() - 3 * 60 * 60 * 1000,
    seenAt: Date.now() - 3 * 60 * 60 * 1000,
  },
  {
    id: "dict-mock-2",
    text: "Add a Dictation screen under Appearance, with three tabs.",
    words: 9,
    ms: 3_600,
    at: Date.now() - 26 * 24 * 60 * 60 * 1000,
    seenAt: Date.now() - 26 * 24 * 60 * 60 * 1000,
  },
]

/** The log in the order a host reads it: newest heard first, an id breaking a shared millisecond. */
const dictationOrder = (one, two) => two.seenAt - one.seenAt || (one.id < two.id ? 1 : -1)

function dictationStats() {
  const rows = [...dictationLog].sort(dictationOrder)
  return {
    words: rows.reduce((total, row) => total + row.words, 0),
    ms: rows.reduce((total, row) => total + row.ms, 0),
    count: rows.length,
    newest: rows[0]?.seenAt ?? null,
    oldest: rows.at(-1)?.seenAt ?? null,
    clearedAt: DICTATION_CLEARED_AT.at,
  }
}
const EVENTS = process.env.MOCK_NO_EVENTS !== "1"
const RUNS = process.env.MOCK_NO_RUNS !== "1"
const RUN_BACKLOG = Number(process.env.MOCK_RUN_BACKLOG ?? 1000)
const DROP_EVENTS_MS = Number(process.env.MOCK_DROP_EVENTS_MS ?? 0)
const BLOCK_RUN_EVENTS = process.env.MOCK_BLOCK_RUN_EVENTS === "1"
// Hermes admits every prompt to its session's own FIFO (`session_admissions`) rather than running two
// turns of one session at once: a run posted while another runs answers 202 `queued`, writes no row,
// and starts when the one ahead ends (`api_server_runs.py`, upstream main, read 2026-12-09).
const FIFO_RUNS = process.env.MOCK_FIFO_RUNS === "1"
const ADMITTED = new Set(["queued", "running", "waiting_for_approval"])
// How long "long tool call"'s one call runs.
const LONG_TOOL_MS = Number(process.env.MOCK_LONG_TOOL_MS ?? 15_000)
const STALL_EVENTS_MS = Number(process.env.MOCK_STALL_EVENTS_MS ?? 0)
// A request that is only ever sent to the listeners there when it was made, never replayed.
const WITHHOLD_PROMPT = process.env.MOCK_WITHHOLD_PROMPT === "1"
// Every prompt after a call's first is published on the run's status and to nobody's stream, the way
// a host that raises one while no subscriber is attached leaves it: only a client that asks the
// run's status can draw it.
const MUTE_PROMPT = process.env.MOCK_MUTE_PROMPT === "1"
const PROMPT_EVENTS = new Set(["clarify.request", "approval.request"])
// On by default: runs/live answers under the session a chat started as, mirroring the plugin's
// `chat_session` walk, so a compressed chat's run stays findable on a device that only knows the id
// the chat began with. `MOCK_RUNS_LIVE_ROOT_IDS=0` restores the old keying — the run's own session id
// (the compression tip after a rotation) — so the e2e can still prove the bug when the walk is absent.
const ROOT_RUN_IDS = process.env.MOCK_RUNS_LIVE_ROOT_IDS !== "0"

// The plugin's change stream: one log per profile (the "" key is the default one). Runs and sessions
// belong to no profile here, so they go to every log.
const pushSubscriptions = new Map()
/** The notice keys phones handed over (`push/key`), by device. */
const noticeKeys = new Map()
/** The ntfy topic the app wrote, as `plugin/ntfy.py` keeps one per profile. */
let ntfyTarget
/** Hermes's own ntfy variables for the profile, which the plugin reads and writes. */
const ntfyEnv = {}
// The main model the plugin's `model` route set, per profile ("" is the default one).
const hostModels = new Map()
const REMINDER_LEVELS = ["off", "quiet", "normal", "chatty"]
const LEGACY_REMINDER_LEVELS = { frequent: "chatty" }
const reminderLevels = new Map()
// A bot's model-call timeout, as `model_timeout.py` holds it: whole seconds from 30 to 1800.
const modelTimeouts = new Map()
// Each bot's Kimi WebBridge setting (`plugin/webbridge.py`), by profile; the daemon answers ready
// unless MOCK_WEBBRIDGE_STATE names another of the plugin's states.
const webbridges = new Map()
const WEBBRIDGE_DEFAULT = "http://127.0.0.1:10086"
const webbridgeOf = (key) =>
  webbridges.get(key) ?? { mode: "builtin", url: WEBBRIDGE_DEFAULT, scripts: false }
const webbridgeHolds = new Map()
// The profiles whose mock Bitwarden holds a session (vault.py), and the one password it takes.
const vaultUnlocked = new Set()
const MASTER_PASSWORD = "correct horse"
// What the host runs when a turn asks for no model: the one picked for this profile, else the model
// its endpoint is configured with. The plugin's hook records a call either way, so a chat whose turns
// were never picked for still has rows to read.
const HOST_DEFAULT_MODEL = "anthropic/claude-sonnet-4.5"
const configuredModel = (key) => (key ? `mock-model-${key}` : HOST_DEFAULT_MODEL)
const hostModel = (key) => hostModels.get(key ?? "")?.model ?? configuredModel(key)
const hostProvider = (key) => hostModels.get(key ?? "")?.provider ?? null
// The profile a request is for, from its `/p/<name>/` segment (the default profile has none). The
// plugin's own routes carry it after `/api/plugins/gots`, so it is matched anywhere in the path.
const PROFILE_PATH = /(?:^|\/)p\/([^/]+)(?=\/)/
const profileOf = (req) => PROFILE_PATH.exec(req.url ?? "")?.[1] ?? ""
// The fallback models the plugin's `fallbacks` route recorded, per profile.
const fallbacksOf = new Map()
// The bot's own General settings: what its `config.yaml` holds, per profile, and the keys this mock's
// Hermes keeps — one of each kind the page draws, and one filed under a section of its own.
const generalValues = new Map()
// The API-key providers this mock's Hermes knows, and the keys a page has written to them, per
// profile. The mask is made here the way `mask_secret` makes it — first four and last four, and
// `***` under its twelve-character floor — because a mask is the host's to make, never the app's.
const LLM_PROVIDERS = [
  // The variable each provider's address can be overridden in, as Hermes's catalog names it — and
  // none at all for a provider with one address, which is the row whose screen draws no URL field.
  { slug: "openai", label: "OpenAI", description: "GPT models, straight from OpenAI.", env: "OPENAI_API_KEY", base_url_env: "OPENAI_BASE_URL" },
  { slug: "groq", label: "Groq", description: "Fast inference on Groq's hardware.", env: "GROQ_API_KEY", base_url_env: "" },
]
// The address a page has written for a provider, keyed by profile and slug: what the bot's `.env`
// holds behind the provider's own variable, and empty until a page sets one.
const llmBaseUrls = new Map()
// The key OpenAI starts with here, so its row reads `sk-o...c123` until a page replaces it.
const LLM_SEEDED = { openai: "sk-o-0000-0000-c123" }
const llmKeys = new Map()
// The custom endpoints this mock's Hermes holds, and the keys a page has written to them. One is a
// local server with a key of its own — and the one the bot's model runs on, which is the endpoint no
// page can remove — the other a gateway with none: the two a page has to draw.
const LLM_ENDPOINTS = [
  {
    id: "local-llama",
    name: "Local Llama",
    base_url: "http://127.0.0.1:8080/v1",
    model: "llama-3.1-8b",
    // The transport the entry pins (`api_mode` in `providers.<id>`), and the header a proxy carries
    // the conversation on (`session_affinity_header`) — the two settings the row's form edits.
    transport: "chat_completions",
    affinity: "",
    // The host's own `is_current`: the model this bot runs on, so a removal of it is refused. It is
    // the mock's fact and not the page's: `llmBlock` returns the row's own fields, never `current`.
    current: true,
  },
  {
    id: "work-gateway",
    name: "Work gateway",
    base_url: "https://llm.example.com/v1",
    model: "gpt-4o-mini",
    transport: "",
    affinity: "x-litellm-session-id",
  },
]
const LLM_ENDPOINT_SEEDED = { "local-llama": "llam-3.1-local-0a1f" }
const maskSecret = (value) =>
  value.length < 12 ? "***" : `${value.slice(0, 4)}...${value.slice(-4)}`
// The id the host slugs from an endpoint's name, and the one its `providers.<id>` entry lands under.
const slugEndpoint = (name) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
// The shapes a page is handed rather than a key: the host refuses one on its own rule, so a stale
// screen or a `curl` can't write the mask back.
const looksMasked = (value) =>
  value === "***" || value.startsWith("«redacted") || /^\S{4}\.\.\.\S{4}$/.test(value)
const llmKeyOf = (profile, slug) => llmKeys.get(`${profile}\n${slug}`) ?? LLM_SEEDED[slug]
const llmEndpointKeyOf = (profile, id) =>
  llmKeys.get(`${profile}\ncustom:${id}`) ?? LLM_ENDPOINT_SEEDED[id]
const llmBlock = (profile) => ({
  providers: LLM_PROVIDERS.map(({ slug, label, description, env, base_url_env }) => {
    const secret = llmKeyOf(profile, slug)
    return {
      slug,
      label,
      description,
      env,
      base_url_env: base_url_env ?? "",
      base_url: llmBaseUrls.get(`${profile}\n${slug}`) ?? "",
      masked: secret ? maskSecret(secret) : null,
    }
  }),
  endpoints: LLM_ENDPOINTS.map(({ id, name, base_url, model, transport, affinity }) => {
    const secret = llmEndpointKeyOf(profile, id)
    return {
      id,
      name,
      base_url,
      model,
      transport: transport ?? "",
      affinity: affinity ?? "",
      // The variable the key is held in, as the host names it: the form labels its field with it.
      key_env: `HERMES_CUSTOM_${id.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}_API_KEY`,
      masked: secret ? maskSecret(secret) : null,
    }
  }),
})
const GENERAL_DEFAULTS = {
  // The window a bot's model runs with: a number whose 0 is Hermes's own "detect it".
  model_context_length: 0,
  toolsets: ["hermes-cli"],
  max_concurrent_sessions: null,
  "session.terminal_continue": true,
  timezone: "",
  "updates.check": true,
  "updates.pre_update_backup": "quick",
}
const DELEGATION_FIELDS = [
  { key: "delegation.backend", kind: "string", section: "" },
  { key: "delegation.compression_threshold_tokens", kind: "number", section: "" },
  { key: "delegation.inherit_mcp_toolsets", kind: "boolean", section: "" },
  { key: "delegation.max_iterations", kind: "number", section: "" },
  { key: "delegation.max_summary_chars", kind: "number", section: "" },
  { key: "delegation.child_timeout_seconds", kind: "number", section: "" },
  { key: "delegation.reasoning_effort", kind: "select", section: "", options: ["", "low", "medium", "high"], note: "Reasoning effort for delegated subagents" },
  { key: "delegation.max_concurrent_children", kind: "number", section: "" },
  { key: "delegation.independent_completions", kind: "boolean", section: "" },
  { key: "delegation.max_spawn_depth", kind: "number", section: "" },
  { key: "delegation.orchestrator_enabled", kind: "boolean", section: "" },
  { key: "delegation.oneshot_max_children", kind: "number", section: "" },
  { key: "delegation.subagent_auto_approve", kind: "boolean", section: "" },
  { key: "delegation.surface_child_process_notifications", kind: "boolean", section: "" },
]
const DELEGATION_DEFAULTS = {
  "delegation.backend": "default",
  "delegation.compression_threshold_tokens": 0,
  "delegation.inherit_mcp_toolsets": true,
  "delegation.max_iterations": 250,
  "delegation.max_summary_chars": 24000,
  "delegation.child_timeout_seconds": 0,
  "delegation.reasoning_effort": "",
  "delegation.max_concurrent_children": 10,
  "delegation.independent_completions": false,
  "delegation.max_spawn_depth": 1,
  "delegation.orchestrator_enabled": true,
  "delegation.oneshot_max_children": 2,
  "delegation.subagent_auto_approve": false,
  "delegation.surface_child_process_notifications": false,
}
const delegationValues = new Map()

const GENERAL_FIELDS = [
  {
    key: "model_context_length",
    kind: "number",
    section: "",
    note: "Context window override (0 = auto-detect from model metadata)",
  },
  { key: "toolsets", kind: "list", section: "" },
  { key: "max_concurrent_sessions", kind: "number", section: "", restart: true },
  { key: "session.terminal_continue", kind: "boolean", section: "session" },
  {
    key: "timezone",
    kind: "select",
    section: "session",
    options: ["", "UTC", "Europe/London", "America/New_York"],
    searchable: true,
    restart: true,
  },
  { key: "updates.check", kind: "boolean", section: "updates" },
  {
    key: "updates.pre_update_backup",
    kind: "select",
    section: "updates",
    options: ["quick", "full", "off"],
  },
]
const delegationsOf = new Map()
// The host's other config tabs, as `general.py` answers them: one block per category, each key filed
// under the segment after the tab's own name, and the host's defaults behind them. A tab that isn't
// here is one this mock's host carries no category for, which the app draws no row for.
const HOST_TAB_FIELDS = {
  delegation: DELEGATION_FIELDS,
  terminal: [
    { key: "terminal.backend", kind: "select", section: "", options: ["local", "docker", "ssh", "modal", "daytona", "vercel_sandbox"] },
    { key: "terminal.modal_mode", kind: "select", section: "", options: ["sandbox", "function"] },
    { key: "terminal.degraded_mode", kind: "string", section: "" },
    { key: "terminal.cwd", kind: "string", section: "" },
    { key: "terminal.temp_dir", kind: "string", section: "" },
    { key: "terminal.font_family", kind: "string", section: "" },
    { key: "terminal.timeout", kind: "number", section: "" },
    { key: "terminal.daemon_term_grace_seconds", kind: "number", section: "" },
    { key: "terminal.oneshot_completion_wait_seconds", kind: "number", section: "" },
    { key: "terminal.process_wait_auto_notify", kind: "boolean", section: "" },
    { key: "terminal.env_passthrough", kind: "list", section: "" },
    { key: "terminal.client_env_passthrough", kind: "list", section: "" },
    { key: "terminal.sync_back_max_bytes", kind: "number", section: "" },
    { key: "terminal.home_mode", kind: "string", section: "" },
    { key: "terminal.shell_init_files", kind: "list", section: "" },
    { key: "terminal.auto_source_bashrc", kind: "boolean", section: "" },
    { key: "terminal.docker_image", kind: "string", section: "" },
    { key: "terminal.docker_forward_env", kind: "list", section: "" },
    { key: "terminal.modal_image", kind: "string", section: "" },
    { key: "terminal.daytona_image", kind: "string", section: "" },
    { key: "terminal.vercel_image", kind: "string", section: "" },
    { key: "terminal.vercel_runtime", kind: "select", section: "", options: ["node24", "node22", "python3.13"] },
    { key: "terminal.container_cpu", kind: "number", section: "" },
    { key: "terminal.container_memory", kind: "number", section: "" },
    { key: "terminal.container_disk", kind: "number", section: "" },
    { key: "terminal.container_persistent", kind: "boolean", section: "" },
    { key: "terminal.docker_volumes", kind: "list", section: "" },
    { key: "terminal.docker_mount_cwd_to_workspace", kind: "boolean", section: "" },
    { key: "terminal.docker_network", kind: "boolean", section: "" },
    { key: "terminal.docker_extra_args", kind: "list", section: "" },
    { key: "terminal.docker_shm_size", kind: "string", section: "" },
    { key: "terminal.docker_run_as_host_user", kind: "boolean", section: "" },
    { key: "terminal.docker_snap_compat", kind: "boolean", section: "" },
    { key: "terminal.docker_shared_container_key", kind: "string", section: "" },
    { key: "terminal.persistent_shell", kind: "boolean", section: "" },
  ],
  browser: [
    { key: "browser.inactivity_timeout", kind: "number", section: "" },
    { key: "browser.command_timeout", kind: "number", section: "" },
    { key: "browser.headed", kind: "boolean", section: "" },
    { key: "browser.allow_private_urls", kind: "boolean", section: "" },
    { key: "browser.engine", kind: "string", section: "" },
    { key: "browser.executable_path", kind: "string", section: "" },
    { key: "browser.user_data_dir", kind: "string", section: "" },
    { key: "browser.chromium_args", kind: "list", section: "" },
    { key: "browser.auto_local_for_private_urls", kind: "boolean", section: "" },
    { key: "browser.cdp_url", kind: "string", section: "" },
    { key: "browser.use_real_profile", kind: "boolean", section: "" },
    { key: "browser.real_profile_autoclose", kind: "boolean", section: "" },
    { key: "browser.real_profile_pin", kind: "string", section: "" },
    { key: "browser.dialog_policy", kind: "string", section: "" },
    { key: "browser.dialog_timeout_s", kind: "number", section: "" },
  ],
  tts: [
    { key: "tts.provider", kind: "select", section: "", options: ["edge", "elevenlabs", "openai", "xai", "minimax", "mistral", "gemini", "neutts", "kittentts", "piper"] },
    { key: "tts.keep_warm_seconds", kind: "number", section: "" },
    { key: "tts.streaming.min_len", kind: "number", section: "streaming" },
    { key: "tts.edge.voice", kind: "string", section: "edge" },
    { key: "tts.elevenlabs.voice_id", kind: "string", section: "elevenlabs" },
    { key: "tts.elevenlabs.model_id", kind: "string", section: "elevenlabs" },
    { key: "tts.openai.model", kind: "string", section: "openai" },
    { key: "tts.openai.voice", kind: "string", section: "openai" },
    { key: "tts.openai.consent_attestation", kind: "string", section: "openai" },
    { key: "tts.openai.pcm_sample_rate", kind: "number", section: "openai" },
    { key: "tts.gemini.model", kind: "string", section: "gemini" },
    { key: "tts.gemini.voice", kind: "string", section: "gemini" },
    { key: "tts.gemini.audio_tags", kind: "boolean", section: "gemini" },
    { key: "tts.gemini.persona_prompt_file", kind: "string", section: "gemini" },
    { key: "tts.xai.voice_id", kind: "string", section: "xai" },
    { key: "tts.xai.language", kind: "string", section: "xai" },
    { key: "tts.xai.speed", kind: "number", section: "xai" },
    { key: "tts.xai.auto_speech_tags", kind: "boolean", section: "xai" },
    { key: "tts.xai.optimize_streaming_latency", kind: "number", section: "xai" },
    { key: "tts.xai.sample_rate", kind: "number", section: "xai" },
    { key: "tts.xai.bit_rate", kind: "number", section: "xai" },
    { key: "tts.mistral.model", kind: "string", section: "mistral" },
    { key: "tts.mistral.voice_id", kind: "string", section: "mistral" },
    { key: "tts.minimax.model", kind: "string", section: "minimax" },
    { key: "tts.minimax.voice_id", kind: "string", section: "minimax" },
    { key: "tts.kittentts.model", kind: "string", section: "kittentts" },
    { key: "tts.kittentts.voice", kind: "string", section: "kittentts" },
    { key: "tts.neutts.ref_audio", kind: "string", section: "neutts" },
    { key: "tts.neutts.ref_text", kind: "string", section: "neutts" },
    { key: "tts.neutts.model", kind: "string", section: "neutts" },
    { key: "tts.neutts.device", kind: "string", section: "neutts" },
    { key: "tts.piper.voice", kind: "string", section: "piper" },
    { key: "tts.deepinfra.model", kind: "string", section: "deepinfra" },
    { key: "tts.deepinfra.voice", kind: "string", section: "deepinfra" },
  ],
  stt: [
    { key: "stt.enabled", kind: "boolean", section: "" },
    { key: "stt.echo_transcripts", kind: "boolean", section: "" },
    { key: "stt.language", kind: "string", section: "" },
    { key: "stt.streaming", kind: "boolean", section: "" },
    { key: "stt.cloud_trim_silence", kind: "boolean", section: "" },
    { key: "stt.cloud_trim_threshold_db", kind: "number", section: "" },
    { key: "stt.cloud_trim_keep_ms", kind: "number", section: "" },
    { key: "stt.local.model", kind: "select", section: "local", options: ["base", "small", "medium", "large-v3", "distil-large-v3", "large-v3-turbo"] },
    { key: "stt.local.language", kind: "string", section: "local" },
    { key: "stt.local.initial_prompt", kind: "string", section: "local" },
    { key: "stt.local.vad", kind: "boolean", section: "local" },
    { key: "stt.local.vad_min_silence_ms", kind: "number", section: "local" },
    { key: "stt.local.no_speech_prob_threshold", kind: "number", section: "local" },
    { key: "stt.local.logprob_threshold", kind: "number", section: "local" },
    { key: "stt.local.unload_after_idle_seconds", kind: "number", section: "local" },
    { key: "stt.groq.model", kind: "select", section: "groq", options: ["whisper-large-v3", "whisper-large-v3-turbo", "distil-whisper-large-v3-en"] },
    { key: "stt.groq.language", kind: "string", section: "groq" },
    { key: "stt.openai.model", kind: "select", section: "openai", options: ["whisper-1", "gpt-4o-transcribe", "gpt-4o-mini-transcribe"] },
    { key: "stt.openai.streaming_model", kind: "select", section: "openai", options: ["gpt-live-transcribe", "gpt-transcribe", "gpt-4o-transcribe", "gpt-4o-mini-transcribe"] },
    { key: "stt.openai.language", kind: "string", section: "openai" },
    { key: "stt.openai.timeout", kind: "number", section: "openai" },
    { key: "stt.openai.max_retries", kind: "number", section: "openai" },
    { key: "stt.mistral.model", kind: "select", section: "mistral", options: ["voxtral-mini-latest", "voxtral-small-latest"] },
    { key: "stt.mistral.language", kind: "string", section: "mistral" },
    { key: "stt.xai.model", kind: "select", section: "xai", options: ["whisper-large-v3"] },
    { key: "stt.xai.language", kind: "string", section: "xai" },
    { key: "stt.elevenlabs.model_id", kind: "select", section: "elevenlabs", options: ["scribe_v1", "scribe_v2"] },
    { key: "stt.elevenlabs.language_code", kind: "string", section: "elevenlabs" },
    { key: "stt.elevenlabs.tag_audio_events", kind: "boolean", section: "elevenlabs" },
    { key: "stt.elevenlabs.diarize", kind: "boolean", section: "elevenlabs" },
    { key: "stt.deepinfra.model", kind: "string", section: "deepinfra" },
  ],
  vault: [
    { key: "vault.onepassword.enabled", kind: "boolean", section: "onepassword" },
    { key: "vault.onepassword.account", kind: "string", section: "onepassword" },
    { key: "vault.onepassword.binary_path", kind: "string", section: "onepassword" },
    { key: "vault.onepassword.service_account_token_env", kind: "string", section: "onepassword" },
    { key: "vault.bitwarden.enabled", kind: "boolean", section: "bitwarden" },
    { key: "vault.bitwarden.binary_path", kind: "string", section: "bitwarden" },
  ],
}
const HOST_TAB_DEFAULTS = {
  delegation: DELEGATION_DEFAULTS,
  terminal: {
    "backend": "local",
    "modal_mode": "auto",
    "degraded_mode": "warn",
    "cwd": ".",
    "temp_dir": "",
    "font_family": "",
    "timeout": 180,
    "daemon_term_grace_seconds": 2.0,
    "oneshot_completion_wait_seconds": 600.0,
    "process_wait_auto_notify": true,
    "env_passthrough": [],
    "client_env_passthrough": [],
    "sync_back_max_bytes": 2147483648,
    "home_mode": "auto",
    "shell_init_files": [],
    "auto_source_bashrc": true,
    "docker_image": "nousresearch/hermes-sandbox:desktop",
    "docker_forward_env": [],
    "modal_image": "nousresearch/hermes-sandbox:desktop",
    "daytona_image": "nousresearch/hermes-sandbox:desktop",
    "vercel_image": "vercel/sandbox/universal:latest",
    "vercel_runtime": "",
    "container_cpu": 1,
    "container_memory": 5120,
    "container_disk": 51200,
    "container_persistent": true,
    "docker_volumes": [],
    "docker_mount_cwd_to_workspace": false,
    "docker_network": true,
    "docker_extra_args": [],
    "docker_shm_size": "1g",
    "docker_run_as_host_user": false,
    "docker_snap_compat": false,
    "docker_shared_container_key": "",
    "persistent_shell": true,
  },
  browser: {
    "inactivity_timeout": 120,
    "command_timeout": 30,
    "headed": false,
    "allow_private_urls": false,
    "engine": "auto",
    "executable_path": "",
    "user_data_dir": "",
    "chromium_args": [],
    "auto_local_for_private_urls": true,
    "cdp_url": "",
    "use_real_profile": false,
    "real_profile_autoclose": false,
    "real_profile_pin": "",
    "dialog_policy": "must_respond",
    "dialog_timeout_s": 300,
  },
  tts: {
    "provider": "edge",
    "keep_warm_seconds": 60,
    "streaming.min_len": 20,
    "edge.voice": "en-US-AriaNeural",
    "elevenlabs.voice_id": "pNInz6obpgDQGcFmaJgB",
    "elevenlabs.model_id": "eleven_multilingual_v2",
    "openai.model": "gpt-4o-mini-tts",
    "openai.voice": "alloy",
    "openai.consent_attestation": "",
    "openai.pcm_sample_rate": 24000,
    "gemini.model": "gemini-2.5-flash-preview-tts",
    "gemini.voice": "Kore",
    "gemini.audio_tags": false,
    "gemini.persona_prompt_file": "",
    "xai.voice_id": "eve",
    "xai.language": "en",
    "xai.speed": 1.0,
    "xai.auto_speech_tags": false,
    "xai.optimize_streaming_latency": 0,
    "xai.sample_rate": 24000,
    "xai.bit_rate": 128000,
    "mistral.model": "voxtral-mini-tts-2603",
    "mistral.voice_id": "c69964a6-ab8b-4f8a-9465-ec0925096ec8",
    "minimax.model": "speech-02-hd",
    "minimax.voice_id": "English_expressive_narrator",
    "kittentts.model": "KittenML/kitten-tts-nano-0.8-int8",
    "kittentts.voice": "Jasper",
    "neutts.ref_audio": "",
    "neutts.ref_text": "",
    "neutts.model": "neuphonic/neutts-air-q4-gguf",
    "neutts.device": "cpu",
    "piper.voice": "en_US-lessac-medium",
    "deepinfra.model": "",
    "deepinfra.voice": "default",
  },
  stt: {
    "enabled": true,
    "echo_transcripts": true,
    "language": "en",
    "streaming": false,
    "cloud_trim_silence": true,
    "cloud_trim_threshold_db": -40,
    "cloud_trim_keep_ms": 300,
    "local.model": "base",
    "local.language": "",
    "local.initial_prompt": "",
    "local.vad": true,
    "local.vad_min_silence_ms": 500,
    "local.no_speech_prob_threshold": 0.6,
    "local.logprob_threshold": -1.0,
    "local.unload_after_idle_seconds": 0,
    "groq.model": "whisper-large-v3-turbo",
    "groq.language": "",
    "openai.model": "whisper-1",
    "openai.streaming_model": "gpt-live-transcribe",
    "openai.language": "",
    "openai.timeout": 60,
    "openai.max_retries": 1,
    "mistral.model": "voxtral-mini-latest",
    "mistral.language": "",
    "xai.model": "",
    "xai.language": "",
    "elevenlabs.model_id": "scribe_v2",
    "elevenlabs.language_code": "",
    "elevenlabs.tag_audio_events": false,
    "elevenlabs.diarize": false,
    "deepinfra.model": "",
  },
  vault: {
    "onepassword.enabled": true,
    "onepassword.account": "",
    "onepassword.binary_path": "",
    "onepassword.service_account_token_env": "OP_SERVICE_ACCOUNT_TOKEN",
    "bitwarden.enabled": true,
    "bitwarden.binary_path": "",
  },
}
/** What each tab's file holds to begin with, before a write lands on it. */
const HOST_TAB_VALUES = {
  delegation: {},
  terminal: { "terminal.backend": "local" },
  browser: { "browser.engine": "auto", "browser.inactivity_timeout": 120 },
  tts: { "tts.provider": "edge" },
  stt: { "stt.enabled": true, "stt.provider": "local", "stt.local.model": "base" },
  vault: { "vault.onepassword.enabled": true },
}
const hostTabValues = new Map()
// The provider figure every later usage read serves, set by `usage?percent=N` and cleared by
// `percent=`: a dev-only override, so an e2e flow can move an account from approaching to out
// without restarting the mock (which the env alone can't do mid-run).
let usagePercent = null
// The providers the picker lists (see /api/model/options below): a model from one of these can
// become the host's model or one of its fallbacks.
const PICKER_PROVIDERS = ["openrouter", "anthropic", "ollama-cloud"]

function checkedPick(entry, label) {
  const provider = entry?.provider?.trim?.() ?? ""
  const model = entry?.model?.trim?.() ?? ""
  if (!provider) return { error: `${label} needs a provider` }
  if (!model) return { error: `${label} needs a model` }
  if (!PICKER_PROVIDERS.includes(provider)) return { error: `Unknown provider '${provider}'.` }
  return { saved: { provider, model } }
}
// Whether a refresh has probed the custom endpoint in /api/model/options.
let customProbed = false
const eventLogs = new Map()
/** Open change streams, each `{ flush, end }`; POST /__mock/events ends them all. */
const eventStreams = new Set()
function logOf(profile) {
  if (!eventLogs.has(profile)) eventLogs.set(profile, { rows: [], seq: 0 })
  return eventLogs.get(profile)
}
// The session a chat started as (the plugin's stream.py `chat_session`): session events carry it,
// since Gots knows a chat by the id it began with however far compression has moved it on.
function chatSessionOf(sessionId) {
  let current = sessionId
  for (let hop = 0; hop < 8; hop += 1) {
    const parent = [...compressed.entries()].find(([, child]) => child === current)?.[0]
    if (!parent) return current
    current = parent
  }
  return current
}

function noteEvent(kind, sessionId, profile) {
  const chatSession = kind === "session" ? chatSessionOf(sessionId) : sessionId
  for (const key of profile === undefined ? new Set([...eventLogs.keys(), ""]) : [profile]) {
    const log = logOf(key)
    log.rows.push({ id: ++log.seq, kind, session_id: chatSession })
    if (log.rows.length > 2000) log.rows.shift()
  }
  for (const stream of eventStreams) stream.flush()
}

function streamEvents(req, res, profile, since) {
  const log = logOf(profile)
  res.writeHead(200, { ...cors, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" })
  const send = (kind, data) => res.write(`event: ${kind}\ndata: ${JSON.stringify(data)}\n\n`)
  let cursor = since ?? log.seq
  send("hello", { cursor, version: PLUGIN_VERSION })
  if (
    since !== undefined &&
    (since > log.seq || (since < log.seq && (log.rows[0]?.id ?? 0) > since + 1))
  ) {
    cursor = log.seq
    send("reset", { cursor })
  }
  const flush = () => {
    for (const row of log.rows.filter((r) => r.id > cursor)) {
      cursor = row.id
      send(row.kind, { cursor, ...(row.session_id ? { session_id: row.session_id } : {}) })
    }
  }
  const stream = {
    flush,
    end: () => {
      eventStreams.delete(stream)
      res.end()
    },
  }
  eventStreams.add(stream)
  const ping = setInterval(() => res.write(": ping\n\n"), 20_000)
  req.on("close", () => {
    clearInterval(ping)
    eventStreams.delete(stream)
  })
  flush()
}

const sessionOf = (req, body) => req.headers["x-hermes-session-id"] ?? body?.session_id

// As the plugin states a list: each item's depth under its parents (capped), and the list's progress.
const MAX_TODO_DEPTH = 3
function depthOf(todos) {
  const parents = new Map(todos.map((todo) => [String(todo.id), todo.parent]))
  return todos.map((todo) => {
    let depth = 0
    let parent = todo.parent
    const seen = new Set([String(todo.id)])
    while (
      parent &&
      parents.has(String(parent)) &&
      !seen.has(String(parent)) &&
      depth < MAX_TODO_DEPTH
    ) {
      seen.add(String(parent))
      depth += 1
      parent = parents.get(String(parent))
    }
    return { ...todo, id: String(todo.id), depth }
  })
}

function progressOf(todos) {
  const counted = todos.filter((todo) => todo.status !== "cancelled")
  return {
    done: counted.filter((todo) => todo.status === "completed").length,
    total: counted.length,
  }
}

// The plugin's queue (outbox.py): per session, what waits, what it started, and the run body to
// start a leftover steer with. It starts the next item when the session's run is over, unless the
// last run was stopped after the user last sent one.
const queues = new Map()
function queueOf(sessionId) {
  if (!queues.has(sessionId))
    queues.set(sessionId, { items: [], sent: [], resumedAt: 0, template: null })
  return queues.get(sessionId)
}
const sessionRuns = (sessionId) => [...runs.values()].filter((run) => run.sessionId === sessionId)
function pumpQueue(sessionId) {
  const queue = queues.get(sessionId)
  if (!queue) return
  const all = sessionRuns(sessionId)
  if (all.some((run) => ["running", "waiting_for_approval"].includes(run.status))) return
  const latest = all.at(-1)
  if (latest?.pendingSteer && latest.output !== undefined && !latest.requeued && queue.template) {
    latest.requeued = true
    const text = latest.pendingSteer
    queue.items.unshift({
      id: `s_${latest.id}`,
      text,
      attachments: [],
      created_at: Date.now(),
      body: { ...queue.template, input: [{ role: "user", content: text }] },
    })
    noteEvent("session", sessionId)
  }
  const next = queue.items[0]
  if (!next || next.error) return
  if (latest?.status === "cancelled" && (latest.endedAt ?? 0) > queue.resumedAt) return
  queue.items.shift()
  // As the plugin does, with the key the app queued it with.
  const run = startRun(
    {
      url: queue.url,
      headers: { "idempotency-key": next.id, authorization: queue.authorization },
    },
    { ...next.body, session_id: sessionId },
  )
  queue.sent.push({ ...next, run_id: run.id, sent_at: Date.now() })
  noteEvent("session", sessionId)
}
const queueView = (sessionId) => {
  const queue = queueOf(sessionId)
  const all = sessionRuns(sessionId)
  const latest = all.at(-1)
  const item = ({ body: _body, ...rest }) => ({ run_id: null, sent_at: null, error: null, ...rest })
  return {
    object: "gots.queue",
    items: queue.items.map(item),
    sent: queue.sent.map((sent) => ({
      ...item(sent),
      run_status: runs.get(sent.run_id)?.status ?? null,
    })),
    paused: latest?.status === "cancelled" && (latest.endedAt ?? 0) > queue.resumedAt,
  }
}

// The queue Hermes itself keeps for a session (plugin/pending.py): a turn a restart lost, fenced
// `unknown`, and the inputs blocked behind it. Empty until a flow or a hand puts one there
// (POST /__mock/pending); a discard drops the lost turn and what it held, as the real host hands
// those to its FIFO to start.
const pendingQueues = new Map()
function pendingOf(sessionId) {
  if (!pendingQueues.has(sessionId)) pendingQueues.set(sessionId, { items: [], lost: null })
  return pendingQueues.get(sessionId)
}
const pendingView = (held) => ({
  object: "gots.pending",
  items: held.items.map(({ id, text }) => ({ id, text })),
  lost: held.lost,
  // A fence holds every row still; once it is cleared the host starts the turn it freed, and says so
  // until that turn is over — the fact the app reads a filling thread from.
  running: Boolean(held.running),
})

/** Plays a run's turn once the run ahead of it in its session's line has ended. */
async function startAfter(ahead, run, play) {
  if (!ahead) return play()
  await ahead.ended
  if (run.stopped) return { spoken: "", output: "", prompt_tokens: 0, completion_tokens: 0 }
  run.status = "running"
  noteEvent("runs", run.sessionId)
  return play()
}

function startRun(req, body, options = {}) {
  const key = req.headers["idempotency-key"]
  const replay = key && [...runs.values()].find((run) => run.key === key)
  if (replay) return replay
  const id = `run_${randomUUID().replace(/-/g, "")}`
  // A client-addressed id from before a compression rotation adopts the live tip (Hermes's
  // _resolve_live_session_id): the run and its rows are keyed on the child, never the old id.
  const sessionId = resolveSession(body.session_id)
  const run = {
    id,
    key,
    sessionId,
    status: "running",
    createdAt: Date.now() / 1000,
    events: [],
    seq: 0,
    listeners: new Set(),
    stopped: false,
  }
  runs.set(id, run)
  noteEvent("runs", run.sessionId)
  const push = (name, fields = {}) => {
    const event = {
      event: name,
      run_id: id,
      timestamp: Date.now() / 1000,
      ...fields,
      seq: run.seq++,
    }
    run.events.push(event)
    if (run.events.length > RUN_BACKLOG) run.events.shift()
    for (const listener of run.listeners) listener(event)
  }
  const input = Array.isArray(body.input)
    ? body.input
    : [{ role: "user", content: String(body.input ?? "") }]
  const last = durable(input.at(-1)?.content)
  if (CANVAS && !options.wake) startCanvasTurn(CANVASES, sessionId, last, id)
  // Rows go to the session named in the body, as on Hermes.
  // The url rides along: the profile is read off it when the turn records the model it ran.
  const sessionReq = {
    url: req.url,
    headers: { ...req.headers, "x-hermes-session-id": sessionId },
  }
  // Steers the agent has read and not yet answered.
  let heard = []
  if (run.sessionId)
    steerPoints.set(run.sessionId, () => {
      if (!run.pendingSteer) return
      const text = run.pendingSteer
      run.pendingSteer = undefined
      heard.push(text)
      record(sessionReq, {
        role: "user",
        display_kind: "steer",
        content: `${STEER_OPEN}\n${text}\n${STEER_CLOSE}`,
      })
    })
  // The run this one waits behind, where the session's line holds one.
  const ahead = FIFO_RUNS
    ? [...runs.values()].findLast(
        (other) => other !== run && other.sessionId === sessionId && ADMITTED.has(other.status),
      )
    : undefined
  let ended
  run.ended = new Promise((done) => (ended = done))
  if (ahead) run.status = "queued"
  const play = () => playTurn(sessionReq, body, last, {
    wake: options.wake,
    closed: () => run.stopped,
    steered: () => {
      const read = heard
      heard = []
      return read
    },
    say: (delta) => push("message.delta", { delta }),
    // One event per piece: the app adds each reasoning block as it lands, so the line grows.
    reason: (text) => push("reasoning.available", { text }),
    status: () => {},
    tool: ({ tool, label, status, result }) =>
      push(
        status === "running" ? "tool.started" : "tool.completed",
        status === "running"
          ? { tool, preview: label }
          : { tool, duration: 1.4, error: status === "failed", preview: result ?? "" },
      ),
    approve(event) {
      run.status = "waiting_for_approval"
      noteEvent("runs", run.sessionId)
      // The status and the event share the request's timestamp, as on Hermes.
      run.approval = {
        ...event,
        run_id: id,
        prompt_id: `p_${randomUUID().slice(0, 8)}`,
        execution_generation: 0,
        timestamp: Date.now() / 1000,
        choices: ["once", "session", "always", "deny"],
      }
      push("approval.request", run.approval)
      // The two buttons the plugin would mint for this notice (Allow once, Deny), so the answer route
      // below can be pressed the way a phone presses it: a token names nothing, so each is kept with
      // the choice it means. Nothing here sends a push, so this is where a tray entry would arrive.
      const links = ["once", "deny"].map((choice) => {
        const token = randomBytes(32).toString("base64url")
        pushAnswers.set(token, { runId: id, choice })
        return `http://localhost:${PORT}/api/plugins/gots/push/answer/${token}`
      })
      console.log(`Approval buttons: ${links.join("  ")}`)
      return waitForApproval(id).then(async (choice) => {
        run.status = "running"
        run.approval = undefined
        noteEvent("runs", run.sessionId)
        // Hermes's route says so for an answer, the plugin for a timeout or its own Auto answer.
        if (!run.stopped) push("approval.responded", { choice })
        // The agent takes a moment to carry on, so the card is seen to go before the reply ends.
        if (choice === "timeout") await sleep(4000)
        return choice
      })
    },
    async ask(questions) {
      const clarify_id = randomUUID().replace(/-/g, "").slice(0, 12)
      // The work a host does before it needs to ask anything.
      if (CLARIFY_LEAD_MS) await sleep(CLARIFY_LEAD_MS)
      run.status = "waiting_for_approval"
      // The plugin notes a `runs` change for a question as it does for an approval (`clarify.py`).
      noteEvent("runs", run.sessionId)
      // Hermes 0.22.5 asks one prompt per question on its own route (`POST /v1/runs/{id}/clarify`
      // with `{ request_id, execution_generation, answer }`); the plugin's older flow asks the call
      // as a whole (`POST /api/plugins/gots/runs/{id}/clarify` with `{ clarify_id, answers }`).
      // The event carries both shapes, so a client on either route can answer it.
      const answers = {}
      let outcome = "submitted"
      const whole = new Promise((resolve) => pendingClarifies.set(id, { clarify_id, resolve }))
      // One deadline for the whole call, as the plugin's own wait has: a question set answered
      // slowly must not leave a timer behind per question.
      const deadline = sleep(120_000).then(() => ({ timeout: true }))
      for (const [at, question] of questions.entries()) {
        // One object for both readers: the run's status and the stream say the same thing, as an
        // approval's do.
        const prompt = {
          event: "clarify.request",
          run_id: id,
          timestamp: Date.now() / 1000,
          prompt_id: `${clarify_id}-${at}`,
          execution_generation: 0,
          question: LIVE_CLARIFY ? question.question + SKIP_HINT : question.question,
          choices: question.choices ?? [],
          multi_select: Boolean(question.multi_select),
        }
        run.clarify = LIVE_CLARIFY ? prompt : { ...prompt, clarify_id, questions }
        if (!MUTE_PROMPT || at === 0) push("clarify.request", run.clarify)
        const settled = await Promise.race([
          new Promise((resolve) => pendingPrompts.set(run.clarify.prompt_id, resolve)),
          whole,
          deadline,
        ])
        pendingPrompts.delete(run.clarify.prompt_id)
        if (!settled || settled.timeout) {
          outcome = "timed_out"
          break
        }
        // The older route answers every question at once, in the app's own shape.
        if (settled.answers) {
          Object.assign(answers, settled.answers)
          outcome = settled.outcome
          break
        }
        // Hermes's run route records its own skip value as a question skipped, and stores any other
        // reply as sent — the word "skip" included; a multi-select answer is split only from a JSON
        // list (`_clean_answer` in `tools/clarify_tool.py`).
        const said = settled.answer ?? ""
        answers[question.id] =
          !said.trim() || said === "\u0000skipped"
            ? null
            : question.multi_select
              ? listOf(said)
              : said
        push("clarify.settled", { prompt_id: run.clarify.prompt_id, execution_generation: 0 })
        // The host's own model loop between two of a call's questions — never after the last, which
        // is what carries on to the rest of the turn.
        if (CLARIFY_GAP_MS && at < questions.length - 1) await sleep(CLARIFY_GAP_MS)
      }
      pendingClarifies.delete(id)
      run.status = "running"
      run.clarify = undefined
      noteEvent("runs", run.sessionId)
      push("clarify.responded", { clarify_id, outcome, answers })
      return { answers, outcome }
    },
  })
  const played = startAfter(ahead, run, play)
  void played.then(({ spoken, output, prompt_tokens, completion_tokens, failed, failure, wake }) => {
    ended()
    if (steerPoints.get(run.sessionId)) steerPoints.delete(run.sessionId)
    run.status = run.stopped ? "cancelled" : failed ? "failed" : "completed"
    if (failed) run.error = typeof failed === "string" ? failed : "The model provider didn't respond."
    run.endedAt = Date.now()
    // The turn's own end keeps what its run failed of, for a device that never watches it.
    if (failed)
      keptFailures.set(run.sessionId, {
        text: run.error,
        at: Math.floor(run.endedAt / 1000),
        ...(failure ?? {}),
      })
    // A scenario can name the final message alone, as Hermes's `final_response` carries it.
    const final = output ?? spoken
    run.output = final
    // A turn in a canvas's own chat is the bot editing it: the plugin equips that session with
    // `canvas_edit` and nothing else, and the mock stands in for the tool by writing the page's
    // next version now, so the screen redraws as the turn ends.
    if (CANVAS && !wake && !run.stopped && !failed && editCanvasSession(CANVASES, run.sessionId, last))
      noteEvent("canvas", run.sessionId)
    run.usage = {
      input_tokens: prompt_tokens,
      output_tokens: completion_tokens,
      total_tokens: prompt_tokens + completion_tokens,
    }
    // A hard stop drops an unread steer, as on Hermes; otherwise it goes back to the client.
    if (run.stopped) run.pendingSteer = undefined
    // The wake window: the turn is over while its finished subagent's wake turn has yet to start,
    // so runs/live owes the session a wake for as long as the delay holds — what the plugin reports
    // for the seconds its sweep, post and run admission take. Answered before the change events go
    // out, so a client that reacts to the run ending reads the owed wake in the same answer.
    const owed = Boolean(wake) && wakeDelayMs > 0
    if (owed) wakePending.set(run.sessionId, (wakePending.get(run.sessionId) ?? 0) + 1)
    noteEvent("session", run.sessionId)
    noteEvent("runs", run.sessionId)
    push(`run.${run.status}`, {
      completed: !run.stopped && !failed,
      interrupted: run.stopped,
      ...(run.error ? { error: run.error } : {}),
      output: final,
      usage: run.usage,
      ...(run.pendingSteer ? { pending_steer: run.pendingSteer } : {}),
    })
    for (const listener of run.listeners) listener(null)
    // The plugin's wake loop posts a finished subagent's notification back as a turn of the chat,
    // once the turn that dispatched it has ended (#467): a run of its own, so its answer is a
    // message of its own rather than the tail of this one.
    if (wake) {
      const post = () => {
        if (owed) {
          const left = (wakePending.get(run.sessionId) ?? 1) - 1
          if (left > 0) wakePending.set(run.sessionId, left)
          else wakePending.delete(run.sessionId)
        }
        startRun(
          {
            url: req.url,
            headers: { ...req.headers, "idempotency-key": `wake_${wake.child}` },
          },
          { session_id: run.sessionId, input: [{ role: "user", content: wake.text }] },
          { wake: true },
        )
      }
      if (owed) setTimeout(post, wakeDelayMs)
      else post()
    }
    setTimeout(() => pumpQueue(run.sessionId), 300)
  })
  return run
}

function streamRunEvents(req, res, run, lastSeq) {
  if (run.eventsDropped)
    return json(res, 404, { error: { message: `Run not found: ${run.id}`, code: "run_not_found" } })
  if (BLOCK_RUN_EVENTS) res.on("close", () => (run.eventsDropped = true))
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    ...(BLOCK_RUN_EVENTS ? {} : cors),
  })
  res.write(": open\n\n")
  const send = (event) => res.write(`id: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`)
  const replay = run.events.filter((event) => event.seq > lastSeq)
  if (replay.length && replay[0].seq > lastSeq + 1) {
    res.write(
      `data: ${JSON.stringify({ event: "replay.truncated", run_id: run.id, oldest_retained_seq: replay[0].seq })}\n\n`,
    )
  }
  // A withheld request is the one a late subscriber never hears: what the run's status says is all
  // there is to read.
  replay
    .filter((event) => !(WITHHOLD_PROMPT && PROMPT_EVENTS.has(event.event)))
    .forEach(send)
  // A finished run's stream ends at once, the way Hermes's does, however it finished.
  if (["completed", "cancelled", "failed"].includes(run.status))
    return res.end(": stream closed\n\n")
  const listener = (event) => (event ? send(event) : res.end(": stream closed\n\n"))
  run.listeners.add(listener)
  // Like Hermes, a comment every 10s while nothing else is sent, so the app can tell a live stream from a dead one.
  const keepalive = setInterval(() => res.write(": keepalive\n\n"), 10_000)
  res.on("close", () => {
    clearInterval(keepalive)
    run.listeners.delete(listener)
  })
  if (DROP_EVENTS_MS) setTimeout(() => res.destroy(), DROP_EVENTS_MS)
  if (STALL_EVENTS_MS) setTimeout(() => run.listeners.delete(listener), STALL_EVENTS_MS)
}

const runStatus = (run) => ({
  object: "hermes.run",
  run_id: run.id,
  status: run.status,
  created_at: run.createdAt,
  ...(run.status === "waiting_for_approval" && run.approval ? { approval: run.approval } : {}),
  ...(run.clarify ? { clarify: run.clarify } : {}),
  ...(run.output !== undefined ? { output: run.output, usage: run.usage } : {}),
  ...(run.error ? { error: run.error } : {}),
  ...(run.pendingSteer && run.output !== undefined ? { pending_steer: run.pendingSteer } : {}),
})

http
  .createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`)
    if (req.method === "OPTIONS") return res.writeHead(200, cors).end()
    if (
      PLUGIN &&
      /^(?:\/p\/[^/]+\/api\/plugins\/gots\/sync(?:\/|$)|\/api\/plugins\/gots\/p\/[^/]+\/sync(?:\/|$))/.test(
        url.pathname,
      )
    )
      return json(res, 403, {
        error: { message: "Sync serves the default profile only.", code: "forbidden" },
      })
    // Like a gateway with multiplex_profiles: other profiles live under /p/<profile>/.
    const profile = PROFILE_PATH.exec(url.pathname)?.[1]
    if (profile) url.pathname = url.pathname.slice(profile.length + 3)
    // The plugin's own prefix carries the profile, since Hermes's /p/<profile>/ catch-all comes first.
    const pluginProfile = /^\/api\/plugins\/gots\/p\/([^/]+)(?=\/)/.exec(url.pathname)?.[1]
    if (pluginProfile)
      url.pathname = `/api/plugins/gots${url.pathname.slice(pluginProfile.length + 23)}`
    if (url.pathname === "/health")
      return json(res, 200, { status: "ok", platform: "mock-hermes", version: HERMES_VERSION })
    if (url.pathname === "/v1/models") {
      // Named profiles advertise their name as the model id.
      const id = profile ?? "hermes-agent"
      return json(res, 200, { object: "list", data: [{ id, object: "model", owned_by: "hermes" }] })
    }
    if (url.pathname === "/api/model/options") {
      // Named profiles report a model models.dev doesn't know, so no window is found for it.
      const configured = configuredModel(profile)
      const model = hostModel(profile)
      // Hermes's picker inventory: a skeleton row without credentials is left out of the picker.
      const providers = [
        {
          slug: "openrouter",
          name: "OpenRouter",
          is_current: true,
          authenticated: true,
          models: [
            configured,
            "anthropic/claude-opus-4.1",
            "anthropic/claude-haiku-4.5",
            "openai/gpt-5",
            "openai/gpt-5-mini",
            "google/gemini-2.5-pro",
            "google/gemini-2.5-flash",
            "x-ai/grok-4",
            "deepseek/deepseek-chat-v3.1",
          ],
        },
        {
          slug: "anthropic",
          name: "Anthropic",
          is_current: false,
          authenticated: true,
          models: ["claude-sonnet-4-5", "claude-opus-4-1"],
        },
        {
          slug: "ollama-cloud",
          name: "Ollama Cloud",
          is_current: false,
          authenticated: true,
          models: ["gpt-oss:120b", "deepseek-v3.1:671b"],
        },
        { slug: "nous", name: "Nous Portal", is_current: false, authenticated: false, models: [] },
        // A custom endpoint lists its models only once a refresh has probed it.
        {
          slug: "custom:my-router",
          name: "My Router",
          is_current: false,
          is_user_defined: true,
          authenticated: true,
          api_url: "https://router.example/v1",
          models:
            customProbed || url.searchParams.get("refresh") === "true" ? ["meta/llama-4"] : [],
        },
      ]
      if (url.searchParams.get("refresh") === "true") customProbed = true
      return json(res, 200, { model, provider: hostProvider(profile) ?? "openrouter", providers })
    }
    if (url.pathname === "/api/jobs") {
      const all = url.searchParams.get("include_disabled") === "true"
      const jobs = cronJobs(profile).filter((job) => all || !job.paused)
      return json(res, 200, { jobs: jobs.map(jobRecord) })
    }
    const oneJob = /^\/api\/jobs\/([^/]+)$/.exec(url.pathname)
    if (req.method === "GET" && oneJob) {
      const job = cronJobs(profile).find((j) => j.id === oneJob[1])
      if (!job) return json(res, 404, { error: "Job not found" })
      return json(res, 200, { job: jobRecord(job) })
    }
    // The plugin's door for an update: a browser cannot send the host's own PATCH, so a routine's
    // settings arrive here as a POST of the five fields the form holds (plugin/routines.py).
    const editJob = /^\/api\/plugins\/gots\/cron\/jobs\/([^/]+)$/.exec(url.pathname)
    if (req.method === "POST" && editJob) {
      const job = cronJobs(profile).find((j) => j.id === editJob[1])
      if (!job) return json(res, 404, { error: { message: "No such routine." } })
      const body = await readBody(req)
      const unknown = Object.keys(body).filter((key) => !["name", "prompt", "schedule", "deliver", "skills"].includes(key))
      if (unknown.length)
        return json(res, 400, { error: { message: `A routine takes exactly name, prompt, schedule, deliver, skills; not ${unknown.join(", ")}.` } })
      if (typeof body.name === "string" && !body.name.trim())
        return json(res, 400, { error: { message: "Name the routine." } })
      if (typeof body.prompt === "string" && body.prompt.length > 5000)
        return json(res, 400, { error: { message: "A prompt can be at most 5,000 characters." } })
      if (typeof body.schedule === "string" && !body.schedule.trim())
        return json(res, 400, { error: { message: "Say when the routine runs." } })
      if (typeof body.name === "string") job.name = body.name.trim()
      if (typeof body.prompt === "string") job.prompt = body.prompt
      if (typeof body.schedule === "string") {
        const expr = body.schedule.trim()
        // A five-field expression is a cron schedule; anything else counts minutes, as Hermes reads it.
        const interval = /^(?:every\s+)?(\d+)\s*m$/i.exec(expr)
        job.schedule = interval ? null : expr
        job.every = interval ? Number(interval[1]) : job.every
      }
      if (typeof body.deliver === "string") job.deliver = body.deliver
      if (Array.isArray(body.skills)) job.skills = body.skills.filter((name) => typeof name === "string")
      noteEvent("cron", undefined, profile ?? "")
      return json(res, 200, { job: jobRecord(job) })
    }
    const jobAction = /^\/api\/jobs\/([^/]+)\/(pause|resume|run)$/.exec(url.pathname)
    if (req.method === "POST" && jobAction) {
      const job = cronJobs(profile).find((j) => j.id === jobAction[1])
      if (!job) return json(res, 404, { error: "Job not found" })
      noteEvent("cron", undefined, profile ?? "")
      if (jobAction[2] === "pause") job.paused = true
      if (jobAction[2] === "resume") job.paused = false
      if (jobAction[2] === "run") {
        const run = { start: Date.now(), end: null, ok: true }
        job.runs.push(run)
        setTimeout(() => (run.end = Date.now()), 4000)
      }
      return json(res, 200, { job: jobRecord(job) })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/info") {
      return json(res, 200, {
        name: "gots",
        version: PLUGIN_VERSION,
        profile: "default",
        display_name: mockDefaultDisplayName,
        ...(BROWSER ? {} : { browser_reason: BROWSER_REASON }),
        features: [
          "cron_runs",
          ...(BROWSER ? ["browser", "browser_sessions", "browser_close"] : []),
          "routine_edit",
          // The bot's own files, read and written from its profile (`profile-files`).
          "profile_files",
          "sync_host",
          "chats",
          // A chat's pin on Hermes's own session flag, written by `POST chats/{id}/pinned` (ADR
          // 0204): the app asks for it only where this row is advertised.
          "session_pin",
          // A selection's Archive or Delete taken whole and finished here (`POST batch`, ADR 0245).
          "batch",
          "draft_text",
          "context",
          "todos",
          "projects",
          "projects_async",
          "project_agents",
          "project_repos",
          "project_usage",
          "github",
          "sessions",
          // A person's Merge from a project's board (`POST sessions/{id}/merge`).
          "session_merge",
          "runs",
          "agent_roster",
          "external_agents",
          "mcp_bridge",
          "hermes_peers",
          "peers_mesh",
          "link_sync",
          "profiles_create",
          "profiles_rename",
          "profiles_delete",
          "subagent_stop",
          "subagents_stop_all",
          "prs",
          "prs_batch",
          "plans",
          "clarify",
          "attachments",
          "media",
          "media_url",
          "openui",
          "rooms",
          // The write row rides with the read ones: this mock host can make, rename and disband a room.
          ...(ROOMS ? ["rooms_questions", "room_media", "rooms_write"] : []),
          "profile_routes",
          "pr_tool",
          "close",
          "merge_resolve",
          ...(EVENTS ? ["events"] : []),
          "push",
          "push_ntfy",
          "push_keys",
          "host_model",
          "fallbacks",
          "delegation_model",
          "delegation_page",
          ...(SKILLS ? ["skills", "skills_write", "skills_remove", "skills_view"] : []),
          "queue",
          // What a chat's last failed turn ended with, kept for a device that never watched the run
          // (plugin/failures.py, ADR 0157).
          "failed_turn_reason",
          // The queue Hermes itself keeps for a session, and the turn a restart lost under it
          // (plugin/pending.py): the card that names it and the one control that clears it.
          "pending",
          "progress_reminders",
          "model_timeout",
          "webbridge",
          "webbridge_control",
          "webbridge_view",
          // A password manager unlocked from the app, as the Desktop's Settings unlock one (vault.py).
          "vault_unlock",
          // The Dashboard's General tab, as a plugin that carries it advertises it (general.py).
          "general_page",
          // The host's other config tabs (general.py's HOST_TABS): a host whose schema carries the
          // category advertises its page, and one without draws no row.
          "terminal_page",
          "browser_page",
          "tts_page",
          // Speech-to-text is the host's stt tab now, the same page as the rest (ADR 0234).
          "stt_page",
          "vault_page",
          // The bot's API-key providers, each key as the mask the host makes of it
          // (llm_providers.py): the page is absent where this host can't list or mask them.
          "llm_providers",
          "dictation",
          ...(DICTATIONS ? ["dictations"] : []),
          "speech_model",
          "speech_probe",
          "cleanup_level",
          "stt_settings",
          "stt_keys",
          "afk",
          "afk_switch",
          "afk_prompt",
          "afk_picks",
          ...(RESEARCH
            ? [
                "research",
                "research_followup",
                "research_rewrite",
                "research_compare",
                "research_verify",
                "research_literature",
                "research_visit",
                "research_visit_points",
              ]
            : []),
          // The vault's switch rides with canvases: a mock whose record carries `vault` and whose
          // update takes it answers the row as the plugin does. (The paged data read is not
          // advertised, since this mock answers a canvas whole and would 404 the pages.)
          ...(CANVAS ? ["canvas", "canvas_vault", "canvas_mark", "canvas_builds", "canvas_versions", "canvas_transfer", "canvas_gallery", "canvas_gallery_updates"] : []),
          ...(MEETINGS ? ["meetings", "meetings_ask"] : []),
          ...(SHELF ? shelfFeatures() : []),
          ...(SEARCH ? ["search"] : []),
          ...(TAKE ? ["takes"] : []),
          "clarify_answers",
          ...(MCPS
            ? [
                "mcps",
                "mcps_write",
                "mcps_remove",
                "mcps_catalogue",
                "mcps_add",
                "mcps_access",
                "mcps_config",
                "mcps_tools",
              ]
            : []),
        ],
        clarify: true,
        hooks: true,
        openui: { version: OPENUI_VERSION },
        research: {
          ready: true,
          reason: null,
          writers: { model: RESEARCH_WRITERS, provider: RESEARCH_WRITERS },
        },
        dictation: dictationAnswer(),
      })
    }
    if (
      PLUGIN &&
      RESEARCH &&
      !profile &&
      (await handleResearch(req, res, url.pathname, { json, readBody, noteEvent }))
    )
      return
    if (
      PLUGIN &&
      CANVAS &&
      !profile &&
      (await handleCanvas(
        req,
        res,
        url.pathname,
        {
          json,
          readBody,
          noteEvent,
          // The MCP servers an import's declared tools are met by, as `GET mcp` names them.
          mcpServers: () => (MCPS ? MCP_SERVERS.map((server) => server.name) : []),
          // What a canvas's free `sessions` read answers: the mock's own chats, newest first, as the
          // host projects them — an id, a title and the clock they changed at. A room, a project
          // session and a canvas's chat are their own screens' rows, so they are not chats here.
          sessions: () =>
            [...pluginChats.entries()]
              .filter(([, { value }]) => !value.room && !value.projectId && !value.canvasId)
              .map(([id, { value }]) => ({ id, title: value.title ?? "", at: value.updatedAt ?? 0 }))
              .sort((one, two) => two.at - one.at),
          openChat: ({ chatId, sessionId, profileId, title, canvasId, opener, at }) => {
            const key = pluginProfile ?? ""
            if (!pluginChatLists.has(key)) pluginChatLists.set(key, key ? new Map() : pluginChats)
            ;(pluginChatLists.get(key) ?? pluginChats).set(chatId, {
              at,
              value: {
                id: chatId,
                profileId,
                title,
                hermesSessionId: sessionId,
                createdAt: at,
                // Past createdAt, as the plugin writes it, so the daily cleanup doesn't read a
                // thread whose first message is still waiting as one nothing happened in.
                updatedAt: at + 1,
                changedAt: at,
                titleEdited: true,
                canvasId,
                ...(opener ? { opener: oneLine(opener, MAX_OPENER), openerAt: at } : {}),
              },
            })
            noteEvent("chats", chatId, key)
          },
        },
        CANVASES,
      ))
    )
      return
    if (
      PLUGIN &&
      ROOMS &&
      !profile &&
      (await handleRooms(req, res, url.pathname, { json, readBody, readRaw, noteEvent }, ROOM_STORE))
    )
      return
    if (
      PLUGIN &&
      MEETINGS &&
      !profile &&
      (await handleMeetings(req, res, url.pathname, { json, readBody, noteEvent }))
    )
      return
    if (
      PLUGIN &&
      SHELF &&
      !profile &&
      (await handleShelf(req, res, url.pathname, { json, readBody, readRaw, noteEvent }))
    )
      return
    if (
      PLUGIN &&
      SEARCH &&
      !profile &&
      handleSearch(req, res, url, {
        json,
        transcripts,
        titles: chatTitles,
        shelf: SHELF ? readItems() : [],
      })
    )
      return
    if (PLUGIN && TAKE && !profile && handleTake(req, res, url.pathname, { json })) return
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/agents") {
      if (req.method === "GET") {
        const extRows = [...mockExternalAgents.values()]
          .filter((a) => a.enabled)
          .map((a) => ({ id: a.id, name: a.name, kind: "external", transport: a.kind }))
        return json(res, 200, {
          object: "gots.agent_roster",
          agents: [
            { id: "mac-mini/reviewer", name: "Reviewer", kind: "peer", host: "mini.ts.net" },
            { id: "researcher", name: "Researcher", kind: "a2a", host: "research.local" },
            ...extRows,
          ],
        })
      }
      return json(res, 405, { error: { message: "That method isn't routed." } })
    }
    if (PLUGIN && url.pathname === "/api/plugins/gots/profiles" && req.method === "POST") {
      const body = await readBody(req)
      const name = String(body.name || "").trim().toLowerCase()
      if (!name || name === "default" || !/^[a-z0-9][a-z0-9_-]*$/.test(name)) {
        return json(res, 400, { error: { message: `Invalid profile name '${name}'.` } })
      }
      return json(res, 201, {
        object: "gots.profile",
        name,
        display_name: "",
        path: `/mock/.hermes/profiles/${name}`,
        linked: false,
        bot_id: null,
        base_url: `http://${req.headers.host}/p/${name}`,
        api_key: API_KEY || "mock-key",
        warnings: [],
      })
    }
    if (PLUGIN && url.pathname === "/api/plugins/gots/profiles/rename" && req.method === "POST") {
      const body = await readBody(req)
      const oldName = String(body.name || profile || "default").trim().toLowerCase()
      const rawNew = String(body.new_name || "").trim()
      if (!rawNew) return json(res, 400, { error: { message: "New name cannot be empty." } })
      if (oldName === "default") {
        mockDefaultDisplayName = rawNew
        return json(res, 200, {
          object: "gots.profile",
          name: "default",
          display_name: rawNew,
          renamed_from: "default",
          path: "/mock/.hermes",
          bot_id: null,
        })
      }
      const next = rawNew.toLowerCase()
      if (next === "default" || !/^[a-z0-9][a-z0-9_-]*$/.test(next)) {
        return json(res, 400, { error: { message: `Invalid profile name '${rawNew}'.` } })
      }
      return json(res, 200, {
        object: "gots.profile",
        name: next,
        display_name: "",
        renamed_from: oldName,
        path: `/mock/.hermes/profiles/${next}`,
        bot_id: null,
        base_url: `http://${req.headers.host}/p/${next}`,
      })
    }
    const profileDel = url.pathname.match(/^\/api\/plugins\/gots\/profiles\/([^/]+)$/)
    if (PLUGIN && profileDel && req.method === "DELETE") {
      const name = decodeURIComponent(profileDel[1]).trim().toLowerCase()
      if (name === "default") {
        return json(res, 400, { error: { message: "Cannot delete the default profile (~/.hermes)." } })
      }
      return json(res, 200, {
        object: "gots.profile.deleted",
        name,
        deleted: true,
        settlement_pending: false,
      })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/peers/mesh" && req.method === "POST") {
      const body = await readBody(req)
      const peers = Array.isArray(body.peers) ? body.peers : []
      for (const peer of peers) {
        const name = String(peer.name || "").trim().toLowerCase()
        if (!name) continue
        if (body.connect) upsertMockPeer(peer)
        else mockHermesPeers.delete(name)
      }
      return json(res, 202, {
        object: "gots.hermes_peers.mesh",
        connect: Boolean(body.connect),
        peers: peers.length,
      })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/link/sync" && req.method === "POST") {
      return json(res, 202, { object: "gots.link.sync", queued: true })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/peers") {
      if (req.method === "GET") {
        return json(res, 200, {
          object: "gots.hermes_peers",
          peers: [...mockHermesPeers.values()].sort((a, b) => a.name.localeCompare(b.name)),
        })
      }
      if (req.method === "POST") {
        const body = await readBody(req)
        if (!String(body.name || "").trim()) {
          return json(res, 400, { error: { message: "Peer name is required." } })
        }
        return json(res, 200, { object: "gots.hermes_peer", peer: upsertMockPeer(body) })
      }
      return json(res, 405, { error: { message: "That method isn't routed." } })
    }
    const hermesPeerDel = url.pathname.match(/^\/api\/plugins\/gots\/peers\/([^/]+)$/)
    if (PLUGIN && !profile && hermesPeerDel && req.method === "DELETE") {
      const name = decodeURIComponent(hermesPeerDel[1])
      if (!mockHermesPeers.delete(name)) {
        return json(res, 404, { error: { message: `No Hermes peer named '${name}'.` } })
      }
      return json(res, 200, { object: "gots.hermes_peer.deleted", name })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/external-agents") {
      if (req.method === "GET") {
        return json(res, 200, {
          object: "gots.external_agents",
          agents: [...mockExternalAgents.values()].sort((a, b) => a.name.localeCompare(b.name)),
        })
      }
      if (req.method === "POST") {
        const body = await readBody(req)
        const id = String(body.id || "").trim().toLowerCase()
        if (!id) return json(res, 400, { error: { message: "Agent id is required." } })
        const saved = {
          id,
          name: String(body.name || id),
          kind: String(body.kind || "anthropic"),
          url: String(body.url || ""),
          mcp_tool: String(body.mcp_tool || ""),
          model: String(body.model || ""),
          api_key_env: String(body.api_key_env || ""),
          description: String(body.description || ""),
          timeout: Number(body.timeout || 60),
          enabled: body.enabled !== false,
          updated_at: Date.now(),
        }
        mockExternalAgents.set(id, saved)
        return json(res, 200, { object: "gots.external_agent", agent: saved })
      }
      return json(res, 405, { error: { message: "That method isn't routed." } })
    }
    const extAgentDel = url.pathname.match(/^\/api\/plugins\/gots\/external-agents\/([^/]+)$/)
    if (PLUGIN && !profile && extAgentDel && req.method === "DELETE") {
      const id = decodeURIComponent(extAgentDel[1])
      if (!mockExternalAgents.delete(id)) {
        return json(res, 404, { error: { message: `No external agent named '${id}'.` } })
      }
      return json(res, 200, { object: "gots.external_agent.deleted", id })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/peers/mcp/tokens") {
      if (req.method === "GET") {
        return json(res, 200, {
          object: "gots.mcp_bridge.peers",
          peers: [...mockMcpBridgePeers.values()].sort((a, b) => a.name.localeCompare(b.name)),
        })
      }
      if (req.method === "POST") {
        const body = await readBody(req)
        const id = String(body.id || "peer").trim().toLowerCase()
        const peer = { id, name: String(body.name || id), created_at: Date.now() }
        mockMcpBridgePeers.set(id, peer)
        return json(res, 200, {
          object: "gots.mcp_bridge.peer",
          ...peer,
          token: `${id}:${"a".repeat(64)}`,
        })
      }
      return json(res, 405, { error: { message: "That method isn't routed." } })
    }
    const mcpPeerDel = url.pathname.match(/^\/api\/plugins\/gots\/peers\/mcp\/tokens\/([^/]+)$/)
    if (PLUGIN && !profile && mcpPeerDel && req.method === "DELETE") {
      const id = decodeURIComponent(mcpPeerDel[1])
      if (!mockMcpBridgePeers.delete(id)) {
        return json(res, 404, { error: { message: `No inbound MCP peer named '${id}'.` } })
      }
      return json(res, 200, { object: "gots.mcp_bridge.peer.revoked", id })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/peers/mcp" && req.method === "POST") {
      const body = await readBody(req)
      if (body.method === "notifications/initialized") {
        res.writeHead(202)
        return res.end()
      }
      if (body.method === "initialize") {
        return json(res, 200, {
          jsonrpc: "2.0",
          id: body.id ?? 1,
          result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "gots", version: PLUGIN_VERSION } },
        })
      }
      return json(res, 200, { jsonrpc: "2.0", id: body.id ?? 1, result: { tools: [] } })
    }
    if (PLUGIN && SKILLS && !profile && url.pathname === "/api/plugins/gots/skills") {
      if (req.method === "GET") return json(res, 200, { object: "list", data: skillRows() })
      return json(res, 405, { error: { message: "That method isn't routed." } })
    }
    const skillEnabled = url.pathname.match(/^\/api\/plugins\/gots\/skills\/([^/]+)\/enabled$/)
    if (PLUGIN && SKILLS && !profile && skillEnabled && req.method === "POST") {
      const name = decodeURIComponent(skillEnabled[1])
      const row = skillRows().find((one) => one.name === name)
      if (!row)
        return json(res, 400, { error: { message: `Skill '${name}' isn't on this bot.` } })
      const { enabled } = await readBody(req)
      if (typeof enabled !== "boolean")
        return json(res, 400, {
          error: { message: 'Body must be {"enabled": true} or {"enabled": false}' },
        })
      if (row.switchable === false)
        return json(res, 400, { error: { message: skillEssential(name) } })
      skillSwitched.set(name, enabled)
      return json(res, 200, {
        object: "skill",
        data: skillRows().find((one) => one.name === name),
      })
    }
    const skillView = url.pathname.match(/^\/api\/plugins\/gots\/skills\/([^/]+)$/)
    if (PLUGIN && SKILLS && !profile && skillView && req.method === "GET") {
      const name = decodeURIComponent(skillView[1])
      const row = skillRows().find((one) => one.name === name)
      if (!row) return json(res, 404, { error: { message: `Skill '${name}' isn't on this bot.` } })
      return json(res, 200, {
        object: "skill",
        data: {
          ...row,
          content: skillContent(row),
          linkedFiles: SKILL_LINKED[name] ?? null,
          ...(SKILL_READINESS[name] ?? {}),
        },
      })
    }
    const skillFile = url.pathname.match(/^\/api\/plugins\/gots\/skills\/([^/]+)\/file$/)
    if (PLUGIN && SKILLS && !profile && skillFile && req.method === "GET") {
      const name = decodeURIComponent(skillFile[1])
      const path = url.searchParams.get("path") ?? ""
      if (!path) return json(res, 400, { error: { message: "Missing path" } })
      const row = skillRows().find((one) => one.name === name)
      if (!row) return json(res, 404, { error: { message: `Skill '${name}' isn't on this bot.` } })
      if (path.startsWith("/") || path.split("/").includes(".."))
        return json(res, 400, { error: { message: `'${path}' is not a path inside the skill.` } })
      if (!(path in SKILL_FILES))
        return json(res, 404, {
          error: { message: `Skill '${name}' has no file '${path}'.` },
        })
      return json(res, 200, { object: "skill.file", data: { name, path, content: SKILL_FILES[path] } })
    }
    if (PLUGIN && SKILLS && !profile && skillView && req.method === "DELETE") {
      const name = decodeURIComponent(skillView[1])
      const row = skillRows().find((one) => one.name === name)
      if (!row) return json(res, 404, { error: { message: `Skill '${name}' isn't on this bot.` } })
      const refusal = skillRemovalRefusal(row)
      if (refusal) return json(res, 400, { error: { message: refusal } })
      skillRemoved.add(name)
      return json(res, 200, { object: "list", data: skillRows() })
    }
    // The Bot's MCP servers for a screen of its own. The `/p/<profile>` copy lands here too, since
    // the plugin's prefix carries the profile and is stripped just above.
    if (PLUGIN && MCPS && !profile && url.pathname === "/api/plugins/gots/mcp") {
      return json(res, 200, { object: { servers: mcpRows() } })
    }
    // Hermes's Catalogue for that same screen's Add action: every entry Hermes offers, each marked
    // with whether this bot already has it. A read only — nothing is added by it, and no value an
    // entry declares is answered.
    if (PLUGIN && MCPS && !profile && url.pathname === "/api/plugins/gots/mcp/catalogue") {
      return json(res, 200, { object: { entries: mcpCatalogue() } })
    }
    // One of those entries with the values it declares, for the form its pick opens: what each is
    // called, whether it is required and secret, the default it pins and — for a value this bot
    // already holds — that it is set, never the value. An entry the Catalogue has no such name for
    // answers the plugin's own refusal.
    const mcpEntry = url.pathname.match(/^\/api\/plugins\/gots\/mcp\/catalogue\/([^/]+)$/)
    if (PLUGIN && MCPS && !profile && mcpEntry && req.method === "GET") {
      const entry = mcpCatalogueEntry(decodeURIComponent(mcpEntry[1]))
      if (!entry)
        return json(res, 400, {
          error: {
            message: `Hermes's Catalogue has no entry named '${decodeURIComponent(mcpEntry[1])}'.`,
          },
        })
      return json(res, 200, { object: { entry } })
    }
    // Adding a Catalogue entry to this bot, the way the plugin's own add does it: the values the
    // entry declares land in its environment, the server joins its config, and the answer is what
    // the bot has now, so the app's list is the mock's own and not the row it guessed at.
    if (
      PLUGIN &&
      MCPS &&
      !profile &&
      url.pathname === "/api/plugins/gots/mcp/install" &&
      req.method === "POST"
    ) {
      const { name, values } = await readBody(req)
      if (typeof name !== "string" || !name) {
        return json(res, 400, { error: { message: 'Body must be {"name": "<entry>"}.' } })
      }
      return mcpInstall(res, name, values && typeof values === "object" ? values : {})
    }
    // Starting Server access for one of them, the way the plugin's own start does: a flow is minted
    // whose redirect is the site's own page for that server, built on the site the app names — and a
    // second tap answers the same URL instead of invalidating the one a browser is already showing. A
    // server that doesn't use access, or isn't there, answers the plugin's own refusal, and so does a
    // start from an app that names no site at all.
    const mcpAccess = url.pathname.match(/^\/api\/plugins\/gots\/mcp\/([^/]+)\/access$/)
    if (PLUGIN && MCPS && !profile && mcpAccess && req.method === "POST") {
      const name = decodeURIComponent(mcpAccess[1])
      const server = mcpRows().find((row) => row.name === name)
      if (!server) {
        return json(res, 400, { error: { message: `No MCP server named '${name}' on this bot.` } })
      }
      if (!server.access) {
        return json(res, 400, { error: { message: `${name} doesn't use Server access.` } })
      }
      const held = mcpAccessFlows.get(name)
      if (held)
        return json(res, 200, {
          object: { access: { name, url: held.url, expires: held.expires } },
        })
      const { site } = await readBody(req)
      const origin = mcpSite(site)
      if (!origin) {
        return json(res, 400, {
          error: {
            message: "Server access needs a site to come back to: link this bot, or send the app's address.",
          },
        })
      }
      const flow = {
        url: `https://${name}.example/authorize?state=st-${name}`,
        state: `st-${name}`,
        redirect: `${origin}/mcp/callback/${encodeURIComponent(name)}`,
        expires: 300,
      }
      mcpAccessFlows.set(name, flow)
      return json(res, 200, {
        object: { access: { name, url: flow.url, expires: flow.expires } },
      })
    }
    // The address a browser ended on, handed back by the site's page that received the provider's
    // redirect: it must be that flow's own page — the same scheme, host, port and path — and carry
    // the flow's own state, and one delivery grants the server, after which its row reads on. An
    // address with no flow behind it, or one that isn't the page, is refused with the plugin's own
    // sentence.
    const mcpCallback = url.pathname.match(
      /^\/api\/plugins\/gots\/mcp\/([^/]+)\/access\/callback$/,
    )
    if (PLUGIN && MCPS && !profile && mcpCallback && req.method === "POST") {
      const name = decodeURIComponent(mcpCallback[1])
      const { url: endedOn } = await readBody(req)
      const flow = mcpAccessFlows.get(name)
      if (!flow) {
        return json(res, 400, {
          error: {
            message: `No Server access is running for ${name}. Start it again from its row.`,
          },
        })
      }
      let found = null
      try {
        found = new URL(String(endedOn ?? ""))
      } catch {
        found = null
      }
      const page = new URL(flow.redirect)
      if (
        !found ||
        found.protocol !== page.protocol ||
        found.hostname !== page.hostname ||
        found.port !== page.port ||
        found.pathname.replace(/\/$/, "") !== page.pathname.replace(/\/$/, "")
      ) {
        return json(res, 400, {
          error: { message: "That address isn't the one this Server access ends on." },
        })
      }
      if (found.searchParams.get("state") !== flow.state) {
        return json(res, 400, { error: { message: "OAuth callback state mismatch" } })
      }
      mcpAccessFlows.delete(name)
      mcpGranted.add(name)
      return json(res, 200, { object: { access: { name, delivered: true } } })
    }
    // Flipping one of those servers on or off. The write lands on the row the app renders back, and
    // the mock's own list follows it so a later read agrees. A server a Hermes plugin provides can't
    // be changed and answers the plugin's own refusal; the state a toggle lands in is the flag.
    const mcpEnabled = url.pathname.match(/^\/api\/plugins\/gots\/mcp\/([^/]+)\/enabled$/)
    if (PLUGIN && MCPS && !profile && mcpEnabled && req.method === "POST") {
      const name = decodeURIComponent(mcpEnabled[1])
      const { enabled } = await readBody(req)
      if (typeof enabled !== "boolean")
        return json(res, 400, {
          error: { message: 'Body must be {"enabled": true} or {"enabled": false}' },
        })
      const server = mcpWritableServer(res, name)
      if (!server) return
      server.state = enabled ? "on" : "off"
      server.enabled = enabled
      server.reason = null
      return json(res, 200, { object: { server } })
    }
    // Taking one away, the way the plugin's own DELETE does: the server goes and the answer is what
    // the bot has left, so the app's list is the mock's own and not the row it guessed was gone. A
    // server a Hermes plugin provides, or one that isn't there, answers the plugin's own refusal.
    const mcpRemove = url.pathname.match(/^\/api\/plugins\/gots\/mcp\/([^/]+)$/)
    if (PLUGIN && MCPS && !profile && mcpRemove && req.method === "DELETE") {
      const name = decodeURIComponent(mcpRemove[1])
      const server = mcpWritableServer(res, name)
      if (!server) return
      mcpRemoved.add(name)
      return json(res, 200, { object: { servers: mcpRows() } })
    }
    // One server's own block, as its Config tab reads it: the transport, its fields and the
    // environment names it declares with the prompt each one's entry writes — never a value, only
    // whether the bot holds one. A server a Hermes plugin provides is read like any other and says
    // it isn't editable, which is what the screen draws from.
    const mcpDetail = url.pathname.match(/^\/api\/plugins\/gots\/mcp\/([^/]+)$/)
    if (PLUGIN && MCPS && !profile && mcpDetail && req.method === "GET") {
      const name = decodeURIComponent(mcpDetail[1])
      const server = mcpServerRow(res, name)
      if (!server) return
      return json(res, 200, { object: { server: mcpDetailOf(name, server) } })
    }
    // Saving that block, the way the plugin's own save does: one write of the whole block, its
    // values into the bot's environment, and the answer is what the bot has now. A server a Hermes
    // plugin provides, an http block with no address and a stdio one with no command each answer
    // with their own sentence and change nothing.
    const mcpConfigWrite = url.pathname.match(/^\/api\/plugins\/gots\/mcp\/([^/]+)\/config$/)
    if (PLUGIN && MCPS && !profile && mcpConfigWrite && req.method === "POST") {
      const name = decodeURIComponent(mcpConfigWrite[1])
      const server = mcpWritableServer(res, name)
      if (!server) return
      const body = await readBody(req)
      const refused = mcpBlockRefusal(res, body)
      if (refused) return
      const block = mcpBlocks.get(name) ?? { args: [], values: [] }
      const values = body.values && typeof body.values === "object" ? body.values : {}
      for (const [key, value] of Object.entries(values)) {
        if (String(value).trim()) mcpEnv.set(key, String(value))
      }
      mcpBlocks.set(name, {
        ...mcpBlockOf(body),
        values: [
          ...(block.values ?? []),
          ...Object.keys(values)
            .filter((key) => !(block.values ?? []).some((value) => value.name === key))
            .map((key) => ({ name: key })),
        ],
      })
      return json(res, 200, { object: { servers: mcpRows(), server: mcpDetailOf(name, server) } })
    }
    // A server the Catalogue doesn't offer, written the way an add from the Catalogue is: Hermes's
    // own create contract, with its own refusals for a name it won't take, one the bot already has
    // and a block its validator won't accept.
    if (
      PLUGIN &&
      MCPS &&
      !profile &&
      url.pathname === "/api/plugins/gots/mcp/custom" &&
      req.method === "POST"
    ) {
      const body = await readBody(req)
      const name = String(body.name ?? "").trim()
      if (!name) return json(res, 400, { error: { message: "A server needs a name." } })
      if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) {
        return json(res, 400, {
          error: {
            message: `'${name}' isn't a name Hermes takes: lowercase letters, digits and dashes.`,
          },
        })
      }
      if (mcpRows().some((row) => row.name === name)) {
        return json(res, 400, {
          error: { message: `A server named '${name}' is already on this bot.` },
        })
      }
      const refused = mcpBlockRefusal(res, body)
      if (refused) return
      const values = body.values && typeof body.values === "object" ? body.values : {}
      for (const [key, value] of Object.entries(values)) {
        if (String(value).trim()) mcpEnv.set(key, String(value))
      }
      mcpAdded.set(name, {
        name,
        state: "on",
        enabled: true,
        source: "config",
        reason: null,
        access: body.auth === "oauth",
      })
      mcpBlocks.set(name, {
        ...mcpBlockOf(body),
        values: Object.keys(values).map((key) => ({ name: key })),
      })
      return json(res, 200, {
        object: { servers: mcpRows(), server: mcpDetailOf(name, mcpAdded.get(name)) },
      })
    }
    // One server's tools: Hermes's schema cache on a GET (a read that connects nothing), and the
    // probe on a POST — a connect, a list and a disconnect, which is why only a tap asks for it.
    const mcpTools = url.pathname.match(/^\/api\/plugins\/gots\/mcp\/([^/]+)\/tools$/)
    if (PLUGIN && MCPS && !profile && mcpTools && (req.method === "GET" || req.method === "POST")) {
      const name = decodeURIComponent(mcpTools[1])
      if (!mcpServerRow(res, name)) return
      return json(res, 200, {
        object: {
          tools: { cached: req.method === "GET", items: mcpToolList(name) },
        },
      })
    }
    // Web Push: the mock keeps subscriptions but sends nothing.
    if (
      PLUGIN &&
      !profile &&
      req.method === "POST" &&
      url.pathname === "/api/plugins/gots/push"
    ) {
      const { subscription, device, vapid_key, subject, categories } = await readBody(req)
      if (
        !subscription?.endpoint ||
        !subscription.keys?.p256dh ||
        !device ||
        !vapid_key ||
        !subject
      ) {
        return json(res, 400, { error: { message: "Missing subscription fields." } })
      }
      pushSubscriptions.set(subscription.endpoint, { device, categories })
      return json(res, 200, { object: "gots.push", subscribed: true })
    }
    // An approval answered from the tray's own button, as the plugin answers one (plugin/answers.py):
    // the token in the path is the whole credential and nothing else is asked for, a press settles
    // the run that minted it, and the same button pressed twice is 410. A token this mock never
    // minted is 404 — a link preview that fetched it spent nothing. Nothing here expires one: the
    // plugin's tokens live as long as the push that carried them, which the mock never sends.
    const answer = /^\/api\/plugins\/gots\/push\/answer\/([^/]+)$/.exec(url.pathname)
    if (PLUGIN && !profile && req.method === "POST" && answer) {
      const held = pushAnswers.get(decodeURIComponent(answer[1]))
      if (!held) return json(res, 404, { error: { message: "That button isn't one this bot sent." } })
      if (held.spent) {
        return json(res, 410, { error: { message: "That button has already been answered." } })
      }
      held.spent = true
      // Spent either way, as the plugin spends it: a press whose approval is no longer waiting
      // answered nothing, and a second press of the same button is told it was answered.
      const resolve = pendingApprovals.get(held.runId)
      if (!resolve) {
        return json(res, 409, { error: { message: "That approval isn't waiting any more." } })
      }
      resolve(held.choice)
      return json(res, 200, {
        object: "gots.push.answer",
        answered: true,
        choice: held.choice,
      })
    }
    const replyRoute = /^\/api\/plugins\/gots\/push\/reply\/([^/]+)$/.exec(url.pathname)
    if (PLUGIN && !profile && req.method === "POST" && replyRoute) {
      const { text } = await readBody(req)
      // Read before the link is spent, as the plugin reads it.
      if (typeof text !== "string" || !text.trim())
        return json(res, 400, { error: { message: "A reply needs some words." } })
      const held = pushReplies.get(decodeURIComponent(replyRoute[1]))
      if (!held) return json(res, 404, { error: { message: "That reply isn't one this bot sent." } })
      if (held.spent)
        return json(res, 410, { error: { message: "That reply has already been sent." } })
      held.spent = true
      // A turn the plugin builds itself, queued as the user sending again (`outbox.add(resumed)`).
      const queue = queueOf(held.sessionId)
      queue.url ??= req.url
      const reply = {
        id: `q_${randomUUID().replace(/-/g, "").slice(0, 20)}`,
        text,
        attachments: [],
        created_at: Date.now(),
        body: { input: [{ role: "user", content: text }], session_id: held.sessionId },
      }
      queue.resumedAt = Date.now()
      queue.items.push(reply)
      noteEvent("session", held.sessionId)
      setTimeout(() => pumpQueue(held.sessionId), 50)
      return json(res, 200, {
        object: "gots.push.reply",
        queued: true,
        item: reply.id,
      })
    }
    // ntfy: the mock keeps the bot's topic and stands in for Hermes's own NTFY_SERVER_URL and
    // NTFY_TOKEN, and publishes nothing (plugin/ntfy.py).
    if (PLUGIN && !profile && url.pathname.startsWith("/api/plugins/gots/push/ntfy")) {
      const held = ntfyTarget ?? { devices: [] }
      const shown = (phone) => ({
        object: "gots.push_ntfy",
        configured: Boolean(held.topic && ntfyEnv.NTFY_TOKEN),
        server: (ntfyEnv.NTFY_SERVER_URL || "https://ntfy.sh").replace(/\/+$/, ""),
        server_set: Boolean(ntfyEnv.NTFY_SERVER_URL),
        topic: held.topic ?? null,
        token_set: Boolean(ntfyEnv.NTFY_TOKEN),
        categories: held.categories ?? null,
        devices: held.devices.length,
        joined: Boolean(phone && held.devices.includes(phone)),
      })
      if (req.method === "GET") return json(res, 200, shown(url.searchParams.get("device")))
      const body = await readBody(req)
      if (url.pathname.endsWith("/remove")) {
        if (!body.device) ntfyTarget = undefined
        else if (ntfyTarget)
          ntfyTarget = { ...held, devices: held.devices.filter((d) => d !== body.device) }
        return json(res, 200, shown())
      }
      const refuse = (message) => json(res, 400, { error: { message } })
      const next = { ...held }
      if (body.topic !== undefined) {
        if (!/^[-_A-Za-z0-9]{1,64}$/.test(String(body.topic))) return refuse("Not an ntfy topic.")
        next.topic = body.topic
      }
      if (body.server !== undefined && body.server !== "") {
        const server = String(body.server).replace(/\/+$/, "")
        if (!/^https?:\/\/[^/?#@]+/.test(server)) return refuse("Not an ntfy server address.")
      }
      if (body.device && !(next.topic && (body.token || ntfyEnv.NTFY_TOKEN)))
        return refuse("Set this bot's ntfy topic and Hermes's ntfy token first.")
      if (body.server !== undefined) ntfyEnv.NTFY_SERVER_URL = String(body.server).replace(/\/+$/, "")
      if (body.token != null) ntfyEnv.NTFY_TOKEN = body.token
      if (body.categories) next.categories = body.categories
      if (body.device) next.devices = [...next.devices.filter((d) => d !== body.device), body.device]
      ntfyTarget = next
      return json(res, 200, shown(body.device))
    }
    if (
      PLUGIN &&
      !profile &&
      req.method === "POST" &&
      url.pathname === "/api/plugins/gots/push/mute"
    ) {
      const { muted, bot } = await readBody(req)
      if (typeof muted !== "boolean") return json(res, 400, { error: { message: "Missing muted" } })
      if (bot !== undefined && bot !== null && !/^[a-z0-9-]{1,32}$/.test(String(bot))) {
        return json(res, 400, { error: { message: "Not a bot" } })
      }
      return json(res, 200, { object: "gots.push.mute", muted })
    }
    if (
      PLUGIN &&
      !profile &&
      req.method === "POST" &&
      url.pathname === "/api/plugins/gots/push/key"
    ) {
      // A phone's notice key (`plugin/device_keys.py`): kept by device, answered by its id.
      const { device, key } = await readBody(req)
      if (typeof device !== "string" || !/^[A-Za-z0-9._-]{1,128}$/.test(device))
        return json(res, 400, { error: { message: "Not a device" } })
      if (typeof key !== "string" || !key) return json(res, 400, { error: { message: "Not a key" } })
      noticeKeys.set(device, key)
      const keyId = createHash("sha256")
        .update(Buffer.from(key.replace(/-/g, "+").replace(/_/g, "/"), "base64"))
        .digest("hex")
      return json(res, 200, { object: "gots.push.key", key_id: keyId })
    }
    if (
      PLUGIN &&
      !profile &&
      req.method === "POST" &&
      url.pathname === "/api/plugins/gots/push/key/remove"
    ) {
      const { device } = await readBody(req)
      noticeKeys.delete(device)
      return json(res, 200, { object: "gots.push.key", removed: true })
    }
    if (
      PLUGIN &&
      !profile &&
      req.method === "POST" &&
      url.pathname === "/api/plugins/gots/push/remove"
    ) {
      const { endpoint } = await readBody(req)
      pushSubscriptions.delete(endpoint)
      return json(res, 200, { object: "gots.push", subscribed: false })
    }
    if (
      PLUGIN &&
      !profile &&
      req.method === "POST" &&
      url.pathname === "/api/plugins/gots/media/url"
    ) {
      // The signature the app draws from: one path, this profile and a moment a few minutes out.
      // Nothing is read into the app here — an <img> or a <video> reads the URL itself.
      const { path } = await readBody(req)
      if (!path || /missing/i.test(String(path)))
        return json(res, 404, { error: { message: "No such file." } })
      const type = mockMediaType(path)
      const media = new URL(url.pathname.replace(/\/url$/, ""), `http://${req.headers.host}`)
      media.searchParams.set("path", path)
      media.searchParams.set("token", "mock-token")
      return json(res, 200, {
        object: "gots.media_url",
        path,
        url: media.toString(),
        expires: Math.floor(Date.now() / 1000) + 600,
        type,
        size: mockMediaBody(type).length,
      })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/media") {
      const path = url.searchParams.get("path") ?? ""
      // A signed URL carries its own proof, which is what lets an element read the file; a request
      // with neither it nor the key is refused, as the plugin's route refuses one.
      if (!url.searchParams.get("token") && !req.headers.authorization)
        return json(res, 401, { error: { message: "Unauthorized" } })
      if (!path || /missing/i.test(path))
        return json(res, 404, { error: { message: "No such file." } })
      const type = mockMediaType(path)
      const headers = { "Content-Type": type, "Accept-Ranges": "bytes", ...cors }
      // What a browser shows comes in place; everything else is handed over as a download named as
      // the file, the way the plugin's route answers.
      if (!mockMediaInline(type))
        headers["Content-Disposition"] = `attachment; filename="${basename(path)}"`
      // A file this mock was handed — a clip or a recording the app uploaded — is served as it is,
      // so the browser plays the bytes it was given rather than a stand-in.
      const held = heldMedia(path)
      const body = held ?? mockMediaBody(type)
      const span = mockRange(req.headers.range, body.length)
      if (span) {
        headers["Content-Range"] = `bytes ${span[0]}-${span[1]}/${body.length}`
        headers["Content-Length"] = String(span[1] - span[0] + 1)
        res.writeHead(206, headers)
        return res.end(body.subarray(span[0], span[1] + 1))
      }
      res.writeHead(200, headers)
      return res.end(body)
    }
    if (PLUGIN && EVENTS && !profile && url.pathname === "/api/plugins/gots/events") {
      const since = url.searchParams.get("since")
      return streamEvents(req, res, pluginProfile ?? "", since === null ? undefined : Number(since))
    }
    // The bot's browser (plugin/browser.py's routes): one page, one holder, and a frame to draw.
    // The frame is a still of a page — its form in the lower half, so a tap there answers a field
    // the way the pump's own does; an input is answered with who holds the browser, and a click with
    // the field it landed in.
    if (PLUGIN && !profile && url.pathname.startsWith("/api/plugins/gots/browser")) {
      const route = url.pathname.slice("/api/plugins/gots/browser".length) || "/"
      const state = (holder) => ({
        object: "gots.browser",
        alive: true,
        url: "https://example.com/",
        title: "Example Domain",
        viewport: { w: 1280, h: 720 },
        control: holder,
        frame_url: `${url.origin}/api/plugins/gots/browser/frame?token=mock`,
      })
      if (route === "/frame" && req.method === "GET") {
        res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store" })
        return res.end(BROWSER_FRAME)
      }
      if (route === "/control" && req.method === "POST") {
        const body = await readBody(req)
        browserHolder = body?.control === "human" ? "human" : "bot"
        return json(res, 200, { object: "gots.browser.control", control: browserHolder })
      }
      if (route === "/input" && req.method === "POST") {
        const body = await readBody(req)
        const action = body?.action
        const tap = action?.type === "click" && Number(action.y) > 0.5
        return json(res, 200, {
          object: "gots.browser.input",
          type: action?.type ?? null,
          control: browserHolder,
          focus: tap ? { label: "Email", multiline: false } : null,
        })
      }
      if (route === "/open" && req.method === "POST") return json(res, 200, state(browserHolder))
      // The sessions the bot's host remembers (`browser/sessions`): two, so a tab of rows and a row
      // that opens the page can both be seen.
      if (route === "/sessions" && req.method === "GET")
        return json(res, 200, {
          object: "gots.browser.sessions",
          sessions: [
            // A bot that browses in the user's Chrome lists that session too, opened there.
            ...(webbridgeOf(pluginProfile ?? "").mode !== "builtin"
              ? [
                  {
                    id: "webbridge:task-3",
                    at: new Date(Date.now() - 2 * 60_000).toISOString(),
                    url: "https://shop.example.com/cart",
                    title: "",
                    browser: "webbridge",
                  },
                ]
              : []),
            ...browserSessions,
          ],
        })
      // Closing a tab: the record forgets the row, and answers whether a page was still open for it.
      if (route === "/sessions/close" && req.method === "POST") {
        const body = await readBody(req)
        const id = body?.id
        const where = browserSessions.findIndex((one) => one.id === id)
        if (where < 0) return json(res, 404, { error: { message: "That tab isn't in the list." } })
        browserSessions.splice(where, 1)
        return json(res, 200, { object: "gots.browser.session.close", id, closed: true })
      }
      if (route === "/" && req.method === "GET") return json(res, 200, state(browserHolder))
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/cron/runs") {
      const perJob = Math.max(1, Math.min(Number(url.searchParams.get("per_job") ?? 24) || 24, 200))
      const jobs = Object.fromEntries(
        cronJobs().map((job) => [
          job.id,
          job.runs
            .slice(-perJob)
            .reverse()
            .map((run) => ledgerRow(job, run)),
        ]),
      )
      return json(res, 200, { object: "cron_runs", jobs })
    }
    if (
      PLUGIN &&
      !profile &&
      req.method === "POST" &&
      url.pathname === "/api/plugins/gots/model"
    ) {
      const { provider, model } = await readBody(req)
      if (
        typeof provider !== "string" ||
        !provider.trim() ||
        typeof model !== "string" ||
        !model.trim()
      ) {
        return json(res, 400, { error: { message: "provider and model are required" } })
      }
      // The providers the picker lists (see /api/model/options above): a model from one of these
      // can become the host's.
      if (!PICKER_PROVIDERS.includes(provider.trim())) {
        return json(res, 400, { error: { message: `Unknown provider '${provider}'.` } })
      }
      hostModels.set(pluginProfile ?? "", { provider: provider.trim(), model: model.trim() })
      return json(res, 200, {
        object: "gots.host_model",
        provider: provider.trim(),
        model: model.trim(),
      })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/reminders") {
      const key = pluginProfile ?? ""
      if (req.method === "POST") {
        const { level } = await readBody(req)
        const held = LEGACY_REMINDER_LEVELS[level] ?? level
        if (!REMINDER_LEVELS.includes(held))
          return json(res, 400, {
            error: { message: `level must be one of ${REMINDER_LEVELS.join(", ")}` },
          })
        reminderLevels.set(key, held)
      }
      return json(res, 200, {
        object: "gots.progress_reminders",
        level: reminderLevels.get(key) ?? "normal",
      })
    }
    if (
      PLUGIN &&
      !profile &&
      req.method === "POST" &&
      url.pathname === "/api/plugins/gots/webbridge/control"
    ) {
      const key = pluginProfile ?? ""
      const body = await readBody(req)
      if (!["bot", "human"].includes(body?.control))
        return json(res, 400, {
          error: { message: "A control is bot or human.", code: "bad_control" },
        })
      const was = webbridgeHolds.get(key)
      if (was?.control !== body.control)
        webbridgeHolds.set(key, { control: body.control, since: Date.now() / 1000 })
      return json(res, 200, { object: "gots.webbridge.control", ...webbridgeHolds.get(key) })
    }
    // The user's Chrome through WebBridge (`webbridge_view.py`): the same still as the bot's browser,
    // at a laptop's size, answering and refusing as the plugin does.
    if (PLUGIN && !profile && url.pathname.startsWith("/api/plugins/gots/webbridge/")) {
      const key = pluginProfile ?? ""
      const route = url.pathname.slice("/api/plugins/gots/webbridge".length)
      const held = webbridgeOf(key)
      const holder = webbridgeHolds.get(key)?.control ?? "bot"
      const refused = (status, code, message) =>
        json(res, status, { error: { message, code } })
      if (route === "/view" && req.method === "GET") {
        const session = url.searchParams.get("session")
        const nothing = (reason) =>
          json(res, 200, {
            object: "gots.webbridge.view",
            alive: false,
            reason,
            url: "",
            title: "",
            viewport: { w: 0, h: 0 },
            control: holder,
            frame: 0,
            group: "",
            frame_url: "",
          })
        if (held.mode === "builtin") return nothing("webbridge_off")
        if (session && session !== "webbridge:task-3") return nothing("no_task")
        return json(res, 200, {
          object: "gots.webbridge.view",
          alive: true,
          url: "https://shop.example.com/login",
          title: "Sign in",
          viewport: { w: 1440, h: 810 },
          control: holder,
          frame: 0,
          group: "gots-task-3",
          fields: held.scripts,
          frame_url: `${url.origin}/api/plugins/gots/webbridge/frame?token=mock`,
        })
      }
      if (route === "/frame" && req.method === "GET") {
        res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store" })
        return res.end(BROWSER_FRAME)
      }
      if (route === "/input" && req.method === "POST") {
        const body = await readBody(req)
        const kind = body?.action?.type
        if (!["click", "scroll", "text", "key", "go", "back", "reload"].includes(kind))
          return refused(400, "bad_request", "An action names a type.")
        if (held.mode === "builtin") return refused(409, "webbridge_off", "This bot doesn't use your Chrome.")
        if (["click", "scroll", "text", "key"].includes(kind) && holder !== "human")
          return refused(409, "not_held", "Take your Chrome over to use the page.")
        if (body?.group !== "gots-task-3") return refused(409, "no_page", "Nothing is drawn yet.")
        return json(res, 200, {
          object: "gots.webbridge.input",
          type: kind,
          control: holder,
          focus: null,
        })
      }
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/webbridge") {
      const key = pluginProfile ?? ""
      const before = webbridgeOf(key)
      const held = { ...before }
      if (req.method === "POST") {
        const body = await readBody(req)
        const refuse = (message, code) => json(res, 400, { error: { message, code } })
        if ("mode" in body && !["builtin", "alongside", "webbridge"].includes(body.mode))
          return refuse("mode must be one of builtin, alongside, webbridge.", "bad_request")
        if ("scripts" in body && typeof body.scripts !== "boolean")
          return refuse("scripts must be true or false.", "bad_request")
        if ("url" in body && body.url !== null) {
          let parsed
          try {
            parsed = new URL(String(body.url).trim())
          } catch {
            return refuse("That isn't a web address.", "bad_address")
          }
          // The plugin's own rules (`webbridge.address`): all of 127/8 is loopback, and a login is refused.
          const loopback =
            ["localhost", "[::1]"].includes(parsed.hostname) || /^127\./.test(parsed.hostname)
          if (parsed.username || parsed.password)
            return refuse(
              "Give WebBridge's address alone, with no path, query or login.",
              "bad_address",
            )
          if (parsed.protocol === "http:" && !loopback)
            return refuse(
              "Plain http is only allowed on this host's own loopback. Put WebBridge behind https to reach it from another computer.",
              "insecure_address",
            )
          if (
            !["http:", "https:"].includes(parsed.protocol) ||
            parsed.pathname !== "/" ||
            parsed.search ||
            parsed.hash
          )
            return refuse(
              "Give WebBridge's address alone, with no path, query or login.",
              "bad_address",
            )
          held.url = `${parsed.protocol}//${parsed.host}`
        }
        if (body.url === null) held.url = WEBBRIDGE_DEFAULT
        if ("mode" in body) held.mode = body.mode
        if ("scripts" in body) held.scripts = body.scripts
        webbridges.set(key, held)
      }
      // As the plugin: the daemon is asked only while WebBridge is in use, and after a write only
      // where the address or the mode moved (`webbridge.asks`).
      const asks =
        held.mode !== "builtin" &&
        (req.method !== "POST" || before.url !== held.url || before.mode !== held.mode)
      const state = process.env.MOCK_WEBBRIDGE_STATE || "ready"
      return json(res, 200, {
        object: "gots.webbridge",
        ...held,
        default_url: WEBBRIDGE_DEFAULT,
        status: asks
          ? {
              state,
              version: state === "ready" || state === "no_extension" ? "v2.0.21" : null,
              update: false,
            }
          : null,
      })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/model-timeout") {
      const key = pluginProfile ?? ""
      if (req.method === "POST") {
        const { seconds } = await readBody(req)
        if (!Number.isInteger(seconds) || seconds < 30 || seconds > 1800)
          return json(res, 400, {
            error: { message: "seconds must be a whole number from 30 to 1800" },
          })
        modelTimeouts.set(key, seconds)
      }
      return json(res, 200, {
        object: "gots.model_timeout",
        seconds: modelTimeouts.get(key) ?? 120,
        default: 120,
        min: 30,
        max: 1800,
      })
    }
    if (PLUGIN && !profile && url.pathname.startsWith("/api/plugins/gots/vault")) {
      const key = pluginProfile ?? ""
      const route = url.pathname.slice("/api/plugins/gots/vault".length)
      const refuse = (message, code, status = 400) => json(res, status, { error: { message, code } })
      const manager = (name, display_name, on) => ({ name, display_name, enabled: on, installed: on })
      const rows = () => [
        { ...manager("onepassword", "1Password", false), unlocked: false },
        { ...manager("bitwarden", "Bitwarden", true), unlocked: vaultUnlocked.has(key) },
      ]
      if (req.method === "POST" && route === "/unlock") {
        const { name, password } = await readBody(req)
        if (name !== "bitwarden")
          return refuse(`${name || "That"} is not a password manager turned on for this bot.`, "vault_not_enabled")
        if (!password) return refuse("Type the master password to unlock it.", "vault_password_required")
        if (password !== MASTER_PASSWORD)
          return refuse("Bitwarden unlock failed: Invalid master password.", "vault_unlock_failed")
        vaultUnlocked.add(key)
        return json(res, 200, { object: "gots.vault_unlock", name, display_name: "Bitwarden", unlocked: true })
      }
      if (req.method === "POST" && route === "/lock") {
        vaultUnlocked.delete(key)
        return json(res, 200, { object: "gots.vault_lock", locked: true, sources: rows() })
      }
      if (req.method === "GET" && route === "") return json(res, 200, { object: "gots.vault", sources: rows() })
      return refuse(`No route ${url.pathname}`, "not_found", 404)
    }
    const configTab =
      PLUGIN && !profile ? url.pathname.match(/^\/api\/plugins\/gots\/config\/([^/]+)$/) : null
    if (configTab && HOST_TAB_FIELDS[configTab[1]]) {
      // One of the host's other config tabs (general.py's `HOST_TABS`): the block the app's page
      // draws, and a write that lands on the one key and answers the fresh block.
      const tab = configTab[1]
      const heldKey = `${pluginProfile ?? ""}\n${tab}`
      if (req.method === "POST") {
        const body = await readBody(req)
        if (
          !body ||
          typeof body.key !== "string" ||
          !HOST_TAB_FIELDS[tab].some((field) => field.key === body.key)
        )
          return json(res, 400, {
            error: { message: `${body?.key} isn't a setting this page can write.` },
          })
        const held = { ...(hostTabValues.get(heldKey) ?? HOST_TAB_VALUES[tab]) }
        if (body.value === null) delete held[body.key]
        else held[body.key] = body.value
        hostTabValues.set(heldKey, held)
      }
      return json(res, 200, {
        object: "gots.config",
        config: {
          fields: HOST_TAB_FIELDS[tab],
          values: hostTabValues.get(heldKey) ?? HOST_TAB_VALUES[tab],
          defaults: HOST_TAB_DEFAULTS[tab],
        },
      })
    }
    if (
      PLUGIN &&
      !profile &&
      (url.pathname === "/api/plugins/gots/general" ||
        url.pathname === "/api/plugins/gots/config/general")
    ) {
      // The bot's own General page: the keys this mock's Hermes holds, the defaults behind them, and
      // the kinds the app draws — the shape general.py answers with. A write lands on the one key.
      const key = pluginProfile ?? ""
      if (req.method === "POST") {
        const body = await readBody(req)
        if (!body || typeof body.key !== "string")
          return json(res, 400, { error: { message: "Body needs a key and a value." } })
        const fields = GENERAL_FIELDS.map((field) => field.key)
        if (!fields.includes(body.key))
          return json(res, 400, {
            error: { message: `${body.key} isn't a setting this page can write.` },
          })
        const held = { ...(generalValues.get(key) ?? {}) }
        if (body.value === null) delete held[body.key]
        else held[body.key] = body.value
        generalValues.set(key, held)
      }
      const block = {
        fields: GENERAL_FIELDS,
        values: generalValues.get(key) ?? {
          timezone: "Europe/London",
          "updates.check": true,
          model_context_length: 200000,
        },
        defaults: GENERAL_DEFAULTS,
      }
      // The tab's own route answers `config`, and `/general` the block's old name; both are carried
      // so a device on an older build reads the same page from the address it knows (ADR 0234).
      return json(res, 200, { object: "gots.config", config: block, general: block })
    }
    if (
      PLUGIN &&
      !profile &&
      url.pathname === "/api/plugins/gots/llm-providers/base-url" &&
      req.method === "POST"
    ) {
      // A provider pointed at another address (plugin/llm_providers.py): the URL lands in the
      // variable its catalog entry names, and an empty one takes the override out again. A provider
      // with no such variable, and a URL with no scheme or host, are refused in the host's words.
      const key = pluginProfile ?? ""
      const body = await readBody(req)
      const target = body?.target
      const base_url = body?.base_url
      if (typeof target !== "string" || typeof base_url !== "string")
        return json(res, 400, { error: { message: "Body needs a target and a base URL." } })
      const held = LLM_PROVIDERS.find((one) => one.slug === target)
      if (!held)
        return json(res, 400, {
          error: { message: `${target} isn't an API-key provider this Hermes knows.` },
        })
      if (!held.base_url_env)
        return json(res, 400, {
          error: { message: `${held.label} dials one address, so it has no base URL to set.` },
        })
      const url = base_url.trim()
      if (url && !/^[a-z][a-z0-9+.-]*:\/\/[^/\s]+/i.test(url))
        return json(res, 400, { error: { message: "base_url must include scheme and host" } })
      llmBaseUrls.set(`${key}\n${target}`, url)
      return json(res, 200, { object: "gots.llm_providers", llm: llmBlock(key) })
    }
    if (
      PLUGIN &&
      !profile &&
      req.method === "DELETE" &&
      url.pathname.startsWith("/api/plugins/gots/llm-providers/key/")
    ) {
      // A provider's key removed (plugin/llm_providers.py): the address names the target and there is
      // no body, and the answer is the fresh block with that row unset. Removing a key that isn't set
      // answers the same block — the lifecycle's own removal is idempotent.
      const key = pluginProfile ?? ""
      const target = decodeURIComponent(url.pathname.split("/").pop() ?? "")
      if (!LLM_PROVIDERS.some((one) => one.slug === target))
        return json(res, 400, {
          error: { message: `${target} isn't an API-key provider this Hermes knows.` },
        })
      // An empty value is what a removal leaves: the seeded key included, so the row reads Not set.
      llmKeys.set(`${key}\n${target}`, "")
      return json(res, 200, { object: "gots.llm_providers", llm: llmBlock(key) })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/llm-providers/key" && req.method === "POST") {
      // A provider's key replaced (plugin/llm_providers.py): the mask a page draws is refused as a
      // key, and a typed one lands on the block the answer carries — the same block the read gives.
      const key = pluginProfile ?? ""
      const body = await readBody(req)
      const target = body?.target
      const typed = body?.key
      if (typeof target !== "string" || typeof typed !== "string")
        return json(res, 400, { error: { message: "Body needs a target and a key." } })
      // A key is one resource with one address: a provider's catalog slug, or an endpoint's
      // `custom:<id>`. The typed key lands on whichever row the address names.
      const endpointId = target.startsWith("custom:") ? target.slice("custom:".length) : ""
      const known = endpointId
        ? LLM_ENDPOINTS.some((one) => one.id === endpointId)
        : LLM_PROVIDERS.some((one) => one.slug === target)
      if (!known)
        return json(res, 400, {
          error: {
            message: endpointId
              ? `${endpointId} isn't a custom endpoint this Hermes knows.`
              : `${target} isn't an API-key provider this Hermes knows.`,
          },
        })
      if (looksMasked(typed))
        return json(res, 400, {
          error: { message: "That is a masked key, not a key. Type the key itself." },
        })
      llmKeys.set(`${key}\n${target}`, typed)
      return json(res, 200, { object: "gots.llm_providers", llm: llmBlock(key) })
    }
    if (
      PLUGIN &&
      !profile &&
      req.method === "DELETE" &&
      url.pathname.startsWith("/api/plugins/gots/llm-providers/endpoints/")
    ) {
      // A custom endpoint removed (plugin/llm_providers.py): the address names it and there is no
      // body. The one the bot's model runs on is refused in the plugin's own sentence — deleting it
      // would unpick the model, which is a picker's decision, not this page's — and nothing is
      // touched; any other endpoint goes with the key it was given, and the answer is the fresh
      // block without its row.
      const key = pluginProfile ?? ""
      const id = decodeURIComponent(url.pathname.split("/").pop() ?? "")
      const at = LLM_ENDPOINTS.findIndex((one) => one.id === id)
      if (at < 0)
        return json(res, 400, {
          error: { message: `${id} isn't a custom endpoint this Hermes knows.` },
        })
      const held = LLM_ENDPOINTS[at]
      if (held.current)
        return json(res, 409, {
          error: {
            message: `This bot's model runs on ${held.name}. Switch the model first.`,
            code: "endpoint_in_use",
          },
        })
      LLM_ENDPOINTS.splice(at, 1)
      llmKeys.delete(`${key}\ncustom:${id}`)
      return json(res, 200, { object: "gots.llm_providers", llm: llmBlock(key) })
    }
    if (
      PLUGIN &&
      !profile &&
      url.pathname === "/api/plugins/gots/llm-providers/endpoints" &&
      req.method === "POST"
    ) {
      // A custom endpoint written (plugin/llm_providers.py). With an `id`, the body is a patch on the
      // row that id names — the host writes the fields it carries and keeps every field it doesn't,
      // which is what lets a form send only what changed — and without one, the write adds a row the
      // name, base URL and model must all be given for. A name an endpoint already carries is refused
      // (the host's upsert would merge onto that entry rather than add a second one), the id is the
      // one the host slugs from the name, and a mask sent back as a key is refused as every write here
      // refuses one.
      const key = pluginProfile ?? ""
      const body = await readBody(req)
      const typed = typeof body?.key === "string" ? body.key.trim() : ""
      if (typed && looksMasked(typed))
        return json(res, 400, {
          error: { message: "That is a masked key, not a key. Type the key itself." },
        })
      const id = typeof body?.id === "string" ? body.id : ""
      if (id) {
        const at = LLM_ENDPOINTS.findIndex((one) => one.id === id)
        if (at < 0)
          return json(res, 400, {
            error: { message: `${id} isn't a custom endpoint this Hermes knows.` },
          })
        const held = LLM_ENDPOINTS[at]
        const words = (field, fallback) => {
          const sent = body?.[field]
          return typeof sent === "string" && sent.trim() ? sent.trim() : fallback
        }
        LLM_ENDPOINTS[at] = {
          ...held,
          name: words("name", held.name),
          base_url: words("base_url", held.base_url),
          model: words("model", held.model),
          // A field the body names is written as it stands, the empty string included: that is how a
          // transport goes back to Automatic and a header comes off the entry.
          transport: "transport" in body ? String(body.transport ?? "") : (held.transport ?? ""),
          affinity: "affinity" in body ? String(body.affinity ?? "") : (held.affinity ?? ""),
        }
        if (typed) llmKeys.set(`${key}\ncustom:${id}`, typed)
        return json(res, 200, { object: "gots.llm_providers", llm: llmBlock(key) })
      }
      const name = typeof body?.name === "string" ? body.name.trim() : ""
      const baseUrl = typeof body?.base_url === "string" ? body.base_url.trim() : ""
      const model = typeof body?.model === "string" ? body.model.trim() : ""
      if (!(name && baseUrl && model))
        return json(res, 400, {
          error: { message: "A custom endpoint needs a name, a base URL and a model." },
        })
      const held = LLM_ENDPOINTS.find((one) => one.name.toLowerCase() === name.toLowerCase())
      if (held)
        return json(res, 400, {
          error: {
            message:
              `This Hermes already has a custom endpoint named ${held.name}. ` +
              "Adding one with that name would replace it instead of adding a new one.",
          },
        })
      const added = slugEndpoint(name)
      LLM_ENDPOINTS.push({
        id: added,
        name,
        base_url: baseUrl,
        model,
        transport: typeof body?.transport === "string" ? body.transport : "",
        affinity: typeof body?.affinity === "string" ? body.affinity : "",
      })
      if (typed) llmKeys.set(`${key}\ncustom:${added}`, typed)
      return json(res, 200, { object: "gots.llm_providers", llm: llmBlock(key) })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/llm-providers") {
      // The bot's LLM providers (plugin/llm_providers.py): the host's catalog filtered to the
      // providers that take a key, then its custom endpoints, each key as the mask `mask_secret`
      // makes of it — first four and last four, or `***` under its floor — and `null` where none is.
      return json(res, 200, {
        object: "gots.llm_providers",
        llm: llmBlock(pluginProfile ?? ""),
      })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/delegation-settings") {
      const key = pluginProfile ?? ""
      if (req.method === "POST") {
        const body = await readBody(req)
        if (!body || !DELEGATION_FIELDS.some((field) => field.key === body.key))
          return json(res, 400, {
            error: { message: `${body?.key} isn't a setting this page can write.` },
          })
        const held = { ...(delegationValues.get(key) ?? {}) }
        if (body.value === null) delete held[body.key]
        else held[body.key] = body.value
        delegationValues.set(key, held)
      }
      return json(res, 200, {
        object: "gots.delegation_settings",
        delegation: {
          fields: DELEGATION_FIELDS,
          values: delegationValues.get(key) ?? {},
          defaults: DELEGATION_DEFAULTS,
        },
      })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/fallbacks") {
      const key = pluginProfile ?? ""
      if (req.method === "GET") {
        return json(res, 200, {
          object: "gots.fallbacks",
          fallbacks: fallbacksOf.get(key) ?? [],
        })
      }
      if (req.method === "POST") {
        const { fallbacks } = await readBody(req)
        const entries = fallbacks ?? []
        if (!Array.isArray(entries)) {
          return json(res, 400, { error: { message: "fallbacks must be a list" } })
        }
        if (entries.length > 2) {
          // The mock only ever holds two, so the host's "or shorter than what is stored" allowance
          // for trimming a longer chain never applies here.
          return json(res, 400, { error: { message: "A bot takes at most 2 fallback models" } })
        }
        // Each pick is checked the way the host's `model` route checks the main one.
        const saved = []
        for (const [at, entry] of entries.entries()) {
          const { saved: pick, error } = checkedPick(entry, `Fallback ${at + 1}`)
          if (error) return json(res, 400, { error: { message: error } })
          saved.push(pick)
        }
        if (saved.length) fallbacksOf.set(key, saved)
        else fallbacksOf.delete(key)
        return json(res, 200, { object: "gots.fallbacks", fallbacks: saved })
      }
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/delegation") {
      const key = pluginProfile ?? ""
      if (req.method === "GET") {
        return json(res, 200, {
          object: "gots.delegation",
          delegation: delegationsOf.get(key) ?? null,
        })
      }
      if (req.method === "POST") {
        const body = await readBody(req)
        // A body that says nothing about the delegation model is a client bug, not a request to
        // put every task back on the bot's own: the route refuses it, as the plugin does.
        if (!("delegation" in body)) {
          return json(res, 400, {
            error: { message: "Body needs a delegation key: an object, or null to clear it" },
          })
        }
        if (body.delegation != null) {
          const { saved, error } = checkedPick(body.delegation, "Delegation")
          if (error) return json(res, 400, { error: { message: error } })
          delegationsOf.set(key, saved)
          return json(res, 200, { object: "gots.delegation", delegation: saved })
        }
        delegationsOf.delete(key)
        return json(res, 200, { object: "gots.delegation", delegation: null })
      }
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/profile-files") {
      if (req.method === "POST") {
        const body = await readBody(req)
        const one = PROFILE_FILES.find((file) => file.id === body?.id)
        if (!one || typeof body?.text !== "string")
          return json(res, 400, { error: { message: "That is not one of the bot's files." } })
        one.text = body.text
        one.modified = Date.now()
      }
      return json(res, 200, { object: "gots.profile-files", files: PROFILE_FILES })
    }
    // The removal the profile's `…` offers: one file emptied, all three answered, as the plugin does.
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/profile-files/remove") {
      const body = await readBody(req)
      const one = PROFILE_FILES.find((file) => file.id === body?.id)
      if (!one)
        return json(res, 400, { error: { message: "That is not one of the bot's files." } })
      one.text = ""
      one.modified = null
      return json(res, 200, { object: "gots.profile-files", files: PROFILE_FILES })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/openui") {
      if (req.method === "GET")
        return json(res, 200, {
          object: "gots.openui",
          enabled: openuiOn,
          version: OPENUI_VERSION,
        })
      if (req.method === "POST") {
        const body = await readBody(req)
        if (typeof body.enabled !== "boolean") {
          return json(res, 400, {
            error: { message: 'Body must be {"enabled": true} or {"enabled": false}' },
          })
        }
        openuiOn = body.enabled
        return json(res, 200, {
          object: "gots.openui",
          enabled: openuiOn,
          version: OPENUI_VERSION,
        })
      }
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/github") {
      return json(
        res,
        200,
        GITHUB ? { connected: true, source: "gh", login: "mock-user" } : { connected: false },
      )
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/github/repos") {
      if (!GITHUB) return json(res, 409, { error: { message: "No GitHub account on the server." } })
      return json(res, 200, { object: "gots.github.repos", repos: githubRepos })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/afk") {
      // The bot's own AFK row, beside the projects and naming none of them: the budget this bot
      // works within, the usage threshold beside it and the holds counted against them (`afk.bot_read`,
      // ADR 0042, ADR 0026). A write names either or both of the two numbers, and anything else is
      // refused the way the plugin refuses it.
      if (req.method !== "POST") return json(res, 200, botAfkAnswer())
      const body = await readBody(req)
      const named = {}
      if ("pick_budget" in body) {
        const budget = body.pick_budget
        if (!Number.isInteger(budget) || budget < 1 || budget > 10)
          return json(res, 400, {
            error: { message: "pick_budget must be a whole number from 1 to 10." },
          })
        named.budget = budget
      }
      if ("usage_threshold" in body) {
        const threshold = body.usage_threshold
        if (
          threshold !== null &&
          (!Number.isInteger(threshold) || threshold < 50 || threshold > 100)
        )
          return json(res, 400, {
            error: { message: "usage_threshold must be a whole number from 50 to 100." },
          })
        named.threshold = threshold
      }
      if (named.budget === undefined && named.threshold === undefined)
        return json(res, 400, { error: { message: "pick_budget or usage_threshold is needed." } })
      if (named.budget !== undefined) afkPickBudget = named.budget
      if (named.threshold !== undefined) afkUsageThreshold = named.threshold
      return json(res, 200, botAfkAnswer())
    }
    if (
      PLUGIN &&
      !profile &&
      req.method === "POST" &&
      url.pathname === "/api/plugins/gots/projects"
    ) {
      const { name, description, repos = [] } = await readBody(req)
      if (!String(name ?? "").trim())
        return json(res, 400, { error: { message: "Name the project." } })
      const bad = repos.find((repo) => !/^[\w-]+\/[\w.-]+$/.test(repo))
      if (bad !== undefined)
        return json(res, 400, { error: { message: `${bad} isn't owner/name.` } })
      setTimeout(() => noteEvent("projects", undefined, ""), 50)
      const all = mockProjects()
      const base =
        name
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || "project"
      let slug = base
      for (let n = 2; all.some((p) => p.slug === slug); n++) slug = `${base}-${n}`
      const root = `/home/hermes/.hermes/projects/${slug}`
      const names = repos.map((repo) => repo.split("/")[1])
      const project = {
        id: `pending-${slug}`,
        slug,
        name: name.trim(),
        description: String(description ?? "").trim() || null,
        created_at: Date.now() / 1000,
        last_active: null,
        status: "cloning",
        error: null,
        agents: ["default"],
        folders: repos.map((repo, i) => ({
          path: `${root}/${names.filter((n) => n === names[i]).length > 1 ? repo.replace("/", "-") : names[i]}`,
          label: names[i],
          is_primary: false,
          git: false,
          repo,
          status: "queued",
        })),
      }
      all.push(project)
      cloneProject(project, root)
      return json(res, 202, { object: "gots.project", ...project })
    }
    const projectRoute =
      /^\/api\/plugins\/gots\/projects\/([^/]+)(\/remove|\/retry|\/agents|\/repos|\/repos\/remove|\/usage|\/library|\/tasks|\/afk)?$/.exec(
        url.pathname,
      )
    if (PLUGIN && !profile && projectRoute?.[2] === "/library") {
      // The project's filed files, every session's merged by folder; a missing project 404s.
      const found = mockProjects().find((p) => p.id === decodeURIComponent(projectRoute[1]))
      if (!found || found.status === "cloning" || found.status === "failed")
        return json(res, 404, { error: { message: "No such project." } })
      return json(res, 200, {
        object: "gots.library",
        project_id: found.id,
        folders: projectLibrary(found.id),
      })
    }
    if (PLUGIN && !profile && req.method === "GET" && projectRoute?.[2] === "/tasks") {
      // A project's tasks as the plugin's read reports them: the frontier AFK works, and what is
      // out of it. A project still cloning has no folders to read yet, so it answers empty groups
      // rather than a 404 — the plugin's own answer while it clones.
      const found = mockProjects().find((p) => p.id === decodeURIComponent(projectRoute[1]))
      if (!found) return json(res, 404, { error: { message: "No such project." } })
      if (found.status === "cloning")
        return json(res, 200, {
          object: "gots.tasks",
          project_id: found.id,
          repos: [],
          ready: [],
          claimed: [],
          blocked: [],
        })
      if (!GITHUB) return json(res, 409, { error: { message: "No GitHub account on the server." } })
      return json(res, 200, projectTasks(found))
    }
    if (PLUGIN && !profile && projectRoute?.[2] === "/afk") {
      // AFK's switch, as the plugin's own route answers it: the project's setting, kept on the host
      // (here, in this process, so a reload reads the same answer back), and why it can't be on.
      const found = mockProjects().find((p) => p.id === decodeURIComponent(projectRoute[1]))
      if (!found) return json(res, 404, { error: { message: "No such project." } })
      if (found.status === "cloning")
        return json(res, 409, { error: { message: "The project is still being created." } })
      // A project whose clone failed has nothing checked out, as the library and usage routes say too.
      if (found.status === "failed")
        return json(res, 404, { error: { message: "No such project." } })
      const reason = afkReason(found)
      if (req.method === "POST") {
        const body = await readBody(req)
        const switching = "on" in body
        const prompting = "prompt" in body
        const counting = "pick_count" in body
        // A source is no shape of its own: an id without words names nothing to write
        // (`afk.write_from`).
        if ("prompt_id" in body && !prompting)
          return json(res, 400, { error: { message: "prompt_id needs a prompt beside it." } })
        if (!switching && !prompting && !counting)
          return json(res, 400, {
            error: {
              message: "on, prompt or pick_count is needed.",
            },
          })
        // One write, one shape: the switch wakes the sweep, so a body naming two could write one and
        // be refused, leaving half of it written (`afk.write_from`).
        if ([switching, prompting, counting].filter(Boolean).length > 1)
          return json(res, 400, {
            error: {
              message: "A write names one of on, prompt or pick_count.",
            },
          })
        if (switching && typeof body.on !== "boolean")
          return json(res, 400, { error: { message: "on must be true or false." } })
        if (counting) {
          const count = body.pick_count
          if (!Number.isInteger(count) || count < 1 || count > 5)
            return json(res, 400, {
              error: { message: "pick_count must be a whole number from 1 to 5." },
            })
          // No hold is abandoned by a count going down (`afk.set_pick_count`); the next sweep fills
          // to whatever it now is, which is why this only writes the number.
          afkPickCounts.set(found.id, count)
        }
        if (prompting) {
          if (body.prompt !== null && typeof body.prompt !== "string")
            return json(res, 400, { error: { message: "prompt must be text." } })
          // The entry the words were copied from rides the same write as the words, and a write
          // that names no entry clears the source the row held (`afk.prompt_source`): a copy only
          // ever says where it came from while the user hasn't typed over it.
          let source = null
          if ("prompt_id" in body) {
            if (typeof body.prompt_id !== "string" || !body.prompt_id.trim())
              return json(res, 400, {
                error: { message: "prompt_id must be a library entry's id." },
              })
            source = body.prompt_id.trim()
          }
          const text = typeof body.prompt === "string" ? body.prompt.trim() : ""
          if (text) afkPrompts.set(found.id, text)
          else afkPrompts.delete(found.id)
          if (text && source) afkPromptIds.set(found.id, source)
          else afkPromptIds.delete(found.id)
        }
        if (switching) {
          if (body.on && reason) return json(res, 409, { error: { message: reason } })
          if (body.on) afkProjects.add(found.id)
          else {
            afkProjects.delete(found.id)
            afkSwept.delete(found.id)
          }
        }
        return json(res, 200, afkAnswer(found, reason))
      }
      if (afkProjects.has(found.id)) afkSweep(found)
      return json(res, 200, afkAnswer(found, reason))
    }
    if (PLUGIN && !profile && projectRoute?.[2] === "/usage") {
      const found = mockProjects().find((p) => p.id === decodeURIComponent(projectRoute[1]))
      if (!found || found.status === "cloning" || found.status === "failed")
        return json(res, 404, { error: { message: "No such project." } })
      const own = [...projectSessions.entries()].filter(([, r]) => r.project_id === found.id)
      const titles = [
        "Restore tool call details",
        "Design bot self-registration",
        "Roadmap item 23",
        "How context window usage is counted",
        "Take over earlier session",
        "Fix the exit toast",
        "Add usage breakdown",
      ]
      // Made-up use: the project's own sessions plus a few older ones, mostly cache reads.
      const threads = [...own.map(([id]) => id), ...titles.map((_, i) => `gots-old-${i}`)].map(
        (id, i) => {
          const scale = 1 / (i + 1)
          const model =
            i === 2 ? "anthropic/claude-sonnet-5.5" : i === 5 ? "gpt-5.5" : "claude-opus-5-5"
          return {
            id,
            title: id.startsWith("gots-old-") ? (titles[i - own.length] ?? null) : null,
            started_at: Date.now() / 1000 - i * 86_400,
            last_active: Date.now() / 1000 - i * 43_200,
            models: [
              {
                model,
                input_tokens: Math.round(48_000 * scale),
                output_tokens: Math.round(310_000 * scale),
                cache_read_tokens: Math.round(98_000_000 * scale),
                cache_write_tokens: Math.round(1_900_000 * scale),
                cost_usd: model === "gpt-5.5" ? 3.2 * scale : null,
              },
            ],
          }
        },
      )
      const sum = (key) => threads.reduce((all, t) => all + t.models[0][key], 0)
      return json(res, 200, {
        object: "gots.project.usage",
        sessions: threads.length,
        input_tokens: sum("input_tokens"),
        output_tokens: sum("output_tokens"),
        cache_read_tokens: sum("cache_read_tokens"),
        cache_write_tokens: sum("cache_write_tokens"),
        cost_usd: 3.2 / 6,
        threads,
      })
    }
    if (PLUGIN && !profile && req.method === "POST" && projectRoute) {
      const all = mockProjects()
      const found = all.find((p) => p.id === decodeURIComponent(projectRoute[1]))
      if (!found) return json(res, 404, { error: { message: "No such project." } })
      if (projectRoute[2] === "/repos" || projectRoute[2] === "/repos/remove") {
        if (found.status === "cloning" || found.status === "failed")
          return json(res, 409, { error: { message: "The project is still being created." } })
        const { repo } = await readBody(req)
        const folder = found.folders.find((f) => f.repo === repo)
        if (projectRoute[2] === "/repos/remove") {
          if (!folder)
            return json(res, 404, { error: { message: "That repo isn't in this project." } })
          if (folder.status === "cloning" || folder.status === "failed") {
            clearTimeout(folder.timer)
            found.folders.splice(found.folders.indexOf(folder), 1)
          } else if (folder.status !== "removing") {
            folder.git = false
            folder.status = "removing"
            setTimeout(() => found.folders.splice(found.folders.indexOf(folder), 1), 2000)
          }
          return json(res, 202, { object: "gots.project.repo", removed: true })
        }
        if (!/^[\w-]+\/[\w.-]+$/.test(String(repo ?? "")))
          return json(res, 400, { error: { message: "repo must be owner/name." } })
        if (folder?.status === "removing")
          return json(res, 409, { error: { message: `${repo} is still being removed.` } })
        if (folder && !folder.status)
          return json(res, 409, { error: { message: `${repo} is already in this project.` } })
        const added = folder ?? {
          path: `/home/hermes/.hermes/projects/${found.slug}/${repo.split("/")[1]}`,
          label: null,
          is_primary: false,
          git: false,
          repo,
        }
        if (!folder) found.folders.push(added)
        added.status = "cloning"
        added.error = undefined
        Object.defineProperty(added, "timer", {
          enumerable: false,
          writable: true,
          value: setTimeout(
            () => {
              if (process.env.MOCK_FAIL_CLONE === "1" || /fail/i.test(repo)) {
                added.status = "failed"
                added.error = `GitHub refused access to ${repo}.`
                return
              }
              added.status = undefined
              added.error = undefined
              added.git = true
              added.branch = "main"
            },
            Number(process.env.MOCK_REPO_CLONE_MS ?? 4000),
          ),
        })
        return json(res, 202, {
          object: "gots.project.repo",
          project_id: found.id,
          repo,
          path: added.path,
          status: "cloning",
        })
      }
      if (projectRoute[2] === "/retry") {
        if (found.status !== "failed")
          return json(res, 404, { error: { message: "No failed project to retry." } })
        // The retry makes the project again under a new id, so the old one's switch is forgotten.
        afkProjects.delete(found.id)
        afkSwept.delete(found.id)
        afkPrompts.delete(found.id)
        afkPromptIds.delete(found.id)
        afkPickCounts.delete(found.id)
        for (const folder of found.folders) folder.status = "queued"
        found.status = "cloning"
        found.error = null
        cloneProject(found, found.folders[0].path.replace(/\/[^/]+$/, ""))
        return json(res, 202, { object: "gots.project", ...found })
      }
      if (projectRoute[2] === "/agents") {
        const { agents } = await readBody(req)
        if (
          !Array.isArray(agents) ||
          !agents.length ||
          !agents.every((agent) => typeof agent === "string" && agent.trim())
        )
          return json(res, 400, { error: { message: "agents must be a list of profile names." } })
        found.agents = [...new Set(agents.map((agent) => agent.trim()))].sort()
        return json(res, 200, { object: "gots.project", id: found.id })
      }
      if (projectRoute[2]) {
        clearTimeout(cloning.get(found.id))
        cloning.delete(found.id)
        // Deleting a project forgets its switch, as the plugin's `projects.remove` does — and the
        // Prompt and its holds, since they live on the same row.
        afkProjects.delete(found.id)
        afkSwept.delete(found.id)
        afkPrompts.delete(found.id)
        afkPromptIds.delete(found.id)
        afkPickCounts.delete(found.id)
        all.splice(all.indexOf(found), 1)
        return json(res, 200, { object: "gots.project", removed: true })
      }
      if (found.status !== "ready")
        return json(res, 409, { error: { message: "The project is still being created." } })
      const { name, description, archived, pinned } = await readBody(req)
      if (name !== undefined && !String(name).trim())
        return json(res, 400, { error: { message: "Name the project." } })
      if (name !== undefined) found.name = String(name).trim()
      if (description !== undefined) found.description = String(description).trim() || null
      if (archived !== undefined) {
        found.archived = Boolean(archived)
        // A project put away doesn't keep working: the plugin turns its switch off with it.
        if (found.archived) afkProjects.delete(found.id)
      }
      if (pinned !== undefined)
        found.pinned_at = pinned ? (found.pinned_at ?? Math.floor(Date.now() / 1000)) : null
      return json(res, 200, { object: "gots.project", id: found.id })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/projects") {
      return json(res, 200, {
        object: "gots.projects",
        projects: pluginProfile ? [] : mockProjects(),
      })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/batch" && req.method === "POST") {
      // A selection's batch, answered 202 before any row is written as the plugin's is (batch.py),
      // and worked a beat later: an archive is the record's mark, a delete its tombstone, a room's
      // delete its disband.
      const { id, verb, rows } = await readBody(req)
      // The same press sent twice reads back the batch it already started.
      if (mockBatches.has(id)) return json(res, 202, mockBatches.get(id))
      const key = pluginProfile ?? ""
      const total = (rows ?? []).length
      const batch = { object: "gots.batch", id, verb, state: "running", total, done: 0, refused: [] }
      mockBatches.set(id, batch)
      setTimeout(() => {
        const chatList = chatStore(key)
        for (const row of rows ?? []) {
          batch.done += 1
          if (row.kind === "room") {
            if (verb === "delete" && disbandRoom(ROOM_STORE, row.id, noteEvent) === null)
              batch.refused.push({ id: row.id, error: "This host has no such room." })
            continue
          }
          const held = chatList.get(row.id)
          const at = Math.max(Date.now(), (held?.at ?? 0) + 1)
          if (verb === "delete") chatList.set(row.id, { at, deleted: true })
          else if (held?.value)
            chatList.set(row.id, { at, value: { ...held.value, archived: true } })
        }
        batch.state = "done"
        noteEvent("chats", undefined, key)
      }, 100)
      return json(res, 202, { ...batch })
    }
    const batchRead = /^\/api\/plugins\/gots\/batch\/([^/]+)$/.exec(url.pathname)
    if (PLUGIN && !profile && batchRead && req.method === "GET") {
      const id = decodeURIComponent(batchRead[1])
      return json(res, 200, mockBatches.get(id) ?? { object: "gots.batch", id, state: "none" })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/closes") {
      // Every close this host keeps, newest first: how a device hears about a session it deleted.
      return json(res, 200, {
        object: "gots.closes",
        closes: [...sessionCloses.values()].map((row) => closeBody(row)),
      })
    }
    if (PLUGIN && !profile && url.pathname.startsWith("/api/plugins/gots/sync/")) {
      const unauthorized = () => !req.headers.authorization
      const syncError = (status, message, extra = {}) =>
        json(res, status, { error: { message, ...(extra.error ?? {}) }, ...(extra.root ?? {}) })
      const docsRoute = /^\/api\/plugins\/gots\/sync\/docs\/([^/]+)$/.exec(url.pathname)
      if (docsRoute) {
        const name = decodeURIComponent(docsRoute[1])
        if (unauthorized()) return syncError(401, "Unauthorized")
        if (!SYNC_DOCUMENTS.has(name)) return syncError(400, "Unknown document")
        if (req.method === "GET") {
          const held = syncDocs.get(name)
          if (!held) return syncError(404, "Not found")
          return json(res, 200, { etag: held.etag, data: held.data })
        }
        if (req.method === "POST" || req.method === "PUT") {
          let body
          try {
            body = await readSyncBody(req)
          } catch (error) {
            return syncError(error.status ?? 400, error.message)
          }
          if (Object.hasOwn(body, "etag") && typeof body.etag !== "string")
            return syncError(400, "Invalid etag")
          const data = body.data
          if (!data || typeof data !== "object" || Array.isArray(data))
            return syncError(400, "Invalid data")
          const etag = body.etag || null
          const held = syncDocs.get(name)
          if (etag ? !held || held.etag !== etag : Boolean(held))
            return syncError(412, "Changed since it was read")
          const fresh = randomBytes(16).toString("hex")
          syncDocs.set(name, { etag: fresh, data })
          return json(res, 200, { etag: fresh })
        }
        if (req.method === "DELETE") {
          syncDocs.delete(name)
          res.writeHead(204, cors)
          return res.end()
        }
        return syncError(405, "Method Not Allowed")
      }
      if (url.pathname === "/api/plugins/gots/sync/group") {
        if (unauthorized()) return syncError(401, "Unauthorized")
        if (req.method === "GET") {
          return json(res, 200, {
            hostId: syncGroupRecord?.hostId ?? null,
            group: syncGroupRecord?.group ?? null,
          })
        }
        if (req.method === "POST") {
          if (!syncGroupRecord) {
            syncGroupRecord = {
              hostId: randomBytes(16).toString("hex"),
              group: randomBytes(18).toString("base64url"),
              syncServer: null,
            }
            syncMembers.clear()
          } else if (syncGroupRecord.syncServer) {
            return syncError(409, "This host belongs to another sync group.", {
              error: { code: "another_group" },
              root: { syncServer: syncGroupRecord.syncServer },
            })
          }
          return json(res, 200, {
            hostId: syncGroupRecord.hostId,
            group: syncGroupRecord.group,
          })
        }
        return syncError(405, "Method Not Allowed")
      }
      if (url.pathname === "/api/plugins/gots/sync/group/join") {
        if (unauthorized()) return syncError(401, "Unauthorized")
        if (req.method !== "POST") return syncError(405, "Method Not Allowed")
        let body
        try {
          body = await readSyncBody(req)
        } catch (error) {
          return syncError(error.status ?? 400, error.message)
        }
        const groupId = typeof body.group === "string" ? body.group.trim() : ""
        if (!groupId) return syncError(400, "Missing group")
        const server = syncAddress(body.syncServer)
        if (!server) return syncError(400, "Invalid syncServer")
        const hostAddress = syncAddress(body.address)
        if (!hostAddress) return syncError(400, "Invalid address")
        if (!syncGroupRecord) {
          syncGroupRecord = {
            hostId: randomBytes(16).toString("hex"),
            group: groupId,
            syncServer: server,
          }
        } else {
          if (syncGroupRecord.group && syncGroupRecord.group !== groupId) {
            return syncError(409, "This host belongs to another sync group.", {
              error: { code: "another_group" },
              ...(syncGroupRecord.syncServer
                ? { root: { syncServer: syncGroupRecord.syncServer } }
                : {}),
            })
          }
          if (!syncGroupRecord.group) {
            syncGroupRecord.group = groupId
            syncGroupRecord.syncServer = server
          }
        }
        let peers = []
        const payload = {
          group: groupId,
          hostId: syncGroupRecord.hostId,
          name: mockDefaultDisplayName || "Hermes",
          address: hostAddress,
        }
        try {
          const response = await fetch(`${server}/api/plugins/gots/sync/members`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(2000),
          })
          if (response.ok) {
            const answer = await response.json()
            if (answer && Array.isArray(answer.members)) {
              peers = answer.members
                .filter(
                  (row) =>
                    row &&
                    typeof row.hostId === "string" &&
                    typeof row.name === "string" &&
                    typeof row.address === "string",
                )
                .map(({ hostId, name, address }) => ({ hostId, name, address }))
            }
          }
        } catch {
          peers = []
        }
        return json(res, 200, { hostId: syncGroupRecord.hostId, group: groupId, peers })
      }
      if (url.pathname === "/api/plugins/gots/sync/members") {
        if (req.method !== "POST") return syncError(405, "Method Not Allowed")
        let body
        try {
          body = await readSyncBody(req)
        } catch (error) {
          return syncError(error.status ?? 400, error.message)
        }
        const groupId = typeof body.group === "string" ? body.group.trim() : ""
        if (!groupId) return syncError(400, "Missing group")
        const hostId = typeof body.hostId === "string" ? body.hostId.trim() : ""
        if (!hostId) return syncError(400, "Missing hostId")
        const name = body.name == null ? "" : body.name
        if (typeof name !== "string") return syncError(400, "Invalid name")
        const address = syncAddress(body.address)
        if (!address) return syncError(400, "Invalid address")
        if (
          !syncGroupRecord ||
          syncGroupRecord.group !== groupId ||
          syncGroupRecord.syncServer !== null
        ) {
          return syncError(404, "Unknown sync group", { error: { code: "unknown_group" } })
        }
        syncMembers.set(hostId, { hostId, name, address })
        const members = [...syncMembers.values()].sort((a, b) =>
          a.hostId < b.hostId ? -1 : a.hostId > b.hostId ? 1 : 0,
        )
        return json(res, 200, { members })
      }
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/chats") {
      const key = pluginProfile ?? ""
      const chatList = chatStore(key)
      if (req.method === "POST") {
        const { chats } = await readBody(req)
        let changed = false
        if (!chats || typeof chats !== "object") {
          return json(res, 400, { error: { message: "chats must be an object" } })
        }
        for (const [id, entry] of Object.entries(chats)) {
          if (entry.at > (chatList.get(id)?.at ?? -1)) {
            chatList.set(id, entry)
            changed = true
          }
        }
        if (changed) noteEvent("chats", undefined, key)
      }
      return json(res, 200, {
        object: "gots.chats",
        chats: { ...Object.fromEntries(chatList), ...(ROOMS ? roomRecords(ROOM_STORE) : {}) },
      })
    }
    const chatPinned = /^\/api\/plugins\/gots\/chats\/([^/]+)\/pinned$/.exec(url.pathname)
    if (PLUGIN && !profile && req.method === "POST" && chatPinned) {
      // A chat's pin on Hermes's own session flag (ADR 0204): the app keeps its own record, so this
      // answers that the host's store took it and writes nothing else.
      const { pinned } = await readBody(req)
      return json(res, 200, { object: "gots.chat.pinned", pinned: pinned === true, host: true })
    }
    const sessionLabel = /^\/api\/plugins\/gots\/sessions\/([^/]+)\/label$/.exec(url.pathname)
    if (PLUGIN && !profile && req.method === "POST" && sessionLabel) {
      const id = decodeURIComponent(sessionLabel[1])
      return json(res, 200, { id, source: "api_server" })
    }
    const sessionContext = /^\/api\/plugins\/gots\/sessions\/([^/]+)\/context$/.exec(
      url.pathname,
    )
    if (PLUGIN && !profile && req.method === "GET" && sessionContext) {
      const id = decodeURIComponent(sessionContext[1])
      const call = lastCalls.get(id)
      return json(res, 200, {
        object: "gots.context",
        session_id: id,
        prompt_tokens: call?.prompt_tokens ?? null,
        output_tokens: call?.output_tokens ?? null,
        context_length: call?.context_length ?? null,
        model: call?.model ?? null,
        provider: call?.provider ?? null,
        at: call ? Date.now() : null,
        model_changes: modelChanges.get(id) ?? [],
        compactions: compactions.get(id) ?? [],
      })
    }
    const usageRoute = /^\/api\/plugins\/gots\/usage$/.exec(url.pathname)
    if (PLUGIN && !profile && req.method === "GET" && usageRoute) {
      const provider = url.searchParams.get("provider") || ""
      // A flow can move the account with `?percent=N`; the app's own reads (no percent) then serve
      // that figure until `?percent=` clears it back to MOCK_USAGE_PERCENT.
      const asked = url.searchParams.get("percent")
      if (asked !== null) {
        const value = Number(asked)
        usagePercent = asked === "" || !Number.isFinite(value) ? null : value
      }
      const pct = usagePercent ?? Number(process.env.MOCK_USAGE_PERCENT ?? 94)
      // Like a provider's, a window resets at a fixed time, so reading it again changes nothing.
      const next = (ms) => new Date(Math.ceil((Date.now() + 1) / ms) * ms).toISOString()
      const ollama = provider === "ollama-cloud"
      const windows =
        pct > 0
          ? ollama
            ? // Ollama Cloud's own shape: the weekly block, the monthly allowance and any bought
              // credits, in the order the sheet shows them.
              [
                {
                  label: "Weekly",
                  used_percent: Math.min(100, pct * 0.6),
                  resets_at: next(7 * 86400_000),
                  detail: null,
                  scope: "account",
                },
                {
                  label: "Monthly",
                  used_percent: pct,
                  resets_at: next(30 * 86400_000),
                  detail: null,
                  scope: "account",
                },
                { label: "Credits", used_percent: 0, resets_at: null, detail: "$25.00", scope: "account" },
              ]
            : [
                {
                  label: "Session",
                  used_percent: pct,
                  resets_at: next(2 * 3600_000),
                  detail: null,
                  scope: "account",
                },
                {
                  label: "Weekly",
                  used_percent: Math.min(100, pct * 0.8),
                  resets_at: next(7 * 86400_000),
                  detail: null,
                  scope: "account",
                },
              ]
          : []
      // The window the pickup rule judges deciding, worked out the way `usage.deciding` does: a
      // balance with room left is capacity, and otherwise the tightest window, passing over one the
      // account marks model-scoped (ADR 0007, ADR 0026).
      const scoped = windows.filter((window) => window.scope !== "model")
      const balances = scoped.filter((window) => !window.resets_at)
      const pool = balances.length ? balances : scoped
      const deciding = balances.some((window) => window.used_percent < 100)
        ? null
        : ([...pool].sort((a, b) => b.used_percent - a.used_percent)[0] ?? null)
      return json(res, 200, { object: "gots.usage", provider, plan: "Pro", windows, deciding })
    }
    const sessionFailure = /^\/api\/plugins\/gots\/sessions\/([^/]+)\/failure$/.exec(url.pathname)
    if (PLUGIN && !profile && req.method === "GET" && sessionFailure) {
      const id = decodeURIComponent(sessionFailure[1])
      const kept = keptFailures.get(id)
      return json(res, 200, {
        object: "gots.failure",
        session_id: id,
        text: kept?.text ?? null,
        at: kept?.at ?? null,
        failure_class: kept?.failure_class ?? null,
        failure_retryable: kept?.failure_retryable ?? null,
        failure_resets_at: kept?.failure_resets_at ?? null,
        failure_attempts: kept?.failure_attempts ?? null,
      })
    }
    const sessionTodos = /^\/api\/plugins\/gots\/sessions\/([^/]+)\/todos$/.exec(url.pathname)
    if (PLUGIN && !profile && req.method === "GET" && sessionTodos) {
      const id = decodeURIComponent(sessionTodos[1])
      const row = (transcripts.get(id) ?? []).findLast(
        (r) => r.role === "tool" && r.tool_name === "todo_list",
      )
      const found = row ? JSON.parse(row.content) : null
      // As the plugin states it: the list, each item's depth and the list's own progress.
      const todos = found ? depthOf(found.todos ?? []) : null
      return json(res, 200, {
        object: "gots.todos",
        session_id: id,
        revision: found?.revision ?? null,
        todos,
        progress: todos ? progressOf(todos) : null,
      })
    }
    const sessionAgents = /^\/api\/plugins\/gots\/sessions\/([^/]+)\/agents$/.exec(url.pathname)
    if (PLUGIN && !profile && req.method === "GET" && sessionAgents) {
      const id = decodeURIComponent(sessionAgents[1])
      return json(res, 200, {
        object: "gots.agents",
        session_id: id,
        agents: delegations.get(id) ?? [],
      })
    }
    const sessionAgentsStop =
      /^\/api\/plugins\/gots\/sessions\/([^/]+)\/agents\/stop$/.exec(url.pathname)
    if (PLUGIN && !profile && req.method === "POST" && sessionAgentsStop) {
      const session = decodeURIComponent(sessionAgentsStop[1])
      const rows = []
      for (const agent of delegations.get(session) ?? []) {
        if (agent.status !== "running") continue
        stoppedDelegations.add(agent.id)
        Object.assign(agent, {
          ended_at: Date.now() / 1000,
          end_reason: "interrupted",
          status: "stopped",
        })
        rows.push({ id: agent.id, stopped: true })
      }
      if (rows.length) noteEvent("runs")
      return json(res, 200, {
        object: "gots.agents_stop",
        session_id: session,
        agents: rows,
        stopped: rows.length,
      })
    }
    // #470's card stops one child, by the child's own session id (`delegation.stop`'s route). Never
    // a 404 for an unknown agent or session: the app reads a 404 as a host without the route.
    const sessionAgentStop =
      /^\/api\/plugins\/gots\/sessions\/([^/]+)\/agents\/([^/]+)\/stop$/.exec(url.pathname)
    if (PLUGIN && !profile && req.method === "POST" && sessionAgentStop) {
      const session = decodeURIComponent(sessionAgentStop[1])
      const agentId = decodeURIComponent(sessionAgentStop[2])
      const agent = (delegations.get(session) ?? []).find((one) => one.id === agentId)
      if (!agent || agent.status !== "running")
        return json(res, 200, {
          object: "gots.agent_stop",
          session_id: session,
          agent_id: agentId,
          stopped: false,
          reason: "That subagent isn't running any more.",
        })
      stoppedDelegations.add(agentId)
      // Its row reads stopped from here: the steps it had left never land, and its card draws the
      // host's own end rather than the one the tap remembers.
      Object.assign(agent, {
        ended_at: Date.now() / 1000,
        end_reason: "interrupted",
        status: "stopped",
      })
      noteEvent("runs")
      return json(res, 200, {
        object: "gots.agent_stop",
        session_id: session,
        agent_id: agentId,
        stopped: true,
      })
    }
    // Hermes's own route for a question (0.22.5 and newer): one prompt at a time, answered with
    // exactly `{ request_id, execution_generation, answer }`. The plugin's route below is the
    // older call-as-a-whole one; both settle the same wait.
    const runClarifyRoute = /^\/v1\/runs\/([^/]+)\/clarify$/.exec(url.pathname)
    if (!profile && req.method === "POST" && runClarifyRoute) {
      const { request_id, answer } = await readBody(req)
      const pending = pendingPrompts.get(request_id)
      if (!pending)
        return json(res, 404, {
          error: { message: `Run has no pending question: ${request_id ?? ""}` },
        })
      pending({ answer: typeof answer === "string" ? answer : String(answer ?? "") })
      if (LIVE_CLARIFY) await sleep(CLARIFY_REPLY_MS)
      return json(res, 200, {
        object: "hermes.clarify_response",
        run_id: runClarifyRoute[1],
        request_id,
        resolved: true,
      })
    }
    const clarifyRoute = /^\/api\/plugins\/gots\/runs\/([^/]+)\/clarify$/.exec(url.pathname)
    if (PLUGIN && !profile && req.method === "POST" && clarifyRoute) {
      const pending = pendingClarifies.get(clarifyRoute[1])
      const { clarify_id, answers, outcome } = await readBody(req)
      if (!pending || (clarify_id && clarify_id !== pending.clarify_id))
        return json(res, 409, {
          error: { message: `Run has no pending question: ${clarifyRoute[1]}` },
        })
      // A missing or blank answer is a skipped question.
      const given = Object.fromEntries(
        Object.entries(answers ?? {}).map(([k, v]) => [
          k,
          Array.isArray(v)
            ? v.filter(Boolean).length
              ? v.filter(Boolean)
              : null
            : String(v ?? "").trim() || null,
        ]),
      )
      pending.resolve({
        answers: given,
        outcome: outcome === "cancelled" ? "cancelled" : "submitted",
      })
      return json(res, 200, {
        object: "gots.clarify_response",
        run_id: clarifyRoute[1],
        clarify_id: pending.clarify_id,
        resolved: true,
      })
    }
    // The plugin settles an approval a Bot Chat's turn waits on (`plugin/bot_chat.py`, ADR 0253): a
    // delivered run has no admission for Hermes's own route, so the app falls through to this one.
    // The mock runs no Bot Chat, so nothing is ever held here and the answer is the refusal a gone
    // approval gets.
    const approvalRoute = /^\/api\/plugins\/gots\/runs\/([^/]+)\/approval$/.exec(url.pathname)
    if (PLUGIN && !profile && req.method === "POST" && approvalRoute) {
      return json(res, 409, {
        error: { message: `That approval isn't waiting any more: ${approvalRoute[1]}` },
      })
    }
    // The plugin holds a call's answers and gives each to Hermes the moment its prompt opens
    // (`plugin/clarify_answers.py`), whether or not any app is open: a prompt whose question isn't
    // the next held one, a run that ended or an answer taken elsewhere stops the hold.
    const answersRoute = /^\/api\/plugins\/gots\/runs\/([^/]+)\/answers$/.exec(url.pathname)
    if (PLUGIN && !profile && answersRoute) {
      const runId = answersRoute[1]
      if (req.method === "GET")
        return json(
          res,
          200,
          heldAnswers.get(runId)?.view() ?? {
            object: "gots.clarify_answers",
            run_id: runId,
            state: "none",
          },
        )
      if (req.method === "POST") {
        const { answers } = await readBody(req)
        if (!Array.isArray(answers) || !answers.length)
          return json(res, 400, { error: { message: "answers must be a non-empty list" } })
        heldAnswers.get(runId)?.cancel()
        const held = holdAnswers(runId, answers)
        heldAnswers.set(runId, held)
        return json(res, 202, held.view())
      }
    }
    if (
      PLUGIN &&
      !profile &&
      req.method === "POST" &&
      url.pathname === "/api/plugins/gots/dictation/warm"
    ) {
      return json(res, 200, {
        object: "gots.dictation_warm",
        warmed: DICTATION !== "off",
        ms: 0,
      })
    }
    const dictationLive = /^\/api\/plugins\/gots\/dictation\/([^/]+)\/live\/(start|frame|finish)$/.exec(url.pathname)
    if (PLUGIN && !profile && req.method === "POST" && dictationLive) {
      const take = decodeURIComponent(dictationLive[1])
      const action = dictationLive[2]
      if (action === "start") {
        const { provider } = await readBody(req)
        if (dictationAnswer().live?.provider !== provider || dictationTakes.size)
          return json(res, 409, { error: { message: "Live transcription is unavailable." } })
        Object.assign(dictationTake(take), { live: true, provider, frames: 0, bytes: 0 })
        return json(res, 200, { provider })
      }
      const held = dictationTakes.get(take)
      if (!held?.live) return json(res, 409, { error: { message: "This live take has ended." } })
      if (action === "frame") {
        const data = await readRaw(req)
        if (Number(url.searchParams.get("index")) !== held.frames || !data.length)
          return json(res, 409, { error: { message: "Frame missing." } })
        held.bytes += data.length
        held.at = Date.now()
        const index = held.frames++
        const text = DICTATION_HEARD.split(" ").slice(0, held.frames).join(" ")
        return json(res, 200, { index, text })
      }
      const body = await readBody(req)
      if (body.frames !== held.frames) return json(res, 409, { error: { message: "Frame missing." } })
      dictationTakes.delete(take)
      const heard = held.frames ? DICTATION_HEARD : ""
      return json(res, 200, {
        text: heard, heard, ms: held.bytes / 32, level: speech.level, cleaned: false,
        provider: held.provider, model: held.provider === "openai" ? "gpt-live-transcribe" : held.provider === "elevenlabs" ? "scribe_v2_realtime" : providerModel("xai"),
      })
    }
    const dictationPiece = /^\/api\/plugins\/gots\/dictation\/([^/]+)\/piece$/.exec(url.pathname)
    if (PLUGIN && !profile && req.method === "POST" && dictationPiece) {
      const take = decodeURIComponent(dictationPiece[1])
      const index = Number(url.searchParams.get("index") ?? -1)
      if (!Number.isInteger(index) || index < 0)
        return json(res, 400, { error: { message: "A Piece needs its index in the take." } })
      const data = await readRaw(req)
      if (!data.length) return json(res, 400, { error: { message: "The recording is empty." } })
      if (DICTATION === "off")
        return json(res, 409, {
          error: { message: "No speech provider on this host can hear a take." },
        })
      if (dictationTakes.size && !dictationTakes.has(take))
        return json(res, 409, { error: { message: "This bot is already hearing a take." } })
      const held = dictationTake(take)
      if (!held.pieces.has(index)) {
        held.pieces.set(index, { bytes: data.length, ms: Number(url.searchParams.get("ms") ?? 0) || 0 })
        held.order.push(index)
      }
      dictationClips.push({
        take,
        index,
        bytes: data.length,
        type: req.headers["content-type"],
        hint: url.searchParams.get("hint"),
        vocabulary: url.searchParams.getAll("vocabulary"),
      })
      return json(res, 202, { object: "gots.dictation_piece", take, index })
    }
    const dictationConfirm = /^\/api\/plugins\/gots\/dictation\/([^/]+)\/confirm$/.exec(url.pathname)
    if (PLUGIN && !profile && req.method === "POST" && dictationConfirm) {
      const take = decodeURIComponent(dictationConfirm[1])
      const body = await readBody(req).catch(() => ({}))
      const count = Number(body?.pieces)
      if (!Number.isInteger(count) || count < 1)
        return json(res, 400, {
          error: { message: "A Confirm needs the number of Pieces the take has." },
        })
      const held = dictationTakes.get(take)
      const missing = [...Array(count).keys()].filter((index) => !held?.pieces.has(index))
      if (missing.length)
        return json(res, 409, {
          error: { message: "The host is missing Pieces." },
          missing,
        })
      if (held && !held.refused && dictationRefusals > 0) {
        // A dropped upload, as the refusal names it: the app sends exactly this Piece again.
        held.refused = true
        dictationRefusals -= 1
        dictationMissing.push({ take, missing: [count - 1] })
        return json(res, 409, {
          error: { message: "The host is missing Pieces." },
          missing: [count - 1],
        })
      }
      const ms = held.order.reduce((total, index) => total + (held.pieces.get(index)?.ms ?? 0), 0)
      const heard = dictationWords(held)
      const route = heardBy()
      // Every take is tidied at the bot's stored level, a vendor's included (ADR 0263): the Confirm
      // runs the Cleanup on the words whichever route heard them, and `none` is the level that names
      // the words as they came.
      const level = speech.level
      if (DICTATION === "fail")
        return json(res, 502, {
          error: { message: "Local transcription failed: the model ran out of memory." },
        })
      if (DICTATION_TIDY === "hang") return new Promise(() => {})
      await new Promise((resolve) => setTimeout(resolve, dictationConfirmMs))
      // A cleanup that fails or finds nothing to change lands the words as they were heard; the
      // level is still named, and `cleaned` says which of the two happened (ADR 0074).
      const cleaned = DICTATION_TIDY === "ok" && level !== "none" && Boolean(heard)
      const text = cleaned ? tidyWhole(heard) : heard
      dictationTakes.delete(take)
      const answer = {
        object: "gots.dictation",
        text,
        heard,
        ms,
        level,
        cleaned,
        provider: route.name,
        // The model that actually heard it (ADR 0082): this host's own for a take it heard, else the
        // provider's as its own settings or Hermes's defaults state it.
        model: route.cloud ? providerModel(route.name) : "base",
      }
      dictationConfirms.push({ take, pieces: count, level, cleaned })
      return json(res, 200, answer)
    }
    const dictationCancel = /^\/api\/plugins\/gots\/dictation\/([^/]+)$/.exec(url.pathname)
    if (PLUGIN && !profile && req.method === "DELETE" && dictationCancel) {
      const removed = dictationTakes.delete(decodeURIComponent(dictationCancel[1]))
      return json(res, 200, { object: "gots.dictation_cancelled", removed })
    }
    const sttKey = /^\/api\/plugins\/gots\/stt\/key(?:\/([^/]+))?$/.exec(url.pathname)
    if (PLUGIN && !profile && sttKey) {
      const body = req.method === "POST" ? await readBody(req).catch(() => ({})) : {}
      const name = decodeURIComponent(sttKey[1] ?? String(body?.provider ?? ""))
      if (!STT_PROVIDERS.includes(name))
        return json(res, 400, { error: { message: `${name || "No provider"} takes no API key from this page.` } })
      if (req.method === "POST") {
        if (typeof body.key !== "string" || !body.key.trim())
          return json(res, 400, { error: { message: "A key can't be empty." } })
        STT_KEYS_SET.add(name)
      } else if (req.method === "DELETE") STT_KEYS_SET.delete(name)
      else return json(res, 405, {})
      return json(res, 200, { object: "gots.stt", stt: sttReading() })
    }
    // A speech provider's address (plugin/speech.py's `write_base_url`, ADR 0256): the `base_url` in
    // the provider's own `stt.<name>` block, for the four whose runtime reads one. An empty address
    // takes the key out again, and a provider outside those four is refused in a sentence.
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/stt/base-url") {
      if (req.method !== "POST") return json(res, 405, {})
      const body = await readBody(req).catch(() => ({}))
      const name = typeof body?.provider === "string" ? body.provider.trim() : ""
      if (!STT_BASE_URL_PROVIDERS.includes(name))
        return json(res, 400, {
          error: { message: `${name || "That provider"} takes its address from Hermes itself.` },
        })
      if (typeof body?.base_url !== "string")
        return json(res, 400, { error: { message: "Body needs a provider and a base URL." } })
      const url = body.base_url.trim()
      if (url && !/^[a-z][a-z0-9+.-]*:\/\/[^/\s]+/i.test(url) && !url.includes("{"))
        return json(res, 400, { error: { message: "base_url must include scheme and host" } })
      if (url) sttBaseUrls.set(name, url)
      else sttBaseUrls.delete(name)
      return json(res, 200, { object: "gots.stt", stt: sttReading() })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/stt") {
      if (req.method === "POST") {
        const body = await readBody(req).catch(() => ({}))
        const key = body?.key
        const known = typeof key === "string" && (key === "stt.provider" || key in STT_DEFAULTS)
        if (!known)
          return json(res, 400, {
            error: { message: `${String(key)} isn't a speech setting this page can write.` },
          })
        // A null clears the key, so the file holds nothing and the row reads the host's default
        // again — one key alone, as the plugin writes it.
        if (body.value === null || body.value === undefined) delete stt.values[key]
        else if (key === "stt.provider") {
          const name = typeof body.value === "string" ? body.value.trim() : ""
          if (!STT_WRITABLE.includes(name))
            return json(res, 400, { error: { message: "That isn't a provider this host declares." } })
          stt.values[key] = name
        } else if (typeof STT_DEFAULTS[key] === "number") {
          if (typeof body.value !== "number" || Number.isNaN(body.value))
            return json(res, 400, { error: { message: `${key} takes a number.` } })
          stt.values[key] = body.value
        } else if (typeof STT_DEFAULTS[key] === "boolean") {
          if (typeof body.value !== "boolean")
            return json(res, 400, {
              error: { message: `${key} is a switch, so its value is true or false.` },
            })
          stt.values[key] = body.value
        } else {
          if (typeof body.value !== "string")
            return json(res, 400, { error: { message: `${key} takes text.` } })
          stt.values[key] = body.value
        }
        // The model is the one key the rest of the mock reads: the pick's own rows follow it.
        if (key === "stt.local.model") speech.model = stt.values[key] ?? STT_DEFAULTS[key]
        return json(res, 200, { object: "gots.stt", stt: sttReading() })
      }
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/speech/probe") {
      if (req.method === "POST") {
        await readBody(req).catch(() => ({}))
        speech.probe = { ...SPEECH_MEASURED }
        return json(res, 200, { object: "gots.speech", speech: speechReading() })
      }
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/speech") {
      if (req.method === "GET")
        return json(res, 200, { object: "gots.speech", speech: speechReading() })
      if (req.method === "POST") {
        const body = await readBody(req).catch(() => ({}))
        if (!("model" in body) && !("cleanup_model" in body) && !("cleanup_level" in body))
          return json(res, 400, {
            error: { message: "Body needs a model, a cleanup_model or a cleanup_level." },
          })
        if ("model" in body) {
          const name = typeof body.model === "string" ? body.model.trim().toLowerCase() : ""
          const entry = SPEECH_MODELS.find((one) => one.name === name)
          if (!entry)
            return json(res, 400, {
              error: {
                message: `${String(body.model ?? "")} isn't a speech model this host can use.`,
              },
            })
          speech.model = entry.name
        }
        if ("cleanup_model" in body) {
          const pick = body.cleanup_model
          if (
            pick !== null &&
            (typeof pick?.provider !== "string" || typeof pick?.model !== "string")
          )
            return json(res, 400, {
              error: { message: "The cleanup model needs a provider and a model" },
            })
          // The host checks the pick the way it checks its own model, and only where it grants the
          // plugin the override permission: a refused pick leaves the one in place.
          if (pick !== null && !RESEARCH_WRITERS)
            return json(res, 403, { error: { message: SPEECH_DENIED } })
          speech.cleanup = pick === null ? null : { provider: pick.provider, model: pick.model }
        }
        if ("cleanup_level" in body) {
          const level = typeof body.cleanup_level === "string" ? body.cleanup_level.trim().toLowerCase() : ""
          if (!["none", "light", "medium", "high"].includes(level))
            return json(res, 400, {
              error: { message: "cleanup_level must be one of none, light, medium, high" },
            })
          speech.level = level
        }
        return json(res, 200, { object: "gots.speech", speech: speechReading() })
      }
    }
    const attachmentRoute = /^\/api\/plugins\/gots\/sessions\/([^/]+)\/attachments$/.exec(
      url.pathname,
    )
    if (PLUGIN && !profile && req.method === "POST" && attachmentRoute) {
      const data = await readRaw(req)
      if (!data.length) return json(res, 400, { error: { message: "The file is empty." } })
      const dir = join(tmpdir(), "mock-hermes-attachments", basename(attachmentRoute[1]))
      mkdirSync(dir, { recursive: true })
      const name = basename(url.searchParams.get("name") || "file")
      let path = join(dir, name)
      for (let n = 2; existsSync(path); n++)
        path = join(dir, name.replace(/(\.[^.]*)?$/, `-${n}$1`))
      writeFileSync(path, data)
      return json(res, 200, {
        object: "gots.attachment",
        name: basename(path),
        path,
        size: data.length,
      })
    }
    const pendingRoute =
      /^\/api\/plugins\/gots\/sessions\/([^/]+)\/pending(?:\/([^/]+)\/discard)?$/.exec(url.pathname)
    if (PLUGIN && !profile && pendingRoute) {
      const id = decodeURIComponent(pendingRoute[1])
      const held = pendingOf(id)
      if (!pendingRoute[2] && req.method === "GET") return json(res, 200, pendingView(held))
      if (pendingRoute[2] && req.method === "POST") {
        if (pendingRoute[2] !== held.lost)
          return json(res, 409, {
            error: { message: "That turn isn't waiting to be discarded any more." },
          })
        held.items = []
        held.lost = null
        held.running = true
        noteEvent("runs", id)
        noteEvent("session", id)
        return json(res, 200, { object: "gots.pending.discarded", ...pendingView(held) })
      }
      return json(res, 405, { error: { message: "Method not allowed" } })
    }
    const queueRoute =
      /^\/api\/plugins\/gots\/sessions\/([^/]+)\/queue(?:\/([^/]+)\/(remove|send|steer))?$/.exec(
        url.pathname,
      )
    if (PLUGIN && !profile && queueRoute) {
      const id = decodeURIComponent(queueRoute[1])
      const queue = queueOf(id)
      if (req.method === "GET") return json(res, 200, queueView(id))
      if (req.method !== "POST") return json(res, 405, { error: { message: "Method not allowed" } })
      if (!queueRoute[2]) {
        const { text, attachments, body } = await readBody(req)
        if (!Array.isArray(body?.input) || !body.input.length)
          return json(res, 400, { error: { message: "body.input must hold the message" } })
        const { input: _input, ...template } = body
        queue.template = { ...template, session_id: id }
        queue.authorization = req.headers.authorization
        // The url too: a queued turn records the model it ran under its own profile.
        queue.url = req.url
        const item = {
          id: `q_${randomUUID().replace(/-/g, "").slice(0, 20)}`,
          text: String(text ?? ""),
          attachments: attachments ?? [],
          created_at: Date.now(),
          body: { ...body, session_id: id },
        }
        queue.items.push(item)
        noteEvent("session", id)
        setTimeout(() => pumpQueue(id), 50)
        return json(res, 200, {
          object: "gots.queued",
          item: { ...item, body: undefined, run_id: null, sent_at: null, error: null },
        })
      }
      const index = queue.items.findIndex((item) => item.id === queueRoute[2])
      if (queueRoute[3] === "remove") {
        if (index >= 0) queue.items.splice(index, 1)
        noteEvent("session", id)
        return json(res, 200, { object: "gots.queue.removed", removed: index >= 0 })
      }
      if (index < 0)
        return json(res, 404, { error: { message: "That message isn't waiting any more." } })
      if (queueRoute[3] === "send") {
        const [item] = queue.items.splice(index, 1)
        queue.items.unshift({ ...item, error: undefined })
        queue.resumedAt = Date.now()
        setTimeout(() => pumpQueue(id), 50)
        return json(res, 200, queueView(id))
      }
      const running = sessionRuns(id).findLast((run) => run.status === "running" && !run.stopped)
      if (!running)
        return json(res, 409, {
          error: { message: "The reply isn't running, so it can't be steered." },
        })
      const item = queue.items[index]
      if (item.attachments?.length)
        return json(res, 409, { error: { message: "Only text can steer a reply." } })
      queue.items.splice(index, 1)
      running.pendingSteer = running.pendingSteer
        ? `${running.pendingSteer}\n${item.text}`
        : item.text
      const event = {
        event: "run.steered",
        run_id: running.id,
        timestamp: Date.now() / 1000,
        accepted: true,
        seq: running.seq++,
      }
      running.events.push(event)
      for (const listener of running.listeners) listener(event)
      noteEvent("session", id)
      return json(res, 200, {
        object: "gots.queue.steered",
        id: item.id,
        run_id: running.id,
        text: item.text,
      })
    }
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/runs/live") {
      const sessions = {}
      const run_ids = {}
      // A session in a gap is answered as if nothing of it were known, which is what a host's
      // answer missing a working run looks like to the app.
      const gapped = (sessionId) => (runGaps.get(sessionId) ?? 0) > Date.now()
      for (const [runId, run] of runs.entries()) {
        if (!run.sessionId || !["running", "waiting_for_approval"].includes(run.status)) continue
        // Keyed by the run's own session unless the fix is on: the chat's lookups go by the id it
        // started with (stream.py `chat_session` walks compression for its session events), never
        // the live tip's.
        const sessionId = ROOT_RUN_IDS ? chatSessionOf(run.sessionId) : run.sessionId
        if (gapped(sessionId)) continue
        if (sessions[sessionId] !== "waiting_for_approval") {
          sessions[sessionId] = run.status
          run_ids[sessionId] = runId
        }
      }
      // When each chat's run really ended: the newest ended run of a session nothing of still works
      // (no run in flight, no wake turn owed) — the plugin's own judgement in `alerts.py`, which the
      // app's unread dot reads. A session in a gap is left out too, as the run maps are.
      const ended = {}
      for (const run of runs.values()) {
        if (!run.sessionId || !run.endedAt) continue
        const sessionId = ROOT_RUN_IDS ? chatSessionOf(run.sessionId) : run.sessionId
        if (gapped(sessionId) || sessions[sessionId]) continue
        if ((wakePending.get(sessionId) ?? 0) > 0) continue
        if (!(ended[sessionId] >= run.endedAt)) ended[sessionId] = run.endedAt
      }
      // Why each session waits: its run's questions or approval, else a plan to review.
      const waiting = {}
      for (const run of runs.values()) {
        if (!run.sessionId || run.status !== "waiting_for_approval") continue
        const sessionId = ROOT_RUN_IDS ? chatSessionOf(run.sessionId) : run.sessionId
        if (gapped(sessionId)) continue
        if (run.clarify)
          waiting[sessionId] = { kind: "question", count: run.clarify.questions?.length || 1 }
        else
          waiting[sessionId] ??= {
            kind: "approval",
            ...(run.approval?.command ? { command: run.approval.command } : {}),
          }
      }
      for (const record of projectSessions.values())
        if (record.plan_pending) waiting[record.session_id] ??= { kind: "plan" }
      // AFK's own wait: a session whose run ended without finishing, or one a restart adopted.
      for (const [projectId, why] of afkStalled) {
        const session = afkSessionId(projectId)
        if (!projectSessions.has(session) || sessions[session]) continue
        waiting[session] = { kind: "stalled", reason: why }
      }
      for (const [id, reason] of Object.entries(waiting)) {
        const record = projectSessions.get(id)
        const name = record && mockProjects().find((p) => p.id === record.project_id)?.name
        if (name) reason.project = name
      }
      // What is still owed a wake turn: the turn over and the wake not yet posted (`waking`), keyed
      // like the runs above.
      const waking = {}
      for (const [id, count] of wakePending) {
        if (count > 0) waking[ROOT_RUN_IDS ? chatSessionOf(id) : id] = count
      }
      return json(res, 200, { object: "gots.runs", sessions, run_ids, waiting, waking, ended })
    }
    // Dev only: POST { remove: [ids] } takes chats out of the plugin's list, and { chats } puts the list
    // back to what a flow says it is. The list is one the mock keeps between flows, so a flow that seeds
    // a bot's **Main** leaves every later flow's device reading a second Main for its bot — a state the
    // app has no rule for. A flow that writes one here takes it out again when it is done with it.
    if (url.pathname === "/__mock/chats" && req.method === "POST") {
      const { chats, remove = [] } = await readBody(req)
      if (chats !== undefined && (typeof chats !== "object" || chats === null))
        return json(res, 400, { error: { message: "chats must be an object" } })
      const store = chatStore("")
      if (chats) {
        store.clear()
        for (const [id, entry] of Object.entries(chats)) store.set(id, entry)
      }
      for (const id of remove) store.delete(id)
      noteEvent("chats")
      return json(res, 200, { object: "gots.chats", count: store.size })
    }
    // Dev only: POST { session, ms } makes runs/live answer without a session for that long — a host
    // whose answer misses a working run, which is the gap the app must never read as an end.
    if (url.pathname === "/__mock/run-gap" && req.method === "POST") {
      const { session: sessionId, ms = 0 } = await readBody(req)
      if (!sessionId) return json(res, 400, { error: { message: "session is required" } })
      const until = Date.now() + (Number(ms) || 0)
      runGaps.set(sessionId, until)
      return json(res, 200, { ok: true, session: sessionId, until })
    }
    // Dev only: POST { session_id } mints the reply link a finished run's tray entry would carry, so
    // the reply route can be tried by hand with curl.
    if (url.pathname === "/__mock/push-reply" && req.method === "POST") {
      const { session_id: sessionId } = await readBody(req)
      if (!sessionId) return json(res, 400, { error: { message: "session_id is required" } })
      const token = randomBytes(32).toString("base64url")
      pushReplies.set(token, { sessionId })
      return json(res, 200, { url: `http://localhost:${PORT}/api/plugins/gots/push/reply/${token}` })
    }
    // Dev only: POST { delay } is how long runs/live keeps naming an owed wake before the mock
    // posts the wake turn — the plugin's sweep and post, held open long enough for a flow to watch
    // the window. 0 (the default) posts at once, as the mock always did.
    if (url.pathname === "/__mock/wake" && req.method === "POST") {
      const { delay = 0 } = await readBody(req)
      wakeDelayMs = Number(delay) || 0
      return json(res, 200, { ok: true, delay: wakeDelayMs })
    }
    // Dev only: POST { session_id, rows } writes a session's transcript, the way Hermes's session DB
    // holds one — what a screen reading the host draws, and what a seed must write instead of the
    // device's own copy. `timestamp` is Hermes's own unit, seconds.
    if (url.pathname === "/__mock/transcript" && req.method === "POST") {
      const { session_id: sessionId, rows = [] } = await readBody(req)
      if (!sessionId) return json(res, 400, { error: { message: "session_id is required" } })
      transcripts.set(
        sessionId,
        rows.map((row) => ({ id: ++lastRowId, session_id: sessionId, ...row })),
      )
      return json(res, 200, { session_id: sessionId, rows: rows.length })
    }
    // Dev only: POST { session, text?, queued? } makes a session's queue look like one a restart
    // lost — the lost turn and the inputs fenced behind it (`plugin/pending.py`) — or { session,
    // reset: true } clears it again, since the mock keeps its state between flows.
    if (url.pathname === "/__mock/pending" && req.method === "POST") {
      const {
        session,
        text = "a turn the server lost",
        queued = ["the older message behind it"],
        reset = false,
      } = await readBody(req)
      if (!session) return json(res, 400, { error: { message: "session is required" } })
      if (reset) pendingQueues.delete(session)
      else
        pendingQueues.set(session, {
          lost: "lost_1",
          items: [
            { id: "lost_1", text },
            ...queued.map((one, place) => ({ id: `held_${place + 1}`, text: one })),
          ],
        })
      noteEvent("runs", session)
      return json(res, 200, pendingView(pendingOf(session)))
    }
    // Dev only: POST { project_id, reason } makes the project's claimed task stalled — its session
    // waiting with that reason, the way a failed run or a restart leaves it — and { reset: true }
    // clears every project's, which a flow that repeats needs since the mock keeps its state.
    if (url.pathname === "/__mock/afk" && req.method === "POST") {
      const { project_id: projectId, reason, reset = false } = await readBody(req)
      if (reset) {
        afkStalled.clear()
      } else if (typeof reason === "string") {
        // Only a write that names a stop stalls the task, which is what drives a stalled session
        // without a real run.
        afkStalled.set(projectId, reason)
      }
      return json(res, 200, { ok: true })
    }
    if (url.pathname === "/__mock/canvas" && req.method === "POST") {
      // A canvas a flow can visit without a bot having written it: the page is the fixture's, so
      // what the visit fetches is the asks that page carries and nothing else.
      const { fixture } = await readBody(req)
      const seeded = seedCanvas(CANVASES, fixture)
      if (!seeded) return json(res, 404, { error: { message: `the mock has no canvas ${fixture}` } })
      // A canvas made on the host is news to every device drawing the list.
      noteEvent("canvas", seeded.session_id)
      return json(res, 200, { object: "gots.canvas", id: seeded.id })
    }
    if (url.pathname === "/__mock/skills" && req.method === "POST") {
      skillSwitched.clear()
      skillRemoved.clear()
      return json(res, 200, { object: "list", data: skillRows() })
    }
    if (url.pathname === "/__mock/mcp" && req.method === "POST") {
      // Dev only: puts back every MCP server a flow has removed and takes away every one a flow has
      // added, so the rest of the suite still finds the mock's whole list. The values an add wrote
      // are put back to the one the mock holds from the start, for the same reason.
      mcpRemoved.clear()
      mcpAdded.clear()
      mcpEnv.clear()
      mcpEnv.set("SLACK_SIGNING_SECRET", "already-found-once")
      mcpEnv.set("GITHUB_TOKEN", "ghp-already-found-once")
      mcpBlocks.clear()
      for (const [name, block] of mcpBlocksSeed) mcpBlocks.set(name, block)
      mcpAccessFlows.clear()
      mcpGranted.clear()
      return json(res, 200, { object: { servers: mcpRows() } })
    }
    if (url.pathname === "/__mock/dictation" && req.method === "GET") {
      return json(res, 200, {
        clips: dictationClips,
        confirms: dictationConfirms,
        refusals: dictationMissing,
        confirm_ms: dictationConfirmMs,
        takes: [...dictationTakes.values()].map((held) => ({
          take: held.take,
          order: held.order,
        })),
      })
    }
    if (url.pathname === "/__mock/dictation-confirm-ms" && req.method === "POST") {
      const { ms } = await readBody(req)
      dictationConfirmMs = confirmDelay(ms, dictationConfirmMs)
      return json(res, 200, { ok: true, confirm_ms: dictationConfirmMs })
    }
    if (url.pathname === "/__mock/dictation-refuse" && req.method === "POST") {
      const { count = 0 } = await readBody(req)
      dictationRefusals = Math.max(0, Number(count) || 0)
      return json(res, 200, { ok: true, refusals: dictationRefusals })
    }
    if (url.pathname === "/__mock/dictation-tidy" && req.method === "POST") {
      const { mode = "ok" } = await readBody(req)
      DICTATION_TIDY = ["ok", "fail", "hang"].includes(mode) ? mode : "ok"
      return json(res, 200, { ok: true, tidy: DICTATION_TIDY })
    }
    // Dev only: POST { outcome } ends every pending approval without the app. "timeout" is a host
    // with the plugin (the run says so and carries on); "lost" one without it, which keeps the
    // stale request on the run's status and refuses an answer with approval_not_pending.
    if (url.pathname === "/__mock/approvals" && req.method === "POST") {
      const { outcome } = await readBody(req)
      for (const [id, resolve] of [...pendingApprovals]) {
        if (outcome === "lost") pendingApprovals.delete(id)
        else resolve("timeout")
      }
      return json(res, 200, { ok: true })
    }
    // Dev only: POST { outcome } ends every run's pending question without the app. Its window
    // closed on the user ("timed_out"), so the run carries on with no answer.
    if (url.pathname === "/__mock/clarify" && req.method === "POST") {
      const { outcome = "timed_out" } = await readBody(req)
      for (const { resolve } of [...pendingClarifies.values()]) resolve({ answers: {}, outcome })
      // A client on Hermes's own route waits on one prompt, which this ends the same way.
      for (const resolve of [...pendingPrompts.values()]) resolve({ timeout: true })
      return json(res, 200, { ok: true })
    }
    // Dev only: POST puts the bot's three files back, so a flow that edits or deletes one starts
    // from the same three the next flow reads.
    if (url.pathname === "/__mock/profile-files" && req.method === "POST") {
      PROFILE_FILES.splice(0, PROFILE_FILES.length, ...FRESH_PROFILE_FILES())
      return json(res, 200, { object: "gots.profile-files", files: PROFILE_FILES })
    }
    // Dev only: POST { fail } makes the plugin's read of a session's pull requests fail, like a
    // host that can't reach GitHub (also from the start, with MOCK_PRS_FAIL=1).
    if (url.pathname === "/__mock/prs" && req.method === "POST") {
      const { fail, session, checks } = await readBody(req)
      // `{ session, checks }` moves a session's live pull request's checks with no turn and no
      // event, as GitHub does when a check finishes: nothing on the host says it happened.
      if (session !== undefined) {
        const workspace = projectSessions.get(String(session))
        if (!workspace) return json(res, 404, { error: { message: "No such session." } })
        workspace.checksOverride = checks ?? undefined
        return json(res, 200, { ok: true })
      }
      PRS_FAIL = !!fail
      return json(res, 200, { ok: true })
    }
    // Dev only: POST { ms } sets how long after a chat's opener Hermes's background title lands
    // (2000 by default), for a flow whose chat must meet a title that lands late.
    if (url.pathname === "/__mock/title-delay" && req.method === "POST") {
      const { ms } = await readBody(req)
      const wait = Number(ms)
      titleDelayMs = Number.isFinite(wait) && wait >= 0 ? wait : TITLE_DELAY_MS
      return json(res, 200, { ok: true, ms: titleDelayMs })
    }
    // Dev only: POST lets the diagram reply past one of its two gates — the fence's closer, then the
    // words after it — so a flow reads the states it asserts instead of racing the stream's pace.
    // A release asked for before the turn reaches a gate is latched for it.
    if (url.pathname === "/__mock/diagram" && req.method === "POST") {
      const next = diagramWaiting.shift()
      if (next) next()
      else diagramReleased += 1
      return json(res, 200, { ok: true, waiting: diagramWaiting.length })
    }
    // Dev only: POST closes every open change stream, as a connection dying does. The changes are
    // logged all the same, so a stream that opens again replays them from the client's own cursor;
    // a flow holds the next one back with page.route to keep one from opening at all.
    if (url.pathname === "/__mock/events" && req.method === "POST") {
      for (const open of [...eventStreams]) open.end()
      return json(res, 200, { ok: true })
    }
    // Dev only: POST { session_id, rows, from } appends plain turns to a session's transcript, so a
    // flow can build a chat longer than one host page without running each of its turns.
    if (url.pathname === "/__mock/rows" && req.method === "POST") {
      const { session_id: sessionId, rows = 600, from = 1, data, compactions: marks } = await readBody(req)
      // A session the app hasn't opened yet has no transcript to append to; it starts empty.
      const stored = transcripts.get(sessionId) ?? []
      transcripts.set(sessionId, stored)
      // `data` is a transcript recorded from a real host, row for row: the shape a flow wants when the
      // point is what that session held, not what this mock would have written. Its own row ids come
      // with it — a record naming one of them is the only word on where a compaction's boundary is.
      if (Array.isArray(data)) {
        for (const row of data) stored.push({ ...row, session_id: sessionId })
        lastRowId = Math.max(lastRowId, ...data.map((row) => row.id ?? 0))
        if (Array.isArray(marks)) compactions.set(sessionId, marks)
        return json(res, 200, { ok: true, total: stored.length })
      }
      const base = stored.at(-1)?.timestamp ?? Date.now() / 1000
      for (let i = 0; i < rows; i++) {
        const n = from + i
        stored.push({
          id: ++lastRowId,
          session_id: sessionId,
          timestamp: base + (i + 1) / 1000,
          role: i % 2 ? "assistant" : "user",
          content: `Bulk ${n}: the archive's own order.`,
        })
      }
      return json(res, 200, { ok: true, total: stored.length })
    }
    // Dev only: POST { session_id, rows } compacts a session in place the way Hermes's does. What it
    // carried is re-emitted under fresh row ids with its payloads and timestamps untouched, behind the
    // task-list notice row compression writes at the boundary, and the rows before the tail are
    // archived — off the live transcript, carried by the display read, and superseded where a carried
    // copy stands for them, so a turn reads once. A device that already showed those turns meets them
    // again as new rows.
    if (url.pathname === "/__mock/compact" && req.method === "POST") {
      // `hidden: false` is the host that leaves nothing at the seam: the same archive and the same
      // carried tail, with no summary row and no task-list notice where the compaction ran — the
      // shape a real recording of it has, and the one no row of the transcript can date.
      const { session_id: sessionId, rows = 50, hidden = true } = await readBody(req)
      const stored = transcripts.get(sessionId)
      if (!stored) return json(res, 404, { error: { message: "Session not found" } })
      const tail = stored.slice(-Math.max(1, rows))
      const carried = new Set(tail)
      // A compaction rewrites the clock behind its seam: the rows it keeps live hold the times they
      // had, and the ones it archives are stamped with one earlier time, as a host whose archived
      // clock can't be trusted leaves them. The device floors them below the window itself, so the
      // order they come back in is the order the walk gave them — which is what a flow reads.
      const floor = Math.min(...stored.map((row) => row.timestamp)) - 60
      const archived = stored.map((row) =>
        carried.has(row)
          ? { ...row, archived: true, superseded: true }
          : { ...row, archived: true, timestamp: floor },
      )
      const ran = Date.now() / 1000
      // The summary opens the live context, stamped with the moment the compaction ran; Hermes
      // flags it `_compressed_summary`, which the API strips, so the plugin's mark names its row.
      const summary = hidden
        ? {
            id: ++lastRowId,
            session_id: sessionId,
            timestamp: ran,
            role: "user",
            content: [
              "[CONTEXT COMPACTION — REFERENCE ONLY] Earlier turns were compacted into the summary below.",
              "The mock's summary of what came before.",
              "",
              "--- END OF CONTEXT SUMMARY — respond to the message below, not the summary above ---",
            ].join("\n"),
          }
        : undefined
      const copies = tail.map((row) => ({ ...row, id: ++lastRowId }))
      const seam = hidden
        ? [
            summary,
            {
              id: ++lastRowId,
              session_id: sessionId,
              timestamp: ran,
              role: "user",
              // The host ships this row as a plain `user` row: its synthetic flag never reaches the
              // store, so no `display_kind` marks it and the app must read the seam off the text.
              content: [
                "[Your active task list was preserved across context compression]",
                "- [>] 4. Compaction note row (in_progress)",
                "",
                "[Skills pruned during compression — reload before acting on these tasks]",
                "The task list above crossed the compression boundary verbatim, but the skill " +
                  "instructions that governed it were pruned.",
              ].join("\n"),
            },
          ]
        : []
      transcripts.set(sessionId, [...archived, ...seam, ...copies])
      compactions.set(sessionId, [
        ...(compactions.get(sessionId) ?? []),
        { at: Math.round(ran * 1000), row: summary?.id },
      ])
      return json(res, 200, { ok: true, rows: copies.length, archived: archived.length })
    }
    // Dev only: POST { session, child } rotates a chat onto a child session the way Hermes's context
    // compression does. The child shares the lineage's rows: a read of either id sees root→tip, and
    // turns land in one transcript whichever id they were addressed with.
    if (url.pathname === "/__mock/compress" && req.method === "POST") {
      const { session, child } = await readBody(req)
      if (!session || !child) return json(res, 400, { error: { message: "session and child" } })
      compressed.set(session, child)
      const last = lastCalls.get(session)
      const rotated = [
        ...(compactions.get(session) ?? []),
        {
          at: Date.now(),
          ...(last?.prompt_tokens ? { tokens: last.prompt_tokens } : {}),
          ...(last?.context_length ? { window: last.context_length } : {}),
        },
      ]
      compactions.set(session, rotated)
      compactions.set(child, rotated)
      // The child shares the lineage's rows: a read of either id sees root→tip, and turns land in
      // one transcript whichever id they were addressed with.
      if (!transcripts.has(session)) transcripts.set(session, [])
      transcripts.set(child, transcripts.get(session))
      chatTitles.set(child, chatTitles.get(session) ?? "Compressed")
      return json(res, 200, { ok: true, session, child })
    }
    /**
     * One session's pull requests as the plugin answers them. The live one's state follows the
     * turns: "merge" merges it, "close" closes it, "break" fails its checks, "pending" runs them.
     */
    const prsOf = (id) => {
      const workspace = projectSessions.get(id)
      if (PRS_FAIL)
        return { status: 502, body: { error: { message: "Couldn't reach GitHub from the server." } } }
      const turns = userTurns(id)
      const said = (word) => turns.some((r) => new RegExp(word, "i").test(r.content))
      const pendingTurn = turns.findLast((r) => /pending/i.test(r.content))
      const checksRunning =
        pendingTurn && Date.now() / 1000 - pendingTurn.timestamp < PENDING_CHECK_S
      const live = (workspace?.prs ?? []).find((pr) => !pr.state)
      const state = !live
        ? null
        : workspace.closed || said("close")
          ? "closed"
          : workspace.personMerged || said("merge")
            ? "merged"
            : said("ready")
              ? "open"
              : "draft"
      const prs = (workspace?.prs ?? []).map((pr) => ({
        repo: pr.repo,
        number: pr.number,
        title: pr.title,
        url: pr.url,
        state: pr.state ?? state,
        // A finished pull request's checks don't matter any more, so only the live one has them.
        checks: pr.state
          ? null
          : (workspace.checksOverride ??
            (said("break") ? "failure" : checksRunning ? "pending" : "success")),
      }))
      // Like the plugin: a merge of the live one resolves the session in the chat list, once.
      if (state === "merged" && !workspace.mergeResolved) {
        workspace.mergeResolved = true
        for (const [chatId, entry] of pluginChats)
          if (entry.value?.hermesSessionId === id && !entry.value.resolvedAt)
            pluginChats.set(chatId, {
              at: Math.max(Date.now(), entry.at + 1),
              value: { ...entry.value, resolvedAt: Date.now() },
            })
      }
      return { status: 200, body: { object: "gots.prs", prs } }
    }
    // Every named session's pull requests in one read, which is how the Code screen asks.
    if (PLUGIN && !profile && url.pathname === "/api/plugins/gots/prs" && req.method === "GET") {
      const asked = url.searchParams.getAll("session")
      if (!asked.length) return json(res, 400, { error: { message: "Missing session" } })
      const prs = {}
      const unread = []
      for (const id of asked) {
        const answer = prsOf(id)
        if (answer.status !== 200 || !projectSessions.has(id)) unread.push(id)
        else prs[id] = answer.body.prs
      }
      return json(res, 200, { object: "gots.prs", prs, unread })
    }
    const sessionRoute =
      /^\/api\/plugins\/gots\/sessions\/([^/]+)\/(workspace|workspace\/remove|mode|prs|library|close|closes|merge)$/.exec(
        url.pathname,
      )
    if (PLUGIN && !profile && sessionRoute) {
      const id = decodeURIComponent(sessionRoute[1])
      const route = sessionRoute[2]
      const workspace = projectSessions.get(id)
      // The worktree lines, word for word, and in plan mode the plan's shape (the plugin's _PLAN;
      // keep them the same).
      const worktreeLine = (record) =>
        record.repos.length === 1
          ? `You are working in a git worktree of ${record.repos[0].name} at ${record.repos[0].path} (branch ${record.branch}). Keep all work inside it.`
          : `You are working in git worktrees of this project's repos, all on branch ${record.branch}. Keep all work inside these directories:\n${record.repos.map((r, i) => `- ${r.name} at ${r.path}${i === 0 ? " (your current directory)" : ""}`).join("\n")}`
      // The plugin's library rule (prompt_builder._LIBRARY_RULES), word for word: it names no path,
      // because the folder is the tool's business.
      const LIBRARY_RULES = "**library_add** — the only way a file you made reaches the user: screenshots, images, charts, reports, markdown. Give it the file's path and one folder, kebab-case, named after the flow or change it belongs to (library-tab, library-tab-tree-view); the file keeps its own name, kebab-case, with its extension (dashboard-light.png). It creates the folder, moves the file and returns the new path; a bad name, or one already filed, is an error — fix it and call again. It owns the file handling: don't move, copy or rename anything yourself."
      // The session's own line, prompt_builder._scratch_line, under the last section.
      const scratchLine = (record) =>
        `For temporary or throwaway work, use "$HERMES_SAFE_ROOT/.scratch/${record.branch}" as your temporary directory. DO NOT place your files outside of it.`
      // Told the way the plugin builds it (ADR 0028), the fixed sections first and the session's
      // facts last: who Gots is, the guidelines, the tools, then the mode's block.
      const instructions = (record) =>
        [
          "# You are Gots!",
          GOTS_OPENING,
          "## Do",
          DO_RULES,
          "## Don't",
          DONT_RULES,
          "## Tools",
          LIBRARY_RULES,
          PR_INSTRUCTIONS,
          "## Media",
          MEDIA_RULES,
          record.mode === "plan" ? PLAN_INSTRUCTIONS : "",
          "## Current Session",
          worktreeLine(record),
          scratchLine(record),
        ]
          .filter(Boolean)
          .join("\n")
      const answer = (record) =>
        json(res, 200, {
          object: "gots.workspace",
          workspace: record,
          instructions: record ? instructions(record) : null,
          blocked: record
            ? blockedReason(
                mockProjects().find((p) => p.id === record.project_id),
                record,
              )
            : null,
        })
      if (route === "workspace" && req.method === "POST") {
        const { project_id, mode, repos } = await readBody(req)
        const project = mockProjects().find((p) => p.id === String(project_id ?? ""))
        if (!project) return json(res, 400, { error: { message: "No such project." } })
        const reason = blockedReason(project, workspace)
        if (reason) return json(res, 409, { error: { message: reason } })
        if (!workspace && project.folders.some((f) => f.status === "cloning"))
          return json(res, 409, {
            error: { message: "A repository is still being added to this project." },
          })
        const gitFolders = project.folders.filter((f) => f.git)
        if (!gitFolders.length)
          return json(res, 400, { error: { message: "This project has no git repository." } })
        if (mode !== undefined && !MODES.includes(mode))
          return json(res, 400, { error: { message: "mode must be accept_edits, auto or plan." } })
        if (
          repos !== undefined &&
          (!Array.isArray(repos) || repos.some((p) => typeof p !== "string" || !p.trim()))
        )
          return json(res, 400, { error: { message: "repos must be a list of folder paths." } })
        // A first call's selection bounds the record; a later call is answered with the record it
        // already has, so a repository left out never gets a tree. A chosen folder the project no
        // longer has is refused, as the plugin refuses it, rather than dropped in silence.
        const known = new Set(gitFolders.map((f) => f.path))
        const gone = (repos ?? []).filter((path) => !known.has(path))
        if (gone.length)
          return json(res, 400, {
            error: {
              message: `${gone.map((path) => path.split("/").filter(Boolean).at(-1)).join(" and ")} is not a repository of this project.`,
            },
          })
        const chosen =
          repos === undefined ? gitFolders : gitFolders.filter((f) => repos.includes(f.path))
        if (!chosen.length)
          return json(res, 400, {
            error: { message: "None of the chosen folders is a repository of this project." },
          })
        let record = workspace
        if (!record) {
          await sleep(800 * chosen.length)
          const pick = (words) => words[Math.floor(Math.random() * words.length)]
          const slug = `${pick(["jazzy", "cosmic", "fuzzy", "zesty", "nimble"])}-${pick(["hopper", "otter", "comet", "waffle", "quokka"])}-${randomUUID().slice(0, 4)}`
          record = workspaceRecord(project, {
            sessionId: id,
            slug,
            mode: mode ?? "auto",
            repos: chosen.map((f) => f.path),
          })
          projectSessions.set(id, record)
        } else if (mode && mode !== record.mode) {
          record.mode = mode
          record.plan_pending = 0
        }
        return answer(record)
      }
      if (route === "workspace") return answer(workspace ?? null)
      if (route === "mode" && req.method === "POST") {
        const { mode } = await readBody(req)
        if (!MODES.includes(mode))
          return json(res, 400, { error: { message: "mode must be accept_edits, auto or plan." } })
        if (!workspace)
          return json(res, 404, { error: { message: "This session has no workspace yet" } })
        workspace.mode = mode
        workspace.plan_pending = 0
        // The plugin notes a `runs` change for a mode, as it does for a plan left pending.
        noteEvent("runs", id)
        // Switching to Auto answers what a run of the session already waits on, like the plugin.
        if (mode === "auto")
          for (const run of runs.values())
            if (run.sessionId === id && run.status === "waiting_for_approval")
              pendingApprovals.get(run.id)?.("once")
        return answer(workspace)
      }
      if (route === "workspace/remove" && req.method === "POST") {
        if (!workspace)
          return json(res, 200, { object: "gots.workspace.removed", removed: false, kept: [] })
        // The first repo keeps its tree after a turn that said "commit" (unpushed work).
        if (userTurns(id).some((r) => /commit/i.test(r.content)))
          return json(res, 200, {
            object: "gots.workspace.removed",
            removed: false,
            kept: [{ name: workspace.repos[0].name, reason: "unpushed" }],
          })
        projectSessions.delete(id)
        return json(res, 200, { object: "gots.workspace.removed", removed: true, kept: [] })
      }
      if (route === "close" && req.method === "POST") {
        if (!workspace)
          return json(res, 200, { object: "gots.closed", removed: true, kept: [], results: [] })
        return json(res, 200, { object: "gots.closed", ...closeOutcome(id) })
      }
      if (route === "closes") {
        if (req.method === "POST") {
          const existing = sessionCloses.get(id)
          if (existing?.state === "closing") return json(res, 202, closeBody(existing))
          const row = {
            session_id: id,
            state: workspace ? "closing" : "done",
            started_at: Date.now(),
            ended_at: workspace ? null : Date.now(),
            repos: (workspace?.repos ?? []).map((repo) => repo.name),
            removed: !workspace,
            kept: [],
            results: [],
            error: null,
          }
          sessionCloses.set(id, row)
          if (workspace)
            setTimeout(() => {
              sessionCloses.set(id, {
                ...row,
                state: "done",
                ended_at: Date.now(),
                ...closeOutcome(id),
              })
            }, CLOSE_MS)
          return json(res, 202, closeBody(row))
        }
        const row = sessionCloses.get(id)
        return json(
          res,
          200,
          row ? closeBody(row) : { object: "gots.closing", session_id: id, state: "none" },
        )
      }
      if (route === "library" && req.method === "GET") {
        // One worktree's filed files; an unknown session answers an empty tree, never a 404.
        return json(res, 200, {
          object: "gots.library",
          session_id: id,
          worktree: workspace ? workspace.files_dir.split("/").pop() : null,
          folders: workspace ? sessionLibrary(workspace) : [],
        })
      }
      if (route === "prs" && req.method === "GET") {
        const answer = prsOf(id)
        return json(res, answer.status, answer.body)
      }
      // A person's Merge, refused in the plugin's own words (ship.merge_words).
      if (route === "merge" && req.method === "POST") {
        if (!workspace)
          return json(res, 409, {
            error: { message: "This session has no branch on the server to merge." },
          })
        const answer = prsOf(id)
        if (answer.status !== 200) return json(res, answer.status, answer.body)
        const live = answer.body.prs.find((pr) => pr.state === "open" || pr.state === "draft")
        if (!live)
          return json(res, 409, {
            error: { message: "No open pull request on this session's branch to merge." },
          })
        const name = `#${live.number}`
        const refused =
          live.state === "draft"
            ? `${name} is still a draft, so GitHub won't merge it.`
            : live.checks === "failure"
              ? `Checks failed on ${name}, so it isn't ready to merge.`
              : live.checks === "pending"
                ? `Checks are still running on ${name}. Try again once they pass.`
                : null
        if (refused) return json(res, 409, { error: { message: refused } })
        workspace.personMerged = true
        prsOf(id)
        return json(res, 200, {
          object: "gots.merged",
          results: [{ name: live.repo, pr: { ...live, state: "merged" }, merged: true }],
        })
      }
    }
    const chatSession = /^\/api\/sessions\/([^/]+)$/.exec(url.pathname)
    if (req.method === "GET" && chatSession) {
      const id = decodeURIComponent(chatSession[1])
      if (!chatTitles.has(id)) return json(res, 404, { error: { message: "Session not found" } })
      return json(res, 200, {
        object: "hermes.session",
        session: {
          id,
          source: "api_server",
          title: chatTitles.get(id),
        },
      })
    }
    const sessionMessages = /^\/api\/sessions\/([^/]+)\/messages$/.exec(url.pathname)
    if (sessionMessages) {
      const id = decodeURIComponent(sessionMessages[1])
      // An unknown session is an empty chat, as Hermes answers it: the code is what a reader goes by,
      // and a chat-next thread opened before its first message reads nothing rather than an error.
      if (!transcripts.has(id))
        return json(res, 404, {
          error: { message: `Session not found: ${id}`, code: "session_not_found" },
        })
      const data = pageRows(transcripts.get(id), url.searchParams)
      return json(res, 200, { object: "list", session_id: id, data })
    }
    if (req.method === "POST" && url.pathname === "/v1/chat/completions") {
      return streamCompletion(req, res, await readBody(req))
    }
    if (url.pathname === "/v1/capabilities") {
      return json(res, 200, {
        object: "hermes.api_server.capabilities",
        features: {
          chat_completions: true,
          chat_completions_streaming: true,
          run_submission: RUNS,
          run_events_sse: RUNS,
          run_stop: RUNS,
          run_steer: RUNS,
          // A run's `model_options`, which the composer's thinking level rides (ADR 0288).
          model_options: RUNS,
        },
      })
    }
    if (RUNS && req.method === "POST" && url.pathname === "/v1/runs") {
      const body = await readBody(req)
      const key = req.headers["idempotency-key"]
      const asked = durable(Array.isArray(body.input) ? body.input.at(-1)?.content : body.input)
      const late = /hold the start/i.test(asked) && Boolean(key) && !stalledStarts.has(key)
      if (late) stalledStarts.add(key)
      const run = startRun(req, body)
      if (late) {
        await new Promise((done) => setTimeout(done, 8_000))
        if (res.destroyed || res.writableEnded) return
      }
      const status = run.status === "queued" ? "queued" : "started"
      return json(res, 202, { run_id: run.id, status, replayed: false })
    }
    const runPath = /^\/v1\/runs\/([^/]+)(\/events|\/stop|\/steer)?$/.exec(url.pathname)
    if (RUNS && runPath) {
      const run = runs.get(runPath[1])
      if (!run)
        return json(res, 404, {
          error: { message: `Run not found: ${runPath[1]}`, code: "run_not_found" },
        })
      if (runPath[2] === "/events")
        return streamRunEvents(req, res, run, Number(url.searchParams.get("last_seq") ?? -1))
      if (runPath[2] === "/stop" && req.method === "POST") {
        run.stopped = true
        pendingApprovals.get(run.id)?.("deny")
        return json(res, 200, { run_id: run.id, status: "stopping" })
      }
      if (runPath[2] === "/steer" && req.method === "POST") {
        if (run.status !== "running" || run.stopped)
          return json(res, 409, {
            error: {
              message: `Run is not currently accepting steer input: ${run.id}`,
              code: "run_not_accepting_steer",
            },
          })
        const { input, message, text } = await readBody(req)
        const steer = String(input || message || text || "").trim()
        if (!steer)
          return json(res, 400, {
            error: {
              message: "Missing non-empty steer text; expected 'input', 'message', or 'text'.",
              code: "invalid_steer_input",
            },
          })
        run.pendingSteer = run.pendingSteer ? `${run.pendingSteer}\n${steer}` : steer
        const event = {
          event: "run.steered",
          run_id: run.id,
          timestamp: Date.now() / 1000,
          accepted: true,
          seq: run.seq++,
        }
        run.events.push(event)
        for (const listener of run.listeners) listener(event)
        return json(res, 200, { object: "hermes.run.steer", run_id: run.id, accepted: true })
      }
      if (!runPath[2]) return json(res, 200, runStatus(run))
    }
    const approval = /^\/v1\/runs\/([^/]+)\/approval$/.exec(url.pathname)
    if (req.method === "POST" && approval) {
      const resolve = pendingApprovals.get(approval[1])
      if (!resolve)
        return json(res, 409, {
          error: { message: "Run has no pending approval", code: "approval_not_pending" },
        })
      const { choice } = await readBody(req)
      resolve(choice)
      return json(res, 200, {
        object: "hermes.run.approval_response",
        run_id: approval[1],
        choice,
        resolved: 1,
      })
    }
    // aiohttp raises its unmatched-route 404 past Hermes's CORS middleware, so browsers block it.
    res
      .writeHead(404, { "Content-Type": "application/json" })
      .end(JSON.stringify({ error: { message: "Not found" } }))
  })
  .listen(PORT, () => console.log(`Mock Hermes on http://localhost:${PORT}/v1`))
