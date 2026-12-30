# The website is built and deployed from GitHub Actions, and a pull request gets a preview

The website was the repo's one site Netlify still built from a Git push: a merge to `main` touching
`website/**` was a Netlify build, which on this plan is a production deploy — 15 credits, and the one
call a team out of credits is refused (ADR 0003's pricing paragraph applies to every site on the
account). The refusal landed in Netlify's build log, where nothing in CI ever read it, because the
website's only GitHub gate was the pull request's build job and Netlify's own state never showed up
on GitHub. So a merge could silently stop shipping the site, and only someone reading the Netlify
dashboard would know. Two builders for one site would race anyway, which is why the app's site gave
its Git builds up first (ADR 0003).

**A merge publishes the site.** `.github/workflows/deploy-website.yml` starts on a merge touching
`website/**`, calls the Tests workflow as its gate — narrowed to the website area (`areas: website` in
the call, so a website merge never carries the app's gates) — and publishes the `website/dist` that
run built (uploaded as an artifact `website-dist`, downloaded again rather than rebuilt) as a
**production deploy** (`--prod`, `--no-build`) on the site's own site. The live URL serves the merge
when the run ends. There is no candidate and no hand-run publish: the website has no releases, so
**the merge is the release**.

**Why direct publication, where the app publishes by hand.** ADR 0003 rejected promoting a candidate
by hand for the app because of how Netlify Identity signs a user in: the identity service mints its
OAuth `state` with a `site_url` that follows the deploy it serves, so a promoted branch deploy
returns sign-in to its own URL and production stays signed out — which is why the app publishes
through a production deploy run by hand, and why hand-promotion is not an option there. The website
never touches Identity: its only Netlify-side machinery is the waitlist form and the leaderboard's
reads of the app site's function. There is nothing to protect from a published URL, and nothing that
needs a person's decision between merges — so the app's candidate/promote shape is deliberately not
copied, and the workflow has no `promote` input or publish job.

**The credits are the same as before.** A production deploy is the call Netlify's credits are spent
on (15), and Netlify's own Git build of each `website/**` merge was already a production deploy that
spent them — with the difference that a refusal (the team out of credits) landed in Netlify's build
log where no gate could see it. Here it fails the workflow, visibly, on the merge that needed it.

**A pull request gets a preview.** The workflow also runs on `pull_request` events touching
`website/**`, builds its own copy and deploys it aliased `deploy-preview-<PR number>` — the same
subdomain shape Netlify's own deploy previews use — and posts the URL on the PR, updating that one
comment in place on every push. Alias deploys are free, and the CLI's own docs record that `--alias`
"doesn't create a branch deploy", so a preview per pull request spends nothing and carries no
branch-deploy plan limit. The preview waits for the gate: the preview job needs the Tests call, so
the URL lands on the PR only after the website build passed. It is a second build of the same commit —
an artifact cannot cross workflow runs, and running beside the gate is cheaper than merging the two —
which is already how `storybook.yml`'s builds on the app's site work.

The Netlify side keeps what it cannot keep from the repo side, and little of it is manual: the website
site's Git builds have to be stopped, so this repo is its only builder (as for the app, ADR 0003), and
the site id is its own site's, so a new secret `NETLIFY_WEBSITE_SITE_ID` exists beside the
`NETLIFY_AUTH_TOKEN` the deploy reuses. The site's build-time environment moves into the repository
instead: the leaderboard's `PUBLIC_COMMUNITY_URL` — the app deployment's base URL — becomes a
repository variable of that name, fed to every build the workflows make, and no URL is baked into the
site's source.

## Considered options

- **Deploy a candidate and publish it by hand, as the app does.** Rejected: the website has no
  releases and no sign-in — a merge is its release, and a hand step would only hold the site behind a
  gate that already passed. `--prod` on the merge is what the site wants; the app's hand-publish
  exists for its Identity, not as a template.
- **Keep Netlify's Git builds and only add previews.** Rejected: it is the two-builder race this repo
  already refused for the app, a production deploy each merge, and a refusal that lands where no gate
  can see it. Stopping the builds is also what makes the preview comment the repo's to write, in place
  of Netlify's own.
- **A `promote` input and publish job, as the app's workflow has.** Rejected: nothing is published
  by hand on this site, so a promote path would exist for nothing. The app's publish job exists
  because hand-promotion is unusable over there and its merges must not move production.
- **Deploy from the Tests workflow's website job.** Rejected on ADR 0003's own ground: the gate and
  the deploy stay separate, so a deploy remains a workflow whose changes are reasoned about as deploys.
- **Preview the gated artifact.** Rejected as impossible, not as a choice: an artifact uploaded in a
  Tests run cannot be downloaded in a Deploy run's pull-request execution, and every website PR runs
  both workflows.
- **Reuse the app's `NETLIFY_SITE_ID`.** Rejected: the website is a site of its own
  (ADR 0154's counterpart — storybook reused the app's ids because it lives on the app's site; the
  website does not), so a second site id is new information a secret has to carry.

## Consequences

- Netlify's Git builds are off for both sites; the repo is the only builder of either. Until the
  website site's builds are stopped, a merge has two builders racing for it — this is the one manual
  step with teeth, and it has to land with or before the workflow merge.
- A merge touching `website/**` is gated by the same suite a pull request runs: `tests.yml`'s website
  job answers both triggers now (its own `pull_request` run, and the call from the deploy workflow,
  which names the website area with `areas: website` so the run carries the website build and nothing
  else), and the deploy workflow uploads the build for anything but a pull request, the way the app's
  `app-next-dist` handoff does. `deploy.yml`'s call names the `app-next` and `share` areas the same way, so neither deploy
  re-runs the gates of an area it doesn't ship; a CI change is still exercised by every area on the
  pull request that makes it.
- `tests.yml`'s own push trigger gives `website/**` up — it is the deploy workflow's trigger that owns
  it now, with its file beside `deploy.yml` in the exclusions — so one push is tested once, and a push
  touching both sites runs both Deploy workflows, each gating its own area: the same gates an
  `app-next/**`-and-`plugin/**` push runs, split across two runs rather than doubled in each.
- The waitlist form still works: Netlify's form detection runs at deploy time over the static HTML,
  so a CLI deploy is processed like a Git build's. Submissions made from a preview URL land on the
  same form as production's.
- `netlify deploy` builds the project first unless `--no-build` (its reference: "Builds your project
  locally (unless –no-build or –remote is specified)"). This workflow's deploy jobs install no build
  toolchain — the deploy's bytes are the gate's artifact and the preview's are its own build step —
  so the flag is on both deploys. The first merge's deploy ran without it, re-ran
  `netlify.toml`'s `pnpm build` on a runner without pnpm, and failed `127` before uploading anything;
  the preview deploys had carried the same latent double-build unnoticed, because their job installs
  pnpm for its own build.
- `PUBLIC_COMMUNITY_URL` is the leaderboard's only configuration: a repository variable of that name
  (the app deployment's base URL — `https://app.hermesgots.dev`, measured live in this session; the
  site itself is at `hermesgots.dev`, which serves no functions). A build without it — a fork's run,
  the variable unset — ships the board's marked sample data rather than a broken page: that fallback
  is the site's own client behaviour, and `astro dev` starts there too, so an offline session builds
  quietly.
- A fork's pull request fails its preview deploy visibly, where secrets are absent from the event —
  the same shape `storybook.yml`'s pull-request deploys already have. No deployment leaks.
- Rollback: re-run a failed run from the Actions UI, or publish an older deploy from the site's
  deploys page (or Netlify's own rollback) — a published deploy that turned out wrong is repaired by
  publishing the previous one, which production deploys retain.
- A website merge spends 15 credits — a production deploy — which is exactly what Netlify's own Git
  build of the same merge spent before. The difference is where a refusal lands: here it fails the
  workflow visibly, on the merge that needed the deploy.
