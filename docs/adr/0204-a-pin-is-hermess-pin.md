# A pin is Hermes's pin, and the idle sweep is the archive

Hermes archives a session nobody has touched for `sessions.auto_archive_days`, once per
`sessions.min_interval_hours`, and it spares a pinned one (`archive_stale_sessions` in
`hermes_state_maintenance.py`, called by the gateway's housekeeping and the web server's ticker).
Gots chats are those same `state.db` sessions, and since ADR 0159 an archive made there is drawn here
— so a Gots chat was already auto-archived, on Hermes's number, before this change. Two places still
disagreed about it:

- **A pin made in Gots was not a pin Hermes knew about.** `pinned`/`pinnedAt` lived on the chat's
  record in the plugin's own store; `sessions.pinned` was never written. The sweep knows nothing of
  the record, so it put away a chat the reader had pinned here — the one chat the feature exists to
  keep.
- **Gots's archive left the sweep's provenance alone.** A deliberate archive is `archived = 1` with
  `auto_archived = 0` in Hermes; Gots wrote the first and not the second (ADR 0159's consequences).
  A chat the sweep hid, which the reader then archived here, kept the sweep's stamp, so a later resume
  of that session could un-hide it in Hermes while Gots still read it as archived.

**The decision: a chat's pin is Hermes's `sessions.pinned`, as its archive is Hermes's
`sessions.archived`.** The sweep stays Hermes's — there is no Gots scheduler and no second interval;
X is `sessions.auto_archive_days`, read where Hermes already reads it. A room keeps Gots's own mark
(ADR 0157): it has no session, so there is no flag for it to carry.

## What each kind is pinned by

- **A chat.** Hermes's flag on its session. The reader's press writes the flag and the chat record's
  own copy, and every list answer reads the flag back, so the two surfaces cannot disagree.
- **A routine's run.** The same, through the session the run was started on.
- **A room.** `roomMarks.pinned`, the record the plugin keeps under the room's own id (ADR 0157).

## How the plugin writes it

`sessions.set_pinned(home, session_id, pinned)` is the archive's write with the other column:
`chat_session` resolves the chat's first session, and one `UPDATE` runs on from it through the
compaction children to the live tip, in Hermes's own lineage selector's shape. That is not a detail:
Hermes spares a lineage by the flag its **tip** carries, and `_not_pinned_sql` also spares the
unpinned continuations a pinned segment covers, so a flag set on an old compression segment spares
nothing at all.

`set_archived` now writes `auto_archived = 0` beside `archived`, where the store has that column —
what Hermes's own `set_session_archived` does. The column is asked of the store before the write
(`SELECT * FROM sessions LIMIT 0`), so a Hermes from before it keeps the one flag it has rather than
answering an error.

## The route

`POST {PREFIX}/chats/{chat_id}/pinned`, body `{"pinned": true|false}`:

- `{"object": "gots.chat.pinned", "pinned": <bool>, "host": <bool>}` — `host` says whether Hermes's
  own session took the flag.
- `404` for a chat the store doesn't hold, or one with no `hermesSessionId` — a room, or a chat
  nothing has been said in.
- `409` for a pin on Main, which stands where it stands (G2). An **unpin** is always allowed, so a
  device that pinned a chat before it became Main can still take the pin off.
- `400` for a body that isn't JSON, or a `pinned` that isn't a boolean.

The chat's record is the app's own write: it carries the clock the pinned group is ordered by, which
Hermes's bare flag has no field for. `host: false` — no `state.db`, or one whose schema has no
`pinned` column — is the app's cue to keep its pin on the device, exactly as every device did before
this route existed. `info` advertises `session_pin` beside `session_archive`, and the app posts only
where the row's bot is callable and its plugin advertises it.

## Reading Hermes back in

`chats.carrying_pin(records, flags)` is a pure function applied in `merged_chats`, after
`carrying_archive` and before `carrying_main`. A chat record whose session Hermes has pinned gains
`pinned: true` — **one way only**.

The asymmetry is deliberate. Hermes's column has no clock, and an app build from before this route
pins on its own device; a projection that cleared a pin would strip the reader's own mark on every
sync. So a pin taken off in Hermes stays in Gots until the reader unpins it there. A pin read back
carries no `pinnedAt`, and the app's order already reads a clockless pin as the earliest, then by the
row's own activity (`compareChatOrder`).

A record the projection changes takes the next clock (`_ahead`), as a Main the projection adopts
does. The app applies a remote record only when its clock is strictly newer (`mergeDocs`), so a flag
laid in without one would be answered and never applied — the same fix `carrying_archive` now needs,
since the idle sweep's archive reaches a device by that projection and by nothing else.

One consequence of the one-way lay: a reader who unpins while the host can't be asked — away, or a
store whose write fails — sees the pin come back on the next list answer, because Hermes's flag is
still set. The host is the truth here, as it is for the archive (ADR 0159), and the press sticks as
soon as the host answers. The alternative, reverting the local unpin, would make an unpin impossible
while a host is away, which is worse than a switch that comes back.

## Considered options

- **A plugin sweep beside `cleanup.run_daily`, archiving chats itself at `auto_archive_days`.** Two
  sweeps over the same rows race, and Hermes's would still archive a Gots-pinned chat unless the pin
  flag was written anyway — so it adds a scheduler and removes nothing.
- **Clear a pin in Gots when Hermes has none.** Symmetric with the archive, and it strips a pin an
  older app build made on the device, on every list answer.
- **Write the record from the route, as the archive route does.** The record's `pinnedAt` is the
  app's clock; a server write would date the pin at the request's time and reorder the pinned group.
- **Call `SessionDB.set_session_pinned` through the adapter.** The same write, but it drains a running
  turn's queued token writes and shares the API server's executor — the stall `chat_session` exists to
  avoid (ADR 0159's option, refused for the same reason).
- **Surface `sessions.auto_archive` in Gots's settings.** It is a Hermes setting, and the General page
  already mirrors Hermes's own tab; the number is not this app's to own.

## Consequences

- A chat pinned in Gots now stands at the top of `hermes sessions list` and the Desktop's list too,
  and Hermes's idle sweep leaves it alone. An archive made in Hermes still hides the row here, and a
  pin made there now stands it here.
- A pin removed in Hermes stays in Gots until the reader unpins it there — the cost of never stripping
  a device's own mark.
- A profile whose `state.db` has no `pinned` column keeps every pin on the device that made it, and
  the sweep does not spare it: the answer says `host: false` rather than pretending.
- A pin made before the chat's first turn has no session to write, so it stays on the device until
  one exists; a chat nothing was sent in is deleted by the daily cleanup rather than archived.
- The daily cleanup's empty-chat sweep is unchanged: a chat with no message at all is deleted, pinned
  or not, because there is nothing to keep.
