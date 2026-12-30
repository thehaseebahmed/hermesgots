/**
 * The weather's canvas, drawn over a composer box's plate and behind everything in it, silent to a
 * screen reader and to a tap. A module of its own, loaded only when there is weather to draw.
 */
import { useEffect, useRef } from "react"

import type { Weather } from "@/lib/weather-hours"
import { SCENES } from "@/lib/weather-scenes"
import { BLEED, SKY, mountWeather, type Stage, type StageOptions } from "@/lib/weather-stage"
import "./composer-weather.css"

export default function WeatherCanvas({
  weather,
  on = true,
  calm = false,
  onStage,
  from,
  onGone,
  onRise,
  onTouched,
}: StageOptions & {
  weather: Weather
  /** Out, or on its way away. */
  on?: boolean
  /** Words are in the box, so what is behind them fades. */
  calm?: boolean
  /** Handed the running weather, for a box that stirs it. */
  onStage?: (stage: Stage) => void
  /** The box was tapped or its words took focus. */
  onTouched?: () => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<Stage>(null)
  // Read as they stand when called, so a new callback never starts the weather over.
  const calls = useRef({ from, onGone, onRise, onStage, onTouched })
  useEffect(() => {
    calls.current = { from, onGone, onRise, onStage, onTouched }
  })
  useEffect(() => {
    const mounted = mountWeather(canvas.current!, SCENES[weather], {
      from: calls.current.from,
      onGone: () => calls.current.onGone?.(),
      onRise: (rise, t) => calls.current.onRise?.(rise, t),
    })
    stage.current = mounted
    calls.current.onStage?.(mounted)
    return () => mounted.destroy()
  }, [weather])
  useEffect(() => stage.current?.setOn(on), [on, weather])
  useEffect(() => stage.current?.setCalm(calm), [calm, weather])
  useEffect(() => {
    const box = canvas.current?.parentElement
    const touched = () => calls.current.onTouched?.()
    box?.addEventListener("focusin", touched)
    box?.addEventListener("click", touched, { capture: true })
    return () => {
      box?.removeEventListener("focusin", touched)
      box?.removeEventListener("click", touched, { capture: true })
    }
  }, [])
  return (
    <canvas
      ref={canvas}
      aria-hidden
      data-weather={weather}
      className="composer-weather pointer-events-none absolute -z-10"
      style={{
        left: -BLEED,
        top: -SKY,
        width: `calc(100% + ${BLEED * 2}px)`,
        height: `calc(100% + ${SKY}px)`,
      }}
    />
  )
}
