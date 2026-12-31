---
status: accepted
---

# AFK is removed

AFK — a project left to work its own GitHub issues, with its switch, sweep, claims, prompt and stored
state — is removed from the plugin. It will return later in a different design. The project board's
ready-issues read stays, under its own `project_tasks` capability, because the board's To do lane
reads those issues.

- **The plugin stops serving, sweeping, claiming, storing and prompting AFK.** `plugin/afk.py` is
  gone, with its routes (`/projects/{id}/afk` and `/afk`), its features (`afk`, `afk_switch`,
  `afk_prompt`, `afk_picks`), its sweep loop, its `on_session_end` hook, its `runs/live` stalled merge
  and its release calls on close, archive and delete. The prompt builder keeps only the base prompt,
  plan mode and the current session; `afk_prompt`, `afk_input` and `DEFAULT_PROMPT` are gone. A
  session row no longer carries a task, and a pull request no longer appends a `Closes` line.
- **The ready-issues read is advertised as `project_tasks`.** `GET projects/{id}/tasks` and
  `plugin/tasks.py` stay. Readiness counts an assignee as claimed and ignores the old `gots-got-it`
  label, since nothing writes it after AFK is gone. The app's projects host gates its issues read on
  `project_tasks`; the mock advertises `project_tasks` and keeps `/projects/{id}/tasks`.
- **Schema 104 removes AFK's stored state.** A fresh store never creates `project_afk` or `holds`
  and has no `project_sessions.task`; an upgrade drops both tables, rebuilds `project_sessions`
  without `task`, and deletes the `afk_pick_budget` and `afk_usage_threshold` settings rows.
- **The app stops carrying AFK's chat field.** `afk` leaves `CHAT_FIELDS` and `AFK_MS` is removed;
  the mock stops serving the AFK routes, its mock state and `/__mock/afk`.
- **The docs and records say so.** Current docs, the glossary and the website no longer describe AFK.
  This ADR supersedes [ADR 0011](0011-afk-dispatches-a-projects-tasks-and-answers-no-gate.md),
  [ADR 0012](0012-a-task-is-claimed-on-github-not-in-gots.md),
  [ADR 0013](0013-an-afk-session-is-created-on-the-host.md),
  [ADR 0015](0015-an-afk-claim-is-given-back-when-its-session-stops.md),
  [ADR 0022](0022-an-afk-task-is-shipped-when-github-says-so.md),
  [ADR 0025](0025-a-project-may-work-several-tasks-at-once.md),
  [ADR 0026](0026-afk-stops-picking-up-when-the-account-is-nearly-out.md),
  [ADR 0027](0027-afk-defaults-to-one-prompt-run.md),
  [ADR 0042](0042-a-bot-works-up-to-its-pick-budget-across-its-projects.md),
  [ADR 0043](0043-a-prompt-library-entry-is-picked-as-a-copy.md),
  [ADR 0110](0110-afk-works-one-prompt-run-and-the-workflow-machine-is-removed.md),
  [ADR 0150](0150-a-pick-count-is-a-number-of-places.md) and
  [ADR 0254](0254-a-developer-switch-hides-afk.md), and amends
  [ADR 0028](0028-a-prompt-is-told-in-four-sections.md) by dropping its AFK section.

## What this leaves open

- A project whose AFK switch was on stops working its tasks when the host upgrades. Its claimed
  issues keep the `gots-got-it` label and the assignee on GitHub.
- An older app build loses the ready-issues lane until it updates, since the host stops advertising
  `afk`.
