# How releases work

For maintainers, and for anyone wondering when a change reaches them.

## From a change to your screen

| Step | What happens | Who gets it |
| --- | --- | --- |
| A pull request opens | Tests run | Nobody |
| It's merged into `main` | A test version of the web app is published. If the change affects them, new Android and Mac test builds replace the ones on [the latest build page](https://github.com/thehaseebahmed/hermesgots/releases/tag/latest). | Anyone who wants the newest |
| A release is cut | The web app, the Android app, the Mac app and the Windows app are published | Everyone |

The website is the exception: merging a change to it, or to this wiki, publishes it at once.

## Versions

A release is named after the app's version, such as `v0.1.0-beta`. That number is in `app/package.json`. The plugin has its own number, such as 0.179.0, in `plugin/plugin.yaml`. The app checks that number to know which features a host has.

## Cut a release

First, give the app a new version number, in `app/package.json` and the Mac and Windows app's `app/src-tauri/tauri.conf.json`. Every release needs one, even if only the plugin changed. If the plugin changed, give it a new number too.

Then, on GitHub, open **Actions › Release › Run workflow** on `main`. It:

1. refreshes the LLMBenchmark Index scores and saves them on `main` (an incomplete export fails the refresh without replacing the snapshot);
2. checks the version numbers, and that the app doesn't need a newer plugin than the one it ships with;
3. adds the version as a tag;
4. writes the release page;
5. publishes the app, and adds each file to the page as it's built.

If one of the publishing steps fails, run that one again on the release's tag. For the web app, which Netlify refuses when the team is out of credits:

```bash
gh workflow run deploy.yml --ref v0.1.0-beta -f promote=true
```

The others are `android-release.yml`, `macos-release.yml` and `windows.yml`, without the `-f` part.

Nobody publishes the plugin: Hermes installs it straight from this repository. People get what's on `main`, which can be newer than the last release. A newer plugin has to keep working with the released app.

To install the plugin exactly as a release had it, use the command on its release page. That copy stays put: `hermes plugins update gots` won't move it.

> [!NOTE]
> Publishing a site to production uses Netlify credits, 15 each time. A release publishes two, the app and its share page. Test versions are free. That's why merges to the app don't publish it.

The full details are in [the CI notes](../agents/ci.md).
