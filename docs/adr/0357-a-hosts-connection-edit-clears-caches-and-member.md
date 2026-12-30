---
status: accepted
---

# A host's connection edit clears its caches and its sync member

**Amends [ADR 0356](0356-a-host-is-removed-and-its-address-edited-from-its-page.md) where the host
page's connection editor and host removal stop short, and restores the address and key rows
[ADR 0219](0219-a-bots-profile-is-its-own-screen-and-its-settings-are-advanced.md) gave an unlinked
bot. Sync now stays retired by [ADR 0281](0281-the-registry-link-is-retired.md).**

The cutover regression ADR 0356 recovered left the rest of the connection controls behind. An
unlinked bot had lost the address and key rows ADR 0219 gave its Advanced settings. A host page could
edit a host's address but not its API key, and a previous host's cached answers and media stayed
under an edited address. Removing a member host forgot it locally and through the `bots` document
while the sync server kept its member record. A signed-in account had no way to revoke the hosts it
had minted.

**The decision: every connection edit writes the rows it owns, forgets what the old address left,
and a removed member leaves the sync server's member list too.**

- **An unlinked bot's Advanced settings holds Address and API key rows.** In the Gots section, for a
  bot this device links to no host of its own (`hostId` unset), Address reads its `baseUrl` and API
  key reads a mask or *Not set*. Either opens the full-page Connection editor at
  `profile/connection`, with Advanced settings behind it. A save writes the trimmed address and any
  typed key to the same row id, keeps the current key when the field is blank, and forgets host
  answers and media under the old address when no remaining row uses it. This restores ADR 0219's
  rows.
- **The host page's connection editor also edits the API key.** Its API key row sits under Address
  and opens the same full-page editor. A saved key replaces the key on every row holding the host's
  shared key — the default profile's key when it has one, else the first keyed row — and leaves a
  named profile's own key alone; when no row holds an old key, every row takes the new key, and a
  blank key changes none. When this host is the sync server, its stored record moves to the new key
  and keeps its url and group. Saving an address also forgets host answers and media under old
  addresses no remaining row uses.
- **Removing a member host calls the sync server's `DELETE /sync/members`.** The plugin adds the
  route, taking `{ group, hostId }` with the sync server's API key and answering the members left;
  a sync server keeps no member row of its own. The app calls it best effort, with the host's group
  and each `hostId`, only for a host that is a member rather than the sync server. The `bots`
  document remains the authority, so a refused or unreachable sync server does not stop the local
  removal.
- **The Account page adds a Revoke hosts row for an Identity-signed-in session.** The row asks once,
  calls `POST registry?route=hosts/revoke` through `revokeAccountHosts`, and clears each linked bot's
  stored credential. It is hidden for a host-inherited device session, whose `md_` token cannot
  revoke hosts. The registry route revokes every host of the account rather than one, so the row
  names that scope.
- **Sync now stays retired.** The host page's `…` menu still holds Delete host alone (ADR 0281,
  ADR 0356).

## Considered options

- **Writing every row on a key edit.** Rejected: profiles on one host can hold different keys, and
  one typed key would overwrite a named profile's own key. Rewriting only the rows holding the
  shared key keeps an independent profile's connection.
- **Keeping a per-bot API key editor on the host page.** Rejected as out of scope now: one host key
  covers the shared-key rows, and named profiles keep their own keys until a per-row editor is
  wanted.
- **A bottom sheet for the unlinked bot's connection.** Rejected: ADR 0219's Advanced rows open
  pages with the app's Cancel | Save bar, and the host's own connection editor uses the same full
  page.
- **Letting the `bots` document remove the sync server's member row.** Rejected: a stale member row
  would stay on the sync server. The explicit `DELETE /sync/members` clears it, and its best-effort
  call keeps a removal working while that server is away.
- **A Revoke host row for each host.** Rejected: the registry's `hosts/revoke` route revokes every
  host of the account, and a device token is refused it, so the control belongs to an Identity
  session and names the account scope.
- **Restoring Sync now with the connection controls.** Rejected: ADR 0281 retires it.

## Consequences

- A host whose rows hold different API keys keeps the named profiles' keys; a host key change may
  not reconnect a named profile that lost its key.
- An unlinked bot's connection edit keeps its row id, so a later profile discovery matches that row
  only by its key and slug.
- Removing a member host while the sync server is unreachable leaves a stale member row on the sync
  server; the host has still left this device and the `bots` document.
- Revoking hosts clears the account's host credentials, so Account push and Community stop on those
  hosts until the user signs in again.
- Old-address cache cleanup runs only after a saved edit, so a failed connection edit leaves the
  caches as they were.
