/**
 * The app-side wiring of the host link layer: plugin requests through `pluginCall`, bot rows
 * through the device's profile store, and a sync pass once a host links.
 */
import { useSyncExternalStore } from "react"

import { db, saveLocalProfile } from "@/lib/db"
import { giveHostCredential, hostOf } from "@/lib/account-hosts"
import { isSignedIn } from "@/lib/account-state"
import { isDesktop } from "@/lib/desktop"
import {
  HostLinkError,
  linkHost,
  readSyncServer,
  subscribeSyncServer,
  type HostLinkConnect,
  type LinkedHost,
} from "@/lib/link-host"
import { isNative } from "@/lib/platform"
import { PluginRefused, pluginCall } from "@/lib/plugin-info"
import { play } from "@/lib/sounds"
import { syncNow } from "@/lib/sync"
import { mergeLinkedBot } from "@/lib/sync-bots"
import { tell } from "@/lib/tell"

const connect: HostLinkConnect = async (host, path, options) => {
  try {
    return await pluginCall(host, path, options)
  } catch (error) {
    if (error instanceof PluginRefused)
      throw new HostLinkError(error.message, {
        status: error.status,
        code: error.code,
        syncServer: error.syncServer,
      })
    throw error
  }
}

/** The addresses of the hosts this device holds a bot of. */
export async function linkedHosts(): Promise<string[]> {
  return (await db.profiles.toArray()).map(({ baseUrl }) => baseUrl)
}

/** Plays the connect sound, and toasts the link once setup is done (first run meets the bot). */
export async function announceHostLinked(name: string): Promise<void> {
  if ((await db.settings.get("setupDone"))?.value === true) tell(`${name} linked`, "connect")
  else play("connect")
}

/** The one link flow both a confirmed deep link and a typed address and key run. */
export async function linkHostFromInput(
  input: { url: string; key: string },
  options: { shareAccount?: boolean } = {},
): Promise<LinkedHost> {
  const linked = await linkHost(input, {
    connect,
    app: isNative() || isDesktop(),
    linked: await linkedHosts(),
    saveBot: async (bot) => {
      // Pull the synced bots first: on a new device, the bot this link is adding may already have
      // a name, coin face and preferences saved on the sync host, and the link must keep them. A
      // failed pull refuses the link rather than saving a bare row that would wipe them.
      if (!(await syncNow()))
        throw new HostLinkError("Couldn't read this host's synced bots. Try again.", {
          code: "sync_failed",
        })
      await saveLocalProfile(mergeLinkedBot(bot, await db.profiles.get(bot.id)), {
        firstLink: true,
      })
    },
  })
  await syncNow()
  const shareAccount = options.shareAccount ?? isSignedIn()
  if (shareAccount && isSignedIn()) {
    await giveHostCredential(hostOf(linked.bot)).catch((error: unknown) => {
      console.debug("[gots] host credential handoff failed", error)
    })
  }
  return linked
}

/** Links a host from a typed address and API key. */
export function linkHostFromEntry(address: string, key: string): Promise<LinkedHost> {
  return linkHostFromInput({ url: address, key })
}

/** This device's stored sync server record, or null before the first host links. */
export function useSyncServer() {
  return useSyncExternalStore(subscribeSyncServer, readSyncServer)
}
