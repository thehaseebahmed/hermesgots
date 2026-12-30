/**
 * The greeting a new session opens with. Each part of the reader's own day has a few variations —
 * late night never says good night; it asks whether they're a night owl — and the one on screen is
 * picked by a hash of the local date, so it turns over from day to day and stays put while the page
 * is open. Import-free so the unit tier can test it.
 */

export type DayPart = "morning" | "afternoon" | "evening" | "night"

/** Every part of the day, in the order a day meets them. */
export const DAY_PARTS: readonly DayPart[] = ["morning", "afternoon", "evening", "night"]

const GREETINGS: Record<DayPart, readonly string[]> = {
  morning: ["Good morning", "Morning, early bird", "Rise and shine", "Hello, sunshine"],
  afternoon: ["Good afternoon", "Afternoon, let's get into it", "Hey, hope your day's going well", "Good day to you"],
  evening: ["Good evening", "Evening, how was your day?", "Hey, winding down?", "The day's winding down"],
  night: ["So you're a night owl.", "Still up? I'm here.", "Burning the midnight oil?", "The night is young."],
}

/** The part of the day a local hour belongs to: morning 05–11, afternoon 12–16, evening 17–20, night otherwise. */
export function dayPart(hour: number): DayPart {
  if (hour >= 5 && hour < 12) return "morning"
  if (hour >= 12 && hour < 17) return "afternoon"
  if (hour >= 17 && hour < 21) return "evening"
  return "night"
}

/** The variations a part of the day can greet with. */
export function dayPartGreetings(part: DayPart): readonly string[] {
  return GREETINGS[part]
}

/** FNV-1a over the local date, so one day keeps one greeting and the next day turns it over. */
function dayHash(date: Date): number {
  const key = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
  let hash = 0x811c9dc5
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/** The greeting for a local date and hour: the part of day's pool, chosen by the day's hash. */
export function greeting(date: Date = new Date()): string {
  const pool = GREETINGS[dayPart(date.getHours())]
  return pool[dayHash(date) % pool.length] as string
}
