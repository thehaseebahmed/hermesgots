---
status: accepted
---

# A linked host lists its profiles, and a rename keeps its bot

A host is one Hermes installation serving one or more profiles. The app's bot is a profile: the
default one at `<host>/v1`, a named one at `<host>/p/<name>/v1`. Host sync gave the app the `bots`
document, and a link added only the default profile's row. Every other profile the host served was
unreachable until someone made a new bot through the app.

**The decision: the default profile answers `GET /api/plugins/gots/profiles`, and the app's sync
pass turns every profile it lists into a bot.**

- **Only the default profile lists a host's profiles.** The route reads
  `link.served_homes(adapter)`, so a host that serves one profile answers one row. Each row carries
  `name`, `display_name`, `base_url` (the host address, or `/p/<name>` for a named profile),
  `api_key` from that profile's own `.env` and `previous_names` from its `profile.yaml`. A profile
  with no key is given one, as linking did; a gateway that read keys at start needs a restart.
- **A request scoped to a named profile is refused with 403.** A named profile's key must not learn
  its siblings' addresses or keys. `info` advertises `profiles_list` only on the default profile.
- **The app discovers profiles in `syncNow`, after the `bots` document merges.** It asks every
  linked host it holds a row for — the default row as representative, else the root-id row, else
  any row — asking the host root with that row's key, since only the default profile advertises
  `profiles_list`; an older plugin without it keeps working.
  Each address is built from the host this device dialled, not the host's own `base_url`: a host in
  a container reports its container name, which no phone can reach.
- **A row is found by identity, not by a key alone.** The current address's id comes first, then a
  previous name's address id, then the API key only where it is unique, unclaimed, and the row's
  own profile is not another profile in the same listing. Profiles can share one `API_SERVER_KEY`,
  so key-first matching made `default`, `finance`, `ops` and `zero` overwrite one row. A found row
  keeps its id and local fields; its name, base URL, key and profile slug follow the host. A
  profile the device lacks gets a new row unless a `bot:<id>` tombstone says the user deleted it.
- **A root row left on a named profile is repaired.** Where an older collision put a named
  profile on the default row's id, discovery rekeys it to `/p/<name>` and carries its conversations,
  recordings, shares and tombstones with it before listing, so the default row can be recreated. A
  row already at that address keeps its own fields and receives those records; the stale root row
  goes, rather than leaving its chats to be handed to the default bot.
- **A rename on the host keeps the bot.** Hermes records every name a profile held in
  `previous_names`, and the API key moves with the profile. The app can therefore match the row it
  already holds, keeping its chats, face and settings. A profile renamed before this shipped has
  the same history, so the first sync after the update fixes its row too.
- **A pass that wrote a row sends the `bots` document once more.** Another device's row for a
  renamed profile arrives in the first pull; matching by address or a previous name merges it
  instead of adding a second bot, and the second write tells every other device.

## Considered options

- **Keep the registry as the list of profiles.** Rejected: the new app does not read it, and the
  registry is being retired.
- **Have the plugin write bot rows into the `bots` document.** Rejected: the app owns that
  document's etag, clocks and tombstones, and a plugin write would race both.
- **Change the row id at a rename.** Rejected: chats, face and settings hang on the id, and every
  device's row would have to move.
