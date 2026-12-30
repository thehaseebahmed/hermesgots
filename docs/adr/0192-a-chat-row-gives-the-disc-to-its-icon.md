# A chat's row gives the disc to its icon and the corner to its bot

**Amends [ADR 0182](0182-one-chat-list-for-every-bot.md) where it says each row wears its bot's face
where a chat's list used to wear a bubble, and that a row with no state to show spends the disc on
who it is.**

The app draws three kinds of row out of one shell, and before this record they were two shapes. A
Code row puts what the session is doing in the 40px disc — a spinner, a tick, a pull request, a lock —
and the bot that runs it on the corner badge. A routine run does the same with its clock. A chat did
it the other way round: with nothing in flight and nothing waiting, the face took the disc and the
corner was left empty, so a list of quiet chats and a list of Code sessions read as two different
widgets in the same visual language.

**The decision: a chat's row is drawn as Code's rows and a routine's are.** The disc carries what the
row *is* — `MessageCircleIcon` for a chat, the Home glyph for a bot's Main, the clock for a routine,
the alert or the spinner for a state — and the bot's face stands on the corner at all times. Code's
rows already pass that corner on every row, whatever the disc holds, so nothing about the badge
changes: the same 20px disc, the face at 85% of it, and the name the device gives the bot announced
from it rather than drawn as words.

A room is unchanged and keeps its members' cluster in the disc's place with no corner, since a room is
nobody's bot. The rest state keeps its muted tone, so a quiet row is the grey Code gives a session at
rest.

## Considered options

- **Keep the face in the disc and change Code's rows and a routine's to match.** Then a working
  session has nowhere to put its spinner, a routine has nowhere to put its clock, and the disc — the
  one 40px mark a reader scans down a list — would stop saying what anything is doing.
- **Draw the face in the disc and on the corner at rest.** The row would wear the same picture twice,
  and the disc would still not say what the row is.
- **A new chat glyph rather than lucide's bubble.** The bubble is what these rows wore before the one
  list, and the app already draws it wherever a chat is meant; a second mark for the same thing would
  make two words for one.

## Consequences

- `app/scripts/test-chats.tsx` reads a quiet chat's disc as a bubble and its corner as the bot's face,
  and reads the face on the corner of a waiting, a working and a routine row too.
- A bot's Main now wears its face on the corner as well as its Home glyph in the disc: the glyph says
  which of the bot's screens it is, the face says whose.
- Bot Chat v1's Side Chat List and Main draw the same component, so both layouts change together.
- `pnpm e2e chat` reads a `role="img"` inside each row's mark and finds the corner's, since the disc's
  mark is an `svg`; `pnpm e2e bot-chats` still reads a room's cluster on the same axis as a chat's
  icon, the disc keeping its 40px.
