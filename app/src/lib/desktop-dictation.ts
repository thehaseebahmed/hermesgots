/**
 * Dictation in the Mac app: the same Fluid Speech Pro and Smart models the phone downloads, and
 * Apple Speech where macOS can run it, run by the shell (`src-tauri/dictation`), or the chosen bot's
 * host when Local Transcription is off, as the phone's Bubble has it; and hold to dictate — a key held in any app records a take, an
 * overlay at the bottom of the screen shows it, and the words are copied and pasted where the person
 * was typing. These are the shell's commands as the page calls them.
 */
import { desktopInvoke, isDesktop } from "@/lib/desktop"
import type { HoldFrame, HoldFrames } from "@/lib/hold-frame"
import { DEFAULT_SHORTCUT } from "@/lib/hold-shortcut"
import {
  chosenModelId,
  type CleanupMode,
  type LocalModelId,
  type LocalModelsState,
  type SmartEngineId,
} from "@/lib/local-model"
import type { LocalModelBridge } from "@/lib/local-model-bridge"

/** Hears each look's size and transparency as the shell keeps them; answers what stops it. */
export async function onHoldFrames(hear: (frames: HoldFrames) => void): Promise<() => void> {
  const { listen } = await import("@tauri-apps/api/event")
  return listen<HoldFrames>("hold://frames", ({ payload }) => hear(payload))
}

/** What the overlay draws while the key is held. */
export type HoldLook = "dune" | "compact"

export interface HoldSettings {
  enabled: boolean
  /** The keys held to talk, as `KeyboardEvent.code` names (`lib/hold-shortcut.ts`). */
  key: string[]
  look: HoldLook
  /**
   * Local Transcription: on, the Mac's model hears a take; off, the chosen bot's host does. Unset
   * until first switched, when it reads as whether a model is chosen (`holdLocal`).
   */
  localTranscription?: boolean
}

export const HOLD_LOOKS: { id: HoldLook; title: string }[] = [
  { id: "dune", title: "Dune" },
  { id: "compact", title: "Compact" },
]

export const DEFAULT_HOLD: HoldSettings = {
  enabled: false,
  key: [...DEFAULT_SHORTCUT],
  look: "dune",
}

/**
 * Whether the Mac's own model hears a take, for the held key and the composer's mic alike. Before
 * the switch was first touched it follows the model: a chosen one is what made the Mac local.
 */
export function holdLocal(settings: HoldSettings | undefined, models?: LocalModelsState): boolean {
  return settings?.localTranscription ?? Boolean(chosenModelId(models))
}

/**
 * What macOS has allowed: Accessibility pastes, Input Monitoring hears the key in other apps. The
 * shell reports Input Monitoring as allowed whenever Accessibility is, which hears the key too.
 */
export interface HoldPermissions {
  accessibility: boolean
  inputMonitoring: boolean
}

export type HoldPermission = keyof HoldPermissions

/** Whether the shell can run the models here, and why not where it can't. */
export interface DesktopAvailability {
  available: boolean
  problem?: string
}

export interface HoldBridge {
  available: () => boolean
  availability: () => Promise<DesktopAvailability>
  settings: () => Promise<HoldSettings>
  setSettings: (settings: HoldSettings) => Promise<void>
  permissions: () => Promise<HoldPermissions>
  request: (which: HoldPermission) => Promise<void>
  /** While a new shortcut is recorded, the saved one starts nothing. */
  recording: (on: boolean) => Promise<void>
  /** Each look's size and transparency, which a corner of the overlay itself changes too. */
  frames: () => Promise<HoldFrames>
  setFrame: (look: HoldLook, frame: HoldFrame) => Promise<void>
  /** Hears the frames whenever either place changes one; answers what stops it. */
  onFrames: (hear: (frames: HoldFrames) => void) => Promise<() => void>
  /** Quits and opens Gots again: macOS hands an Input Monitoring grant only to a new launch. */
  restart: () => Promise<void>
}

export const liveHoldBridge: HoldBridge = {
  available: isDesktop,
  availability: () => desktopInvoke("dictation_available"),
  settings: async () => ({
    ...DEFAULT_HOLD,
    ...(await desktopInvoke<Partial<HoldSettings>>("hold_settings")),
  }),
  setSettings: (settings) => desktopInvoke("hold_set_settings", { settings }),
  permissions: () => desktopInvoke("hold_permissions"),
  request: (which) => desktopInvoke("hold_request_permission", { which }),
  recording: (on) => desktopInvoke("hold_recording", { recording: on }),
  frames: () => desktopInvoke("hold_frames"),
  setFrame: (look, frame) => desktopInvoke("hold_set_frame", { look, frame }),
  onFrames: onHoldFrames,
  restart: () => desktopInvoke("hold_restart"),
}

/** The Mac's models, behind the same bridge the phone's plugin answers. */
export const desktopModelBridge: LocalModelBridge = {
  available: isDesktop,
  state: async () => {
    try {
      return await desktopInvoke<LocalModelsState>("dictation_state")
    } catch (error) {
      console.debug("[gots] reading the Mac's transcription models", error)
      return undefined
    }
  },
  download: (model: LocalModelId) => desktopInvoke("dictation_download", { model }),
  remove: (model: LocalModelId) => desktopInvoke("dictation_remove", { model }),
  select: (model: LocalModelId) => desktopInvoke("dictation_select", { model }),
  setCleanup: (mode: CleanupMode) => desktopInvoke("dictation_set_cleanup", { mode }),
  transcribe: (wav: string) => desktopInvoke("dictation_transcribe", { wav }),
  clean: (text: string) => desktopInvoke("dictation_clean", { text }),
}

/** Mirrors Developer's Smart Cleanup switch, so a take started by the key honours it. */
export async function setDesktopSmartCleanup(on: boolean) {
  if (!isDesktop()) return
  await desktopInvoke("dictation_set_smart_switch", { on }).catch((error: unknown) =>
    console.debug("[gots] setting smart cleanup on the Mac", error),
  )
}

/** Mirrors Developer's Smart model to the shell, as the phone's copy is (`setDeviceSmartEngine`). */
export async function setDesktopSmartEngine(engine: SmartEngineId) {
  await desktopInvoke("dictation_set_smart_engine", { engine }).catch((error: unknown) =>
    console.debug("[gots] setting the Smart model on the Mac", error),
  )
}

/** What a finished take's words did: always copied, pasted where something had focus. */
export interface Delivered {
  copied: boolean
  pasted: boolean
}

export function deliverTake(text: string): Promise<Delivered> {
  return desktopInvoke("hold_deliver", { text })
}

/** Where the overlay's card is drawn, in CSS pixels from its window's top left, for the shell to drag. */
export function placeHoldCard(rect: { x: number; y: number; width: number; height: number }) {
  return desktopInvoke<void>("hold_card", rect)
}

export function showHoldOverlay(visible: boolean): Promise<void> {
  return desktopInvoke("hold_overlay", { visible })
}
