# A foot's third pick makes a project

**Extends [ADR 0141](0141-a-bots-foot-opens-its-picks-as-pills.md) from two picks to three. ADR 0141's
other decisions stand: the button is the pick, the pills stay mounted and inert while closed, the exit
is one quiet fade and every way out returns focus to the button.**

ADR 0141 gave the foot two actions — New chat and New room — and said the pick's rows are fixed: "two
rows that never change and never grow". Home's tree is the one list in the app that stands for
everything it makes: a chat, a room, and a project with the sessions under it. New chat and New room
were there; a project was not, so the reader who wanted one left the tree for `Projects` first, a
screen they did not want, to reach a sheet that was already the app's.

**The decision: Home's foot takes a third pick, New project, and it is the topmost of the three.**

**It is Home's alone.** Chat's and Code's feet start things in the list they stand on; Home's starts
things in the app. A bot's list already points at a project a session begins in, and the Projects
screen's foot keeps its single circle, which opens the same sheet directly (ADR 0213's one-action feet
are unchanged).

**Topmost, above New room.** The pills are ordered by how often a thumb reaches for them, and the one
nearest the thumb is the cheapest: a chat, then a room, then a project — the rarest of the three and
the only one that is not a conversation. The third line rises on the two beats the second line already
waits, so three pills still arrive one behind the other.

**It is not gated the way New room is.** New room draws only where a Host advertises that it writes
rooms, because a room needs a roster the Host itself seats and there is nothing to pick without one.
A project's sheet can say what stands in the way, and it does: with no bot whose Host advertises
projects the sheet opens, names New project and says that making one needs the Gots plugin on a bot's
server. A pick that disappears is a feature the reader never learns exists; a pick that opens a
sentence is one they can act on.

**The screen opens the sheet, not the bar.** The foot reports which pick was pressed and nothing more,
as it does for New room, whose screen picks its own bots rather than asking first (ADR 0258). Which bots can make a project is
asked in one place (`useProjectMakers`), since the Projects list asks the same question about the same
Hosts.

## Considered options

- **A `New project` row in Home's `…` menu.** Rejected: the reader looks for what they can start where
  New chat is, and the menu is where a screen keeps what it does about what is already there.
- **Gating the pill as New room is gated.** Rejected: it hides the feature from every reader whose Host
  is older than the pill, and the sheet's one sentence costs less than their not knowing.
- **The foot opening the New project sheet itself.** Rejected: a bar that opens sheets is a screen's
  work, and the two feet that stand beside it would then own a copy of the same state.
- **New project on Chat's foot as well.** Rejected: Chat's list is a bot's conversations, and a
  project is not one of them.

## Consequences

- Three pills stack taller over a list's last rows. The foot keeps its sticky place, so they are
  reachable once closed.
- `NewProjectPopup` gains an empty state it did not need on Projects, where the circle only draws when
  some bot can make one.
- The stagger gains a third beat (`t-stagger-line--3`), because three pills on one delay would arrive
  as two.
