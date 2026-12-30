# Every list holds to select, and its batch lands at the press

The new app's Threads list could already be held to pick rows and Archive or Delete them (ADR 0245),
but the other lists a reader keeps tidy — Code, Rooms, Routines, Meetings and Research — could only be
cleared one row at a time, through each row's own page or menu. Several of them are read off the host
rather than the device, so a write there waits on a host's answer before the row moves.

**The decision: each of those lists, in one bot's place and in Lineup's, is held to select, through
one kit (`components/selection.tsx`), and a batch is optimistic: the press puts the selection away
and moves the rows at once, the writes run behind it a few side by side, and only the rows a host
refused come back, with one sentence for the whole press.**

- **One kit.** `useSelection` holds the pick and the rows a batch is taking away (`gone`),
  `SelectionScope` hands it to rows drawn by parts of their own (each bot's place in Lineup), `usePick`
  is a row's hold and tap, and `SelectionBar` is the bar in the box's place. The pure rules — a pick's
  toggles, a key that names its bot so a pick across bots splits by host, the side-by-side runner and
  the refusal sentence — are `lib/selection.ts`.
- **A picked row is tinted and outlined, and nothing else marks it.** It wears its page's soft tint
  and a 2px ring in the page's colour (one bot's place is that bot's, and Lineup keeps its one colour
  whoever's row it is), so it reads by shape as well as colour; a row not picked looks
  as it always does, with no empty circle beside it, and a screen reader hears each row as pressed or
  not. A check circle on every row was tried first and dropped as noise.
- **Each verb is the row's own write.** Code offers Resolve and Archive, and Archive closes each
  session's work before its flag, on the host through `POST batch` where the plugin has it
  (`archiveThreads`); Rooms offers Archive (Unarchive when every pick is archived) and Disband;
  Routines Pause (Resume when every pick is paused) and Delete; Meetings and Research Delete. A
  destructive verb asks once for the whole pick.
- **Optimistic, row by row.** What the device writes first (a chat's marks) moves at once by itself.
  What only the host keeps is drawn as done at the press — a deleted routine, meeting, mission or
  disbanded room leaves the list (`gone`), a paused routine moves to Paused — until the host's next
  answer agrees; a row the host refused is put back.
- **A selection is a mode of the screen that shows it.** Back leaves it before the screen, and a list
  that is not on screen holds no pick.
- **Canvas stays out.** Holding a canvas already arranges the board (ADR 0316).

## Considered options

- **A plugin batch for every verb.** Rejected for now: a routine's pause and delete and a meeting's or
  mission's delete are single host writes the app makes in one request each, already finished on the
  host once taken, so closing the app after the press loses only the writes not yet sent. Code's
  archive, which takes minutes, already goes through `POST batch`.
- **Waiting for the host before moving rows.** Rejected: it is what the reader asked to stop seeing.

## Consequences

- A row refused by its host reappears a moment after the press, with the refusal said once.
- A host-read list's hidden rows are forgotten once the list no longer holds them, so a row brought
  back later draws again.
