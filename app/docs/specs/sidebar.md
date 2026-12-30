# The sidebar as the bot's day

A proposal for the sidebar, the tablet's rail and the phone's menu. Today's own are in
[menu.md](menu.md), and the live app still draws those. The sidebar is one line in time: what
finished, what is moving, now, and what comes later. What waits on you stands beside the line as a
card you answer in place, and an answer becomes work on the line.

- **Screen:** `SideDayScreen` in `src/components/side-day-screen.tsx`
- **Stories:** `Redesign/Screens/Sidebar` in `src/components/redesign-screen-sidebar.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.

## Moments

### The day

- **A day with Hermes** · `day` · Needs plugin work · desktop
  Two threads wait, the soonest to run out on top. Pick an answer and its thread lands on the line. Waits on `runs/live` carrying a question's words, its choices and a thread's steps.
- **A command to allow** · `approve` · New in the app · desktop
  All of it works with today’s plugin: the command whole, the time left, Don’t allow and Allow once. A question says only that it waits, and opens its thread.
- **Nothing waiting** · `quiet` · New in the app · desktop
  No card and nothing moving. The line gives its room back.
- **What finished earlier** · `earlier` · New in the app · desktop
  The fold opens in place, each thread at the time it finished.
- **Every bot’s day** · `lineup` · Needs plugin work · desktop
  Lineup’s sidebar: one line for every bot, each row in its bot’s colour with its face. Waits on the same fields.

### Getting around

- **Find or start** · `find` · New in the app · desktop
  One field finds a place, a thread or a bot, or starts a thread with the words in it. The best match stands nearest the field.
- **Every place** · `places` · New in the app · desktop
  Pinned places and More in one row of named tiles, the rest unfolding under it.
- **Edit the places** · `edit` · New in the app · desktop
  The same tiles wiggle: drag, tap or use the arrow keys, as on the phone’s dock.
- **Switch bots** · `roster` · New in the app · desktop
  The card grows into Roster. Picking a bot brings its colour and its day.

### Other times

- **The bot is offline** · `offline` · New in the app · desktop
  The day goes grey, work stands paused, and the card says when it can be answered.
- **A new bot** · `empty` · New in the app · desktop
  The clock, and a line saying what will show up.

### On a tablet

- **Answer from the rail** · `peek` · Needs plugin work · tablet
  The day as marks on the rail. Each opens its row beside it, and the count opens the card. Waits on the same fields.

## Rules

### What each size gets

- **Desktop, 320 px, and 360 px from 1536 px:** the places in one row of tiles, the card, then the line.
- **Tablet, the 80 px rail:** the pinned places, then the day: how many wait and the time left, what finished as one mark, a mark for each thing moving, the clock, and from 800 px tall what is next. The clock opens the whole line and never scrolls away.
- **Phone, the menu:** the line, with the card docked over the foot, under the thumb. The places stay in the dock.
- **A short window (under 600 px tall):** the whole sidebar scrolls, the card first, and the tiles drop their names.

### The line

- Top to bottom is time: a finished thread stands at when it finished, a moving one at when it started, a later one at when it is due.
- The line is solid before now, runs in the bot’s colour through what is moving, and is dotted after.
- Finished and read folds into one row with its count. Unread and failed stay out of the fold. A thread you have open stays where it is until you open another.
- A mark’s ring has a piece for each step, the one at work pulsing. With no steps to count, an arc turns.
- Done is a check on hover or focus, and a swipe right on a phone, with Undo for five seconds, as today.
- Pinned threads stand under the line.

### The card

- One card at a time, the soonest to run out first, then the longest waiting. The strip under it names the next and brings it up.
- **It only offers an answer it can show whole.** A command over 160 characters or four lines, a choice over 32 characters or more than four choices opens the thread instead.
- Allow in this chat and Always allow stay in the thread: they outlast the one command.

### Places

- Five columns, as in the phone’s dock. Order, pins and editing are the app’s own.
- A tile says only what the line can’t: Shelf’s unread and Research reading.

### The field

- Enter takes the lit result; the arrow keys move through them. Ctrl K or ⌘ K goes to the field from anywhere, and on a tablet opens it beside the rail.
- With no match, Enter starts a thread with the words.

### What this needs, honestly

- **Plugin:** `runs/live` counts a chat’s questions but not their words or choices, and says nothing of a thread’s steps. Both would have to join it.
- **Works with today’s plugin:** the command, the time left and the answer to an approval; what is running, finished or failed; and a routine’s next run.
- Without the new fields a question reads “Awaiting your answer” and opens its thread, and a mark’s arc turns with no steps.
- If this is taken up it replaces, in DESIGN.md, the desktop’s list of places, the rail’s inline More and the count on the bot card.
