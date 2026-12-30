import { MAX_DISPLAY_NAME_LENGTH } from "./types.ts"

/**
 * Whether a bot's name is longer than the app draws, measured in characters rather than in the
 * UTF-16 units `length` counts: a name of 60 emoji is 60 characters and 120 units, and the cap the
 * app's other name fields take is a count of what the reader typed.
 */
export function displayNameTooLong(name: string): boolean {
  return [...name].length > MAX_DISPLAY_NAME_LENGTH
}
