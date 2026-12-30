# The Previewer, a file beside the chat

Tap a file and it opens beside what you were doing: a panel on the right from a tablet up, a sheet
that leaves the top of the screen showing on a phone. A coding session's work pane swaps to the
Previewer at its own width, and closing it brings the work list back. A picture draws the chat's or
the folder's other files as a simple horizontal gallery of fixed tiles under it, with where, shape
and size under its name. The quote button in the header, marked with an @, puts the file in the
chat's box as an attachment, and closes the sheet on a phone; its download button saves the open
file to the device under its own name, through Android's own save picker in the app. Notes open on
Read, and Write edits the markdown where
the host can save it. A command from a reply's work opens in the same frame, whole (see
[chat.md](chat.md)).

- **Screen:** `PreviewerScreen` in `src/components/previewer-screen.tsx`
- **Stories:** `Redesign/Screens/Previewer` in `src/components/redesign-screen-previewer.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the device it was drawn on (no device means a phone). The note
under it is what the moment shows. `scripts/test-redesign-screens.tsx` reads this list, so a story
named, tagged or started unlike its line here fails the tests.

### Pictures

- **A picture** · `image` · New in the app · phone
  The picture fills the sheet, with the chat's other files as a simple horizontal gallery of fixed
  tiles under it, starting on the open one. Pinch or double tap zooms, and a zoomed picture drags.
  Tap one to open it here.
- **A picture** · `image` · New in the app · desktop
  The same, in a wider panel beside the chat, which stays as it was. Ctrl and scroll, or a trackpad
  pinch, zooms at the pointer; a plain scroll scrolls the panel.

### Notes

- **A note** · `note` · New in the app · phone
  Read draws the markdown as a reply is drawn.
- **A note** · `note` · New in the app · tablet
  The same, in the panel; the quote button sits in its header.
- **Change a note** · `write` · Needs plugin work · phone
  Write shows the markdown, wrapped, since nothing on a phone scrolls sideways. Save and Undo count
  the lines changed.
- **Change a note** · `write` · Needs plugin work · desktop
  The panel widens, with line numbers and a live preview beside the markdown. Long lines scroll.
- **Soul, User and Memory** · `soul` · Works today · phone
  A bot's own files open on Write. Save keeps them on the host; Delete file starts one again.
- **Leave without saving** · `discard` · New in the app · phone
  Closing with changes asks “Discard changes?” first.

### Other files

- **A page** · `page` · Works today · phone
  A page the bot made runs locked down in the panel, as it does today.
- **Any other file** · `file` · Works today · phone
  A file the app can’t draw says so, and the header offers Download.
- **Couldn’t open it** · `failed` · Works today · phone
  The host's own sentence, and Try again.
- **While it opens** · `loading` · Works today · phone
  A file while the host read is pending: skeleton rows in place of the picture or words, then the file fades in.

## Rules

The board's own measures and rules for this screen.

### Sizes

- Panel: 460 px from the right edge from a tablet up. A picture widens it to 720 px, at most 56% of
  the screen; writing on a desktop widens it to 880 px, at most 72% of the screen. In a coding
  session's work pane it fills the pane instead, so the work list and the Previewer are always the
  same width.
- Phone sheet: leaves 4.5rem of the screen showing at the top, with a handle and 28 px corners. Its
  header leaves out the Close cross, since the scrim, Escape and back dismiss it, making room for
  Quote in chat and Download. Pulling down on the header or handle dismisses it; a drag in the
  body scrolls or pans the file and never moves the sheet.
- Header: the file's icon, its name and one line under it: where, shape and size joined with “ - ”
  each where it is known (or “Edited · not saved”), then Quote in chat where the screen can take the
  file, Download where the file can be saved, and, on a panel, Close, each 44 px.
- Buttons: 44 px, one line each.
- Picture: fills the room above its gallery, at least half the screen's height, drawn whole. The
  gallery lists the files in the chat or folder as 112 px tiles in one horizontally snap-scrolling
  row (`snap-start`, `snap-always`), with no heading, always drawn whatever the file count, and
  starts scrolled to the opened file.

### Motion

- A note's Read and Write tabs slide the old body 64px out in their direction while fading it out, then slide the new body in from the opposite side while fading it in, clipped to the body's box so the two never ghost. The gallery tiles switch the file at once, so a picture never fades through the panel behind it. Under reduced motion the slide is dropped and the fade stays brief.
- A file while the host read is pending draws skeleton rows, then fades the file in. Under reduced motion the rows do not pulse and the file appears without a fade.

### Where it opens

- Chat: a file chip in your message, or a file a reply named with a `MEDIA:` tag. The gallery shows the files in this chat.
- Chat: a command in a reply's work opens whole in the same frame, titled Terminal, with Command and Output (see [chat.md](chat.md)). Only one of the two shows at a time: opening a command closes a file, and opening a file closes the command.
- Projects: Made lately and All files. The gallery shows the files in that piece of work.
- Code: a file in Library swaps the work pane for the Previewer at the same width; closing it brings
  the work list back. The gallery lists the files in that library folder.
- Bot profile: Soul, User and Memory, or User and Memory alone on a Gots CLI bot, which keeps Claude Code's two CLAUDE.md files.
- Shelf: Read on a saved file opens it here when the app can draw it. A link, and a file it
  can't draw such as a PDF, opens in the browser.
- Canvas keeps its own full-size page.

### What this needs, honestly

- Works today: signed links to any file the host keeps (ten minutes each), notes and pages read
  from them, pages run locked down, Download saving the open file through Android's save picker in
  the app and the browser's download on the web, and saving Soul, User and Memory (User and Memory,
  its two, on a Gots CLI bot).
- Works today: Quote in chat puts the file in the chat's box by its path on the host, as the old
  app's attachments do, and closes the sheet on a phone.
- New in the app: the panel and sheet, the fixed-tile gallery, Read and Write
  tabs, line numbers, the lines changed count, the live preview and Discard changes.
- Needs plugin work: saving any other note. The host has no route that writes a file outside Soul,
  User and Memory, so Write shows only where Save works.
