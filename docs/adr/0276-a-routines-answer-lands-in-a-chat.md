# A routine's answer lands in a chat

**Superseded by [ADR 0372](0372-the-sidebar-is-what-you-pinned-and-an-inbox.md) on the default target**: `gots` and `gots:main` deliver to the reader's inbox, not the main chat. A routine naming a chat still lands in it as below.

[ADR 0210](0210-a-routines-delivery-is-a-notification.md) made a delivery a push notification and
wrote nothing anywhere: a run was read in the routines section, by the session Hermes's ledger names.
It fixed what [ADR 0137](0137-a-routines-delivery-is-a-chat.md) got wrong — a chat row per run, in the
list of conversations, promising a turn the host refuses — but it took the answer out of the one place
a reader already looks: the chat where they talk to the bot. A routine that ran while they were away
left a notification and a bar in a section they have to remember to open.

**A delivery writes the answer into a chat, as the bot's own message.** This is
[ADR 0081](0081-a-routines-message-is-the-bots-message.md)'s row, back, and it is cheap now: Hermes's
own `append_message` carries a display kind, so the plugin appends an **assistant** row marked
`display_kind: routine_message` — no aside opener, no second writer, nothing the transcript has to be
taught to fold around beyond the mark both chat screens already read (`isRoutineRow`, and the routine
line drawn above the message).

**The target is a chat again, and Main is the default.** `gots` or `gots:main` is the bot's main chat,
resolved to the session its Main record names, and `gots:<chat id>` is that chat of the bot's — the id
its own screen opens, or a Hermes session id for one of its chats. A ref naming no chat this store
holds lands in Main rather than nowhere: a lost answer is worse than a wrong chat. `fill_deliver`
writes `gots:main` when the model named no target, so every routine a bot creates in a chat delivers
somewhere readable, and the prompt section says a chat may be named instead.

**A busy chat keeps the answer for a tick.** Hermes's public append writes unfenced — its lease guard
runs only when the caller names a holder or asks to reject an active lease — so the plugin asks first:
a live, non-stale lease on the chat's conversation, read out of `state.db`, means the row waits in the
plugin's own store (`routine_rows`, schema v100) and is written when the chat is free, on the next tick,
at start, or at the next delivery. A store it cannot read counts as busy. The check and the write are
not one transaction, so a turn starting between them is the race this cannot close; a row that lands
just before a turn reads as ordered after the user's message. A held row is dropped for age only — a
day — because a chat busy for longer than a handful of ticks still owes its answer.

**One row per run**, keyed in the row's `display_metadata` by the job and the run: a retried delivery,
or a replay after compression, writes no second message.

**The push stays.** A phone with the app closed still hears that a run happened: the routine's name as
the title and the answer's first line as the body, carrying the run's session so a tap opens it. A push
nobody takes is still not a failed delivery, and a held row is not one either.

**What stays.** The platform registration, Hermes's ledger, exactly-once claiming, retries,
`[SILENT]`, `deliver: local`, `failure_deliver`, `cron.delivery.notify`, the wrapper stripped, and the
routines section — a run is still read there, and a routine that delivers to `local` still lands in
neither chat nor notification.

**What this supersedes.** ADR 0210 on one point only: the delivery is not notification-only. Its
reading of a run as a ledger row, and of the routines section as the place a run's transcript is
opened, stands.

## Considered options

- **Keep notification-only and make the notification richer.** Rejected: a tray line is not a
  transcript, and the answer still never stands where the user talks to the bot.
- **Reinstate ADR 0137's chat record per run.** Rejected once: a row in the list of conversations
  promises a conversation, and the plugin has to keep a copy of what the host's ledger already knows.
- **Write the row with the cron wrapper in its text, for the app to strip.** Rejected: another surface
  reading the same transcript would draw scaffolding, and the app already knows the mark.
- **A chat picker over every chat in the routine form.** Rejected: the bot names a chat, and the form
  keeps its two choices — this bot's main chat, or nowhere.

## Consequences

- A routine's answer stands in the bot's main chat with the routine line above it, so a reader finds
  it without opening the routines section.
- A chat whose turn is live takes the answer a tick or two later, not immediately.
- A row read by an app that predates the mark draws as an ordinary bot message: the look is lost, the
  answer is not.
- An empty run still writes nothing: Hermes suppresses `[SILENT]` before the adapter sees it.
