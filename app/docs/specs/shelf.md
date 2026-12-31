# Shelf, what you and your bots save to read later

Save a page, a video, a podcast, a file or a note once. Your bot reads it, writes a summary and
splits it into parts, so you can read it later and your bots can answer from it. Shelf opens on
one pick for the time you have, then everything saved, and a start box at the bottom offers Ask,
Save and Upload. It is one of the places: its place in the shortcut order affects where it is reached, not its header or page layout.

- **Screen:** `ShelfScreen` in `src/components/shelf-screen.tsx`
- **Stories:** `Redesign/Screens/Shelf` in `src/components/redesign-screen-shelf.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.


Below 768px the Shelf home rests its box as one roomy row: the field and the full box's own end button, Save, Ask or Choose, with the choice row left to the full box. The field opens Shelf's start page at `shelf/new`: Back over the bot's coin and greeting, with the full box (Save, Upload, Ask) at its foot and its words field focused; Choose opens the file picker on its own tap and the page behind it, and Save or Ask (muted until there are words) only opens the page, waiting for its press in the full box. What it saves opens as its item, and a question as its answer, the coin flying into the page's header.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the device it was drawn on (no device means a phone). The note
under it is what the moment shows. `scripts/test-redesign-screens.tsx` reads this list, so a story
named, tagged or started unlike its line here fails the tests.

### On a phone

- **Shelf** · `home` · New in the app · phone
  One pick for your time, just saved, then everything by kind, with the bottom box offering Ask, Save and Upload.
- **Save from any app** · `saving` · Needs plugin work · phone
  Android’s share sheet: Save to Shelf, with a line on why.
- **Save and ask in chat** · `chat` · Needs plugin work · phone
  “Save this” in a chat. Later the bot answers from it and names what it used.
- **A saved item** · `item` · Needs plugin work · phone
  Why you saved it, the summary, key points and parts. Read, Ask, Done.

### On a desktop

- **One thing for your time** · `pick` · New in the app · desktop
  Pick 10 minutes to an evening. One unread item that fits, or Another.
- **Shared by a host’s bots** · `shared` · Needs plugin work · desktop
  Every bot on the host saves to one shelf. Filter by who saved it.
- **Ask your shelf** · `ask` · Needs plugin work · desktop
  An answer from what you saved, with its sources and parts.
- **Still reading** · `reading` · Needs plugin work · desktop
  Saved, reading, summarising. It shows up when it’s ready.
- **Reading the shelf** · `loading` · Needs plugin work · desktop
  The shelf waits on its host read: skeleton cards in place of the pick and the list, then the content fades in.
- **Couldn’t read it** · `failed` · Needs plugin work · desktop
  Paste the text, ask your bot to use your Chrome, or keep the link.
- **Nothing saved yet** · `empty` · New in the app · desktop
  Three ways to save: share, ask in chat, or a routine.

### On a tablet

- **Tablet** · `pick` · New in the app · tablet
  The pick and Ask side by side, the list in two columns under them.
- **Everyone’s shelf** · `super` · Future · tablet
  One shelf across every host. Faces show whose bot saved it.

## Rules

### Where Shelf lives

- A place, after Meetings. Its count is what you haven’t read.
- Opens on the pick, then the list, with the start box at the bottom offering Ask, Save and Upload.
- An item opens full size. Its answer opens full size too. On a phone an item's or answer's header coin opens the bot's profile with the face morph.

### Saving

- From any app’s share sheet, from the app’s own Save, from a chat (“save this”), from a file, or
  from a routine.
- One line on why, which you can change later.
- Saving the same link twice keeps the first one.

### Reading

- The host fetches the page, reads it and writes a title, a one-line take, a summary, key points,
  tags and parts with their reading time.
- Videos and podcasts are read from their captions where the host can run yt-dlp — its own copy,
  or one the host installs the first time a save needs it — beside a JS runtime (node or deno), and
  from their page only otherwise. The bot still can’t hear audio.
- PDFs need the host to have pypdf. Without it, a PDF can’t be read.
- A page the host can’t reach fails. You can paste its text, ask your bot to open it in your Chrome
  if Chrome is on for Hermes, or keep only the link.

### Asking

- Ask your shelf searches what’s saved and answers from the best eight items.
- The answer names every item it used, and the part. Continue in chat or Research more from it.
- Search matches words, not meaning. A question in other words can miss.

### Motion

- Opening a card is a forward page change: the detail slides in from the right while the board fades, and Back slides it out to the right.
- Back from an item uses the backward slide.
- The shelf while its host read is pending draws skeleton cards, and an answer being searched draws skeleton rows; the content fades in when it lands. Under reduced motion the rows do not pulse and the content appears without a fade.

### What this needs, honestly

- Needs plugin work: everything a host does here. Plugin 0.155 (PR 238) adds the shelf, its reading
  and index, the four bot tools (save, search, read, update) and the ask. Until a host has it,
  Shelf says so and saves nothing.
- New in the app: the pick for your time, the filters, the item page and the share target.
- Kept on the host: one shelf per host, which every bot on that host shares.
- Future: one shelf across hosts, matching by meaning, and hearing videos and podcasts without captions.
