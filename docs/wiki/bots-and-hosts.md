# Bots and hosts

A **host** is a computer running Hermes. A **bot** is one agent on it. One host can have many bots, and one Gots app can show several hosts.

You link hosts, never single bots. Every bot on a linked host shows up by itself.

## Add a bot

In Gots:

1. Open the menu and tap the bot's name at the top. That opens the list of your bots. Choose **New bot**.
2. Give it a **Name**. You can also say **What it's for**, such as "keeps an eye on my homelab".
3. Pick the **Host** it should live on.
4. Tap **Make bot**.

Or on the host, in the terminal:

```bash
hermes profile create scout
```

It appears in Gots shortly after. You don't need to install the plugin again: the Gots plugin sets up every bot on the host by itself.

> [!TIP]
> A second bot is worth it when you want a different character, memory or set of tools, such as one for work and one for home. For a different topic, start a [thread](chat.md) instead.

## Link another host

1. On the other computer, do steps 1 to 4 of the [Quick start](quick-start.md).
2. In Gots, open **Settings › Hosts › Link a host**.
3. Enter its address and [sign in with Hermes](#sign-in-with-hermes). To use its key instead, tap the disabled **Sign in with Hermes** button five times, then tap **Sign in with API key instead** and paste its key.

Its bots join the ones you already have. The first host you linked stays your **sync server**: it keeps the bot list and settings that your devices share. It shows a **Sync server** badge in the list.

Already use Gots on another device? On the new one, link the same first host. Everything else follows.

> [!NOTE]
> Link from Hermes's own **default** profile. In any other profile, `hermes gots link` stops and says "Only the default profile links to Gots".

## Sign in with Hermes

You can link a host with the login its Hermes already has, instead of its API key: a username and password, Nous Portal, or your own identity provider. The host needs the Gots plugin and Hermes 1.0 or newer, and your device has to [reach its web interface](reach-your-host.md#sign-in-with-hermes-over-tailscale). You don't need to run `hermes gots link` first.

1. In Gots, enter the **Host address** and tap **Sign in with Hermes**.
2. Sign in on Hermes' page. You come back to Gots with the host linked.

Sometimes there is one more button to press:

- **Link**, in the Android, Mac and Windows apps, when you signed in with Nous Portal or an identity provider, or when the page was opened while you were already signed in. Another app on your device could otherwise get the sign-in without you seeing, so press it only if you started this in Gots.
- **Open Gots**, when your browser doesn't open the app by itself.

No password yet, or Hermes' web interface is off? Run `hermes gots link` on the host. It offers to set both up.

Hosts that Nous Portal runs for you (`agents.nousresearch.com`) can't be linked yet. Signing in with Nous Portal on a computer you run works.

> [!WARNING]
> Signing in gives the device the host's key. The key keeps working after you change the password or remove someone's login. To cut a device off, [make new keys](#if-you-lose-a-phone).

## Hide a bot

Open the bot's [profile](bot-profile.md) and turn off **Show in Gots**. The bot keeps working on its host. To bring it back, open **Settings › Hosts**, tap the host, and turn the bot's switch on.

## Remove things

| You want to | Do this | What stays |
| --- | --- | --- |
| Delete a bot for good | The bot's [profile](bot-profile.md), then **Delete** | Nothing. Its memory and settings go too. |
| Stop using Gots on this device | **Settings › Hosts › Forget this device** | Your bots and chats stay on the host |
| Remove Gots from a host | `hermes plugins remove gots`, then `hermes gateway restart` | Hermes and your bots |

### If you lose a phone

Its copy of your keys still works, so make new ones on the host:

1. Remove the old key:

   ```bash
   hermes config unset API_SERVER_KEY
   ```

   Every bot has a key of its own. Do the same for each other one, with its name: `hermes -p scout config unset API_SERVER_KEY`.
2. Run `hermes gots link`, then `hermes gateway restart`. New keys are made for you.
3. Link your other devices again.

## Connect other agents

Open **Settings › Hosts** and tap a host for two more things:

- **Hermes peers:** let this Hermes talk to another one, by its address and key.
- **External agents:** let your bots call other agents, or let other agents call yours.

Both are for people who already run more than one agent. You can ignore them.
