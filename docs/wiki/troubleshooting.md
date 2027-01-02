# Troubleshooting

Find what you see, and try the fix next to it. Most problems are one of three things: the host is off, Hermes isn't running, or the address is wrong.

## Start with these three checks

Run them on the host, in the terminal:

```bash
hermes gateway status
hermes plugins list
hermes gots status
```

1. The first should say the gateway is **running**. If not, run `hermes gateway restart`.
2. The second should list `gots` as **enabled**. If not, run `hermes plugins enable gots`, then `hermes gateway restart`.
3. The third shows the address you saved. Open that address in the browser of the device that has the problem. A short error, such as "not found", means the address works. A page that never loads means it doesn't.

## Linking a host

| What you see | What to do |
| --- | --- |
| `gots: command not found`, or Hermes doesn't know `gots` | The plugin isn't installed or enabled. Do [step 2 of the Quick start](quick-start.md#2-add-the-gots-plugin). |
| "Only the default profile links to Gots" | You're in another profile. Run `hermes -p default gots link`. |
| The app can't connect, or says "Failed to fetch" | On the web, the address has to start with `https://`. See [Reach your host](reach-your-host.md#why-it-has-to-be-https). |
| Same, and the address is already `https://` | Your host doesn't know the website you're using. Link again with `--origin`, as shown in [Get the app](get-the-app.md). Restart the gateway after. |
| The key is refused | Copy the whole key, with no spaces. Or run `hermes gots link` again and use the new QR code. |
| "This host can't hold sync. Update the Gots plugin." | Run `hermes plugins update gots`, then `hermes gateway restart`. |
| "This host is synced with another server" | You linked this host from somewhere else first. On this device, link the host that was linked first there. |
| No QR code, only an address and a key | Your terminal can't draw one. Type the two into the app instead. |

## Signing in with Hermes

| What you see | What to do |
| --- | --- |
| "Signing in needs Hermes 1.0 or newer" | Run `hermes update` on the host, or link with the key. |
| "This host has no Hermes sign-in" | Run `hermes gots link` on the host and set a password, then run `hermes gateway restart`. |
| "Hermes' web interface is off or private" | Run `hermes gots link` on the host, or set it up [over Tailscale](reach-your-host.md#sign-in-with-hermes-over-tailscale). |
| "Couldn’t open the sign-in page" | Check that this device has a connection, and that the host's sign-in page loads in its browser. If it doesn't, correct `hermes config set webapp.public_url` on the host, then run `hermes gateway restart`. |
| "This host cannot sign in with Hermes" | Run `hermes plugins update gots`, then `hermes gateway restart`. A Gots CLI host has no Hermes sign-in, so use its key. |
| "This device couldn’t keep the sign-in" | The browser's storage is full or blocked. Free it, or link with the QR code or key. |
| "Couldn’t reach the host. Check the address, and that Gots is installed on it." | Open the address in your device's browser. If it loads, install or update the plugin, then restart the gateway. A web app you host yourself also needs `hermes gots link --origin`. |
| "Hosts on Nous Portal can’t be linked yet." | Nous Portal runs only Hermes' web interface for you, which Gots can't use yet. Link a Hermes on a computer you run. |
| "Run `hermes gots link` on this host, then try again." | The address you typed and the sign-in page's address have different names. Type the host's address with the same name, or run `hermes gots link` on the host. |
| The sign-in page never loads | The host's sign-in address is wrong or out of reach. Correct it with `hermes config set webapp.public_url`, then restart the gateway. |
| The page stays open after you sign in | Tap **Open Gots**. |
| "Gots can't link from this Hermes page" | This Hermes page can't give a sign-in code. Link with the QR code or API key. |
| "Start the sign-in again on this device" | The sign-in was started somewhere else, or took too long. Start it again here. On an iPhone, a Gots you added to the Home Screen may not get the sign-in back: use the key. |

## A bot is offline

Its face turns grey. Your messages aren't lost, but nothing runs until the host is back.

1. Is the computer on, awake and online? Many laptops sleep when the lid closes.
2. Did you link and not restart? Run `hermes gateway restart`.
3. With Tailscale, is it switched on at both ends? `tailscale status` on the host lists your devices.
4. Did the computer restart? `hermes gateway install` makes Hermes start by itself from then on.

## Messages

| What you see | What to do |
| --- | --- |
| **Not sent** under your message | The host was out of reach. Tap **Try again** when the bot is back. |
| "Rate limited by the provider" | The AI company is asking you to slow down, or your plan is used up. Wait, or switch [models](bot-profile.md#how-it-thinks). |
| An error about a key or credits | The provider's key is wrong, or the account is out of credit. Fix it in the bot's profile, under **Providers**. |
| The bot answers in the terminal but not in Gots | The gateway is still running with old settings. Run `hermes gateway restart`. |

## A feature is missing or greyed out

It usually needs a newer plugin. Run `hermes plugins update gots`, then `hermes gateway restart`. [Updating](updating.md) lists what needs which version.

## Something else

- **Notifications:** see [Nothing arrives?](notifications.md#nothing-arrives)
- **Code:** see [If it doesn't work](code.md#if-it-doesnt-work)
- **Dictation:** see [If nothing happens](dictation.md#if-nothing-happens)

Still stuck? `hermes doctor` checks Hermes itself. Then ask on [Discord](https://discord.gg/ZfHdrEPVA), or [open an issue](https://github.com/thehaseebahmed/hermesgots/issues). Say which device you're on, what you did, what you saw, and what the three checks at the top said. Leave out your key and your QR code.
