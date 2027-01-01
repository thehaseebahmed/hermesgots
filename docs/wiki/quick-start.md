# Quick start

By the end of this page, you'll have a bot on your own computer and be chatting with it from your phone.

There are five steps. The first four happen on the computer that will run your bots, called the **host**. The last one is in the app.

## Before you start

- **A computer that can stay on.** Mac, Linux, or Windows. When it sleeps, your bots sleep too.
- **A phone, tablet or second computer** to use Gots on. The same computer works too. Look at [Get the app](get-the-app.md) now and pick web, Android or Mac: today, the web version needs one extra setting in step 4.
- **A terminal.** That's the app where you type commands. On a Mac, open **Terminal**. On Linux, open your terminal app. On Windows, install [WSL](https://learn.microsoft.com/windows/wsl/install) and use its Ubuntu window, or use PowerShell.

Copy each grey box below, paste it into the terminal, and press Enter.

## 1. Install Hermes

Hermes is the program that runs your bots. On Mac, Linux or WSL:

```bash
curl -fsSL https://hermesagent.com/install.sh | bash
```

In Windows PowerShell:

```powershell
iex (irm https://hermesagent.com/install.ps1)
```

Then close the terminal and open a new one, so it learns the new `hermes` command. Set Hermes up:

```bash
hermes setup
```

It asks how you want to power Hermes, meaning which AI does the thinking. If you're offered the free start, it's the simplest choice. You can switch later with `hermes model`.

**Check it worked.** Type `hermes`, say hello, and wait for a reply. Don't go on until you get one: Gots can only show you a bot that already works. Type `/exit` to leave.

> [!NOTE]
> Already have Hermes? Run `hermes --version`. Gots needs 0.22.5 or newer; `hermes update` gets you the latest.

## 2. Add the Gots plugin

The plugin is what lets the app talk to Hermes:

```bash
hermes plugins install thehaseebahmed/hermesgots/plugin --enable
```

Hermes tells you what the plugin wants to be allowed to do, and asks. Say yes: it lets research and other jobs run on a model you choose.

**Check it worked.** `hermes plugins list` should show `gots` as enabled.

## 3. Give your host a private address

Your phone needs a way to find your computer. [Tailscale](https://tailscale.com) makes a private network between your own devices, and it's free for personal use.

1. Install Tailscale on the host **and** on your phone, and sign in to the same account on both.
2. On the host, run:

   ```bash
   tailscale serve --bg 8642
   ```

   `8642` is the door Hermes listens on. The first time, Tailscale may give you a link to turn on HTTPS. Open it and say yes.
3. It prints an address like `https://my-computer.tail1234.ts.net`. Copy it.

Prefer something else, or only want to use Gots on this same computer? See [Reach your host from anywhere](reach-your-host.md).

## 4. Set up your host for the app

Run this, with your own address from step 3. You can skip it if your host already serves its API and you plan to sign in with Hermes in step 5:

```bash
hermes gots link --url https://my-computer.tail1234.ts.net
```

It asks before it changes a setting; say yes. At the end it prints an **address**, a **key** and a square **QR code**. Leave that window open.

> [!WARNING]
> Treat the key and the QR code like a password. Anyone who has them can use your bots, and your bots can run commands on your computer.

Now start Hermes in the background, so it keeps running after you close the terminal:

```bash
hermes gateway install
hermes gateway restart
```

The **gateway** is the part of Hermes that listens for apps like Gots. Say yes if it asks to start now, or to start when you log in.

**Check it worked.** `hermes gateway status` should say it's running.

> [!NOTE]
> On WSL there may be no background service. Run `hermes gateway run` instead, and keep that window open.

## 5. Open Gots

[Get the app](get-the-app.md) for your device.

> [!NOTE]
> A host that Nous Portal runs for you (an address ending in `agents.nousresearch.com`) can't be linked yet. Gots needs a Hermes on a computer you run.

When it opens:

1. Tap **Link a host**.
2. On Android, point the phone's camera at the QR code and open the link. Anywhere else, type the **Host address**. To use its key, tap the disabled **Sign in with Hermes** button five times, tap **Sign in with API key instead**, paste the **API key** and tap **Link**. If your host has a [Hermes sign-in](bots-and-hosts.md#sign-in-with-hermes) set up, tap **Sign in with Hermes** instead.
3. Your bot appears. Tap **Next**, then pick a face and a name, or tap **Skip**.

**Check it worked.** The bot says **Ready**. Send it a message, such as "What can you do?"

If it says **offline**, or linking fails, go to [Troubleshooting](troubleshooting.md).

## What next

- [Find your way around](find-your-way.md) the app.
- [Turn on notifications](notifications.md), so you hear about it when a bot needs you.
- Try one bigger thing: a [routine](routines.md) every morning, a [research](research.md) question, or a small app on a [canvas](canvas.md).
