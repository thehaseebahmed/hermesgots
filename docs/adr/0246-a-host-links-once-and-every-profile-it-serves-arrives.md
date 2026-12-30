# A host links once, and every profile it serves arrives

**Amended 2026-12-18**: the link no longer claims a registry code or adopts a profile into it;
the app lists the profiles a linked host serves with `GET profiles` and follows a rename by the
bot's own id (ADR 0280). The registry link path is retired (ADR 0281).

**Narrows the "`Link a bot` stands in the Chat list's `…`" clause of
[ADR 0213](0213-settings-lists-no-bots-and-a-bot-is-entered-from-its-chat.md). ADR 0213's other
decisions stand: Settings lists no bot, a bot is entered from its chat's header, and a door that
cannot mint a Main lands the bot's settings.**

A bot is one Hermes *profile*. `hermes gots link` claims a code and writes the host token into the
profile home it runs in (`link.py`'s `link.json`), so a host that serves one profile arrives as one
bot — right by accident. A host that multiplexes several profiles (`gateway.multiplex_profiles`, and
Hermes now multiplexes unless a profile is `gateway.standalone`) serves every one of them through the
same API server, and each has its own `API_SERVER_KEY`. Only the profile that ran the command was
ever linked, so the app showed one bot of that host's several, with nothing saying the others existed
and no way to add them from the app.

Nothing on the registry side had to change for the rest to arrive: a host token already owns several
bots (`botId` is `sha256(hostId:profile)`, and `DELETE hosts` takes every bot that host linked), and
`PUT bots` is one record per call. Only the link was per profile.

**The decision: the link belongs to the host. Claiming a code links every profile the host serves,
a profile added later is adopted at the next check-in, and `unlink` forgets them all.**

**Claiming a code links the whole host.** The profile that ran the command publishes itself, then
every profile home Hermes says the host serves gets the host's token, the address it is reached at —
the host's own for `default`, the host's own with `/p/<name>` for a named profile — an
`API_SERVER_KEY` where it has none, and its own sealed record. Sealing already belongs to a profile
(`seal` with `gots:<userId>:bot:<botId>` as associated data), so each record opens into its own bot
and the app grows one row per profile.

**A profile that already holds a token is left alone.** It is linked to this host or to another
account, and which is the user's to change; linking a host never re-points a profile that is already
somewhere. That is also what makes adoption safe to run every loop: an adopted profile holds a token
from the first pass, so no pass after it writes anything.

**A profile the user unlinked stays unlinked.** `unlink` forgets every home the host linked and
leaves `unlinked` in each, which `adopt` honours: a sibling still linked to this account would
otherwise hand the link back on its next pass, sealing the unlinked profile's key into the account
the user just took it out of. A profile the account removed is linked again only into the account it
was revoked from, never carried into a different one. Linking by hand in that profile's own home
clears the mark, since that is the user asking for it.

**A sibling never reads the process environment.** The key there is the launch profile's, so a
sibling's is minted into its own `.env` and its record publishes that one; only the profile the
process actually runs as may read the environment it runs in. And nothing is spread from a profile
whose address is its own server rather than the main gateway's `/p/<name>`: there is nothing of the
host behind that address to reach.

**A profile added later is adopted on the next check-in.** The gateway's loop already visits every
home `served_homes(adapter)` names, so that is where the host is known: a home with no token of its
own takes the token of the one that holds the host's — at most ten minutes after the profile appears,
and with no second `hermes gots link`. The CLI propagates what Hermes's own multiplexer says it serves,
so a link usually lands every profile at once; the loop is what catches the rest, and it is the only
thing that runs when the app is closed.

**`unlink` forgets every profile the host linked.** The removed host is gone at the registry in one
call, and every profile home holding that host's `hostId` is cleared here, so none of them keeps
checking in to a host the account no longer holds. The site and the address stay behind as the next
link's defaults, as they did.

**The sheet links a host, so the row says so.** The action is `Link a host` on the Chat list's `…`
(ADR 0213) and on Home's, which gains the same `…` — Home is the tree the app opens on, so it is where
a reader looks for the bots it holds. Both open the app's one sheet (`components/link-bots.tsx`), with
the same words; a second sheet for one screen would be two vocabularies for one act.

## What this costs, said plainly

- Every served profile's `API_SERVER_KEY` is sealed and published to the account. That is the same
  act the one linked profile already performed, widened to the profiles the host serves.
- A link writes keys into each other profile's `.env`, and a gateway reads those when it starts: a
  profile adopted while one runs answers the app only after `hermes gateway restart`.
- There is no per-profile opt-out: a profile the user does not want in the app arrives with the rest.
  Switching that bot off in Gots is the answer — the host reads it at its check-in — and it keeps the
  app's list free of it. A profile with its own token from another account is never touched.
- Where Hermes's profile list cannot be read, only the linked profile arrives, exactly as before. The
  plugin asks the multiplexer behind a guard, since the plugin ships ahead of the Hermes it runs on.

## Considered options

- **Propagate from the CLI only, at link time.** One function, one moment, nothing to reason about
  afterwards — and a profile added to the host later never arrives, which is most of the point.
- **Adopt on the heartbeat only, with no CLI propagation.** Simplest of all, and the reader waits up
  to ten minutes after linking for bots the host already knew about. Both paths share one rule, so
  there is no second implementation to drift.
- **A `.env` flag per profile, to keep one out of the app.** A setting nobody asked for, on a host a
  reader edits by hand, when the app's own off switch already says the same thing in the place the
  user is looking.
- **One bot per host, with a profile switcher inside it.** Fewer rows, and it contradicts what a bot
  is everywhere else: one profile's chats, sessions, skills and settings. It would also re-plumb every
  address the app builds.
- **The row keeping the word `bot`.** `Link a bot` would describe the record that appears rather than
  the thing the reader links, and after this change one press links several bots. The reader names
  what they are linking; the app names what arrives.

## Consequences

- `plugin/link.py` gains `link_host`, `adopt`, `address_for`, `host_base` and `profile_homes`; the
  check-in loop adopts; `unlink` clears every home. `plugin/dashboard/plugin_api.py`'s link route
  calls `link_host`, so the dashboard's Gots tab links the whole host too.
- `plugin/tests/test_link_host.py` holds the propagation, the untouched profile, the adoption and the
  unlink. No app code changed but the two bars and the sheet's title.
- `docs/agents/linking-bots.md`, `docs/agents/app-layout.md`, `AGENTS.md`, `GLOSSARY.md`, `README.md`
  and `docs/self-hosting.md` say `Link a host`, and `linking-bots.md` says what a link links.
- The setup wizard's last step is unchanged: it is still the only way in on a device that holds no bot
  at all.
