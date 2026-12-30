# Updating

There are three things to keep current: the app, the plugin and Hermes. Update the plugin and the app at about the same time, since new features often need both.

| What | How |
| --- | --- |
| **The web app** | Close and open it again. It fetches the new version by itself. |
| **The Mac app** | It updates itself. **Settings › Updates** picks **Stable** (each release) or **Latest** (every change). |
| **The Android app** | It updates itself. **Settings › Updates** picks **Stable** (each release) or **Latest** (every change). Android's installer asks before replacing it and may ask you to allow installs once. |
| **The Windows app** | Download [the newest release](https://github.com/thehaseebahmed/hermesgots/releases/latest) and run the installer again. |
| **The Gots plugin** | On the host: `hermes plugins update gots`, then `hermes gateway restart`. |
| **Hermes** | On the host: `hermes update`. |

You can see the plugin's version in **Settings › Hosts**, on the host's page. When it says **Update available**, or a banner says the plugin is out of date, run the plugin line above.

> [!NOTE]
> `hermes gateway restart` pauses your bots for a moment. If one is busy, Hermes asks before it interrupts.

## Which plugin version does a feature need?

Most features just need a recent plugin. These are the newer ones:

| Feature | Plugin |
| --- | --- |
| The app itself | 0.141 or newer |
| [Shelf](shelf.md) | 0.155 or newer |
| Searching inside chats | 0.177 or newer |
| [Pairing an Android phone](browser-and-phone.md) | 0.179 or newer |

The plugin itself needs Hermes 0.22.5 or newer.
