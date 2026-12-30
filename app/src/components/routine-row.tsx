/**
 * One routine as a list row (ADR 0242): its state in the disc — failing, running, scheduled or
 * paused — with the bot's picture on its corner, the name, one line saying the failure streak or the
 * schedule and the bot, and at the end the time Chat, Code and a project's sessions draw: how long
 * since it last ran, or how long until the next run ("in 40 min"). A routine that never ran and has
 * no next run ends with nothing.
 *
 * Two screens draw it and no third: the Routines list, and a bot's profile under Upcoming. A press
 * opens the routine's page at `/routines/<bot>/<job>`.
 *
 * The bot's name is the row's only where its screen has one, and it is what makes the corner's
 * picture and the line's last word: the Routines list draws rows of many bots and names each, while
 * a bot's profile is the one bot's whose face and name stand over its rows, and names none of them
 * (ADR 0219).
 */
import { AlertTriangleIcon, CalendarClockIcon, PauseIcon } from "lucide-react"

import { ItemRow } from "@/components/item-list"
import { Spinner } from "@/components/ui/spinner"
import type { Profile } from "@/lib/db"
import type { CronJob } from "@/lib/hermes"
import { formatWhen } from "@/lib/format"
import { formatRelative } from "@/lib/relative"
import { routinePath } from "@/lib/routine-run"
import { failureWords, type Standing } from "@/lib/routine-standing"
import { describeSchedule } from "@/lib/schedule"

const TONE = {
  failing: "destructive",
  running: "warning",
  healthy: "success",
  paused: "muted",
} as const

/** The row's one line: what needs the reader, else when it runs and whose it is. */
function lineOf(job: CronJob, standing: Standing, botName?: string) {
  const says = (words: string) => (botName ? `${words} · ${botName}` : words)
  if (standing.state === "failing") return failureWords(standing)
  if (standing.state === "running") return says("Running now")
  if (standing.state === "paused") return says("Paused")
  const schedule = describeSchedule(job.schedule, job.nextRunAt)
  return schedule ? says(schedule) : botName
}

/**
 * The row's time, in the words Chat, Code and a project's sessions use (`formatWhen`: "5 min. ago", a
 * date after a day): when it last ran, or for a routine that is due, when it runs next ("in 40
 * min").
 */
function whenOf(standing: Standing, now: number) {
  if ((standing.state === "healthy" || standing.state === "running") && standing.nextAt)
    return standing.state === "running" ? undefined : formatRelative(standing.nextAt, now)
  return standing.lastAt ? formatWhen(standing.lastAt, now) : undefined
}

export function RoutineRow({
  bot,
  label,
  job,
  standing,
  now,
  selected,
  replace,
}: {
  /** Whose routine it is: its address, and its character for the picture on the disc's corner. */
  bot: Pick<Profile, "id" | "botId">
  /**
   * The bot's name as the screen words it: the corner's picture announces it and the line ends with
   * it. A screen whose rows are all one bot's passes none, and its rows wear neither.
   */
  label?: string
  job: CronJob
  standing: Standing
  now: number
  selected?: boolean
  /** Whether the press takes the place of a routine already open beside the list. */
  replace?: boolean
}) {
  const icon =
    standing.state === "failing" ? (
      <AlertTriangleIcon />
    ) : standing.state === "running" ? (
      <Spinner />
    ) : standing.state === "paused" ? (
      <PauseIcon />
    ) : (
      <CalendarClockIcon />
    )
  const line = lineOf(job, standing, label)
  return (
    <ItemRow
      icon={icon}
      tone={TONE[standing.state]}
      botId={label ? bot.botId : undefined}
      botName={label}
      title={job.title}
      line={line ? <span className="truncate">{line}</span> : undefined}
      when={whenOf(standing, now)}
      selected={selected}
      link={{ to: routinePath(bot.id, job.id), replace }}
    />
  )
}
