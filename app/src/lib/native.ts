import { App } from "@capacitor/app"
import { Capacitor, registerPlugin } from "@capacitor/core"

import { setBackProgress } from "@/lib/back-gesture"
import { readLocal, writeLocal } from "@/lib/local"
import { isDesktop, onDesktopLink } from "@/lib/desktop"
import { closeTopOverlay } from "@/lib/overlay-back"
import { isNative } from "@/lib/platform"
import { tell } from "@/lib/tell"

/**
 * The Android app's ties to the device: sign-in returns, `gots://` links (the Mac app's too), and the
 * back button.
 */

const NOTIFICATION_SETTINGS_PLUGIN = "NotificationSettings"
const PREDICTIVE_BACK_PLUGIN = "PredictiveBack"

const NotificationSettings = registerPlugin<{ open(): Promise<void> }>(NOTIFICATION_SETTINGS_PLUGIN)

interface PredictiveBackBridge {
  addListener(
    event: "start" | "progress" | "cancel" | "commit",
    listener: (data?: { progress?: number }) => void,
  ): Promise<unknown>
}

const PredictiveBack = registerPlugin<PredictiveBackBridge>(PREDICTIVE_BACK_PLUGIN)

/**
 * Opens the phone's own notification screen for this app, where each kind of notice is its own
 * channel. Answers the words to show where the phone refused; an APK without the plugin says nothing.
 */
export async function openNotificationSettings(): Promise<string | undefined> {
  if (!isNative() || !Capacitor.isPluginAvailable(NOTIFICATION_SETTINGS_PLUGIN)) return
  try {
    await NotificationSettings.open()
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error ?? "")
    return reason
      ? `Couldn't open notification settings: ${reason}`
      : "Couldn't open notification settings"
  }
}

/** The Netlify deploy the app signs in and syncs through, baked into the Android and Mac builds. */
export const SITE_URL = (import.meta.env.VITE_SITE_URL ?? "").replace(/\/+$/, "")

/**
 * The site this build is served from: the deploy baked into the Android and Mac apps, whose webviews
 * sit on `https://localhost` and `tauri://localhost`, or the origin of the page serving the site. One rule for everything that has
 * to name this site — a Server access flow's return page, the start that hands
 * the host its address — since a copy per caller is an answer that drifts.
 */
export function siteUrl() {
  return SITE_URL || (typeof window === "undefined" ? "" : window.location.origin)
}

/** Set by `public/auth/native.html` as `gots-next:native-auth` when it starts a sign-in. */
const NATIVE_AUTH = "native-auth"

/**
 * Identity returns to the page that started sign-in, `/auth/native.html`. If it lands on the site
 * root instead, send the tokens on to that page so they reach the app, not this browser.
 */
export function handBackNativeSignIn() {
  if (isNative() || !location.hash.includes("access_token=")) return false
  const started = Number(readLocal(NATIVE_AUTH))
  writeLocal(NATIVE_AUTH, null)
  if (!started || Date.now() - started > 10 * 60_000) return false
  location.replace(`/auth/native.html${location.hash}`)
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
 * still sees the tap that opened the app. Answers the way to stop being asked.
 */
export function onAppLink(take: AppLink) {
  if (!isNative() && !isDesktop()) return
  appLinks.add(take)
  const stop = () => void appLinks.delete(take)
  if (listeningForLinks) {
    // A handler that arrives after the launch address was read is still owed it.
    if (launchAddress !== undefined && take(launchAddress)) launchAddress = undefined
    return stop
  }
  listeningForLinks = true
  if (isDesktop()) {
    void onDesktopLink((url) => {
      if (url.startsWith("gots://") && !handLink(url)) launchAddress = url
    }).catch((error: unknown) => console.debug("[gots] the shell hands over no links", error))
    return stop
  }
  void App.addListener("appUrlOpen", ({ url }) => {
    handLink(url)
  })
  void App.getLaunchUrl()
    .then((started) => {
      if (started?.url?.startsWith("gots://") && !handLink(started.url)) launchAddress = started.url
    })
    .catch((error: unknown) => console.debug("[gots] launch address unread", error))
  return stop
}

/** Whether the browser history has an entry behind the screen on top. */
function historyDepth(): number {
  return (window.history.state as { idx?: number } | null)?.idx ?? 0
}

/**
 * Closes a dialog Base UI owns when it did not go through `useOverlayOpen` yet (an overlay outside
 * the shared stack): Escape is the dismissal every Base UI dialog already answers.
 */
function closeTopDialogByEscape(): boolean {
  const open = document.querySelectorAll<HTMLElement>(
    '[role="dialog"][data-open], [role="alertdialog"][data-open]',
  )
  const top = open[open.length - 1]
  if (!top) return false
  top.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
  return true
}

/** What one back press came to: an overlay closed, a screen handled it, history stepped, the exit armed, or the app left. */
export type BackPress = "popup" | "screen" | "history" | "armed" | "leave"

let backGuard: (() => boolean) | undefined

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

/** Closes one overlay if any is open; otherwise steps the history back or leaves the press to the exit. */
export function pressBack(): Exclude<BackPress, "armed" | "leave"> | "app" {
  if (closeTopOverlay()) return "popup"
  if (closeTopDialogByEscape()) return "popup"
  if (backGuard?.()) return "screen"
  if (historyDepth() > 0) {
    window.history.back()
    return "history"
  }
  return "app"
}

/** How long the exit toast waits for its second press: the app's own two-second promise. */
const EXIT_WINDOW = 2000

let armed: { href: string; idx: number; at: number } | undefined

async function minimizeAndroidApp() {
  if (!isNative()) return
  try {
    await App.minimizeApp()
  } catch (error: unknown) {
    console.debug("[gots] minimize refused", error)
  }
}

function leavingOnSecondBack(): boolean {
  if (
    !armed ||
    armed.href !== location.href ||
    armed.idx !== historyDepth() ||
    Date.now() - armed.at >= EXIT_WINDOW
  )
    return false
  armed = undefined
  void minimizeAndroidApp()
  return true
}

function armExit() {
  armed = { href: location.href, idx: historyDepth(), at: Date.now() }
  tell("Press back again to exit")
}

/**
 * The press Android's back button answers: the frontmost overlay closes first, otherwise history
 * steps back; at the app's first entry the press arms the exit and the next press minimizes it.
 */
export function answerBackPress(): BackPress {
  if (leavingOnSecondBack()) return "leave"
  const before = armed
  const taken = pressBack()
  if (taken !== "app") {
    // A press a screen takes cancels a promise an earlier press made — unless this very press armed
    // the exit, as a screen that stands on its own does.
    if (armed === before) armed = undefined
    return taken
  }
  armExit()
  return "armed"
}

/**
 * The press a screen that stands on its own takes — a canvas opened from its home-screen shortcut
 * (ADR 0233): the first arms the exit and says so, and the press it promised leaves. The app's menu
 * is never opened, and there is no screen behind it to return to: the screen is the app while it is
 * open. Registered as the screen's back guard, so it answers `true` whichever press it was.
 */
export function exitOnSecondBack(): boolean {
  if (!leavingOnSecondBack()) armExit()
  return true
}

/** Wires the page to Android's back button, so the app's own order answers every press. */
export function handleBackButton() {
  if (!isNative()) return
  if (Capacitor.isPluginAvailable(PREDICTIVE_BACK_PLUGIN)) {
    void PredictiveBack.addListener("start", (data) => setBackProgress(data?.progress ?? 0))
    void PredictiveBack.addListener("progress", (data) => setBackProgress(data?.progress ?? 0))
    void PredictiveBack.addListener("cancel", () => setBackProgress(undefined))
    void PredictiveBack.addListener("commit", () => {
      setBackProgress(undefined)
      answerBackPress()
    })
    return
  }
  void App.addListener("backButton", () => {
    answerBackPress()
  })
}
