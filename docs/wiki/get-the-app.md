# Get the app

Gots runs in a web browser, on Android, on a Mac and on Windows. They all show the same bots.

## What's available today

| Where | How to get it |
| --- | --- |
| **Web** | Open [app.hermesgots.dev](https://app.hermesgots.dev). |
| **Mac** | On [the newest release](https://github.com/thehaseebahmed/hermesgots/releases/latest), download the file that ends in `macos.dmg`. |
| **Windows** | On [the newest release](https://github.com/thehaseebahmed/hermesgots/releases/latest), download the file that ends in `setup.exe`. |
| **Android** | On [the newest release](https://github.com/thehaseebahmed/hermesgots/releases/latest), download the file that ends in `android.apk`. |
| **iPhone and iPad** | There's no app yet. Use the web version. |

Gots is in beta, so expect it to change often.

### Test versions

To try changes before they're released, use [the latest build](https://github.com/thehaseebahmed/hermesgots/releases/tag/latest) for Android and Mac, or [the test site](https://candidate--hermesgots.netlify.app). The test site needs one extra setting when you link, the `--origin` part. Without it, your host refuses the site, and linking fails. Use your own address:

```bash
hermes gots link --url https://my-computer.tail1234.ts.net --origin https://candidate--hermesgots.netlify.app
```

## Web

Open the address in any up-to-date browser. To make it feel like an app, install it:

- **Android (Chrome):** menu, then **Add to Home screen**.
- **iPhone and iPad (Safari):** Share, then **Add to Home Screen**. Notifications only work once you've done this.
- **Computer (Chrome or Edge):** the install icon in the address bar.

Your host needs an `https://` address for the web version. [Reach your host from anywhere](reach-your-host.md) explains why.

## Android

Needs Android 7 or newer. The Android app can do a few things a browser can't:

- [Dictate into any app](dictation.md) with a floating bubble.
- Put a [canvas](canvas.md) on your home screen.
- Receive links and files you share from other apps.

To install it, open the release page on your phone and tap the file that ends in `android.apk`. Your phone may block an app from outside the Play Store. It then offers a setting to allow it for the browser you used.

After that, it updates itself. **Settings › Updates** picks **Stable** (each release) or **Latest** (every change). Android's installer asks before replacing it and may ask you to allow installs from Gots once. Testers invited to Firebase App Tester get the same build there.

## Mac

1. Download the file that ends in `macos.dmg` from the release page. It works on both Apple and Intel Macs.
2. Open it, and drag Gots to **Applications**.
3. The first time, right-click Gots and choose **Open**, then **Open** again. macOS asks because Apple hasn't checked this app. On newer versions, you may need **System Settings › Privacy & Security › Open Anyway**.

After that, it updates itself. Choose between tested and newest builds in **Settings › Updates**.

The Mac app adds [hold a key to dictate](dictation.md) in any app. It can't receive push notifications or sign in to an account.

## Windows

1. Download the file that ends in `setup.exe` from the release page.
2. Open it and follow the steps. Windows may warn you, because the app isn't signed. Choose **More info**, then **Run anyway**.

To update, download the newest one and open it.

**Next:** open Gots and [link your host](quick-start.md#5-open-gots).
