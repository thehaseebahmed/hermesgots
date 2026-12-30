/**
 * The weather on a place's home screen (ADR 0358). It comes up on the box when the screen opens
 * within its hours (`weather-hours.ts`) and leaves the moment the reader goes to type. On a phone
 * that tap opens another page with a box of its own, so that box takes the weather over and sees it
 * out while the two boxes glide into one.
 */
import {
  Suspense,
  createContext,
  lazy,
  useContext,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"

import { onHour, weatherAt, type Weather } from "@/lib/weather-hours"

const WeatherCanvas = lazy(() => import("./weather-canvas"))

const Home = createContext<{ place: string; weather?: Weather } | undefined>(undefined)

/** Marks the box inside as the one on `place`'s home screen; with no place it is any other box. */
export function PlaceHome({
  place,
  weather,
  children,
}: {
  place?: string
  /** Stands in for the hour's own weather, for a story. */
  weather?: Weather
  children: ReactNode
}) {
  return <Home.Provider value={place ? { place, weather } : undefined}>{children}</Home.Provider>
}

/** How long after one box's weather was last seen another may go on with it. */
const HANDOVER_MS = 1000
let last: { weather: Weather; rise: number; t: number; at: number; leaving: boolean } | undefined

/** The weather another box had a moment ago, as far up as it stood. */
const handedOver = () =>
  last && last.rise > 0 && performance.now() - last.at < HANDOVER_MS ? last : undefined

/** What `ComposerBox` draws behind its words: nothing, but on a home screen in the weather's hours. */
export function PlaceWeather() {
  const home = useContext(Home)
  return home ? <HomeWeather key={home.place} forced={home.weather} /> : <LeavingWeather />
}

function HomeWeather({ forced }: { forced?: Weather }) {
  const hour = useSyncExternalStore(onHour, () => weatherAt(new Date()))
  const [touched, setTouched] = useState(false)
  const [from] = useState(handedOver)
  const due = touched ? undefined : (forced ?? hour)
  /** What is on the canvas, which outlasts what is due until it has left. */
  const [drawn, setDrawn] = useState(due)
  if (due && due !== drawn) setDrawn(due)
  if (!drawn) return null
  return (
    <Suspense>
      <WeatherCanvas
        key={drawn}
        weather={drawn}
        on={Boolean(due)}
        from={from?.weather === drawn && !from.leaving ? from : undefined}
        onRise={(rise, t) => {
          last = { weather: drawn, rise, t, at: performance.now(), leaving: touched }
        }}
        onTouched={() => {
          if (last) last = { ...last, at: performance.now(), leaving: true }
          setTouched(true)
        }}
        onGone={() => setDrawn(undefined)}
      />
    </Suspense>
  )
}

function LeavingWeather() {
  const [from, setFrom] = useState(() => {
    const was = handedOver()
    return was?.leaving ? was : undefined
  })
  if (!from) return null
  return (
    <Suspense>
      <WeatherCanvas
        weather={from.weather}
        on={false}
        from={from}
        onGone={() => {
          last = undefined
          setFrom(undefined)
        }}
      />
    </Suspense>
  )
}
