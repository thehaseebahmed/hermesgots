/**
 * Updates on both native apps: the Mac shell's commands, or the Android app's `Updates` plugin
 * (ADR 0360). The Settings row and its check button ask here, so one rule serves both.
 */
import { Capacitor, registerPlugin } from "@capacitor/core"

import * as desktop from "./desktop.ts"
import type { UpdateChannel } from "./desktop.ts"
import { isNative } from "./platform.ts"

export type { UpdateChannel }

interface UpdatesBridge {
  channel(): Promise<{ channel?: unknown }>
  setChannel(options: { channel: UpdateChannel }): Promise<unknown>
  setDeveloper(options: { on: boolean }): Promise<unknown>
  checkForUpdate(): Promise<{ version?: unknown }>
}

const Updates = registerPlugin<UpdatesBridge>("Updates")

/** The Android app's bridge, or nothing in a browser or a build without the plugin. */
export function androidUpdates(): UpdatesBridge | undefined {
  return isNative() && Capacitor.isPluginAvailable("Updates") ? Updates : undefined
}

/** The channel the app follows, or nothing where there is none to pick. */
export async function updateChannel(bridge = androidUpdates()): Promise<UpdateChannel | undefined> {
  if (desktop.isDesktop()) return desktop.updateChannel()
  if (!bridge) return undefined
  try {
    const answer = await bridge.channel()
    const channel = answer?.channel
    return channel === "stable" || channel === "latest" ? channel : undefined
  } catch (error) {
    console.debug("[gots] the Android app has no update channel", error)
    return undefined
  }
}

/** Switches the channel; the native side keeps it and checks the new channel's feed at once. */
export async function setUpdateChannel(
  channel: UpdateChannel,
  bridge = androidUpdates(),
): Promise<void> {
  if (desktop.isDesktop()) {
    await desktop.setUpdateChannel(channel)
    return
  }
  if (!bridge) throw new Error("Updates are the app's")
  await bridge.setChannel({ channel })
}

/**
 * Mirrors Developer settings to the native updater: off, Dev stays stored but the updater follows
 * Stable; on, the stored channel is followed again.
 */
export async function setUpdateDeveloper(on: boolean, bridge = androidUpdates()): Promise<void> {
  if (desktop.isDesktop()) {
    await desktop.setUpdateDeveloper(on)
    return
  }
  if (!bridge) return
  await bridge.setDeveloper({ on })
}

/**
 * Checks the picked channel now: the version downloaded and waiting to install, or undefined when
 * this device already runs the channel's build.
 */
export async function checkForUpdate(bridge = androidUpdates()): Promise<string | undefined> {
  if (desktop.isDesktop()) return desktop.checkForUpdate()
  if (!bridge) throw new Error("Updates are the app's")
  const answer = await bridge.checkForUpdate()
  return typeof answer?.version === "string" ? answer.version : undefined
}
