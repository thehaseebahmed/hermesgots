---
status: accepted
---

# Lineup gathers every bot's work on the device

A reader with several bots had to visit each one to see what it had. Appearance's **Layout** now has
two choices: **Spotlight**, one bot at a time with the bot switcher, and **Lineup**, every bot's work
in the same places with no switcher.

**It is a layout, not a bot.** An "everyone" entry in the switcher would have been a bot that isn't one:
it has no profile, colour or host. The choice is kept on the device, since a phone and a desktop can
want different ones. A device that never chose gets Lineup, so linking a second bot moves it there. With one bot the row is hidden and the app stays in Spotlight.

**Its pages have addresses of their own.** Lineup's lists live under `/all/<place>`; a thread, session or
anything else opened from one keeps its bot's `/bot/<id>/…` address and that bot's colours, and Back
returns to the list. A link or a notification therefore means the same thing in both layouts.

**A list is put together from what each bot's page already reads.** Bots, Threads and Code read
the device's own database. The other places mount each bot's own place hook, one component a bot
(`Gather`), and merge what they hand back (`together`). Two bots on one host can list the same thing,
so a thing is known by its host and id and shows once. A host that doesn't answer holds up only
its own bots. No host learns of another, and the plugin has no new route: a host can't answer for
the others, so this can't be its work.

**Words need a bot, and the send button is where it is picked.** The button wears the bot's face; a tap
sends to it and a hold fans out the others. Before any pick it is a plain arrow, and a tap asks
who. Code offers only the bots its project has. A meeting records with no bot, and asks who writes it up
once the recording has stopped, so nothing stands between the reader and the record button.

**What follows, and is accepted.** A place in Lineup asks as many hosts as there are, so it costs the
sum of the reads each bot's page would make, while that page is open and no longer. At rest the
Bots page asks no more than one bot's Chat does. The memory of
what a host last answered holds twelve hosts rather than two. An upload in flight is drawn by the page that
started it, so leaving the page loses sight of its row, though not what the host already has.
