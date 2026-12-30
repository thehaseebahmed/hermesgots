/**
 * What the Mac app draws at the bottom of the screen while the dictation key is held, and the take
 * behind it. The shell says when the key went down (`start`), up (`stop`) or into a chord (`cancel`);
 * this records with the same takes the composer uses — with Local Transcription on, a `LocalTake`
 * whose pieces are cut at pauses, heard by the Mac's model (Fluid Speech Pro or Apple Speech) as the
 * person talks and tidied by Smart cleanup once at the end; off, a hosted `Take` that the chosen bot's
 * host hears, as the phone's Bubble does — hands the words to the shell to copy and paste, and logs
 * the take to History.
 *
 * Two looks, chosen in Settings: the Dune view, the mound and the words as they are heard, or a
 * compact bar with the level and the clock, like a hosted take's.
 */
import { listen } from "@tauri-apps/api/event"
import { useEffect, useEffectEvent, useRef, useState } from "react"

import { readDictation, type Connection } from "@/chat-next/api"
import { micError, NO_TAKE, Take } from "@/chat-next/take"
import { LocalTake, localTakeSetup } from "@/chat-next/local-take"
import { HoldOverlayView, type HoldPhase, type HoldTarget } from "@/components/hold-overlay-view"
import {
  deliverTake,
  onHoldFrames,
  placeHoldCard,
  showHoldOverlay,
  type HoldLook,
  type HoldSettings,
} from "@/lib/desktop-dictation"
import { START_FRAMES, type HoldFrames } from "@/lib/hold-frame"
import { getBubbleProfile } from "@/lib/device-settings"
import { liveLocalModelBridge } from "@/lib/local-model-bridge"
import { logTake, type TakeChat } from "@/lib/log-take"

/** A take stops by itself here, as the phone's Bubble does. */
const LONGEST_TAKE_MS = 10 * 60 * 1000
/** How long the outcome stays up before the overlay goes. */
const OUTCOME_MS = 1100
/** How long a refusal (no model, no microphone) stays up. */
const PROBLEM_MS = 2400
/** The fade out, before the window is hidden under it. */
const FADE_MS = 160

interface HoldEvent {
  action: "start" | "stop" | "cancel"
  settings: HoldSettings
  /** On a start: the app the words will be pasted into, or null for the clipboard. */
  target?: HoldTarget | null
  /** Each look's size and transparency; the shell sizes the window, the page fades the card. */
  frames?: HoldFrames
}

export function HoldOverlay({ beforeTake }: { beforeTake?: () => void }) {
  const [look, setLook] = useState<HoldLook>("dune")
  const [frames, setFrames] = useState(START_FRAMES)
  const [target, setTarget] = useState<HoldTarget | null>(null)
  const [phase, setPhase] = useState<HoldPhase>("hidden")
  const [words, setWords] = useState<string[]>([])
  const [levels, setLevels] = useState<number[]>()
  const [startedAt, setStartedAt] = useState<number>()
  const [note, setNote] = useState<string>()
  const take = useRef<LocalTake | Take | undefined>(undefined)
  /** The bot whose host hears a hosted take, which its History row is logged to; none when local. */
  const heardBy = useRef<TakeChat | undefined>(undefined)
  /** Set while a take is being set up, finished or shown: a new press waits for it to end. */
  const busy = useRef(false)
  /** Set from a press until its take records or is refused: the only time a release waits. */
  const settingUp = useRef(false)
  const stopAsked = useRef(false)
  /** Moves on each press and each cancel, so a setup that a cancel overtook drops its take. */
  const press = useRef(0)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const longest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const hide = (after = 0) => {
    clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => {
      setPhase("hidden")
      setTimeout(() => {
        busy.current = false
        void showHoldOverlay(false).catch(() => undefined)
      }, FADE_MS)
    }, after)
  }

  const say = (words: string, after: number) => {
    setNote(words)
    setPhase("outcome")
    hide(after)
  }

  const stop = async () => {
    const current = take.current
    if (!current) {
      // A release while the take is still being set up ends it as soon as it starts; any other
      // release (a second one while this take is written down) has nothing to stop.
      if (settingUp.current) stopAsked.current = true
      return
    }
    // Taken before the first await, so a second release finds no take and a chord's cancel moves on.
    take.current = undefined
    const mine = press.current
    clearTimeout(longest.current)
    setPhase("writing")
    const chat = heardBy.current
    let result = NO_TAKE
    let failure: string | undefined
    try {
      result = await current.finish()
    } catch (error) {
      console.debug("[gots] finishing a held take", error)
      // A host says why it couldn't hear the take; that sentence is worth more than "nothing".
      if (error instanceof Error && error.message) failure = error.message
    }
    if (press.current !== mine) return
    if (failure) return say(failure, PROBLEM_MS)
    if (!result.text.trim()) return say("Didn’t hear anything", OUTCOME_MS)
    let delivered = { copied: false, pasted: false }
    try {
      delivered = await deliverTake(result.text)
    } catch (error) {
      console.debug("[gots] handing a held take over", error)
    }
    if (press.current !== mine) return
    logTake(result, current instanceof LocalTake, chat).catch((error: unknown) =>
      console.debug("[gots] logging a held take", error),
    )
    // Words that landed where the person is typing need no word of their own: the overlay just goes.
    if (delivered.pasted) return hide()
    say(
      delivered.copied ? "Copied" : "Couldn’t copy it",
      delivered.copied ? OUTCOME_MS : PROBLEM_MS,
    )
  }

  const start = async (settings: HoldSettings) => {
    if (busy.current) return
    busy.current = true
    stopAsked.current = false
    const mine = ++press.current
    clearTimeout(hideTimer.current)
    beforeTake?.()
    setLook(settings.look)
    setWords([])
    setLevels(undefined)
    setStartedAt(Date.now())
    setPhase("listening")
    settingUp.current = true
    try {
      const setup = await localTakeSetup()
      if (press.current !== mine) return
      if (setup.problem) return say(setup.problem, PROBLEM_MS)
      let next: LocalTake | Take
      if (setup.local) {
        heardBy.current = undefined
        next = new LocalTake(liveLocalModelBridge, setLevels, setWords, setPhase)
      } else {
        // Local Transcription is off: the bot chosen in Settings hears it, through its host.
        const bot = await getBubbleProfile()
        if (press.current !== mine) return
        if (!bot) return say("Link a bot first.", PROBLEM_MS)
        const link: Connection = { server: bot.baseUrl, key: bot.apiKey }
        const can = await readDictation(link).catch(() => undefined)
        if (press.current !== mine) return
        if (!can?.ready)
          return say(
            can?.reason ?? `${bot.name}’s host can’t turn speech into words yet.`,
            PROBLEM_MS,
          )
        heardBy.current = { botId: bot.id, host: { baseUrl: bot.baseUrl, apiKey: bot.apiKey } }
        next = new Take(
          link,
          can.waitMs,
          setLevels,
          can.live
            ? { provider: can.live.provider, onWords: setWords, onLive: () => {} }
            : undefined,
        )
      }
      try {
        await next.start()
      } catch (error) {
        if (press.current !== mine) return
        return say(micError(error), PROBLEM_MS)
      }
      if (press.current !== mine) return void next.cancel()
      take.current = next
    } finally {
      settingUp.current = false
    }
    longest.current = setTimeout(() => void stop(), LONGEST_TAKE_MS)
    if (stopAsked.current) void stop()
  }

  const cancel = async () => {
    press.current += 1
    clearTimeout(longest.current)
    const current = take.current
    take.current = undefined
    if (current) await current.cancel()
    else stopAsked.current = false
    hide()
  }

  const onAction = useEffectEvent((event: HoldEvent) => {
    if (event.action === "start") {
      // A press while the last take is still showing is dropped by `start`, so it keeps its own.
      if (!busy.current) setTarget(event.target ?? null)
      if (event.frames) setFrames(event.frames)
      void start(event.settings)
    } else if (event.action === "stop") void stop()
    else void cancel()
  })

  useEffect(() => {
    let unlisten: (() => void) | undefined
    let live = true
    void listen<HoldEvent>("hold://action", ({ payload }) => onAction(payload)).then(
      (stopListening) => {
        if (live) unlisten = stopListening
        else stopListening()
      },
    )
    return () => {
      live = false
      unlisten?.()
    }
  }, [])

  // Transparency changed in Settings reaches a take that is showing.
  useEffect(() => {
    const hearing = onHoldFrames(setFrames)
    hearing.catch((error: unknown) => console.debug("[gots] hearing the overlay's frames", error))
    return () => void hearing.then((stopListening) => stopListening()).catch(() => undefined)
  }, [])

  // The shell drags the card, not the window around it, so it is told where the card is drawn.
  useEffect(() => {
    if (phase === "hidden") return
    const card = document.querySelector<HTMLElement>("[data-hold-card]")
    if (!card) return
    const place = () => {
      const { x, y, width, height } = card.getBoundingClientRect()
      void placeHoldCard({ x, y, width, height }).catch(() => undefined)
    }
    place()
    const watcher = new ResizeObserver(place)
    watcher.observe(card)
    return () => watcher.disconnect()
  }, [phase, look])

  return (
    <HoldOverlayView
      look={look}
      transparency={frames[look].transparency}
      target={target}
      phase={phase}
      words={words}
      levels={levels}
      startedAt={startedAt}
      note={note}
    />
  )
}
