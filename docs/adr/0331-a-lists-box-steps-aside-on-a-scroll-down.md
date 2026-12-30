# A list's box steps aside on a scroll down

(2026-12-24)

Every place's list ends in its box: Threads, Code, Rooms, Routines, Meetings, Research, Canvas and
the Shelf start something new from a box floating over the list's foot. On a phone that box and the
row of places under it cover a fifth of the screen while the reader is only looking through the
list.

**The box slides down out of sight once the reader scrolls a list down by 24px, and comes back on a
scroll up of 12px**, measured from where the scroll last turned. It also comes back at the top of
the list, at its end, when another place's box arrives, and when focus moves into it from the
keyboard. It never goes while the reader is in it. The shorter way back is the point: a small flick
up is enough, as browsers' bottom bars and Material's hide-on-scroll bars do.

- **Only a start box goes.** The rule keys off the box itself (`data-start-box` on `StartBox`), so a
  selection bar, a docked card (resolved, waiting) and an open chat's composer always stand: they
  hold what the reader is in the middle of.
- **The row of places stays** on a phone. It is how the reader leaves, and the box slides down
  behind it, clipped at the row's top edge, so nothing crosses it.
- **Phones and tablets only.** A desktop has room, and a hidden box under a mouse wheel reads as
  gone.
- Reduced motion swaps the slide for a cut.

The rule is `lib/foot-scroll.ts`; the hub draws its dock through `HidingDock`.
