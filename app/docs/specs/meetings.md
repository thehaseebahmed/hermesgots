# Meetings, rethought around what came out of them

Meetings is where your bot listens and writes things up. The page opens on what’s being written up, then every to-do from every meeting in one list, with a start box at the bottom offering Record, Upload and Ask. A meeting opens on its summary and a strip of how it went, topic by topic, with each decision, to-do and open question pinned where it was said. Ask about it from the bottom, as in a chat. Recording shows in the start box with the time and Stop while the row stays. Every frame says whether it works today, is new in the app, needs plugin work, or is for later.

- **Screen:** `MeetingsScreen` in `src/components/meetings-screen.tsx`
- **Stories:** `Redesign/Screens/Meetings` in `src/components/redesign-screen-meetings.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.


Below 768px the Meetings home rests its box as one roomy row: the field and the full box's own end button, Record, Choose or Ask for the choice in hand (Record faded where the host can't transcribe), with the choice row and target left to the full box. The field opens Meetings' start page at `meetings/new`: Back over the bot's coin and greeting, with the full box (Record, Upload, Ask and their targets) at its foot. Record on the row opens that page and starts recording in its full box, so the dot, the time and Stop stand where the recording is; Back keeps it recording on the list. An uploaded recording is sent from the list, where every place stays in reach; a transcript or a question opens its meeting, the coin flying into the meeting's header.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the bots it draws and the device it was drawn on where they
matter (no device means a phone). The note under it is what the moment shows.
`scripts/test-redesign-screens.tsx` reads this list, so a story named, tagged or started
unlike its line here fails the tests.

### On a phone

- **Meetings** · `home` · New in the app · phone
  What’s being written up, every to-do from every meeting, the meetings by week, and a start box at the bottom offering Record, Upload and Ask with No project at the end; picking one slides the others away to leave it and its target. Today the list is one list with a New meeting popup.
- **Hold to select** · `select` · New in the app · phone
  Hold a meeting card, or right-click it, to pick it; then a tap picks or drops a card. The selection bar holds the count and Delete, which asks once for the whole pick. The meetings leave the list at the press and any a host refused come back, said once. Lineup's list picks across bots, each meeting deleted on its own bot's host.
- **One meeting** · `meeting` · New in the app · phone
  The summary first, then how it went, then Decided, To do and Left open, each with the time it was said. Today’s recap has the same parts.
- **Reading the notes** · `reading` · Works today · phone
  One meeting while its host read is pending: skeleton rows where the summary and moments will draw, then the notes fade in.
- **Recording** · `recording` · Works today · phone
  In the start box, on one row: a dot and the time on the left, Stop on the right, with the choice row still above it. Today records full screen, up to 3 hours.
- **Ask about it** · `ask` · Works today · phone
  The three suggestions are today’s. Answers come from the transcript, with the times they rest on, and stay with the meeting.

### On a desktop

- **Meetings** · `home` · New in the app · desktop
  In-progress cards side by side, one to-do list across meetings, meeting cards with their topic strip and tally, and the start box at the foot offering Record, Upload and Ask with No project.
- **One meeting** · `meeting` · New in the app · desktop
  Moments sit on the strip where they were said. Topics and the transcript sit beside it. Start on a to-do opens a Code session in the meeting’s project, as today.

### Being written up, and when it stops

- **Transcribing** · `working` · Works today · desktop
  Today’s steps and its “3 of 9” count, drawn as a stepper. It carries on with the app closed, and a push says when the notes are ready.
- **It stopped** · `failed` · Works today · desktop
  The host’s own words and Try again, which keeps the parts already transcribed. Both work today.

### On a tablet

- **One topic** · `topic` · Works today · tablet
  Its summary, its quote, its moments and the part of the transcript it covers, with the line you tapped lit up. Today has a topic page with the same parts.
- **The transcript** · `transcript` · Works today · tablet
  Every line with its time. It never says who spoke, because the plugin doesn’t guess speakers. Naming them needs plugin work.

### Adding one, and ending one

- **Upload** · `upload` · Works today · desktop
  A recording, or a transcript that skips transcribing. The file types and the 2 MB transcript limit are today’s.
- **Stop recording?** · `ending` · Works today · desktop
  Today’s question and words. Ending it sends the recording to the bot’s host to be written up.

### Empty, and later

- **Reading the meetings** · `loading` · Works today · phone
  The host’s meetings aren’t read yet and nothing is being written up: skeleton rows under the title, then the list fades in.
- **No meetings yet** · `empty` · New in the app · desktop
  One plain sentence on what you get back, with the start box at the bottom offering Record, Upload and Ask with No project.
- **Everyone’s meetings** · `super` · Works today · desktop
  Every bot’s meetings in one list, each named with its bot. Today’s list already merges every enabled bot. A bot that can’t transcribe audio can still take transcripts.

## Rules

The board's own measures and rules for this screen, as the canvas wrote them.

### Sizes

- Start box: the shared composer shell, 52 px on one row until the words become multiline (expanding to two rows), 26 px corners, a 44 px end button that stands in the row from the start, muted until there are words; the target chip sits in the choice row beside the chosen choice, Record starts with the row showing Record, Upload, Ask and No project, and when the host cannot transcribe audio the error stands inside the box in the input's place.
- Record is a 44 px red circle with the white dot alone, no word beside it.
- Picking Record, Upload or Ask slides the other two choices away and leaves the picked choice with its target; picking it again slides the target away and brings the row back to Record as the default. The parent choice never fades; an unavailable target shows its message when tapped.
- To-do rows: a 44 px tick target, the to-do, its owner and a chip with the meeting and the time.
- Meeting cards: 24 px corners, a 6 px topic strip and tally chips for decisions, to-dos and left open.
- How it went: 40 px topic blocks with 26 px moment pins above them, placed by the time they were said.
- Times use JetBrains Mono. The inline recording time uses tabular numerals in the box.

### One meeting, top to bottom

- Header: back to Meetings, the bot’s face, the title, when and how long, Copy notes and the … menu. The face opens the bot's profile with the face morph.
  Copy notes is its icon alone below a desktop.
- Summary: what the bot wrote, and the tally.
- How it went: topics as blocks, with each decision, to-do and open question pinned where it was said.
- Decided, To do and Left open, each with its time. A to-do has its owner, or Owner not stated, and Start.
- Beside it: topics, then the transcript. Ask about this meeting sits at the bottom.

### What’s already in the app or plugin

- Record in the app, or upload audio, MP4, WebM or a transcript. An unfinished recording can be sent or discarded.
- Upload, transcribe in five minute parts, write it up. It runs with the app closed, with pushes for ready and failed.
- Summary, decisions, to-dos with owners, open questions and topics, each with its time.
- Ask about a meeting, Start a Code session from a to-do, Copy notes, Delete, search and project filters.
- Every enabled bot’s meetings in one list. Meetings is a Labs switch, off until you turn it on.

### What changes

- The New meeting popup becomes a start box at the bottom with Record, Upload and Ask and the project or meeting chip in the row beside the chosen choice.
- In-progress meetings become cards with a stepper, not rows with a status word.
- Every open to-do from every meeting shows in one list at the top.
- Meeting cards show the topic strip and the tally, so you see what came out without opening them.
- Moments sit on the meeting’s strip where they were said, and Ask sits at the bottom like a chat.

### Where tasks fit

- To do from your meetings is the first piece of the tasks idea: to-dos made from recordings.
- Ticking one off works with plugin 0.154 (`meeting_todo_done`). An older host shows no tick.
- Later, the same list could live in a tasks place, next to the bot’s own to-do list from a chat.

### Motion

- Opening a card is a forward page change: the detail slides in from the right while the board fades, and Back slides it out to the right.
- Back from a meeting uses the backward slide.
- A meeting whose notes are still being read draws skeleton rows where the summary and moments will draw, then fades the notes in. Under reduced motion the rows do not pulse and the notes appear without a fade.

### What this needs, honestly

- Works today: recording, upload, the steps and parts, Try again, notes, topics, moments, ask, Start, copy, delete.
- New in the app: the Record card, stepper cards, one to-do list across meetings, topic strips on cards and pins on the page.
- Plugin 0.154: ticking a to-do off (`meeting_todo_done`) and playing a recording back from any line (`meeting_audio`). The host keeps a recording's audio from 0.154 on; older meetings have none, and an older host shows neither control.
- Needs plugin work: naming who spoke. The host's transcriber doesn't tell voices apart.
- Future: asking across all meetings at once, and to-dos in a tasks place.
