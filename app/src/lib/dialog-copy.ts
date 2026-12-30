/**
 * The budget a confirmation's body is held to.
 *
 * A confirmation is a centred `AlertDialog` at `max-w-xs`: 320px wide, 24px of padding either side
 * and 14px text, so a line holds about forty characters. Two lines is a sentence; the third is the
 * ceiling, and a fourth is the paragraph the app does not draw.
 */
export const DIALOG_CHARS_PER_LINE = 40

/** The three lines a body may fill, in characters. */
export const MAX_DIALOG_CHARS = DIALOG_CHARS_PER_LINE * 3

/** How many of those lines a body fills, counting every line as short as it can be. */
export const dialogLines = (text: string) => Math.ceil(text.length / DIALOG_CHARS_PER_LINE)
