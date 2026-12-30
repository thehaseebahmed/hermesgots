---
status: accepted
---

# `app-next` persists visited host answers in two IndexedDB layers

To support cold offline boots and reloads in `app-next` without scanning or duplicating cache logic across every screen, `gots-next` persists visited host data in two purpose-built Dexie layers:

- **Dedicated chat transcript tables (`sessionRows` and `sessionStates`):** Chat transcripts stream incrementally, page newest-first (`FIRST_ROWS`), and carry per-session sidecars (archived rows, subagents, todos, queue, compactions, failures, thinking, and unsent drafts). Dedicated indexed tables keep streaming flushes bounded and allow instant newest-page hydration on open.
- **One shared bounded host-answer table keyed by `(host, kind, id)`:** Per-host plugin capabilities (`pluginInfo`), host lists and item details (Meetings, Research, Canvas lists, Shelf), single host reads (Projects, Code, Routines, Profile and all subpages including WebBridge, Host Detail, Sub-Agent sheet), and visited text/markdown/code/Shelf documents share one LRU-bounded table (by byte size and entry count). Persisting `pluginInfo` here prevents capability gates from collapsing to `false` on cold offline boot, and unifying all non-chat reads behind one cache-aware contract ensures a failed background refresh retains the device-held copy instead of masking it with an error.

Large audio and video streams (meeting audio playback, video clips) stay online-only. Deleting a bot, unlinking a host, or forgetting the device cascades across both layers and `mediaCache` so no orphaned data remains; a host's rows go with the last bot that host still links, since they are keyed by its address rather than by a bot.

## A read stands off a host that stopped answering

`AGENTS.md` holds that "a cooldown starts only when the route is missing (`lacksRoute`), never on any failure". This layer is the one exception, and it is narrow: a host that answered nothing at all — a timeout or a dropped connection, never a refusal — is not asked again for `AWAY_HOLD_MS` (30 s), counted from its last failure, so that opening a page of rows on a host that has gone does not spend a read's timeout on each of them. The state a screen words as *offline* still stands until the host answers; the hold is only about trying again, and coming back online clears it. Every other cooldown in the app keeps the rule as written.

## Considered Options

- **Separate Dexie table per feature:** Rejected because Meetings, Research, Shelf, Projects, Routines, Profile, and `pluginInfo` all share the same key-value LRU eviction, stale retention, and cascade-delete behavior.
- **Service Worker HTTP response caching for Hermes API JSON:** Rejected because Bearer-authenticated multi-host responses require host-scoped cascade deletion on bot removal, structured per-item lookups for uncached empty states, and local Canvas data queries.
