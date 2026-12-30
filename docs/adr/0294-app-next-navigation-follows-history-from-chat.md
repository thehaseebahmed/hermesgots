---
status: accepted, sidebar branch superseded by 0325
---

# `app-next` page Back follows browser history, with Main chat at the root of sidebar entries

In `app-next`, browser history is the record of visited pages. Each page's Back control pops one
entry, so it returns exactly where the reader came from instead of a hard-coded parent. Links inside
a page push over what opened them; opening anything from the sidebar — a place, thread, All threads,
Workshop item, Search, Settings, a new thread or code session — starts a fresh in-app branch above
the bot's Main chat and pushes the destination on top of it. Drilling from there pushes further and
Back retraces the same path, ending on Main chat. Direct links and reloads get Main chat beneath them
without discarding browser entries from before the app. Tabs, a new thread acquiring its saved id,
and bot switches replace the current entry rather than adding a step.

`useHubNavigation` in `src/lib/hub-navigation.ts` stores the branch root, depth and Back label on the
history entry itself (`hubTrail`), so reload and Forward preserve the path. Full-page drills —
routine runs at `routines/run/<id>` and Shelf answers at `shelf?ask=<id>` — are addressed or pushed
rather than held only in component state. Overlays keep their own entries (`overlay-back.ts`) and
are dismissed before a page navigation resumes. Android's back press follows the same overlay-first
order, then steps history while an earlier entry exists.

## Considered Options

- **Keeping per-screen fallback parents (`fromBoard`, `settingsStep`, `overChat`).** Rejected: each
  screen guessed the opener from local state, so a drill could skip the page that actually opened it
  and a sidebar selection inherited the old branch above Chat.
- **Using `history.back()` for every Back control.** Rejected: a cold link has no visited parent in
  the app, so the reader would leave the app instead of returning to Main chat.
- **Recording a fresh root entry without preserving external history.** Rejected: replacing the
  first in-app entry keeps earlier browser history intact and still makes Back land on Main chat.

This rule applies to `app-next`; the deprecated `app/` keeps its own navigation records.
