---
name: e2e-testing
description: Use when verifying a Gots app change end to end in a real browser against the mock Hermes, taking screenshots of the app, or adding a browser flow.
category: testing
---

# End-to-end testing Gots

Gots's e2e flows drive the real app (Vite) in headless Chromium with Playwright against the mock
Hermes (`app/scripts/mock-hermes.mjs`). The `e2e` CLI starts the app and whichever mocks a flow
needs, runs it, and stops them again. Pull requests don't run these. Before you call a change to
chats, sessions, polling or sync done, run the flows it touches: the ones covering the screens,
routes and state its diff moves (`pnpm e2e list` names them). **Don't run `pnpm e2e all` unless
you're asked to.** It takes over half an hour, and `.github/workflows/e2e-nightly.yml` runs the whole
registry on `main` every night (ADR 0029). `pnpm lint`, `pnpm typecheck` and `pnpm build` still have
to pass on top of that.

## The CLI

From `app/` run `pnpm e2e …`. From anywhere in the repo, `.agents/skills/e2e-testing/e2e …` does
the same.

```bash
pnpm e2e list                     # every flow, one line each
pnpm e2e chat-message             # one flow
pnpm e2e approval reattach        # several
pnpm e2e all                      # every flow, only when asked (nightly CI runs it on main)
pnpm e2e all --jobs 4             # the same, in 4 lanes at once (each lane its own mocks)
pnpm e2e approval --polling       # on the mock without its change stream, so the app polls
pnpm e2e live-poll --app http://localhost:15174   # against an app already running (say main's)
pnpm e2e shot /code --width 390 --dark            # a screenshot of any screen (below)
pnpm e2e up / pnpm e2e down       # start every server and leave it up, or stop them all
```

Each flow prints `PASS: …` lines, and the run ends with `All N passed` or `FAILED: <flows>`. On
failure, read the flow's output above that line, then look at its `<flow>-failed.png`. Server logs
are in `$TMPDIR/gots-e2e-logs/`.

The CLI reuses any server that is already up, so after `pnpm e2e up` each run starts at once. With
`--keep`, a run leaves its own servers running.

| Port | Server |
|---|---|
| 15173 | The app (Vite) |
| 18642 | Mock `live`: the plugin's change stream is open, so most screens poll only every 5 minutes |
| 18643 | Mock `polling`: `MOCK_NO_EVENTS=1`, polling like an older plugin |
| 18644 | Mock `legacy`: `MOCK_BLOCK_RUN_EVENTS=1`, Hermes v2026.9.24's blocked run stream |
| 18645 | Mock `no-dictation`: `MOCK_DICTATION=off` |
| 18646 | Mock `triage-new`: `MOCK_TRIAGE=new`, so triage opens a new thread |
| 18647 | Mock `triage-thread`: `MOCK_TRIAGE=thread`, so triage sends into the newest plain thread |
| 18648 | Mock `withheld`: `MOCK_WITHHOLD_PROMPT=1`, a host that never re-sends a prompt's request to a subscriber that arrives after it |
| 18649 | Mock `dropped`: `MOCK_WITHHOLD_PROMPT=1` and `MOCK_DROP_EVENTS_MS=1500`, a host that keeps no replay of a prompt's request and cuts every run's event stream a second and a half in |
| 18650 | Mock `slow-clarify`: `MOCK_WITHHOLD_PROMPT=1`, `MOCK_CLARIFY_GAP_MS=7000` and `MOCK_CLARIFY_LEAD_MS=3000`, a host that thinks before it asks and takes its time between two of a call's questions — longer than the question card holds its place |
| 18651 | Mock `fifo`: `MOCK_FIFO_RUNS=1`, a host that admits a turn posted while another of its session runs to the session's line, as Hermes does: `queued`, no row, until the one ahead ends |

A `--jobs N` sweep runs N lanes at once: lane n takes its own mock ports, starting at 18642 + 10n (its own mock
state) and every lane drives the one app on 15173. `pnpm e2e down` stops every lane's servers.

The CLI looks for Playwright in `app/node_modules`, then globally (`npm root -g`). If it's
elsewhere, set `PLAYWRIGHT_MODULE` to its `index.mjs`. The CommonJS `index.js` loads without
`chromium`. Never run `playwright install`, because cloud containers already have Chromium.

## Flows

| Flow | Checks |
|---|---|
| `chat-message` | A new chat sends its message, gets the whole reply, and shows in Recents |
| `bot-threads` | A bot opens its Main, its threads are cards where they began, `/thread` with text opens a thread with that message, back returns to its card, and triage's two answers read as a card with Undo or a Moved marker with its link |
| `card-widths` | A chat's subagent card and its waiting Question fill each container's own gutter at 1024 and 390px, where the pane is narrower than the reading column's 768px box, and stop at that box and centre at 1440px where the pane is wider; message text keeps its 736px reading column at 1440px and fills the pane where that is narrower |
| `thinking-line` | A turn told to think out loud and stall shows its working line before any thinking, with no row yet; two calls then run back to back with reasoning after each, so the thinking before them is one row above a single tool group and the two stretches that follow are drawn as ONE row under it, holding both stretches' words; the row a call ended stays open over the span it measured while the next one streams, all rows fold together at the first answer token, the merged row reading the sum of the two spans it holds, and a reload draws the same rows in the same places with the same numbers, every folded body out of the tree and the tab order. A second turn thinks at length in one run: opening it lands the thread on its newest words and keeps them there as the pieces arrive, a wheel up stops that follow, and the finished row opened by a tap draws its whole body — taller than the 30% of the screen the old cap held, its last words present, nothing clipped — with no cap, no fade and no Show more anywhere, at 390px and 1024px in light and dark |
| `approval` | A project session waiting on an approval shows in the sidebar's Waiting for input and its project's Waiting on you. Both move it to Idle once it's allowed |
| `reattach` | A reply still streaming when the page reloads picks its run up again and finishes |
| `history-pages` | A session opened mid-turn from another device loads the running turn whole, pages back a turn longer than a page twice, and keeps one reply per turn, at the end; a chat an older version split is mended by Load earlier. Main showed the running turn twice |
| `history-generations` | A session compacted on the host while this device already showed its turns keeps each of them shown once, in the thread and on screen, across a carried tail of two turns. Main showed the carried turns twice, around the messages sent since |
| `question-from-push` | A question opened from a notification in a chat not loaded here shows as waiting from the first frame, never "No answer", then its form; a chat not on the device yet opens once the chat list syncs. Main showed "No answer" and sent the second home |
| `question-reload` | A chat whose run already waits on a question, opened again on a host that never re-sends the request, recovers the form from the run's status within a second, draws no "No answer" card even for a frame of the load, and reads the answer back on the card |
| `question-drop` | A chat whose run waits on a question on a host that cuts the run's event stream a second and a half in, over and over: the question's form stays in the composer and the thread keeps its one waiting line across the drops, nothing reads as a missed question, and the answer still lands |
| `live-poll` | `runs/live` is read by one shared poll: at most 3 times in 25s with the session, its project and the sidebar open. Main read it 4 times |
| `photo-progress` | A message with a photo shows its reply's tool calls while it runs, on the `legacy` mock where the app follows the turn in the transcript. Main showed none |
| `stream-writes` | A streaming reply is written to IndexedDB at most 6 times a second on the mock. Main wrote it 7.5 times |
| `idle-requests` | An open chat with nothing happening makes at most 12 requests in 65s on the `polling` mock (6 of them the sidebar's `runs/live`). Main made 17 |
| `openui` | A reply's interface draws at 390 and 768px, light and dark; a block no component answers for stays code with the reply still ending; a patch landing while the thread is scrolled up leaves the reader's scrollTop and the interface where they were |
| `openui-reference` | The component reference draws every entry on its own column at 390 and 768px, light and dark, fetching neither drawing library until an entry draws it; a pasted block draws, a refused one draws its error beside its source, and a reload keeps nothing |
| `screens` | Projects, a project, Code, Routines, a chat and a started session load at 390 and 1024px, light and dark, with no console errors; the session's header draws no bot picture, centres its title over a line naming the bot and the repositories its width allows, and names no worktree branch |
| `meetings` | Meetings stays hidden until its Developer switch is on; then a transcript file written up as notes (empty sections saying so), a cited time opening the transcript at that line, an audio file sent in chunks and followed through Uploading and Transcribing to its recap (the timeline, the tally, a note with no source marked, an owner never named said so, a topic opened from a cited time and its Next button), a meeting recorded in the app (a stand-in `getUserMedia`, the clock holding while paused, End meeting sending it), a page reloaded mid-recording offering the unfinished recording to send, an action item's Start opening a session with its text in the composer, a question to the bot answered with cited times, a recording that fails once and Try again, an upload nothing is finishing (stalled, Delete only), search, and Delete, at 390, 1024 (dark) and 1440px (where the list stays beside the meeting as a pane) |
| `clarify-polling`, `clarify-transcript` | Answered questions survive stale polls, a reload and a fresh transcript |
| `code-sessions` | Project sessions stay out of Recents and open from their project |
| `dictation` | Dictation pieces, retries, the kept recording, the bot's words on the clip and on the end cleanup, and no mic where the host can't transcribe |
| `drafts` | Composer drafts are kept per chat and cleared on send |
| `submission` | Concurrent sends start one run and get one reply |
| `sent-at-once` | On the `fifo` mock, a steer during a long tool call stays in the thread across a rejoin and a reload until Hermes reads it, a steer into a run the page has not joined shows at once, a share into a running chat is drawn at once and stays past the plugin starting it, and a send left on its way (a chat and a new chat) reaches the host and stands when the chat is opened again |
| `image-skeleton` | A reply's images hold their cell while the plugin serves them (the route is held), then land at that size: one image and a gallery alike, phone and tablet, light and dark |
| `file-message` | A message sent with a file and a photo through the composer's `+` draws the photo in a Gallery cell and the file as a row naming it and its size; the same message read back on a device holding none of its bytes draws the same, and a tap on the row downloads it under the file's own name |
| `image-viewer` | A photo opened from a message holds its own box while it decodes |
| `fallback-models` | A bot's fallback models are recorded on its host from its settings: two picks in order, one removed, and no third offered |
| `delegation-model` | A bot's subagent model is recorded as its host's delegation model and read back, cleared to the bot's own with Current Model, and a plugin that never advertised `delegation_model` shows no field at all |
| `model-picker` | The picker's first view keeps the sheet's 24px gutter a provider's sheet stacked over it keeps, and every provider row wears a mark — its own artwork for a known provider, a neutral one where the app has none — at 390 and 1024px, light and dark |
| `mcps` | The bot's MCP page is opened from its settings list's MCP row: a `+` in the page's header adds a server, the bot's servers under *Your servers* and a plugin's under *From plugins*, each row its name over its health and no badge, a switch flipped off and back on, and an empty state, at phone and tablet widths |
| `mcps-gate` | A bot whose plugin answers without `mcps` has no MCP page on its settings list (its URL lands back on General), and one that lists servers without `mcps_write` lists them with no switch: no console error either way |
| `mcps-remove` | Remove server is offered in the Config tab of a server the bot's own config holds and on none a Hermes plugin provides, a cancel sends nothing, and a confirmed one takes the server away with the list showing what is left, at phone and tablet widths, light and dark |
| `mcps-catalogue` | The `+` in the MCP page's header, then Catalogue, opens Hermes's Catalogue with only the entries this bot doesn't have, no Added badge, a search narrowing it by name and by Hermes's own description, a search matching nothing saying so, and nothing added — the bot's own servers unchanged and no add sent — at phone and tablet widths, light and dark |
| `mcps-add` | An entry that declares values opens its form: a required one starred, a secret masked, a default pinned by the manifest filled in, a value the bot holds empty with Set as its placeholder, and the add refused until the required ones are given — at phone and tablet widths, light and dark |
| `mcps-custom` | A custom server is typed in by hand — a name, one transport, an address or a command with arguments, and its values under *Environment variables* — and lands with its values in the profile's `.env` and `${NAME}` in the block, at phone and tablet widths, light and dark |
| `mcps-server` | One server's sheet: Config shows its block, a value titled by its environment name alone, and one Save for the whole block; Tools lists the schema cache and Load tools probes that one server, at phone and tablet widths, light and dark |
| `mcps-access` | The health line of a server waiting on access (or whose grant failed) is the tap; the sheet starts the flow and opens the provider by itself with no address to copy or paste, a second opening answers the same URL, an address that isn't the flow's own is refused, and the site's own return page lands the grant and clears the row — at phone and tablet widths, light and dark |
| `afk` | A project's options menu carries an AFK row where its Host advertises `afk`, and the pop-up lists the project's tasks as the frontier AFK reads: ready oldest first, claimed marked with who has them, blocked naming the open task they wait on — with no row where the feature is missing and the Host's own refusal shown in place of a list, at 390 and 1024px, light and dark |
| `afk-switch` | The AFK pop-up's switch turns a project on and off, its row reading Turned off and Turned on, and a reload reads that setting back from the Host — the project's, not the device's — at 390 and 1024px, light and dark |
| `afk-switch-reasons` | Where the switch can't be offered it is shown off and disabled rather than hidden: no GitHub account, the reason said once rather than again for the frontier, a project already on keeping a live switch with the reason under it, and a plugin that lists tasks but never advertised `afk_switch`, at 390 and 1024px, light and dark |
| `afk-prompt` | A project's AFK pop-up draws the Prompt its runs are told — the host's default method where the project wrote none — with none of the workflow's own skill pickers beside it, and opens one writing sheet for those words: a bottom sheet below a laptop's width and the side drawer from it, Done writing them back so a reload reads the same, and a host that refuses leaving the words where they were typed — at 390, 768 and 1024px, light and dark |
| `network-log` | Developer's **Network log** records this device's own requests to a bot's host: a send and the stream its answer arrived on land in the table by their routes with waits and statuses, the strip reads the average, the slowest 5%, the failures, a stream's open time and the send's wait marked as not network time, a bot's pill picks and All takes it back, no address or key is drawn, and Clear empties it — at 390 and 1024px, light and dark |
| `bot-settings` | A bot's settings as a list of pages, at 1024px and on a 390px phone, light and dark. The pages live under **Advanced**, which the profile's own menu opens; the bot's bare address is its profile (ADR 0219). At 1024px `/settings/bots/<id>/advanced` takes the Settings menu's pane, its two captioned sections — *Gots* above its card of Coding and Notifications, *Hermes* above General, LLM Providers, Speech-to-text and Delegation — with General open beside it, and tapping Coding swaps that pane to `/coding` while the same list element stays put at the same box. On a 390px phone the chat's title presses onto the profile, the profile's menu presses onto the list, the list pushes with a back control and a page pushes over it with one of its own, back landing on the list and then on the profile and then on the chat; the profile wears the out-of-date plugin's banner over its cards and carries Delete bot at the foot of its column, at both widths, light and dark |
| `afk-claim` | Turning a project on has its Host claim the oldest ready task: the pop-up names what AFK is holding, the frontier no longer offers it, a reload reads the same task back, and a GitHub refusal leaves the switch on with its reason shown in the pop-up, at 390 and 1024px, light and dark |

The new flows live in `app/scripts/e2e/`. The older ones are `app/scripts/regression-*.mjs`, which
the CLI runs by name.

## Screenshots

An agent sees the app through PNG files. It captures them in three ways:

1. **Any screen, on demand.** `pnpm e2e shot <path>` sets up the bot against the mock, opens the
   path, waits for the network to settle, saves a PNG and prints its path. `<bot>` in the path
   stands for the bot's id. Options are `--width` (390 is a phone, 1024 a tablet, 1440 the
   default laptop), `--height`, `--dark`, `--polling`, `--out <file>` and `--click <selector>`,
   which presses one control before the capture — a menu, a sheet or an editor a screen only
   holds once something is pressed — and waits for the screen to settle rather than for a clock.

   ```bash
   pnpm e2e shot /routines --width 1024
   pnpm e2e shot /code/'<bot>'/p_1a2b3c4d --width 390 --dark
   pnpm e2e shot /settings/appearance --out /tmp/appearance.png
   ```

2. **Each step of a flow.** Inside a flow, `await shot("waiting")` saves `<flow>-waiting.png`, and a
   failing flow saves `<flow>-failed.png`. They go to `$TMPDIR/gots-e2e/`, or to `--shots <dir>`.
   Take a shot at each state a reviewer would want to see.

3. **In a script of your own.** Use `page.screenshot({ path, fullPage: true })` for a whole page,
   or `page.getByRole(…).screenshot({ path })` for one element, such as a card or a sheet.

To look at a screenshot, open the PNG with the file-reading tool, which shows images, and check the
screen. A passing assertion doesn't catch a clipped sheet or a broken dark mode. To show the user,
copy the PNG into a folder you can deliver from, such as the project's shared files in Claude
Projects, attach it to your reply, or describe what it shows. Never commit screenshots.

## Adding a flow

1. Write `app/scripts/e2e/<flow>.mjs` on `lib.mjs`:

   ```js
   import { app, assert, flow, pass } from "./lib.mjs"

   await flow("my-flow", async ({ page, profileId, seed, send, lastReply, until, shot }) => {
     await seed([{ id: "e2e-mine", title: "Mine", projectId: "p_1a2b3c4d" }])
     await page.goto(`${app}/c/e2e-mine`)
     await send("clean up")
     await page.getByRole("button", { name: "Allow once" }).waitFor({ timeout: 20_000 })
     await shot("approval")
     pass("the approval shows")
   })
   ```

   `flow(name, body, { viewport, dark })` points the first bot at the mock and skips the setup
   wizard. The other helpers do the rest:
   - `seed` writes chats to Dexie, titled for good and with a session id new to the mock.
   - `send` types into the composer and sends.
   - `lastReply(chatId)` reads the newest reply's status and length.
   - `until(check, ms, what)` polls a check.
   - `shot` captures the page at rest (animations run to their end), and `settled(page)` waits until
     nothing is still moving before a box or a class is read. Wait for what the flow needs — a
     row, a request, a draft written — never for a fixed time; a fixed wait is only for a window
     the flow measures, something that must not happen within it, or a recording's own length.
   - `held(pattern, fail)` holds requests matching a pattern back until its `release()` (10s at most),
     so a placeholder can be looked at while the bytes are still coming; `fail` answers a url ending
     in it as a file the host can't serve.
   - `watchSkeletons()` records every skeleton the page renders, `skeletons()` reads them and
     `stopSkeletons()` ends it: a placeholder can live for a single commit, which polling misses.
2. Register the flow in `FLOWS` in `app/scripts/e2e/cli.mjs`: its script, a one-line `about`, and,
   if it needs one, `mock` (another mock), `alsoPolling` (also run on the polling mock under `all`)
   or `extra` (more mock URLs as env vars). A new mock variant goes in `MOCKS` there and in the
   port table above.
   Give it a row in `docs/e2e-flow-audit.md` too, with its verdict and why no lower tier reaches
   it: `app/scripts/test-e2e-registry.mjs` fails the app's gates on a key with no row, and on a
   stay beyond the ten (ADR 0019).
3. Drive the mock with words in a message: `clean up` asks for an approval, `long` streams slowly,
   `ask` asks a question, `plan` writes a plan. The header of `app/scripts/mock-hermes.mjs` lists
   its words and env vars, and `.agents/skills/mock-server-scenarios.md` has recipes. Seeded
   projects include `p_1a2b3c4d` (Gots) and `p_9c0d1e2f` (Smart Home, two repos).
4. Assert on what the user sees. Use roles and names, such as
   `getByRole("region", { name: "Waiting on you" })` or `getByRole("navigation", { name: "Recents" })`,
   or Dexie rows for message state. Don't pass an async predicate to `page.waitForFunction`: its
   promise is truthy, so the wait ends at once. Use `until`.
5. To count requests, use `page.on("request")` and bound the count by the timing in
   `src/lib/freshness.ts`. Run the flow on the polling mock, because with the change stream open
   most screens barely poll.
6. Prove the flow can fail by running it against main:

   ```bash
   git worktree add /tmp/gots-main origin/main
   ln -s "$PWD/app/node_modules" /tmp/gots-main/app/node_modules
   (cd /tmp/gots-main/app && pnpm exec vite --port 15174 --strictPort &)
   pnpm e2e <flow> --app http://localhost:15174
   ```

   If it passes there too, it doesn't test your change. Afterwards, free the port with
   `fuser -k 15174/tcp` and run `git worktree remove --force /tmp/gots-main`.
7. Look at the flow's screenshots for every width and mode you touched.

## Gotchas

- At 1440px a project session opens beside its project and the sidebar. That one screen shows all
  three views of a session's state, which is where to check that they agree.
- The mock keeps its state between flows, so `seed` gives each run new session ids. Hermes's
  auto-title renames a chat after its first turn unless it is seeded with `titleEdited: true`, as
  `seed` does.
- Cloud containers block `models.dev`, so the proxy reports failed connections to it. That's
  harmless: context windows are just unknown.
- A send from the composer while a reply is still streaming *queues* the message instead of sending it,
  so a flow that needs a send to fail — no host, a refusal — waits for the chat to be idle first: poll
  Dexie until no message is `streaming` and none is `queued`.
- A computed style read from the wrong element lies: a bubble's colour sits on its content
  (`[data-slot=bubble-content]`, which takes it from the frame's variant) while its dimming sits on
  the frame (`[data-slot=bubble]`, the `opacity-*` class). A child's own `opacity` is `1` whatever its
  parent wears, so probe the element that carries the property.
- A bot's list rows are `main ul a[href^="/c/"]`, not `ul a[href^="/c/"]`: the sidebar's Rooms
  section links rooms at `/c/<room>` too, so an unscoped sweep counts a room as one of the bot's
  chats and a count of two never comes true. Read the list in the main pane.
- When a selector stops matching, check whether the app renamed it before you blame your change.
  The sidebar's chat list went from "Conversations" to "Recents".
- A chat's pane is not the window's width: at a 1024px viewport the docked sidebar takes 320px, so
  the pane is 704px and the thread's box 694px — narrower than the 768px reading column — and its
  text and its cards take the same width there. A flow that asserts the column needs a laptop width
  (1440px), and one that measures a card against the pane must subtract the scrollbar the thread
  reserves (`offsetWidth - clientWidth`, 10px with `scrollbar-thin`) before comparing.
- Don't `pkill -f` with a pattern from your own command line, because it kills your shell. Use
  `pnpm e2e down`, or a bracketed pattern that can't match itself (`pkill -f 'mock-herme[s]'`).
  `fuser` isn't installed everywhere, so `fuser -k <port>/tcp` can no-op silently: an old server
  then keeps the port *and* its state, which reads as a regression in your change. Check with
  `pgrep -af <name>` and kill by pid.
- A dev server that was already running when the tree changed (a rebase, a checkout, a peer's
  commits) can hold a stale dependency graph: a lazily imported route then fails to load and the
  flow reports a missing control — `504 (Outdated Optimize Dep)` in the browser console is the tell.
  Restart the app (clear `node_modules/.vite` first) before reading the failure as a regression.
- A regression that seeds a fixed chat id — `regression-submission.mjs` uses `overlap-test` — reads
  that session's transcript off the mock, so it passes only against a mock that hasn't served it
  before. Restart the mock between runs of one.
- Locate the composer by its label, not its role: the textarea is `role="combobox"` while the `/`
  menu is open and `role="textbox"` when it isn't, so `getByRole("textbox")` hangs in one state
  after a `fill("/")` opened the menu. `page.getByLabel("Message")` holds across both.
- Never run `prettier --write` over `app/scripts/` — the format gate covers `src/` only, and the
  mock, the flows and the node tests are deliberately unformatted (the mock's long single-line
  object literals). One run turns a three-line edit into a diff of thousands of lines: revert with
  `git checkout --` and re-apply by hand. Read a `prettier --check scripts/...` warning as
  expected, not as a failing gate.
- A Vite started without `--host` binds `::1` alone while a `localhost` that resolves to
  127.0.0.1 never reaches it. The CLI starts its own app on `--host 127.0.0.1` and its readiness
  probe tries `127.0.0.1`, `localhost` and `[::1]`, answering with the name that serves — so
  `pnpm e2e up` works either way. An app started elsewhere still needs the match: `--host
  127.0.0.1` and `--app http://127.0.0.1:<port>`, or `--host 0.0.0.0` when the port is published
  out of a container.
- A lane costs a browser — roughly 150 threads plus its mocks. On a box whose cgroup caps threads
  (`pids.max`), too many lanes show up as browsers dying (`Target crashed`, `SIGTRAP`,
  `pthread_create: Resource temporarily unavailable`) or pages failing every module load with
  `net::ERR_INSUFFICIENT_RESOURCES`, which reads as flaky flows. That is the cap, not the flow:
  size `--jobs` to the box (`.agents/skills/verify-gots/visual doctor` reports the budget), and re-run
  a flow that flaked under contention serially — report it, don't rerun until green.
