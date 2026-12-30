# How releases work

For maintainers, and for anyone wondering when a change reaches them.

## From a change to your screen

| Step | What happens | Who gets it |
| --- | --- | --- |
| A pull request opens | Tests run | Nobody |
| It's merged into `main` | A test version of the web app is published. If the change affects them, new Android and Mac test builds replace the ones on [the latest build page](https://github.com/thehaseebahmed/hermesgots/releases/tag/latest). | Anyone who wants the newest |
| A release is cut | The web app, the Android app and the Mac app are published | Everyone |

The website is the exception: merging a change to it, or to this wiki, publishes it at once.

## Versions

A release is named after its date, such as `v2026.09.17`. The plugin also has its own number, such as 0.179.0, in `plugin/plugin.yaml`. The app checks that number to know which features a host has.

## Cut a release

On GitHub, open **Actions › Release › Run workflow** on `main`. It:

1. checks that everything that changed has a new version number, and that the app doesn't need a newer plugin than the one it ships with;
2. adds the date as a tag;
3. publishes the parts that changed;
4. writes the release page.

If one of the publishing steps fails, run that one again by hand on the tag. The release page says which.

Nobody publishes the plugin: Hermes installs it straight from this repository. People get what's on `main`, unless they ask for a release:

```bash
hermes plugins install thehaseebahmed/hermesgots/plugin --ref v2026.09.17 --enable
```

> [!NOTE]
> Publishing a site to production uses Netlify credits, 15 each time. Test versions are free. That's why merges to the app don't publish it.

The full details are in [the CI notes](../agents/ci.md).
