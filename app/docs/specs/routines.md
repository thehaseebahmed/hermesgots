# Routines, rethought as a day planner

Routines are what your bot does on its own, on a schedule. The home answers two questions first: is anything broken, and what runs next. A failing routine shows the host’s own error, with a way to ask the bot to fix it. The next one is shown big, with what it said last time. Everything else follows by when it runs. Ask for a new routine in plain words, or fill the form yourself. Every frame says whether it works today, is new in the app, needs plugin work, or is for later.

- **Screen:** `RoutinesScreen` in `src/components/routines-screen.tsx`
- **Stories:** `Redesign/Screens/Routines` in `src/components/redesign-screen-routines.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.


Below 768px the Routines home rests its box as one roomy row: the field and the full box's own Send, with Form left to the full box. The field opens Routines' start page at `routines/new`: Back over the bot's coin and greeting, with the full box at its foot and its words field focused; Send stands muted until there are words, and the ask goes when it is pressed there. An ask sent there lands back on the list, where its row shows while the bot sets the routine up.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the bots it draws and the device it was drawn on where they
matter (no device means a phone). The note under it is what the moment shows.
`scripts/test-redesign-screens.tsx` reads this list, so a story named, tagged or started
unlike its line here fails the tests.

### On a phone

- **Routines** · `home` · New in the app · phone
  Needs you first, then the next routine, big, with what it said last time. Then Running now, Later today, Coming up and Paused.
- **Hold to select** · `select` · New in the app · phone
  Hold a routine row, or right-click it, to pick it; then a tap picks or drops a row. The selection bar holds the count, Pause (Resume when every pick is paused) and Delete, which asks once for the whole pick. A paused routine moves to Paused and a deleted one leaves the list at the press; any a host refused goes back, said once. Lineup's list picks across bots, each routine written on its own bot's host.
- **A failing routine** · `failing` · New in the app · phone
  The host’s own error in the code font, Ask Hermes to fix it, and Run again. Today shows the same error and failure count.
- **One run** · `run` · Works today · phone
  The run in the app’s normal thread view, read only: the thread bar, the reply log with what it said and its work a tap away, and the note in the composer’s place.
- **Reading a run** · `runreading` · Works today · phone
  A routine’s run in the thread view while its transcript is read from the host: the prompt and skeleton rows, then the run fades in.
- **An answer from the inbox** · `answer` · New in the app · phone
  What the routine said, and only that, under the routine’s line, which opens the whole run. The box says Reply to Hermes: nothing is made until you send, and then your first message starts a thread that already holds the answer.
- **An answer you followed up** · `answered` · New in the app · phone
  The thread started from it, one press away in the box’s place.
- **Set it up yourself** · `new` · Works today · phone
  Today’s form with its five fields: name, what it does, when, where the answer lands, and skills. The schedule choices are today’s.

### On a desktop

- **Routines** · `home` · New in the app · desktop
  Fail cards in two columns, and the next routine as a wide card. Each row has its time on the left and its last 8 runs on the right.
- **One routine** · `routine` · New in the app · desktop
  What it said last time comes first. Then its runs, the next run, and what it does. Skip the next run needs the plugin.

### While it runs, and when it breaks

- **Running now** · `running` · Works today · desktop
  Run now and the running state work today. The answer lands in the inbox.
- **Failed 3 times in a row** · `failing` · New in the app · desktop
  Today’s failure words and error. Ask Hermes to fix it opens a chat with the error already in your message.

### On a tablet

- **One routine** · `routine` · New in the app · tablet
  Two columns next to the 80 px rail: what it said and its runs, then the next run and what it does.
- **Edit** · `edit` · Works today · tablet
  The same form, filled in. Saving uses the plugin’s edit route, as today.

### Asking for one, and taking one away

- **Ask in plain words** · `started` · New in the app · desktop
  Type what and when, and Hermes sets it up with the routine tool it already uses in chat. The row shows Setting up until it appears.
- **Delete** · `delete` · Works today · desktop
  Today’s question: its run history goes with it.

### Empty, and later

- **Reading the routines** · `loading` · Works today · phone
  The host’s routines aren’t read yet: skeleton rows under the title, then the routines fade in.
- **No routines yet** · `empty` · New in the app · desktop
  One plain sentence on what a routine is, and the box to ask for one.
- **Everyone’s routines** · `super` · Works today · desktop
  Every bot’s routines in one list, each row named with its bot. Today’s list already merges every enabled bot. One box that picks the bot is for later.

## Rules

The board's own measures and rules for this screen, as the canvas wrote them.

### Sizes

- Next up card: the time in 64 px type on a desktop and 56 px on a phone.
- Fail cards: 24 px corners with a red edge. Buttons are 38 px pills.
- Rows: a 76 px time column, then the title, schedule and the last 8 runs.
- Run strip: the runs that fill the width it stands in, green for done and red for failed, labelled
  Last X runs for the X the strip draws. Tap one to open it.
- What it said last time sits on the next-up card in a plate like the failing card’s error, its time above it, capped at two lines on a phone and three wider, where it never stands taller than the time beside it; the routine’s page caps it at six.
- Errors, skills and cron expressions use JetBrains Mono.

### An answer, and a conversation from it

- A run whose answer is in the inbox opens on that answer, whether it was opened from the sidebar, a notification or the routine’s runs. Opening it reads it.
- Your words stand under the answer while the thread is made, and the thread takes the page’s place, so Back goes where you came from. If the bot can’t be reached, the words return to the box.
- One answer starts one thread. Once it has one, the page offers Open the conversation; delete that thread and the box is back.
- The thread belongs to Threads like any other, named after the routine until the bot titles it. The main chat is never written to.
- A run that delivered no answer to the inbox keeps the read-only note.

### One routine, top to bottom

- Header: back to Routines, the bot’s face, the name and schedule, Run now, and the … menu. The face opens the bot's profile with the face morph. Run now
  is its icon alone below a desktop, and turns while it runs.
- If it’s failing: the error, Ask Hermes to fix it, and Run again.
- Last time: what it said, and Open this run, which opens the run as its own page in the thread view.
- Runs: the width-filling run strip, then the last six runs by day.
- Beside it: Next run with Skip, then what it does, when, where it lands and skills. The form’s What
  it does field starts eight rows tall, with its scrollbar inside the rounded corners.

### What’s already in the app or plugin

- Every enabled bot’s routines in one list, sorted as failing, up next and paused.
- Run now, Pause, Resume, Edit and Delete. The five field form with today’s schedule choices.
- The failure words, the host’s error, a run history up to 80 runs and each run’s transcript.
- A push when a routine fails or runs, and a dot in the sidebar while one is failing.
- Hermes can make and change routines in a chat with its routine tool.

### What changes

- Health groups and filters become a day plan: needs you, next up, later today, coming up, paused.
- The next routine is shown big, with what it said last time, read from its last run.
- Filters by health become chips by how often it runs, like the bot profile’s groups.
- Ask Hermes to fix it hands the error to a chat, so you don’t copy it yourself.
- A box on the home asks Hermes for a new routine in plain words. The form stays one tap away.

### Where tasks fit

- A routine is a task that repeats, so tasks from meetings could become routines later.
- A failing routine could show up in a tasks place across chats, as something that needs you.
- For now, Needs you is the routines part of that idea.

### Motion

- Opening a card is a forward page change: the detail slides in from the right while the board fades, and Back slides it out to the right.
- Back from a routine uses the backward slide.
- A run whose transcript is still being read draws skeleton rows, then fades the run in. Under reduced motion the rows do not pulse and the run appears without a fade. A run's header coin opens the bot's profile with the face morph.

### What this needs, honestly

- Works today: the merged list, run now, pause, edit, delete, the form, runs and their transcripts, pushes.
- New in the app: the day plan, the next up card with its last answer, Ask to fix it, asking for one from the box.
- Needs plugin work: skip the next run. The plugin can pause and resume, but not skip one run, so the app hides Skip until it can.
- Future: one box that picks the right bot for a new routine.
