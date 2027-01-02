---
status: accepted
---

# A chat's clock is its session's newest activity

**Restores for every chat the rule [ADR 0346](0346-a-bot-s-chat-is-the-chat-its-row-stands-for.md)
recorded for Main, which [ADR 0368](0368-a-bots-main-is-a-gots-chat-of-its-own.md) dropped with
Hermes's Bot Chat.**

A chat record's `updatedAt` is the clock the app reads a row's words and age against, and the Code
list draws its time from it (`whenOf(card.at, now)`). The app wrote that clock only when it made the
chat or sent a message (`touchChat`). A code session whose bot kept working went on writing
messages and moving Hermes's `sessions.last_activity_at` while the record stayed dated at the send.
The reader saw a session whose last message read `now` while its row in the Code list showed a time
twelve minutes back.

**The list answer dates every chat at its session's newest activity.** `sessions.list_state` reads
`last_activity_at` in the same pass that reads Hermes's archive and pin flags, and
`chats.carrying_activity` lays it over each record where it is later than the record's own
`updatedAt`. The record's change clock moves with it (`_ahead`), so every device applies the new
time, as the archive and pin projections already do (ADR 0159, ADR 0204). A record already later
than its session keeps its clock: a device whose clock runs ahead of the host is not pulled back. A
record with no `updatedAt` takes the activity. Rooms' mark records and records whose session the
store does not name keep what they hold, and a store without `last_activity_at` answers no activity
at all.

**The app also writes the clock when a turn ends** (`touchChat` on a finished run), so a device that
is following the run moves its row at once instead of waiting for the one-minute chat sync. The
plugin's list answer remains the truth for a session no device follows.

## Considered options

- **Let the app read each session's activity itself.** Rejected for the reason ADR 0346 gave: the
  plugin already reads the profile's `state.db` once per list answer, and the app would need another
  read per chat.
- **Bump the clock in the app only, on reply and turn end.** Rejected as the whole fix: a session
  whose bot works while no device follows it would still come back with a stale time on every
  device until someone sent again.
- **Write the dated record back into the plugin's chat store.** Rejected: the archive and pin
  projections answer without writing, and the next push from any device carries the dated value
  into the store.

## Consequences

- The list answer costs no new query: `last_activity_at` is one more column on the existing
  `sessions` read, and a store from before the column answers an empty activity map.
- A chat whose bot keeps working moves in the list as its session moves, and its age words follow.
- A draft chat has no session row with messages, so its `updatedAt` stays level with `createdAt`
  and the daily cleanup sweep still finds it (ADR 0214).
- `plugin/tests/test_chat_clock.py` pins the list answer's dating: the newer activity, a record
  already ahead, a store without the column, an unknown session, a room mark and a deletion.
