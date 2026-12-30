import { REFRESH, refreshWords } from "./canvas-data"
import { StepSlider } from "./step-slider"

/** Where a pace sits on the stepper: its own step, or the nearest one for a pace the host set. */
function stepOf(minutes: number) {
  const at = REFRESH.findIndex((r) => r.minutes === minutes)
  if (at >= 0) return at
  if (minutes <= 0) return REFRESH.length - 1
  let best = 0
  REFRESH.forEach((r, i) => {
    if (r.minutes > 0 && Math.abs(r.minutes - minutes) < Math.abs(REFRESH[best].minutes - minutes))
      best = i
  })
  return best
}

/**
 * How often a widget is drawn, as a stepped slider from every 15 minutes at one end to by hand at
 * the other. The thumb follows the finger from step to step and the pace is saved when it lets go.
 */
export function RefreshStepper({
  minutes,
  onChange,
}: {
  minutes: number
  onChange: (minutes: number) => void
}) {
  const last = REFRESH.length - 1
  return (
    <div className="flex flex-col gap-1">
      <StepSlider
        label="Refresh"
        step={stepOf(minutes)}
        last={last}
        // A pace the host set can fall between two steps; it is said as it is until the thumb moves.
        words={(step, held) =>
          refreshWords(held ? REFRESH[step].minutes : minutes).replace(/^./, (c) => c.toUpperCase())
        }
        onStep={(step) => {
          if (REFRESH[step].minutes !== minutes) onChange(REFRESH[step].minutes)
        }}
      />
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{REFRESH[0].name}</span>
        <span>{REFRESH[last].name}</span>
      </div>
    </div>
  )
}
