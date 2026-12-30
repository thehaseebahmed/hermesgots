# Gots

Gots is a client for one Hermes Agent server: chat with your bots from a phone, and watch the work they do on your behalf.

## Language

**Account session**:
Who you are to Gots. Signed out means it has ended, and only a fresh sign-in brings it back.
_Avoid_: login, account, user, "logged out"

**Account**:
The thing Gots keeps documents, bot links and a place on the board for: one per email a provider proved, however many providers the person signed in with (ADR 0207). It is not an **Account session** — a device signs in again to the same account as often as it likes, and a Google sign-in reaches an account first made with GitHub.
_Avoid_: user, profile

**Pick row**:
One row of a list a pop-up offers — a model, a bot, a mode, a Prompt, a skill to run, a pull request, a setting's value. It is a control, not a list row: 44px at its shortest, one mark, a name, at most one muted line, and the one state its mode promises.
_Avoid_: option row, list item, choice row

**Pick group**:
The list a pick row sits in, and the thing that says what its rows are: one of several, each on its own, a way out, or a cursor to run. A row outside one is a way out.
_Avoid_: picker list, options list

**Cursor**:
The row a list's keyboard is on, which is not the row that is chosen. The `/` menu has a cursor and no choice; a settings pick has a choice and no cursor.
_Avoid_: highlight, focus

**Section**:
One titled band of a list, drawn in a fixed order with its count and left out when it holds nothing: a session list's Pinned, Waiting for input, Ready, Running, Idle and, in a project's Sessions tab, Closed.
_Avoid_: group, band, bucket, heading

**Selection**:
A list in the mode where its rows are picked to be acted on together rather than opened. It is entered by a finger held on a row or by **Select** in the screen's `…`, and left by Cancel, by a verb's press — the batch then runs in the background — or by the app's back press, which puts the selection away before it leaves the screen. What it offers is the verbs the whole pick shares — **Archive**, **Resolve** and **Delete**, a verb the pick does not share greyed out rather than hidden — each row written through the act its own `…` already makes, Delete asking once for the lot (ADR 0245). It takes the screen's own bar while it stands: the way out, the count and the verbs where the title and its `…` were. It stands in Home's tree, the Code list and a project's Sessions tab.
_Avoid_: bulk mode, multi-select, checkboxes, marquee

**Identity**:
The sign-in service an account session lives in. The Android app talks to it directly; the browser goes through the library.
_Avoid_: auth server, login service, GoTrue

**Sign in with GitHub**:
The only way to get an account session. On Android it leaves the app and comes back through a Custom Tab.
_Avoid_: log in, authorise, connect account

**Sync**:
The copy of your bots, prompts, appearance switches, share links and coding choices kept for you on the sync server.
_Avoid_: backup, cloud, account data

**Sync server**:
The host that holds a sync group's documents, in the Gots plugin's store. The first host the user links becomes the sync server.
_Avoid_: backend, cloud, "the server"

**Sync group**:
One set of synced documents shared by servers. A server belongs to at most one sync group.
_Avoid_: account, workspace, organisation

**Bot host**:
A host linked in a sync group after the sync server: it keeps its own bots' chats, sessions and work, and adds its bot to the group's documents.
_Avoid_: secondary server, worker, replica

**Gots CLI**:
The standalone Node/TypeScript host service (`@hermesgots/cli`, command `gots`) that serves local coding agents (Claude Code, and later Codex) over the subset of the Hermes and Gots plugin APIs used by `app-next/`, without requiring Hermes Agent.
_Avoid_: wrapper, bridge, local daemon

**Host runtime**:
The optional `runtime` field (`"claude"` or `"codex"`) a Gots CLI host reports from `GET /api/plugins/gots/info` so the app knows which agent powers a bot and picks a matching default name. Absent means a Hermes Agent host.
_Avoid_: engine, backend, provider

**Profile list**:
The profiles a linked host serves, read by the app from `GET profiles` as bots: each one's address, key and previous names, so a rename follows its bot.
_Avoid_: registry bots, adopted profiles

**Setup**:
The first run, one step at a time: welcome, link a host, find the bots it brings and meet them. Its last step writes `setupDone`, which is what stops the app asking again; a device that was set up before opens straight into its chats.
_Avoid_: onboarding, wizard, first-run flow

**Derived fact**:
Something worked out about a bot's data rather than read straight from it — how many tasks are done, what a context is measured against, what usage cost, why a tool call failed.
_Avoid_: calculated value, computed field, aggregate

**App-level calculation**:
A derived fact worked out in the app from what a bot's host holds. Gots doesn't have any: a fact a host could work out is worked out on the host.
_Avoid_: client-side computation

**Session state**:
What a project session is doing — idle, working, waiting on the user, or closed by the user as resolved or discarded. A run in flight is read first: while the session's own run runs, it is working, and no wait mark from a moment before it starts counts (it is what puts the row in the Code list's Working). Waiting is the user's move: an answer, an approval, a plan review, a stall, or a live pull request's checks to watch. A session whose subagents are still at work is working, whether or not a turn is live, and so is one whose finished subagents still owe it a wake turn — the window between the last subagent ending and that turn starting, when nothing runs and nothing streams and the bot is about to carry on. A **session close** still running is none of these: the user already ended the session, and what the host does afterwards is the close. Composed from the host's run status, its subagents, its owed wakes and this device's own marks, not derived from one source.
_Avoid_: status, state machine

**Session close**:
The host's work of shutting a session down after the user ends it: its worktrees removed except those whose work is uncommitted or unpushed, its open pull requests closed and their pushed branches deleted on GitHub. Delete and code session Archive ask for it, and it runs on the host beside the row rather than behind the button.
_Avoid_: cleanup, teardown, close job, close task, discard run

**Close report**:
What a session close ended with — the worktrees it kept and why, each repository's closed pull request and deleted branch, and anything it could not do — kept on the host until a device reads it, and told once per device.
_Avoid_: result, outcome, close status, close error

**Run finished**:
A run that has ended and has no active subagents — the one answer to whether the work it started is over, read by whatever draws or tells it: a turn's end ends its own stream, and a delegation that turn set to work carries the run on past it, so neither is read alone.
_Avoid_: turn over, run complete, session idle

**Last activity**:
The most recent event a session has seen — a turn ending, its pull request moving, the session being resolved or discarded — worked out from those moments rather than stored as one.
_Avoid_: updated at, updatedAt, last update

**News**:
A run that stopped and the reader has not looked since: it ended — finished or failed — or it stopped to ask something (a question, an approval, a plan waiting for review), in a chat, a coding session, a mission or a meeting. It is what the app's dot wears and what the sidebar's feature rows count, and it is exactly the set a phone's notifications cover: a run the reader stopped is neither, since nobody needs news of work they stopped (ADR 0267). A run working over its calls is **not** news, however much it has said: the row already says it is working, and the end lands when the run does (`chat-news.ts`, ADR 0267; a coding session's pull request checks are its own news too, ADR 0046).
_Avoid_: activity, unread events, new content

**Read mark**:
When a device last had a chat, a coding session, a research mission or a meeting in front of it. It stays on that device and is never synced, and a status pulled from the account is never written into it; it is one of the two facts an item's read point is made of (`read-marks.ts`, ADR 0188). A mark is monotonic, and the oldest drop once the store is full.
_Avoid_: last seen, read receipt, unread count

**Read status**:
When an item was last read on any of the account's devices. It is carried to the account as a sealed document and merged per item with the later moment winning, so an item opened on one device is read on all of them. It is one of the two facts an item's read point is made of; a device's read marks never travel and the status is never written from them. The Unread pill and every dot read the read point, and each of the sidebar's four main-feature rows — Chat, Code, Research, Meetings — shows news from the items it leads to.
_Avoid_: last read, seen at, read receipt

**Read point**:
The moment an item has been read to, as the later of this device's read mark and the account's read status (`read-point.ts`, ADR 0188). It is what every dot and the Unread pill measure, so a marker clears on a device that did not read the item while a device offline since its own read still knows the thread was rendered. An item read nowhere has no read point, so nothing is ever behind it.
_Avoid_: read marker, unread timestamp, seen marker

**Question**:
A bot's ask its user must answer before its turn can go on, drawn in place of the composer, and never kept back by work the bot has running. One call may put several, and they are one card: a page per question with arrows between them, the page showing the one the host waits on, because a host asks them one at a time and moves on only as each is answered.
_Avoid_: clarify, prompt, ask

**Approval**:
A bot's request to take a sensitive action, answered Once, Session, Always or Deny, drawn in place of the composer and, like a question, never kept back by running work.
_Avoid_: permission prompt, consent, authorization

**Card**:
A block Gots draws for itself inside a chat — a question, an approval, a subagent's work, a session's state — as opposed to a message, a row of a bot's chat list, or the blocks of an interface the model drew. It comes in two shells and three kinds: a card that waits on the reader floats over the thread in its own colour, a card that records what happened lies flat and muted, and a card that stops the session — read-only, resolved, discarded — floats and stays mute, because it says a decision was taken rather than raising a fault. Its title is the app's words and keeps the app's face; what the bot said inside it takes the **Code face** in a session.
_Avoid_: panel, box, widget, chip

**Conversation**:
The stored record of one chat: the row a bot's list shows and sync carries. A coding session's conversation also names its project.
_Avoid_: chat object, session record, thread

**Code face**:
The face a project session's own words are drawn in, as against the app's face that chrome keeps
everywhere: what the bot said and wrote — its reply, its thinking, its questions and their choices,
an approval's description, a subagent's goal — and what the user typed or said in that session,
inside a card as much as beside one. A card's title, a button, a count, a pill and a sheet's heading
are the app's words and keep the app's face, and so does everything the app measured or worked out.
_Avoid_: mono mode, code mode, terminal font

**Thread**:
A conversation's messages in the order they happened, as the screen draws them — what the agent said, what it ran, and what it thought. Every thread is drawn the same way, whoever it is with: one look per element on a bot's chat and a project session alike, and the one thing a session adds is its **Code face** over what the bot and the user said.
_Avoid_: transcript, message log, feed, timeline

**Note**:
A markdown file drawn as the markdown it is: what a session files in a library, what a chat is sent, what an agent returns. It opens in the **Previewer** and is never handed to the platform (ADR 0228), and it is read-only — a note is something to read, and the one file the Previewer offers to download.
_Avoid_: markdown file, document, attachment (an attachment is what a file is to a message, not what a note is)

**Away**:
A host this device could not reach — a read got no answer, or none in time — so what the thread shows is what this device holds. It is said in two wordings, because the app can tell the two causes apart only by whether this device has a network at all: "You're offline" where it does not, and "Host unreachable" where it does — and whichever it is, the sentence is the only thing the line says, on a chat, a session and a canvas alike. The words last only as long as the host is away: the page reads at its fast pace while they are up, slower the longer the host stays away, and any answer from the host takes them back — a read that lands, an error it answers, a run's own events (ADR 0082).
_Avoid_: offline (for the host), disconnected, down

**Thinking**:
What a model worked out before it answered, kept with the reply in runs — a run being one contiguous stretch of thinking between tool calls, anchored to the call it followed. It reads inside the **work row** that holds that call, in the list the row opens, between the calls it fell between: each stretch led by a brain mark, its first line level with the mark, and read to a cap with the rest behind a tap on the thought itself (ADR 0217) — but in a row that grouped no call there is nothing for a long thought to bury, so the cap and its tap are gone and the thought reads whole (ADR 0227). The thread draws no thinking of its own, and a row that ran something never names it — its line says the calls alone, `Ran 6 commands, read 2 files` (ADR 0206). One row holds every back-to-back call of a reply, whatever thinking fell between them; text, media, a card, a steer, an approval or another reply still separates two runs of calls, because they separate the reply (ADR 0205). A row that holds only thinking — a reply that only thought, or a stretch behind a question or a delegated agent's card — has no call to name, so it says what it holds: the word "Thinking" pulsing in the row's muted colour while the words arrive, then "Thought for 12s" where this device measured every stretch it holds, the spans added, and "Thought it through" where it did not (ADR 0092). That row is the one place a working turn says it is thinking, so the **status line** below never says it too while the row is turning one. It is kept with the reply on every device; the span only on the device's own row that measured it. Appearance's **Show thoughts** switch, on by default, turns all of it off: hidden, a sheet lists its calls alone and a row that would hold only thinking is not drawn, the status line saying the turn is thinking instead (ADR 0206). Every thread draws it the same way — a chat's, a delegated agent's sub-thread, a coding session's own thread.
_Avoid_: chain of thought, scratchpad, reasoning trace

**Typing animation**:
The pace a reply's words arrive at: whatever a thread already holds shows at once when it opens, and
what arrives after that is revealed a word at a time — never stopping mid-word, and never taking
longer than about a second and a half for a long paragraph — while everything the reply puts after
those words waits for them and then takes its place (ADR 0203). Developer Settings' **Typing
animation** switch, on by default and kept on the device, stops the pacing: every reply then stands
whole on the render it arrives, and what it puts around its words has nothing to wait for (ADR 0262).
A device that asks for less motion through its own system setting stops it too, with no switch.
_Avoid_: typewriter, reveal, streaming text, token stream

**Work row**:
The shape a reply draws its own work in: one line 29px tall on the reply's own edge, holding only the
label that says what the work is doing, and opening when there is something to open. It carries no
mark at its start: a row at work pulses its own words in the muted colour it already wears, so it
starts and stays on the reply's edge whatever it is doing, and the chevron that opens it stands one
gap past its words rather than at the row's edge. A group whose calls failed keeps that muted row and
says so on a line under its words, which are the destructive colour — the failure is never worn by the
row itself (ADR 0092, ADR 0096). A work row holds calls, or only thinking — a reply that only
thought, a stretch behind a card — and a row with calls names them alone, never the thinking in its
list (ADR 0206). A turn that has said nothing yet draws neither, and the status line — the one row
that keeps a sign — says it instead.
_Avoid_: tool row (which is a work row holding calls), step, item, log line

**Sort**:
A list's order, said as the fact it ranks by — created, last activity, title, name — and a direction
arrow. The control reads one sign and one name: the arrow at its start, then the key's name. The
chosen key carries the same arrow in the menu, and picking it again flips it; every list that sorts
itself sorts this way (ADR 0091, ADR 0095). A strip that holds another control beside it — the model
picker's header — wears the arrow alone, its key named in the menu and to a screen reader (ADR 0097).
The Library, the bots' lists and the model picker are the lists that sort themselves; Code is not one of
them, since it ranks by last activity and offers no control for it (ADR 0190).
_Avoid_: sort mode, order by, asc/desc toggle

**Refused call**:
A tool call a hook or the reader turned back before it ran, whose result is a note rather than anything the call produced. A thread draws nothing for a progress reminder's own refused call — the note is the host talking to the model — so only the call the model repeats is the reader's, and a refusal any other hook made, or an approval the reader denied, still shows. That one is not a failure: the call's row keeps the muted tone with no reason under it, and its sheet says it was refused rather than completed (ADR 0098).
_Avoid_: blocked call (that is the host's word for one shape of it), failed call, denied call

**Status line**:
The one line under a reply that says what the turn is doing while it works — "Writing", "Running bash", the host's own words for it — a loader and those words together, both in the muted colour the thread's work rows wear. Its words are also what the chat's bar says under its title, from the thread's own decision and drawn from the same seed, so the two never word one moment differently (ADR 0196). Its words are the only ones that rotate: where the turn is thinking and no work row that holds only thinking says it, it says the rotating thinking word and turns the loader itself. The rotation is for the reader's eye alone: a screen reader is told the plain state — "Thinking", "Writing" — so the flavour never becomes a fresh announcement every four seconds. It says nothing while a work row that holds only thinking says the turn is thinking, and nothing while a call runs save the count of subagents at work. When the turn waits on the reader ("Waiting for your answer") its wait words stand in that place, whole and muted with the loader turning beside them, and the count rides at their end. Once the turn is done and its subagents still run, that count is its only words. The count is the one thing in the line in the info colour, and a loader wears that colour only when it turns for the count alone — any other loader wears the colour of the words it turns for. A failed or stopped reply draws no status line at all; its error or "Stopped" stands in that place.
_Avoid_: footer (that is where the line stands, not what it is), progress text, activity

**Command**:
Something Gots itself does from the composer: opening settings, the Cheatsheet, or how a message sent mid-reply goes. One that acts — settings, the Cheatsheet — never reaches the agent as a message.
_Avoid_: slash command, action, app skill

**Skill**:
One of a bot's named capabilities, written `/name` in a message — wherever the caret was when the slash menu picked it. Gots offers them from the slash menu; the bot's Hermes profile is what runs them.
_Avoid_: command, tool, plugin

**Slash menu**:
The list over the composer that a slash opens: the commands and the bot's skills.
_Avoid_: autocomplete, command palette, picker

**Cheatsheet**:
The sheet `/cheatsheet` opens from the composer: the keys a hardware keyboard can send in Gots and what each does, by group — the shortcuts whose switch is on, and a key whose meaning a switch picks drawn the way that switch leaves it.
_Avoid_: hotkey list, keyboard help, command palette, cheat sheet

**Built-in skill**:
A skill that ships with Hermes and was seeded into the bot's profile. It can be switched off; it is never removed.
_Avoid_: bundled skill, core skill, essential skill

**Hub skill**:
A skill installed from a skills hub. Removed through the hub's own uninstall.
_Avoid_: downloaded skill, store skill, registry skill

**Your skill**:
A skill written on the bot's own profile, by you or by the bot, rather than one that arrived built in, from the Hub or from a plugin.
_Avoid_: custom skill, own skill, local skill, user managed skill

**Plugin skill**:
A skill a Hermes plugin on the host provides. Gots can switch it off and change nothing else about it.
_Avoid_: plugin-provided skill, provided skill, managed skill

**Project skill**:
A skill a repository carries in its own skills folder. It belongs to the project, not the bot, so the Skills tab leaves it out.
_Avoid_: repo skill, repository skill

**Skill sheet**:
One skill's own panel, opened by its row: its SKILL.md, its linked files, and where it came from, with the host's Readiness and Setup where it has them. No URL of its own — it is about one skill, not a place.
_Avoid_: skill page, skill detail screen, editor

**Skill category**:
The `category` a skill's SKILL.md frontmatter names — `review`, `devops`, `media` — which the Skills tab groups its rows by and names its **filters** after, alphabetically, with the skills that name none standing last under _No category_. A category held by both of the tab's sections is one category, so it gets one pill and keeps both sections' rows; a skill that names no category is under All alone.
_Avoid_: group, folder, tag; section (the tab's sections are where a skill came from, not what it is about)

**Usage window**:
One thing a provider account can run out of, as that provider measures it: a period, which resets, or a balance, which doesn't.
_Avoid_: quota, plan limit, usage bar

**Limit notice**:
The warning a chat's composer carries above its text that a provider account is nearly out of usage, or out of it.
_Avoid_: alert, limit banner, usage warning

**Bot**:
One Hermes profile the user has linked to Gots: its own agent, skills and settings, reached at the host it runs on.
_Avoid_: profile, agent, assistant

**Character**:
The face and voice a bot wears: its picture, how it moves, who it is and the five lines it says on an empty chat. One of nine, chosen in the bot's settings under Image. It has a picture per **mood** and changes between them in a poof (ADR 0155); an id a device kept for a retired character is the one that replaced it. Its full profile lives in the gots-universe repository, not in the app.
_Avoid_: avatar, skin, bot (which is the Hermes profile)

**Mood**:
What a posed character feels, shown by its pose and its idle motion: happy, waving, excited, loved, curious or sleepy. The screen that draws the character chooses it; it is never stored and carries no colour.

**Bot's name**:
What every screen calls a bot: the name its host gave it, and nothing else — no host beside it, on a row, a bar
or a pill (ADR 0258). A list of bots says which host a bot answers at once, in a heading per host over its rows,
and that heading is where the host lives. Read at render, never stored, and never written by the app: the name is
the one the link took from the host (ADR 0149, ADR 0249).
_Avoid_: display name, nickname, handle, label, bot chip

**Presence**:
Whether a bot's host answered this device's last chat-list pass, and when this device last heard it: the
pass's own answer decides online or away, and until a pass lands the time this device kept stands in for it.
It is not a stored heartbeat — nothing on the server records a check-in — and the screens draw two words
from it, `Online` or `Last seen 2 hr. ago`, and a bot's connectivity dot the third, `Offline`, since a dot
has no room for when it was heard. Where it cannot answer for a bot the row says what is
missing rather than falling silent — `Not seen yet` for a host nothing has answered from, `Not linked`
for a bot no host registered — while Settings keeps its own silence about the same bot, since its rows
have room to say what the bot is instead (ADR 0151).
_Avoid_: heartbeat, online status, availability

**Chat**:
A bot's own conversation with you, and one of the conversations that bot has. A bot's address opens on
its **Main**, and every other conversation of the bot's — its chats and the rooms its roster seats —
stands in the app's one **Chat** list, which holds every bot's chats and rooms. A room and a
routine's run are not chats: one is shared with the bot's other members, and the other is the
routines page's row.
_Avoid_: thread, bot chat, "the bot's screen"

**Main**:
The one permanent conversation a bot has, and what its address opens on. The bot's host keeps it as its
own **Bot Chat**, and the plugin publishes that session as the bot's one record flagged Main, minting
one through the bot's gateway, as the host's owner, where the host has none and following the host's
again if it names another (ADR 0252). It is never renamable, archivable, deletable or muted as a chat; its bar is titled with the
bot's name and its title is a press onto the bot's settings page (ADR 0213); it draws the context
ring and no menu, and opens no Edit sheet. Every other chat of the bot's is a
**Side chat**; the app draws "Main" over whatever title the host gave it where a list needs a word
for it. It is no row of **Chat**, the app's one list of every bot's chats and rooms (ADR 0182): a
Main is reached from the strip of bots that stands over that list, each tile a door to the bot's own
address, and it is drawn as a chat with Chat standing beside it (ADR 0205).
_Avoid_: bot chat, home chat, default chat, root conversation

**Home**:
The app's landing screen and the first row of the sidebar: every enabled bot's rooms,
chats, projects and open sessions as one tree, a Rooms section above an Agents section, and each header
drawn only where it holds something (ADR 0236). An agent's row opens its Main; its arrow expands that
bot's projects, alphabetical, then its chats by recent activity; a project's row opens the project, and
its chevron expands the open sessions inside it. It is not **Chat**, **Projects** or **Code**: those keep
their own lists and controls.
_Avoid_: dashboard, overview, feed, start screen

**Agent (Home)**:
The heading **Home** gives a **Bot**, and the row a reader meets there: its face and name, a press onto
its Main, and an arrow that expands its work. The word is Home's alone; everywhere else a **Bot** is a
bot, and an agent in the code is a **Subagent**.
_Avoid_: agent (for a subagent outside Home), bot row

**Side chat**:
A chat or a room of a bot's that is neither its **Main** nor a routine's run; every side chat is a
row of the app's one **Chat** list. A project session is Code's and never a side chat, and a run is
the routines page's row.
_Avoid_: thread, conversation, sub-chat, secondary chat

**Blank chat**:
A chat-next chat with no record yet: the bot's face, an empty thread and the composer, whose first send makes the chat and hands the message to the thread that draws it (ADR 0111). A New chat press opens one on its own screen, with the bot picked above the composer, and its first send makes the chat (ADR 0186).
_Avoid_: draft chat, empty chat

**Unstarted chat**:
A chat's record nothing has been said in: its clock never moved past the one it was made at, and it holds no saved draft, no unsent text and no message. The first send mints one; a New chat press does not, since it opens a screen with no chat's address to fill (ADR 0186). It is no row of any list until it starts — not a bot's list's, not the sidebar's count — and it starts with the first word sent, or with the first draft or half-typed line kept in it. Nothing is deleted and no screen closes while it waits (ADR 0158).
_Avoid_: empty chat, new chat, phantom chat

**Draft session**:
A project session nothing was sent in: its record's two clocks are level (`updatedAt` never past `createdAt`) and Hermes holds no message for it, with or without a saved draft in it. The repositories it picked are a proposal for a first turn that has not run, so the repository that leaves the project ends the session (`cleanup.end_project_drafts`, ADR 0214), where one that was sent in is only left read-only.
_Avoid_: empty session, unsent session, draft chat

**Steer**:
A message the user sends into a run already under way, drawn where it reached the agent: the user's own bubble, splitting the reply's work at that point, bare. The words are the user's, so the bubble is theirs, and nothing marks it as having arrived mid-run: the place in the reply is what says so. Where this device is drawing the reply, it is drawn at the press rather than when the host takes it, and taken back out if the host never took it — a reply this page is not drawing shows it when the transcript's row lands; the queue draws a message that never reached the agent at all.
_Avoid_: interrupt, injection, mid-run message

**Share sheet**:
The screen another app's share opens in Gots: what arrived, a note the sender's own text opens, the bot it goes to, and a row to send it into. Its rows are the picked bot's chats, code sessions and the rooms its roster seats, touched in the last seven days and newest first — ten drawn, Show more for the rest of the week, twenty-five at most — while the search at its foot reaches everything the bot is in, not only what is older: every title it matches, the week's own rows and the ones past the twenty-five included, best match first. A room takes the message through its own store, as the room's composer does, rather than as a chat's turn.
_Avoid_: share target, share dialog, share screen

**Host**:
The machine a bot's Hermes runs on: where its profiles, its MCP servers and the keys they use live.
_Avoid_: server, backend, machine

**External agent**:
A remote agent a bot hands messages to or from on its host: a direct OpenAI or Anthropic API endpoint, an A2A agent, or an MCP endpoint. OpenAI and Anthropic sit behind Developer's **OpenAI & Anthropic agents** switch, off by default; off, those types and their rows hide on the host page and @ menu while stored records and host routes stay. A2A and MCP are not gated (ADR 0298).
_Avoid_: third-party bot, integration agent

**MCP server**:
A source of abilities a bot's host runs and the bot draws from, added and switched on one bot at a time.
_Avoid_: connector, integration, plugin, tool

**User managed server**:
An MCP server the bot's own configuration holds, so Gots can switch it off or take it away.
_Avoid_: own server, config server, local server, third-party server

**Plugin managed server**:
An MCP server a Hermes plugin on the host provides. Gots shows it and cannot change it.
_Avoid_: plugin server, provided server, built-in server

**Custom server**:
An MCP server added by typing its address or its command, rather than picked from the Marketplace. User managed once it is added.
_Avoid_: manual server, raw server, own MCP

**Health**:
How an MCP server or a skill is doing, as its row says it in a line. A server is healthy with a tool count where the host knows one, or says why it isn't working; a skill says `Ready`, `Off`, or `Doesn't load` with the host's reason. A thing that is switched off says `Off` there, because that is how it is doing; the switch itself is the separate control beside it. Where the host can start Server access for what a server's line says, the line is the tap that starts it.
_Avoid_: status, state, badge, indicator

**Server sheet**:
One MCP server's own panel, opened by its row: its Config, the block the host holds, and its Tools, what it offers. No URL of its own — it is about one server, not a place.
_Avoid_: server page, server detail screen, editor

**Marketplace**:
The place where skills, MCP servers and Hermes plugins are found, read and added to a bot. Its host reads the sources and does the adding.
_Avoid_: store, shop, directory, library

**Listing**:
One skill, MCP server or plugin as the Marketplace shows it, whether or not a bot has it. It names who publishes it; a tick is Hermes's own word for it, never ours.
_Avoid_: item, package, extension

**Plugin catalogue**:
Hermes's own list of plugins, one of the Marketplace's sources.
_Avoid_: marketplace, registry

**Server access**:
The permission an MCP server needs from the service it talks to. Gots starts the flow; the browser finishes it, and the host holds the result.
_Avoid_: authorization, OAuth, sign in, connect

**Model pick**:
The model a chat's turns name: its own pick where the reader made one, and nothing at all otherwise, so Hermes runs the model it is configured with and the fallback chain behind it. The composer's pill is behind the Developer switch **Composer Model Picker**, off by default: off, no chat or code session offers a pick, and a pick already made waits on the chat's row — dormant, naming nothing — until the switch is on again; on, a pick belongs to that chat or code session from then on. Gots' own setting, sent with the turn and still the host's to run (ADR 0193).
_Avoid_: model choice, selected model, current model

**Current Model** (the bot's default model):
The model a bot's next turns run on, set on the bot's General page: the host's own main model where the plugin can write it, else a default the bot holds itself, synced with the bot. As the host's main model, it reaches a chat by that chat naming no model, so a change made here reaches every chat whose reader has not picked one, and a chat whose reader has picked one keeps it. Tapping Current Model on a chat writes that choice down as a marker with no model in it: the one way a cleared pick travels between devices, and the state that names no model, so the host's configured model and its fallback chain run.
_Avoid_: bot model, base model, default pick
**Pinned**:
A session held above the Code list's status groups, in a band of its own: positional and personal, it changes nothing about the session — not its state, not the model it runs — and it leaves the group its claim would put it in rather than being drawn twice. It outlives the session changing state, it is ordered by the list's own sort, and a search or a project chip drops the band with the other headers. A project carries the same word in the project list, where it means the same thing — a place above the list rather than a claim about the item — though that list orders its pins by when they were pinned and the Code list orders them by last activity. A chat carries the word on its own record, so a pin travels to every device and lifts that chat above the newer ones in its bot's list — and in the app's one list — where the pinned group reads the order the pins were made, and the five it holds is one book for the app rather than five per list; a room and a routine's run carry it too, a room's through a record of its own in the bot's chat store (ADR 0157). A chat's and a run's pin is **Hermes's own** — the `sessions.pinned` flag the plugin writes through the chat's session and lays back over every list answer — so the session also stands at the top of `hermes sessions list` and Hermes's idle auto-archive (`sessions.auto_archive_days`) leaves it alone; a pin made on the Dashboard stands the row here, while one taken off there stays until the reader unpins it (ADR 0204).
_Avoid_: favourite, star, bookmark, sticky

**Marks**:
A row's own pin and archive together, as the reader left them, and the clock they were left at — the only two things about a row that are the reader's rather than the conversation's. A chat's and a run's ride their own record, so they sync with it; a room's are posted into the bot's chat store as a record of their own and laid over the room where it is projected, because the Host's room has no field for either (ADR 0157). A mark is a whole answer, so a record always names both: an absent one would read as silence, and an unpin or an unarchive would never travel.
_Avoid_: flags, state, settings

**Archived**:
A row the reader has put away: it keeps its record and its words, and it is kept by no pill but **Archived**, which stands straight after Unread in a bot's list. It leaves the search with the other pills, Home's tree and the Chat row's unread dot. A conversation that has not happened cannot be put away — a chat nothing has been said in is offered no Archive — and a row that is archived is never judged unstarted, so one that somehow carries both marks is still a row under the pill, which is the only way back to what it kept. A chat is not deleted, nothing is swept early, and a chat that answers while archived says nothing anywhere. A code session’s Archive also asks the host for a **Session close**, confirmed first: open pull requests and pushed branches go, project copies without uncommitted or unpushed work are removed, and the conversation is kept. Archiving clears a pin in the same write, since a pin behind the pill could not be turned off from any list. A chat's and a routine's run's archive is **Hermes's own** — the `sessions.archived` flag the plugin writes through the chat's live session and reads back into every list answer — so the same conversation leaves `hermes sessions list`, `/resume` and the Dashboard, and one archived there is out of this list until it is unarchived (ADR 0159); a room has no session, so a room's archive is the reader's own mark on its record (ADR 0157). It is not a compaction's **Archived row**, which is a message the live transcript dropped and only a reach back draws: this mark is the reader's, and that row is the chat's.
_Avoid_: hidden, deleted, muted, put away, snoozed

**Model change**:
The host's record of the models a chat's calls ran on, one row per change. A thread's divider is drawn from these, wherever they name a turn; where they don't — the newest turn, or one still being written — the model this device sent it with stands until the host has recorded the call.
_Avoid_: model switch, model update, fallback

**Divider**:
A thing that happened between two turns, drawn as one piece: a squiggle on either side in the fainter border colour, broken by its words in the muted one at the thread's smallest size, and spoken as a separator. A compaction in any thread, and a model change in a project session — a chat draws no model change, and nothing draws a day.
_Avoid_: separator, rule, hairline, timestamp

**Progress reminder**:
A note the host writes to the model while a turn works, drawn as a system line where it fell in the work, saying the bare words "Progress reminder" and opening the host's note unparaphrased. It stands outside the calls beside it, so a tool row beside it counts only calls that ran.
_Avoid_: nudge, check-in, reminder row

**Compaction**:
A point where Hermes compressed a chat's context — in place under the same session, the default, or by ending the session and continuing in a child. The host records when, the context's size where it measured one, and the summary's own row for one made in place. The thread draws a divider above the first message written after it, or inside the reply it fell in, at its seam, where the record is matched by that row (else by the summary's own time) — the row the record names is the seam on whichever side it was written, since one made while a reply runs is that reply's own row rather than a user row. A divider stands between two drawn messages and nowhere else — a user's words, or a reply's words or calls — so the top of a chat whose archive isn't loaded and the foot of a chat nothing follows carry none. Between two drawn messages there is one divider, the one whose label names a size over a bare one.
_Avoid_: compression event, summary

**Carried copy**:
A turn a compaction kept, written live under a fresh row id with its text and times untouched while the original became an archived row.
_Avoid_: copied turn, re-emitted message, duplicate

**Archived row**:
A row a compaction left behind: off the chat's live transcript, drawn only once the reader reaches back far enough for it.
_Avoid_: old row, compacted message

**Live cluster**:
The rows a working reply ends on, in one order at its foot: its work row, then the status line. The order governs those rows and nothing already drawn — a stretch that streamed earlier reads inside the row that holds its call, wherever that row stands — and a reply that thinks and calls more than once draws one row with one status line under its last words. A reply that has run nothing yet holds only thinking, so its row says "Thinking" and the status line keeps only the **Subagent count**; where a call runs the row says that instead. One loader turns at a time, wearing the colour of the words it turns for.
_Avoid_: work block, status stack, footer rows

**Live window**:
The rows written since the last compaction, which the host counts as the chat's own and a device holds without reaching back.
_Avoid_: recent rows, first page

**Subagent**:
An agent a bot's turn sets to work on part of it, with its own session and its own sub-thread, whose work outlives the turn that started it.
_Avoid_: child, delegate, worker, sub-agent

**Subagent result**:
What a finishing subagent found, read in its **Sub-thread** from its card or the **Subagent sheet**. It is never a message in the bot's thread: the host's delivery row for it is bookkeeping the thread does not draw.
_Avoid_: completion, delivery, summary message

**Wake turn**:
The turn the host starts on a chat when a subagent finishes, so the bot reads the result and carries on. Its prompt is the model's input and draws nothing; its reply, tools and questions draw as any turn's do, and it is the main run continuing the work, not a side effect to hide.
_Avoid_: wake run, notification turn, callback turn

**Sub-thread**:
The thread a subagent's own work draws — its thinking, what it ran and what it found — drawn as a chat's thread is.
_Avoid_: child thread, worker view, agent detail

**Subagent model**:
The model a bot's delegated tasks run on, set on the _Delegation_ page and held on its host as Hermes's own delegation model. Nothing set means a delegated task inherits the bot's own model.
_Avoid_: second opinion, delegation model, child model

**Session stop**:
The composer's control while anything in a session is at work: it ends the turn if one is live, and every running subagent the session holds, whichever turn started it. It stands where Send does while the box is empty, and typing brings Send back.
_Avoid_: cancel, abort, kill, stop all, interrupt

**Subagent count**:
The status row's count of how many of a thread's subagents are still at work — at the end of the line's words while the turn works or waits, and its only words once the turn is done — which opens the **Subagent sheet**. It is the one thing in the row in the info colour, and its loader wears that colour only when it turns for the count alone. It goes when the last of them ends.
_Avoid_: subagent line, working line, count chip, running count, agent badge

**Subagent sheet**:
The sheet a **Subagent count** opens: the session's subagent cards, grouped Running then Finished, each running one stoppable there.
_Avoid_: agent list, delegation sheet, subagent drawer

**AFK**:
A project being worked without its user present. On, Gots claims its ready tasks and works up to its pick count at a time, within its bot's **pick budget**, and stops picking up while the bot's account is over its usage threshold, until the switch is turned off. A task's whole work is one run told by the project's **prompt**. Drawn only where Developer Settings' **AFK** switch is on — off by default, while AFK is hidden for now (`afk-mode.ts`, ADR 0254) — so off, a project offers no row to turn it on, Code no pill for its sessions and a bot no Coding page.
_Avoid_: autopilot, unattended mode, auto mode, yolo

**Host prompt**:
Everything Hermes tells a session before Gots's own words: the profile's identity from its `SOUL.md`, its system prompt, and the project's context files, the `AGENTS.md` chain above the worktree. The host tells it and Gots never copies it, so editing `SOUL.md` changes what a session is told without touching Gots.
_Avoid_: system prompt, persona, injected prompt

**Prompt**:
How a project's AFK work is carried out, told to the run beside AFK's fixed rules: the words the user writes for it, or the ones they pick from the **prompt library**. It lives on the host with the project, starts as the bot's default method, and an empty one means that default again.
_Avoid_: instructions, system prompt, template, playbook

**Prompt library**:
The prompts kept for AFK work, one library per account: named pieces of text shared by every bot, project and signed-in device, from which a project picks the words its **prompt** runs with.
_Avoid_: snippet library, template library, prompt bank, presets

**Ready task**:
A task the user has marked for an agent to work, by the tracker's `ready-for-agent` mark.
_Avoid_: approved, agent-ready, todo, queued

**Task**:
One specified piece of work on a project, carried by one of that project's GitHub issues. AFK works one task per session.
_Avoid_: ticket, work item, card, job

**Blocker**:
A task that has to be closed before another one can start.
_Avoid_: dependency, prerequisite, upstream

**Stalled**:
An AFK session nothing is working any more: its run failed, was interrupted by the user, or stopped without finishing. It keeps its task, its claim and its transcript, and waits for the user beside the questions and approvals waiting sessions are shown with. A run the host lost rather than one the user stopped is not a stall: the host resumes it once.
_Avoid_: stuck, broken, paused, aborted

**Frontier**:
The ready tasks that can be started now: their blockers are all closed, and nobody has claimed them.
_Avoid_: backlog, queue, ready list, board

**Claim**:
Taking a task so nothing else picks it up. A claimed task is out of the frontier.
_Avoid_: assign, lock, pickup; and claim for what research checks or records, which is a **checked claim** or an **evidence claim**

**Hold**:
One of the tasks a project's AFK switch has claimed, with the session working it: the host's own record, one row per task in flight, kept until the task's work is in review. A finished task lets go of its hold and leaves the claim, and a session the user closes gives both back. Lowering a project's **pick count** takes no hold back: the tasks it already has finish, and the sheet draws the count's places in **Working** and the rest in **Queued**.
_Avoid_: lock, lease, slot

**Pick count**:
How many tasks a project's AFK will hold at once, from one to five, set in its AFK pop-up. It is the number of places the sheet draws: a hold past a lowered count is still AFK's work and still claimed, and it waits in **Queued** rather than being drawn against a count it no longer fits.
_Avoid_: concurrency, parallelism, workers, slots

**Pick budget**:
How many tasks one bot's AFK may hold at once across all of its projects, from one to ten, set in its bot's Coding settings under Away From Keyboard. Each project is still held to its own **pick count**, so the bot works the lower of the two.
_Avoid_: concurrency, parallelism, cap, quota, limit

**Refusal**:
Why a project's sweep claimed nothing, in the host's own words: GitHub's answer, the account being over its usage threshold, or the bot's pick budget being full.
_Avoid_: error, failure, block

**Usage threshold**:
The share of the bot's account usage at which AFK stops picking tasks up: a used percent from 50 to 100, one number for the bot and off until it is set, set in its Coding tab. Judged afresh at every pickup, so a task already claimed runs to the end of its work; a **refusal** names the deciding window and its percent against it.
_Avoid_: cap, quota, budget, limit

**Deciding window**:
The usage window that answers whether a bot's account can still run: a balance with room left is capacity, and otherwise the window with the least left.
_Avoid_: tightest window, worst window, primary window

**In review**:
A task whose pull request is open and waiting on the user.
_Avoid_: pending, awaiting merge, PR open

**Watermark**:
The one line Gots leaves at the bottom of every pull request description it writes, naming Gots, its site, and that it is a Hermes plugin. The tool writes it, not the model.
_Avoid_: footer, signature, attribution block, branding, co-author line, byline

**gots-got-it**:
The mark Gots leaves on a task it has claimed.
_Avoid_: claimed, in-progress, assigned, taken

**Bar**:
A child screen's top bar: the leading control, the head (a bot's 40px picture, a door onto that bot's profile, drawn at every width on a chat's and a code session's bar — ADR 0228), the title, the line under it, the actions and the slot a screen pins with it, drawn by one component in two forms — floating over a thread, pinned in a list's scroll flow, and read from the left on every screen. Its line is one rule's answer (ADR 0196): the away sentence alone, else the words the thread's own row is showing, else the bot's presence — and a session's repositories, which take no live word. A chat's bar leads with its way back to the list that holds its row — the app's **Chat** list, or **Code** for a project session — and a screen a list starts leads with its way back to that list. A bot's **Main** is no row of **Chat**: it opens from the bot's own address, draws as a chat with **Chat** standing beside it, draws the context ring and no menu, and its title presses onto the bot's settings rather than an Edit sheet (ADR 0182, ADR 0205, ADR 0213). One slot, one of the two, never both. Every icon control on it is a borderless frosted disc (ADR 0189). Every feature screen — Projects, Chat, Code, Canvas, Research and Meetings — draws this one Bar, its title at the list's step (`heading`), and a lab feature's bar wears its **Labs** mark, which the Bar itself draws rather than the screen (ADR 0187) — a label naming a feature still being built and never a switch: no lab feature is gated by it, Canvas runs always, and GenUI's and Meetings' own switches stand in Developer Settings (ADR 0198). The screens a reader starts something on — New chat, New room and New session — stand at that same step, since they are their list's item rather than a page one rung down (ADR 0230).
_Avoid_: topbar, navbar, toolbar, app bar, header

**Foot**:
The bar of floating controls a list keeps at the foot of its scroll, above the safe area, so a thumb reaches them. A bot's chat list keeps its New cluster there, and its search too on a phone and a tablet; from a laptop's width up the search stands in the **bar** instead, above the **filters**, and the foot holds the New cluster alone.
_Avoid_: bottom bar, FAB row, dock

**Places Bar**:
A bot's navigation to its places: Chat, Canvas, Research, Meetings, Shelf, Threads, Projects, Code, Routines and Rooms. On a phone it is the row of up to five tiles at the foot of the hub and the extra rows revealed by More; on wider devices it lives in the rail or sidebar, with the current unpinned place visible even when More is closed. Each bot's chosen order and two to four pinned shortcuts follow each bot across linked devices, and Lineup's own arrangement — the sidebar every bot shares — follows the reader the same way; whether More is open on wider displays stays on this device. Editing rearranges the existing rows, not a separate screen.
_Avoid_: places dock, tab bar, bottom navigation

**Filter**:
One of the pills that narrow a list. A list wears them in the **bar** under its title row — under the search where there is one — and the one pressed is remembered on this device, with All what a device that never chose opens on; Chats is a row that is not a room, Unread keeps the items a dot would mark, on the same rule — the item's read point — and Archived is the one pill a row the reader put away is kept by, so All's own list is the rows nobody archived. The app's one **Chat** list wears all five. A bot's **Skills tab** wears All and its **skill categories** instead, drawn in the tab's own flow rather than pinned to a header, forgotten when the tab is left, and each one holding at least one skill by construction — so the tab's only "nothing here" is the search's. Either way a filter only narrows and never re-orders.
_Avoid_: tab, segment, tag

**Tell**:
What the app says in passing: one line near the foot of the screen, about something that has just happened and needs no answer. Inside the Android app it is the phone's own toast; on the web it is the toaster. Every screen asks `lib/tell`, so the words are the same on both roads and the app's four tones are decided in one place: error, info, success and note (ADR 0147).
_Avoid_: toast message, snackbar, popup, alert

**Note**:
A tell with no tone: something worth saying and neither good nor bad news — a log copied, a note copied, the exit toast. On the web it is the toaster's plain message, drawn without an icon; on a phone it is a toast like any other, since the platform's has no tone to draw. It goes as quickly as the platform's short toast, unless it asks to be held.
_Avoid_: neutral toast, plain message, info

**Charm**:
The sidebar's row for the day's takes, and the screen it opens: each entry what was said and the reading the bot gave it, day by day. It is drawn only while a charm is linked and Developer Settings' Charm switch is on, because a take has no other way into it. The row, its `/charm` address, the page, the plugin, the routes and the tables are one name: a charm holds takes. The same word in lower case is the Bluetooth device itself, which Settings → Charm pairs and sends its one bot to; one switch hides both. The account's sealed inbox is another thing, and keeps its name.
_Avoid_: Inbox (the old row's name), Daily note, Day, journal, feed

**Takes**:
The reader's word for what the charm records: one hold of B spoken into the charm, collected by the phone and read by the bot whose **Charm** it is, and the Settings → Charm row naming that bot. It is not a **Take** in the speech-to-text sense — that one is heard by a host from the phone's own microphone — and it is the code's word too: the plugin (`takes.py`, `take_reading.py`), the routes (`/takes`), the tables (`take`, `take_days`), the `takes` feature slug and the app's `takes.ts` all say takes, so the reader's word and the repository's are one.
_Avoid_: Rambles (the old word), recordings, entries, voice notes

## Rooms

**Room**:
A chat on one Host shared by several of its bots: what the user says reaches every member, and their
answers stand in one transcript. Its roster is fixed when the room is made, and its rounds are the
Host's to drive.
_Avoid_: group chat, group, channel, room chat

**Room row**:
A room as a bot's chat list draws it: worn with its members' pictures, drawn in the list of every
bot whose roster seats it, and saying which member needs the reader while the room's log ends
asking.
_Avoid_: group row, room card, rooms section

**Member**:
One of the bots a room holds. It answers in the room as itself, with its own name and picture.
_Avoid_: participant, teammate, occupant, seat

**Roster**:
The members a room holds, fixed when the room is made. Changing them means a new room.
_Avoid_: member list, participants, seats

**Making bot**:
The picked bot whose connection makes a room: the earliest pick whose connection seats every pick, or
the first pick where none does. Its profile's own configuration is the roster the create is held to.
_Avoid_: host bot, owner bot, creator, first pick

**Seat repair**:
The create adding a picked bot's profile to the making bot's `hosted_rooms.profiles`, so the Host's own
roster seats it, and reading that roster again before the room is made. It is the one write Gots makes
to a Host's configuration on its own initiative, and it outlives the room it was made for.
_Avoid_: widening, granting, auto-config, host fix

**Seatable**:
The profiles a connection may seat in a room, as its Host names them: its own bot, plus any profile the
Host's own configuration adds, and every profile a host-scoped connection serves. A bot outside the
seatable list of the connection the room is made from is marked in New room rather than greyed, and the
create repairs that connection's Host before it makes the room (ADR 0129).
_Avoid_: allowed bots, permitted profiles, seatable bots, whitelist

**Disband**:
End a room: its work is stopped and the Host leaves a tombstone where its record was, so no device
draws it again. The word is the Host's, and the plugin only relays its answer.
_Avoid_: delete, archive, close, remove, leave

**Room write**:
The Host's declared ability to make, rename and disband a room. Where a Host declares none of it, the
app draws none of those controls rather than one that could only come back refused.
_Avoid_: room admin, write access, room management

**Room log**:
Everything that has happened in a room, in the Host's order, each event numbered in the room's own
sequence. The thread is what the screen draws of it.
_Avoid_: transcript, history, event log, room history

**Needs you**:
A room waiting on the user: a member's approval, its question, or a member addressing the user.
_Avoid_: waiting, attention, unread, needs attention

## Media

**Attachment**:
A file the user adds to a message so the agent can use it — a photo, a clip, a recording, or any document.
_Avoid_: upload, document, attached file

**Inline**:
An attachment whose bytes ride in the message itself, which only a model that reads images can take. Everything else reaches the agent as a path on the host.
_Avoid_: embedded, attached copy, base64 upload

**Media**:
An attachment the thread can show rather than only hand over: an image, a video or an audio recording. Everything else is an attachment the thread offers as a row: a note or a PDF opens to read, an archive saves under its own name.
_Avoid_: image, file, rich media

**Gallery**:
The row of media in a thread: images and video side by side, each opened in the Previewer. Audio is not in it; it sits in the thread as its own row, and its tap opens that same Previewer.
_Avoid_: carousel, thumbnails, media strip, lightbox

**Previewer**:
The app's own full-screen look at one piece of media, holding the name, the size and where the reader is in the media it was opened on — a message's, or the files of the folder a **Library** row opened, which it steps between one at a time: a photo at its own shape — magnified by a pinch or a double tap about the point touched, and dragged only as far as it overflows the pane — a clip on a player that starts paused, a recording on a player. A **page** is drawn in a sandboxed frame. A file the app can't show is handed to the platform instead — a new tab on the web, the phone's own app in the Android app — and never drawn in the Previewer.
_Avoid_: lightbox, image viewer, gallery popup, media sheet

**Page**:
An HTML file the app shows in the **Previewer** rather than hands over, run in a sandbox that lets its scripts run but reaches nothing of the app: it loads https images and, when it is on the host, the files in its own folder and below — never anything above, and never a connection out. A page in a thread is a row of its own, not a gallery tile, so its scripts run only when it is opened.
_Avoid_: HTML preview, web view, document, site

**Library**:
The files an agent made, kept in a project's own tree and listed by folder — the tab a project opens them from, and the outputs a session filed. A tap opens the file the way a thread does: in the **Previewer** from a **Signed URL**, with the folder's other files it draws behind it so the reader can step through them, or handed to the platform where the Previewer can't draw it. Each of those files is signed when it is looked at, never the folder up front.
_Avoid_: outputs folder, artifacts, files tab, downloads

**Conversation notice**:
An Android notice about one chat, drawn by Android as that chat's conversation: the bot's plain face as the sender with the app's icon badged on it, filed under Conversations through a long-lived shortcut per chat. A notice about anything else stays a plain entry.
_Avoid_: messaging notification, chat notification, large-icon notice

**Reply link**:
The one-shot link a finished or failed run's conversation notice carries for its inline Reply. Pressing it queues the typed text as a turn on that chat, built by the host, so a reply goes with the app closed. It lives a day, is spent once, is withdrawn when no phone received the notice, and is taken only with a signature from a **Notice key**.
_Avoid_: reply token, quick reply, reply URL

**Notice key**:
The P-256 key pair an Android phone makes in its Keystore and hands the public half of to each bot's plugin, over the bot's own key. A link the relay carries — a **Reply link**, or an approval's buttons drawn in the tray — is pressed only with a signature from it, since the registry and Firebase can read what they relay. A profile no phone has handed one to mints the relay no link.
_Avoid_: device key, push key, signing key

**Signed URL**:
The address a bot's host mints for one file — a signature over its path, the profile and a few minutes of expiry — which the app draws every photo, clip and recording from, and a file's row opens. It stands in for the bot's key, which an `<img>` or a `<video>` can't send. It is asked for once per file and kept only while the expiry it names is worth drawing from: a page outlives the minutes a signature lives for, so another is minted when one runs out.
_Avoid_: media link, token URL, blob URL, download link

**Media cache**:
What this device keeps of the media it has drawn — a photo's bytes, and the first frame of a clip, since a clip is never played in the thread — so a photo drawn once draws again with no **Signed URL** and with the host away, and a clip's cell takes its frame without touching the clip. Bounded, oldest first, and read before the host is asked anything at all.
_Avoid_: thumbnail cache, offline cache, image store, prefetch

**Call**:
A live voice conversation pinned to a selected bot; the feature is **Calls**. Ids and routes say `continuous_talk`. In the phone layout it is fullscreen or compact;
at tablet width and above it is a medium floating card or compact. Requests can become independent
Code sessions, chats or research missions on that bot's host. Hanging up stops the conversation,
not the work it started. The synced app offers a practice call on first use; Settings › Guides can replay it without a microphone.
_Avoid_: Continuous Talk, voice chat, live talk

## Speech-to-text

**Speech-to-text**:
Speaking a message instead of typing it. In Gots its voice bar holds the composer's place while it runs, and its words land in the composer when it ends; in another app the **Bubble** starts the take and its words land in the field that app has focused.
_Avoid_: voice input, transcription, voice typing, speed-to-text

**Host STT**:
The bot-specific speech-to-text setup on its Hermes host, whose own model or configured cloud provider hears takes. It is separate from the device-wide on-device transcription setting, and its onboarding tests the bot’s host without changing that device preference.

**Bubble**:
The one control Gots leaves on a phone's screen while the keyboard is up: a mark that starts one **Take** and puts its words in the field that keyboard belongs to. It stays for a take and for five seconds after it even when the keyboard goes, so a take can be stopped, and dragging it onto the bin at the bottom of the screen turns it off. It hears with its own bot, picked in Bubble settings and never moved by opening a chat (the first bot it hears with is kept until another is picked; the selected bot answers only while its own is disabled or gone), and it runs with Gots closed. Two switches are the phone's and not the app's — drawing over other apps, which draws the mark, and the accessibility service, which types the words and says when the keyboard is up — so switching the Bubble on asks for each in turn, and the mark takes itself away when either is switched off.
_Avoid_: overlay, floating widget, floating button, mic button, dictate anywhere

**Voice input**:
The phone's own speech surface that puts words into another app's focused field without the **Bubble**'s mark or grants. Gots is the phone's voice input as **Gots Voice Typing**, a voice-only keyboard the reader picks in the phone's keyboard list, and as a recognizer that apps calling the phone's speech API bind (ADR 0352). Settings › Dictation reads the phone's answer and opens the phone's own keyboard list.
_Avoid_: keyboard extension, custom keyboard

**Gots Voice Typing**:
Gots as the phone's voice input: a voice-only keyboard, with no letters, whose panel records one **Take** and types its words into the focused field. The reader picks it in the phone's keyboard list, and the panel starts a take on a tap.
_Avoid_: voice keyboard, dictation keyboard, mic keyboard

**Voice bar**:
The strip that holds the composer's place during speech-to-text: how long it has been going, how loud the room is, and Stop, Send and Cancel.
_Avoid_: recorder, overlay, dictation sheet, mic sheet

**AI Dictation**:
The native Android or Mac device’s own speech-to-text model, configured in Settings › Dictation, formerly labelled Local Transcription. Audio is transcribed on that device, without a host or cloud key, after the model is downloaded. It takes precedence over the bot’s hosted speech model when turned on.

**Take**:
One speech-to-text run: from the tap that starts it to the answer that lands its words, one at a time per bot. The app names it with a **Take id** when the recording starts, so the host can hold its **Pieces**, hear each as it arrives and answer for the whole of it at the **Confirm**.
_Avoid_: session, stream, job, recording

**Take id**:
The app's name for one **Take** on the wire: minted when the recording starts, carried on every **Upload** and on the **Confirm**. A **Retry** mints a fresh one, so a Piece that arrives late can never join the take that replaced it.
_Avoid_: session id, job id, take key

**Upload**:
One **Piece**'s audio arriving on a bot's host, stamped with the **Take id** and its index within the take, and carrying the bot's **Vocabulary** and the hint. It is answered with nothing: the words it becomes belong to the take, and only the **Confirm** answers those.
_Avoid_: clip, chunk, push, POST

**Confirm**:
The one call that ends a **Take**: it names how many **Pieces** the take has, and the host answers with the words that landed, the words as **Transcribed**, how long the take took to say, and how it was tidied. It is the only call that carries a take's words and the only one that runs **Cleanup**; a host holding fewer Pieces than it names refuses it, saying which are missing.
_Avoid_: finish, finalize, commit, stop call

**Take wait**:
The longest a **Take**'s **Confirm** may take before the bar gives up: one number the host states, the same for **Send** and for **Stop**, covering the Pieces it still owes and its **Cleanup** at the bot's level. A Confirm past it fails the take, which keeps its audio for a **Retry**.
_Avoid_: timeout, deadline, budget, client wait

**Confirm span**:
What a host does for a take between a **Confirm** arriving and its answer leaving: the **Pieces** it still owes decoded, and the **Cleanup** at the bot's level. It is what **Take wait** bounds and what the bench measures; it is not how long the take took to say, and on a host resolving a cloud **Speech provider** it also holds the whole take's upload and decode.
_Avoid_: latency, response time, round trip, take latency

**Stop to text**:
What a device waits after the last word of a take: the recorder closing, the last **Upload**, the **Confirm**'s round trip and the words being put in the composer. Measured on the device and nowhere else — a fake host cannot feel a decoder — and it is not a **Take wait**.
_Avoid_: stop latency, felt latency, perceived speed, delay

**Dictation**:
One finished take as the log keeps it: the bot that heard it, when, how many words and how long they took to say, two texts — **Transcribed**, the words the host's speech model wrote down, and **Cleaned up**, the words as they landed in the composer after Cleanup — and what tidied them: the **Cleanup level**, whether the Cleanup changed anything, and the **Speech provider** and model behind it. It is kept on that bot's host and mirrored on the device, which is what the AI Dictation screen's History lists by month and its Stats count.
_Avoid_: recording, transcript, entry, voice note

**Transcribed**:
The words a take's speech provider wrote down, before Cleanup: one text, its **Pieces** joined by the host in the order they were cut. A dictation keeps it beside the words that landed, and the two are the same text when the cleanup found nothing to change or never answered.
_Avoid_: heard, raw, raw transcript, uncorrected text, whisper output

**Cleaned up**:
The words a take landed in the composer once Cleanup had its say: the dictation's own text, the one its words are counted on and Copy copies. It is the same text as **Transcribed** where the cleanup found nothing to change or never answered, and the sheet then draws one block rather than two.
_Avoid_: tidied, cleaned, corrected text, polished

**Piece**:
The unit a take uploads: one stretch of its recording, cut at a pause or at its length cap, and stamped with its index in the take. The host hears it as it lands, while the rest is still being spoken, and it answers no words of its own.
_Avoid_: chunk, slice, segment, part

**Cleanup**:
The pass that tidies a take's finished words, once over the whole text inside the **Confirm**, on the bot's cleanup model, at the bot's **Cleanup level**. What it may change is its level's; what no level may change is what the take says. It is bounded, and one that misses its budget, fails or answers something no level would produce leaves the words as the host heard them. It runs only for a take its host heard: a take that left the host is transcribed once, and lands as **Transcribed**.
_Avoid_: polish, post-processing, formatting, correction

**Cleanup level**:
How much Cleanup may change in one bot's takes: **None**, **Light**, **Medium** or **High**. **None** makes no call at all — the heard words are what lands. **Light** takes out fillers, false starts and slips, and repairs grammar, punctuation, casing and numbers. **Medium** does Light's work and tightens: wordiness, redundancy and run-ons, without dropping information. **High** does Medium's work and compresses — it may restructure a sentence, drop hedges and low-value words, and reorder within it. No level adds content, answers a question the take asked, or changes a name, a number or what the person asked for. The level is the bot's, kept on its host and read for every take its host hears, and a bot that has never picked runs **Light**. A bot whose takes leave the host keeps its level, unread, for a return to Local.
_Avoid_: cleanup tier, style, strength, aggressiveness, mode, preset

**Developer settings**:
This device's app-side feature switches, hidden until five quick taps on the version at the foot of Settings reveal a **Developer** group at the end of the list. Its first group is **Dictation**, holding the **Smart Cleanup** switch, off by default, and, on a phone or in the Mac app while it is on, the **Smart model** row, then **Dictation test** wherever a local model can run. The unlock, each switch and the Smart model stay on the device and never sync (ADR 0279, ADR 0318).
_Avoid_: labs, experiments, feature toggles

**Smart Cleanup**:
The local model that tidies a local take's words on the phone or the Mac. It is shown and runs only while Developer settings' **Smart Cleanup** switch is on — off, the Cleanup row and the Model sheet's Cleanup section (Normal and Smart) are hidden, local takes skip the Smart step, and the phone's Bubble refuses it; the stored choice and a downloaded model stay untouched. A dictation already logged keeps its **Cleaned up** block and its Smart level when the switch is off.
_Avoid_: Smart mode, AI cleanup, local cleaning

**Smart model**:
Which model stands behind **Smart Cleanup** on this phone or Mac, picked in Developer settings: Muesli Cleanup (the default), Coot Scribe, Emberon-2 or SpeakoFlow Mini. Each is a download of its own, and everywhere else the model is named *Smart*, with the size of the one picked (ADR 0318).
_Avoid_: cleanup engine, Smart version

**Dictation test**:
Runs the same **Test samples** through every local model on this phone or Mac and says which came out right most often, from Developer settings. It says *Too close to call* where the samples can't tell the first two apart, and scores the words **As heard** beside the models, since a cleanup that doesn't beat them isn't worth running (ADR 0343).
_Avoid_: benchmark, bench, eval, model race

**Test sample**:
The words a take was heard as and the words that should have been typed, for a **Dictation test**. Some are built in; the rest are made on this device from a recording, a recent **Dictation** or typed words, and never leave it. One with sound also holds what was said, word for word, and may carry the speaker's country and first language, never a name.
_Avoid_: test case, fixture, example

**Vocabulary**:
The words a bot's speech-to-text leans towards: names, product words, jargon. A short list, the bot's own, edited in its Speech-to-text settings; it is spelled as listed in the cleanup of every take, and it also biases what the host hears, since every local take is heard with the bot's **Hearing prompt**.
_Avoid_: dictionary, custom words, hint, keyterms

**Hearing prompt**:
What a take's host speech model is given before it listens: the host's own initial prompt, a hint naming the bot, the chat and its repos, and the bot's **Vocabulary**. It steers spelling, and every local take is heard with it. It never carries the take's text: every **Piece** is heard on its own, so a sentence cut at a pause is not carried across it. Built once, when the take's first Piece lands, so a whole take is heard the same way; a take a vendor transcribes is sent with no prompt at all, since it leaves the host.
_Avoid_: whisper prompt, initial prompt, decoder prompt, context, hint

**Host speech model**:
The model on a bot's host that hears its speech-to-text. Its size is the trade between waiting and being right, and the host times that trade itself: a **Hearing measurement** says how many seconds of speech each model it has hears in a second on that machine.
_Avoid_: whisper model, fast-whisper, STT model, engine, ASR

**Hearing measurement**:
What a host timed of itself, once — its own speech models each decoding one short recording, with the load allowed for — kept per model and per machine: the realtime factor, how many seconds of speech a model hears in a second here, and the row it recommends. The model picker's rows state it and name the one recommended; a row nobody measured says so rather than quoting a figure, and a measurement taken on another machine — or on other bytes than the recording now shipped — is never drawn as this host's.
_Avoid_: benchmark, speed score, realtime estimate, perf number, probe result

**Speech provider**:
The one backend a bot's Hermes sends audio to. Until it is picked it is **Automatic**, and the host decides — its own model first, then whichever cloud provider it holds a key for.
_Avoid_: STT backend, engine, speech service, voice provider

**Transcribed on the host**:
The path a bot's speech-to-text actually runs: the host's own model where its Hermes resolves `local` or `local_command`, and otherwise the cloud **Speech provider** its host picked — the same one its voice notes use. The app reads which from the host (`info.dictation.provider`), and the Speech-to-text page says so where a take would leave the host.
_Avoid_: heard on the host, local mode, offline mode, on-device

## Settings

**Gots setting**:
A setting that is Gots's own — the app, the device or the Gots plugin's own host values — rather than a knob on the bot's Hermes. Settings are grouped by this split.
_Avoid_: app setting, local setting, device setting

**Chat**:
The app's one list of every bot's chats and rooms, at `/chat` and the screen the sidebar's **Chat** row
opens: one flat band, the pins on top and the rest by when each chat last moved at all, each row
wearing its bot's face, and five pills — All, Unread, Archived, Chats and Rooms. Its bar trails a `…` whose one row, `Link a host`, links a host
(ADR 0213, ADR 0246). Over the rows stands a strip of every enabled bot, each tile a
door into that bot's **Main** (ADR 0205), and the chats under it wear the heading **Threads**. It is the
app's front door, and a bot's **Main** is no row of it: a Main is reached at the bot's own address,
which the strip's tile opens.
A room appears once however many bots its roster seats, and the list's search finds a chat by its bot's
name, which no row draws. At the split width the list keeps the lane and the item lane asks for a chat
until one is picked.
_Avoid_: chats list, all chats, merged list, inbox, global chat list

**List screen**:
One of the three screens the app draws as a list of what a bot works in: **Chat** (`/chat`),
**Projects** (`/projects`) and **Code** (`/code`). Developer Settings' **Hide Chat, Projects and Code**
(on by default) takes the three away together: their sidebar rows and their addresses go, a visit lands **Home**, and
every way back or out that would land one lands Home too — while a project's own screen and a
session's chat stay screens of their own (`list-screens.ts`, ADR 0240).
_Avoid_: list page, feature screen, hidden screens

**Hermes setting**:
A setting of the bot's Hermes itself: the same knob the Hermes Dashboard shows, named as Hermes names it. The General page is the Dashboard's own Config > General tab mirrored, so its rows are whatever that host's schema holds and its cards are the sections the host files them under — a key Hermes adds later is a row without an app release.
_Avoid_: bot setting, server setting, config

**Host default**:
The value a Hermes setting runs at when the bot's host holds none of its own — the default Hermes itself was built with. A row shows it muted, and a reset returns the setting to it.
_Avoid_: empty, blank, unset value, fallback

**Gate read**:
The one answer a bot's host gives about the Gots plugin on it — the version it runs and the features it offers — read once per connection and remembered, so every page of that bot's settings can draw the controls the plugin might withhold without asking again.
_Avoid_: info call, feature probe, health check, connection test

**Failed read**:
A read a bot's settings page made that the host refused or that never landed, as against a host that answered without the thing asked for, which is an answer. Only a failed read can be asked again.
_Avoid_: error state, read error, retryable failure

**Update offer**:
The state a charm's firmware sits in between being published and being sent: the Device group reports it on the Firmware row, and the update screen draws what the charm needs — its charge, its link, keeping it close — before the one tap that begins the walk. Nothing has been fetched or written to the charm while an offer stands.
_Avoid_: update prompt, pending update, available update, update banner

**Bot profile**:
A bot's own screen, at the bot's address: its picture, its name and its **Presence** line over one bar of five icon tabs — its threads, what it is waiting on the reader for, the browser it will work in, what it has coming up, and what it is made of. The fifth tab holds the bot's **Profile file**s, then its *Models* (the model it thinks with and the head of the chain it falls back on), its *Capabilities* (the servers it works with and the skills it can load), the switch that hides it, and _Delete bot_ at the foot. Muting it is a row of the profile's own menu, and its picture is the face over the bar, which changes the picture when pressed. From 1024px it opens as the app's side drawer over the bot's chat; below that it is a screen (ADR 0219).
_Avoid_: bot page, bot settings list, bot settings screen

**Advanced**:
The screen a bot's profile menu opens, in two sections. *Gots* is what this app owns: the plugin the host runs, and — for a bot this device links to no host of its own — the address and key it dials, then *Coding* and *Notifications* in a card under them. *Hermes* is what the bot's own server serves: *General*, *LLM Providers*, *Speech-to-text* and *Delegation*. Each row stands at the segment it has always had, and a page the plugin withholds draws no row, so its address lands on the bot's own page.
_Avoid_: advanced settings, server settings, Hermes settings list

**Profile file**:
One of the three files a bot is made of, read and written whole from its profile: `SOUL.md` at the profile's home, and `memories/USER.md` and `memories/MEMORY.md` beside it. The plugin's route takes the file's id and never a path, so those three are the whole of what the app can read or write; a file nobody wrote yet reads as empty and is written into being.
_Avoid_: memory file, soul file, identity file

**Delegation**:
A setting page of the bot's Hermes itself, the Dashboard's Config > Delegation tab mirrored through the same body as General. It leads with the subagent model, then the host's own scalar keys in one card with no caption. The endpoint keys (`base_url`, `api_key`, `api_mode`) and `fallback_providers` are never drawn.

**General old**:
The address `/settings/bots/<id>/general-old` and nothing more: the page Settings > Bot > General held before the host's own General tab took its place, kept whole there so a reader who wants it back can still reach it while the rows it held lead the bot page.
_Avoid_: legacy settings, old general tab, deprecated page

**Progress reminder**:
A note Gots puts in front of the bot when a chat that has a todo list has worked twenty-five tool calls without writing it: a short update if the bot has one, and — required — the list brought up to date, naming `todo_list` and how the list should read (one item in progress, the order the bot is working in, completed only once its check has passed). The note says to carry on with the work rather than end there, since a reply of words and no tool call ends the run. A chat with no list is never asked, and no setting changes the interval or turns the note down. A thread draws nothing for the note, since it is the host talking to the model; the one place it is drawn is the device's own developer view, behind **Show progress reminders** in Developer settings, where it stands as a row of its own with the note behind a tap.
_Avoid_: nudge, check-in, status ping, verbosity, quiet mode

**LLM provider**:
A model provider this bot's Hermes can run on that authenticates with an API key — one row on the LLM Providers page, drawn from the host's own catalog. A provider that signs in through an account rather than a key is not one of these.
_Avoid_: model provider, API provider

**Key slot**:
One credential a bot can hold, as the LLM Providers page draws it: named by a provider's catalog slug or by a custom endpoint's own id. Its value on screen is a **Masked key** or *Not set*, and it is what Replace and Remove act on.
_Avoid_: key row, credential entry

**Masked key**:
A credential as Gots shows it: its first 4 and last 4 characters with the middle elided (`sk-o...c123`), or `***` for one shorter than twelve, which is Hermes's own masking rule. The mask is made on the bot's host and drawn as it arrives; the app never builds one, and a mask is never taken where a key is written.
_Avoid_: redacted key, partial key, preview

**Provider base URL**:
The address a provider dials instead of its own, as the LLM Providers page sets it: the variable Hermes's catalog names for that provider (`OPENAI_BASE_URL`), drawn as a field on the provider's own screen beside its key and labelled with that variable. It is not a secret, so it is drawn whole rather than masked, and it is filled with the address the bot holds; clearing it writes the variable out again and the provider dials its own address. A provider whose catalog names no such variable has one address, and its screen draws no field (ADR 0253).
_Avoid_: endpoint URL, custom URL, proxy address

**Layout**:
How the app shows several bots, picked in Appearance and kept on the device: **Spotlight** or **Lineup** (ADR 0309).
_Avoid_: mode, view mode

**Spotlight**:
The layout that shows one bot at a time, with a switcher to change it.
_Avoid_: single-bot mode, classic

**Lineup**:
The default layout: every bot's work in the same places, with no switcher. Its first place is **Bots**, each bot's main chat as a row.
_Avoid_: Everyone, all bots, combined view

## Routines

**Routine**:
A job a bot's Hermes runs on a schedule and delivers as a chat of its own. It belongs to the bot whose
Hermes holds it and is always read from that host; Gots never stores one. Its state is a word and a
tone — Paused, Running, Failing, No runs yet, Healthy. It is one prompt to one bot: a job with more
than one step is an **Automation**.
_Avoid_: cron job, scheduled task, trigger; automation, for a job with one step

**Automation**:
A routine with more than one step. Something starts it (a schedule, a call to its web address, another
automation, or the reader), and then a bot, a script or the reader does each step, whose ways out say
which step comes next. It is designed in the new app's Storybook and not built yet
(`app-next/docs/specs/automations.md`).
_Avoid_: workflow, pipeline, flow, routine (for a job with more than one step)

**Routines screen**:
The app's one list of routines across every enabled bot, at `/routines` and the sidebar row under
**Code**: one section per bot in label order, under a heading carrying the bot's name, the count the
active pill leaves it, and whether any of its routines are failing or paused, with the four pills
narrowing every bot at once and one Refresh asking every host again. A bot's own address,
`/b/<bot>/routines`, lands it with that bot's section open for the visit.
_Avoid_: routines page, routines list, cron dashboard, bot's routines

**Routine section**:
One bot's routines within the **Routines screen**, under that bot's heading. It draws that bot's own
read state — loading, missing plugin, refusal, or none scheduled — and never the screen's.
_Avoid_: group, block, bot panel

**Fold record**:
This device's memory of which bots' routine sections the reader has closed. A section the record does
not name stands open, and the record never travels to the account.
_Avoid_: collapse state, accordion state, fold setting

**Failing record**:
This device's note of which bots held a failing routine when their host was last read, and when that
was. It is what the **Routine dot** is drawn from; a bot that answers nothing keeps what it last said.
_Avoid_: routine news, dot state, failure cache

**Routine dot**:
The dot on the sidebar's **Routines** row, worn while any routine of any enabled bot is failing. It
reports a state rather than news behind a read point, so opening the screen does not clear it.
_Avoid_: unread count, badge, alert

## Diagnostics

**Network log**:
The record this device keeps of its own requests to a bot's host, while Developer settings' **Network log** switch is on: one **request** for each call the app made, in the order it made them, held newest-first and only as far back as its cap reaches. It is this device's observation — a request is there because this phone made it — so it never syncs, never leaves the device except when a person copies it, and never says what a bot did.
_Avoid_: telemetry, metrics, performance data, trace, diagnostics

**Request**:
One call this device made to a bot's host, as the network log holds it: the route the app names it by, the bot it was for, when it was asked, how long until its answer began, the status it answered with, and how it ended — answered, refused, never landed, timed out or stopped. A request that opens a stream holds its first frame too, which is what reads as how long connecting took. It is neither a turn's duration nor a model's thinking, which are the host's to measure.
_Avoid_: span, sample, entry, event, latency

**The log book**:
The lines the Developer page's **Debug Charm** screen has read from the charm's own log and still holds, oldest first, for as long as the page is open. Each read asks the charm only for the rows after the last one the book holds, so a ring that keeps a handful of seconds still leaves a reader the whole visit; it is capped at its newest thousand lines, and it is never stored, synced or uploaded — leaving the page ends it.
_Avoid_: log history, log cache, session log, transcript

**A line**:
One line the firmware printed, however many of the ring's twenty-six-column rows carried it: a row flagged as carrying a line on belongs to the line above it rather than starting its own. The book draws and copies lines, so what a person reads and pastes is what the firmware printed rather than the panel's wrap.
_Avoid_: record, entry, message

**Stream open**:
The wait between asking a bot's host for a stream and its first frame arriving: the time to first byte, plus however long the host took to send its first event. It is the closest this device comes to a connect time — DNS, TCP and TLS happen below it and are not visible here — so the strip draws it as **Connected in**, never as a handshake's own figure.
_Avoid_: connect latency, handshake, connection time, round trip

**First words**:
The wait between this device sending a message and the reply's first words arriving, with the network, the host's queue and the model's own start all inside one figure. It is what a person means when they say a bot is slow, it is kept only for a message this device sent, and it is never called network time nor compared with a request's own duration.
_Avoid_: response time, latency, time to first token, bot latency

## Testing

**Tier**:
One of the three places a test can sit — unit, component or end-to-end — each named for the class of failure it owns.
_Avoid_: level, layer, test type, pyramid

**Flow**:
One path a user takes through the app in a real browser, against a test host.
_Avoid_: test, case, scenario, spec

**Sweep**:
The end-to-end flows run together as one pass. Not AFK's sweep, which passes over a project's tasks.
_Avoid_: suite, run, regression set, full test

**Test host**:
The stand-in for a bot's Hermes that a test talks to, answering in the shapes the real one answers. It is not a Host: what it says is no evidence about the machine a bot's Hermes runs on.
_Avoid_: fake, stub, fixture

## Generative replies

**Interface**:
What a reply draws in place of a stretch of its text: a handful of Gots' own components — a card, a table, a list, a callout, a chart, a map — chosen and filled by the model. A reply may carry more than one, in the order they appear, and one that can't be drawn is the text it came from.
_Avoid_: widget, generated UI, component tree, card set, view

**Component library**:
The components an interface may be made of, and what each takes and means. The app writes it once; the host tells it to the model. Not the app's Library, which is the files an agent made.
_Avoid_: palette, vocabulary, catalogue, kit, widget set

**Block**:
One fenced stretch of interface code inside a reply's text. A finished block draws an interface, redraws an earlier one in its place, or draws nothing.
_Avoid_: fence, code block, snippet

**Patch**:
A block that names an earlier interface's id and redraws that interface in its place; it draws nothing of its own.
_Avoid_: update, diff, override

**Component reference**:
The page that shows every component the library offers — a live drawing, its source and its props. A reader's document, not the model's.
_Avoid_: gallery, component gallery, library page, showcase

**Diagram**:
A closed `mermaid` fence in a reply's text, drawn as the picture it describes where the fence stood. It is drawn from a fence that already arrived: one still streaming, one set into a list and one mermaid cannot parse each stay the code they are. A tap opens it larger.
_Avoid_: chart, graph, mermaid block, visual

## Canvases

**Canvas**:
A page of plain HTML a bot writes for you, keeps on its host and draws in a sandbox you use directly — a tracker, a planner, a dashboard. Its page is changed only by talking to its bot in its canvas session, while its data is readable and writable from any of its bot's sessions but another canvas's, naming the canvas by its title or its id; a page that tries to leave for somewhere else is refused and drawn again once, and told so if it keeps leaving.
_Avoid_: app, space, studio, gadget, mini-app, artifact (a **Widget** is a canvas's optional home-screen view, never the canvas itself)

**Widget**:
An optional, glanceable home-screen view (`2x2`, `4x2` or `4x4`) that belongs to a canvas and is versioned beside its main page. The device that shows it draws it, from its own HTML and the canvas's data, in a read-only sandbox: the app in a list or a preview, and the phone for its home screen with the app closed (ADR 0317); never an Interface in a reply and never a Canvas on its own. In the app, a canvas can wear its widget in Canvas's list in place of its card, where the reader chooses (ADR 0316).
_Avoid_: mini-canvas, tile, card, gadget

**Canvas session**:
The one long-lived conversation that belongs to a canvas, reachable only from that canvas. It is never a chat of its bot's list and never a card, and it carries the canvas's name as its title. Where builds are on (ADR 0170) it is where requests are sent, and each one runs in a build rather than on this session.
_Avoid_: canvas chat, edit thread

**Build**:
One request's work on a canvas (ADR 0170): a fresh session seeded with the page, the canvas memory and the newest build summaries, which plans, writes a canvas draft, is checked, and publishes at most one version. A request sent while a build is open joins it; a canvas has at most one open build.
_Avoid_: run, job, task, iteration

**Build plan**:
What a build will change and how it will be checked, filed by its agent before any write. The agent says whether it waits for the reader's Approve; a message sent while it waits revises it.
_Avoid_: spec, proposal, brief

**Canvas draft**:
The page a build writes, kept in the canvas folder and never drawn to the reader; it becomes a version only when its build publishes.
_Avoid_: draft (a composer's unsent text), working copy, staging

**Canvas folder**:
A canvas's own place in its host's plugin data, holding its draft, plans, tests and memory: capped, deleted with the canvas, and never served to its page.
_Avoid_: workspace, worktree, sandbox

**Canvas memory**:
The requirements and decisions a canvas's builds keep in its folder, read by every build.
_Avoid_: notes, context, history

**Check report**:
What the host found when it drew a build's draft the way the app does (ADR 0171): each test's result, the console's errors and the screenshots, posted to the build as its next turn unless a clean check already published it (ADR 0327).
_Avoid_: test run, lint, review

**Check flag**:
What a published version says of its checks: passing, failing (still failing after the build's rounds) or unchecked (its host had no browser).
_Avoid_: status, badge, health

**Build summary**:
A build's final reply: what changed, kept on the version it published, drawn in the canvas's lane and carried into later builds.
_Avoid_: changelog, recap, description

**Canvas page**:
The screen a canvas opens on: its page drawn in its frame, and on a wide screen its canvas session beside it. There is one page and it is the latest the host holds; the host's versions are its own record and the app draws no other (ADR 0232). A canvas with no page yet has nothing to draw, so a phone and the split width open its edit screen instead.
_Avoid_: preview, viewer, canvas view, page mode

**Canvas edit screen**:
A page of its own that holds a canvas's session and nothing else, opened from *Edit canvas* in the canvas's options where the screen under it draws no chat of its own, and left by the head's leading control — the page it edits when the canvas has one, and the canvas list when it has none — with a back press making that same move. A phone shows it as its own screen, and the split width in the item pane; on a large display the chat stands beside the page instead, so the row is absent and there is no edit screen.
_Avoid_: edit mode, drawer, sheet, full-screen chat

**Canvas version** (internal):
One saved state of a canvas's HTML, kept by its host as its own record. Where builds are on, each build publishes one, carrying its requests, its build summary and its check flag; otherwise every write its bot does makes one. The newest twenty are kept, and none is deleted otherwise; a canvas's data is not part of a version. The app never names one — a canvas shows its page, and the page is always the latest (ADR 0232).
_Avoid_: revision, snapshot, draft, v3, version number

**Restore** (host):
Bringing back a kept version of a canvas by copying it forward as the next version, so nothing above it is lost. The app offers no control for it and names no version: a canvas shows its page, and the page is always the latest (ADR 0232). A restore cannot happen while a build is working on the canvas.
_Avoid_: revert, roll back, rewind

**Canvas data**:
What a canvas keeps for itself — the ticked boxes, the logged runs — held as documents in named collections and stored on its host apart from its versions, so a new version never loses it.
_Avoid_: state, storage, store, database

**Document**:
One row of a canvas's data: a collection's name, an id, and a value of any JSON, stamped with its host's clock.
_Avoid_: record, row, item, entry

**Collection**:
A canvas's named bucket of documents — the unit a page lists whole and a query reads a page of.
_Avoid_: table, folder, namespace, group

**Kept copy**:
The records and pages of a bot's canvases that this device holds, written by every answer its host
gives, so the lists draw and a canvas opens before the host is asked. It is a copy and never a
claim: only a listing the bot answered may drop a row from it.
_Avoid_: cache, offline cache, local store, snapshot

**Kept list**:
A bot's projects as this device last read them, written by every answer its host gives and drawn
before the host is asked, so the Projects list opens with rows on it and a host that is away costs
the list nothing. One list per connection, since bots on one server share their projects; it is a
copy and never a claim, so only an answer from that host may take a project out of it. A bot's
departure takes its connection's kept list with it.
_Avoid_: cache, project cache, snapshot, stale rows

**Sweep**:
A device reading a canvas's documents a page at a time to fill its own copy. A collection too heavy to read ahead, as photos are, is left out and read from the host as the page asks (ADR 0334). It is a *completed* sweep only once the last page of the last collection has landed, and only a completed sweep may treat a document it did not see as gone, so only a completed sweep prunes.
_Avoid_: sync, pull, refresh, download

**Partial**:
A device's copy of a canvas's documents before any sweep of it has completed, or while one is running. A page says so in its answer and `canvas.data.partial` answers it on its own, and a get of a document the rows don't hold is refused — with that code beside the words — rather than answered as missing, because the rows are only evidence of what is gone after a completed sweep.
_Avoid_: incomplete, unsynced, stale, syncing

**Pending write**:
A page's write the device kept because its bot was away: read back at once and sent in order when the bot answers, and never outranking an answer the host has given.
_Avoid_: queued write, outbox entry, draft, retry

**Vault**:
The OKF bundle a canvas's documents are copied into when that canvas's own switch is on — one markdown file per document, under the plugin's data folder (`$HERMES_HOME/plugin-data/gots/llm-wiki/canvas`), written by its host and never read back.
_Avoid_: wiki, backup folder, export, mirror

**Ask**:
The empty `<script data-canvas-lib="NAME">` a page puts where it wants a library, which the app
replaces with that library's source. A name the app doesn't carry leaves nothing, and a name the
canvas's host doesn't carry refuses the write.
_Avoid_: library tag, import, include, library request

**Catalogue**:
The libraries a canvas may ask for by name: the app's one list of them, holding each one's source,
global, size and any stylesheet or setup, which the host's refusal list and the guide's library block
are both generated from.
_Avoid_: library list, manifest, registry, SDK list

**Point**:
Tapping an element of a canvas while editing it, so the message you send names that element.
_Avoid_: select, pick, inspect, element picker

**Canvas picture**:
The one inline image a canvas's tile draws in the list, written with a version by the bot that made
the page, so the thing the reader picks from looks like the page. A canvas that never named one
draws its own frame mark.
_Avoid_: thumbnail, preview, cover

**Pinned canvas**:
A canvas that has its own row in the sidebar, on every device.
_Avoid_: favourite, starred, shortcut

**Mark**:
The icon or emoji a pinned canvas's row draws in the sidebar, chosen by the reader in the canvas's options and kept on the canvas's own record rather than on this device, so every device draws the same one. An icon takes one of the palette's colour names; an emoji carries its own colour; a canvas with no mark draws the app's frame mark.
_Avoid_: icon, avatar, badge, glyph, sticker

**Open canvas**:
The canvas this tab opened from Canvas's own screens — the list's tile, or a start — and the one thing a canvas's row is marked by (ADR 0151). A canvas reached by its address, a reload, back or forward, or another tab's opening is no open canvas.
_Avoid_: current canvas, active canvas, selected canvas

**Declared tools**:
The tools a version of a canvas says it may call, named by its bot when it writes that version and enforced where the canvas calls the host. A declared tool is asked about the first time the canvas calls it, and only an allowed one is called. Unrelated to an **Approval**, which a bot asks for mid-run.
_Avoid_: permissions, agreed tools, scopes

**Host shape**:
One of the four reads a canvas may make of its own bot — usage, routines, projects or sessions — answered where the page's call arrives, each a projection of what this bot already holds, without being declared or asked about.
_Avoid_: data source, tool, endpoint

## Notifications

**Push**:
A notification a device is sent for something that happened while the app was closed — a session waiting on the user, or news about one.
_Avoid_: alert, ping, message, notification

**Kind**:
What a push is about: a question waiting, a pull request merged, a mission ready. It says what happened, never whether the device hears about it.
_Avoid_: event, event type, reason

**Category**:
The thing a device switches: one or more kinds that arrive together. It is the only unit a device decides with, and each platform decides where it is switched.
_Avoid_: notification type, group, topic, preference

**Channel**:
A category as a phone holds it — one record per category in Android's notification settings, which is where a phone switches that category.
_Avoid_: topic, group, notification class

**Routine**:
A job a bot's host runs on a schedule. It belongs to that bot — its id is in that host's cron store
— and what a run delivers reaches Gots as a row of the bot's list, while the routines screen lists
the jobs themselves.
_Avoid_: cron job, automation, task, schedule

**Routine row**:
The row a routine's run publishes in its bot's list: one per run, wearing the routine's icon rather
than a chat's, its line and its time the run's own. It opens the run's transcript read-only, which
is why it has no composer; a run that ended silent, or that never delivered to Gots, has no row at
all.
_Avoid_: routine message, notification, chip, card

**Routine run**:
One execution of a routine, whose transcript a routine row opens: read-only, since a run's session
refuses turns. It is also listed on its bot's routines screen, which is where a run older than any
row can still be read.
_Avoid_: job run, execution, log, cron session

**Routine's screen**:
The screen one of a bot's routines has of its own, at an address under the bot's routines list: its
settings — the name, the prompt, when it runs, where it delivers and which skills it may use — with
Save writing only what the reader changed. The same screen with `new` where a job's id would be is
where a routine is made. It is a screen and not a sheet because its form is the routine: there is
nothing to read there that the card does not already say.
_Avoid_: routine editor, cron page, routine settings page

**Notifications**:
The one Settings entry and screen that decides whether a device is told anything, how, and about what: the switch, the **Transport**, and the categories — the app's own list where the transport has no channels, and the row that opens Android's own notification settings where it has.
_Avoid_: notification settings, notification types, notification preferences, alert settings

**Transport**:
How a device's notifications reach it: Web Push in a browser, Firebase or ntfy in the Android app. One device has one at a time. ntfy here is the app's own news to the user's phone, never Hermes's ntfy delivery platform, which carries a routine's answer.
_Avoid_: channel, provider, push backend

**Gots plugin**:
The plugin Gots installs into a bot's Hermes host, enabled under the name `gots`. It was called `memento`; the old name survives only where older sessions still carry it.
_Avoid_: Memento, memento plugin, the Hermes plugin

## Research

**Checked claim**:
The one assertion the user pasted into a verify mission, and the neutral restatement of it they confirmed, which is what the lanes and the judge are given.
_Avoid_: claim (alone), statement, assertion, rumour

**Evidence claim**:
One fact a researcher recorded in a mission's ledger, in its own words, with the source it came from and the passage on that page that says it; it is verified where the passage was found on the page and uncertain where it couldn't be checked.
_Avoid_: claim (alone), finding, fact, citation

**Verify mission**:
A research mission that takes one checked claim the user pasted and answers whether the evidence supports it, with a verdict the user can audit back to its sources. It is checked as a neutral restatement split into parts, never in the user's own wording.
_Avoid_: fact check, verification task, claim check

**Part**:
One separate assertion a checked claim makes, short enough that evidence can bear on it alone; a checked claim has one to four, and the user confirms them before anything is read.
_Avoid_: sub-claim, aspect, criterion, outline point

**Lane**:
One researcher's reading of a mission, in a session of its own. A verify mission has two, For and Against, each blind to the other and to the user's wording; Learn and Compare missions have one.
_Avoid_: track, branch, side, researcher

**Stance**:
Which way a piece of evidence bears on a part: it supports it, refutes it, or is only context. The researcher records one and the judge gives one independently, and the evidence counts only where they agree.
_Avoid_: position, polarity, sentiment, side

**Literature review**:
A research mission that answers what the research says about a question: the host searches a scholarly index, screens the papers against the user's criteria, reads what is open and extracts the same fields from each. It delivers a narrative review, and is never called systematic.
_Avoid_: systematic review, lit search, paper summary

**Inclusion criteria**:
The short lines a paper must meet to be part of a literature review, each checkable from a title and an abstract; the user confirms them before anything is searched.
_Avoid_: filters, rules, requirements

**Funnel**:
A literature review's counts, worked out by code: the papers found, screened, included, and excluded with the reason for each, plus the ones the cap left unreached. Found is always screened plus unreached, and screened is always included plus excluded.
_Avoid_: stats, pipeline counts, PRISMA diagram

**Evidence level**:
How much of a paper the host read for a literature review: its full text, its abstract only, or its metadata only.
_Avoid_: quality, rigour, confidence, depth

**Quote check**:
The code that keeps an extracted field of a paper only when the passage given for it is found in the text the host fetched; a field that fails it is dropped and counted.
_Avoid_: cross-check, verification, fact check

**Search trail**:
The web searches each lane of a verify mission made, in the order it made them, kept so a reader can see where the evidence was looked for, and where it wasn't.
_Avoid_: query log, search history, searches

**Independent source**:
One site, as its registrable domain names it: two pages of the same site are one source, so a verdict never counts one publisher twice.
_Avoid_: unique source, distinct URL, citation

**Verdict**:
A verify mission's answer, worked out by a fixed rule from the parts' evidence when the mission is delivered, and kept as it was then. Its label is one of seven: Supported (every part backed by two or more independent sources, none against), Partly supported (some parts backed so, not the rest), Disputed (independent sources disagree on a part), Not supported (no evidence either way), Refuted (two or more independent sources against a part, none for), Thin evidence (only one source bears on a part, with the way it leans) and Can't tell (evidence was found, but none of it takes a side, or none of it could be checked).
_Avoid_: rating, score, conclusion, fact-check result

**Visit mission**:
A research mission that looks into one town before a trip: what its centre is like, what to see and the history behind it, where to eat for the diets the reader keeps, and where to stay. It covers up to four sections and the user confirms which.
_Avoid_: travel guide, trip planner, city guide

**Cover**:
The sections a visit mission was confirmed to read: city centre, places to visit, food and where to stay, at least one. Nothing is searched for a section that is not covered, and the guide draws none of it.
_Avoid_: outline, sections list, scope

**Visit plan**:
The points each covered section reads for, one to eight of them, proposed after the brief and edited at the Scope Gate.
_Avoid_: outline, points, queries

**Diet level**:
How strongly a place to eat was shown to meet one diet, decided by the plugin's code and never by the app: certified, stated by the venue, or reported. Reported evidence for halal or kosher wears the warning tone, since a wrong label there costs most.
_Avoid_: confidence, rating, evidence level

**Hidden venue**:
A place to eat the plugin found and left out, because nothing confirmed it meets every diet the user asked for. The guide counts them in one line and never names them.
_Avoid_: excluded, filtered, dropped result

**Unconfirmed card**:
A place, venue or area the guide keeps and marks, because what is known of it came from a page the plugin could not fetch again. It is drawn, never hidden — an unconfirmed card is not a hidden venue.
_Avoid_: unverified, stale, unreliable

**Stay kind**:
What a visit mission looks for to sleep in: hotels, as named cards with a price band and a Booking part, or holiday rentals, which are never listings — only the areas to search, because listings change by the day and the rental sites forbid a bot reading them.
_Avoid_: accommodation type, lodging, property

**Within reach**:
A place to visit outside the town itself, up to about three hours' travel away, drawn apart from the places in the city with how far it is. A visit includes them only when the Scope Gate says day trips count, and only where it covers places to visit; otherwise the plugin drops them whatever was written.
_Avoid_: day trip destination, nearby, excursion

**Named thing**:
What one of a visit's claims is about, where it is about one: a place to visit, a venue, a dish, an area to stay in or a hotel. The researcher names it on every claim and the plugin numbers it by kind (v1, w1, d1, a1, h1), so every claim about it is read together, and the name on its card is the one the researcher recorded rather than one a writer chose.
_Avoid_: entity, POI, item

**Area to stay**:
A part of the town a visit recommends sleeping in, with who it suits and why. It is the whole of the answer for holiday rentals: the guide ends each area on a rental search rather than naming a listing.
_Avoid_: neighbourhood card, district, zone

**Rental search**:
The link an area to stay ends on, opening Airbnb's own search filtered to that area, so the reader looks for a flat themselves. It is a search, never a listing the plugin read, because listings change by the day and Airbnb's terms forbid automated access.
_Avoid_: Airbnb listing, rental card, booking link

**Picture credit**:
Who took a picture in a visit's guide and under what licence, drawn with it and linking to the page it was found on. The plugin keeps a picture only where Wikimedia Commons names both, and never looks one up for a venue or a hotel, since a search by name finds another business as readily.
_Avoid_: photo caption, attribution line, source

**Start screen**:
The screen a Code session begins on, at `/code/new`: the bot and the project chosen in two pills above
one composer, and the project's repositories beneath the bot's face. It writes nothing until the first
message, so leaving it leaves no session behind.
_Avoid_: new session sheet, session picker, start dialog

**Repository set**:
The repositories a session works in, chosen when it starts and held by the host from the first turn
on. It is the session's, not the project's: a repository added to the project later does not join it,
and one left out is never given a worktree.
_Avoid_: session repos, project repos, folder list

**Coding choice**:
What the account remembers of a start: the project last started on a bot, and the repositories last
chosen for a project. Kept in the `code` document, one record per choice, so a device that does not
know a record leaves it alone.
_Avoid_: last session, recent project, start defaults


**Theme**:
The palette the app draws with: Catppuccin, or AMOLED. A device picks its theme in Settings ›
Appearance, and the choice follows the account's `appearance` document, so another signed-in device
draws the same palette. AMOLED is the default.
_Avoid_: skin, colour scheme, palette

**Mode**:
Which half of the current theme the app draws: light, dark, or system to follow the device. It stays
on this device, as next-themes keeps it, and only a theme follows the account.
_Avoid_: theme, brightness, appearance

## Motion

**Screen transition**:
The motion that connects one state of the app to the next so the reader sees where it came from: a change of destination, a drill-down, a switch between peers, a layer that enters or exits, or content arriving where a placeholder stood.
_Avoid_: page animation, transition effect

**State motion**:
Motion a surface shows while it stays in place, telling what a bot or control is doing: a coin's pose, a ring filling, a caret, a spinner. It is not a screen transition and keeps still under reduced motion.
_Avoid_: micro-interaction, animation loop, indicator

**Top-level destination**:
A screen reached from the navigation surfaces — the sidebar, rail, drawer, places row, Workshop tiles, search, Settings or the profile — rather than from within the screen the reader is on. Such destinations are peers, so they fade through instead of sliding.
_Avoid_: top-level screen, root page, main screen

**Drill-down**:
A screen opened from what the reader is looking at, one level deeper inside a place: a thread from Threads, a project from Projects, a session from the Code board, a settings page from the profile. It slides forward, and back slides the other way.
_Avoid_: detail page, child screen, subpage
