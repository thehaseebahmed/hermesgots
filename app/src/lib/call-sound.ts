/**
 * Where a call is heard on a phone: out loud, or at the ear like a phone call.
 *
 * A page can't pick a phone's output. Chrome on Android (and the app's WebView) lists the phone's
 * own call devices as microphones instead, under fixed English names, and opening one moves the
 * call's sound to it as well. So a route is a microphone here, and there is a choice only where the
 * phone lists both and no headset is on.
 */
import { Capacitor, registerPlugin } from "@capacitor/core"

import type { TalkRoute } from "./continuous-talk-types"
import { readLocal, writeLocal } from "./local"
import { isNative } from "./platform"

const KEY = "talk-route"
const EAR_SCREEN_PLUGIN = "EarScreen"
const EarScreen = registerPlugin<{ hold(): Promise<void>; release(): Promise<void> }>(
  EAR_SCREEN_PLUGIN,
)

export type CallDevices = Record<TalkRoute, string>

/** The phone's two routes, or nothing where there is no choice to offer. */
export function callDevices(devices: Pick<MediaDeviceInfo, "kind" | "label" | "deviceId">[]) {
  const inputs = devices.filter((device) => device.kind === "audioinput")
  const named = (label: string) => inputs.find((device) => device.label === label)?.deviceId
  if (["Wired headset", "Bluetooth headset", "USB audio"].some(named)) return
  const speaker = named("Speakerphone")
  const earpiece = named("Headset earpiece")
  return speaker && earpiece ? { speaker, earpiece } : undefined
}

export async function readCallDevices(): Promise<CallDevices | undefined> {
  try {
    return callDevices(await navigator.mediaDevices.enumerateDevices())
  } catch {
    return undefined
  }
}

/** The route the last call was left on, so a call taken at the ear never starts out loud. */
export const keptRoute = (): TalkRoute => (readLocal(KEY) === "earpiece" ? "earpiece" : "speaker")
export const keepRoute = (route: TalkRoute) => writeLocal(KEY, route)

/** Turns the screen off while the phone is at the ear, so a cheek can't mute or end the call. */
export function holdEarScreen(on: boolean) {
  if (!isNative() || !Capacitor.isPluginAvailable(EAR_SCREEN_PLUGIN)) return
  void (on ? EarScreen.hold() : EarScreen.release()).catch((error: unknown) =>
    console.debug("[gots] the ear screen did not answer", error),
  )
}
