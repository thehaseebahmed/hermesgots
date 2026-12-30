---
status: accepted
---

# One app lives in `app/`

The old app is deleted, and the app that replaced it, `app-next/`, is now `app/`. It holds everything
the site ships: the web, Android, Mac and Windows app, the Netlify functions and the share page.

## Decision

1. **The app site is one package.** `app/` has the functions (`app/netlify`), the share page
   (`app/src/share`, `app/share.html`, `app/vite.share.config.ts`) and one lockfile. `netlify.toml`
   builds `app/` and serves `app/netlify/functions`.
2. **The share page draws with the app's own research workspaces.** Its address, its links and the
   version 1 envelope stay as they were, and `app/scripts/fixtures/share-v1/` holds one envelope per
   type that must keep drawing. `app/src/lib/share-format.ts` holds the writer and the reader. The page
   offers only what a share holds: no control that asks a host for more, and no map, whose tiles the
   page's policy refuses.
3. **Nothing is imported from the old app.** The one-time import and the `sync` function are removed.
   An account can still be told it left old sync documents behind, and can forget them.
4. **The fake Hermes server stays; the browser flows go.** `pnpm mock` runs the app without a real
   host. The end-to-end registry, its nightly run and its audit drove only the old app. Tests are unit
   and component tests until a flow is written for this app.
5. **The plugin no longer tells a chat about the component library.** Only the old app drew it, so the
   `openui` section, its switch, its routes and its feature are removed. `plugin/canvas_guide.py` keeps
   the canvas's guide, the bundled skills and the review hook.
6. **CI has one app area.** `checks.sh app` runs the app's gates and the share page's, and the areas are
   `app`, `plugin`, `website`, `native` and `ci`.

## Consequences

- Someone who never opened the newer app sets up their bots again by linking their host.
- What only a real browser can show, layout above all, has no automatic check.
- `gots-next` stays in the device database and the local storage keys: renaming them
  would sign out every device and drop what it keeps.
- Paths in earlier records name the folders as they were.
- Supersedes [ADR 0297](0297-app-next-is-the-app-and-old-app-publishing-is-retired.md) where it keeps
  `app/` for the functions, the share page and the migration, retires the sweep in
  [ADR 0029](0029-the-e2e-registry-runs-nightly.md), and retires the component library in
  [ADR 0032](0032-the-component-library-is-written-once-and-told-by-the-host.md).
