# Search, one field over everything your bots hold

One field finds a chat by what was said in it, a meeting by a minute of it, or a place by its name,
across every bot at once. It lies over the page it was opened on, so closing it leaves you where you
were.

The owner picked the list over a timeline and a board of cards (2026-12-25). What is inside a thing
needs a host on Gots plugin 0.177.0 or newer; names need nothing.

- **In the app:** `LiveSearch` in `src/screens/live-search.tsx`, over `Search` in
  `src/components/search-panel.tsx`
- **Screen:** `SearchScreen` in `src/components/search-screen.tsx`, the same panel over made-up things
- **Stories:** `Redesign/Screens/Search` in `src/components/redesign-screen-search.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the device it was drawn on (no device means a phone). The note
under it is what the moment shows. `scripts/test-redesign-screens.tsx` reads this list, so a story
named, tagged or started unlike its line here fails the tests.

### Opening it

- **Before it opens** · `closed` · Works today · phone
  The page search is opened from. The magnifier stays where every page has it: top right on a phone, beside the sidebar’s edit control on a wide screen. Ctrl K or ⌘K opens it from anywhere with a keyboard.
- **Before it opens** · `closed` · Works today · desktop
  The sidebar’s Search ghost button beside Edit places, and Ctrl K from anywhere.
- **Before typing** · `before` · Works today · phone
  What was open last, then the last few searches. On a phone the field stands at the foot, by the thumb and the keyboard, with the list just over it.
- **Before typing** · `before` · Works today · tablet
  A card under the top edge, as tall as what it holds.
- **Before typing** · `before` · Works today · desktop
  The same card, with Esc in the field.

### What it finds

- **Names, then inside** · `found` · Works today · phone
  Two groups. Names are titles, which the device knows, so they show at the first letter. Inside is what was said or written, with the words lit in the colour of the bot it belongs to. A row with several places found says how many. On a desktop the lit row has a look beside it: the message found, the one before and the one after.
- **Names, then inside** · `found` · Works today · tablet
  The list alone; a finger needs no lit row.
- **Names, then inside** · `found` · Works today · desktop
  The first row is lit, with a look at it beside the list.
- **Going somewhere** · `go` · Works today · phone
  A place, a bot or a setting whose name matches stands first. Enter goes there.
- **Going somewhere** · `go` · Works today · desktop
  Enter goes to the lit one.
- **With the keyboard** · `keys` · Works today · desktop
  The arrows move through every row and the look follows. Enter opens, Alt+1 to Alt+9 pick a bot, Backspace on an empty field drops the picks, Esc closes.
- **Opened from search** · `opened` · Works today · phone
  The chat opens at the message found, its words lit, with a bar over the box that steps through the others. Back returns to the search as it was left.
- **Opened from search** · `opened` · Works today · desktop
  The same bar over the box, in the chat’s column.

### Narrowing

- **One bot’s** · `bot` · Works today · phone
  Pressing a bot’s face keeps its things. Its number is how many were found. Pressing it again lets everyone back in.
- **One bot’s** · `bot` · Works today · desktop
  Alt and the bot’s number does the same.
- **One kind** · `kind` · Works today · phone
  Pressing a kind keeps that kind, and the faces’ numbers follow. Only kinds with something found have a chip.
- **One kind** · `kind` · Works today · desktop
  The look keeps to what is left in the list.
- **A single bot** · `one-bot` · Works today · phone
  With one bot, or in Spotlight on one bot’s hub, there are no faces to pick from and a row wears its kind.
- **Twenty bots** · `many-bots` · Works today · phone
  Only the bots that found something, or are still looking, stand in the row.
- **Twenty bots** · `many-bots` · Works today · desktop
  The faces keep to under half of the field’s row and scroll sideways there where they must.

### While hosts look

- **Hosts still looking** · `names` · Works today · phone
  Names are already there. Every face’s ring turns. Inside has the rooms, which this device looks through itself, and a skeleton in place of the rest.
- **Hosts still looking** · `names` · Works today · desktop
  The look shows what the device holds of a thing until its host answers.
- **One host answered** · `partial` · Works today · phone
  Each host answers on its own. The home server’s bots have their numbers while the laptop’s are still looking.
- **One host answered** · `partial` · Works today · desktop
  A skeleton row stands under what has come.

### Nothing, or not everything

- **Nothing found** · `none` · Works today · phone
  One line, and a bot to ask: it starts a thread with the words, where the bot can search its own sessions and try other words.
- **Nothing found** · `none` · Works today · desktop
  The card shrinks to the line and its button.
- **Nothing in what’s picked** · `none-narrowed` · Works today · phone
  A bot with nothing left in what’s picked keeps its faded face, and pressing it says so. Search everything drops the picks.
- **A host is offline** · `host-away` · Works today · phone
  Its bots’ faces go grey and still give names, from the lists this device keeps, and the words of chats it has opened. One line at the end says so.
- **A host is offline** · `host-away` · Works today · desktop
  The line stands at the end of the list, never over it.
- **You’re offline** · `all-away` · Works today · phone
  Names, and the words of chats this device has open copies of.
- **A host on an older plugin** · `old-plugin` · Works today · phone
  Names only from that host, and the line says why.

## Rules

### The field

- One field for everything: things, places, bots and settings. It covers every bot in Lineup and
  the open bot in Spotlight.
- It is a bar of its own, not DESIGN.md's field. In the card it is 64 px tall, square and unfilled with
  18 px words, since the card is its frame. On a phone it is the 48 px pill in the page's colour, since
  it floats over the list.
- It lies over the page rather than replacing it. Back, Escape and a press outside close it, and
  Back from something it opened returns to it with its words and picks kept.
- A phone's fills the screen, with the field at the foot. A tablet's is a 640 px card, a desktop's a
  940 px card with the look beside the list.
- A place keeps no search of its own that this one covers. Pickers (a model, a repository, the
  Marketplace) keep theirs: they choose, they don't find.

### Matching

- Every word typed must start a word in the thing, whatever its case or accents: `heat pu` finds
  “Heat pump” and “Heating pumps”. The host's index is asked `"heat"* AND "pu"*`, every word a prefix,
  so a row never leaves once its host answers. A hyphen or a dot splits words, for both.
- It matches words, not meaning. Asking a bot is the way to look by meaning.
- A row already shown never moves. Names come first, and each host that answers adds its rows under
  those before it, so the row the arrow keys stand on stays the same thing.
- One thing is one row, however many places in it were found.

### Narrowing

- Bots, then kinds, in an order that never changes with the counts. One of each at most. A phone has
  them in one row over the field; wider, the faces stand in the field's row and the kinds under it.
- Each side counts what the other leaves. A kind left with nothing has no chip. A bot left with nothing
  keeps its face, faded and with no number, since a face that came and went would move the others;
  picking it says nothing was found and offers to search everything. With more than six bots, those
  with nothing leave the row.
- A turning ring on a face means its host is still looking, grey means it is offline.

### Where each thing is found

| Thing | By name | Inside |
| --- | --- | --- |
| Places, bots, settings | The device knows them | |
| Chats, code sessions | Device rows (`conversations`) | The host, from the index Hermes keeps of its messages |
| Rooms | Device rows | The device: up to 500 rows of each room it has opened (`roomLog`) |
| Meetings, research | The kept list | The host reads the newest 200 through |
| Shelf | The kept list | The host, from the shelf's own index |
| Canvas | The kept list | Future: a page's text isn't indexed |
| Routines, projects | The kept lists | |

- **The host's half is one route**, `GET search?q=` (`plugin/search.py`, ADR 0336), asked of each bot
  by itself, since a bot's sessions are in its own profile's store. It is asked once the typing rests,
  from the second letter on. A host on an older plugin gives names, and a line says so.
- Opening Search reads each host's lists again, at most once a minute.
- It keeps what you and the bot said, never a tool's name, arguments or answer, which Hermes's index
  holds too. A host whose index can't be read says so, and a line says it couldn't look through
  everything.
- Only a chat this device lists is shown. One from another platform or the command line, a routine's
  or a sub-agent's has no thread here to open, so it never is.
- While a host is offline, the device looks through what it keeps of the chats opened on it.
- A chat, code session or bot's own chat opens at the newest message found. The log reads older
  messages in as it always does, and the bar counts them as they come. A room, a meeting, a mission
  and a shelf item open at their own page, not at the line.
- Asking a bot starts a new thread, where Hermes gives its agents `session_search`.
- What was open last and the last few searches are kept on this device and never synced. A search is
  kept once it opens something.
- A group draws its first 40 rows, and says how many more there are. A host answers up to 30 things
  of each kind, and Inside says when it holds more.

### What changed from the first drawings

The canvas drew the ways in (the magnifier, the sidebar's field and its words “Search or go
anywhere”) and never what they open. The ways in stay: the magnifier, the sidebar's Search ghost
button beside Edit places, and Ctrl K. What is new, and why:

- A phone's search covered one bot. Lineup is the default layout now, so it covers every bot and
  narrows to one.
- It was to be a page. As a layer it keeps the page under it, which a quick look needs.
- The field moves to the foot on a phone, where the thumb is, and a short list stands just over it.
