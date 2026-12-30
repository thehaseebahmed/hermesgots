# Routines are a list and a page

ADR [0212](0212-a-routines-screen-is-a-grid-and-a-run-is-read-where-it-ran.md) drew every bot's
routines as one screen of cards in bot sections: a card per routine with a bar per run, a bar opening
the run's summary inside the card, and an agenda as the screen's second drawing. It was the one
feature left out of the list-and-detail layout that Code, Meetings, Research and Projects share. On a
laptop it was a grid floating in a wide pane, and on a phone it was a long column of bars where a
routine that needed the reader looked like any other.

## Decision

**Routines is a list and a page, in Meetings' and Research's lane.** `/routines` is the list. With
room (`useRoutinesPane`, `useSplit`'s rule) the list stands in its 412px lane beside the routine it
opened, at `/routines/<bot>/<job>`, and the index opens the routine opened last, else the first,
else an empty state with New routine. On a phone each is a screen of its own. A run's screen,
`/routines/run/<run>`, takes the whole screen as it did, and steps back onto what it was opened from.

**The list groups by what a routine needs, not by bot.** Needs attention holds the failing, Up next
the running and scheduled ones soonest first, and Paused the rest (`STANDING_GROUPS`, `byStanding`).
A bot is a pill and the picture on the row's disc, so one bot's failure stands above another bot's
healthy routines. A row is `ItemRow`: the state in the disc, the failure streak or the schedule and
the bot on its line, and Home's compact marker at its end (ADR 0236): how long since the failure, or
`in 40m` to the next run. It draws no run bars, since twenty bars a row made the list unreadable.
The list draws no day chart either: Needs attention and Up next already say what failed and what
runs next.

**A routine's page says where it stands under its bar, not in a card.** A failure is the page's one
error banner, with the streak and the host's words. Under it is the next run as a day and a clock
over how far off it is, or Paused and when it last ran, beside Run now or Resume. The banner carries
no retry, because that button is Run now. Below them are the last runs as one strip, with "N of M
succeeded" and "~47s". Then come two tabs: **Runs**, newest first under a heading per day, each
opening the run's screen, and **Details**, the prompt and the settings as value rows that open the
routine's form where the plugin advertises `routine_edit`. The bar's `…` holds Edit, Run now, Pause or
Resume, and Delete.

**One reader says where a routine stands.** `standingOf(job, runs)` (`routine-standing.ts`) is the
state, the streak, the error and the two times. The list's row, the page and a bot's profile under
Upcoming all draw from it, and `isPaused`, `isFailing` and `isFailingNow` live beside it so the
sidebar's mark reads the same rule.

## Consequences

- The cards, the run summary inside a card, the agenda and its week strip, the per-bot fold record
  and the view record are gone, with their tests and the `routines-list` flow, which measured the
  folds and the grid.
- `/b/<bot>/routines` still lands on `/routines`, now with that bot's pill on for the visit.
- A bot's profile draws its Upcoming routines as the list's rows, so a routine reads one way
  wherever it is met.
- A routine's form (`/b/<bot>/routines/<job>`) steps back onto the routine's page, and a create lands
  on the page of the routine it made.
