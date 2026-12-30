# A bot's door answers the pills, stands plain, and opens only the host's chat

**Amended by [ADR 0222](0222-a-bot-pressed-over-the-list-keeps-its-screen.md):** a tile over the Chat
list no longer links `/b/<bot>` where this device holds that bot's Main — it opens the chat's own
address, and the doorway is left to a bot with no chat to open. A door that is reached stands beside the
Chat list and draws itself from the press.

**Amended by [ADR 0221](0221-a-bot-with-no-chat-opens-on-its-chat.md):** the third ending no longer lands
the bot's settings. The door stays where it is and draws the bot's chat without one, saying why, with
*Try again* to ask the host once more. Nothing is made here still.

ADR 0205 stood a strip of every enabled bot over the Chat list, each tile a link to `/b/<bot>` where
that bot's **Main** opens, wearing no ring, and it said a tile's dot is its Main's news. Living with it
answered two things it could not, and showed a third it left unsaid:

- The pills narrowed the rows and left the doors. Pressing Unread drew two unread chats under a strip
  of every bot there is, so the strip said "here is everyone" while the list said "here is what wants
  you" — two answers to one press, on two bands of one screen.
- A card under every tile put a band of nine cards over the list. A face and a name are the whole of
  what a door is; the card was an outline claiming a surface that held nothing.
- A door that could open no chat landed the list in silence. A reader pressed a face, watched the
  screen change under them, and was told nothing about the chat they asked for.

**The decision: a pill narrows the doors with the rows, a tile is plain at rest, and a door opens the
host's chat and nothing else.**

**A pill narrows the doors with the rows.** The strip is a map of the doors under the rows, so the pill
that narrows one narrows the other: a bot stands while the pill keeps something of its own — one of its
rows, or its **Main**, which is no row of this list (ADR 0182) but is the very news its tile's dot
wears, so a pill that hid a bot whose own tile wears the dot would draw a lie. The rows it reads are
the ones the list is drawing, so nothing reaches the strip that is not a row of the list. All is the
pill that keeps every bot: a
reader pressing it is asking who there is, and a bot with nothing to show yet is still a door. A pill
that keeps nothing stands no bot at all, and the strip goes with the rows, leaving the list's own
sentence to say why it is empty. The rule is `keptBots` beside `filterChatRows`, asked by the screen
rather than the strip, so the two bands cannot be read by two rules.

**A tile is plain at rest.** It draws no card: the muted background arrives on hover, under a mouse, and
on focus, from a keyboard, so the tile a press lands on is the one the eye can see. The unread dot's
halo becomes the list's own surface rather than the card the tile no longer has. New project's picker
keeps its card: there the background is what marks a choice, and this record is about a door.

**A door opens the host's chat and nothing else.** The tile is unchanged as a door: a link to
`/b/<bot>`, and the order it answers in is fixed — there is no fourth case.

1. **The Main this device holds** — opened, and nothing written.
2. **No Main on this device** — the door asks that bot's host once for its chat list, the read that makes
   the plugin mint a Main (ADR 0205), and opens the Main it answers.
3. **Still no Main** — the host answered without one, or the ask could not reach it, or the last
   chat-list pass already found the bot away — *This bot's host couldn't make a chat.*, in one generic
   sentence, and the list lands where such a bot has always landed. **Nothing is opened.**

The app never makes a chat here. A record it made would be an ordinary chat of the bot's and never the
bot's own conversation, so the reader would be talking in a thread their bot does not treat as its Main —
and a press that quietly made one would make another on the next press, since the app cannot make the
Main the plugin owns. One conversation with a bot is the plugin's to name; the door's whole job is to
open it, and to say so when the host will not.

The sentence is one and generic on purpose: every way of ending at 3 leaves the reader with the same
thing to know — there is no chat to open, and the door opened none — and a reader does not need the
door's three failures told apart.

## What this costs, said plainly

- A bot whose host never publishes a Main now says so on every press, and its door opens nothing at all:
  a reader pressing a face on such a bot has no way into it from this strip.
- The strip still costs the front screen no query of its own — the Mains ride the walk the rows make —
  but the rule now reads those rows once more to decide which bots stand.
- A device where every bot's news sits outside the pressed pill draws a bare list under the pills, with
  the sidebar's bot rows the way back to a bot.

## Alternatives considered

- **A local chat when the host names no Main.** Tried, and rejected: a reader pressing a Mainless bot got
  a fresh "New chat" every press — the app cannot make a Main, so nothing it made was the bot's chat, and
  the door's second press made a second one. A door that opens the bot's chat or nothing is the honest
  form of the same rule.
- **A local record flagged `main`.** Rejected: the plugin is Main's only writer (ADR 0205), and a second
  Main would stand beside the one the host publishes, one of them an empty thread.
- **A count of a bot's unread chats, or a dot for every chat.** Rejected with ADR 0205: the rows under
  the tile wear their own dots, and the strip would say the same news twice.
- **Filtering the strip inside `BotStrip`, by handing it the rows.** Rejected: a presentation component
  would own a pill's rule, and the unit tier would lose the check.
- **`/new-chat` with the bot pre-picked.** Rejected still: that screen is where a reader starts a chat
  of their own, and this door opens the one the bot already has.
