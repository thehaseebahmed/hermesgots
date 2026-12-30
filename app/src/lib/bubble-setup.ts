/**
 * What the Bubble needs from the phone, and the order the app asks for it: the four Android
 * grants (microphone, draw over other apps, accessibility, battery exemption) as the Settings card
 * lists them and the one-at-a-time setup asks for them. Import-free, so the unit tier pins the rule
 * without a phone.
 */

/** The four grants a Bubble needs; the order here is the order the setup walks them in. */
export const BUBBLE_GRANTS = ["microphone", "overlay", "accessibility", "battery"] as const
export type BubbleGrant = (typeof BUBBLE_GRANTS)[number]

/** What the phone reports: whether the Bubble runs, and each grant it has given. */
export interface BubbleState {
  enabled: boolean
  running: boolean
  localTranscription: boolean
  microphone: boolean
  overlay: boolean
  accessibility: boolean
  battery: boolean
}

/** One row of the card's off list: the grant's name and whether the phone has given it. */
export interface BubbleCheck {
  grant: BubbleGrant
  title: string
  state: "Allowed" | "Not yet"
}

/** One step of the walk: which grant, its step number, and the words its panel draws. */
export interface BubbleStep {
  grant: BubbleGrant
  /** 1 to 4, out of the four grants. */
  number: 1 | 2 | 3 | 4
  title: string
  why: string
  action: "Allow" | "Open"
}

const CHECKS: Record<BubbleGrant, { title: string; row: string }> = {
  microphone: { title: "Microphone", row: "Android needs 4 permissions" },
  overlay: { title: "Float over apps", row: "So the bot can hear you" },
  accessibility: { title: "Type into apps", row: "Turn on Gots in the list, then come back" },
  battery: { title: "Keep running", row: "Let Android keep it ready in the background" },
}

const WORDS: Record<BubbleGrant, { title: string; why: string; action: "Allow" | "Open" }> = {
  microphone: { title: "Allow the microphone", why: "So the bot can hear you", action: "Allow" },
  overlay: {
    title: "Float over other apps",
    why: "Turn on Gots in the list, then come back",
    action: "Open",
  },
  accessibility: {
    title: "Type into other apps",
    why: "Turn on Gots in Accessibility. Gots sees only the box you type in and whether the keyboard is up.",
    action: "Open",
  },
  battery: {
    title: "Keep the Bubble running",
    why: "Let Android keep it ready in the background.",
    action: "Allow",
  },
}

/** The card's four rows, each Allowed or Not yet, in the design's order. */
export function bubbleChecks(state: Pick<BubbleState, BubbleGrant>): BubbleCheck[] {
  return BUBBLE_GRANTS.map((grant) => ({
    grant,
    title: CHECKS[grant].title,
    state: state[grant] ? "Allowed" : "Not yet",
  }))
}

/** The first grant the phone has not given, or nothing when the Bubble can start. */
export function firstMissing(state: Pick<BubbleState, BubbleGrant>): BubbleGrant | null {
  return BUBBLE_GRANTS.find((grant) => !state[grant]) ?? null
}

/** Whether every grant is already given; the Local Transcription row shows only then. */
export function allGranted(state: Pick<BubbleState, BubbleGrant>): boolean {
  return BUBBLE_GRANTS.every((grant) => state[grant])
}

/** The one panel the setup shows for `grant`: its step number out of four and its words. */
export function bubbleStep(grant: BubbleGrant): BubbleStep {
  return {
    grant,
    number: (BUBBLE_GRANTS.indexOf(grant) + 1) as 1 | 2 | 3 | 4,
    ...WORDS[grant],
  }
}

/** How much of the walk is behind the reader: the dots fill up to the step being asked. */
export function stepDots(grant: BubbleGrant): { number: number; filled: boolean }[] {
  const at = BUBBLE_GRANTS.indexOf(grant) + 1
  return BUBBLE_GRANTS.map((_, index) => ({ number: index + 1, filled: index + 1 <= at }))
}
