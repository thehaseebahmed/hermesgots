/**
 * A held finger's two measures: a touch press that rests `HOLD_MS` without drifting more than
 * `HOLD_SLOP_PX` is a hold, and the press it ends in is no tap. The parts that take a hold read them
 * from here, so every hold in the app feels the same.
 */

/** How long a finger rests before the press is a hold. */
export const HOLD_MS = 450
/** How far a finger may drift before the press is a scroll instead. */
export const HOLD_SLOP_PX = 8
