# Today is the one home of a wait

**Superseded by [ADR 0372](0372-the-sidebar-is-what-you-pinned-and-an-inbox.md) on where a wait is listed**: the sidebar's inbox took Today's place, and the fold over Idle and Done is gone. The time left, a prompt that ran out and one home for a signal stand.

A waiting thread was said up to four times on one screen: in its place's line, in Today's Needs you,
on the place's own page and in the menu's count. Today was the useful one, because it names the thread
and opens it. So where Today stands under the places, on a desktop, a place's line drops every wait
Today lists. It keeps what Today can't say: unread, working and failing counts, and a waiting room or
bot's main chat, neither of which is a thread there. The tablet rail and the phone dock have no Today
beside them and keep their waits.

Idle and Done ask nothing of the reader, so they fold into one row with their counts, and the row
wears the unread dot so a finished reply isn't hidden by the fold.

**A wait has an end.** Hermes gives up on a prompt after a limit: by default 90 seconds for a question
and 5 minutes for an approval. The plugin reports the limit as `ends_at` and what ran out as
`ran_out`, taken from Hermes's `on_human_input_resolved` by its outcome and never its words. A prompt
that ran out keeps its thread in Needs you until the reader opens it, because a blocked command or a
choice the bot made alone is news. **Ask again** is a new message: Hermes has no way to reopen a
prompt.

## Considered and dropped

- **Snooze.** A prompt's timer runs on while it is snoozed, so a snoozed question answers itself.
  On an idle thread it would be a reminder, which is a feature of its own.
- **Keeping ran-out marks in `gots.db`.** They are kept in the gateway's memory for a day, like the
  run ends beside them. A restart loses the mark and never the thread.
- **Ask again on a question.** The bot has already gone on with its own choice, so the reader's next
  message is a correction and only they can word it.
