# Routines is one screen for every bot, under Code

## Context

Routines were a bot's own page. ADR 0182 moved the door there when Bot Chat v1's bar lost its
control: a bot's Settings page gained a **Routines** row, and `/b/<bot>/routines` drew that bot's jobs.
That was right while routines were considered a bot's setting. They are not: a reader with four bots
has four schedules to watch, and the only way to see them was four trips through Settings, one bot at
a time, with no place that answered "is anything failing?".

## Decision

Routines is one screen for every enabled bot, at `/routines`, with a sidebar row directly under
**Code**. The screen draws a section per bot, in label order, each under a heading carrying the bot's
name, how many routines the active pill leaves it, and whether any of its routines are failing or
paused. A heading opens and closes, and that memory is this device's — one record keyed by bot, open
where it says nothing, never carried to the account. The four pills (All, Healthy, Paused, Failing)
stay and narrow every bot at once. Refresh asks every bot again.

`/b/<bot>/routines` no longer draws a list of its own: it lands the one screen with that bot's heading
open for the visit, and writes no fold. The address is kept because notifications and Bot Chat v1's
list control already write it. The job form at `/b/<bot>/routines/<job>` is unchanged and comes back
to the one screen. The Settings row is gone.

Every bot's routines are read through one door — a module that holds one answer per bot, stamped with
the bot it was read for — so the screen, the sidebar's dot and the job form cannot disagree about what
a bot's host said. One bot's failure, missing plugin or empty schedule is drawn in that bot's own
section and blanks nothing else.

## Considered options

- **Keep the per-bot page and add a Routines tab to Settings.** Two doors to the same jobs, two read
  states, and still no cross-bot answer — the thing the request was about.
- **Compose the old per-bot page N times inside the new screen.** Each copy owns its own fetch, so
  the screen makes N reads with N rules for what "failing" means, and the sidebar's dot has nothing
  to read.
- **Put the fold on the bot's profile or in the account's appearance settings.** The request says the
  state is local; a fold that follows a reader between devices is a different feature, and a bot's
  profile is not the place for this device's screen arrangement.
- **A Dexie table for the fold.** A toggle per bot with no query against it does not deserve a schema
  version and a migration; a localStorage record in `read-marks.ts`'s shape is the house's answer for
  exactly this.
- **A `?open=<bot>` query on the redirect.** It works, but it makes an address that encodes a
  one-visit fold: a bookmark or a synced link would open a heading the reader had closed long ago.
  Navigation state does not outlive the visit.

## Consequences

- Opening the screen reads every enabled bot (two requests per bot, jobs and the run ledger), where
  the old page read one. A host that answers slowly draws its own section late rather than holding
  the screen.
- The fold is the device's: a bot folded on a phone is open on a laptop, and the only reset is the
  site's own storage. That is the cost of the state being local.
- Settings > Bots has no routines row, so a reader who looks there finds nothing; the sidebar row is
  the door, and a reader who hides it in the sidebar's arrange mode reaches routines only by address
  until they bring it back.
- Bot Chat v1's list control still leads to a bot's routines, through one redirect. The app's back
  from that visit leaves the screen rather than stepping to the bot's list, since the screen is the
  app's now.
- The test that pinned the per-bot page's pause, run, delete, run-bar and refusal cases moves to the
  one screen; those cases are the only coverage of the writes, so they are re-pointed, not dropped.
