# app-next is the app; the old app and `candidate-next` are retired

**Status:** accepted

The new app (`app-next/`) was built beside the old one (`app/`) with its own deploy workflow
(`deploy-next.yml`) and its own Netlify branch alias (`candidate-next`). The old app kept the
`candidate` alias, the production promotion and the tag release, and both apps shared the legacy
Netlify functions and the share page under `app/`.

`app-next/` is now the app. `.github/workflows/deploy.yml` ships `app-next/dist` to the app site:
a merge to `main` (touching `app-next/**`, `app/**` for the functions and share page, or
`netlify.toml`) or a hand-run on a branch without `promote` deploys an unpublished branch deploy
aliased `candidate` with `app/netlify/functions`, and `promote` on `main` (or on a release tag)
publishes a production deploy of the same tested artifact. `.github/workflows/deploy-next.yml` is
deleted and the `candidate-next` alias is retired.

The old app is deprecated and is no longer published: `.github/workflows/deploy.yml` deploys no
`app/dist`, and `.github/workflows/android-release.yml` builds the app's release APK from
`app-next/` instead of `app/`. `app/` remains in the repository for the legacy Netlify functions
(`app/netlify/functions`), the share page, the one-time migration and their own tests, and a
deploy still redeploys the site when those change.

A release tracks the app under `app-next/`: `.github/scripts/release.mjs` reads
`app-next/package.json` for the version and `app-next/src/lib/plugin-version.ts` for the plugin
floor, and a release moves the app when `app-next/**` changed since the previous dated tag. The
release dispatches `deploy.yml` with `promote` on and `android-release.yml`, both of which now ship
`app-next/`. The tests workflow's `share` area and job build the production share page
(`app/dist-share`) for the deploy's promotion, while `app-next` stays the app's own build.

`netlify.toml` builds `app-next/` from the repository root and points the functions directory at
`app/netlify/functions`, because Netlify does not allow a functions directory outside the base
directory and the legacy functions and share page still live in `app/`.

## Considered options

- **Keep `deploy-next.yml` beside `deploy.yml`.** Rejected: two workflows would deploy one site and
  the same `candidate` alias, racing on every merge.
- **Delete `app/` with its deploy.** Rejected: the Netlify functions, share page and one-time
  migration still live there and are still served by the app site.
- **Move the functions into `app-next/` first.** Rejected as out of scope for retiring the deploy;
  the functions stay where both apps and the migration already read them.
- **Stop releasing the Android APK.** Rejected: the app's release workflow moves to `app-next/` with
  the same signing, versioning and tester distribution rules; only the old app's build is retired.

## Consequences

- One staging alias (`candidate`) serves the app; `MEMENTO_CANDIDATE_NEXT_URL` is no longer read by
  `android.yml` — its tester build signs in through `MEMENTO_CANDIDATE_URL`, falling back to
  `MEMENTO_SITE_URL`.
- Every deploy of the app site carries the legacy functions from `app/netlify/functions` and can
  stage or publish the share page from `app/dist-share`.
- Amends [ADR 0003](0003-deploys-are-built-in-github-actions-and-promoted-by-hand.md) (the app build
  and promotion are `app-next/`) and [ADR 0004](0004-a-release-is-a-dated-tag-on-main.md) (the
  released app artifact is `app-next/`).
