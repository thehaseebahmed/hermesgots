---
status: accepted
---

# A host is removed, and its address edited, from its page

**Amended by [ADR 0357](0357-a-hosts-connection-edit-clears-caches-and-member.md): the connection
editor also edits the API key, an address save forgets host answers and media under old addresses no
remaining row uses, and removing a member host also removes its member record from the sync server.**

**Amends [ADR 0258](0258-a-host-is-deleted-from-its-page-s-menu.md) where the host page's menu
unlinks a host at the registry.**

Commit `a1df387`, which deleted the old app and renamed `app-next/` to `app/`, dropped
`app/src/components/settings/hosts.tsx` with `HostMenu` (the `…` menu of ADR 0258) and
`bot-settings.tsx` with the address rows. The current page was carried across unchanged, so it has
no `…` menu and no way to change a host's address. The loss is a cutover regression rather than a
retirement: ADR 0281 retires the registry link and Sync now, not the two actions a reader needs on
a host.

**The decision: the host page's `…` menu holds Delete host, and its Address row opens a full-page
host address editor.**

- **The `…` menu holds Delete host alone.** Sync now stays retired (ADR 0281). The action asks
  *Delete &lt;host&gt;?* once before anything moves.
- **Removing a host unlinks it from the sync server.** Its rows leave this device with tombstones,
  and the sync pass writes those tombstones into the `bots` document on the sync server so every
  device drops the host. The local sync-server record is cleared when it names that host. The
  host's Hermes profiles and chats stay on its own server: this removes the link, not the work
  there.
- **The Address row edits the address only.** It opens a full-page editor holding the host's
  current address, with the app's Cancel | Save action bar. A saved address rewrites the origin of
  every row in the host's group, keeping each row's `/v1` or `/p/<slug>/v1` path and its id, which
  is a key rather than an address. Per-row API keys stay as they are, the sync-server record moves
  when it names that host, and the edit syncs.

## Considered options

- **Restoring the registry unlink on delete.** Rejected: the registry link is retired (ADR 0281),
  so removal is deletion of local rows and tombstones synced through the bots document, not a
  registry call.
- **Deleting the host's Hermes profiles as well.** Rejected: ADR 0258 keeps them on the server, and
  a host that is away would leave the deletion half done.
- **A JSON address and API key form, as the old settings rows had.** Rejected: profiles on one host
  can hold different keys, and one key field would overwrite the named profiles' keys.
- **A row per bot in place of a group rewrite.** Rejected: a host is a group of `Profile` rows, so
  one edit covers every bot; keeping ids stable keeps chats, faces and settings pointing at the same
  bot.

## Consequences

- A host whose rows carry no `hostId` is removed with tombstones that still sync through the bots document when a sync server is stored. Only a device with no sync server leaves those rows local.
- Removing the host that is this device's sync server leaves the device with no sync server, though
  the sync pass writes the tombstones first so other devices pull the removals from its bots
  document.
- Another device keeps the old address in its own sync-server record after this device saves a new
  one; its sync fails until the host is edited there too.
- ADR 0258's registry unlink is retired: removal now deletes local rows with tombstones, syncs them
  through the bots document, and clears the local sync-server record when it names the host.
