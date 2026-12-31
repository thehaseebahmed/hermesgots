# Threads, in full

Threads is one bot’s side chats: exactly what the chat list holds, without the rooms it sits in, its coding sessions or its routines, which have pages of their own (Rooms, Code, Routines). It opens from Places, with a shared hub header on the list and Back on an open thread. The list includes filters, the Pinned band and dates. Today’s day-by-day list — what needs you, what is working, what runs later, what finished — is the sidebar’s list, not this page’s. Each frame is the live prototype at a different moment; its tag says whether it works today, is new in the app, needs plugin work, or is a future idea.

- **Screen:** `ThreadsScreen` in `src/components/threads-screen.tsx`
- **Stories:** `Redesign/Screens/Threads` in `src/components/redesign-screen-threads.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.


On phones below 768px the board rests as a single 52px launcher (+, the draft-preview field and one action), with no context or attachment rows; the full existing `/threads/new` writer opens with its words focused, or with its + menu open when + was pressed (a file picked there is staged on the new thread), via the same container morph and retains the unsent draft and staged files on Back. Its draft arrow reviews rather than submitting. The mic appears only when the selected STT route has confirmed readiness. Lineup preserves its chosen recipient and existing first-message writer.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the bots it draws and the device it was drawn on where they
matter (no device means a phone). The note under it is what the moment shows.
`scripts/test-redesign-screens.tsx` reads this list, so a story named, tagged or started
unlike its line here fails the tests.

### The page and its pills

- **All** · `all` · New in the app
  Today’s groups by date, Today to the month’s name, and today’s pills. New: side chats only, with pins drawn as their own band.
- **Scrolled down** · `scrolled` · New in the app
  The list scrolled down on a phone or tablet: the box has slid out of sight and the rows take its room. A small scroll up brings it back (ADR 0331).
- **Archived** · `archived` · Works today
  The Archived pill, as on today’s chat list. Archiving a chat clears its pin, as it does today.

### Tidying up

- **Hold to select** · `select` · New in the app
  Today’s selection mode: Archive and Delete. New: it reaches this list.
- **One thread’s options** · `menu` · Works today
  Pin, Rename, Mute notifications, Archive, Delete: today’s row actions. A sheet below a desktop; on a desktop it drops from Options or the thread’s ….
- **Five pins at most** · `pinfull` · Works today
  The sixth pin is refused with the app’s own sentence. The limit counts pins across the whole app.
- **No threads yet** · `empty` · New in the app
  Today’s empty text, “No threads with Hermes yet”. New: the box under it starts the first one, in place of a button.

### Opening one, and starting one

- **Waiting on you** · `waiting` · Works today
  A session with “2 questions to answer”, the app’s own wait text. The question docks where the box was, as in Detail 2.
- **Resolved** · `resolved` · Works today
  “This session is resolved.” with Reopen, today’s card. Reopening brings it back into the list.
- **Read-only** · `readonly` · Works today
  “This session is read-only.” with its reason, today’s card. Nothing can be sent, so there’s no box.
- **Start one from the list** · `sending` · New in the app
  Write and send: today’s app-made chat runs, then Hermes’s own auto-title names it. Starting from the list is new layout.
- **Work beside it** · `work` · New in the app · desktop
  A thread outside a project, at work: its steps and sub-agents stand beside it in a coding session’s work panel, and the chat keeps its column. A phone draws no panel and keeps the to-do pill on the box.

## Rules

The board's own measures and rules for this screen, as the canvas wrote them.

### Sizes

- List: 16 px sides, rows at least 64 px with 18 px corners and 44 px pictures; the list uses the shared hub header and Places dock on phones. A new or open thread uses its own Back bar and no phone dock.
- The page's bar is one 44 px Back button, the title *Threads*, and *History & archive* under it, with a 48 px Search button on the right: no New button, since the sidebar's plus is always a tap away.
- The filter pills slide the list under them sideways, in their order, and switch without motion when motion is reduced.
- The Search button opens the Search page; the list draws no search box of its own, and the Search page is not built yet.
- A group with nothing in it is left out.
- Group headings: 13 px, with a count, and the blue “Needs you” heading as the only colour.
- Start box: below 768 px, the board uses the 52 px resting launcher (plus, draft-preview field, and one 44 px action), without Thinking, attachment chips or a choice row. A ready mic appears only on confirmed transcription readiness; otherwise an empty draft shows disabled Send. Tapping the preview or held-draft arrow opens the existing writer before any first message is sent. On wider boards (768 px and above) and the blank new-thread writer at every width, the start is the chat composer’s own full box, two rows from the start — the words on top, then +, the thinking chip beside it and the mic beside a Send button that stands muted from the first frame — with no choice row: a thread is the only way in from this page. The wider board asks for “Start a new thread with Hermes”. Clicking or focusing the box opens the blank new thread page (`/threads/new`), whose own composer takes the first message with the words field focused. The box glides down into the start's box while the list fades behind it, and Back to the list glides it back (`morphBox`); tapping it raises no keyboard, and the start's field takes focus once the box has landed. A code session is started from the Code board's composer; the sidebar's + menu offers New code session, which opens `/code/new`. In the full writer, with Developer's Model selector switch on, the model pill stands in the thinking chip's place and starts the thread on the picked model.
- The full writer has the existing new-thread composer’s features in place: + opens the add sheet with Photos, Camera, Files, Skills and commands and Point at a thread or a bot, and a picked file sits as a chip above the box. On a compact phone board + opens that existing actions path; only the full writer draws the actual staged-file chips, with attachment presence summarized at rest. A staged file and a picked model ride across to the blank new thread’s box when the box is clicked or focused; the first message is only started once Send is tapped there, and + and closing the sheet keep what was typed. The `/` and `@` pick menus and accented matched skills and mentions work in that blank new thread’s composer. A pasted image or file stages as a chip the same way, and pasting text stays the field’s own paste.
- The + sheet has no Start a code session setting. This first-message composer lives in `thread-start.tsx`; the blank New code session page reuses it with code fixed and the type choices hidden, leaving the project chip and, where the project has two or more repositories, the repositories chip.

### The list the sidebar draws

- The sidebar holds the day on every page, Threads included: Pinned first, then Needs you, Working and Later, each a group with a count, then Idle and Done folded into one row (menu.md). A group with nothing in it is left out.
- Needs you: every thread with a live wait, worded by the app’s wait text (“Approve rm -rf node_modules”, “2 questions to answer”), and every thread whose prompt ran out unseen. Working: running threads with today’s spinner. Idle: today’s live threads that are neither. Later: the bot’s routines whose next run falls before midnight, each opening the routine’s own page. Done: threads resolved or archived today, the five most recent with Show more and Show less.
- Opening a place never narrows the sidebar: on the Threads page it still lists rooms, code sessions and Later beside the side chats.
- The phone’s Menu button carries this bot’s waits and unread finished runs in a blue badge, in Threads’ old place in the row: waits alone read `N threads need you`, unread runs alone `N unread`, and both `N new`.
- A place with unread finished runs — Threads, Code or Rooms — wears the blue unread dot on every tile, and its line reads `N unread` on the sidebar and drawer and in a phone tile's name; the rail draws the dot alone. A page-row tile wears the dot.
- An open thread’s Back button is the way back to those rows, so it carries a blue count for unread or waiting updates in this bot’s other threads and sessions; the open thread is marked read and is not counted.
- Unread is the row’s own rule: a run’s end past the read point on a non-archived thread, cleared when the thread or session is opened.

### Starting a code session

- A new thread here is a side chat only. A code session starts from the Code board's composer; the sidebar's + menu's New code session opens `/code/new`.
- A blank new thread page opens on the start: the bot's coin, greeting and line, with only a Back button at the top left, nothing under the line and no title or menu header. Its words field takes focus on arrival. The first send flies the coin into the thread header it creates. Lineup's New thread start sends with the same flight into the header it creates.
- Only a new thread becomes a session: a started one's earlier turns ran outside any worktree, so the app doesn't move it into a project. The `@` menu lists no projects, since naming one wouldn't start a session.

### What the page shows

- The bot's side chats only (Main is left out). Rooms, coding sessions and routines have their own pages.
- Dates follow the app’s own groups: Today, Yesterday, This week, This month, then the month and the year.
- Pills: All, Unread, Archived and Chats, as on today’s chat list.
- Pins stay pinned across the app and at most five; here they sit in a band above the dates (new).
- Archived chats leave the live groups and sit under the Archived pill.

### A row

- Picture: a chat bubble.
- Spinner ring while it works, a blue alert while it waits on you.
- Title, then the last line or the wait.
- Unread dot from the read point, a bell when muted, a pin when pinned, as rows have today.
- A screen reader hears the kind, the title, the line and “Hold to select” in one label.

### Tidying up

- Hold a row 450 ms, or right-click, to start selecting. Tap more rows to add them.
- With one row picked, Options opens that row's actions (Pin, Rename, Mute notifications, Archive, Delete).
- Archive and Delete work on many at once through the plugin’s existing batch route.
- Delete asks once and says it can’t be undone.
- Archiving a chat moves it under the Archived pill and clears its pin. Unarchive brings it back.
- A sixth pin is never refused silently: the app’s own sentence explains the limit.

### What this needs, honestly

- Works today: every row, wait text, pill, date group, row action, session card and the pin limit.
- New in the app: the page as a destination in Places, the pin band, selection in this list, and the box at the bottom.
- Needs plugin work: naming the running tool on a list row. A hand-off by agent_ask leaves no thread in the other bot’s list today. Showing it there would need the host to record it.
- Future: a super agent’s combined Threads. Today’s flat Chat list already mixes every bot’s threads, so that is the place to start.
- No new plugin route is needed for anything tagged Works today or New in the app.

### Not in this build yet

These work today and are part of this design, but the app doesn’t draw them yet. Each waits on a place that reads what it needs.

- A session's project, pull request state and ready tick belong to Code's own rows; a room's wait belongs to Rooms.
- Searching this bot's threads by words: the bar's Search button opens the unbuilt Search page for now.
