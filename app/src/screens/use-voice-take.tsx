/**
 * The composer's mic take, shared by Chat and the first-message composer: a tap starts a take, the
 * box shows the voice bar in its place, and Stop puts the words in the draft while Send sends them.
 * The take goes to the bot's host, or to the phone's own model when Local Transcription is on.
 */
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react"

import type { Draft } from "@/lib/draft"
import {
  landDictation,
  oldWordsOf,
  planDictation,
  type DictationField,
  type DictationPlan,
  type TextSpan,
} from "@/chat-next/composer-dictation"
import { LocalVoiceBar } from "@/components/local-voice-bar"
import { VoiceBar, type VoiceState } from "@/components/voice-bar"
import { canRecord, micError, Take, type TakeResult } from "@/chat-next/take"
import { LocalTake, localTakeSetup, type LocalTakeStage } from "@/chat-next/local-take"
import { liveLocalModelBridge } from "@/lib/local-model-bridge"
import { logTake } from "@/lib/log-take"
import { HostSaid, readDictation, type Connection, type DictationReady } from "@/chat-next/api"
import { tell } from "@/lib/tell"
import { play, useMicSounds } from "@/lib/sounds"
import { useOnline, useReach } from "@/lib/use-reach"

/** A press on the mic held this long talks until you let go. */
const MIC_HOLD_MS = 400
/** Let go this far from the mic and the held take is dropped. */
const SLIDE_CANCEL_PX = 80
/** How long the box's edge keeps the reason a mic can't hear you: one line, read once. */
const MIC_NOTE_MS = 8_000

/** Host STT practice explicitly chooses its host, independent of the device preference. */
export type VoicePractice = { route: "host" }

export interface VoiceTakeOptions {
  botId: string
  botName: string
  /** The bot's host: the take records to it, or to the phone when Local Transcription is on. */
  connection?: Connection
  /** The words field, whose caret a take lands at and returns to once it lands. */
  fieldRef?: RefObject<HTMLTextAreaElement | null>
  /** Whether this place shows: leaving it drops a take, so the mic never stays on behind a page. */
  onScreen?: boolean
  /** What the draft and its place are for: changing it drops the take and its state. */
  scope: string
  /** The words being typed, which a take lands in. */
  draft: Draft
  /** The words a take sends, including what was already typed. */
  onSend: (words: string) => void
  /** Takes the bars' own Send's place, as Lineup's box does to say who it sends to. */
  end?: ReactNode
  /** Escape or Cancel puts away what stands over the bar first, if anything does. */
  onCancelFirst?: () => boolean
  /** The mic was pressed with no bot to hear it, and the phone's own model is off. */
  onNoHost?: () => void
  /** A practice take never writes dictation history and never sends directly. */
  practice?: VoicePractice
  onPracticeResult?: (words: string) => void
  stopGuideAnchor?: string
  retryGuideAnchor?: string
}

export interface VoiceTake {
  /** The voice bar or local Dune panel while a take is in play; nothing otherwise. */
  voice?: ReactNode
  onTalk: () => void
  onTalkPress: (event: PointerEvent<HTMLButtonElement>) => void
  /** Whether a take is being heard now, before Stop or Send. */
  listening: boolean
  /** Current recorder state for an optional coachmark. */
  phase?: VoiceState
  cancel: () => void
  /** Ends the take and sends it, for a caller that draws Send itself. */
  onSendTake: () => void
  /** Ends the take and leaves its words in the draft. */
  onStopTake: () => void
  /** The host can't hear you yet: the mic is greyed, and a press says why. */
  micOff: boolean
  /** Why the mic can't hear you, said on the box's edge; cleared once the host can hear you. */
  note?: string
  /** Keeps the words field while a take runs on words already there, tinting those old words. */
  field?: DictationField
}

/** Readiness belongs to the actual selected STT route, never to the absence of an error.
 * Unknown settings, pending host capability and an offline host never show a ready microphone.
 * The deliberate mic press still runs the existing take preflight. */
export function useComposerDictationReady(
  connection: Connection | undefined,
  enabled: boolean,
): boolean {
  const server = connection?.server,
    key = connection?.key
  const online = useOnline()
  const reach = useReach(server ? { baseUrl: server } : undefined)
  const scope = useMemo(
    () => ({ enabled, server, key, online, reach }),
    [enabled, server, key, online, reach],
  )
  const [answer, setAnswer] = useState<{ scope: typeof scope; ready: boolean }>()
  useEffect(() => {
    if (!scope.enabled) return
    let live = true,
      generation = 0
    let permission: PermissionStatus | undefined
    const refresh = async () => {
      const mine = ++generation
      let ready = false
      try {
        if (canRecord()) {
          const next = await navigator.permissions
            ?.query({ name: "microphone" as PermissionName })
            .catch(() => undefined)
          if (!live || mine !== generation) return
          permission?.removeEventListener?.("change", changed)
          permission = next
          permission?.addEventListener?.("change", changed)
          if (permission?.state !== "denied") {
            const local = await localTakeSetup()
            if (!live || mine !== generation) return
            ready = local.local
              ? !local.problem
              : Boolean(
                  scope.online &&
                  scope.reach === "online" &&
                  scope.server &&
                  scope.key &&
                  (await readDictation({ server: scope.server, key: scope.key })).ready,
                )
          }
        }
      } catch {
        /* Unknown readiness must not route audio by guesswork. */
      }
      if (live && mine === generation) setAnswer({ scope, ready })
    }
    const changed = () => {
      if (!live || document.visibilityState === "hidden") return
      setAnswer({ scope, ready: false })
      void refresh()
    }
    void refresh()
    window.addEventListener("focus", changed)
    document.addEventListener("visibilitychange", changed)
    return () => {
      live = false
      generation++
      permission?.removeEventListener?.("change", changed)
      window.removeEventListener("focus", changed)
      document.removeEventListener("visibilitychange", changed)
    }
  }, [scope])
  return Boolean(enabled && answer?.scope === scope && answer.ready)
}

export function useVoiceTake({
  botId,
  botName,
  connection,
  fieldRef,
  onScreen = true,
  scope,
  draft,
  onSend,
  end,
  onCancelFirst,
  onNoHost,
  practice,
  onPracticeResult,
  stopGuideAnchor,
  retryGuideAnchor,
}: VoiceTakeOptions): VoiceTake {
  const server = connection?.server
  const key = connection?.key
  /** The mic: listening while you talk, hearing while the host writes it down, or failed. */
  const [mic, setMic] = useState<VoiceState>()
  const [levels, setLevels] = useState<number[]>()
  const [startedAt, setStartedAt] = useState<number>()
  const [failure, setFailure] = useState<string>()
  /** Whether the take in play is the phone's own model, so the composer draws the dune animation. */
  const [local, setLocal] = useState(false)
  const [live, setLive] = useState(false)
  /** The words the local model has streamed so far for the take in play. */
  const [localWords, setLocalWords] = useState<string[]>([])
  /** Whether a finishing local take is writing the words down or cleaning them up. */
  const [localStage, setLocalStage] = useState<LocalTakeStage>("writing")
  /** A take begun on words already in the box keeps the field and writes its words at the caret. */
  const [fieldMode, setFieldMode] = useState(false)
  /** The words that were already in the box, at their places in the field while the take runs. */
  const [fieldOld, setFieldOld] = useState<TextSpan[]>([])
  const fieldPlan = useRef<
    | {
        draft: Draft
        plan: DictationPlan
        /** The last words this take wrote into the draft, so cancel restores only its own. */
        written: string
        /** The take runs in the Dune panel, which draws the old words itself. */
        dune: boolean
      }
    | undefined
  >(undefined)
  const take = useRef<Take | LocalTake>(undefined)
  const starting = useRef(false)
  const generation = useRef(0)
  const finishing = useRef<Take | LocalTake>(undefined)
  const release = useRef<Promise<void>>(Promise.resolve())
  /** Drops the field take, putting the words that were there before it back where they stood. */
  const restoreField = () => {
    const held = fieldPlan.current
    fieldPlan.current = undefined
    if (held && held.draft.get() === held.written) {
      held.draft.place(`${held.plan.before}${held.plan.after}`, held.plan.at, fieldRef?.current)
      caretAfter.current = held.plan.at
    }
    setFieldMode(false)
    setFieldOld([])
  }
  const clearField = () => {
    fieldPlan.current = undefined
    setFieldMode(false)
    setFieldOld([])
  }
  const retire = () => {
    generation.current++
    starting.current = false
    const old = take.current
    take.current = undefined
    finishing.current = undefined
    restoreField()
    if (old)
      release.current = Promise.all([release.current, old.cancel()])
        .then(() => {})
        .catch(() => {})
  }
  /** Who hears the take in play: the box can point at another bot before the words come back. */
  const heardBy = useRef<{ botId: string; connection?: Connection }>({ botId, connection })

  /** Whether the take being heard goes straight to the bot, kept for Retry. */
  const sendsTake = useRef(false)
  // A take and its state belong to the draft they were for: changing scope starts clean.
  const [seenScope, setSeenScope] = useState(scope)
  if (seenScope !== scope) {
    setSeenScope(scope)
    setMic(undefined)
    setFailure(undefined)
    setLocal(false)
    setLive(false)
    setLocalWords([])
    setLocalStage("writing")
    setFieldMode(false)
    setFieldOld([])
  }
  useEffect(
    () => () => {
      retire()
    },
    [scope],
  )

  // Whether the host can hear you, asked once the bot is open so the mic shows it before a press.
  // With Local Transcription on in Settings, the phone's own model hears the take instead, so a
  // host that can't be reached leaves the mic as local transcription allows.
  const [heard, setHeard] = useState<DictationReady & { server?: string; key?: string }>()
  // A different bot's readiness (including the selected live provider) says nothing about this one.
  const hears = heard?.server === server && heard?.key === key ? heard : undefined
  /**
   * Why the mic can't hear you, said on the box's edge rather than over the thread: a toast over a
   * chat is a sentence you have to catch, and this one is about the control under your thumb. It
   * goes when the host says it can hear again, and on its own after a while either way.
   */
  const [micNote, setMicNote] = useState<string>()
  useEffect(() => {
    if (server === undefined || key === undefined) return
    let live = true
    void (async () => {
      const answer = await readDictation({ server, key }).catch(() => undefined)
      const setup =
        practice?.route === "host" ? { local: false, problem: undefined } : await localTakeSetup()
      if (!live) return
      const next = !setup.local
        ? answer
        : setup.problem
          ? { ready: false, reason: setup.problem }
          : { ready: true }
      setHeard(next && { ...next, server, key })
      if (next?.ready) setMicNote(undefined)
    })()
    return () => {
      live = false
    }
  }, [server, key, practice?.route])
  // The note is a passing sentence, not a state of the screen: a host that can hear again takes it
  // away, and so does the clock, since nothing here has to be acted on.
  useEffect(() => {
    if (!micNote) return
    const timer = window.setTimeout(() => setMicNote(undefined), MIC_NOTE_MS)
    return () => window.clearTimeout(timer)
  }, [micNote])
  const sendNow = useRef(onSend)
  useEffect(() => {
    sendNow.current = onSend
  }, [onSend])
  const dictationAt = useRef<number | null>(null)
  const caretAfter = useRef<number | null>(null)
  // Once a take has landed and the mic is put away, the caret goes after the words it brought. The
  // box draws the words after the draft holds them, so the caret waits a frame for that.
  const micNow = useRef(mic)
  const placeCaret = useEffectEvent(() => {
    if (micNow.current !== undefined || caretAfter.current === null) return
    const el = fieldRef?.current
    if (!el) return
    const caret = caretAfter.current
    caretAfter.current = null
    el.focus({ preventScroll: true })
    el.setSelectionRange(caret, caret)
  })
  useEffect(() => {
    micNow.current = mic
    placeCaret()
  }, [mic])
  useEffect(
    () =>
      draft.subscribe(() => {
        // Only a take's words wait for a caret; a typed key schedules nothing.
        if (caretAfter.current !== null) requestAnimationFrame(() => placeCaret())
      }),
    [draft],
  )

  /** The words as they arrive: into the field at the caret when it is kept, otherwise into the panel. */
  const heardWords = (v: string[]) => {
    const held = fieldPlan.current
    if (!held || held.dune) {
      setLocalWords(v)
      return
    }
    const words = v.join(" ")
    const landed = landDictation(held.plan, words)
    held.written = landed.text
    held.draft.place(landed.text, landed.caret, fieldRef?.current)
    setFieldOld(oldWordsOf(held.plan, words))
  }

  /** A tap starts a take and the bar ends it. */
  const startTake = async () => {
    const link = connection
    if (take.current || starting.current) return
    if (!link && !onNoHost) return
    starting.current = true
    const attempt = ++generation.current
    const active = () => generation.current === attempt
    await release.current
    if (!active()) return
    const baseText = draft.get()
    const openedAt = fieldRef?.current?.selectionStart ?? baseText.length
    const at = Math.min(Math.max(openedAt, 0), baseText.length)
    dictationAt.current = at
    const plan = baseText.trim() ? planDictation(baseText, at) : undefined
    const setup =
      practice?.route === "host"
        ? { local: false, problem: undefined }
        : await localTakeSetup().catch(() => ({
            local: true,
            problem: "Couldn’t read transcription settings.",
          }))
    if (!active()) return
    // A previous async start/cancel may have completed while setup was being read.
    starting.current = false
    if (!link && !setup.local) return onNoHost?.()
    heardBy.current = { botId, connection }
    let next: Take | LocalTake
    let usesDune = setup.local
    if (setup.local) {
      // Settings' Local Transcription switch is on: the phone's model hears the take, and the
      // sentence says what is missing rather than the mic quietly going to the host.
      if (setup.problem) return void setMicNote(setup.problem)
      if (!canRecord()) return void setMicNote("This device can’t record sound.")
      next = new LocalTake(
        liveLocalModelBridge,
        (v) => {
          if (active()) setLevels(v)
        },
        (v) => {
          if (active()) heardWords(v)
        },
        (v) => {
          if (active()) setLocalStage(v)
        },
      )
      setLocal(true)
      setLocalWords([])
      setLocalStage("writing")
    } else {
      if (!link) return
      setLocal(false)
      setLive(false)
      setLocalWords([])
      setLocalStage("writing")
      // Resolve the current provider for each take, not the bot-open snapshot.
      starting.current = true
      const can = await readDictation(link).catch(() => undefined)
      if (!active()) return
      starting.current = false
      if (can) setHeard({ ...can, server, key })
      if (!can?.ready) {
        setMicNote(can?.reason ?? `${botName}’s host can’t turn speech into words yet.`)
        return
      }
      if (!canRecord()) return void setMicNote("This device can’t record sound.")
      // The selected provider determines the first recording frame, not the later live
      // session acknowledgement. Only an actual streaming failure switches to upload.
      setLive(Boolean(can.live))
      usesDune = Boolean(can.live)
      next = new Take(
        link,
        can.waitMs,
        (v) => {
          if (active()) setLevels(v)
        },
        can.live
          ? {
              provider: can.live.provider,
              onWords: (v) => {
                if (active()) heardWords(v)
              },
              onLive: (v) => {
                if (active()) setLive(v)
              },
            }
          : undefined,
      )
    }
    if (plan) {
      fieldPlan.current = { draft, plan, written: baseText, dune: usesDune }
      setFieldMode(true)
      setFieldOld(usesDune ? [] : oldWordsOf(plan, ""))
    } else {
      fieldPlan.current = undefined
      setFieldMode(false)
      setFieldOld([])
    }
    take.current = next
    setFailure(undefined)
    setLevels(undefined)
    setStartedAt(undefined)
    setMic("listening")
    try {
      await next.start()
    } catch (error) {
      if (take.current === next) {
        take.current = undefined
        setMic(undefined)
        setLocal(false)
        setLive(false)
        setLocalWords([])
        setLocalStage("writing")
        restoreField()
      }
      if (active()) {
        if (practice) setMicNote(micError(error))
        else tell(micError(error), "failure")
      }
      return
    }
    // Cancelled while the mic was being asked for.
    if (take.current !== next) return void next.cancel()
    setStartedAt(Date.now())
  }

  /**
   * The take as its bot's host keeps it: one History row per take that finishes here, with what heard
   * it and what tidied it. The phone's own model names itself; a hosted take carries only what its
   * host answered. A write that fails costs the take nothing — the words are already in the box — and
   * the row's id is the phone's, so a take handed over twice is one row.
   *
   * A take the phone heard never reached a bot, so its row goes to the log's own bot — the sync
   * server's default profile — rather than to the bot whose chat it landed in (ADR 0288).
   */
  const keepTake = (result: TakeResult, heardOnPhone: boolean) => {
    const { botId, connection } = heardBy.current
    const host = connection ? { baseUrl: connection.server, apiKey: connection.key } : undefined
    logTake(result, heardOnPhone, { botId, host }).catch((error: unknown) => {
      console.debug("[gots] writing a take to its bot’s history", error)
    })
  }

  /** Stop puts the words in the box; Send sends them. A failed take keeps its pieces for Retry. */
  const endTake = async (sendIt: boolean) => {
    const current = take.current
    if (!current || finishing.current === current) return
    finishing.current = current
    if (practice) sendIt = false
    sendsTake.current = sendIt
    setLocalStage("writing")
    setMic("hearing")
    try {
      const result = await current.finish()
      if (take.current !== current) return
      take.current = undefined
      setMic(undefined)
      setLocal(false)
      setLive(false)
      setLocalWords([])
      setLocalStage("writing")
      const heard = result.text.trim()
      const held = fieldPlan.current
      if (!heard) {
        if (held) restoreField()
        if (practice) setMicNote("Nothing was heard. Try again.")
        else tell("Nothing was heard. Try again.", "warning")
        return
      }
      if (!practice) keepTake(result, current instanceof LocalTake)
      if (sendIt) {
        if (held) {
          const landed = landDictation(held.plan, heard)
          held.written = landed.text
          draft.place(landed.text, landed.caret, fieldRef?.current)
          caretAfter.current = landed.caret
          clearField()
          play("send")
          sendNow.current(landed.text)
          if (practice) onPracticeResult?.(heard)
          return
        }
        const typed = draft.get()
        play("send")
        sendNow.current(typed.trim() ? `${typed.trimEnd()} ${heard}` : heard)
        return
      }
      if (held) {
        const landed = landDictation(held.plan, heard)
        held.written = landed.text
        draft.place(landed.text, landed.caret, fieldRef?.current)
        caretAfter.current = landed.caret
        clearField()
        if (practice) onPracticeResult?.(heard)
        return
      }
      // The words land where the caret stood when the take started, with a space either side.
      const typed = draft.get()
      const at = Math.min(dictationAt.current ?? typed.length, typed.length)
      const before = typed.slice(0, at)
      const after = typed.slice(at)
      const lead = before && !/\s$/.test(before) ? " " : ""
      const tail = after && !/^\s/.test(after) ? " " : ""
      const landed = `${before}${lead}${heard}${tail}${after}`
      let caret = before.length + lead.length + heard.length + tail.length
      while (landed[caret] === " ") caret += 1
      caretAfter.current = caret
      draft.set(landed)
      if (practice) onPracticeResult?.(heard)
    } catch (error) {
      if (take.current !== current) return
      const held = fieldPlan.current
      if (held) {
        const base = `${held.plan.before}${held.plan.after}`
        held.written = base
        draft.place(base, held.plan.at, fieldRef?.current)
        setFieldOld(oldWordsOf(held.plan, ""))
      }
      const said =
        error instanceof HostSaid
          ? error.message
          : error instanceof Error && error.message
            ? error.message
            : `${botName} couldn’t hear that.`
      setFailure(said)
      play("failure")
      setMic("failed")
    } finally {
      if (finishing.current === current) finishing.current = undefined
    }
  }
  const cancelTake = () => {
    retire()
    setMic(undefined)
    setFailure(undefined)
    setLocal(false)
    setLive(false)
    setLocalWords([])
    setLocalStage("writing")
  }

  const cancelBar = () => {
    if (!onCancelFirst?.()) cancelTake()
  }
  // Another page drops the take: the mic never stays on behind a page.
  const leave = useEffectEvent(() => {
    if (take.current || mic || starting.current) cancelTake()
  })
  useEffect(() => {
    if (!onScreen) leave()
  }, [onScreen])

  // Held past HOLD_MS, the mic talks until you let go; slide away first and the take is dropped.
  const pressMic = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    const from = { x: event.clientX, y: event.clientY }
    const up = (end: globalThis.PointerEvent) => {
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", up)
      const since = take.current ? startedRef.current : undefined
      // A tap, a hold that ended while the mic was still being asked for, or a press the browser
      // took over keeps recording: the bar's own buttons end it then.
      if (since === undefined || end.type === "pointercancel") return
      if (Date.now() - since < MIC_HOLD_MS) return
      const away = Math.hypot(end.clientX - from.x, end.clientY - from.y) > SLIDE_CANCEL_PX
      if (away) cancelTake()
      else void endTake(false)
    }
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", up)
    void startTake()
  }
  const startedRef = useRef<number>(undefined)
  useEffect(() => {
    startedRef.current = startedAt
  }, [startedAt])

  // Not until the mic is really on: asking for it can still be refused.
  useMicSounds(mic === "listening" && startedAt !== undefined)

  const duneActive = Boolean(mic) && (local || live) && mic !== "failed"
  const plan = fieldMode ? fieldPlan.current?.plan : undefined
  const beforeWords = plan?.before.split(/\s+/).filter(Boolean)
  const afterWords = plan?.after.split(/\s+/).filter(Boolean)

  return {
    voice: mic ? (
      duneActive ? (
        <LocalVoiceBar
          state={mic}
          words={localWords}
          beforeWords={beforeWords}
          afterWords={afterWords}
          hosted={live}
          levels={levels}
          cleaning={localStage === "cleaning"}
          onCancel={cancelBar}
          onStop={() => void endTake(false)}
          onSend={() => void endTake(true)}
          end={end ?? (practice ? <span aria-hidden /> : undefined)}
          stopGuideAnchor={stopGuideAnchor}
        />
      ) : fieldMode ? (
        <VoiceBar
          under
          state={mic}
          levels={levels}
          startedAt={startedAt}
          failure={failure}
          writing={local ? (localStage === "cleaning" ? "Tidying" : "Writing") : undefined}
          onCancel={cancelBar}
          onStop={() => void endTake(false)}
          onSend={() => void endTake(true)}
          onRetry={() => void endTake(sendsTake.current)}
          retryGuideAnchor={retryGuideAnchor}
          end={practice ? <span aria-hidden /> : undefined}
          stopGuideAnchor={stopGuideAnchor}
        />
      ) : (
        <VoiceBar
          state={mic}
          levels={levels}
          startedAt={startedAt}
          failure={failure}
          onCancel={cancelBar}
          onStop={() => void endTake(false)}
          onSend={() => void endTake(true)}
          onRetry={() => void endTake(sendsTake.current)}
          retryGuideAnchor={retryGuideAnchor}
          end={end ?? (practice ? <span aria-hidden /> : undefined)}
          stopGuideAnchor={stopGuideAnchor}
        />
      )
    ) : undefined,
    onTalk: () => void startTake(),
    onTalkPress: pressMic,
    listening: mic === "listening",
    phase: mic,
    cancel: cancelTake,
    onSendTake: () => void endTake(true),
    onStopTake: () => void endTake(false),
    micOff: hears !== undefined && !hears.ready,
    note: micNote,
    field: fieldMode && !duneActive ? { keep: true, old: fieldOld } : undefined,
  }
}
