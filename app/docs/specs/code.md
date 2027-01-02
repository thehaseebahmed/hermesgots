# Code, rethought as a workbench

Code is where your bot writes software for you. Home sorts every coding session by what it needs from you: answer it, watch it, or let it rest. Commands to allow and questions can be answered right from the list. Inside a session, the chat sits next to the work: its pull requests, steps, changed files, sub-agents and made files. Every frame says whether it works today, is new in the app, needs plugin work, or is for later.

- **Screen:** `CodeScreen` in `src/components/code-screen.tsx`
- **Stories:** `Redesign/Screens/Code` in `src/components/redesign-screen-code.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.


On phones below 768px the board rests as a 52px launcher (+, the draft field and one action) with no project/repository row; + opens `/code/new` with its + menu open. The original `/code/new` writer restores the exact selected project, repositories, mode, model, and staged files. A ready mic enters the writer before recording; the draft arrow opens review, never starts unseen work. Tablet and desktop remain unchanged.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the bots it draws and the device it was drawn on where they
matter (no device means a phone). The note under it is what the moment shows.
`scripts/test-redesign-screens.tsx` reads this list, so a story named, tagged or started
unlike its line here fails the tests.

### On a phone

- **Code** · `home` · New in the app · phone
  Bands: Needs you, Working, Ready, Idle and Done. A command to allow or a question gets its answer buttons right on the card.
- **A command to allow** · `approval` · Works today · phone
  Today’s Once, This session, Always and Deny, in the box’s place. The command shows in full, in the code font.
- **The work sheet** · `work` · New in the app · phone
  The header pill opens the work; its header names the project and branch. The list shows every pull request, with finished ones folded at the top under the heading when a live one sits beside them, steps with done ones folded and every remaining step listed, changed files by name with a format icon, sub-agents and Library.
- **A sub-agent reading** · `agent` · New in the app · phone
  The work sheet swaps its list for the sub-agent's own chat while its host read is pending: skeleton rows in the sheet, then the transcript fades in.
- **A changed file** · `file` · New in the app · phone
  A file under Changes opens a sheet with all its edits drawn together as one diff. Its icon, name, folder and line counts lead the sheet's own header; the code below is a square, full-width block with the file's own line numbers.
- **A plan to read** · `plan` · Works today · phone
  Today’s plan card: Start on Auto, Start with Accept edits, or Keep planning.
- **Hold to select** · `select` · New in the app · phone
  Hold a session, or right-click it, to pick it; then a tap picks or drops a session instead of opening it. The box gives way to the selection bar: the count, Resolve and Archive. Archive asks once for the whole pick and closes each session's work on its host. The pick leaves the list at the press and the host does the rest in the background; any it refused come back, said once.

### On a desktop

- **Code** · `home` · New in the app · desktop
  Bands across the page. Working sessions are two-line rows laid out like a thread's: a ring for steps done in the picture's place with a sub-agent count on it, the title and time, then one line naming the project and the step it’s on now, with lines added and removed and the Unread dot on the right. Every Ready, Idle or Done row has one line under its title naming the project and its worktree.
- **A session at work** · `session` · New in the app · desktop
  The chat on the left and the work on the right. Tap a file to swap the work list for its edits in the same pane, or a sub-agent to swap it for that child's own chat. The ring and the steps come from the to-do list read off the chat’s transcript.

### When a session waits on you

- **A question** · `question` · Works today · desktop
  Today’s question card, with its choices as buttons. You can also type an answer of your own.
- **A command, after a failed check** · `approval` · Works today · desktop
  Hermes asks to run the tests again. The pull request pill is red because a check failed, and opens it on GitHub, as today. The pull request row says Checks failed.

### On a tablet

- **The work beside the chat** · `session` · New in the app · tablet
  The same work panel, from 300 px wide, next to the 80 px rail.
- **Checks passed** · `ready` · New in the app · tablet
  A session whose pull request passed its checks sits in Ready and opens its pull request on GitHub. There is no Merge in the app.

### Starting and finishing

- **New code session** · `new` · New in the app
  Clicking the Code board's composer, or the sidebar's New code session, opens its blank start, not the Threads page: the bot's coin and its line, and under the line the selected project's repositories as pills, a tap switching one off, all chosen to start. It opens on the last project selected for this bot on this device with that project's last chosen repositories, and each project keeps its own repository choice when the reader switches between them. The start draws only a Back button at the top left and no title or menu header. The shared first-message composer has code fixed and hidden, leaving the project chip above the box, and a repositories chip beside it where the project has two or more. Its words field takes focus on arrival, and its mic records a take in that box, Stop puts the words in the draft and Send starts the session. Nothing starts until the first send, when the coin flies into the thread header it creates.
- **Select repositories** · `repos` · New in the app
  The repositories chip's picker over the blank start: a switch for each of the project's repositories, in step with the pills behind it.

- **Start from the home** · `started` · New in the app · desktop
  Pick a project on the pill, say what to build, and a new tile rises into Working. The same shared composer also lives on the sidebar’s New code session page.

- **Session options** · `session-menu` · New in the app · desktop
  The session's three-dot menu offers Resolve and Archive directly. Resolve moves the session to Done and keeps its branches and pull requests.
- **Archive a session** · `archive` · New in the app · desktop
  Archive uses the normal menu colour and a short, standard confirmation before closing open pull requests, deleting pushed branches and removing project copies. Copies with uncommitted or unpushed work are kept, along with the conversation.

### Empty, and later

- **No sessions yet** · `empty` · New in the app · desktop
  One plain sentence on what a session is, and the box to start one.
- **A super agent** · `super` · Future · desktop
  Every bot’s coding sessions in one place, each tile wearing the face of the bot doing it. The host can’t join bots’ chats yet.

## Rules

The board's own measures and rules for this screen, as the canvas wrote them.

### Sizes

- Needs you and Working are their own bands, stacked 24 px apart; Needs you cards sit one per row on a phone and in two columns from 768 px up, 12 px apart. Working, Ready, Idle and Done run full width.
- A band with nothing in it is left out; the line under the title already counts it. Done shows the five most recently resolved sessions, newest first, with an “N more resolved this week” button centred under them (or “Show older” when the unseen done sessions are older than a week). Tapping the button shows the next ten done sessions; from then on, scrolling to the end loads ten more automatically.
- A session card or row whose last run ended past its read point wears the blue Unread dot; opening the session moves the read point and clears it, as a thread’s row does. A resolved session whose run ends after Resolve wears it on its row in Done, and no unread count includes it. A Code tile with unread sessions shows `N unread` and the blue dot.
- Needs you cards: 24 px corners. Approvals and other prompts keep the blue edge; a failed check uses a red edge and red reason. In Lineup, a Needs you row draws its line as a working row does: the project in the code face, ` - `, then why it needs you, `Checks failed on #42` in red with a red cue, or the prompt (`Approve npm install`) in blue with a blue cue. Where they don't fit, a failed check cuts the project name and keeps its status whole; a prompt cuts its own end, and its project takes at most half the line. See **Failed checks and approvals** in `Redesign/Molecules/Code parts`. Answer buttons are 36 px pills.
- Return to the Code board with the last known PR section already drawn. Keep that section while the host refresh is pending; move the session only if new information changes its section.
- Working rows: two lines, with the 64 px row's least height and 18 px corners. A 44 px ring for the steps where a thread's picture stands (a code tile with the working spinner until a to-do list is read), with the number of sub-agents in a blue badge at its top right. The title, with the last move's time in a thread row's words at the right; under it one line, cut with an ellipsis, naming the project in the code face at 12 px and then the step it’s on in green at 14 px, or the job count while a background job is its work, separated by ` - `, with the lines added and removed and the Unread dot at the right, drawn at every width.
- A Ready, Idle or Done row draws one muted line under its title: the project and its worktree, separated by ` - `. A Needs you card on a bot's own board names the project and worktree in the same words, in the code face.
- Work panel: at least 340 px on a desktop and 300 px on a tablet, at most 560 px. Where the pane has room it takes every pixel past the chat's 672 px column, up to 560 px; where it has not, as on a 1280 px desktop beside the sidebar or a 1024 px tablet, the panel keeps its floor and the column narrows. It slides in from the right: with the session as it opens, the page landing whole with its rows and header already drawn, or on its own when the first work lands later, growing from the edge so the column makes room; a group that comes later (a pull request, the first change) unfolds into place. A Library file swaps the panel for the Previewer at the same width, a changed file swaps it for the file change viewer at the same width, and a sub-agent swaps it for the child's own chat at the same width; closing any brings the work list back. A sheet on a phone, which swaps its list for the sub-agent's chat inside the same sheet.
- A changed file's viewer: the frame's own header holds a 40 px format icon, the file name over its folder and added/removed counts in the code font, then Close on a wide screen. The code below is one square block at full width, with a line-number column and rows tinted and edged for added and removed lines. A phone sheet is dismissed by its scrim, Escape or back, so it leaves Close off.
- Code text, commands, branches and line counts use JetBrains Mono.

### A session, top to bottom

- Header: back to Code, the bot’s coin wearing the session’s progress ring, the title, then the thread’s menu, which holds Resolve and Archive directly. The coin is a button that opens the bot’s profile with the face morph. On a phone the second line says what is happening and the pill's title and line open the work sheet; the title and line's box fills the pill's height and rounded right end, so its press lights the whole title side out to the border. On a tablet or desktop it keeps the project and branch and is not a button.
- The chat: what you asked, what the bot says, and each tool call with its lines added and removed.
- The box: + with the session's mode badge for Plan and Accept edits, a plain + on Auto, and Send, which turns into Stop while it works; no work pill sits on top of the box on a desktop, since the work panel holds it. The + menu puts Photos, Camera and Files first, then the Mode switch (Plan | Accept edits | Auto) and the line saying what the picked mode does, centred under the switch with room above and below it; the line keeps two lines of height so switching modes never moves the menu, and the words sit in the top row above + and Send, growing to eight lines before scrolling.
- In the box’s place, when it waits: the plan, the command to allow, or the question.
- Beside it: Pull requests, Steps, Changes, Sub-agents, Jobs and Library, one list with no boxes. Jobs names each command the bot left running in the background, such as a dev server, beside a still terminal mark: a running job counts as work, so the session stays in Working and its line says “1 job running”, and a job that ended leaves the list (a Gots CLI host only; Hermes lists none). A job row is a button: it swaps the work pane, or the phone's work sheet, for that job's running view, with its description, `Running`, and the last 8 KiB of its output read from the host's job route while it runs, marking an earlier-output cut with a centred day line; the close cross brings the list back, and an older host that cannot read the job says so. A section with nothing in it is left out. Done steps fold in place and every remaining step is listed below, with the step in progress highlighted, spinning for as long as the host says the session works and wearing a pause mark once it has stopped, and read again every 10 seconds while the host can’t stream the run; finished pull requests fold when a live one sits beside them; every step row shares the same horizontal padding so its icon stays lined up; rows stack 2px apart so a hovered row and the step in progress never meet; and changed files show a format icon, their file name and the line counts, sorted by name, with the full path as the hover tooltip. Sub-agents lists every child of the session, working ones first, each row a button wearing a spinner, check, pause or cross with the child's goal and its status word on the right; a child's subtitle reads `provider/model - Running|Idle|Done|Failed` on its chat card and in the work pane or phone sheet header, and `Idle` covers a child that was stopped or left open by a restart while `Failed` covers one that ended in an error; the heading's `N working` note shows only while one works; a row swaps the work pane for the child's own chat, read only, drawn like a coding session's chat with its work blocks and steps; its header carries the goal and the subtitle with no icon tile, and a close cross at the header's right brings the list back, as the file viewer and Previewer do (a chat card in a coding session opens the same pane; in a plain chat it opens the sheet). On a phone the work sheet swaps its list for the child's chat; closing it returns to the chat, and reopening shows the list again. A file in Library opens the Previewer in the pane's place, at the pane's width; closing it brings the list back.
- On a phone, the chat's [Steps row](chat.md) also sits above the composer, with the live task count and an inline list. The header still opens the full Work sheet.
- A file under Changes opens the file change viewer: the work pane's list swaps for it at the pane's width on a tablet or desktop, and a phone keeps its sheet. The viewer draws all of that file's edits together as one diff, never one card or one picker per edit, and it holds only that file. It shows only edits made by the bot's edit tools: a file a command changed, or the branch's whole diff, needs plugin work.

### What’s already in the app or plugin

- Sessions across projects with Waiting, Running, Idle, Pinned and Resolved. Archive, Resolve and Delete.
- Plan, Accept edits and Auto. The plan card, the approval card and the question card.
- The bot’s to-do list with its progress, sub-agents that can be stopped, and Stop for the whole turn.
- Lines added and removed per tool call. The pull request pill with its checks. Outputs it made.
- Code Archive closes open pull requests, deletes pushed branches and keeps copies with uncommitted or unpushed work, and retains the conversation. The confirmation distinguishes it from chat Archive, which only puts the chat away. A host without either close route must be updated before it can archive a code session. Resolve does not close work; it moves the session to Done. A session resolves when its pull request merges.

### What changes

- The Code list is hidden by default behind a Developer switch. Here it’s a place of its own.
- Sections become four bands, and the list answers commands and questions in place.
- Working rows show the step it’s on under the title, read from the to-do list, not only a spinner.
- The to-do list, sub-agents, changes and pull request move out of popups into one work panel.
- The strip of counts under the header goes: a ring around the coin fills as steps finish, and on a phone the line says what is happening and the pill's title and line open the work sheet.
- Code home and the blank New code session page share the first-message composer in `thread-start.tsx`, with the type fixed to code and hidden. The project chip shows above the box and, where the project has two or more repositories, a second chip saying which the session takes: “All repos”, “2 repos”, the one repository's name, or “No repos”. It opens **Select Repositories**, a sheet of switches below 1024px and a menu of checked rows beside the chip from it, which stays open as repositories are switched. It is the same choice as the blank start's pills; +, files, skills, mentions and Mode work as on Threads. With Developer's Model selector switch on, the model pill stands in the effort meter's place and starts the session on the picked model. An effort level picked in the start box starts the session on that level and stays on it. A pasted image or file stages as a chip like a pick, and text pastes as usual. New code session uses `/bot/:bot/code/new`: its empty start draws the bot's coin and the day's greeting with the selected project's repositories under it as toggling pills sorted by name in a simple centred vertical list, one to a line, and draws only a Back button at the top left and no title or menu header, and with every repository switched off Send says “Select a repository to start a session.” and keeps the draft. The Back button returns to the page's opener. The screen remembers the last project selected on this bot and each project's last chosen repositories on this device, saved when the reader picks a project, switches a repository or starts the session, so switching projects keeps each one's choice and reopening restores the last project and its pills; a remembered project that can no longer start opens the first ready project, a remembered set whose repositories the project no longer has opens with every repository chosen, and a set left with every repository switched off comes back switched off. The first send carries the chosen folder paths, project, files, mentions and mode, flies the coin into the thread header it creates and replaces the blank page in history, so Back from the session returns to where the reader opened it; opening the page creates no conversation. On the blank New code session page the mic records its take in the box itself, with the voice bar in the form's place, and Stop lands the words in the draft while Send makes the first message. A missing project keeps the draft and asks for a project. Each fresh start defaults to Auto.
- Code home starts one too: its dock draws the first-message composer above the hub's foot. The sidebar's + menu New code session opens `/code/new`.
- The Code board's composer picks repositories from its chip without opening the full start. Clicking or focusing its box opens `/code/new` with the whole draft — words, staged files, mentions, mode, project, model pick and repository picks — kept both ways, and the full page's words field takes focus. The box and its project chip glide down into the start while the board fades behind them, and Back to the board glides them back (`morphBox`); tapping the box raises no keyboard, and the start's field takes focus once the box has landed. A start clears the draft; repository picks stay remembered on the device.

### Where tasks fit

- Steps is your idea of seeing the bot’s current to-do in a chat. The chat’s transcript already keeps that list.
- It shows on the tile as a ring and the step it’s on, and in full in the work panel.
- Tasks from meeting recordings live in each project’s To do lane, as in the Projects design.
- A tasks place across every project and chat stays for later, as you said.

### Motion

- The first send of a new session flies the start's coin into the thread header it creates: Material's container transform (`morphCoin` in `src/lib/motion.ts`, `data-morph="coin"` in `src/index.css`), where the coin is the one continuous element and the page fades through behind it. The blank New code session's send, a blank new thread's first send, and Lineup's New code session start's send all use it in place of the forward slide; a start dialog closes inside that one coin transition. The header pill's title or progress line changes glide its width from the old to the new over `--dur-short4` on `--ease-standard`, snapping under reduced motion.
- A sub-agent's chat whose transcript is still being read draws skeleton rows, then fades the transcript in. The new-thread project picker’s “Reading projects…” wait draws skeleton rows too. A code session’s own thread draws the same chat-shaped skeleton while its newest page is read or when the device has no copy of it. Under reduced motion the rows do not pulse and the content appears without a fade.

### What this needs, honestly

- Works today: modes, the plan, approval and question cards, stop, sub-agents, the pull request pill, Resolve and the host’s workspace close.
- New in the app: the bands, answering from the list, the step on each tile, the work panel, starting from the home.
- Needs plugin work: the whole diff of a branch against main.
- Future: a super agent that shows every bot’s sessions together.
