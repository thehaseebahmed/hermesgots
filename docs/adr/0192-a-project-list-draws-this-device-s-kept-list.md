# The Projects list draws from a kept list on the device

The Projects list read every bot's host on every visit. It opened on *Loading projects…* until the
last bot answered, a bot that was away left the screen with less than it had, and nothing survived a
cold open — while the app's other two lists, Chat's and Code's, draw from rows this device already
holds.

**So each bot's projects are kept on the device as a _kept list_: one row per connection in
`hostCache`, under `<connectionKey>\nprojects`, written by every answered read and read before the
host is asked.** The list, a project's page and Code's project chips all take their rows from that one
store, so a cold open paints from the device and a host that never answers costs the list no rows.

`hostCache` rather than a store of its own, because it is already this device's copy of a host's
answer per connection (ADR 0132) and `deleteProfile` already prunes it by connection — so the copy
goes when the bot goes without a new rule, a new store or a schema version, though a rotated
connection key leaves its kept list for the device's own cleanup, which no screen reads. One row per
connection rather than one per project, because a host answers a server's projects as one unpaged
list: the row *is* the answer, and nothing has to sweep the store to learn what a listing left out.
(`canvasCache` splits per record because a canvas's page is bytes, which a project is not.) A write
is skipped when `equal` says the answer is the one already held, so a poll that found nothing new
writes nothing.

## Considered options

- **A `projectCache` table beside `canvasCache`.** A schema version, a prune of its own in
  `deleteProfile` and a twin-bot rule, for data that is one list per connection.
- **Live-querying that table from each screen.** Five callers already read the store synchronously;
  that is a second source of the same rows, with no reader gained.
- **Keeping the copy in the store's memory alone.** It dies with the page, which is the cold open
  this record is about.

## Consequences

- A project deleted on a host while this device was away is drawn until that host next answers.
- The failures the screen used to banner leave with it: a bot that is away and holds no kept list
  contributes nothing and says nothing, which is what Code's list already does.
- The list keeps reading on its own pace, so a project made on another device still arrives without
  anyone pressing a control.
