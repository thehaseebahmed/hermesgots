---
status: accepted
---

# The registry link is retired

The plugin could link a host through a Netlify registry: `hermes gots link <code> --site <url>`
claimed a code, sealed each profile's bot record to the account's inbox key, kept a host token in
`link.json`, re-published on a ten-minute check-in loop, and adopted every profile the host served
into records the deprecated app read. Host sync replaced the app that read those records, and the
loop's writes are what kept recreating `link.json` in profiles that need no link.

**The decision: the plugin keeps no registry link path, no check-in loop and no sibling adoption.**

- `link.py` loses the code claim, host token, publish and unpublish, check-in, adoption, holder and
  wake. Its CLI has the host link and a `status` that prints the saved address and served profiles.
  `hermes gots link <code> --site <url>` is refused with the host-link command.
- The gateway starts no check-in loop, `info` stops advertising `link_sync`, and `POST /link/sync`
  is gone. `plugin/profiles.py` creates, renames and deletes profiles without publishing or
  revoking a registry record.
- The talk hand-over names a bot by the host-sync id `host:<address>`, or a previous name's address
  after a rename, rather than a registry bot id in `link.json`. The token keeps its own store row.
- The community leaderboard's upload and the old **Sync now** were made by the check-in loop, so
  both stop now. They return through the account flow in [ADR 0295](0295-an-account-enables-firebase-push-and-the-leaderboard.md):
  an account-minted host credential, a periodic Community pass, and Firebase offered only while
  signed in.
- The registry mints no host tokens: `POST codes` and `POST claim` are gone. It also refuses every
  host token the old link ever minted, with 410 `Host links are retired`; the account's own Identity
  routes, including deleting a host, remain so an account can clean up.
- Android's Firebase push therefore stops entirely. `info` no longer advertises `registry_push`, the
  app leaves Firebase off rather than registering a phone no host can push to, and `POST push/key`
  stays available only for a legacy app that could not receive a notification anyway. ntfy and Web
  Push are untouched; Android returns with the signed-in account flow in
  [ADR 0295](0295-an-account-enables-firebase-push-and-the-leaderboard.md), where Firebase is
  offered only while signed in and ntfy remains the signed-out transport.
- Existing `link.json` files are left where they are. The plugin reads only their address and
  origins; a legacy token in one is inert because the registry refuses it, so deleting it is
  optional. The deprecated app keeps its code but can no longer link a host, mint a token or hear
  that a bot changed.

## Considered options

- **Keep the registry path for the deprecated app.** Rejected: its check-in loop is what wrote
  sibling `link.json` files and registry records no current app reads.
- **Have the plugin write bot rows into the sync document.** Rejected: the app owns that document,
  and the profile route already gives the app what it needs.
- **Replace the leaderboard upload now.** Rejected: the host holds no account credential for it,
  and the new flow is a separate decision.
