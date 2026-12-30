/**
 * The chat's composer in eight weathers. Move a pointer or a finger over the box's top edge to
 * disturb one, type to see it stand back, and send to stir it. Storybook's Mode global gives light
 * and dark, and its Viewport toolbar the widths.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"
import { useState } from "react"

import type { Thinking } from "@/lib/thinking-level"
import { morphBox } from "@/lib/motion"
import { WEATHERS, type Weather } from "@/lib/weather-hours"
import { BOTS } from "./bots"
import { BotText, MyBubble } from "./chat-parts"
import { WeatherComposer } from "./composer-weather"
import { HubScope } from "./hub-scope"
import { PlaceHome } from "./place-weather"
import { Responsive } from "./responsive"
import { StartBox, StartSend } from "./start-box"
import { EffortPicker } from "./thinking-meter"

const NAMES: Record<Weather, string> = {
  sunny: "Sunny",
  night: "Clear night",
  cloudy: "Cloudy",
  fog: "Fog",
  rain: "Rain",
  storm: "Thunderstorm",
  snow: "Snow",
  windy: "Windy",
}

const meta = {
  title: "Redesign/Molecules/Composer weather",
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <Responsive className="min-h-dvh w-full bg-background text-foreground">
        <HubScope bot={BOTS[0]} className="flex min-h-dvh w-full flex-col">
          <Story />
        </HubScope>
      </Responsive>
    ),
  ],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** What the app shows on a place's home screen from 8 to 10 in the morning. Tap it to type. */
export const Morning: Story = {
  name: "Home screen, morning",
  render: () => <HomeDemo weather="sunny" />,
}
/** And from 8 to 10 in the evening. */
export const Evening: Story = {
  name: "Home screen, evening",
  render: () => <HomeDemo weather="night" />,
}
/** All eight side by side, one column on a phone. */
export const Every: Story = {
  name: "Every weather",
  render: () => (
    <div className="mx-auto grid w-full max-w-[1120px] gap-x-8 gap-y-4 py-6 lg:grid-cols-2">
      {WEATHERS.map((weather) => (
        <section key={weather} aria-label={NAMES[weather]} className="pt-28">
          <Box weather={weather} />
          <h2 className="pt-2 text-center text-[13px] text-muted-foreground">{NAMES[weather]}</h2>
        </section>
      ))}
    </div>
  ),
}
/** Any of them at the foot of a chat, over the page as it scrolls behind. */
export const InAChat: Story = { name: "In a chat", render: () => <ChatDemo /> }

/** A low sun half risen behind the box. It leans toward the pointer, and its light with it. */
export const Sunny: Story = { render: () => <Alone weather="sunny" /> }
/** Stars and a crescent. Stars near the pointer join up; a sent message is a shooting star. */
export const ClearNight: Story = {
  name: "Clear night",
  render: () => <Alone weather="night" />,
}
/** Clouds pass behind the box and shade it. The pointer parts them. */
export const Cloudy: Story = { render: () => <Alone weather="cloudy" /> }
/** Mist rolls over the edge. The pointer wipes it clear and it closes again. */
export const Fog: Story = { render: () => <Alone weather="fog" /> }
/** Rain breaks on the edge and beads on the glass. It stays dry round the pointer. */
export const Rain: Story = { render: () => <Alone weather="rain" /> }
/** Lightning finds the pointer, and strikes when a message is sent. */
export const Thunderstorm: Story = { render: () => <Alone weather="storm" /> }
/** Snow lies on the box. The pointer sweeps it off, sending shakes it, and it settles again. */
export const Snow: Story = { render: () => <Alone weather="snow" /> }
/** Grass bows as each gust crosses the box. The pointer parts it. */
export const Windy: Story = { render: () => <Alone weather="windy" /> }

/** Words in the box: the weather inside it fades behind them, and follows the box as it grows. */
export const Typed: Story = {
  name: "With words",
  render: () => (
    <Alone
      weather="snow"
      start="Check the failing tests on the sync branch, fix what they show, and tell me which of them were flaky before you touched anything."
    />
  ),
}

function Box({ weather, start = "" }: { weather: Weather; start?: string }) {
  const [text, setText] = useState(start)
  const [level, setLevel] = useState<Thinking>("medium")
  return (
    <WeatherComposer
      weather={weather}
      botName="Hermes"
      value={text}
      onChange={setText}
      onSend={() => setText("")}
      tools={<EffortPicker level={level} own="medium" onPick={setLevel} />}
    />
  )
}

function Alone({ weather, start }: { weather: Weather; start?: string }) {
  return (
    <div className="mx-auto my-auto w-full max-w-[704px] pt-28 pb-4">
      <Box weather={weather} start={start} />
    </div>
  )
}

function ChatDemo() {
  const [weather, setWeather] = useState<Weather>("rain")
  return (
    <div className="mx-auto flex w-full max-w-[704px] flex-1 flex-col pb-4">
      <div role="radiogroup" aria-label="Weather" className="flex flex-wrap gap-1 px-4 pt-4">
        {WEATHERS.map((one) => (
          <button
            key={one}
            type="button"
            role="radio"
            aria-checked={weather === one}
            onClick={() => setWeather(one)}
            className={`h-11 rounded-full px-3 text-sm font-medium whitespace-nowrap ${
              weather === one ? "bg-foreground text-background" : "bg-muted text-muted-foreground"
            }`}
          >
            {NAMES[one]}
          </button>
        ))}
      </div>
      {/* The log rests a sky higher, so no cloud stands over its last reply. */}
      <div className="mt-auto flex flex-col gap-4 px-4 pt-8 pb-28">
        <MyBubble botName="Hermes" text="Is the staging build safe to ship?" />
        <BotText text="Yes. All 214 tests pass, and the two slow queries from Monday are gone. Shipping takes about four minutes." />
      </div>
      <Box weather={weather} />
    </div>
  )
}

/** A place's home screen and its start page: the row's weather leaves as the full box opens. */
function HomeDemo({ weather }: { weather: Weather }) {
  const [typing, setTyping] = useState(false)
  const [text, setText] = useState("")
  return (
    <div className="mx-auto flex w-full max-w-[704px] flex-1 flex-col justify-end pt-28 pb-4">
      {typing && (
        <button
          type="button"
          onClick={() => morphBox(() => setTyping(false))}
          className="mb-auto h-11 self-start rounded-full px-4 text-sm font-medium"
        >
          Back
        </button>
      )}
      <PlaceHome key={String(typing)} place={typing ? undefined : "research"} weather={weather}>
        <StartBox
          value="learn"
          text={text}
          onText={setText}
          autoFocus={typing}
          placeholder="What should Hermes look into?"
          launcher={
            typing
              ? undefined
              : { label: "Open Research composer", onOpen: () => morphBox(() => setTyping(true)) }
          }
          after={(typed) => <StartSend label="Start research" typed={typed} />}
        />
      </PlaceHome>
    </div>
  )
}
