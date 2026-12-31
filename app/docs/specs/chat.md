# Chat, in full

Everything today’s chat does stays: work rows, approvals, questions, queueing and steering, retries, the queue after a restart. What changes is how it reads: what the bot does between its words is one block, open while it works and folded to one line after, and one tap shows every step as it happened: thoughts in their own words, commands with their output, edits as diffs. Anything that needs you docks under your thumb. Each frame is the live prototype at a different moment; the one beside this board starts empty, so you can type and watch a whole reply.

- **Screen:** `ChatScreen` in `src/components/chat-screen.tsx`
- **Stories:** `Redesign/Screens/Chat` in `src/components/redesign-screen-chat.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.


## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the bots it draws and the device it was drawn on where they
matter (no device means a phone). The note under it is what the moment shows.
`scripts/test-redesign-screens.tsx` reads this list, so a story named, tagged or started
unlike its line here fails the tests.

### An ordinary day

- **First open** · `empty` · New in the app
  The bot’s sticker, its greeting and its own empty-chat line, with nothing under them.
- **Loading a chat** · `loading` · New in the app
  While the newest page is read, or a chat this device has no copy of is opened, the log draws a chat-shaped skeleton in place of the rows.
- **Coming back** · `talk` · New in the app
  A long job runs as a sub-agent, shown as a card you can open: it opens the sub-agent’s own transcript, read only. New: a chip on the box counts the files this chat holds.
- **Working** · `working` · New in the app
  The work block stays open while the bot works: its thought, the log it read, and the command still running. A running command shows what it runs but not its output, which the host sends only when it ends.
- **Open the steps** · `steps` · New in the app
  Once the bot writes, its work folds to one line. One tap opens it: the edit as its diff, the command with what it printed. Both come from the transcript Hermes keeps.
- **Files in a reply** · `media` · Works today
  A reply names files with `MEDIA:` tags: a picture as a tile, other files as rows. A tap opens the Previewer on the chat’s files.
- **A reply's symbols** · `copy` · New in the app
  A finished reply ends on Copy, Read it aloud, Make it a thread and how long ago it was written, and your own message under it answers with the same row reversed. Read it aloud is offered where the host speaks: Hermes, or a Gots CLI host whose `/info` lists `speak`. Copy and Read it aloud work today; the thread symbol, the age and your own message's row are new. A fenced code block carries its own Copy code.
- **A diagram** · `diagram` · Works today
  A reply answered with a closed mermaid fence draws the diagram, labelled mermaid, and a tap opens it larger.
- **A routine's answer** · `routine` · New in the app
  A routine's answer reads as the bot's own words under one line: the routine's icon and name, when it ran, and a tap that opens the run.
- **A long command** · `command` · New in the app
  A command many lines long keeps to a set height: its first line, how many more it runs to, and the last 5 lines it printed. One tap opens it whole.
- **The whole command** · `call` · New in the app · phone
  The command opens beside the chat, as a file does, in two parts: Command and Output. Under its title sits the working directory the call was given, or “Ran a command” when Hermes was given none.
- **The whole command** · `call` · New in the app · desktop
  From 1024 px it is a panel at the right edge, with the chat still there to its left.
- **Compacted chat** · `compacted` · Works today
  Hermes compacted the conversation: reaching the top of the log reads the archived turns back into the thread on their own, a small loader above the rows while they come, and a Compaction divider marks where the context split.
- **Scrolled away** · `scrolledup` · New in the app
  The chat has moved on while you read older messages: a round Scroll to end button floats over the box, and a tap returns you to the newest message.

### When Hermes needs you, or you need Hermes

- **Asking for an OK** · `approval` · Works today
  Drawn in the composer’s place, as today. The command is always in sight, with the plain sentence as its description. When Hermes sends them, why it asked, which machine runs the command and what it can reach sit one tap away behind `Why this?` in a sheet; what a connector call will do and an unreachable machine stay on the card. An older host draws the same card with no sheet row.
- **Asking a question** · `question` · Works today
  Today’s question card: choices, ticks for several, a page per question, and an answer in your own words.
- **Answered question** · `asked` · New in the app
  A clarify call is answered: its card shows the question, every choice, the pick and any own words.
- **Question between work rows** · `askedwork` · New in the app
  The receipt card stands where its call was: the work before it stays above, and the work the answer set off draws below in its own block.
- **Watching it browse** · `browsing` · New in the app
  While the bot works in a tab of your Chrome, the page shows live under its work row in a small browser frame: Live and the page's name and site above it, Take over and Full screen below. Take over holds the tab and opens it full screen; once it is yours the frame says You and offers Hand back. A tap on the page opens it full screen too. Once the work is over the tag says Done for four seconds, then the picture folds up into the work row. A chat opened after the work was over shows nothing there.
- **Watching it use the phone** · `phoning` · New in the app
  While the bot works on its phone, the screen shows live under its work row in the same frame as a tab, showing the part of the screen around where it last touched, with a hollow, glowing cursor in the bot’s colour on that spot: Live and Phone above it, Take over and Full screen below. Take over holds the phone and opens it full screen; once it is yours the frame says You and offers Hand back. A tap on the screen opens it full screen too. Once the work is over the tag says Done for four seconds, then the picture folds up into the work row. A chat opened after the work was over shows nothing there.
- **Stuck in Chrome** · `stuck` · New in the app
  The bot meets something only you can do in a tab of your Chrome, such as a sign-in. Its card says what, and Open tab goes to that tab; your devices are told as for a question. Once the chat moves on the card stays, without its button.
- **Talking while it works** · `busytype` · Works today
  Next goes to the host’s queue; Right now is today’s steer. Both exist; the choice on the box edge is new layout only.
- **The + button** · `plus` · Works today
  Camera, photos and files, then skills (/) and pointing at a session or a bot (@). On a phone it rises from the bottom edge; on a tablet or desktop it stands beside the + button. In the full writer (or on a board at 768 px and wider), with Developer's Model selector switch on, the model pill stands in the controls row beside + in the effort meter's place; off, no pill shows and the effort meter stays in the full writer.

### When things go wrong, and the bigger picture

- **Didn’t send** · `failed` · Works today
  The message stays marked “Not sent”, with Try again under it, as today.
- **A failed turn** · `failedturn` · New in the app
  A classified provider failure draws a short reason and hint — “Rate limited by the provider — retryable, resets in 12 min, after 2 attempts” — with the host’s words underneath. A failed turn ends on a reply’s own row: Copy, Read it aloud (where the host speaks), Try again as a play symbol where Make it a thread would stand, and how long ago it failed. There is no big Try again button.
- **What this chat runs on** · `usage` · Needs plugin work
  The ring beside +, opened: how full the chat is and every limit of the account it runs on.
- **Running low** · `low` · Needs plugin work
  Claude’s session has 12% left. A note on the box’s edge says so and when it runs out, and can be dismissed.
- **On its fallback** · `switched` · Needs plugin work
  Hermes has a fallback model set, so when Claude ran out the chat carried on with it, on OpenRouter. A line in the log marks where, and the note says until when.
- **Out, with no fallback** · `spent` · Needs plugin work
  No fallback model is set, so the turn failed on the limit. The note says when Claude is back.
- **A provider with no usage** · `silent` · Works today
  The provider reports no limits, so the ring is blank and fills with this chat’s context; its card holds the context alone.
- **Effort** · `thinking` · New in the app
  The effort meter, opened: a horizontal slider through a signal of bars, calm at Faster and restless at Deeper, with the level’s name on top.
- **Bot offline** · `offline` · Works today
  Grey face and “Hermes is offline”, or “You’re offline” for your phone. The app keeps no queue for an offline host, so a send fails with Try again.
- **The super agent** · `super` · Future
  No super agent exists yet. Asking another bot does: an @mention makes the bot call agent_ask, and the answer comes back here, named.

## Rules

The board's own measures and rules for this screen, as the canvas wrote them.

### Sizes

- Chat column: 16 px from each side, bot text 16 px on 1.6 lines, your bubbles at most 290 px wide on a phone and 448 px (two thirds of the column) wider, with 22 px corners.
- Composer: one shared shell across the app (chat, a code session, Threads, Code, Research, Meetings, Shelf, Canvas and the ask boxes), 16 px from the sides of the app's 704 px column — a tablet held upright, which draws the phone's layout, keeps the box in that column rather than at the screen's edges — 8 px above the Places dock, growing with the words to eight lines and then scrolling. Main chat, a side chat and a code session always draw the full box at every width; only a place's main screen rests it as one row on a phone (DESIGN.md): + where the full box has one, the words, and the full box's end control, each press carried into the full box on the place's start page. Boxes with leading controls (`+`, effort meter, crosshair) are two rows, 90 px tall to start — the words full width on the top row and the controls under them (`+ then the effort meter, then the mic beside Send or Stop`); boxes with only a trailing action button start on one 52 px row and grow to two rows as soon as the words become multiline. On a keyboard Enter sends and Shift+Enter starts a line; on a touch screen Enter starts a line. On a phone the box and the Places dock float over the chat with a fade. The files a message carries — what was staged and what the message quotes — stand inside the box on its own top edge, above the words, as chips raised on its muted fill (a `background` pill at 36 px, holding the file's icon, its name cut to one line, and a 44 px press that takes it out); they wrap as more arrive and the box grows with them. In the full composer, how hard the bot thinks is the effort meter inside the box beside +, 44 px: seven bars that climb with the level and its word, the bot's own — read off its `agent.reasoning_effort`, and Medium where the host sets none — until this chat picks one. A tap opens a horizontal slider through a signal of bars: a sheet on a phone and a 264 px popup over the button on a wider screen, with the head reading “Effort High”, Reset back to the bot's own while another is picked, and a dot for each level with the bot's own one ringed. Seven bars, Home, End and arrow keys move it, the thumb settles on the nearest stop, and the level is taken as it is reached while the card stays open to compare. No level is described. The pick belongs to that chat or code session, a code session keeps its own, and a start box's pick starts the chat it opens and stays there. The meter is drawn only where the host reads a run's options. The send button is 44 px and stands in the controls' row from the start, muted until there is something to send and the bot's colour once there is, so the control a message goes by never appears from nowhere; it becomes Stop when the box is empty and the bot is working. The full writer's effort meter stands on the controls' row from the start, and it sits against +, pulled in by 6 px so its own inset is most of what a reader sees between them. With Developer's Model selector switch on, the model pill stands in the controls' row beside + where the effort meter otherwise stands: 44 px, wearing the model provider's mark at its start, the model name and the chevron, with no BenchLM score — the name trims from the start by whole slash segments when the row is narrow, so `litellm/anthropic/claude-sonnet-5.5` shows `anthropic/claude-sonnet-5.5` on the first trim and `claude-sonnet-5.5` on the second, leaving an ellipsis only for a single segment that still does not fit — and a tap opens the model chooser in a bottom sheet on a phone and a centred card on a wider screen. In that chooser the model rows show no BenchLM scores either, and an Effort row at the top names the level in effect and opens the eight effort levels; picking a level there belongs to that chat, and the effort meter stands beside + only while the switch is off. A pick belongs to that chat; the bot's own row names the bot's model and clears the chat's pick to the empty marker. A full start box — the Threads and Code boards at 768 px and wider, and the blank new-thread or New code session writer at every width — draws the same pill, and its pick starts the chat it opens on that model. Off, no composer draws the pill, a stored pick sends no model, and the effort meter stays in the full writer. Everything you tap is at least 44 px.
- A copied image or file pasted into the composer field stages as a chip like a pick from +, under the same caps and refusal sentences, and sends nothing until Send. Pasting text stays the field's own paste.
- Skills and mentions the composer detects for `/` and `@` wear the bot's accent (`--hub-fg`) in the field's words, so a matched name stands apart from normal text while the `/` and `@` menu rows stay plain. Once sent, your bubble lights the same words the same way: a `/skill` the bot runs (its skills read once and shared with the menu, and only when a message in the thread holds a `/` word) and an `@` name the message mentioned; code, links and words that match nothing stay plain.
- The `/` and `@` menu hangs 8 px above the composer box, in front of the edge note and anything else above the box. Its rows scroll inside a clipped rounded frame, so the scrollbar stays inside the corners.
- The `/` and `@` menu opens on the word the caret is in, so a skill earlier in the message opens it as well as the word being typed at the end. On a keyboard the words field keeps focus while it is open: Up and Down walk its rows and wrap at either end, the lit row wears the press fill and is scrolled into view, Tab or Enter puts it in the message (replacing the whole word, the caret landing after the space that follows it), and Escape closes the menu until the next edit. Its first row is lit whenever its rows change; a press on a row picks it without taking focus from the words. The menu follows the caret without an edit too: moved within the word it stays, put back into an earlier skill it opens, and moved off the word it closes (after Escape it waits for the next edit). Backspace just past a picked skill and its space steps the caret back onto the skill instead of gluing the next word to it, and the menu opens again with every skill, that one first and lit.
- Mic: in the full composer a tap puts the voice bar in the box's place inside the same box, which keeps its corners, its files and its two rows, so nothing jumps: the level and the time on the top row, Cancel on the left of the row under it and Stop and Send on its right; Stop puts the words in at the caret the take started from and returns focus there, and Send sends them. The mic stays beside Send or Stop even when the box holds words. Hold the mic to talk until you let go; slide off it first to drop the take. A mic the host can't hear is greyed, and a press says why in a note on the box's edge, in the host's own words rather than a toast over the thread: the note goes when the host can hear again, and after eight seconds either way.
- With Local Transcription on in Settings, a local take swaps the box for the Dictation Dune panel instead: the panel fills the composer box's width and opens from the composer's two-row box to a box that grows to hold the glyph mound behind a transcript of four whole lines above the controls — the mound rises a text line shorter so its peak keeps clear of the last line, the scrolling transcript never cuts a line at its top, and no word sits under the 44 px controls; the glyph mound glows and the grains that fly out of it wear the bot's colour (`--hub`) over letters in a tinted foreground shade rather than pure black, and each recognised word — every word of a phrase that arrives at once from a slow local piece included — lands in the normal text colour, sharpening from a blur into text. A local piece ends at the 20 s window or after a short pause, so words stream while you talk. Cancel, Stop and Send stay the same 44 px controls, and the top-right corner shows the elapsed time while listening; once the take finishes, the time hides and one small word takes its place: “Writing” while the phone writes the take down, or “Tidying” while the Smart cleanup model is cleaning it (only when Smart is chosen, ready and its developer switch is on). Stop and Send wait during both. A failed take falls back to the voice bar's sentence and Retry. `prefers-reduced-motion` holds the mound still and snaps the growth.
- A host that offers genuine live cloud transcription for its selected provider (OpenAI, xAI or ElevenLabs on a capable Hermes) uses the same Dune, labelled “Live transcription” while listening. The current recording host’s selected provider and advertised capability determine the very first recording frame, before microphone permission or remote session acknowledgement; no upload bar flashes first. The words are the provider's revisable partials, not a local model: a partial that rewrites a word it already drew — a name recased, a full stop added — keeps that word where it is, so a word that has flown in never flies in again, and a word that lands on a place the provider had emptied sharpens where it stands in a fifth of a second instead of flying out of the mound a second time. Audio streams to the host and provider while speaking, so Cancel stops further audio but cannot retract what the provider already heard. The Stop and Send actions wait for the real final, then the host's normal cleanup and History record; while that wait runs the corner reads “Tidying” and the streamed words stay. The original recording stays on the device until success; an unavailable or failed live session drops back to the upload bar and uses the retained recording once, without changing provider. Older hosts and batch-only providers keep the upload bar. A stopped or cancelled take cannot keep the microphone or resurrect a host take when its first piece arrives late.
- The + menu: beside its + button on a tablet or desktop, a 380 px card closed by Escape or a press away, wide enough that the Skills and commands and Point at a thread or a bot subtitles stay on one line; from the bottom edge as a sheet on a phone. It has no Start a code session row: a new thread is made a code session from Code's blank New code session page, which the menu's New code session opens.
- Work block: folded, an unboxed 48 px line with the last step’s mark in the step rail’s 28 px column, its title and subtitle 12 px after it in line with the step text. Open, steps hang on a 2 px rail, 14 px apart, each with a 28 px mark holding a 16 px icon, as icons are elsewhere in the app.
- An edit's diff stops at a set height and scrolls inside, with no Show all. Long lines wrap; nothing scrolls sideways.
- A command's card keeps a set height however long the command or its output: “$” and the command's first line in bold, “+N lines” for the rest of it, then its last 5 lines of output in plain weight, each cut to one line, with how many came before. Nothing scrolls inside it.
- One tap opens the whole command beside the chat, in the Previewer's frame: a sheet on a phone, a 460 px panel from 1024 px. Its title is Terminal, with the working directory under it in mono, cut from the start when long; then Command and Output. Each part's heading counts its lines when there's more than one (“Command · 3 lines”, “Output · 30 lines”). The command is bold on the terminal's dark, and on a phone stops at 6 lines with Show all; the output is plain, each line numbered, and its exit code sits beside Output when it failed. A step keeps at most the last 400 lines of output: then the heading reads “Output · last 400 lines” and the lines aren't numbered, since the numbers would start mid-way. Opening a command closes a file open in the Previewer, and opening a file closes the command: one sheet at a time. Long lines wrap; nothing scrolls sideways. A result the live stream cut short says so under Output (“The rest shows when the reply ends.”); the block’s closed steps do not show it, and only the opened command (the panel, or the card expanded in place) does.
- Docked cards: 12 px from the sides, 24 px corners, 48 px buttons, with the main choice twice as wide as Don’t allow.
- The header floats over the top with its fade: back, the bot's coin with the title, and the thread's menu as three pieces; the chat starts below it. On wider screens the main chat has only the coin, centered. When its title or line changes, the pill glides from its old width to its new width over 200 ms on the standard curve instead of snapping; reduced motion snaps it.
- On a tablet or desktop a side thread with steps, changes or sub-agents has them beside it, in a coding session's work panel: the chat keeps its 672 px column where there is room and the panel takes the width past it, up to 560 px. The to-do pill then leaves the box, and the panel slides in from the right. New in the app: all three are read today; a phone keeps the pill. Threads' Work beside it moment draws it.

### The empty start

- An empty chat greets from the body: the bot's coin at 96 px, a greeting for the reader's own time of day and one line under it, and nothing under the line. No suggestions are offered.
- The greeting comes from a few variations for each part of the reader's own day — morning, afternoon, evening and late night, where night never says good night and asks whether they're a night owl instead — picked by a hash of the local date so it turns over day to day and holds still while the page is open.
- A blank new thread page draws that same start, with only a Back button at the top left and no title or menu header. It is what the Threads list’s box opens when clicked or focused, and its words field takes focus on arrival. The first send flies the coin into the thread header it creates (`morphCoin`), and from then on the header stands.
- A new code session's start draws the same coin and greeting, with the selected project's repositories under the line as pills sorted A to Z by name, each pill as wide as its name stacked in a simple centred vertical list, one to a line, and a tap switches one on or off: a chosen row is a muted pill wearing the repository mark and a row switched off takes the dashed outline. Pills keep a 44 px press height with 16 px sides, an 8 px mark gap and 8 px between pills. With every one off Send says “Select a repository to start a session.” and starts nothing. The screen remembers the last project selected for the bot and each project's last chosen repositories on this device, so switching projects keeps each one's choice and reopening restores the last project and its pills.

### Loading a chat

- A chat opens on its newest page and reads older pages in on its own until it reaches the top.
- While the newest page is read, or a chat this device has no copy of is opened, the log draws a chat-shaped skeleton in place of the rows: your bubbles on the right and the bot’s reply lines on the left, with no empty-chat greeting and no sentence.
- A chat opens whole: the page change waits, at most 300 ms, for the chat to draw what this device holds, so it never slides in blank and fills in after; only a chat the device has no copy of, on a slow host, lands on its skeleton. What the host's first read changes is put in place without motion: a work row it finds finished is folded, not folding.
- A small centred loader sits above the rows while older pages load.
- A reader partway up keeps the row they were on when older pages land above them, even as the composer grows: the thread's place is measured from its own end, never from the scroller's height the composer's padding sits in, so typing in the box never moves the thread.
- A compacted chat reads the rows the compaction archived once the top of the log is in view, from the host's display order, and puts them back in the thread, once. Nothing asks for a press: the same small loader as older pages shows meanwhile, and only a read that failed offers _Couldn’t load earlier messages. Try again_.
- What this device drew before a compaction stays on screen when it lands: its own rows stand above the summary at once, a message the host wrote again is drawn once, and the host's archive takes their place behind them without the reader's place moving. An undo keeps nothing: where the read can't rule one out for the newest of those turns, they wait for the host's archive, which is read at once.
- The host's compaction draws a Compaction divider between the messages either side of it. A bot's Main draws none: it is one long chat by design, so the split is the host's business.

### Scrolling

- A chat follows new content while you sit at its end and stays where you are while scrolled away. Sending your own message brings the chat to it.
- Scrolled away so more than 25% of the visible chat sits below the end, a 24 px round Scroll to end button floats centred above the box with a 44 px hit area; a tap returns the chat to its end and hides the button.

### A reply, start to finish

- Send, and a thinking orb appears under your message with one of the app’s rotating words (Untangling, Weighing…). The orb’s look follows what the bot is doing: reasoning while it thinks, a spinning ring for a command or tool call, a lens for a file, search or skill lookup, a beacon for a web search, a background sphere for a sub-agent (spiralled for several), a rewind for a retry and a comet when the host counts work this page has not joined.
- Everything the bot does between its words is one work block: its thinking and its calls together. Words, a sub-agent card or your steer end the block.
- While it works the block is open, showing its last 4 steps with the earlier ones a tap above; its title names the one call it is on now in the continuous (“Running a command”, “Reading rotate.py”), never a list of what happened or past tense, and its subtitle names the call at work (“Running a command”), even where another call in the batch finished after it. When words come or the reply ends, it folds to one line: “Worked for 48s” when every call was timed (else what it did, “Ran 2 commands”), then “6 steps · 1 failed” and the lines its edits added and removed. Its steps collapse into the header over the leave time and unfold over the arrive time, fading as they go; reduced motion snaps them. Your own tap to open or close it wins. A run whose stream the host no longer keeps still works: the block stays open and the orb keeps turning, because the host's own answer says the run goes, and the app asks for that run's stream once rather than on every poll.
- Open, each step shows what it did, with its own mark on the rail. A thought is a brain and violet italics, three lines then More. A command is a dark terminal mark and a dark card: “$” and its first line, the end of its output and, when it failed, its exit code. An edit is a green pen mark and a card with its file, its +/− and its diff, numbered by the hunk’s line numbers. Every Hermes file edit draws this way: a patch (a V4A one shows each file it touched), a written file, and a skill’s edits, one at a time or in a batch, worked out from what the call was given since the skill tool returns no diff. Reads and searches have round muted marks, and in a row they fold into one step that lists them. Any other call is one line: what it did in bold, then what it did it on. A skill the bot read is one line too, the skill's name a link that opens its text. Every mark sits in the middle of its step. The step at work pulses, and its mark is the only sign it is still running: its card draws no second loader, no spinner beside the command or edit.
- A failed step turns red, and the block’s tick becomes a red cross. An output Hermes trimmed to save room says so. A result the live stream cut short stays unworded until its command is opened whole; only that expanded view says the rest shows when the reply ends.
- Words stream in with a caret. The face in the header turns its ring the whole time, so you see it’s working from any place.
- When the host still works a run but can no longer stream it (Hermes lets the stream go about five minutes after nobody watches), the chat reads the run every 10 seconds instead: finished messages and steps, and any question or command to allow, show within that time. The box still offers Stop, and words sent meanwhile wait in the queue.
- Every finished prose block of a reply ends on Copy and Read it aloud, muted under the words with a 44 px tap area: Copy writes the block’s markdown and shows a check for a moment; Read it aloud shows a spinner while the host speaks, then a square that stops it, and reading another block stops the first. A block longer than the 4,000 characters a host speaks at once is read in pieces, split at a paragraph, sentence or word end, and one stop ends them all. A block that is only a fenced block of code offers neither because the fenced block carries its own Copy code. A streaming reply offers none.
- Read it aloud is offered where the host speaks: Hermes, which advertises no feature for speech, or a Gots CLI host whose `/info` lists the `speak` feature. A Gots CLI host without `speak`, such as an older host whose route is missing, keeps Read it aloud off a reply's row and your own message's row; a CLI host with `speak` but no voice tool still offers Read it aloud and refuses the press with `no_voice`. A call, which speaks every reply, needs the host's `continuous_talk` feature as well, which a Gots CLI host does not advertise. The rule reads the runtime and the feature together so an older CLI host never shows a button whose route is missing.
- The block a reply ends on also carries Make it a thread, a layer symbol that opens a new thread quoting the message’s own words (every block of it, with its `MEDIA:` tags out), and the age at the row’s end: `now`, `5m ago`, `3h ago`, `20d ago`, read again every minute a chat stays open. A reply whose words are all one fenced block still gets that row, with the thread symbol and the age alone.
- A fenced code block is the dark block with its language above the source and Copy code beside it; the label says code when the fence names none.
- A closed mermaid fence draws its diagram where the fence stood, in that same block's frame: its label reads mermaid, its Copy code control copies the source, and the source itself stands in the drawing's place until the drawing lands, so nothing is empty and nothing flashes. The drawing is laid on the page's own card, since mermaid is drawn in the app's colours and the dark block's plate would leave it no edges to read in the dark. A tap on the drawing opens it in the Previewer — the sheet on a phone, the panel from 1024 px, headed Diagram over mermaid — where it is drawn whole in the box a picture zooms in, so a double tap, two fingers or Ctrl and scroll do to a diagram what they do to a photo. A fence that is still streaming, indented, set inside a list item or inside another fence is the code it is, and one mermaid cannot draw keeps its source with one quiet line under it — mermaid's own words where it refused the source, the app's sentence otherwise. Your own bubble draws a diagram the same way, since one renderer draws both.
- Your own message is drawn as the markdown you typed, in its bubble: its emphasis, lists, code spans and quotes arrive as what they say, and a line you typed is a line. A code span is a chip on the page's colour, since the bubble already wears the muted one.
- Under it sits the reply’s row reversed — the age first, then Read it aloud and Copy, at the bubble’s right edge with the same 10 px inset and 44 px taps — and no thread symbol: a thread starts from a reply, never from your words. A queued or unsent message draws neither row: its own line says where it stands.
- Steps name calls as today (“Ran a command”, “Read app.log”), except a to-do call (`todo_list`, `todo`), which draws no step of its own: its list is in the work panel (and the phone’s to-do pill), not the chat. Diffs, commands and their output come from the transcript, so a finished reply shows them all. Output while a command runs, and the whole diff before the reply ends, need plugin work: the host sends a call’s result only when it ends, cut at 500 characters while the reply streams.
- A big job runs as a sub-agent: a card here whose subtitle reads `provider/model - Running|Idle|Done|Failed`, its own transcript behind it (read only, New in the app), and a count on the status line.
- A reply names a file with `MEDIA:<path>`; the file draws in the reply and opens in the Previewer on the chat's files.
- A routine's answer reads as the bot's own words, not your bubble. Above the words sits its line: the calendar-clock icon, the routine's name, its when (7:00 today, Mon 7:00 this week, 3 Dec, 7:00 older) and an arrow. The line is a 32 px pill pulled 10 px left so the icon lines up with the text column, with a 44 px tap height and a 2 px gap to the words. The name cuts with an ellipsis; the time and arrow never cut. A tap or Enter opens that run; with no run id it opens the routine's own page, and with neither a run nor a routine the line has no arrow and takes no press. Its accessible name is “Morning brief, routine run at 7:00. Open run”. Copy and other message actions act on the words alone.

### Talking while it works

- With an empty box, the send button turns into Stop. Stopped work keeps what it did and says how far it got.
- Start typing and the choice shows: Next (default, today’s queue) or Right now (today’s /steer). The Steer by default setting flips the default.
- Queued messages wait as outlined bubbles marked “Next up”, with Send now and Remove, and go one by one.
- A message with a photo can’t go right now (a steer carries text only), so the choice hides Right now when one is attached.
- On a keyboard, Esc with an empty box stops; with words in the box, two Escapes within 0.8 s clear them, and the first stops nothing. An open `/` or `@` menu takes the first Escape. Enter follows the app’s Enter sends setting.

### A simple chat's steps

- A simple chat — Main and its side threads — keeps its steps out of the stream. Each finished reply is prose; a tap anywhere on its words reveals one pill, “Worked for 3s - 5 steps”, under the reply's own row, and nothing else. A tap anywhere outside that reply and its pill puts it back to normal, so one reply at a time shows its pill; scrolling leaves it. A tap on Copy, Read it aloud, Make it a thread or a link does only what it says, and the keyboard reaches the pill through a “Show how it worked” button that appears on focus.
- A compact pill under the bot's coin is always drawn, on every phone destination home and on the main chat at wider widths, except while Roster is open: then it folds up and fades away under the coin so Roster hangs 12 px under the face, and it returns when Roster closes. While the bot works it names the one call it is on now in the continuous (“Running a command”, “Reading rotate.py”), or, with no call under way, “Thinking…”, “Writing…”, or “Working…” (a helper still going, a run just joined), tucks behind the coin's circular badge with the badge's bottom clear of the pill's capital letters, carries no spinner of its own — the face's outer ring turning is the loader — and a tap opens the live activity, from any place the pill is drawn; until the turn has a step to show it takes no press and carries no chevron. When the bot is not working the pill shows the bot's name as a plain label: no chevron, no press and no activity sheet.
- The pill opens the activity: the sheet on a phone, a panel beside the chat from 1024 px, the way a code session’s Work panel sits (300 px on a tablet, 340 px on a desktop, and up to 560 px when the pane has room past the chat’s 672 px column). The phone sheet's header names the stretch, “Worked for 3s - 5 steps”, and its body is the steps alone, with no duplicate row and no second close button; the panel beside the chat heads itself “Worked for 3s” with “5 steps” under it. Every step shows underneath as the stream draws it — the timeline without the row that folds it. Once open it stays until you close it or leave the chat: it moves on to the bot's next steps, and keeps the last ones while the bot writes and after it stops.
- A reply still being written is not wrapped, and a code session is never calm: its work block, diffs and Work panel stay in the stream.

### A side thread from Main

- `/thread <prompt>` in Main’s box starts a chat of its own, off screen, and sends the prompt there. Nothing navigates: Main keeps the conversation.
- A card lands under the message, at the log’s foot: the thread’s name in one line, and under it “Running in a side thread · Tap to open”, “Ready in side thread · Tap to open”, or “Couldn’t start it · Open to try again”. The card is not tappable until the chat has an id.
- A tap opens that thread as a page over Main, and its Back reads “Back to Main chat” and comes back here, rather than to Threads.
- `/thread` with nothing after it asks what the thread is about and sends nothing.
- The card lives in Main while it stays open; after a reload the thread is in the sidebar and Threads. A thread opened from Threads or another page goes Back to that page; a sidebar thread goes on top of the page it was opened on and goes Back to it. In a side thread, `/thread` is not a command: its words go to the bot.

### When it needs you

- Approvals and questions dock in the composer’s place, so the answer is under your thumb. The chat keeps a blue line pointing down.
- The face’s outer ring turns blue. Every bot’s waits come from the host’s live runs, so other faces can count them (Detail 1).
- Approvals keep today’s four answers: Allow once, Allow in this chat, Always allow, and Don’t allow. The plain sentence comes first; the command is one tap away.
- Questions page through “1 of 2”, tick for several, and always offer “Answer in my own words”. A choice that needs more room wraps onto more lines and its row grows, while a one-line choice stays 48 px tall.
- Approvals keep one quiet line after they are answered (“You allowed it once”, “You didn’t allow it”), and a timeout says “No longer waiting”.
- An answered clarify call draws a Receipt card where its call stood in the work, instead of a quiet line or your own words as a separate bubble. The calls before it and its own step stay in the work row above, and work the answer sets off draws in a new work row below. A clarify call still waiting draws no card and does not end the block. The card records it without controls: the bot’s coin and name asked, the question, every offered choice as a chip, picked ones filled with a check and the rest outlined, a recommended star where the call’s arguments mark one. Own words show as a quote block, then “Instead of” and every choice as a dimmed chip; any real picks stay filled. Skipped shows a “Skipped” tag, a timeout and unanswered show “No answer”, and a single such card sits at opacity 85. A question whose wait ran out can still be answered: its choices take a press and show the pick filled, “Answer in my own words” opens a field, and Send stays dead until there is an answer; Send puts one message in the chat — the question, then your picks, then your words if you typed any — since the call that asked it has gone, and the card then reads as answered for this view: the pick filled, the words quoted, its “No answer” tag and its dimming gone. Opening the chat again draws the host’s own record of the call, which has no answer, so the form comes back there. A card with nothing to send from is the record alone.
- A call with several questions is one card: “N questions” on the right, each question numbered “1 of 2” above it and divided by a 1px border line, with a skipped or unanswered question’s tag above its number. Any choice over 28 characters switches that question to a list of rows, each with an empty ring or filled check-circle, text that wraps, and a soft tint on the picked row. More than four choices show every pick and the recommendation, then the first others until three show in Hermes’s order; the rest fold into “+N more” and tap open in place with “Show fewer”, for the session only. Nothing wraps button text, and chips carry a screen-reader picked word.

### When things go wrong

- A message that didn’t send stays put, marked “Not sent”, with Try again. A failed run shows the host’s own reason: a classified provider failure draws a short reason with its hint (retryable, limit reset, attempts) and the host’s words underneath; a class the app doesn’t know, or an older host with none, shows the host’s words alone.
- Offline host: grey face and “Hermes is offline”, or “You’re offline” for your phone. Sends fail rather than wait, because nothing holds them.
- After a server restart, today’s paused queue becomes the same edge note, with one button to let go of the lost message.
- The usage limit notice sits on that edge too, so warnings always come from the same place.
- Read-only, resolved and archived sessions belong to threads, so they come in Detail 3.

### Usage in a chat

- The controls read +, the usage ring, then the effort meter.
- The ring is 44 px: the mark of the provider the chat runs on, ringed by what is left of its account. It is grey with room, amber at 20% or less, and red when out.
- The ring is always there. Where the provider reports no usage it has no mark, and fills with how much of this chat’s context is used. Until the account’s first answer it is an empty ring, and a refresh that fails leaves the last reading standing.
- A tap opens the card: a sheet on a phone, a 380 px card over the ring on a wider screen. It holds this chat’s context with its model, and the account’s limits, where it reports any, as Usage draws them. A Fallback line shows only where the bot has a fallback model set. Nothing in it is a control: a fallback is set in the bot’s settings, and every account is in Usage, from the sidebar. It takes the place of today’s usage sheet.
- The note on the edge shows only when the account is low or out, never for an account merely on course to run out later in the week. It can be dismissed, and stays away until it would say something new.
- Being offline and the Next or Right now choice take the edge first; the note takes it ahead of the made-files chip.
- The log keeps one quiet line where the bot switches to its fallback model, and back, so a change in its answers has its reason beside it.
- Whether the account is out is the host’s answer, as in [usage.md](usage.md). ADR 0007’s rule that credits in hand keep the note quiet stands.
- Needs plugin work: telling a chat that Hermes moved to a fallback, and back, as it happens. The context figures and one provider’s limits are read today.

### The effort meter

- Stands in the thinking chip’s place across the app: the chat composer, the start boxes and boards, and the model picker’s Effort row. The chip’s “No thinking” is “None” here.
- The button is seven bars that climb with the level, and its word. None lights no bars.
- It opens a horizontal slider through a signal of bars: a sheet on a phone, and on a wider screen a 264 px popup over the button, which closes on Escape, a press away or its own button. Pressing + or the usage ring puts that popup in its place. Bars before the thumb are lit and move, taller and faster the deeper the level; the rest are dots. The thumb is a slim pill that follows the finger, holds a little at each stop, and settles on the nearest on release. A press anywhere moves it there. Arrow keys, Home and End work too.
- Lit bars are the bot’s own colour, stronger toward Deeper, and the level’s name wears its ink. Dots, and the thumb, are the page’s ink.
- The sheet has 46 bars in a 64 px signal and a 14 by 58 px thumb. The popup has 34 in 36 px, and a 10 by 36 px thumb.
- The head reads “Effort High”, with Reset back to the bot’s own while another is picked. Under the track is a dot for each level, the bot’s own one ringed. No level is described, and no waiting time is given.
- The level is taken as it is reached, and the card stays open to compare.
- The bars stir while the level changes and hold still within a second, so nothing moves at rest. The thumb settles in 200 ms, slowing, with no bounce. Under reduced motion both simply change.
- Each level reached ticks and plays `step`.
- Adapted from Effort Slider by Emirhan Albayrak (MIT), without its animation library.

### Many bots, and screen readers

- Future super agent: every reply would carry a 20 px sticker and its bot’s name. It needs new plugin work.
- Hand-offs today: agent_ask gets a one-off answer from another bot. That bot keeps no chat of it, so nothing appears in its own list.
- The chat is a polite live log, the mood line a status, and each docked card a group named by its question.
- Reduced motion stops the spinner, the orb's motion and the caret; nothing depends on movement to make sense.
