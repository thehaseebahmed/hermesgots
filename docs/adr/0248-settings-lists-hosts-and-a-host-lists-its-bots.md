# Settings lists hosts, and a host lists its bots

**Amended by [ADR 0258](0258-a-host-is-deleted-from-its-page-s-menu.md): the header's right trails a
`…` holding Sync now, and Delete host under it.**

**Amends [ADR 0213](0213-settings-lists-no-bots-and-a-bot-is-entered-from-its-chat.md) and
[ADR 0246](0246-a-host-links-once-and-every-profile-it-serves-arrives.md).** A bot is still entered
from its Main chat's header and its page still stands at `/settings/bots/<botId>`; what changes is
that Settings lists the hosts those bots stand on, and Home's `…` links no host.

Since ADR 0246 a host links once and every profile it serves arrives, so the thing a reader links,
connects and syncs is a host. The app had no place that said which hosts it held: the link row lived
in two bars' `…`, switching a bot off meant opening its chat first, and the Hermes peers screen
(`/settings/peers`) listed hosts a second time to connect them to each other.

**The decision: Settings carries a hosts group, between the account and Appearance.**

- **The group** lists every host the device's bots stand on, one row each: the host's name over how
  many of its bots are on. A linked host is keyed by its registry `hostId`; bots added by hand group
  by `host[:port]`. **Link a host** stands at the group's foot and opens the app's one link sheet. The
  Chat list's `…` keeps its row; Home's gives it up.
- **Connect all** heads the group where two hosts or more have a bot on, and for as long as it is
  on, so it can always be turned off; it replaces the Hermes peers screen, which is gone. On adds
  every other host as a Hermes peer on each host with a bot on; off removes them from every host, one
  whose bots are all switched off included. The switch is kept on this device first and goes back to
  what it was when every host refuses. There is no group-level Sync now: switching it off and on again
  is the sync.
- **A host's page** (`/settings/hosts/<key>`) lists its bots, disabled ones included. Each row is two
  columns: the switch turns the bot on or off on every device (the registry's `enabled`), and the rest
  of the row opens the bot's profile. **Sync now** stands at the header's right, on a linked host only.
- **The bot's profile wears a back**, not a close, where it is a screen pushed from a host's page or a
  chat: the way out is the way back. The side drawer a laptop opens over a chat keeps its X, since
  that is how a side drawer closes (`closes` on `BotProfile`).

**What finishes with the app closed.** A reader may flip a switch and swipe the app away, so every
write here is one the app hands off whole and the far side finishes:

- **A bot's switch** writes this device first, then the registry `PATCH` as a `keepalive` request.
  `keepalive` is the browser's: the native app's call is not the page's and has no use for it.
- **Connect all** sends each host its whole share in one `keepalive` `POST peers/mesh`
  (`{ connect, peers: [{ name, url, key? }] }`). The plugin checks the body, answers 202 and writes
  the peers on its own loop, one at a time, with one read and one write of `config.yaml` for the
  whole share and a key written to `.env` only where it differs, so pressing it twice writes nothing
  new. A host is tried with the route first, and only a plugin that lacks it (`lacksRoute`) gets the
  one-write-per-peer path it had before, so a host that is away costs one request.
- **Sync now** sends `POST link/sync`, which wakes the plugin's check-in loop for its next pass at
  once: adopt any profile the host serves that the account lacks, re-publish what changed and check
  every profile in. The app then reads the registry twice, 3s and 8s after, while the pass lands, and
  stops reading when the page is left. A host that could not be asked (an older plugin, one away, a
  `queued: false` answer) is read from the registry once, and the page says so rather than "Synced".

**Consequences.** The Settings menu reads the device's bots again, which ADR 0213 had spared it: one
live query over a table of a handful of rows, and one over the settings row. A host that is away when
Connect all is flipped misses its share until the switch is flipped again, and the app says which
host it could not reach; a host that answers and then refuses a peer has already been told 202, so
the refusal reaches the plugin's log and not the app. The one-write-per-peer path for an older plugin
is not kept alive: only a host with `peers_mesh` finishes with the app closed. Plugin 0.149.0 carries
both routes.
