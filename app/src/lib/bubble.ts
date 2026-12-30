/**
 * The Bubble: the one bot whose speech-to-text reaches other apps, mirrored to where the phone's
 * own service can read it, plus the grants that let it run and the takes it kept for History.
 *
 * The page is the only side that knows a bot's key, its vocabulary and how a multiplexed host
 * spells its profile, so every change of selection or connection is written out from here. The
 * phone keeps the last copy: a service that waited for the page to be alive could not start a take.
 */
import { Capacitor, registerPlugin } from "@capacitor/core"
import { App } from "@capacitor/app"
import { useLiveQuery } from "dexie-react-hooks"
import { useEffect, useMemo, useSyncExternalStore } from "react"

import {
  bubbleBlock,
  bubbleMirrorKey,
  dictationInfoOf,
  hasBubbleHost,
  speechLineFromInfo,
  speechLineOf,
  type BubbleBlock,
  type BubbleHostInfo,
} from "@/lib/bubble-config"
import { bubbleFrameOf, type BubbleFrame } from "@/lib/bubble-frame"
import type { BubbleState } from "@/lib/bubble-setup"
import { db, type Profile } from "@/lib/db"
import { getBubbleProfile, getSettings, pinBubbleProfile } from "@/lib/device-settings"
import { smartCleanupShown } from "@/lib/developer-settings"
import { setDesktopSmartCleanup } from "@/lib/desktop-dictation"
import { localTakeLogBot, type LogBot } from "@/lib/dictation-log"
import { smartEngine } from "@/lib/local-model"
import { setDeviceSmartEngine } from "@/lib/local-model-bridge"
import { postDictation } from "@/lib/dictations-host"
import type { KeptTake } from "@/lib/dictation-take"
import { readSyncServer, subscribeSyncServer } from "@/lib/link-host"
import { isNative } from "@/lib/platform"
import { pluginCall, pluginInfo } from "@/lib/plugin-info"
import { useAllProfiles } from "@/lib/shared-records"

const PLUGIN = "Bubble"

interface BubblePlugin {
  configure(options: BubbleBlock): Promise<void>
  clear(): Promise<void>
  requestMicrophone(): Promise<{ granted: boolean }>
  enable(): Promise<{ started: boolean; reason?: string }>
  ensure(): Promise<void>
  disable(): Promise<void>
  state(): Promise<Partial<BubbleState>>
  setLocalTranscription(options: { on: boolean }): Promise<void>
  setSmartCleanup(options: { on: boolean }): Promise<void>
  frame(): Promise<Partial<BubbleFrame>>
  setFrame(options: BubbleFrame): Promise<void>
  takeaways(): Promise<{ kept?: KeptTake[] }>
  took(options: { ids: string[] }): Promise<void>
  openOverlay(): Promise<void>
  openAccessibility(): Promise<void>
  openBattery(): Promise<void>
  voiceInput(): Promise<{ own?: boolean; label?: string }>
  openVoiceInput(): Promise<void>
}

const Bubble = registerPlugin<BubblePlugin>(PLUGIN)

/** The Android app only: a browser has no service, no window over other apps and no accessibility. */
export function bubbleAvailable() {
  return isNative() && Capacitor.isPluginAvailable(PLUGIN)
}

/** What the phone says about the Bubble: whether it runs, and each of its four grants. */
export async function bubbleState(): Promise<BubbleState | undefined> {
  if (!bubbleAvailable()) return
  try {
    const raw = await Bubble.state()
    return {
      enabled: raw?.enabled === true,
      running: raw?.running === true,
      localTranscription: raw?.localTranscription === true,
      microphone: raw?.microphone === true,
      overlay: raw?.overlay === true,
      accessibility: raw?.accessibility === true,
      battery: raw?.battery === true,
    }
  } catch {
    return
  }
}

/** What the bot's host says about dictation: its bound on a Confirm and whether it leaves the host. */
async function hostInfo(bot: Profile): Promise<BubbleHostInfo | undefined> {
  if (!hasBubbleHost(bot)) return undefined
  try {
    const raw = await pluginCall<unknown>({ baseUrl: bot.baseUrl, apiKey: bot.apiKey }, "/info", {
      signal: AbortSignal.timeout(8_000),
    })
    return dictationInfoOf(raw)
  } catch {
    return undefined
  }
}

/**
 * The bot a take the phone heard is logged to, while this phone hears takes itself and has such a
 * bot: the sync server's default profile, so the row lands on the one log every device in the group
 * reads while the coin keeps drawing the bot the phone dictates with (ADR 0288).
 */
async function logTargetNow(): Promise<LogBot | undefined> {
  const state = await bubbleState()
  if (state?.localTranscription !== true) return undefined
  return localTakeLogBot(await db.profiles.toArray(), readSyncServer())
}

/**
 * Writes the bot a take would be heard by. With no bot this phone can call, the phone is told to
 * forget the one it held so nothing it shows names a bot that is gone. A failed write is tried
 * again and then left to the next change rather than swallowing the phone's copy forever.
 */
export async function mirrorBubble(profile?: Profile) {
  if (!bubbleAvailable()) return
  const bot = profile ?? (await getBubbleProfile())
  if (!bot || !hasBubbleHost(bot)) return forgetBubble()
  const info = await hostInfo(bot)
  const block = bubbleBlock(bot, info, await logTargetNow().catch(() => undefined))
  for (const attempt of [1, 2]) {
    try {
      await Bubble.configure(block)
      return
    } catch (error) {
      if (attempt === 2) console.debug("[gots] mirroring the Bubble's bot", error)
    }
  }
}

async function forgetBubble() {
  for (const attempt of [1, 2]) {
    try {
      await Bubble.clear()
      return
    } catch (error) {
      if (attempt === 2) console.debug("[gots] withdrawing the Bubble's bot", error)
    }
  }
}

/** Turns transcription into text on the phone instead of on the bot's host. */
export async function setBubbleLocalTranscription(on: boolean) {
  if (!bubbleAvailable()) return
  await Bubble.setLocalTranscription({ on }).catch((error: unknown) =>
    console.debug("[gots] setting local transcription", error),
  )
  // The switch decides where a take the phone heard is logged, so the block is mirrored again with it.
  // Mirroring reads the bot's host, so it runs behind the answer: the switch turns at once and the
  // block catches up.
  void mirrorBubble().catch(() => undefined)
}

/** How big the Bubble floats and how see-through its disc is; none where the phone can't say. */
export async function bubbleFrame(): Promise<BubbleFrame | undefined> {
  if (!bubbleAvailable()) return
  try {
    return bubbleFrameOf(await Bubble.frame())
  } catch (error) {
    console.debug("[gots] reading the Bubble's size", error)
    return
  }
}

/** Saves the Bubble's size and transparency; a mark on screen is drawn again by them. */
export async function setBubbleFrame(frame: BubbleFrame) {
  if (!bubbleAvailable()) return
  await Bubble.setFrame(frame)
}

/** Mirrors Developer's Smart Cleanup switch so Bubble takes honour it with Gots closed. */
export async function setBubbleSmartCleanup(on: boolean) {
  // The Mac's key reads the switch from its own side too, with no page open.
  void setDesktopSmartCleanup(on)
  if (!bubbleAvailable()) return
  await Bubble.setSmartCleanup({ on }).catch((error: unknown) =>
    console.debug("[gots] setting smart cleanup", error),
  )
}

/** The microphone, a runtime grant the phone asks in place and a service cannot start without. */
export async function requestBubbleMicrophone(): Promise<boolean> {
  if (!bubbleAvailable()) return false
  try {
    return (await Bubble.requestMicrophone())?.granted === true
  } catch {
    return false
  }
}

export async function enableBubble(): Promise<{ started: boolean; reason?: string }> {
  if (!bubbleAvailable()) return { started: false, reason: "platform" }
  try {
    return await Bubble.enable()
  } catch (error) {
    return { started: false, reason: error instanceof Error ? error.message : String(error) }
  }
}

export async function disableBubble() {
  if (!bubbleAvailable()) return
  await Bubble.disable().catch((error: unknown) =>
    console.debug("[gots] turning the Bubble off", error),
  )
}

/** Brings the Bubble back when Gots opens or resumes and the phone has every grant. */
export async function ensureBubble() {
  if (!bubbleAvailable()) return
  await Bubble.ensure().catch((error: unknown) =>
    console.debug("[gots] restoring the Bubble", error),
  )
}

async function openScreen(what: string, open: () => Promise<void>): Promise<string | undefined> {
  try {
    await open()
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error ?? "")
    return reason ? `Couldn't open ${what}: ${reason}` : `Couldn't open ${what}`
  }
}

/** The phone's own screen for drawing over other apps: the grant is the phone's to give. */
export async function openBubbleOverlay(): Promise<string | undefined> {
  if (!bubbleAvailable()) return
  return openScreen("the draw-over settings", () => Bubble.openOverlay())
}

/** The phone's own accessibility list, where the Bubble's service is switched on. */
export async function openBubbleAccessibility(): Promise<string | undefined> {
  if (!bubbleAvailable()) return
  return openScreen("the accessibility settings", () => Bubble.openAccessibility())
}

/** Android's battery exemption, so battery management stops killing the Bubble. */
export async function openBubbleBattery(): Promise<string | undefined> {
  if (!bubbleAvailable()) return
  return openScreen("the battery settings", () => Bubble.openBattery())
}

/**
 * The phone's own voice input, as the row says it: Gots when the phone's keyboard is Gots Voice
 * Typing (or its voice recognizer is Gots), that app's name when it does not, and Not chosen on a
 * phone that never picked one. An app cannot set the default itself (ADR 0352).
 */
export async function readVoiceInput(): Promise<string | undefined> {
  if (!bubbleAvailable()) return
  try {
    const raw = await Bubble.voiceInput()
    if (raw?.own === true) return "Gots"
    return raw?.label || "Not chosen"
  } catch {
    return
  }
}

/** The phone's keyboard list, where Gots Voice Typing is picked. Some phones hide that page. */
export async function openBubbleVoiceInput(): Promise<string | undefined> {
  if (!bubbleAvailable()) return
  return openScreen("the keyboard list", () => Bubble.openVoiceInput())
}

/** What a bot hears with, as the picker's line: its host's speech settings, else its `info`. */
export async function readBubbleSpeechLine(bot: Profile): Promise<string> {
  if (!hasBubbleHost(bot)) return "Dictation off"
  const host = { baseUrl: bot.baseUrl, apiKey: bot.apiKey }
  const features = (await pluginInfo(host).catch(() => undefined))?.features
  if (features?.includes("speech_model")) {
    try {
      const raw = await pluginCall<unknown>(host, "/speech", {
        signal: AbortSignal.timeout(8_000),
      })
      return speechLineOf(raw)
    } catch {
      // A host that won't answer its speech settings falls through to what `info` says.
    }
  }
  const info = await hostInfo(bot)
  return info ? speechLineFromInfo(info) : "Dictation off"
}

/**
 * Puts back what the phone could not type, and writes each take as a Dictation on its bot's host.
 * The phone is told only which takes were written, so a failed write is handed over again rather
 * than lost behind a promise the phone already made; each row keeps the phone's id, so the same
 * take is one row, not two.
 */
export async function collectTakeaways(profiles?: Profile[]) {
  if (!bubbleAvailable()) return
  const kept = await Bubble.takeaways()
    .then((answer) => answer?.kept ?? [])
    .catch(() => [])
  if (!kept.length) return
  const bots = profiles ?? (await db.profiles.toArray())
  const written: string[] = []
  for (const take of kept) {
    const bot = bots.find((one) => one.id === take.profileId)
    // A take whose bot is gone stays on the phone for when it is back, like any write that failed.
    if (!bot || !hasBubbleHost(bot)) continue
    const ok = await postDictation({ baseUrl: bot.baseUrl, apiKey: bot.apiKey }, take)
      .then(() => true)
      .catch((error: unknown) => {
        console.debug("[gots] writing a kept take", error)
        return false
      })
    if (ok) written.push(take.id)
  }
  if (written.length) await Bubble.took({ ids: written }).catch(() => undefined)
}

/** Calls back when the app comes back to the screen: a resume, or a tab shown again. */
export function onAppReturn(listener: () => void) {
  const shown = () => {
    if (document.visibilityState === "visible") listener()
  }
  document.addEventListener("visibilitychange", shown)
  let handle: { remove: () => Promise<void> } | undefined
  if (isNative())
    void App.addListener("resume", listener).then((one) => {
      handle = one
    })
  return () => {
    document.removeEventListener("visibilitychange", shown)
    void handle?.remove()
  }
}

/**
 * Keeps the phone's copy of the Bubble's bot in step, wherever it or its connection moves. Chat
 * navigation never moves it, so this hangs off the hub rather than off one screen that names it.
 */
export function useBubbleMirror() {
  const active = useLiveQuery(getBubbleProfile, [])
  const activeId = active?.id
  useEffect(() => {
    if (activeId) void pinBubbleProfile(activeId)
  }, [activeId])
  const smartCleanup = useLiveQuery(async () => smartCleanupShown(await getSettings()), [])
  useEffect(() => {
    if (smartCleanup === undefined) return
    void setBubbleSmartCleanup(smartCleanup)
  }, [smartCleanup])
  const engine = useLiveQuery(async () => smartEngine((await getSettings())?.smartEngine).id, [])
  useEffect(() => {
    if (engine) void setDeviceSmartEngine(engine)
  }, [engine])
  const bots = useAllProfiles()
  const server = useSyncExternalStore(subscribeSyncServer, readSyncServer)
  // The block is written for the bot it dictates with and for the log a local take's row goes to, which
  // moves with the bots and the sync server rather than with the picked bot alone (ADR 0288).
  const mirror = useMemo(() => bubbleMirrorKey(active, bots ?? [], server), [active, bots, server])
  useEffect(() => {
    void mirrorBubble()
  }, [mirror])
  useEffect(() => {
    if (!bubbleAvailable()) return
    void ensureBubble()
    return onAppReturn(() => void ensureBubble())
  }, [])
}

/**
 * Drains the phone's kept takes when the app comes back to the screen and when a bot is added to
 * it: a take kept while Gots was warm is written before the next cold start, not at it.
 */
export function useBubbleTakeaways() {
  const profiles = useAllProfiles()
  const ids = (profiles ?? []).map((one) => one.id).join(",")
  useEffect(() => {
    if (!ids) return
    void collectTakeaways()
  }, [ids])
  useEffect(() => {
    if (!ids) return
    return onAppReturn(() => void collectTakeaways())
  }, [ids])
}
