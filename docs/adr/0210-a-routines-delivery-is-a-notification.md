# A routine's delivery is a notification

[ADR 0137](0137-a-routines-delivery-is-a-chat.md) made a delivery a chat record: one row per run, drawn
in the bot's list behind a switch, opening the run's transcript. It was the right shape for its moment —
a run's answer read as a row the reader could open — and three things were wrong with it.

A row was the app's only way into a run, so only a routine that delivered to Gots had one: a routine
delivering to Telegram, to `local`, or to a bot with the plugin off had run after run in Hermes's
ledger and nothing in the app to open. The row duplicated what the ledger already knew — the job, the
session the run wrote, when it ran — and the app had to keep a copy of it to read. And a row in a
chat's list is a conversation, where a run is not one: Hermes refuses a turn in a `cron` session, so
every control a chat row offers had to be taken back off it again, one per surface.

**A delivery is a notification.** The adapter is still a platform, registered with
`ctx.register_platform`, and still gets Hermes's own cron path for free: the ledger, exactly-once
claiming, retries, `[SILENT]`, `deliver: local`, `failure_deliver` and `cron.delivery.notify` are
Hermes's, and the wrapper is still stripped. What a delivery does now is push one notice through the
app's own push path (`push.notify`, kind `routine_message`): the routine's name as its title, the
answer's first line as its body, and the run's own session as the subject, so a tap opens that run.
**Nothing is written anywhere** — no chat record, no transcript — and the plugin keeps no record of a
delivery at all, which is what removes the id that used to be the dedupe: a repeat delivery of one
execution is throttled by `push.notify` like any other notice.

**A run is a ledger row, and its section opens it.** Hermes's `cron/executions.db` keys each
attempt by a random UUID while the transcript lives in `state.db` under its own session id
(`local-*` on the unified runtime, linked by `cron_execution_id`; or `cron_<job>_<timestamp>` on
legacy runs). The plugin's `GET /api/plugins/gots/cron/runs` pairs each execution with its
`session_id` from `state.db` (exact on `cron_execution_id`, else timestamp-window match for legacy
`cron_*` sessions). So the routines section draws each run from the ledger it already reads, and
opening a run lands on its own screen — the transcript that session holds, read-only — with no
published record in between. A routine that delivers to `local` or to another platform is readable
exactly as one that delivers to Gots, which is what "whatever its delivery endpoint is" means.

**The address names the run alone.** A notification cannot name the device's bot — the plugin knows the
bot's character, not this device's profile id — so `/routines/run/<run>` asks every enabled bot for its
routines, through the door the routines screen already uses, and the answer that holds the run names the
bot that ran it (`ownerOfRun`). A run no bot's answer holds is read from the record an older plugin
published for it, where this device still has one — that record names the bot, which is the one thing
the ledger was saying — so a run outside the ledger's window is still a run the app can read. A run
neither names says it is gone; a bot that refused to answer says the run couldn't be read, which is a
host being away rather than a run swept. A run Hermes has claimed but not written yet has no session to
read, and says nothing: its bar says Running.

**The push is best effort, and the delivery is not.** A routine with no device subscribed, every device
already told, or a muted bot still ran, so the delivery reports success whatever the push layer
answered. Reporting the push's answer was the one thing that would have marked a routine
`delivery_failed` for a notice nobody could take.

**What goes.** `row_of`, `publish` and `publish_waiting`, with `ROW_PREFIX` and the tombstone the record
relied on; `runRowOf` and `RUN_ROW_GRACE` in `lib/cron.ts`; the runs switch and its three-dot
(`components/chat/list-menu.tsx`), the Routines pill, and `Settings.routineRuns` with its appearance
field; `components/chat/routine-chat.tsx`, and the sheet's branches for a run. `routine_message` stops
being a session kind, so it is never admitted against a chat record, never muted by a thread, and
carries no Mark as read.

**What stays.** `routine_failed` is unchanged: the ledger poller still tells a failure, and its tap
still lands on `/routines`. `isRoutineRow` stays for the routine messages an older plugin wrote *into*
transcripts. The records older plugins published stay in the stores and are drawn nowhere — a device may
hold a run whose ledger entry has aged out — and `Conversation.routine` is read for two: an old
`/c/routine-…` address lands on the run's screen, and a run the ledger no longer names is read from that
record's bot. A `/routines/run/<run>` route is new, so
`MIN_PLUGIN_VERSION` does not move: the ledger route it reads has existed since before this.

## Considered options

- **Keep the row and drop the `deliver` requirement, publishing one for every run.** Rejected: it keeps
  a chat row per run, and the section would then draw a row the reader never asked to have in a list of
  conversations.
- **Read the routines section from published rows alone.** Rejected: that is what made a `local` or
  `telegram` routine unreadable, and it makes the app's copy of a run the record rather than the host's.
- **A bot-addressed run screen, `/b/<bot>/routines/<job>/runs/<run>`, and a second resolved address for
  the tap.** Rejected: a notification cannot name the bot, so that is two addresses and two rules for
  one screen where the resolution is one read.
- **Delete the records older plugins published.** Rejected: a device may hold a run whose ledger entry
  has aged out, and deleting is data a device cannot get back; hiding them is one rule in one place.
- **Mark the delivery failed when no device heard the push.** Rejected: a routine that ran is not a
  failed delivery, and Hermes would say `delivery_failed` for a notification nobody could take.
- **A routine's own notification kind, separate from `routine_message`.** Rejected: devices and the
  registry already hold this one's name and category, and a rename buys nothing a word does not.

## Consequences

- A routine's notice is its own tray entry: it is no chat's, so it is not grouped as a conversation and
  carries no Mark as read and no Reply.
- The routines section is the only place a run is read. A bar of a run whose ledger entry has aged out
  of the read window is no bar at all; the run's old `/c/routine-…` address is the way back to it.
- A device on an older app draws the runs switch over a list that never holds a run, and its bars draw
  the inline summary no run has a row for; the section, the run's own screen and the tap all follow the
  app's own version.
- The plugin stores no per-run state, so a delivery an older plugin queued (v51's `routine_messages`) is
  dropped at the upgrade rather than published into a chat.
