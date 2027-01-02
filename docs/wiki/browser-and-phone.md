# Lend a bot your browser or phone

A bot can look things up without any help. Lending it your own browser or a phone is for when it has to use a site you're signed in to, or an app.

You can watch while it works, and take over at any time.

## Its own browser

Every bot can open web pages in a browser on its host. Nothing to set up. It isn't signed in to anything of yours.

## Your Chrome

With this, a bot can work in tabs you lend it, in the Chrome you already use, with your sign-ins. It works through a free tool called [browse](https://github.com/anomalyco/browse).

1. Open the bot's [profile](bot-profile.md) and choose the **Devices** tab.
2. On the **Browser** card, tap **Ask Hermes to set up**. That opens a chat with the setup already written in the box. Send it, and the bot walks you through it.

While it works, you see the page in the chat. **Take over** stops the bot and gives you the page. **Hand back** lets it carry on. When it meets something only you can do, such as a sign-in, it stops and asks.

> [!WARNING]
> A bot in your browser can do what you can do there. Lend only the tabs it needs, and close your bank first.

## An Android phone

A bot can also tap and type on a real Android phone, using an app called **DroidPod**. A spare phone is best.

1. Install [DroidPod](https://github.com/HyunSeob/droidpod) 1.0 or newer on that phone and set it up. It uses [Tailscale](reach-your-host.md#tailscale), so the host needs that too.
2. DroidPod shows an address called the **MCP URL**. Copy it.
3. In the bot's profile, open **Devices**, tap **Pair a phone** on the **Phone** card, and paste the address.
4. Tap **Approve on the phone**, and say yes there.

Some apps, such as banking ones, are kept from bots. You can take over here too.

This is new, and needs plugin 0.179 or newer. See [Updating](updating.md).
