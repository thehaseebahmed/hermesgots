/**
 * The sidebar's mode motion: how long the reorder mode takes to arrive or leave, and the one curve it
 * rides. The classes are written out rather than composed from `MODE_MS`, because Tailwind's compiler
 * reads candidates from this file's text and cannot see a number interpolated into a class name.
 */
export const MODE_MS = 300
export const MODE_REVEAL =
  "duration-300 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none"
