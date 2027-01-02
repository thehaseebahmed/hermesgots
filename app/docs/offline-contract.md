# The offline contract

The app is read-only with no host to answer (ADR 0291). This page is what that means, item by
item: every place the shell draws, every screen it pushes, every module that asks a host, and every
asset group the build names, held to one of three contracts.

| Contract | What the app does with it |
| --- | --- |
| `cached` | The answer is kept on the device once it has been read, and its screen opens from that copy while the device or the host is away. A read that cannot land keeps what the screen already shows rather than replacing it with an error. |
| `local` | The data is this device's own. It is written here first and reaches the host afterwards, if there is one to reach. |
| `online-only` | The thing cannot be done without the host. Its surface says so, rather than showing a stale answer or accepting a press it cannot keep. |

Two things follow from the table and are not repeated in every row: a write is never queued or
replayed, so every host-backed mutation is drawn muted or disabled while its host cannot be reached
(ADR 0291); and a screen holding no copy of what it was asked for says so plainly instead of drawing
an empty one, since an unvisited chat drawn as a new one is a lie about the reader's own history.

A row whose behaviour is not built yet names the plan's step in its note. The rows and this page are
held together by `scripts/test-offline-contract.mjs`, which also derives the places, the host reads
and the asset groups from the app rather than from a list here — a place, a module or an asset group
with no row fails the gates.

## The table

### place

| Item | Contract | What it means |
| --- | --- | --- |
| `chat` | cached | A visited chat's newest page and its sidecars are kept on the device; an unvisited one says it is not here rather than greeting you. |
| `canvas` | cached | The device board opens from saved widget source and data even when the canvas list is unavailable. The full canvas page and writes still need its host. |
| `research` | cached | A mission's last answer from its host is kept, so the list and a visited mission open with the host away (step 5). |
| `meetings` | cached | The meeting list and a visited meeting's notes are kept; its recording is online-only, since audio is no part of the device copy (step 5). |
| `shelf` | cached | The shelf's rows and a visited text or markdown document are kept; a saved video or audio clip is online-only (step 5). |
| `threads` | local | Threads lists side chats only. Its list, pins, mutes and archives are device rows, merged with each host when it answers. |
| `projects` | cached | The server's projects, a session's files and pull requests keep their last answer; the board opens from that copy (step 5). |
| `code` | cached | A code session is a chat over the same transcripts and its own host reads, so it opens from the copy chat and projects keep. |
| `routines` | cached | The routine list and its recent runs open from the last answer; changes require the host. |
| `rooms` | cached | The room list is the chat list's own room records, and a visited room's page of the Host's log is kept on the device (ADR 0116), so both open offline; sending, answering and making a room need the host. |
| `market` | online-only | A shop of things to add is only worth reading from the host that would add them; what it answered stands while the app runs, and with the host away the page says so. |

### screen

| Item | Contract | What it means |
| --- | --- | --- |
| `settings` | local | Every setting this app keeps is on the device; the pages that read a host's own settings say when they cannot reach it (step 5). |
| `profile` | cached | A bot's profile files, model and fallbacks keep their last answer, and its subpages read from the same copy (step 5). |
| `host-detail` | cached | A host's own record and the bots it serves keep their last answer (step 5). |
| `sub-agent` | cached | A subagent's own session reads through the transcripts the device keeps (step 6). |
| `share` | online-only | A share is written to the site, which cannot be reached offline; the sheet says so instead of accepting the press. |
| `setup` | online-only | Linking a host is the one thing setup does, and it needs the host to answer; it says so rather than failing quietly. |
| `legacy-links` | local | An older address is turned into this app's own, which reads nothing from a host to do it. |
| `previewer` | cached | Visited text, markdown and code keep their words, and a diagram its drawing; audio and video are online-only (step 7). |

### host-read

| Item | Contract | What it means |
| --- | --- | --- |
| `src/components/use-routine-runs.ts` | cached | A routine's newest runs are part of what its line says, so they are kept with the line (step 5). |
| `src/lib/account-hosts.ts` | online-only | Giving a linked bot its host credential, inheriting a linked host's sign-in and counting signed-in devices are exchanges with the host and the site; offline the handoff is skipped and sign-out stops at the site's sign-out. |
| `src/lib/bubble.ts` | local | The phone keeps the last block the page wrote it, so a Bubble take starts without the page; the takes it hears are logged to the host when one answers. |
| `src/lib/canvas-copy.ts` | cached | A canvas's collections are swept into a copy the page reads from, but for one too big or too heavy to sweep: that one is read from the host as the page asks, so it fails with the host away (ADR 0334). The copy moves onto the device so a visited canvas opens without its host (ADR 0293, step 7). |
| `src/lib/canvas-host.ts` | cached | The list, a version and a build keep their last answer; a change is a write and is refused with the host away (step 7). |
| `src/lib/widget-source.ts` | cached | Widget source and relevant documents are kept per credential; a widget is drawn from the saved snapshot when the host is away and marks unavailable or partial data honestly. |
| `src/lib/chat-sync.ts` | local | The chat list is this device's rows, merged with each host's list when one answers; the merged copy stands when none does. |
| `src/components/continuous-talk-provider.tsx` | online-only | The launcher appears only with a ready voice capability from the selected host; offline readiness is not assumed. |
| `src/lib/continuous-talk-api.ts` | online-only | A voice call requires its selected host. Unknown background status is not a completion, and already admitted work remains on the host. |
| `src/lib/dictations-host.ts` | cached | History's rows keep their last answer, so the page opens with the host away (step 5). |
| `src/lib/host-agents.ts` | cached | Peers, external agents and the mention roster keep their last answer (step 5). |
| `src/lib/host-config.ts` | cached | A settings tab keeps the block its host last answered, and writes are refused rather than queued (step 5). |
| `src/lib/host-stream.ts` | online-only | The change stream is the host's own; while hidden or offline it closes and the existing polls keep reading each screen's rows as before. |
| `src/lib/hermes-sign-in.ts` | online-only | Signing in with Hermes is an exchange with the host that has to answer; with no host the form says it could not reach it, and nothing is queued. |
| `src/lib/job-output.ts` | online-only | A running job's output is the host's answer now; the view says it could not read the job when the host is away. |
| `src/lib/link-host-runtime.ts` | online-only | Linking is one exchange with a host that has to answer; there is nothing to keep. |
| `src/lib/live-runs.ts` | online-only | What a run is doing now is the host's answer and nobody else's; a poll that cannot land says nothing rather than the last thing it said. |
| `src/lib/llm-accounts-host.ts` | online-only | The Accounts section's rows and the sign-in are the host's answers now; with the host away the read fails and the section draws no rows. |
| `src/lib/mcp-host.ts` | cached | The tool servers a bot has keep their last answer; connecting one is a write and is refused (step 5). |
| `src/lib/meetings-host.ts` | cached | The list and a meeting's notes keep their last answer; the recording and every step that makes one are online-only (step 5). |
| `src/lib/plugin-info.ts` | cached | What a host says it can do is kept on the device, or every gated control collapses to hidden on a cold offline boot (step 5). |
| `src/lib/plugin-info-core.ts` | cached | What a host says it can do is kept on the device, or every gated control collapses to hidden on a cold offline boot (step 5). |
| `src/lib/plugin-request.ts` | online-only | This is the request itself: an ask with no host to answer is a failed ask, and it says which failure. |
| `src/lib/preview-download.ts` | online-only | Saving a picture, clip or recording reads its signed address's bytes, which needs its host or a copy already on the device; a note, page or diagram saves the words or drawing the panel already holds. |
| `src/lib/preview-host.ts` | cached | A note's or a page's words are kept under the Previewer's budget; the signed address of a picture is not, since it expires (step 7). |
| `src/lib/profile-discovery.ts` | online-only | Discovering a host's profiles is a pass over a host that answers; the rows it writes are this device's own and stay. |
| `src/lib/profile-host.ts` | cached | A bot's files, model and fallbacks keep their last answer; writing any of them is refused with the host away (step 5). |
| `src/lib/projects-host.ts` | cached | Projects, a session's files and its pull requests keep their last answer; the writes that change a board are refused (step 5). |
| `src/lib/providers-host.ts` | cached | The provider block, with each key as the mask the host made of it, keeps its last answer (step 5). |
| `src/lib/push-routes.ts` | online-only | Subscribing a device, muting a bot and dismissing a notice are writes to a host; a press with no host tells the reader so. |
| `src/lib/read-sync.ts` | local | A chat's read point is written here first and batched to its host, so the mark stands with the host away. |
| `src/lib/research-host.ts` | cached | A mission's last answer keeps on the device; starting one or answering its brief is a write and is refused (step 5). |
| `src/lib/room-host.ts` | cached | A room's log is read by sequence and kept on the device; a send, an answer, a stop, a file and a create are writes the host must answer, and are refused with it away. |
| `src/lib/research-share.ts` | online-only | A share is sealed on the device and then written to the site, so the link only exists once the site answers. |
| `src/lib/routine-inbox.ts` | cached | A bot's unread answers and each opened answer keep their last copy; a read made with the host away is kept and sent with the next one, and starting a thread from an answer is refused. |
| `src/lib/routines-host.ts` | cached | A bot's routines and their runs keep their last answer; a change to a routine is refused (step 5). |
| `src/lib/search-host.ts` | online-only | What is inside a thing is the host's to look through; with it away, search finds names from the kept lists and the words of the rooms and chats this device keeps, and says so. |
| `src/lib/session-host.ts` | cached | A session's workspace and mode are kept on the chat's own row already, so the screen opens from it and writes are refused (steps 5 and 6). |
| `src/lib/shelf-host.ts` | cached | The shelf's rows and a visited document keep their last answer; saving, asking and changing are refused (step 5). |
| `src/lib/skills-host.ts` | cached | The skill list and a skill's own file keep their last answer; switching one on or off is refused (step 5). |
| `src/lib/automations-host.ts` | online-only | An automation and its runs are the host's: with it away the Routines home shows no list, an open builder keeps the unsaved draft on screen, and nothing is saved, turned on or run. |
| `src/lib/speed-test-host.ts` | online-only | A test runs on the host and its figures are the host's; with the host away the page says so and starts nothing, and a running test carries on there. |
| `src/lib/speech-host.ts` | cached | The speech and provider blocks keep their last answer; a pick is a write and is refused (step 5). |
| `src/lib/stt-host.ts` | cached | A provider's masked key and address keep their last answer; writing one is refused (step 5). |
| `src/lib/sync-server.ts` | local | The six documents are merged into rows this device keeps; a pass that cannot reach the server leaves them as they are. |
| `src/lib/thread-marks.ts` | local | A pin, mute, rename, archive or delete is written here first and travels to the host afterwards. |
| `src/lib/usage-host.ts` | online-only | Account usage, session context and fallback chains are read live from the host; with it away no copy is drawn, so the ring and note stay off and Usage has no numbers. |
| `src/lib/browse-host.ts` | online-only | The tabs open in your Chrome and a picture of one: both are only true now, and driving a page needs the host. |
| `src/lib/phone-host.ts` | online-only | A bot's phone and a picture of its screen: both are only true now, and pairing or driving the phone needs the host. |
| `src/lib/mcp-access.ts` | online-only | Signing a bot in to a tool server is an exchange between the host, the server's own page and this app; there is nothing to keep. |
| `src/lib/market-host.ts` | online-only | The marketplace's shelves, listings and pictures come from the bot's host, which reads the sources; adding, switching off and removing are writes and are refused with it away. |
| `src/lib/webbridge-host.ts` | cached | The WebBridge setting keeps the host's last answer in place of the separate local-storage copy it kept before (step 5). |
| `src/chat-next/api.ts` | cached | The chat's own reads: the newest page of a transcript, an older page, the archive, and the run a turn is following. The chat store keeps the rows the chat and code session drivers read, so a visited chat opens without its host; the sub-agent and routine callers still need their step 6 copy. |
| `src/chat-next/attach.ts` | online-only | A file a message is sent with goes up to the host before the turn starts, so a send with an attachment has nothing to keep and no host to save it on. |
| `src/lib/hermes.ts` | online-only | Whether a host answers, and linking or renaming a profile on it: a question about the host itself, asked while linking, and nothing a device can answer for it. |
| `src/lib/thread-lines.ts` | cached | A thread row's last line and the title Hermes gave a chat still called New chat, read from the session itself since no route lists either; both keep with the chat's rows (step 6). |
| `src/lib/routines-today.ts` | cached | A bot's routines still to run today, read once a minute while Threads or the profile shows; the last answer stands while its host cannot be asked (step 5). |

### asset

| Item | Contract | What it means |
| --- | --- | --- |
| `**/*.{js,css,html,svg,png,woff2}` | cached | The precache: the app's shell, its styles, its fonts and every place's lazy chunk, so a cold boot offline draws the app itself. |
| `assets/mermaid/` | online-only | About 5 MB of diagram renderer, cached the first time a diagram is drawn and never at install; a diagram never drawn is not drawn offline. |
| `assets/canvas-css/` | cached | The canvas Tailwind compiler, about 320 kB, moves into the precache so a visited canvas is styled offline even if it never compiled before (ADR 0293, step 7). |
| `assets/canvas-libraries/` | cached | The libraries a canvas page can ask for and the icon set its home-screen shortcut draws from, about 2.4 MB, fetched the first time a canvas asks and kept with no age limit; a visited canvas draws offline, and a phone that never opens one never downloads them. |
