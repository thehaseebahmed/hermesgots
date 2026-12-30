/**
 * The chat's composer with any of the eight weathers on it, for Storybook. The box, its words and its
 * controls are `Composer`'s own. The weather stands back once there are words and stirs once when
 * they are sent.
 */
import { useRef, type ComponentProps } from "react"

import type { Weather } from "@/lib/weather-hours"
import type { Stage } from "@/lib/weather-stage"
import { Composer } from "./composer"
import WeatherCanvas from "./weather-canvas"

export function WeatherComposer({
  weather,
  onSend,
  ...props
}: Omit<ComponentProps<typeof Composer>, "backdrop"> & { weather: Weather }) {
  const stage = useRef<Stage>(null)
  return (
    <Composer
      {...props}
      onSend={() => {
        const kept = onSend?.()
        if (kept !== false) stage.current?.stir()
        return kept
      }}
      backdrop={
        <WeatherCanvas
          key={weather}
          weather={weather}
          calm={props.value.trim().length > 0}
          onStage={(running) => {
            stage.current = running
          }}
        />
      }
    />
  )
}
