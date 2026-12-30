---
status: accepted
---

# The subagent observer answers which delegated children still run

A delegated child outlives the turn that dispatched it, so its open session row cannot say whether
it is still at work. Until now the plugin asked core's private live-subagent registry on every
poll: `GET sessions/{id}/agents` and `GET runs/live` read `_active_subagents` and its
`interrupt_subagent` to tell a child still writing after its parent's turn ended from a row a
restart left open. That module has already moved home once (`tools/delegate_tool_registry` to
`agent/subagents/registry`), so `delegation.py` carries a two-home ladder and a once-per-process
warning when a half-upgraded tree keeps both.

Hermes v1.0.8 offers a first-class replacement: `ctx.register_subagent_observer(callback)`
delivers a typed `SubagentEvent` for each child's start and stop, carrying `parent_session_id`,
`parent_turn_id`, `child_session_id` and `child_role` (with `status` and `duration_ms` on stop).
The plugin attaches one callback at register when `ctx` offers it, and answers from that live set
in memory. `children()` and `live_sessions()` no longer import the registry on an observer host,
and the ambiguity warning is retired there. A host without the observer keeps the `subagent_start`
hook and the registry ladder as before (ADR 0038, ADR 0051, ADR 0057).

The observer carries lifecycle only. It has no cancel call, and its event omits core's `sa-…`
child id, which `interrupt_subagent` is keyed by. So a card's Stop, a session's Stop and a
stopped run's fan-out still call core's per-child `interrupt_subagent` through the registry, and
the `subagent_start` hook still records the child-to-core-id pair (`subagent_agents`) on every
host. `ctx.subagent_lifecycle.cancel` is not an alternative: its handles exist only for children
launched through `SubagentLifecycleService.launch`, not for `delegate_task` children.

## Considered options

- **Read `_subagent_id` from the child's stored `model_config` and drop the `subagent_start`
  hook.** Held for a later change: it changes the stop path on both hosts, while this change keeps
  that path untouched so stop keeps working on v1.0.4 and v1.0.8 alike.
- **Use `ctx.subagent_lifecycle.cancel` for the stop.** Rejected: it takes a capability handle
  that only the lifecycle service's own launches receive, and `delegate_task` children have none.
- **Make the observer the only path.** Rejected: the plugin supports v1.0.4, which has neither the
  observer nor its event type; the fallback stays in the same module.
- **Trust the observer's stop event to write a child's ended row.** Rejected: core already owns
  that row, and a second writer would race it; the observer only removes the child from the live
  set, and the row's own end says done or stopped.

## Consequences

- `delegation.register_observer(ctx)` feature-detects `ctx.register_subagent_observer` and attaches
  `delegation.observed`; the callback only updates a locked `{child_session_id: parent_session_id}`
  map, never raises and never touches the database.
- `_live_parents()` reads the observed map when the observer is attached, else `_live_subagents()`
  over the registry ladder; `children()` and `live_sessions()` both go through it.
- `_registry_module` suppresses its "more than one subagent registry answers" warning while the
  observer is attached, because liveness no longer reads the registry there.
- A child started before the observer attached (for example across a plugin reload) is absent from
  the observed map; its card reads stopped after its parent's turn ends. That matches a restart's
  handling of an open row.
- A child that compresses rotates its session id, so its observer stop names the compression tip
  rather than the id its start named. The plugin keeps the unmatched stop briefly and reconciles it
  against the child's compression lineage on the next liveness read, dropping the entry without a
  database read on the host's stop path.
- The start hook's stop-id record and the registry's `interrupt_subagent` call remain, so a broken
  registry import still warns once per process at the first explicit stop.
