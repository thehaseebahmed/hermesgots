---
status: accepted
---

# A release is named after the app's version

A release was a dated tag, `v2026.09.17` ([ADR 0004](0004-a-release-is-a-dated-tag-on-main.md)). People
know the app by the version it shows, and the first release is to be called `v0.1.0-beta`, so a
release now takes that version as its name.

## Decision

1. **The tag is `v` and `app/package.json`'s version.** The Release workflow takes no input, so the
   name can't disagree with the app inside it.
2. **Every release needs a new app version,** newer than the last release's, even when only the plugin
   changed. The plugin keeps its own number, which has to be newer too if its code changed.
3. **Every release publishes the app:** the production deploys of the app and its share page, the APK,
   the Mac's files and the Windows installer. A new app version is a new
   app, so there is no release that leaves it alone.
4. **A release is always a full GitHub release,** `-beta` or not. The Mac's Stable channel reads
   GitHub's newest full release ([ADR 0311](0311-the-mac-app-updates-itself-from-github-releases.md)),
   and a pre-release would leave it with no feed.
5. **Only `release.mjs` knows what a release tag looks like.** The workflows that build a tag ask it,
   and it refuses a tag that isn't its own app's version.
6. **The plugin has one channel, `main`.** Hermes installs and updates a plugin from the repository's
   default branch, so a host can run a newer plugin than the released app was built with. That is
   allowed: the app is the way in, so what it doesn't know of is never reached, and a plugin change has
   to keep working with the released app.

## Considered options

- **Type the version when running the workflow.** Rejected: it could differ from the app's.
- **Keep dated tags, and put the version in the title.** Rejected: the tag is in
  every download's address, so the date would still be the name people use.
- **A Stable channel for the plugin,** from a second repository or a `stable` default branch. Put off:
  either adds upkeep to every release or every clone, for a mismatch nobody has hit yet.

## Consequences

- A release for a plugin fix costs two production deploys, the app's and the share page's, at 15
  credits each. Hosts get the fix from `hermes plugins update` without one.
- The app can offer a plugin update that is newer than the last release.
- The release page installs the plugin by commit, since `--ref` takes only a full commit SHA.
- GitHub shows a beta as the latest release, with no pre-release label.
