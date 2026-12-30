---
status: accepted
---

# `app-next` fetches a canvas's libraries the first time a canvas asks, never at install

The service worker precached every built chunk outside mermaid and the canvas Tailwind compiler. That
included the libraries a canvas page can ask for (three, d3, Chart.js, Leaflet, Alpine, Day.js, lucide's
UMD build) and the whole lucide icon set a canvas's home-screen shortcut draws from: about 2.4 MB of the
4.9 MB install, downloaded by every phone whether or not it ever opened a canvas.
`scripts/check-canvas-library-chunks.mjs` already held each library to a chunk of its own, fetched only by
the canvas route. It didn't look at the worker, which fetched them all anyway.

**So what only a canvas asks for lives under `assets/canvas-libraries/`, which the precache skips. One
`CacheFirst` route keeps what a canvas fetched.** The path and the rule for which chunks go there are in
`app-next/src/lib/canvas-library-chunks.ts`. The namer in `vite.config.ts`, the worker's ignore and its
route, and the gate all read them from there. A chunk goes under the path only when every module in it is
a `?raw` library source or the lucide package, so a chunk with any of the app's own code stays in the
precache.

**A visited canvas still draws offline (ADR 0293).** To draw once, a canvas had to fetch its libraries, so
they are in the route's cache before it is ever opened offline. The route keeps them with no age limit,
and its `maxEntries` leaves room for every library at once plus a release's new copies. A canvas never
loses a library to another one or to the calendar. The gate checks that room against the build.

**The gate reads the built worker.** No library chunk sits outside the path, nothing under the path is
precached, and exactly one cache-first route answers it with room for all of them. Mermaid's gate reads
the worker the same way, through `scripts/chunks.mjs`.

## Considered options

- **Keep precaching them:** rejected. Most phones never open a canvas, and the install doubled for them.
- **An age limit on the route, like mermaid's:** rejected. A canvas visited long ago would lose its
  libraries offline, which ADR 0293 promises it doesn't.
