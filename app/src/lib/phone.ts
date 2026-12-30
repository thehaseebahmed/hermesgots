/**
 * A bot's Android phone through DroidPod, as its host's Gots plugin answers it (`/phone`,
 * `plugin/phone_view.py`): the pairing, how the phone is, who is driving it and what a stuck bot asked
 * for, and one picture of its screen. Import-free so a unit test can drive it.
 */
export const PHONE_FEATURE = "phone"

/** Whether a call is one of the bot's on its phone, which its chat draws live while it works. */
export const usesPhone = (tool: string) => tool.startsWith("phone_")

/** What DroidPod is, in its maker's words. */
export const DROIDPOD_URL = "https://github.com/HyunSeob/droidpod"

export type PhoneStatus =
  "not_paired" | "pairing" | "ready" | "unreachable" | "signed_out" | "owner_control" | "unknown"

export interface PhoneWaiting {
  message: string
  session: string
}

export interface PhoneRecord {
  status: PhoneStatus
  /** While the owner approves on the phone: the code to match and the page to approve it on. */
  pairing?: { code: string; url: string }
  /** Why the last pairing ended without a phone. */
  failed?: string
  model?: string
  locked?: boolean
  /** You are driving it, and the bot stays out. */
  held: boolean
  waiting?: PhoneWaiting
}

export interface PhoneFrame {
  held: boolean
  waiting?: PhoneWaiting
  /** Names the picture, so the next ask can say which one it already has. */
  frame: string
  /** A data URL, or undefined where the picture hasn't changed. */
  image?: string
  width: number
  height: number
  screenWidth: number
  screenHeight: number
  /** Where the bot last touched, as fractions of the screen: what a small view keeps in sight. */
  focus?: { x: number; y: number }
  /** Why the newest picture didn't come, over the last one that did: an app the phone keeps from bots. */
  blocked?: string
}

/** A point is in the picture's pixels; the host turns it into the screen's. */
export type PhoneAction =
  | { type: "tap" | "long_tap"; x: number; y: number }
  | { type: "swipe"; x: number; y: number; to_x: number; to_y: number }
  | { type: "text"; text: string }
  | { type: "key"; key: "enter" | "backspace" }
  | { type: "nav"; action: "back" | "home" | "recents" }

const STATUSES: readonly PhoneStatus[] = [
  "not_paired",
  "pairing",
  "ready",
  "unreachable",
  "signed_out",
  "owner_control",
]

const object = (value: unknown) =>
  (value && typeof value === "object" ? value : {}) as Record<string, unknown>
const text = (value: unknown) => (typeof value === "string" ? value : "")
const size = (value: unknown) => (typeof value === "number" && value > 0 ? value : 0)

function waitingOf(raw: Record<string, unknown>): { waiting?: PhoneWaiting } {
  const waiting = object(raw.waiting)
  return text(waiting.message)
    ? { waiting: { message: text(waiting.message), session: text(waiting.session) } }
    : {}
}

/** An answer nobody can read is a phone that isn't checked yet. */
export function phoneRecord(body: unknown): PhoneRecord {
  const raw = object(body)
  const pairing = object(raw.pairing)
  return {
    status: STATUSES.find((one) => one === raw.status) ?? "unknown",
    ...(text(pairing.user_code) && text(pairing.verify_url)
      ? { pairing: { code: text(pairing.user_code), url: text(pairing.verify_url) } }
      : {}),
    ...(text(raw.failed) ? { failed: text(raw.failed) } : {}),
    ...(text(raw.model) ? { model: text(raw.model) } : {}),
    ...(typeof raw.locked === "boolean" ? { locked: raw.locked } : {}),
    held: raw.control === "human",
    ...waitingOf(raw),
  }
}

export function phoneFrame(body: unknown): PhoneFrame | undefined {
  const raw = object(body)
  if (!text(raw.id)) return undefined
  return {
    held: raw.control === "human",
    ...waitingOf(raw),
    frame: text(raw.id),
    ...(text(raw.image) ? { image: `data:image/jpeg;base64,${text(raw.image)}` } : {}),
    width: size(raw.width),
    height: size(raw.height),
    screenWidth: size(raw.screen_width),
    screenHeight: size(raw.screen_height),
    ...(text(raw.blocked) ? { blocked: text(raw.blocked) } : {}),
    ...focusOf(raw.focus),
  }
}

const fraction = (value: unknown) =>
  typeof value === "number" && value >= 0 && value <= 1 ? value : undefined

function focusOf(value: unknown): { focus?: { x: number; y: number } } {
  const raw = object(value)
  const x = fraction(raw.x)
  const y = fraction(raw.y)
  return x === undefined || y === undefined ? {} : { focus: { x, y } }
}

/**
 * How far up a phone's screen moves in a frame of `box` (height over width) so the point `y` (a
 * fraction of the screen) stands in its middle, kept from showing past either end: a share of the
 * screen's own height, as a CSS translate takes it.
 */
export function panOf(y: number, screen: { width: number; height: number }, box: number) {
  const tall = screen.width > 0 ? screen.height / screen.width : 0
  if (tall <= box) return 0
  const top = Math.min(Math.max(y * tall - box / 2, 0), tall - box)
  return top / tall
}

/** The host refuses a point without both sizes, so every point carries them. */
export const withSizes = (action: PhoneAction, frame: PhoneFrame) =>
  "x" in action
    ? {
        ...action,
        width: frame.width,
        height: frame.height,
        screen_width: frame.screenWidth,
        screen_height: frame.screenHeight,
      }
    : action

/** Where a finger at `point` in a box of `box` lands in a picture of `picture`, drawn to fit. */
export function pointOnPicture(
  point: { x: number; y: number },
  box: { width: number; height: number },
  picture: { width: number; height: number },
) {
  const scale = Math.min(box.width / picture.width, box.height / picture.height)
  const left = (box.width - picture.width * scale) / 2
  const top = (box.height - picture.height * scale) / 2
  const x = (point.x - left) / scale
  const y = (point.y - top) / scale
  if (x < 0 || y < 0 || x > picture.width || y > picture.height) return undefined
  return { x: Math.round(x), y: Math.round(y) }
}

export function phoneLine(record: PhoneRecord) {
  switch (record.status) {
    case "ready":
      return record.locked ? "Locked" : "Connected"
    case "pairing":
      return "Waiting for you on the phone"
    case "unreachable":
      return "The phone isn’t answering"
    case "signed_out":
      return "The phone no longer lets this bot in"
    case "owner_control":
      return "You’re using it in DroidPod"
    case "not_paired":
      return "No phone paired"
    default:
      return "Not checked yet"
  }
}

/** Why a pairing ended, in a sentence. */
export function pairingEnded(failed: string | undefined) {
  if (!failed) return undefined
  if (failed === "declined") return "The pairing was declined on the phone."
  if (failed === "expired") return "The pairing code ran out. Try again."
  return "The pairing didn’t finish. Try again."
}

/** What a picture the phone held back says in place of the screen. */
export function blockedLine(code: string | undefined) {
  if (!code) return undefined
  if (code === "blocked_app" || code === "protected_ui")
    return "This app is kept from bots. Open it in DroidPod’s Take Control."
  if (code === "busy") return undefined
  return "The phone didn’t send a new picture."
}
