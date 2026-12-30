/**
 * When a place's home screen has weather on its box: a sun from 8 to 10 in the morning and a night
 * sky from 8 to 10 in the evening, by the reader's own clock, on three days of each week. The days
 * are drawn from the week itself, so every device a reader has agrees on them.
 */
import { seeded } from "./seeded.ts"

export const WEATHERS = [
  "sunny",
  "night",
  "cloudy",
  "fog",
  "rain",
  "storm",
  "snow",
  "windy",
] as const
export type Weather = (typeof WEATHERS)[number]

/** The weathers a home screen shows, and the hours of the day each one stands. */
const HOURS: { weather: Weather; from: number; to: number }[] = [
  { weather: "sunny", from: 8, to: 10 },
  { weather: "night", from: 20, to: 22 },
]
export const DAYS_A_WEEK = 3

/** The weather that is out at this moment, if any is. */
export function weatherAt(now: Date): Weather | undefined {
  const hour = now.getHours()
  const due = HOURS.find((one) => hour >= one.from && hour < one.to)
  return due && isWeatherDay(now) ? due.weather : undefined
}

/** Whether this local date is one of its week's days, the week starting on a Monday. */
function isWeatherDay(now: Date) {
  // Days since 1970, which began on a Thursday, moved on so that a Monday is the first of seven.
  const day = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000 + 3
  const rand = seeded(Math.floor(day / 7))
  const week = [0, 1, 2, 3, 4, 5, 6]
  const picked = Array.from(
    { length: DAYS_A_WEEK },
    () => week.splice(Math.floor(rand() * week.length), 1)[0],
  )
  return picked.includes(day % 7)
}

/** Calls back on each new hour and when the app comes back into sight, as a phone sleeps timers. */
export function onHour(changed: () => void) {
  let timer: ReturnType<typeof setTimeout>
  const wait = () => {
    const next = new Date()
    next.setHours(next.getHours() + 1, 0, 0, 0)
    timer = setTimeout(tick, next.getTime() - Date.now() + 50)
  }
  const tick = () => {
    changed()
    wait()
  }
  wait()
  document.addEventListener("visibilitychange", changed)
  return () => {
    clearTimeout(timer)
    document.removeEventListener("visibilitychange", changed)
  }
}
