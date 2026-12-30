# Self-hosting

Your bots and chats already live on your own computer. This page is about hosting the last piece yourself: the web app.

**You probably don't need this.** Do it if you want Gots on your own address, or want to run a version you changed.

## What you need

- A free [GitHub](https://github.com) account and a free [Netlify](https://www.netlify.com) account. Netlify is a service that puts websites online.
- A host that already works with Gots. Do the [Quick start](quick-start.md) first.

## 1. Put the app online

1. On GitHub, open [the Gots repository](https://github.com/thehaseebahmed/hermesgots) and choose **Fork**. That makes your own copy.
2. On Netlify, add a new site and import that fork. Leave the build settings alone: they come from `netlify.toml` in the repository.
3. Wait for the first build. Netlify gives you an address, such as `https://my-gots.netlify.app`.

**Check it worked.** Open the address. You should see the Gots welcome screen.

## 2. Tell your host about it

Your host refuses websites it doesn't know. On the host, run this with your own two addresses:

```bash
hermes gots link --url https://your-host.example --origin https://my-gots.netlify.app
hermes gateway restart
```

Write the second one exactly as the browser shows it, with no slash at the end. If you add your own domain name later, run it again with the new address.

## 3. Link it in the app

Open your site and link the host, as in [the Quick start](quick-start.md#5-open-gots).

That's all. You now run every piece yourself.

## Optional: accounts

Skip this unless you want notifications through Google, a leaderboard, or public links to research. All three need an [account](account.md), and on your copy you run the accounts.

1. In Netlify, open your site's **Identity** settings and turn it on.
2. Under **External providers**, add GitHub, Google, or both.
3. Under **Registration**, choose **Invite only**. Then invite yourself. Leave it open, and anyone can make an account on your site.

For notifications through Google, you also need a free [Firebase](https://firebase.google.com) project, and an [Android app you built yourself](build-the-apps.md):

1. In Firebase, create a service account that may send Cloud Messaging messages, and download its key, a JSON file.
2. In Netlify, add an environment variable called `FIREBASE_SERVICE_ACCOUNT`. Paste the file's contents as its value.
3. Build the Android app with your project's `google-services.json`.

`GITHUB_TOKEN`, another variable you can add there, lets the leaderboard show people's pictures.

Public links to research need a second site, for the shared page. That one is only built by GitHub Actions: see [Settings for automatic builds](build-settings.md).

## Keep it current

On GitHub, open your fork and choose **Sync fork**. Netlify builds the new version by itself.

## If it doesn't work

| What you see | What to do |
| --- | --- |
| "Failed to fetch" when you link | `--origin` doesn't match your site's address exactly, or the gateway wasn't restarted. |
| You can't sign in | Identity is off, the provider isn't added, or you haven't been invited. |
| "This build of Gots has no share site to make a link on." | Your copy has no share page yet. See [Settings for automatic builds](build-settings.md). |
| Something else | [Troubleshooting](troubleshooting.md) |
