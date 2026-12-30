---
status: accepted
---

# Bundled skills stay out of automatic background reviews

Gots bundles four craft skills as versioned plugin content in `plugin/skills/` — `canvas-craft`,
`impeccable`, `web-design-guidelines` and `transitions-dev` — which `openui._register_skills` hands
to Hermes on every load. They ship and update with the plugin, so an automatic background review
must not edit them. Hermes runs `pre_background_review` before an automatic memory/skill review so a
plugin can opt its bundled skills out, and `{"action": "skip_skills"}` is the documented answer.

**The plugin registers that hook and answers `{"action": "skip_skills"}` while a bundled skill sits
under `skills/`.** A profile without a bundled skill answers `None` and is left alone. The hook is
feature-detected against `hermes_cli.plugins.VALID_HOOKS` and is not registered on an older Hermes,
which stores an unknown name and logs a warning. A user-run `/refine` never fires it, and the
handler never raises. On Hermes v1.0.8 plugin skills are registered read-only and are not copied
into `~/.hermes/skills/`, while `skill_manage`'s lookup scans profile skill directories, so today
this is the host's explicit opt-out (and stays right if that lookup widens).

## Considered Options

- **Turn Hermes's automatic review off for a Gots bot.** Rejected: it would also drop memory review,
  which Gots has no reason to block.
- **Answer `skip_skills` only when `review_memory` is false (a skill-only review).** Rejected: the
  payload cannot tell a combined review from a memory-only one, so a combined review would still be
  free to rewrite the bundled skills.
- **Ask Hermes upstream for a per-skill opt-out.** Deferred: the hook applies per review, and the
  trade-off below is cheaper than leaving the bundled skills unprotected meanwhile.

## Consequences

- Automatic reviews no longer run their skill half in a profile where Gots' bundled skills are
  present — the hook applies per review, not per skill. That is the cost of protecting the four.
- Memory is reviewed on a memory-only or combined automatic review: the first runs as before and
  the second runs memory-only. A skill-only review is skipped whole, since it has no memory half.
- On Hermes before v1.0.5 the plugin registers no hook, logs no warning and behaves as before.
