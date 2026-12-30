# Settings for automatic builds

This repository uses GitHub Actions to test, build and publish Gots. If you have a fork and want it to do the same, this is every setting it reads.

**Most forks need none of these.** Letting Netlify build your site, as in [Self-hosting](self-hosting.md), works without them.

## How to add one

On GitHub, open your fork's **Settings › Secrets and variables › Actions**.

- A **secret** is hidden after you save it. Use it for passwords and keys.
- A **variable** stays readable. Use it for addresses and names.

Some values are built into the app: `SHARE_URL`, `SHARE_CANDIDATE_URL`, `SENTRY_DSN` and the site addresses. Changing one of those does nothing until the next build.

> [!NOTE]
> `MEMENTO` in some names is what Gots was called while it was being built. A **candidate** is a test version of a site, published at its own address on every change.

## Publish the web app

| Name | Kind | What it is | Without it |
| --- | --- | --- | --- |
| `NETLIFY_AUTH_TOKEN` | Secret | Lets GitHub publish to your Netlify account | Nothing is published |
| `NETLIFY_SITE_ID` | Secret | Your app site's ID on Netlify | The app isn't published |
| `MEMENTO_SITE_URL` | Variable | Your app site's address | The app and share page checks fail, and the Mac app can't sign in |
| `MEMENTO_CANDIDATE_URL` | Variable | The test version's address: `https://candidate--<app site>.netlify.app` | Test builds use your main site, and there's no test share page |

## Share research by link

Shared research opens on a site of its own.

| Name | Kind | What it is | Without it |
| --- | --- | --- | --- |
| `NETLIFY_SHARE_SITE_ID` | Secret | The share site's ID on Netlify | New links open nothing |
| `SHARE_URL` | Variable | The share site's address | The app's checks fail |
| `SHARE_CANDIDATE_URL` | Variable | The test version: `https://candidate--<share site>.netlify.app` | Sharing from a test version says "This build of Gots has no share site to make a link on." |

## Publish the website

This is [hermesgots.dev](https://hermesgots.dev), including this wiki. It isn't the app.

| Name | Kind | What it is | Without it |
| --- | --- | --- | --- |
| `NETLIFY_WEBSITE_SITE_ID` | Secret | The website's ID on Netlify | The website isn't published |
| `PUBLIC_COMMUNITY_URL` | Variable | Your app site's address, where the leaderboard gets its numbers | The leaderboard shows example data, and says so |

## Build the Android app

Without any of these, you still get an app, unsigned and without notifications through Google.

| Name | Kind | What it is | Without it |
| --- | --- | --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Secret | [Your signing key](build-the-apps.md#an-app-you-can-update-and-share), turned into text with `base64` | The app is unsigned |
| `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | Secrets | The passwords and name you gave that key | The app is unsigned |
| `FIREBASE_GOOGLE_SERVICES` | Secret | `google-services.json`, as it is or as `base64` | No notifications through Google |
| `FIREBASE_SERVICE_ACCOUNT` | Secret | A Firebase service account's JSON key | Testers don't get builds |
| `FIREBASE_APP_ID` | Variable | The app's ID in Firebase | Testers don't get builds |
| `FIREBASE_TESTER_GROUPS` | Variable | Who gets every test build | The group named `testers` |
| `FIREBASE_RELEASE_TESTER_GROUPS` | Variable | Who gets each release | Nobody |

## Build the Mac app

| Name | Kind | What it is | Without it |
| --- | --- | --- | --- |
| `MAC_SIGNING_CERTIFICATE`, `MAC_SIGNING_CERTIFICATE_PASSWORD` | Secrets | A certificate you make with `app-next/scripts/mac-signing.sh make`. It lets a Mac remember what it allowed Gots to do | Each update asks for permissions again, and no release is built |
| `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Secrets | The key that proves an update is yours. Make it with `tauri signer generate` | No release is built, and the Latest channel gets nothing |
| `TAURI_UPDATER_PUBKEY` | Variable | The public half of that key | The app doesn't update itself |

## Crash reports

| Name | Kind | What it is | Without it |
| --- | --- | --- | --- |
| `SENTRY_DSN` | Variable | A [Sentry](https://sentry.io) project's address. Only the previous app reads it | Nothing is reported |
| `SENTRY_AUTH_TOKEN` | Secret | Lets a build send Sentry the files that make its reports readable | Reports are harder to read |

The plugin has its own, `GOTS_SENTRY_DSN`. Set it on the host with `hermes config set GOTS_SENTRY_DSN …`, not on GitHub. It needs the `sentry-sdk` Python package.

## Not in this list

- `GITHUB_TOKEN` inside a workflow is made by GitHub for each run. You don't add it.
- `BENCHLM_DATA_KEY` updates a table of model scores. A fork doesn't need it.

**Adding a new setting to a workflow?** Add it here in the same pull request: what it is, and what happens without it.
