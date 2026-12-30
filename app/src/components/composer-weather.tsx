/**
 * The chat's composer with weather on it. The box, its words and its controls are `Composer`'s own;
 * the weather is one canvas over its plate and behind everything in it, silent to a screen reader
 * and to a tap. It stands back once there are words and stirs once when they are sent.
 */
import { useEffect, useRef, type ComponentProps } from "react"

import { SCENES, type Weather } from "@/lib/weather-scenes"
import { BLEED, SKY, mountWeather, type Stage } from "@/lib/weather-stage"
import { cn } from "@/lib/utils"
import { Composer } from "./composer"
import "./composer-weather.css"

export function WeatherComposer({
  weather,
  onSend,
  className,
  ...props
}: Omit<ComponentProps<typeof Composer>, "backdrop"> & { weather: Weather }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<Stage>(null)
  const typed = props.value.trim().length > 0
  useEffect(() => {
    const mounted = mountWeather(canvas.current!, SCENES[weather])
    stage.current = mounted
    return () => mounted.destroy()
  }, [weather])
  useEffect(() => stage.current?.setCalm(typed), [typed, weather])
  return (
    <Composer
      {...props}
      className={cn("composer-weathered", className)}
      onSend={() => {
        const kept = onSend?.()
        if (kept !== false) stage.current?.stir()
        return kept
      }}
      backdrop={
        <canvas
          ref={canvas}
          key={weather}
          aria-hidden
          data-weather={weather}
          className="composer-weather pointer-events-none absolute -z-10 motion-safe:animate-in motion-safe:duration-500 motion-safe:fade-in"
          style={{
            left: -BLEED,
            top: -SKY,
            width: `calc(100% + ${BLEED * 2}px)`,
            height: `calc(100% + ${SKY}px)`,
          }}
        />
      }
    />
  )
}
