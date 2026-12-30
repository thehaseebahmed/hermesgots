---
status: accepted
---

# The sidebar's own bot face wears no state ring; Roster's faces do

The bot a hub belongs to drew its state twice. The header's face (`FaceButton`) turns its arc while
the bot works, pulses blue while it waits on the reader and goes red when a run failed, and the
sidebar's bot card, the drawer's card and the rail's face drew the same arc or ring round the same
bot beside it. Two loaders for one bot is noise, and the big face is the one people read.

**So the bot card and the rail's face draw the bot's coin with `cue={false}`.** The coin still moves
as the bot works (its eyes look about, as `bc-working` draws them) and still greys while its host is
away, so the sidebar is not still; it only drops the ring or arc. **Roster keeps its rings**, since
every face there is another bot and the ring is how a reader picks the one that needs them.

## Considered options

- Hide the ring only while the header's face is on screen. On a wide screen the face floats only
  over the main chat, so Code, Projects and an open thread would show the ring again. Rejected for
  now: a ring that comes and goes with the page reads as the bot changing state.
- Keep both. Rejected: it is the duplicate this change removes.

## Consequences

On a wide screen, a page with no floating face (Code, Projects, Routines, an open thread) shows the
bot's state only as the coin's movement and the card's line. The places' own live lines and the
threads' spinners still say what is running.
