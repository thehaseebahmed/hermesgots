---
status: accepted
---

# A sidebar tap is a visit, and Back returns to the page it was made on

ADR 0294 had every sidebar tap start a fresh branch above Main chat (or Bots in Lineup): the hub
stepped history back to that root and pushed the destination on top. Back from anything opened in
the sidebar therefore went to the root, never to the page the reader was on. The owner found this
with a canvas added to the sidebar, and asked why Back isn't the browser's (2026-12-24). Lineup
already pushed a canvas opened from its own sidebar, so the same tap went back to different pages
depending on which screen drew the sidebar.

Now a sidebar tap is a visit like a link inside a page: the destination is pushed on top of the
page on screen, its Back names that page, and Back (the page's, the browser's or Android's)
returns to it. Tapping the page already on screen does nothing. Both hubs do this, for places,
canvases in Places, sidebar threads, Search and New.

What stays from ADR 0294 is why there is a hub trail at all, and it is the reason plain
`history.back()` can't stand alone: a page opened cold (a shared link, a notification, a home-screen
shortcut, a reload with no app entries before it) has nothing in the app behind it, so its Back
would leave the app. `useHubNavigation` still puts Main chat (or Bots) beneath such a page, keeps
the depth and Back label on each entry, and steps overlays off first. Tabs, a new thread taking
its saved id, and bot switches still replace the entry.

## Considered options

- **Keep the fresh branch above Main chat.** Rejected: Back skipping the page you were on reads as
  a bug, which is how it was reported.
- **Return to the root when its own place is tapped** (Chat, Bots), as Android's bottom navigation
  does. Rejected for now: it is the same jump Back made before, only narrower. A long session builds
  a longer history; Back walks it one page at a time, as a browser does.
