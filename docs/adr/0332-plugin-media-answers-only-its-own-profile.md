---
status: accepted
---

# Plugin media answers only the profile that registered Gots

A Hermes process that serves several profiles loads Gots once, for the profile it launched with, and
runs Gots's routes for every other profile it serves from that one plugin (ADR 0289). Each request
is scoped to its own profile. `ctx.media` is not: Hermes builds it for the plugin manager's own home
(`PluginMedia(home)`), and its every call refuses a scope bound to another home with
`PermissionError("Media belongs to another profile")`.

ADR 0301 made that refusal a Gots sentence with no fallback. On a served profile it is not a refusal
of anything the user did: it is every read. So `dictation.info` answered "This bot's host belongs to
another profile", Continuous Talk's status was never ready and its launcher stayed hidden, and the
Speech-to-text page read no resolved provider and drew Local whatever `stt.provider` held — a pick
the page wrote, or an edit the bot made to its own config, landed in the file and never showed.

**`hermes_media` remembers the home it was registered in and offers `ctx.media` only there.**
`register(ctx)` keeps `get_hermes_home()`; `client()` answers None when the request's home is another
directory. Every caller already treats None as a host without the media API, so a served profile
reads its own `config.yaml` and `.env` through the internals path under the request's profile scope,
the path older hosts keep. A refusal `ctx.media` itself raises inside its own profile is still a
Gots sentence with no fallback, as ADR 0301 says.

## Considered options

- **Build a `PluginMedia` for the request's home.** Rejected: the Hearing prompt rides a
  `pre_transcription` hook registered on the launch profile's plugin manager, and Hermes invokes the
  request profile's manager's hooks, so a local take there would lose its prompt (ADR 0255).
- **Fall back to the internals path on the "another profile" refusal.** Rejected: it asks
  `ctx.media` first on every read and matches an error string; the home is known before the call.

## Consequences

- Served profiles hear, name their provider and offer Continuous Talk from their own settings.
- A served profile searches Hermes's speech modules as a pre-v1.0.8 host does, so a module move in
  Hermes reaches those profiles before the launch profile.
