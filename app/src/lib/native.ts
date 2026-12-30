import { App } from "@capacitor/app"
import { Browser } from "@capacitor/browser"
import { Capacitor, registerPlugin } from "@capacitor/core"

import { depth } from "@/lib/nav"
import { isNative } from "@/lib/platform"
import { TELL_LONG_MS, tell } from "@/lib/tell"

/** Sends the native Android app to the background while leaving its current screen intact. */
export async function minimizeAndroidApp() {
  if (!isNative() || Capacitor.getPlatform() !== "android") return
  await App.minimizeApp()
}

/** The plugin's registration name, as `MainActivity` registers it: the phone's own settings screen. */
const NOTIFICATION_SETTINGS_PLUGIN = "NotificationSettings"

interface NotificationSettingsPlugin {
  open(): Promise<void>
}

const NotificationSettings = registerPlugin<NotificationSettingsPlugin>(
  NOTIFICATION_SETTINGS_PLUGIN,
)

/**
 * Opens the phone's own notification settings for this app: the master switch, then every channel
 * with its own on/off, sound and peek setting. Those are the switches Android keeps and the app can
 * only read back, so this is where a phone changes them. Returns nothing when there is nothing to
 * open, and the message to show when the screen was asked for and refused.
 */
export async function openNotificationSettings(): Promise<string | undefined> {
  if (!isNative()) return
  // An APK built before the plugin has no screen to open and no method to call: one would throw.
  if (!Capacitor.isPluginAvailable(NOTIFICATION_SETTINGS_PLUGIN)) {
    console.debug("[gots] no notification settings plugin in this build")
    return
  }
  try {
    await NotificationSettings.open()
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error ?? "")
    return reason
      ? `Couldn't open notification settings: ${reason}`
      : "Couldn't open notification settings"
  }
}

interface OpenImagePlugin {
  open(options: { dataBase64: string; name: string; type?: string }): Promise<void>
}

const OpenImage = registerPlugin<OpenImagePlugin>("OpenImage")

/** The bytes behind a blob URL, as the base64 string the Android bridge carries, and their type. */
async function blobBytes(url: string) {
  const blob = await fetch(url).then((response) => response.blob())
  const dataBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "")
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
  return { dataBase64, type: blob.type }
}

/**
 * Opens a file in the platform's own app: the Android app is handed the bytes and a VIEW intent for
 * the file's type, and a browser opens the file in a new tab, where it shows what it can and saves
 * what it can't. Nothing is embedded in the thread, and nothing is held here beyond the one file a
 * tap hands over.
 */
export async function openMediaViewer(
  url: string,
  { type, name }: { type: string; name?: string },
) {
  if (isNative()) {
    try {
      const bytes = await blobBytes(url)
      const opened = bytes.type || type
      if (bytes.dataBase64) {
        await OpenImage.open({
          dataBase64: bytes.dataBase64,
          name: name ?? `media.${opened.split("/")[1] || "bin"}`,
          type: opened,
        })
        return
      }
    } catch {
      // The tab below still opens it.
    }
    // A file that isn't ours to hand over; the platform opens the URL itself.
    void Browser.open({ url })
    return
  }
  window.open(url, "_blank", "noopener")
}

/**
 * A URL opened outside the app: the platform's browser in the Android app, a new tab on the web.
 * The tab gets no opener and no referrer: a canvas or a message is not the app, and nothing it opens
 * is told where it came from.
 */
export function openExternal(url: string) {
  if (isNative()) {
    void Browser.open({ url })
    return
  }
  window.open(url, "_blank", "noopener,noreferrer")
}

/** The Netlify deploy the app signs in and syncs through, baked in by `pnpm build:android`. */
export const SITE_URL = (import.meta.env.VITE_SITE_URL ?? "").replace(/\/+$/, "")

/**
 * The site this build is served from: the deploy baked into the app, whose webview sits on
 * `https://localhost`, or the origin of the page serving the site. One rule for everything that has
 * to name this site — the registry link, a Server access flow's return page, the start that hands the
 * host its address — since a copy per caller is an answer that drifts.
 */
export function siteUrl() {
  return SITE_URL || (typeof window === "undefined" ? "" : window.location.origin)
}

const NATIVE_AUTH = "gots-native-auth"

/**
 * Identity returns to the page that started sign-in, `/auth/native.html`. If it lands on the site
 * root instead, send the tokens on to that page so they reach the app, not this browser.
 */
export function handBackNativeSignIn() {
  if (isNative() || !location.hash.includes("access_token=")) return false
  let started: number
  try {
    started = Number(localStorage.getItem(NATIVE_AUTH))
    localStorage.removeItem(NATIVE_AUTH)
  } catch {
    return false
  }
  if (!started || Date.now() - started > 10 * 60_000) return false
  location.replace(`/auth/native.html${location.hash}`)
  return true
}

let backGuard: (() => boolean) | undefined

/** Closes the frontmost open pop-up or dialog as Escape would. Returns whether there was one. */
function closeTopPopup() {
  const open = document.querySelectorAll<HTMLElement>(
    '[role="dialog"][data-open], [role="alertdialog"][data-open]',
  )
  const top = open[open.length - 1]
  if (!top) return false
  top.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
  return true
}

/**
 * A screen's say over the back button: return true when it handled the press itself. Returns the
 * cleanup, which leaves a guard the next screen already set alone.
 */
export function setBackGuard(guard: () => boolean) {
  backGuard = guard
  return () => {
    if (backGuard === guard) backGuard = undefined
  }
}

/**
 * The app's way home, registered by the shell: behind every screen of the app's own layout stands
 * the tree, so the press that nothing in front of it took goes back to it (ADR 0260). The handler
 * answers whether it took the press, and a press already at Home is left to the app, whose own answer
 * is the exit. Returns the cleanup, which leaves a handler a later mount registered alone.
 */
export function setHomeReturn(handler: () => boolean) {
  homeReturn = handler
  return () => {
    if (homeReturn === handler) homeReturn = undefined
  }
}

const EXIT_WINDOW = TELL_LONG_MS

/** What one back press came to: a pop-up closed, a screen handled it, or nothing did. */
type BackPress = "popup" | "screen" | "app"

/**
 * Which layer of the app takes a press, in the order the app keeps: the frontmost pop-up first, as
 * Material's modal sheets and dialogs close on back, then the screen's own guard where it sets one
 * (a thread, a project, a session) — and "app" where neither did, which is the press the app's own
 * exit rules answer (`answerBackPress`).
 */
export function pressBack(): BackPress {
  if (closeTopPopup()) return "popup"
  if (backGuard?.()) return "screen"
  return "app"
}

/** What a whole press came to: a layer took it, Home took it, it armed the exit, or the app left. */
export type BackAnswer = Exclude<BackPress, "app"> | "home" | "armed" | "leave"

let armed: { href: string; idx: number; at: number } | undefined

let homeReturn: (() => boolean) | undefined

/**
 * Whether this press is the one the exit toast promised: the same address, the same step, inside the
 * window. The one rule both the app's press and a screen that stands on its own read, so the promise
 * the toast makes is kept the same way wherever it is made (ADR 0143, 0233).
 */
function leavingOnSecondBack(): boolean {
  if (
    !armed ||
    armed.href !== location.href ||
    armed.idx !== depth() ||
    Date.now() - armed.at >= EXIT_WINDOW
  )
    return false
  armed = undefined
  tell.dismiss()
  void minimizeAndroidApp()
  return true
}

/** Arms the exit and says what the next press does. */
function armExit() {
  armed = { href: location.href, idx: depth(), at: Date.now() }
  tell.note("Press back again to exit", { long: true })
}

/**
 * The press the app answers itself. Home stands behind every screen of the app's own layout, so a
 * press nothing in front of it took goes back to the tree; a press already at Home is the app's own
 * and arms the exit — and it never opens the menu, because a reader asking to go back is asking for
 * the screen behind, not for a second one in front (ADR 0260). Leaving minimizes rather than exits,
 * as Android's own back does from 12 on, so a reply keeps streaming and the screen stays.
 */
export function answerBackPress(): BackAnswer {
  if (leavingOnSecondBack()) return "leave"
  const before = armed
  const taken = pressBack()
  if (taken !== "app") {
    // A press a screen takes cancels a promise an earlier press made — it stepped somewhere, or opened
    // a pop-up — unless this very press armed the exit, as a screen that stands on its own does.
    if (armed === before) armed = undefined
    return taken
  }
  if (homeReturn?.()) {
    if (armed === before) armed = undefined
    return "home"
  }
  armExit()
  return "armed"
}

/**
 * The press a screen that stands on its own takes — a canvas opened from its home-screen shortcut
 * (ADR 0233): the first arms the exit and says so, and the press it promised leaves. The app's menu
 * is never opened, and there is no Home behind it to return to: the screen is the app while it is
 * open (ADR 0260). Registered as the screen's back guard, so it answers `true` whichever press it was.
 */
export function exitOnSecondBack(): boolean {
  if (!leavingOnSecondBack()) armExit()
  return true
}

/** One module's answer to a link: whether the address was its own to act on. */
type AppLink = (url: string) => boolean

/** The handlers, in the order they were registered: the first to take an address ends it. */
const appLinks = new Set<AppLink>()

let listeningForLinks = false

/** The address the app was started with, kept until a handler takes it. */
let launchAddress: string | undefined

function handLink(url: string | undefined) {
  if (!url?.startsWith("gots://")) return false
  for (const take of appLinks) if (take(url)) return true
  return false
}

/**
 * Hands the app's links to the modules that answer for them: the address that starts a cold app, and
 * every `gots://` address it is opened with while it runs. One listener for the whole app, since
 * three each registering their own drifted apart — and the launch address is read here too, because
 * a tap that starts the app from cold is no new intent and no `appUrlOpen` event ever carries it.
 *
 * A handler answers whether the address was its own: `gots://auth` is the sign-in's, `gots://mcp` is
 * a Server access handoff, and the push links are the tray's. The first handler to take an address
 * ends it, so two modules can never act on one link — each keeps its own rule about which addresses
 * are that one's, and this only decides who is asked.
 *
 * The launch address is also kept until a handler takes it, so a module that starts a moment later
 * still sees the tap that opened the app.
 */
export function onAppLink(take: AppLink) {
  if (!isNative()) return
  appLinks.add(take)
  if (listeningForLinks) {
    // A handler that arrives after the launch address was read is still owed it.
    if (launchAddress !== undefined && take(launchAddress)) launchAddress = undefined
    return
  }
  listeningForLinks = true
  void App.addListener("appUrlOpen", ({ url }) => {
    handLink(url)
  })
  void App.getLaunchUrl()
    .then((started) => {
      if (started?.url?.startsWith("gots://") && !handLink(started.url)) launchAddress = started.url
    })
    .catch((error: unknown) => console.debug("[gots] launch address unread", error))
}

export function handleBackButton() {
  if (!isNative()) return
  void App.addListener("backButton", () => {
    answerBackPress()
  })
}
