export type TalkSignal =
  | "connecting"
  | "listening"
  | "thinking"
  | "speaking"
  | "muted"
  | "reconnecting"
  | "ended"
  | "error"
/** Where a phone plays the call: out loud, or at the ear. */
export type TalkRoute = "speaker" | "earpiece"
export type TalkView = "call" | "transcript" | "activity"
export interface TalkJob {
  id: string
  title: string
  kind: "chat" | "code" | "research"
  status: string
  detail?: string
  session_id?: string
}
export interface TalkLine {
  who: "You" | "Bot"
  text: string
}

/** Meter updates must never redraw the rest of the app. */
export interface TalkMeter {
  get: () => number[]
  subscribe: (listener: () => void) => () => void
}
const info: Record<string, { text: string; active?: boolean; waiting?: boolean }> = {
  queued: { text: "Queued", active: true },
  running: { text: "Working", active: true },
  working: { text: "Working", active: true },
  waiting_for_approval: { text: "Needs you", active: true, waiting: true },
  needs_you: { text: "Needs you", active: true, waiting: true },
  brief: { text: "Brief", active: true },
  scope: { text: "Scope", active: true },
  reading: { text: "Reading", active: true },
  writing: { text: "Writing", active: true },
  drafting: { text: "Writing", active: true },
  reviewing: { text: "Reviewing", active: true },
  delivered: { text: "Done" },
  completed: { text: "Done" },
  done: { text: "Done" },
  failed: { text: "Failed" },
  interrupted: { text: "Interrupted" },
  cancelled: { text: "Stopped" },
  closed: { text: "Closed" },
  unknown: { text: "Unknown" },
}
export const activeWork = (status: string) => Boolean(info[status]?.active)
export const waitingWork = (status: string) => Boolean(info[status]?.waiting)
export const statusText = (status: string) => info[status]?.text ?? "Unknown"
