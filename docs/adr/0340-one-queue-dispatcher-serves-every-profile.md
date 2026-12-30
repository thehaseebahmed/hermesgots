---
status: accepted
---

# One queue dispatcher serves every profile the process serves

A Hermes process that serves several profiles loads a copy of Gots for each one: the loader imports
the launch profile's as `hermes_plugins.gots` and every other profile's as
`hermes_plugins.gots__home_<digest>`, each with its own module state (ADR 0289). Only the launch
profile's copy wires the API server, so only its `outbox.run` dispatcher ever starts. A route for a
`/p/<profile>` bot runs in that copy, so a turn the app queues is watched by the dispatcher that runs.
A hook runs in its own profile's copy. A canvas check's report (`builds._report_turn`) queued on
another profile wrote its row to that profile's store and called `outbox.watch` in a copy whose
dispatcher never started. The turn waited until someone sent it by hand, and the build stayed in
checking. A restart did not help either, because `resume` read only the launch profile's store.

**The launch profile's dispatcher reads every served profile's queue itself.** At startup, and then
every `RECONCILE_SECONDS` (5 s), it reads `waiting_sessions` from each home `link.served_homes`
names and watches every session that has a turn waiting. A turn goes to the profile it was filed
under, or to the home's own profile when it was filed under none. A `watch` is still how a route
starts a turn at once. The read is what finds a turn that a watch in another copy announced to
nobody. A session is watched once, and a turn is posted with its own id as the idempotency key, so a
watch and a read that find the same row start it once. A turn that can't start is logged as a
warning that names its item, session, profile and reason, once per reason rather than once per tick.
A turn that starts is logged at INFO.

## Considered options

- **Keep the dispatcher state process-wide** (a registry outside the module, shared by every copy).
  Rejected: it ties copies of possibly different generations to one object, and a copy reloaded
  mid-run would hand its turns to code it no longer is.
- **Start a dispatcher in every copy.** Rejected: a copy that wires no API server has no adapter to
  read run statuses from or to post through, and two dispatchers would race on one store.
- **An outside cron that calls the queue's send route.** Rejected: the work belongs to the plugin
  (AGENTS.md, Plugin first), and a route call needs the app's key.

## Consequences

- A turn any profile's hook queues starts within a few seconds of its run being free, with the app
  closed, and a restart picks up what every served profile left waiting.
- The dispatcher reads one small query per served profile every 5 s.
- A turn whose `watch` reached no dispatcher waits for the next read. ADR 0341 has every profile
  register through one copy, so a watch now reaches it and this read is the safety net.
