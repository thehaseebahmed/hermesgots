/**
 * What the Bubble settings screen asks of the phone and the app's store, as one object the
 * component tier can stand in for. The live one is the app's own bridge.
 */
import {
  bubbleAvailable,
  bubbleFrame,
  bubbleState,
  disableBubble,
  enableBubble,
  mirrorBubble,
  onAppReturn,
  openBubbleAccessibility,
  openBubbleBattery,
  openBubbleOverlay,
  openBubbleVoiceInput,
  readVoiceInput,
  requestBubbleMicrophone,
  setBubbleFrame,
  setBubbleLocalTranscription,
} from "@/lib/bubble"
import type { BubbleFrame } from "@/lib/bubble-frame"
import type { BubbleState } from "@/lib/bubble-setup"
import { db } from "@/lib/db"
import { setBubbleProfile } from "@/lib/device-settings"

export interface BubbleBridge {
  available: () => boolean
  state: () => Promise<BubbleState | undefined>
  setLocalTranscription: (on: boolean) => Promise<void>
  /** The Bubble's size and transparency, or none where the phone can't say. */
  frame: () => Promise<BubbleFrame | undefined>
  setFrame: (frame: BubbleFrame) => Promise<void>
  requestMicrophone: () => Promise<boolean>
  enable: () => Promise<{ started: boolean; reason?: string }>
  disable: () => Promise<void>
  openOverlay: () => Promise<string | undefined>
  openAccessibility: () => Promise<string | undefined>
  openBattery: () => Promise<string | undefined>
  /** The phone's own voice input, as the card says it: Gots, another app, or nothing. */
  voiceInput?: () => Promise<string | undefined>
  openVoiceInput?: () => Promise<string | undefined>
  setBot: (id: string) => Promise<void>
  onReturn: (listener: () => void) => () => void
}

export const liveBubbleBridge: BubbleBridge = {
  available: bubbleAvailable,
  state: bubbleState,
  setLocalTranscription: setBubbleLocalTranscription,
  frame: bubbleFrame,
  setFrame: setBubbleFrame,
  requestMicrophone: requestBubbleMicrophone,
  enable: enableBubble,
  disable: disableBubble,
  openOverlay: openBubbleOverlay,
  openAccessibility: openBubbleAccessibility,
  openBattery: openBubbleBattery,
  voiceInput: readVoiceInput,
  openVoiceInput: openBubbleVoiceInput,
  setBot: async (id) => {
    const bot = await db.profiles.get(id)
    if (!bot) return
    await setBubbleProfile(id)
    await mirrorBubble(bot)
  },
  onReturn: onAppReturn,
}
