# The read status travels with the account, and every main feature's row wears its news

**Amended by [ADR 0254](0254-a-read-status-lives-on-the-host-that-owns-the-item.md): the status is
kept on the host that owns the item, and the `reads` document this record describes is retired — no
write, no pull, and a bot whose plugin keeps no statuses keeps its dots to the device that read the
item.**

**Amended by [ADR 0201](0201-the-routines-dot-reports-what-is-failing-now.md): the sidebar's Routines
row wears its dot for a state — a routine is failing now — not for news behind a read point, so
opening its screen does not clear it.**

Supersedes one sentence each of [ADR 0046](./0046-the-code-list-is-arranged-by-status-and-a-dot-marks-what-this-device-hasnt-read.md)
and [ADR 0056](./0056-a-code-rows-dot-needs-a-read-mark-before-it-can-show.md): a dot no longer measures
the device's own read mark alone. It measures the item's **read point**, the later of that mark and the
account's **read status**. The rest of both records stands — a mark is still this device's own record
of what it had in front of it, and is still never synced.

The sidebar drew no news but the Chat row's. A coding session, a research mission or a meeting could
move while the reader was on another screen and no row of the app said so. Now each of the four main
features — Chat, Code, Research and Meetings — wears the dot an unread chat's row wears, when any item
that row leads to is unread: a chat or a room past its status for Chat, a started and unclosed project
session for Code, and a mission or a meeting whose Host-written `updated_at` is past its status for
Research and Meetings.

The rows asked for a product sentence the old decisions did not have: **read on any device, read
everywhere**. A reader who answers a mission on their phone must not find it still news on the laptop
an hour later. So the read status travels: a sealed account document, one record per item at the
moment it was read, merged the way every account document is, with the later moment winning for an id.

The marks stay where they always were. `read-marks.ts` is this device's own store, written when the
reader has an item in front of them, and nothing about a mark is ever carried anywhere — nor is a
pulled status ever written into the marks. The two stay different claims: a mark says this device had
the item rendered here, a status says it was read somewhere. The **read point** is the later of them
(`readPointOf`), and a dot measures that, so a marker clears on a device that did not read the item
while a device offline since its own read still knows the thread was rendered. The status is written
by the item's own screen, in the moment the read happens: a chat's or session's thread rendering, a
mission's screen, a meeting's screen or one of its topics, and the tray's Mark as read. No list writes
either, and the lists' searches, pills and folds change nothing about a feature's news.

`hasNews` keeps its shape — an activity clock against a read clock — but the clock it is handed is the
item's read point, not the device's mark alone. Everything that draws a dot or the Unread pill reads
it: the four sidebar rows, the Code rows, a bot's row, the Side Chat List, and the Unread pill.

## Considered options

- Keep the dots on the device's marks, as ADR 0046 and 0056 decided: rejected by the requirement this
  was asked with — a mark that does not travel cannot say "read on any device, read everywhere". Their
  objection (a dot going quiet on the phone because the desktop read it) is now the wanted behaviour.
- Sync the marks themselves: rejected, and not only in name. A mark records what *this* device had in
  front of it; carrying it would make one device's rendering history another's, and there is no
  need — the status says what was read anywhere, and the read point is the later of it and the mark.
- Carry the status on each chat's record through the plugin, as `CHAT_FIELDS` do: rejected because
  research missions and meetings are not chats — their lists live on the Host's own tables — so the
  chat record could only ever answer for two of the four rows.
- One "last seen" timestamp per feature in the settings document: rejected because it cannot say
  *which* item was read. Opening an old mission would clear the dot a newer one earned, and each
  device's own list order would leak into the result.
- A new IndexedDB table for the status so a Dexie live query could drive the sync: rejected as a
  schema change and a migration for something a store already does; the status store's own change
  signal is enough, and the settings row's `readsAt` clock — what a read stamps, as `promptsAt`
  already is — keeps a pull from being pushed back and a read from being lost.

## Consequences

- `read-state.ts` is new: the status store, `acknowledgeRead` (the one writer a screen calls, which
  also writes the device's mark and stamps the settings row's `readsAt`), `adoptReadState` (the
  account's answer, which merges the later moment per item and writes no mark), and
  `readAt`/`useReadState`.
- `read-point.ts` is the later of the two facts (`readPointOf` in `session-work.ts`), asked by every
  dot site and the Unread pill.
- `sync.ts` adds the `reads` document to the account lane; a read reaches it on a pass of its own,
  which the `readsAt` clock schedules and which asks for the documents alone — a status belongs to no
  chat list, so a read merges none; the Netlify document allowlist learns the name.
- `read-marks.ts` is untouched in its storage and bound; it stops being the one thing a dot reads. A
  mark the bound evicts is not restored by a pull — the status stands on its own, and the read point
  is the later of whatever each store still holds.
- A device from before the status existed does not seed it from the marks it holds: pushing a
  device's rendering history into the account is the one write this design refuses. Its current reads
  stay read across the upgrade all the same, because the marks still answer through the read point.
- A device signed out, or holding no key, carries no statuses: its own reads are local, and the dots
  behave exactly as ADR 0046 and 0056 describe.
- A deleted chat's status stays in the account document with no row to read it — a status has no
  tombstone, and one entry is cheaper than the deletion it would take to remove.
- Research and Meetings rows read their Hosts' lists from the sidebar, not only from their screens:
  once as the row mounts, on the Host's word when it streams, and on a slow timer as the net. A bot
  turned off draws no row and is not read; Meetings asks nothing at all while its switch is off.
- A status is written from the item's own clock (`updatedAt`, last activity, `updated_at`), which is
  the host's clock on missions and meetings. A device whose clock is badly out of step with its Host
  will misread its own news, exactly as chats already did. The status it writes is shared and only
  ever moves forward, so the step is every device's: a device whose clock runs ahead writes a status
  past the real activity it read, and the other devices stay quiet for that item's news until the
  item's real activity passes it.
