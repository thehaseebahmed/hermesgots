---
status: accepted
---

# One copy of Gots runs every profile a process serves

ADR 0340 found one case of a wider fault. On a host that serves several profiles, Hermes imports a
copy of Gots for each profile (`hermes_plugins.gots`, then `hermes_plugins.gots__home_<digest>`),
and each copy has module state of its own. Only the launch profile's copy wires the API server, so
the routes and background workers ran there. Every other profile's hooks and tools ran in that
profile's own copy. Anything a hook told a route or a worker through memory was told to a copy that
nobody read:

- **Unread dots.** A run's end (`alerts._ended`) never reached `runs/live`, so a non-default
  profile's chat got no dot when its run ended. On a real multiplexed Hermes v1.1.1 the old plugin
  answered `ended: []` after a turn there.
- **Approval cards.** An approval that timed out was announced through `approvals.adapter` and
  `approvals.loop`. Both stayed `None` in the hook's copy, so the card stayed stuck.
- **Canvas builds.** The stuck-build sweep read `builds._alive` and `builds._checking`, which hooks
  in the other copy kept. It could judge a build mid-check stuck and publish its draft.
- **Take-over.** A route keeps the reader's hold on the browser (`webbridge._holds`). The tool hook
  that pauses the bot's browser tools read the other copy's map, so a take-over didn't pause them.
- **Wakes.** Queued turns (ADR 0340), app streams and the vault each had their wake fall into a
  copy with no loop.
- **Restarts.** Research and meetings resumed only the launch profile's store at startup, and
  alerts, merges and the canvas vault ran only for that profile.

**The first copy of a version that registers claims the process, and every later copy of that
version hands its `register(ctx)` to it** (`plugin/process.py`). Each profile's plugin manager still holds that
profile's own registrations. Hermes still runs each hook in its own profile's scope, and unloads it
with that manager. The functions it calls, and the memory behind them, are the one copy's. A module
that keeps a plugin context keeps the first profile's (`process.Kept`). `ctx.llm` answers in the
calling scope, and `ctx.media` stays the first profile's, as ADR 0332 has it. A per-profile observer
(`delegation.register_observer`) attaches once per profile, not once per process.

**State a route answers from is filed under the profile it came from.** One map now holds every
profile's run ends, unanswered prompts, running subagents and held run notices, so each entry keeps
its profile's home, and `runs/live` and the news pass read only their own.

**Every background worker runs for every served profile**, in that profile's scope where it reads
settings or secrets (`profile_scope.scoped`). Alerts and merges run once per profile. Research and
meetings resume every profile's store at startup. The canvas vault and held routine rows each run
one ticker that walks every profile, because a ticker belongs to one loop.

## Considered options

- **Share only the state that crosses, through a process-wide registry** (ADR 0340 rejected this
  for the queue). Rejected again here: there are more than a hundred module globals, and each would
  need its own audit, with the next one missed the same way. With one copy per process there is
  nothing to audit. The generation concern that ADR raised is met by sharing only between copies of
  one version: a copy of another version runs on its own and says so, and a claim whose copy has
  been evicted goes to the next copy that registers.
- **Have each worker and route find the hook's copy at call time.** Rejected: every call site would
  need to know the topology, which is the fault this ADR removes.

## Consequences

- A hook on any profile reaches the same adapter, loop, tickers and maps as the routes, so dots,
  approvals, builds and queued turns behave on every profile as they do on the default one.
- Maps that hooks fill are process-wide now. A new one that a route answers from, or that a
  per-profile pass walks, has to keep the profile's home in its entries.
- A profile with a stale, non-symlinked copy of another version keeps the old behaviour until it is
  updated; the others still share. The queue's 5 s read (ADR 0340) still covers it.
- `cleanup.run_daily` and the title and config watchers still serve the launch profile only. Each
  reads that profile's session database, so making them per profile needs a database per profile
  first. `shelf.run` is given the launch home because the host has one shelf, in the root store.
