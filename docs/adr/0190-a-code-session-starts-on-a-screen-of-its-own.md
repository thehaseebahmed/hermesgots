# A Code session starts on a screen of its own, and the picker sheet is gone

Starting a session used to be a sheet: **New session** opened a list of projects, one had to be
picked before a composer existed, and the press made a `Draft session` row at once — a row in Code's
list, and in sync, for every reader who only looked. A chat had already stopped doing that: **New
chat** is a screen with the composer already there, and it writes nothing until the first message
(ADR 0110, ADR 0186). **So Code's start is the same shape now.** `/code/new` is a screen in Code's
lane — the list stands beside it where there is room, as it does beside a session — drawing the Bar,
the bot's face and line, a pill for the bot and a pill for the project above the composer, and the
project's repositories beneath the face. Nothing is written until the first message; a reader who
leaves has left no session behind.

**The project is a choice, and the bot is a choice before it.** The sheet bound the two — a project
lives on one bot's host, so `SessionTarget` was a project *with* a bot, and the project was the only
thing a reader picked. The start screen inverts that: the bot is picked first, the project sheet then
lists that bot's projects, and a switch between two bots on one host keeps the project, because a
project is identified by its host and its id. The sheet's rows are the Projects list's own
(`components/project-row.tsx`), drawn by one component rather than copied, so a project cloning, a
clone that failed and a project that cannot take a session read exactly as they do on the Projects
screen — and an archived project is not offered at all, since there is nothing to start in one.

**What the sheet is not.** A `PickRow` list, which the bot picker and the model picker use: those
rows are a control of 44px with one mark and one line, and a project's row carries the bot's face on
its icon, a clone's progress and a clone's failure. Teaching one list three things the other already
knows leaves two rows to keep in step; the Projects list's row is the one a reader already reads.

## Considered options

- **Keeping the sheet and adding a composer behind it.** Two starts, and the sheet's `SessionTarget`
  is the wrong model for a screen whose first choice is the bot.
- **Making the draft row on entry, so the repository choice has somewhere to live.** It gives the
  choice a row at once, and leaves an empty session in every list and in sync for every visit that
  went nowhere. The choice lives in the screen and then on the row the first send makes instead.
- **A `PickRow` sheet.** Rejected above: the row's own states are the reason the Projects row exists.
- **A sibling address, `/new-session`.** Code owns the list that stands beside the screen, and a
  sibling address would have had to re-declare which list it belongs to; `useCodePane` claims the
  `/code` subtree once, so every screen under it keeps the lane.

## Consequences

- `components/new-session.tsx`, its `SessionTarget`, the `newSessionAsked` signal and the device's
  single `gots:last-session-project` key are deleted. The foot's `+` and the empty pane's button
  navigate to `/code/new`.
- The screen's unsent text has a draft key of its own, `new:session:<bot>`, so a half-written start
  and a half-written chat for one bot never share one message.
- The mode travels: the composer's pill is held on the screen and written onto the session the first
  send makes, so no session has to be switched to Plan after it exists.
- A failed start is a `Refusal` above the composer — the host's own words where the control is —
  and the press can be made again. Nothing is written when it fails.
- The project sheet's search and rows are the component tier's (`scripts/test-project-sheet.tsx`);
  the screen's own cases are `scripts/test-code-start.tsx`; the pane and the chip's carry are the
  `panes` browser flow's.
