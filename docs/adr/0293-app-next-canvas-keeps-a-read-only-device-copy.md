---
status: accepted
---

# `app-next` Canvas keeps a read-only device copy and precaches its stylesheet

In `app-next`, visited Canvas pages persist a read-only device copy of their HTML, `window.canvas.data` collection rows, and widget images (in `mediaCache`), extending ADR 0113 and ADR 0149 for the new app's read-only offline model. While offline or when the host is unreachable, a visited Canvas opens from its device copy and answers `list`, `get`, `page`, and `query` calls locally, while `put`, `remove`, and host tool calls reject cleanly with a read-only offline error.

The Canvas Tailwind compiler chunk (`assets/canvas-css/**`, ~320 kB) moves into the PWA Service Worker precache so a visited Canvas renders with full styling even if the user never compiled a Canvas stylesheet before going offline. The diagram renderer (`assets/mermaid/**`, ~5 MB) stays excluded from initial precache behind its runtime `CacheFirst` route to keep install size bounded.

## Considered Options

- **Cached HTML and widget images only (no `window.canvas.data` copy):** Rejected because data-driven canvases would render empty or broken offline even after being visited.
- **Widget images only (Canvas pages online-only):** Rejected because visited canvases are one of the highest-value reference surfaces to inspect offline.
- **Precaching `mermaid` alongside `canvas-tailwind`:** Rejected because adding ~5 MB to every fresh PWA install is disproportionate compared to ~320 kB for `canvas-tailwind`.
