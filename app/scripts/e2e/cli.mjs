#!/usr/bin/env node
// The e2e CLI: runs Gots's browser flows against the mock Hermes, starting the app and the
// mocks each flow needs and stopping them afterwards. `pnpm e2e help` lists what it does.
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, openSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

import { laneOf, MAX_LANES } from "./lanes.mjs"

const here = dirname(fileURLToPath(import.meta.url))
const appDir = resolve(here, "../..")
// Running the CLI is for the command line only: `test-e2e-registry.mjs` imports `FLOWS` as data.
const invokedDirectly =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href

// Mocks by what they leave out; each runs on its own port so flows can mix them. A parallel lane
// takes a set of its own, one port per mock below, so lanes never share mock state. Exported as
// data, like `FLOWS`: the reads beside the CLI that report on an instance probe every one of them.
const MOCK_BASE = Number(process.env.E2E_MOCK_BASE ?? 18642)
export const MOCKS = {
  live: { port: MOCK_BASE, env: {} },
  polling: { port: MOCK_BASE + 1, env: { MOCK_NO_EVENTS: "1" } },
  legacy: { port: MOCK_BASE + 2, env: { MOCK_BLOCK_RUN_EVENTS: "1" } },
  "no-dictation": { port: MOCK_BASE + 3, env: { MOCK_DICTATION: "off" } },
  withheld: { port: MOCK_BASE + 4, env: { MOCK_WITHHOLD_PROMPT: "1" } },
  dropped: {
    port: MOCK_BASE + 5,
    env: { MOCK_WITHHOLD_PROMPT: "1", MOCK_DROP_EVENTS_MS: "1500" },
  },
  muted: { port: MOCK_BASE + 6, env: { MOCK_MUTE_PROMPT: "1", MOCK_LIVE_CLARIFY: "1" } },
  // The shape Hermes's own route asks: one prompt per question, no plugin batch fields.
  "live-clarify": { port: MOCK_BASE + 7, env: { MOCK_LIVE_CLARIFY: "1" } },
  // A host that takes its time between two questions of one call, as the model loop it runs between
  // them does: the card is gone and back before the next question is asked, and the request for the
  // question the chat comes back to is not replayed either.
  "slow-clarify": {
    port: MOCK_BASE + 8,
    env: {
      MOCK_WITHHOLD_PROMPT: "1",
      MOCK_CLARIFY_GAP_MS: "7000",
      MOCK_CLARIFY_LEAD_MS: "3000",
    },
  },
  // Hermes's own admission: a turn posted while one of its session runs waits behind it, `queued`.
  fifo: { port: MOCK_BASE + 9, env: { MOCK_FIFO_RUNS: "1" } },
}
// How many ports a lane's mocks take, and so how far apart two lanes' sets start.
const LANE_PORTS = Object.keys(MOCKS).length
// The app is shared: lanes drive it in separate browsers and one Vite serves them all.
const APP_PORT = Number(process.env.E2E_APP_PORT ?? 15173)

// `script` is relative to app/scripts; `mock` the one MOCK_URL points at (live by default);
// `alsoPolling` runs it again on the polling mock under `all`; `extra` adds more mock URLs.
export const FLOWS = {
  chat: {
    script: "e2e/chat.mjs",
    about:
      "The app's one Chat list: every bot's chats and rooms as one flat band at /chat, the pins on top, each row wearing its bot's face, a record an older plugin published for a run left out and no bot's Main anywhere; at 1280px the list keeps the lane and the item lane asks for a chat until a row is opened beside it, New chat and New room keeping that lane and standing in the item lane with no way back to a list on screen, and on a phone the list is the screen and a row opens one step above it",
  },
  "chat-message": {
    script: "e2e/chat-message.mjs",
    about:
      "From Chat, New chat opens the one start screen at /new — the Chat list behind it and no chat written — where the bot is picked above the composer, a bare Enter inserts a line and starts no run, the chord sends, the reply lands, and the chat becomes a row of Chat",
  },
  rooms: {
    script: "e2e/rooms.mjs",
    about:
      "A room of two bots of one Host: its row in the sidebar, a message sent into it running the members' rounds with no client attached, each reply drawn with its member's name and picture, the who-is-working line while a turn runs, the third round's bound, a member that passes as nothing, and a reload landing on the same transcript; then the room's media — a photo in the user's row through an address the plugin signed and a member's own picture in its reply the same way, the photo opened in the app's Previewer and both files kept on this device so a reload re-downloads neither, and a 3 MB file refused by the test host, whose own 2 MB limit sits below the app's 9 MB intake so the leg can reach a refusal at all — the banner naming that limit in the plugin's words",
  },
  "room-lifecycle": {
    script: "e2e/room-lifecycle.mjs",
    about:
      "A room's whole life from the app: the sidebar's footer starts one with a name and two of the Host's bots, the room it made opens on its own name and takes a message the members answer, its own header menu renames it, and the same menu disbands it behind a question, after which the row is gone and stays gone across a reload",
  },
  "room-waiting": {
    script: "e2e/room-waiting.mjs",
    about:
      "A room that needs the user, answered there: a member's approval Once and then Denied, a member's question answered with one of its choices, a reply addressed to @user drawing needs-you, and Stop cancelling a round the transcript then says was stopped — at a phone's width and a tablet's",
  },
  "list-foot": {
    script: "e2e/list-foot.mjs",
    about:
      "The Chat list's foot: its button opens New chat and New room as pills standing entirely above it, one line each and right-aligned to it, its face turning from a plus to a cross; and its search circle becomes a field the button's own height in the same row, the muted X in the button's slot closing it, with the bar's height unmoved by either — at 390 and 1024px",
  },
  "routine-run": {
    script: "e2e/routine-run.mjs",
    about:
      "A routine's run is nowhere among the chats: the host's ledger names it, the Routines list's row opens the routine's page, its Runs tab lists the run, and the run's row opens its transcript read-only with no composer and the sentence saying why, the way back landing on the routine's page, at 390 and 1024px in both themes",
  },

  "chat-title": {
    script: "e2e/chat-title.mjs",
    about:
      "A chat the user never renamed takes the title Hermes gave its session — a title landing a moment later, one landing after the turn's checks are over, and one that landed while the change stream was closed",
    alsoPolling: true,
  },
  "thinking-line": {
    script: "e2e/thinking-line.mjs",
    about:
      "A turn whose thinking two calls break back to back: the muted status line carrying the turn's first working moment, then the first row open on thinking, every stretch the turn makes joining that one row while the calls run, both calls drawn as one tool group with the row always above it — a tool row never between two thought rows — and the two drawn as one block, meeting with no gap and standing on the reply's own left edge with its text, the row's own words pulsing while it works and the line's loader muted with it, the row taking the sum of its three spans at the first answer token, where any one stretch alone would read less, and a reload reading the same row in the same place; then a long run landing on its newest words and following them until the reader's wheel stops it, a finished row opened by a tap drawn whole at 390 and 1024px in both themes, with no cap, no fade and no Show more, and the count of subagents at work riding the line's words in the info blue, then standing alone on it with its own blue loader once the turn is done, the reply's stats standing above that line and nothing of the reply's under it",
  },
  "slash-skills": {
    script: "e2e/slash-skills.mjs",
    about:
      "The composer's / menu lists the bot's skills from the Gots plugin, not Hermes's /v1/skills",
  },
  "model-switch": {
    script: "e2e/model-switch.mjs",
    about: "Changing the model mid-chat shows where it changed in the thread, on a reload too",
  },
  "model-picker": {
    script: "e2e/model-picker.mjs",
    about:
      "The model picker's first view keeps the sheet's 24px gutter a provider's own sheet stacked over it keeps, and every provider row wears a mark — its own artwork for a known provider, a neutral one where the app has none — at 390 and 1024px, light and dark",
  },
  "usage-limit": {
    script: "e2e/usage-limit.mjs",
    about:
      "The limit notice follows the account (quiet with credits, out without), and the usage sheet names the model in a box above its meter",
  },
  approval: {
    script: "e2e/approval.mjs",
    about:
      "A project session waits on an approval in the sidebar and in Code, then lands under Idle",
    alsoPolling: true,
  },
  "code-list": {
    script: "e2e/code-list.mjs",
    about:
      "The Code list drawn in sections: Pinned, Waiting for input, Ready, Running and Idle in that order, the empty ones left out, the project chips in the bar's pill slot, one search from the foot or the bar, the foot's round +, a red pull request's row yellow, a green one's green and one whose checks still run grey, and the unread dot at the row's end in the time's place — absent until this device has read the row, then cleared by reading it again",
  },
  home: {
    script: "e2e/home.mjs",
    about:
      "Home's tree at /: the Agents heading with no empty Rooms heading over it, every agent collapsed on a first visit, an agent unfolding into its projects alphabetically and then its chats by recent activity, an unread chat leading with the dot while its short age stays at the end, each agent's project and thread counts under its name with its unread count before the fold, a project's row opening the project while its arrow unfolds its open sessions, a search opening the branch it matched in, a chat started from its foot keeping the tree in the lane beside it, and a session opened from a project the tree unfolded keeping that lane with its row marked — at 390, 768 and 1024px, light and dark",
  },
  "home-select": {
    script: "e2e/home-select.mjs",
    about:
      "Home's selection: a finger held on a chat starting one and never opening it, the selection taking the screen's own bar with the count where the title stood, a code session picked beside it greying Resolve out while Archive and Delete stand, Archive taking the whole pick off the tree and putting the mode away, Select in the bar's menu as the way in where there is no finger, and a bulk Delete asking once in the kinds it holds — at 390px with a touchscreen in both modes and at 768 and 1024px by the menu",
  },
  "list-scroll": {
    script: "e2e/list-scroll.mjs",
    about:
      "A list keeps its place (ADR 0257): on a phone, Home scrolled to a project row, the project opened and back landing the tree where it was left; the Chat list scrolled to a chat, the chat opened and back landing the list where it was left; Code scrolled to a session, the session opened and back landing the list where it was left; and at a laptop's width the Chat list's lane scrolled again while a chat stands beside it, back leaving the lane where the reader moved it rather than putting back the place from before they scrolled it",
  },
  "approval-missed": {
    script: "e2e/approval-missed.mjs",
    about: "An approval the host timed out, or refuses to take an answer for, leaves the composer",
    alsoPolling: true,
  },
  "clarify-missed": {
    script: "e2e/clarify-missed.mjs",
    about:
      "A question the host timed out stays in the thread, and asking again has the agent ask afresh",
  },
  "question-card": {
    script: "e2e/question-card.mjs",
    mock: "live-clarify",
    about:
      "On the new chat screen a question is the composer's alone — one waiting line in the thread, no card of it there — and reads answered once given, never \"No answer\"; a question longer than the screen keeps its own Skip and Send on it, the card stopping at half the screen and scrolling the choices inside; and one call's five questions are one card — a page per question with arrows, the page showing the one the host asks, never the call's first again — every answer reaching the run with the chat left open",
  },
  "question-reload": {
    script: "e2e/question-reload.mjs",
    mock: "withheld",
    about:
      "A chat whose run already waits on a question opens with the question's form, read off the run's own status on a host that never re-sends the request: never a \"No answer\" card while it waits, and the answer reading back once given",
  },
  "question-reload-many": {
    script: "e2e/question-reload-many.mjs",
    mock: "slow-clarify",
    about:
      "A call's five questions waited on, the chat left and come back to, and the whole form filled in on the card it comes back as: one Send carries every answer, each going in as the host asks it, with the chat never left again",
  },
  "question-drop": {
    script: "e2e/question-drop.mjs",
    mock: "dropped",
    about:
      "A chat whose run waits on a question, on a host whose event stream keeps dying under it: the form stays in the composer and the thread keeps its waiting line, so the answer still lands",
  },
  "run-stream-gone": {
    script: "e2e/run-stream-gone.mjs",
    about:
      "A chat opened on a run the host keeps no stream for: the turn stays as it stands and the chat goes on saying it works, as the sidebar does, rather than folding on a 404 the host keeps the run's status through",
  },
  "question-muted": {
    script: "e2e/question-muted.mjs",
    mock: "muted",
    about:
      "A call's second question is published on the run's status and never on its stream, the way a host that raises one with no subscriber attached leaves it: the form comes back from the status read while the chat stays open, and every answer still reaches the run",
  },
  "failed-send": {
    script: "e2e/failed-send.mjs",
    about:
      "A message the host never received stays in the thread, marked Failed, to send again or drop",
  },
  "plain-error": {
    script: "e2e/plain-error.mjs",
    about:
      "A turn that fails before it answers shows as plain text in the chat, with no bot beside it",
  },
  "pending-queue": {
    script: "e2e/pending-queue.mjs",
    about:
      "A chat whose queue Hermes holds behind a turn a restart lost names what waits, in the composer's place, and Discard clears the lost turn from the app",
  },
  reattach: {
    script: "e2e/reattach.mjs",
    about: "A reply still streaming when the page reloads picks its run up again and finishes",
    alsoPolling: true,
  },
  "foreign-run": {
    script: "e2e/foreign-run.mjs",
    about: "A run started elsewhere shows as running in Code and on the open session screen",
    alsoPolling: true,
  },
  "sent-at-once": {
    script: "e2e/sent-at-once.mjs",
    mock: "fifo",
    about:
      "What the reader sends stands in the thread from the press and stays there on a host that queues a mid-run turn as Hermes does: a steer across a long tool call and a rejoin, a steer into a run the page had not joined, a share into a running chat, and a send in a chat and in a new chat left while it is on its way",
  },
  "steer-offer": {
    script: "e2e/steer-offer.mjs",
    about:
      "A code session returned to mid-run keeps offering the steer across the turns it follows, and never calls a listed run a queue",
    alsoPolling: true,
  },
  "compressed-run": {
    script: "e2e/compressed-run.mjs",
    about:
      "A compressed chat another device started loads its transcript and follows its run on a device that never saw it",
    alsoPolling: true,
  },
  "compressed-live": {
    script: "e2e/compressed-live.mjs",
    about:
      "A chat compressed mid-run on the device that sent the turn keeps streaming to its end, finishes after a reload, and comes down on Stop",
    alsoPolling: true,
  },
  "plan-mode": {
    script: "e2e/plan-mode.mjs",
    about:
      "A plan a session finishes stays with it: opening another session as it lands shows no plan card",
    alsoPolling: true,
  },
  "history-pages": {
    script: "e2e/history-pages.mjs",
    about:
      "A session opened mid-turn from another device loads whole turns, grows its window back twice and keeps one reply",
  },
  "chat-next-older": {
    script: "e2e/chat-next-older.mjs",
    about:
      "A long chat on chat-next draws its newest page at once and reads the older pages after it, the loader over the pane while they are read: a reader at the end keeps the newest reply on the same line, a reader up in the thread keeps the line they are reading, and the loader is gone with the chat whole",
  },
  away: {
    script: "e2e/away.mjs",
    about:
      "A chat on chat-next whose host can't be reached says so in its header — the host's words, or the device's once the browser is off the network — keeps its composer, draws nothing of it in the thread, answers a send in a breath, and keeps a message the host never took in the thread, in red with its reason and Retry and Remove, across a reload",
  },
  "chat-compaction-seam": {
    script: "e2e/chat-compaction-seam.mjs",
    about:
      "A chat Hermes compacted while a reply ran, replayed from the recording of the session that reported it: the summary sits on that reply's own row, and the divider stands inside the reply rather than above the next turn — at 390 and 1024px in both themes",
  },
  "chat-next-archive": {
    script: "e2e/chat-next-archive.mjs",
    about:
      "A chat on chat-next that the host compacted without leaving a row at the seam opens on its live window with no divider over it, offers the rows it archived, and puts every turn back once in the host's order with the divider in its place",
  },
  "chat-archive": {
    script: "e2e/chat-archive.mjs",
    about:
      "A chat compacted in place brings its archived turns back when the reader reaches the top, each once, with the compaction's divider where it happened and the reader's place held",
  },
  "history-generations": {
    script: "e2e/history-generations.mjs",
    about:
      "A session compacted while this device already showed its turns keeps each of them shown once, and neither note the boundary row carries draws a message",
  },
  "question-from-push": {
    script: "e2e/question-from-push.mjs",
    about:
      'A question opened from a notification shows as waiting, never "No answer", even before the chat is here',
    alsoPolling: true,
  },
  "live-poll": {
    script: "e2e/live-poll.mjs",
    mock: "polling",
    about: "runs/live is read by one shared poll: at most 3 times in 25s with every screen open",
  },
  "photo-progress": {
    script: "e2e/photo-progress.mjs",
    mock: "legacy",
    about: "A message with a photo shows its reply's tool calls while it runs, from the transcript",
  },
  "image-skeleton": {
    script: "e2e/image-skeleton.mjs",
    about:
      "An agent's images hold their place with a skeleton while they load, in a chat and a project session",
  },
  "file-message": {
    script: "e2e/file-message.mjs",
    about:
      "A message sent with a note, an archive and a photo draws the photo in the Gallery and the files as rows, a tap on the photo opens the app's Previewer — where two taps magnify it, a drag moves it and two more put it back — a tap on the note reads it there as the markdown it is, and a tap on the archive saves it under its own name",
  },
  note: {
    script: "e2e/note.mjs",
    about:
      "A library's note opens in the app's Previewer and is drawn as the markdown it is, with Download in its bar, fetched through the URL the host signed — and it takes the whole screen at a laptop's width too",
  },
  "media-clip": {
    script: "e2e/media-clip.mjs",
    about:
      "A clip sent on a message draws a cell with the browser's own first frame, and a tap opens the app's Previewer on a player that starts paused, plays and seeks",
  },
  todos: {
    script: "e2e/todos.mjs",
    about: "The todo list shows while the reply that wrote it runs, from events or the transcript",
  },
  "fallback-models": {
    script: "e2e/fallback-models.mjs",
    about:
      "A bot's fallback models are recorded on its host: two picks in order, one removed, no third",
  },
  "delegation-model": {
    script: "e2e/delegation-model.mjs",
    about:
      "A bot's subagent model, on its Delegation page, is recorded as its host's delegation model, cleared back to the bot's own",
  },
  "question-during-delegation": {
    script: "e2e/question-during-delegation.mjs",
    about:
      "A question replaces the composer while the subagent a turn dispatched still runs, then the result lands as the bot's message and the wake turn streams",
  },
  mcps: {
    script: "e2e/mcps.mjs",
    about:
      "A bot's MCP servers are a page of its settings, opened from its list's MCP row, with a `+` in the page's header, its own servers and its plugin's under headings, each row a name over its health, at phone and tablet widths",
  },
  afk: {
    script: "e2e/afk.mjs",
    about:
      "A project's options menu opens AFK's frontier: ready oldest first, blocked naming its open blocker, and no group of somebody else's claims, with no row for a plugin that can't read it",
  },
  "afk-switch": {
    script: "e2e/afk-switch.mjs",
    about:
      "AFK's switch turns a project on and off on its host, and a reload reads that setting back — the project's, not the device's",
  },
  "network-log": {
    script: "e2e/network-log.mjs",
    about:
      "Developer's network log records this device's own requests to a bot's host, draws them per bot and all together, and empties on Clear",
  },
  "hidden-screens": {
    script: "e2e/hidden-screens.mjs",
    about:
      "Developer's Hide Chat, Projects and Code, turned on from its own switch: a visit to /chat, /projects or /code lands Home, the sidebar draws no row of the three, and a chat's way back names the tree — at 390 and 1024px, light and dark",
  },
  "afk-switch-reasons": {
    script: "e2e/afk-switch-reasons.mjs",
    about:
      "AFK's pop-up says why it can't offer the switch: no GitHub account, said once, and a plugin too old to switch it",
  },
  "afk-claim": {
    script: "e2e/afk-claim.mjs",
    about:
      "AFK claims the tasks a project's pick count opens — the pop-up naming every one it holds, over a count row and the bot's budget line — and a GitHub refusal leaves the switch on with its reason shown",
  },
  "afk-session": {
    script: "e2e/afk-session.mjs",
    about:
      "AFK works its claimed task in a session of its own: in Code marked AFK, opening with one line naming the task rather than the brief",
  },
  "afk-stalled": {
    script: "e2e/afk-stalled.mjs",
    about:
      "A stalled AFK session waits where the user finds it: the sidebar's Waiting for input and Code's own Waiting for input section, with the host's reason under it",
  },
  "afk-prompt": {
    script: "e2e/afk-prompt.mjs",
    about:
      "AFK's Prompt row reads the words its runs are told and opens one writing sheet for them — the bottom sheet, or the drawer from a laptop's width — with Done writing them back to the host; the account's library saves those words by name, picks them into another project, and pulls a rewritten entry in when the row says it changed",
  },
  "mcps-gate": {
    script: "e2e/mcps-gate.mjs",
    about:
      "A bot whose plugin answers without `mcps` has no MCP page, its page's URL returns to the bot, and the controls each advertises apart are offered apart",
  },
  "mcps-catalogue": {
    script: "e2e/mcps-catalogue.mjs",
    about:
      "A Bot's Add action opens Hermes's Catalogue, which lists only the entries it doesn't have, and a search narrows it",
  },
  "mcps-remove": {
    script: "e2e/mcps-remove.mjs",
    about:
      "A removal is offered on each of a bot's own MCP servers and none a Hermes plugin provides, asks first, and leaves the list showing what is left",
  },
  "mcps-add": {
    script: "e2e/mcps-add.mjs",
    about:
      "Picking a Catalogue entry opens a form of the values it declares, titled by value name and subtitled by prompt, an entry with nothing to fill is one tap, and an add writes the server and leaves the Catalogue",
  },
  "mcps-server": {
    script: "e2e/mcps-server.mjs",
    about:
      "A server's own sheet shows its Config — the block, its values, one Save — and its Tools, from the schema cache, with Load tools for a fresh list",
  },
  "mcps-custom": {
    script: "e2e/mcps-custom.mjs",
    about:
      "A custom server is added from a form of its name and transport, and the Host's own refusal of a name it won't take is what the form says",
  },
  "mcps-access": {
    script: "e2e/mcps-access.mjs",
    about:
      "Server access starts from a waiting server's own health line, opens the provider's page by itself, and the site's own return page lands the grant and clears the row by itself — with no address to copy or paste — at phone and tablet widths",
  },
  "skills-list": {
    script: "e2e/skills-list.mjs",
    about:
      "A bot's Skills page: reached from its settings list's own Skills row, a row of category pills above its first section at every width — the search over them at a laptop's 1440px and, at 390 and 1024px, the chat list's circle at the foot of the tab's scroll with no field over the sections — both sections under heading boxes with Your skills above From plugins, every category titled by the first row of its own card over its N of M on line, and each row's name drawn inside the row's box, at phone, tablet and laptop widths, light and dark",
  },
  "skills-sheet": {
    script: "e2e/skills-sheet.mjs",
    about:
      "A skill's own sheet: a properties block of the Host's facts beside the SKILL.md's own frontmatter, the file's words as prose, and a linked file opened and backed out of, as a bottom sheet on a phone and the drawer from 1024px, at both widths, light and dark",
  },
  "skills-remove": {
    script: "e2e/skills-remove.mjs",
    about:
      "A removal's confirmation is drawn in a box no wider than a dialog's, centred across and down the screen and on screen at phone and tablet widths, light and dark",
  },
  "bot-settings": {
    script: "e2e/bot-settings.mjs",
    about:
      "A bot's settings as a list of pages: at 1024px the list takes the Settings menu's pane with General open beside it and the pane swapping to Coding while the same list stays put at the same box, and on a 390px phone the list pushes over the menu with a back control and a page over the list, back landing on the list and then on the menu, at both widths, light and dark; then at 1024px the profile as a drawer over the bot's own chat — one bar and one close over it, MCP opening inside it with the chat still the screen and back returning to the profile — and a bot whose host names no chat drawing its door with the sentence where the thread would be and no field, on a 390px phone too",
  },
  "fallbacks-silent-host": {
    script: "e2e/fallbacks-silent-host.mjs",
    about: "A host that never answers a fallback write gives the field back instead of wedging it",
  },
  "todos-legacy": {
    script: "e2e/todos.mjs",
    mock: "legacy",
    about: "The same on a Hermes whose events stream the browser can't read",
  },
  "stream-writes": {
    script: "e2e/stream-writes.mjs",
    about:
      "A streaming reply is written in batches: at most 6 writes a second on the mock (main wrote 7.5)",
  },
  "idle-requests": {
    script: "e2e/idle-requests.mjs",
    mock: "polling",
    about: "An idle open chat makes at most 12 requests in 65s",
  },
  "code-requests": {
    script: "e2e/code-requests.mjs",
    about:
      "What Code asks its server, counted against a budget: the list opening, left alone, put away and brought back, and the same for a session opened from it; and how stale the list is when the host changes under it",
    alsoPolling: true,
  },
  openui: {
    script: "e2e/openui.mjs",
    about:
      "A reply's interface draws at 390 and 768px, light and dark; a block that can't draw stays code; a patch landing while the thread is scrolled up doesn't move the reader",
  },
  "openui-map": {
    script: "e2e/openui-map.mjs",
    about:
      "A reply's places draw as a map fitted to its points at 390 and 768px, light and dark, with its basemap following the theme and its attribution in the chrome; an untouched map lets one finger scroll the thread, a tap takes pan and zoom, and the button hands them back",
  },
  "openui-reference": {
    script: "e2e/openui-reference.mjs",
    about:
      "The component reference at 390 and 768px, light and dark: one entry per library component in its order, every drawing on the reference's own column, the chart and the map drawn through the lazy chunks that arrive only when an entry draws them, a pasted block drawn and a bad one refused in words beside its source, and nothing kept across a reload",
  },
  screens: {
    script: "e2e/screens.mjs",
    about:
      "Projects, the New project sheet (its Bot field one dropdown that opens a row per bot, standing on the form's gutter at 390 and 1024, with its repository list 16rem on a phone and the drawer's room from its search down to Create at 1024), a project's page (its header drawing no repository pills, its strip meeting the reading column's edges with each panel's rows standing its own gutter inside and Sessions first, alone at 1024 and beside its list with the sidebar a rail), the Edit sheet's repository picker scrolled to its end with its bar inside the frame's corners, Code, a bot's routines opened from its list's control, a chat and a started session, at 390 and 1024px, light and dark, the session's bar reading from the left with its bot's picture at every width, its repositories under the title and its actions on the row's right edge, and its usage ring standing on the bar's own background rather than on its bottom edge, under a phone's notch too",
  },
  "sidebar-collapse": {
    script: "e2e/sidebar-collapse.mjs",
    about:
      "The sidebar shrinks to an icon rail at 1024px and stays collapsed, each rail row peeks its open row on hover or a hold; phones have no button",
  },
  "sidebar-edit": {
    script: "e2e/sidebar-edit.mjs",
    about:
      "The sidebar's edit mode arranged by the pointer: a row dragged by its grip past its neighbour at 1024px and dropped, the order read back off the nav and again after a reload, and the same drag with a finger in the 390px drawer",
  },
  research: {
    script: "e2e/research.mjs",
    about: "A research mission from question to guide, another format, and a citation's source",
  },
  visit: {
    script: "e2e/visit.mjs",
    about:
      "A Visit a place guide from question to delivered: an overview with a door to each part, then See, Eat and Stay as rows that open their detail, each part's map and the areas side by side",
  },
  "research-literature": {
    script: "e2e/research-literature.mjs",
    about:
      "A literature review from question to narrative review, its papers table scrolling inside its card at a phone's width",
  },
  panes: {
    script: "e2e/panes.mjs",
    about:
      "Projects, Code, Meetings and Research: the list beside the item with room for it, one pane without — a session pressed in a project's own panel keeping the Projects list in its lane, and at the split width New session standing in the item lane beside its list, with no way back to it",
  },
  meetings: {
    script: "e2e/meetings.mjs",
    about: "Meetings behind its Lab switch: a recording, an added file and a timestamp",
  },
  "clarify-polling": {
    script: "regression-clarify-polling.mjs",
    mock: "legacy",
    about: "An answered question survives stale polls, completion and a reload",
  },
  "clarify-transcript": {
    script: "regression-clarify-transcript.mjs",
    about: "Answered questions read back from a fresh transcript",
  },
  "code-sessions": {
    script: "regression-code-sessions.mjs",
    about: "Project sessions stay out of Recents and open from Code",
  },
  "session-empty": {
    script: "e2e/session-empty.mjs",
    about:
      "A chat or session not started, each seeded as its own record and opened at its own address, shows the big bot, a greeting once an hour and the bot's five lines in turn; a session's header holds no text, with its repository chip and the branch it starts from below",
  },
  setup: {
    script: "e2e/setup.mjs",
    about:
      "Setup's leaderboard and link steps wear the one frame: a headline, a card saying what the step publishes or promises with the sharing notes inside it, and the dots saying which step this is; the switch is on by default and Continue joins or not",
  },
  "recovery-code": {
    script: "e2e/recovery-code.mjs",
    about:
      "Setup always issues a recovery code, offers the passkey beside it, and gates Continue on copying it",
  },
  "recovery-code-rotation": {
    script: "e2e/recovery-code-rotation.mjs",
    about:
      "Replacing a recovery code in Settings: one dialog asks for the current one, then shows the new one",
  },
  prs: {
    script: "e2e/prs.mjs",
    about:
      "A shipped pull request lists in its project's Pull requests tab; a host that can't reach GitHub keeps the ones it knows; and the tab keeps the week's merges, naming GitHub for the older ones",
  },
  outputs: {
    script: "e2e/outputs.mjs",
    about:
      "The outputs pill opens a drawer: a session's pull requests, live and finished, beside its library",
  },
  dictation: {
    script: "regression-dictation.mjs",
    extra: { OFF_MOCK_URL: "no-dictation" },
    about:
      "Dictation pieces, retries, the kept recording, the bot's words on the clip and the end cleanup, no mic where the host can't, and the take's Stop to text printed as the app's own share beside a Confirm raised for it",
  },
  drafts: {
    script: "regression-drafts.mjs",
    about: "Composer drafts are kept per chat and cleared on send",
  },
  "draft-save": {
    script: "e2e/draft-save.mjs",
    about:
      "A live composer's text stays on the device; saving the draft on the way out carries it through the plugin's chat record, and a picked mode still syncs",
  },
  "card-widths": {
    script: "e2e/card-widths.mjs",
    about:
      "A chat's reply text, subagent card and waiting Question start on its header's leading edge at 390, 1024, 1440 and 1920px and stop at the header's 672px box when the pane is wider, centred as the header is with the scrollbar balanced; and the Chat list's rows start where its header does",
  },
  browser: {
    script: "e2e/browser.mjs",
    about:
      "The bot's browser on a phone, reached from its profile: the Browser tab lists the sessions the host remembers, a row opens the browser page for that bot with its frame and its bar naming the page, and taking it over holds it — the chip saying who is driving — until it is handed back",
  },
  canvas: {
    script: "e2e/canvas.mjs",
    about:
      "A canvas on a phone: made from a prompt and landing on its chat, the first page drawn through that chat's leading control, its head's asks for Chart.js and d3 answered inside the frame, a box ticked on the page and kept by the host, an edit landing as the next page with the lane's card saying Published and opening its run from Details, no version text in the list, the head or the lane, a page that sets location to an outside URL staying put, the face picker opened from the box in the options' Name block as a sheet, lucide's icons eight to a row with an icon and the clear button picked from it, and its two ways measured as just an icon and a thumbnail",
  },
  submission: {
    script: "regression-submission.mjs",
    about: "Concurrent sends start one run and get one reply",
  },
  mermaid: {
    script: "e2e/mermaid.mjs",
    about:
      "A reply's closed ```mermaid fence draws its frame where the fence stood — labelled mermaid, the copy control in it, no code block left — and the same fence, watched state by state as the reply arrives, draws as code with no frame until the closing fence lands, after which the frame is the only thing drawn",
  },
}

const HELP = `Usage: pnpm e2e <command> [options]      (or .agents/skills/e2e-testing/e2e from the repo root)

Commands:
  <flow> [<flow>...]   Run these flows (see list)
  all                  Run every flow; approval, approval-missed and reattach again on the polling mock
  list                 Name and describe every flow
  shot <path>          Screenshot a screen of the app, e.g. shot /code or shot /routines
  up                   Start the app and every mock, and leave them running
  down                 Stop them

Options:
  --polling            Run flows on the mock without its change stream, so the app polls
  --shots <dir>        Where screenshots go (default: ${join(tmpdir(), "gots-e2e")})
  --app <url>          Use an app already running there (say main's, on another port)
  --headed             Show the browser (needs a display)
  --width <px>         shot: the window's width (default 1440; 390 is a phone, 1024 a tablet)
  --height <px>        shot: the window's height (default 844 under 768px wide, else 900)
  --dark               shot: dark mode
  --out <file>         shot: the file to write (default: <shots>/shot-<path>-<width>.png)
  --click <selector>   shot: press this before the capture, for a screen only a press opens
  --jobs <n>           Run the flows in <n> parallel lanes (2-${MAX_LANES}); each lane takes its own
                       mock ports (one set per lane) and they share the app
  --keep               Leave the servers running afterwards (the next run reuses them)`

const args = process.argv.slice(2)
const option = (name) => {
  const at = args.indexOf(name)
  if (at < 0) return undefined
  const value = args[at + 1]
  args.splice(at, 2)
  return value
}
const flag = (name) => {
  const at = args.indexOf(name)
  if (at >= 0) args.splice(at, 1)
  return at >= 0
}
const shots = resolve(option("--shots") ?? join(tmpdir(), "gots-e2e"))
const appUrl = option("--app")
const width = Number(option("--width") ?? 1440)
const height = Number(option("--height") ?? (width < 768 ? 844 : 900))
const out = option("--out")
const jobs = Number(option("--jobs") ?? 1)
const dark = flag("--dark")
// A press to make before the shot is taken: a screen whose state is only there after one — a menu
// open, a sheet up, an editor entered — is otherwise a screen nobody can capture.
const click = option("--click")
const polling = flag("--polling")
const keep = flag("--keep")
const headed = flag("--headed")
const [command, ...rest] = args

const logs = join(tmpdir(), "gots-e2e-logs")
const started = []
const up = async (url) => {
  // One server, both families: Vite without `--host` binds `::1` alone while a `localhost` that
  // resolves to 127.0.0.1 never reaches it. Try each name a local server can be on, port kept, and
  // answer the one that serves so the caller's URL names it.
  const at = new URL(url)
  for (const host of ["127.0.0.1", "localhost", "[::1]"]) {
    try {
      at.hostname = host
      const response = await fetch(at, { signal: AbortSignal.timeout(1000) })
      if (response.status < 500) return host
    } catch {
      // That family isn't answering; try the next.
    }
  }
  return null
}
async function serve(name, port, command, args, env = {}) {
  const hosted = await up(`http://127.0.0.1:${port}${name === "app" ? "" : "/health"}`)
  if (hosted) return `http://${hosted}:${port}`
  const url = `http://127.0.0.1:${port}`
  mkdirSync(logs, { recursive: true })
  const log = openSync(join(logs, `${name}.log`), "w")
  const child = spawn(command, args, {
    cwd: appDir,
    env: { ...process.env, ...env, PORT: String(port) },
    stdio: ["ignore", log, log],
    detached: true,
  })
  child.unref()
  started.push(child)
  for (const end = Date.now() + 60_000; Date.now() < end;) {
    if (await up(`${url}${name === "app" ? "" : "/health"}`)) return url
    await new Promise((done) => setTimeout(done, 300))
  }
  throw new Error(`${name} didn't start on ${port}; see ${join(logs, `${name}.log`)}`)
}
const serveApp = () => {
  if (appUrl) return appUrl
  // The canvas route imports the libraries' generated sources as text, so a clean checkout has none
  // of them until the build script makes them (ADR 0147): run it before Vite, which fails a literal
  // `?raw` import it cannot resolve.
  const built = spawnSync("pnpm", ["build:canvas-libraries"], { cwd: appDir, stdio: "inherit" })
  if (built.status !== 0)
    throw new Error("the canvas libraries didn't build; see app/src/lib/generated")
  // Bound to 127.0.0.1 so the URL every probe and flow uses reaches it whatever `localhost` means
  // here (the e2e-testing skill's gotcha).
  return serve("app", APP_PORT, "pnpm", [
    "exec",
    "vite",
    "--port",
    `${APP_PORT}`,
    "--strictPort",
    "--host",
    "127.0.0.1",
  ])
}
const serveMock = (name) =>
  serve(`mock-${name}`, MOCKS[name].port, "node", ["scripts/mock-hermes.mjs"], MOCKS[name].env)
function stopStarted() {
  if (keep) return
  for (const child of started) {
    try {
      process.kill(-child.pid)
    } catch {
      // Already gone.
    }
  }
}
function stopAll() {
  // Every lane's mock ports too: `down` also stops a sweep this CLI ran in parallel (lane n takes
  // MOCK_BASE + LANE_PORTS·n, up to MAX_LANES lanes).
  const ports = [
    APP_PORT,
    ...Array.from({ length: LANE_PORTS * MAX_LANES }, (_, index) => MOCK_BASE + index),
  ]
  spawnSync("fuser", ["-k", ...ports.map((port) => `${port}/tcp`)], { stdio: "ignore" })
}

function playwright() {
  if (process.env.PLAYWRIGHT_MODULE) return process.env.PLAYWRIGHT_MODULE
  const global = spawnSync("npm", ["root", "-g"], { encoding: "utf8" }).stdout.trim()
  // The ESM entry: importing the CommonJS index.js leaves `chromium` undefined.
  const found = [
    join(appDir, "node_modules/playwright/index.mjs"),
    join(global, "playwright/index.mjs"),
  ]
  const module = found.find(existsSync)
  if (!module) {
    console.error(
      "Playwright not found: install it globally, or set PLAYWRIGHT_MODULE to its index.mjs",
    )
    process.exit(1)
  }
  return module
}

async function runFlow(name, mockName) {
  const flow = FLOWS[name]
  const env = {
    ...process.env,
    PLAYWRIGHT_MODULE: playwright(),
    APP_URL: await serveApp(),
    MOCK_URL: await serveMock(mockName),
    SHOTS_DIR: shots,
    ...(headed ? { E2E_HEADED: "1" } : {}),
  }
  for (const [key, mock] of Object.entries(flow.extra ?? {})) env[key] = await serveMock(mock)
  const label = mockName === (flow.mock ?? "live") ? name : `${name} (${mockName} mock)`
  console.log(`\n== ${label}`)
  const result = spawnSync("node", [join(here, "..", flow.script)], {
    cwd: appDir,
    env,
    stdio: "inherit",
    // A hang guard, not a budget: a multi-case flow (panes runs seven) needs headroom on a slow
    // machine — its cases alone take ten minutes here — and a script killed here dies mid-case as
    // a closed browser.
    timeout: 1_200_000,
  })
  return result.status === 0 ? null : label
}

async function shot(path, press) {
  process.env.PLAYWRIGHT_MODULE = playwright()
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE)
  const app = await serveApp()
  const mock = await serveMock(polling ? "polling" : "live")
  process.env.MOCK_URL = mock
  const { hideDevtools, launch, settled, setUpBot, TEST_HOST } = await import("./lib.mjs")
  const browser = await launch(chromium, !headed)
  try {
    const page = await browser.newPage({
      viewport: { width, height },
      colorScheme: dark ? "dark" : "light",
    })
    // The bot's named host answers as the mock does, so a screen a shot draws has the host it would
    // have in a flow: its plugin's version, its files and its routines, not the empty states a dead
    // host leaves.
    await page.route(TEST_HOST, async (route) => {
      const url = new URL(route.request().url())
      await route.continue({ url: `${mock}${url.pathname}${url.search}` })
    })
    // A shot of a screen is the screen a reader gets: the image's own devtools stand where a
    // screen keeps its bottom-right control, and the flows that prove them hide the same two.
    await hideDevtools(page)
    await page.goto(app)
    const profileId = await setUpBot(page)
    await page.goto(`${app}${path.replaceAll("<bot>", profileId)}`)
    await page.waitForLoadState("networkidle").catch(() => {})
    await page.waitForTimeout(1000)
    if (press) {
      await page.click(press)
      // The press is over when the screen has stopped moving, which is what a shot waits for anyway.
      await settled(page)
    }
    const slug = path.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home"
    const file = resolve(out ?? join(shots, `shot-${slug}-${width}${dark ? "-dark" : ""}.png`))
    mkdirSync(dirname(file), { recursive: true })
    await page.screenshot({ path: file, fullPage: false })
    console.log(file)
  } finally {
    await browser.close()
  }
}

/**
 * Walks the app's routes once in a throwaway browser before any flow runs. A lane that hits a cold
 * dev server competes with the other lanes for the same first module graph, requests back up, and
 * pages come up blank; warmed, the transforms are already cached. A lane's parent warms it.
 */
async function warm() {
  if (process.env.E2E_LANE) return
  process.env.PLAYWRIGHT_MODULE ??= playwright()
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE)
  const app = await serveApp()
  process.env.MOCK_URL = await serveMock(polling ? "polling" : "live")
  const { launch, setUpBot, settleNav } = await import("./lib.mjs")
  console.log("warming the app's routes")
  const browser = await launch(chromium, !headed)
  try {
    const page = await settleNav(await browser.newPage())
    await page.goto(app)
    await setUpBot(page)
    // The feature switches open the routes and the chunks the flows drive.
    await page.evaluate(async () => {
      const { db } = await import("/src/lib/db.ts")
      await db.settings.update("settings", { meetings: true })
    })
    for (const route of ["/projects", "/code", "/routines", "/meetings", "/research", "/settings"])
      await page.goto(`${app}${route}`)
  } finally {
    await browser.close()
  }
}

/**
 * Runs one lane of a parallel sweep: this CLI again with its own lane number and mock ports, its
 * output forwarded a line at a time behind `[lane/lanes]`. Lanes share the app and stop only the
 * servers they started. Answers the lane's exit code and its captured output.
 */
function laneRun(lane, lanes, argv) {
  return new Promise((done) => {
    const forwards = [
      ...argv,
      "--shots",
      shots,
      ...(appUrl ? ["--app", appUrl] : []),
      ...(polling ? ["--polling"] : []),
      ...(keep ? ["--keep"] : []),
      ...(headed ? ["--headed"] : []),
    ]
    const child = spawn(process.execPath, [join(here, "cli.mjs"), ...forwards], {
      cwd: appDir,
      env: {
        ...process.env,
        E2E_LANE: String(lane),
        E2E_LANES: String(lanes),
        E2E_MOCK_BASE: String(MOCK_BASE + lane * LANE_PORTS),
      },
      stdio: ["ignore", "pipe", "pipe"],
    })
    let out = ""
    const forward = (stream) => {
      let pending = ""
      stream.on("data", (chunk) => {
        pending += chunk
        const lines = pending.split("\n")
        pending = lines.pop()
        for (const line of lines) {
          out += `${line}\n`
          console.log(`[${lane + 1}/${lanes}] ${line}`)
        }
      })
    }
    forward(child.stdout)
    forward(child.stderr)
    child.on("exit", (code) => done({ lane: lane + 1, code: code ?? 1, out }))
  })
}

if (invokedDirectly) {
  process.on("SIGINT", () => {
    stopStarted()
    process.exit(130)
  })

  try {
    if (!Number.isInteger(jobs) || jobs < 1 || jobs > MAX_LANES)
      throw new Error(`--jobs is 1-${MAX_LANES}, not ${jobs}`)
    if (jobs > 1 && command !== "all" && !FLOWS[command])
      throw new Error("--jobs runs flows (one or more, or all), nothing else")
    if (!command || command === "help" || command === "--help") {
      console.log(HELP)
    } else if (command === "list") {
      const pad = Math.max(...Object.keys(FLOWS).map((name) => name.length))
      for (const [name, flow] of Object.entries(FLOWS)) {
        const mock = flow.mock ? ` [${flow.mock} mock]` : ""
        console.log(`${name.padEnd(pad)}  ${flow.about}${mock}`)
      }
    } else if (command === "down") {
      stopAll()
    } else if (command === "up") {
      console.log(`app  ${await serveApp()}`)
      for (const name of Object.keys(MOCKS))
        console.log(`mock ${name.padEnd(12)} ${await serveMock(name)}`)
      started.length = 0
    } else if (command === "shot") {
      if (!rest[0]?.startsWith("/")) throw new Error("shot needs a path in the app, like /code")
      await shot(rest[0], click)
    } else {
      const swept = command === "all" ? Object.keys(FLOWS) : [command, ...rest]
      const unknown = swept.filter((name) => !FLOWS[name])
      if (unknown.length) throw new Error(`No flow named ${unknown.join(", ")}; see pnpm e2e list`)
      // A lane runs its own slice of the sweep (round-robin over registry order) and its own mocks;
      // every lane drives the one shared app.
      const names = laneOf(
        swept,
        Number(process.env.E2E_LANES ?? 1),
        Number(process.env.E2E_LANE ?? 0),
      )
      if (jobs > 1) {
        await serveApp()
        await warm()
        const lanes = await Promise.all(
          Array.from({ length: jobs }, (_, lane) => laneRun(lane, jobs, args)),
        )
        console.log(`\nScreenshots: ${shots}\nServer logs: ${logs}`)
        const failures = lanes.flatMap((lane) =>
          [...lane.out.matchAll(/^FAILED: (.+)$/gm)].flatMap((match) => match[1].split(", ")),
        )
        const crashed = lanes.filter((lane) => lane.code !== 0 && !/^FAILED: /m.test(lane.out))
        const passed = lanes.reduce(
          (count, lane) => count + Number(lane.out.match(/^All (\d+) passed$/m)?.[1] ?? 0),
          0,
        )
        // The sweep's own rule made mechanical: a failure under lanes re-runs serially before it
        // counts. Four browsers sharing one dev server flake where one alone passes.
        const still = []
        for (const label of failures) {
          const name =
            Object.keys(FLOWS).find((key) => label === key) ??
            Object.keys(FLOWS).find((key) => label.startsWith(`${key} (`))
          const mock = name
            ? (/\((\S+) mock\)/.exec(label)?.[1] ?? FLOWS[name].mock ?? "live")
            : null
          console.log(`\n== serial re-run of ${label}`)
          if (name && (await runFlow(name, mock)) === null) {
            console.log(`passed serially, a lane flake: ${label}`)
            continue
          }
          still.push(label)
        }
        if (still.length || crashed.length) {
          if (still.length) console.log(`FAILED: ${still.join(", ")}`)
          for (const lane of crashed)
            console.log(`FAILED: lane ${lane.lane} of ${jobs} exited ${lane.code} with no summary`)
          process.exitCode = 1
        } else if (failures.length)
          console.log(`All ${passed + failures.length} passed (${failures.length} only serially)`)
        else console.log(`All ${passed} passed across ${jobs} lanes`)
      } else {
        await warm()
        const failed = []
        for (const name of names) {
          const mock = polling && !FLOWS[name].mock ? "polling" : (FLOWS[name].mock ?? "live")
          failed.push(await runFlow(name, mock))
          if (command === "all" && FLOWS[name].alsoPolling && !polling)
            failed.push(await runFlow(name, "polling"))
        }
        const failures = failed.filter(Boolean)
        console.log(`\nScreenshots: ${shots}\nServer logs: ${logs}`)
        if (failures.length) {
          console.log(`FAILED: ${failures.join(", ")}`)
          process.exitCode = 1
        } else console.log(`All ${failed.length} passed`)
      }
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  } finally {
    stopStarted()
  }
}
