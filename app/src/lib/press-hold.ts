/**
 * A held finger, as one rule: a touch press that rests long enough without drifting is a hold, and
 * the press a hold ends in is no tap. Pure, so `scripts/test-press-hold.mjs` runs it as a rule; the
 * rail's peek (`components/rail-peek.tsx`) drives it from its pointer events and its own timer.
 */

/** How long a finger rests before the press is a hold. */
export const HOLD_MS = 450
/** How far a finger may drift before the press is a scroll instead. */
export const HOLD_SLOP_PX = 8

export type Hold =
  /** No touch press is under way. */
  | { phase: "idle" }
  /** A finger is down and the timer runs. */
  | { phase: "pressing"; x: number; y: number }
  /** The timer ran out under the finger: the hold fired, and the press it ends in is swallowed. */
  | { phase: "held" }

export type HoldEvent =
  | { type: "down"; touch: boolean; x: number; y: number }
  | { type: "move"; x: number; y: number }
  | { type: "up" }
  | { type: "elapsed" }
  | { type: "click" }

export interface HoldStep {
  hold: Hold
  /** Start the timer (`HOLD_MS`). */
  arm?: true
  /** Stop the timer. */
  disarm?: true
  /** The hold fired. */
  fire?: true
  /** The click this event is should do nothing. */
  swallow?: true
}

export const IDLE: Hold = { phase: "idle" }

/**
 * The next state of a hold for one event. Every press starts the rule over, so a hold whose release
 * sent no click (iOS sends none) is forgotten by the next press rather than swallowing it.
 */
export function stepHold(hold: Hold, event: HoldEvent): HoldStep {
  switch (event.type) {
    case "down":
      return event.touch
        ? { hold: { phase: "pressing", x: event.x, y: event.y }, arm: true }
        : { hold: IDLE, disarm: true }
    case "move":
      if (hold.phase !== "pressing") return { hold }
      return Math.hypot(event.x - hold.x, event.y - hold.y) > HOLD_SLOP_PX
        ? { hold: IDLE, disarm: true }
        : { hold }
    case "elapsed":
      return hold.phase === "pressing" ? { hold: { phase: "held" }, fire: true } : { hold }
    case "up":
      // A lift before the timer is a tap; one after it waits for the click it may send.
      return hold.phase === "pressing" ? { hold: IDLE, disarm: true } : { hold }
    case "click":
      return hold.phase === "held" ? { hold: IDLE, swallow: true } : { hold: IDLE }
  }
}

/** Whether the phone's own long-press menu is held back: a press is under way or has fired. */
export const holdsMenu = (hold: Hold) => hold.phase !== "idle"
