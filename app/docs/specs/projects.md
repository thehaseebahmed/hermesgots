# Projects, rethought as one board

A project is where your bot builds things for you. Home is a gallery that shows which projects need you. Each project opens as one board, from what needs you to what’s done, with to-dos from meetings and GitHub waiting in To do. You ask for more in the box at the bottom. Every frame says whether it works today, is new in the app, needs plugin work, or is for later.

- **Screen:** `ProjectsScreen` in `src/components/projects-screen.tsx`
- **Stories:** `Redesign/Screens/Projects` in `src/components/redesign-screen-projects.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the bots it draws and the device it was drawn on where they
matter (no device means a phone). The note under it is what the moment shows.
`scripts/test-redesign-screens.tsx` reads this list, so a story named, tagged or started
unlike its line here fails the tests.

### On a phone

- **Projects** · `home` · New in the app · phone
  One card per project, with what needs you and what’s running; a shared project wears its bot coins at the bottom right. Cards that need you get a blue edge. Pinned comes first, as today. The issues ready for the bot show on the board, not the card: the gallery reads no tasks per project.
- **One project** · `project` · New in the app · phone
  Name, goal and repositories on top, the repositories in one row that scrolls sideways, with a shared project’s agents above them. Then what it made lately, then the four lanes side by side, one to a screen with the next one peeking in: swipe to move between them. Tap the name to edit it.
- **New project** · `new` · Works today · phone
  Today’s fields: name, goal and repositories from your GitHub. The line under the name says which server keeps it and who else sees it.

### On a desktop

- **Projects** · `home` · New in the app · desktop
  Three columns. The first line counts what needs you across every project, and the dashed card makes a new one.
- **The board** · `project` · New in the app · desktop
  Four lanes side by side: Needs you, Working, To do and Done. Each scrolls on its own. Today these are a Sessions, Library and Pull requests tab.

### Moving work along

- **Start from To do** · `started` · New in the app · desktop
  Start, or a message in the box, opens a session in this project and the card moves to Working. In Meetings today, an item’s Start a session opens a draft session in its project.

### On a tablet

- **The board on the rail** · `project` · New in the app · tablet
  The same four lanes next to the 80 px rail.
- **All files** · `files` · Works today · tablet
  Today’s Library as a sheet: what the bot filed, by piece of work, opened in the [Previewer](previewer.md). Code changes stay in their pull requests.

### Making a project

- **New project** · `new` · Works today · desktop
  Same fields as today’s New project, in a sheet over the gallery.
- **While it clones** · `cloning` · Works today · desktop
  Today’s “Cloning 1 of 2” and Cancel, on the card itself. It opens once its repositories are in.

### Settings and cost

- **The … menu** · `menu` · Works today · desktop
  Today’s Usage, Bots, Edit, Pin, Archive and Delete; Bots and the agents roster open the bots sheet where the host shares projects. Delete still asks first. A sheet below a desktop, a
  menu under the … on a desktop.
- **Usage** · `usage` · Works today · desktop
  Today’s totals, the input, output and cache split, and cost per session.

### Empty, and later

- **Reading the projects** · `loading` · Works today · phone
  The host’s projects aren’t read yet: skeleton rows under the title, then the cards fade in.
- **No projects yet** · `empty` · New in the app · desktop
  One plain sentence on what a project is, and one button.
- **A super agent** · `super` · Future · desktop
  Every server’s projects, grouped by server, each card wearing the face of the bot that worked on it last. The host can’t join bots’ chats yet.

## Rules

The board's own measures and rules for this screen, as the canvas wrote them.

### Sizes

- Gallery: 1 column on a phone, 2 on a tablet, 3 on a desktop, 12 px apart.
- Project card: equal 176 px slot height (including New project), 24 px corners and a 52 px letter Coin. Reserve the name/description row, two rows for up to three wrapping status pills or clone progress, and the centered single-line activity footer. Latest/Last worked message ellipsizes before its separate compact age (`6m ago`, `2h ago`, `3d ago`); the age never truncates. The accessible description and hover title keep the full message and age/date. Missing text and activity do not resize a card.
- Board: four 20 px-cornered lanes on a tablet or desktop. On a phone they sit in a row that scrolls sideways, one lane to a screen, the next one peeking in by 40 px. No lane chips: the lanes are the filter.
- Cards in a lane: 18 px corners. Buttons are 34 px pills. Ticks are 32 px.
- A lane card reads top to bottom row by row: `#issue` on the left beside the bot's coin on the right (a session with no GitHub issue says `Session` there instead); the title close under it with no status mark before it (the lane names the state; a meeting item keeps its tick control in the title row); one wrapping row of label pills first, each led by a dot of its GitHub label colour or a simple grey dot when it has none, at most three then one `+X labels` pill, with the task pill last carrying a progress ring and `X/Y` where X is done tasks and Y is total tasks; and `Updated Nov 2024` (month-year) on the foot's left. When the card has pull requests, a small ghost PR icon (no button fill) sits at the foot's right and opens a `Pull Requests` bottom sheet on phone or tablet (a dropdown on desktop) grouped in the order Checks Failing, Ready, Draft, Done; each row opens the pull request on GitHub. A card with no timestamp draws no foot line, no labels or tasks draws no facts row, and no PRs draws no PR icon. Cards still carry the lane's blue edge for needs you, and fade when resting, done or ticked.
- The box at the bottom: 56 px high, at most 720 px wide.

### The board, top to bottom

- The project: name, goal, the agents sharing it when more than one is attached, and repositories. Tap it to edit.
- A shared project's attached bot coins sit at the gallery card's bottom right, beside the last-worked/latest line. Two or three known bots show every face; larger rosters show two plus a count. In Lineup, one-agent projects keep their single owner coin too. An unpaired profile counts toward that badge, never receives a fake face. All names remain in the card's accessible name and roster hover title. On the board the named roster stays above the repositories and opens the bots sheet.
- The bots sheet lists the local bots on the host with a switch each, leaving at least one attached; agents attached on the host but not paired on this device are shown read-only.
- Made lately: the last three files the bot filed, then All files.
- Needs you: a plan to read, failed checks, a pull request whose checks passed. There is no Merge in the app.
- Working: resting sessions fade.
- Every session card wears its bot’s coin with the bot’s name read out, so a shared project’s board shows which bot is working on what.
- To do, then Done for this week. The box starts a new session here.

### What’s already in the app or plugin

- Projects on a host, shared with the agents attached to them: a project shared by more than one agent names them on its card and its board, and its bots can be added or removed from the bots sheet. Pin, Archive, Delete and the All and Archived filters.
- Cloning status with Cancel and Try again. Sessions sorted by Waiting for input, Running and Idle.
- Pull requests with checks running, failing, draft, merged and closed. A session closes by itself when its pull request merges.
- Library, Usage, and meeting action items with owner, time and Start a session.
- GitHub issues marked ready-for-agent, picked up by themselves, behind the Developer switch.

### What changes

- The list becomes a gallery, and each card says what needs you.
- Sessions, Library and Pull requests tabs become one board. All files keeps the Library.
- Meeting action items and ready GitHub issues show in the project, not only in Meetings and AFK.
- Picking up issues by itself moves out from the Developer switch to a switch on To do.
- Today’s list mixes every server’s projects. Here the home shows one server, and says so.

### Where tasks fit

- The To do lane is your tasks idea, for one project: meeting action items and GitHub issues.
- Ticking an item off works on this device only. Keeping it needs a done flag in the plugin.
- A bot’s own to-do list in a chat is already in its transcript, from its todo_list tool.
- A tasks place across every project and chat stays for later, as you said.

### Motion

- Opening a card is a forward page change: the detail slides in from the right while the board fades, and Back slides it out to the right.
- Back from a project uses the backward slide.

### What this needs, honestly

- Works today: projects, cloning, Library, Usage, pull request states, the … menu, action items, auto-closing when its pull request merges.
- New in the app: the gallery, the board, Made lately, To do in the project, the box that starts a session.
- Needs plugin work: a done flag for action items.
- Future: a super agent that shows every server’s projects.
