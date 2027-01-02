# A bot's connection is a row on its page, and a warning while it polls

A bot hears its changes two ways: as they happen, through the change stream its plugin serves, or on a
timer, which is what every screen falls back to when no stream is open. Which of the two a bot was
getting was written on the Developer page, as a row per bot reading *Push* or *Polling* with the
reason under it — a screen a reader turns on by tapping the version five times, for the network log
and the debug screens.

That put the fact where nobody who needed it was looking. A reader whose approvals arrive a moment
late is on the bot's own page, and a bot's own page is where everything else about that bot stands:
the plugin its host runs was already there, and whether that plugin's stream is open follows from it.
The Developer page listed every bot twice — once for its connection, once for its model timeout —
which is the shape of a screen that has become a list of every bot's state rather than a set of
switches.

**The decision: how a bot is heard is the bot's own row, under the plugin it is heard from, and its
profile says so when the answer is the timer.**

- **The row is `Connection`, on the bot's own card under *Gots* on its `Advanced` list, directly under
  `Plugin version`.** Its value is the status and its reason on one line — *Push (Stream open)*,
  *Polling (Stream connecting)*, *Polling (Plugin has no stream)*, *Off (No stream open)* — so a reader
  who wants to know why the bot polls reads the answer where the word is, rather than a line below it,
  and the card keeps one line a row. The line wears the colour the state earns: the accent a value is
  for a stream open, the warning tone for one the bot has not got, and muted for a bot nothing is heard
  for — a colour says *degraded* before the words are read. The plugin row says whether the stream
  exists; this row says
  whether one is open, so the two stand together and in that order. Both report a fact rather than hold
  a setting, so neither opens anything (ADR 0143). The words come from one table in `lib/live.ts`
  (`CONNECTION_LABELS`), beside the status they name, so no screen invents a second word for the same
  state. *Off* is the word for a bot with no stream wanted at all, and never *Polling*: nothing polls
  on behalf of a bot that is turned off, or one with no key and address to call, and a word claiming
  otherwise would contradict the profile's own warning.
- **The Developer page keeps no copy of it.** One fact, one place: a second reader of it would drift
  from the first the day either is reworded, and the Developer page's job is the switches that decide
  what a device draws. Its model-timeout rows stay, since a timeout is a developer's dial.
- **A bot's profile warns while its changes arrive on a timer.** The page's alert slot — the slot the
  plugin update banner and a refused speech read already stand in, under the bar and over the face —
  gains *This bot is polling, so its changes may arrive late.*, under the update banner: a plugin older
  than the app is the usual cause, and the sentence saying the cost reads second.
- **The warning waits for the status to settle, and only a bot that is polling is warned.** `connecting`
  is what a healthy bot holds for the first moments of a page opening, so the page gives the stream
  three seconds before it reports the absence: a warning drawn from the first frame would flash in and
  vanish on every bot as its profile opened, which reads as a broken screen. `off` never warns — a bot
  turned off, one with no key and address, and a device that is away are idle rather than degraded, and
  the app says the last of those in its own line. What is left is the two states that cost the reader
  something: a stream still opening that may never land, and a plugin with no stream at all.
- **The warning offers no action.** The two causes are a plugin without the stream, which the update
  banner above already asks the reader to fix, and a proxy or tunnel that buffers it, which nothing a
  press here can change. A button that reopened the stream would be a control that mostly does
  nothing, and the row on `Advanced` is where a reader who wants the reason goes.

## Considered options

- **Leaving a copy of the row on the Developer page.** Rejected: two readers of one fact drift apart,
  and the page exists for the switches that hide or draw surfaces rather than for a bot's state.
- **Warning on the row itself, on `Advanced`.** Rejected: a row is a title over the value it holds
  (ADR 0055), and a warning is a state of the screen — the `Banner` the profile already draws its
  alerts with. A reader on the bot's threads tab, which is where a bot opens, would never see it.
- **Warning on the first frame, with no settle.** Rejected: it flashes on every healthy bot as its
  page opens, and a screen that cries wolf on the way in is one a reader stops reading.
- **Calling a bot with no stream wanted *Polling*, as the Developer page did.** Rejected: nothing polls
  on behalf of a bot that is turned off, or one with no key to call with, so the row and the profile's
  warning would tell a reader two different things about one bot.
- **A third word for the stream that is still opening, so the row could say *Connecting*.** Rejected:
  the line under the word already says *Stream connecting*, and a third word invites a fourth for
  every other reason the stream is not open.
- **Wording the warning with the reason, one sentence per status.** Rejected: the row on `Advanced`
  carries the reason, and two sentences saying *Plugin has no stream* and *Stream connecting* read as
  two different warnings for one cost.

## Amendments

- **ADR 0370 moved the Connection row off the bot's `Advanced` list to the host page's Gots card**
  for a host stream: one Connection row on Settings › Hosts › this host names `Stream` or `Polling`
  and its reason for every bot on that origin, replacing the per-bot row for hosts that serve the
  host stream. The bot's `Advanced` rows and the polling warning remain for a bot whose host has no
  host stream or no default-profile bot to open one.
