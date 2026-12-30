---
status: accepted
---

# A Gots CLI bot is called the name it was given, and its profile keeps its own

`gots link` seals a bot per agent it finds, and until now each was called what its agent is called:
Claude, Codex. A name is the reader's to give — one host may serve a Claude for work and a Claude for
the house — so a link now takes one, and the app's own page renames it afterwards.

**What a name is.** A profile has two names, and they are not interchangeable. Its own name is its
address: the root's `/v1`, a named profile's `/p/<name>/v1`, its home `~/.gots/profiles/<name>` with
that profile's sessions, worktrees and push state, its key in `keys.json`, and the bot id the app
keeps for it (ADR 0280). Renaming that one moves the work a bot has done and the credential a device
holds. Its display name is what every surface draws: the `display_name` of `info` and of the
`/profiles` listing, and the row the app's lists read. **A CLI host's rename writes the display name
and nothing else**, so `previous_names` stays empty there, and neither `--name` nor a route moves a
profile.

**Where it is given.** `gots link --name [profile=]name`, repeatable: a bare name is the default
bot's, and `profile=` names another profile the link serves. A name for a profile the link does not
serve is refused with the names it does serve, before the config is written, because a link's
profiles are known only once detection has run. A host linked again without a name keeps every name
it already holds.

**How it is changed later.** The host serves `POST profiles/rename` in the plugin's shape —
`{ name?, new_name }`, answered `{ object: "gots.profile", name, display_name }` — at the root behind
the default key for the default bot, and at `/p/<profile>` behind that profile's own key for a named
one, which renames only itself. `profiles_rename` is advertised on every profile, since each bot has
a page of its own; advertising it on the default alone would leave a Codex bot's page with no rename
while the Claude one had one. The app's rename built for Hermes hosts (ADR 0149) then works
unchanged, and `renameBot` reads an answer that names the profile it asked about as a display name
written rather than an address moved.

## Considered options

- **Renaming the profile, address and all, and recording the old name in `previous_names`.** The app
  can follow a profile that moved (ADR 0280), so it would work. But the host's own store is keyed by
  profile name, so a rename would move a home holding live sessions, worktrees and a `push.json`, and
  every device's row would rekey on its next sync. For a reader who wanted a different word on a
  header, that is a lot of movement to keep correct.
- **One `--name` for the default bot only.** What the first answer asked for, refused when the user
  pointed out that a link may add Claude and Codex both, and each may want its own name. The
  repeatable form costs one loop and one refusal.
- **Naming by agent kind (`--name claude=Sam`).** The default profile's agent may be either kind, so
  the kind does not name one bot.
- **A `gots rename` command instead of a route.** The page a bot is seen on is where its name reads
  wrong, and the route is what the app already posts to; a command would be a second way to write
  the same field.

## Consequences

- A renamed CLI bot keeps the address it had, so its chats, sessions, worktrees and key are
  untouched, and a device that renames it writes one field.
- A name is trimmed, refused when empty, and refused past 60 characters, since every header draws it.
- The host reports the new name to its sync group on the next members call, so other devices see the
  name it was given.
- A profile's own name is still its agent's kind on a CLI host, and `gots status` and `gots doctor`
  keep naming profiles by it. No surface a reader reads a bot from shows that name.
- `gots link` and a rename are two writers of one `config.json`, each in its own process, and each
  writes the file whole: a link run again while a device renames the same host leaves whichever
  wrote last. A lock across processes is the fix if that ever bites; a link is a setup step and a
  rename comes from the app, so the two rarely meet.
