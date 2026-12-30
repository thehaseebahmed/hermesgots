/**
 * The composer with weather on it is still the composer: the weather is one silent canvas behind the
 * words, and typing and sending go through it untouched, even where no canvas can be drawn.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { useState } from "react"

import { WeatherComposer } from "@/components/composer-weather"
import { WEATHERS } from "@/lib/weather-scenes"
import { CORNER, edgeAt } from "@/lib/weather-stage"
import { click, find, mount } from "./component-kit"

test("every weather is a silent layer in the box, and a message still sends", async () => {
  const sent: string[] = []
  function Box({ weather }: { weather: (typeof WEATHERS)[number] }) {
    const [value, setValue] = useState(weather as string)
    return (
      <section data-box={weather}>
        <WeatherComposer
          weather={weather}
          botName="Hermes"
          value={value}
          onSend={() => {
            sent.push(value)
            setValue("")
          }}
        />
      </section>
    )
  }
  const boxes = WEATHERS.map((weather) => <Box key={weather} weather={weather} />)
  await mount(boxes, async () => {
    for (const weather of WEATHERS) {
      const box = `[data-box="${weather}"]`
      const layer = find(`${box} [data-slot="composer-box"] > canvas[data-weather="${weather}"]`)
      assert.equal(layer?.getAttribute("aria-hidden"), "true")
      await click(find(`${box} button[type="submit"]`))
    }
    assert.deepEqual(sent, [...WEATHERS])
  })
})

test("the weather's ground follows the box's round corners", () => {
  assert.equal(edgeAt(200, 400), 0)
  assert.equal(edgeAt(CORNER, 400), 0)
  assert.equal(edgeAt(0, 400), CORNER)
  assert.equal(edgeAt(400, 400), CORNER)
  assert.equal(edgeAt(10, 400), edgeAt(390, 400))
})
