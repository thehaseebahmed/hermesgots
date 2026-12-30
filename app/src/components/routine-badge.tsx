/**
 * A routine's state, worn as one badge on the routine's own screen: the word and the tone both come
 * from `routineState`, so a second screen that wants the label draws the same one rather than its own
 * reading. The routines list's rows draw a state in their disc (`standingOf`). `latest` is the job's newest run, where the screen has
 * one; a screen that read the job alone leaves it off and the job's own last run speaks for it.
 *
 * How a tone is drawn lives here rather than in the routines domain (`cron.ts`), which knows the
 * states and says nothing about Tailwind: this table is the one place a tone becomes a badge.
 */
import { Badge } from "@/components/ui/badge"
import { routineState, type CronRun, type RoutineTone } from "@/lib/cron"
import type { CronJob } from "@/lib/hermes"

const TONE: Record<
  RoutineTone,
  {
    variant?: "secondary" | "destructive" | "outline"
    className?: string
  }
> = {
  secondary: { variant: "secondary" },
  warning: { className: "bg-warning/15 text-warning-ink" },
  destructive: { variant: "destructive" },
  outline: { variant: "outline" },
  success: { className: "bg-success/15 text-success" },
}

export function RoutineBadge({ job, latest }: { job: CronJob; latest?: CronRun }) {
  const { word, tone } = routineState(job, latest)
  const { variant, className } = TONE[tone]
  return (
    <Badge variant={variant} className={className}>
      {word}
    </Badge>
  )
}
