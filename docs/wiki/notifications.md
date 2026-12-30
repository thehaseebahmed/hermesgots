# Notifications

Gots can tell you when a bot needs an answer, finishes a job or fails, even with the app closed.

## Turn them on

1. Open **Settings › Notifications**.
2. Turn on **Notifications**, and allow them when your device asks.
3. Under **Notification Categories**, choose what's worth a buzz.

You can answer some of them straight from the notification: a request to run a command has **Allow once** and **Deny** buttons. A bot on the [gots CLI](gots-cli.md) sends notifications without these buttons, so you answer in the app.

To quiet one thread, open its options and choose **Mute notifications**.

## Which kind you get

There are three ways to reach a phone. **Delivery** in the same screen shows the ones you can use.

| Way | Works on | What it needs |
| --- | --- | --- |
| **Through this browser** | The web version | Nothing. On iPhone and iPad, [install the app to your home screen](get-the-app.md#web) first. |
| **Through Google** | The Android test app | Signing in to an [account](account.md). |
| **Through an ntfy server** | The Android app | The free ntfy app and some setup. No account. |

The Mac app can't receive notifications when it's closed.

## Set up ntfy

[ntfy](https://ntfy.sh) is a small, open source notification service. Use its public server, or run your own.

1. Install the **ntfy** app on your phone.
2. In Gots, open the bot's [profile](bot-profile.md), then **Advanced settings › ntfy**, and fill in the server. For the public one, that's `https://ntfy.sh`. Add a token only if your server asks for one.
3. Go back to **Settings › Notifications**, choose ntfy under **Delivery**, and turn it on for each bot you want to hear from.

If you'd rather use the terminal: `hermes config set NTFY_SERVER_URL https://ntfy.sh`, and the same with `NTFY_TOKEN`. A bot on the [gots CLI](gots-cli.md) keeps its server, topic and token itself, so set them in the app.

> [!NOTE]
> A notification shows a title and a line or two of the message. With ntfy, that text passes through the ntfy server. With Google, it passes through the Gots site and Google. Browser notifications are encrypted on the way.

## Nothing arrives?

- Check that your phone's own settings allow notifications for Gots, and for ntfy if you use it. Gots says **Blocked in system settings** or **Blocked in browser settings** when they don't.
- On Android, battery saving can hold notifications back. Turn it off for the app that shows them.
- On iPhone, open Gots from the home screen icon, not from a browser tab.
- Check that the bot is **Ready**. If the host is off, nothing can be sent.
