# Build the apps

Make your own Android or Mac app from the source code. Do this if you want Android before there's a public download, or if you've changed the code.

## Before you start

Get the code, and the tools every build needs: [Git](https://git-scm.com), [Node.js 22](https://nodejs.org) and pnpm 10.

```bash
npm install -g pnpm@10
git clone https://github.com/thehaseebahmed/hermesgots.git
cd hermesgots/app-next
pnpm install
```

## Android, for your own phone

You also need [Android Studio](https://developer.android.com/studio), which brings the Android tools with it, and JDK 21.

```bash
pnpm build:android
cd android
./gradlew assembleDebug
```

The app is now at `app-next/android/app/build/outputs/apk/debug/app-debug.apk`. Copy it to your phone and open it. Or plug the phone in, run `pnpm exec cap open android` from `app-next`, and press **Run** in Android Studio.

> [!NOTE]
> An app you built can't update over one you downloaded, since they're signed by different people. Remove the old one first. Your bots and chats stay on your host.

### Notifications

[ntfy](notifications.md#set-up-ntfy) works in any build. For notifications through Google, put your Firebase project's `google-services.json` in `app-next/android/app/` before you build, and tell the app where your own site is:

```bash
VITE_SITE_URL=https://my-gots.netlify.app pnpm build:android
```

`VITE_SITE_URL` is the site that handles accounts. You can leave it out if you don't use one.

### An app you can update and share

Android only updates an app when the new version is signed with the same key. Make one, once, from the repository's main folder:

```bash
keytool -genkeypair -v -keystore gots-release.jks -alias gots \
  -keyalg RSA -keysize 4096 -validity 10000
```

> [!WARNING]
> Keep this file and its password safe, and never put them in the repository. If you lose them, nobody can update the app: they'd have to remove it and start again.

Then build a release, from `app-next`:

```bash
VITE_SITE_URL=https://my-gots.netlify.app pnpm build:android
cd android
ANDROID_VERSION_CODE="$(node ../../.github/scripts/build-code.mjs --print)" \
ANDROID_VERSION_NAME=0.1.0 \
ANDROID_KEYSTORE_PATH="$PWD/../../gots-release.jks" \
ANDROID_KEYSTORE_PASSWORD=your-password \
ANDROID_KEY_ALIAS=gots \
ANDROID_KEY_PASSWORD=your-password \
  ./gradlew assembleRelease
```

`ANDROID_VERSION_CODE` is a number Android compares to see which version is newer. The script makes one from the current time, so every build is newer than the last.

## Mac

You need a Mac, Xcode's command line tools (`xcode-select --install`), [Rust](https://rustup.rs) and [CMake](https://cmake.org).

```bash
pnpm desktop:build
```

The app lands in `app-next/src-tauri/target/release/bundle/`. To try changes quickly, use `pnpm desktop:dev`.

macOS remembers permissions, such as the microphone, by who signed the app. If it asks again after every build, [the Mac notes](../agents/desktop.md#signing) explain how to make a certificate of your own.

## Let GitHub build them

A fork can build both apps by itself on every change. See [Settings for automatic builds](build-settings.md).

## If it doesn't work

- **"SDK location not found":** open the `android` folder in Android Studio once. It writes the missing file.
- **"Unsupported class file" or a Java version error:** Gradle is using the wrong JDK. Point `JAVA_HOME` at JDK 21.
- **The new app won't install over the old one:** it's signed with a different key, or its version number is lower. Remove the old one, or use the version line above.
