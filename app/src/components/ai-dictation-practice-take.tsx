/** A disposable device practice recording over the same native LocalTake and Dune bar as chat.
 * No host connection, composer draft, Send, or dictation-history writer participates. */
import { useEffect, useRef, useState } from "react"
import { MicIcon } from "lucide-react"
import { LocalVoiceBar } from "@/components/local-voice-bar"
import { VoiceBar, type VoiceState } from "@/components/voice-bar"
import { Button } from "@/components/ui/button"
import { LocalTake, localTakeSetup, type LocalTakeStage } from "@/chat-next/local-take"
import { micError } from "@/chat-next/take"
import type { LocalModelBridge } from "@/lib/local-model-bridge"

// A skipped exercise may unmount while its native model is finishing. Wait for that work before
// letting another practice recording reach this device's model.
let retired = Promise.resolve()

export function AIDictationPracticeTake({
  bridge,
  enabled,
  onResult,
}: {
  bridge: LocalModelBridge
  enabled: () => Promise<boolean>
  onResult: (words: string) => void
}) {
  const [words, setWords] = useState("")
  const [arming, setArming] = useState(false)
  const [state, setState] = useState<VoiceState>()
  const [levels, setLevels] = useState<number[]>()
  const [streamed, setStreamed] = useState<string[]>([])
  const [stage, setStage] = useState<LocalTakeStage>("writing")
  const [note, setNote] = useState<string>()
  const [failure, setFailure] = useState<string>()
  const recorder = useRef<HTMLDivElement>(null)
  const framed = useRef(false)
  const frameStop = () => {
    const stop = recorder.current?.querySelector<HTMLElement>(
      '[data-setup-anchor="ai-dictation-practice-mic"]',
    )
    if (!stop || framed.current) return
    framed.current = true
    const box = stop.getBoundingClientRect()
    const viewport = window.visualViewport
    const top = viewport?.offsetTop ?? 0
    if (box.top < top + 8 || box.bottom > top + (viewport?.height ?? window.innerHeight) - 8)
      stop.scrollIntoView?.({ block: "center", inline: "nearest" })
  }
  useEffect(() => {
    // When motion is disabled there is no transitionend. Wait for the Dune’s
    // normal two-frame expansion before positioning its real Stop control.
    if (
      state !== "listening" ||
      !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ||
      typeof requestAnimationFrame !== "function"
    )
      return
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(frameStop)
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [state])
  const take = useRef<LocalTake>(undefined)
  const finishing = useRef<Promise<void>>(undefined)
  const generation = useRef(0)
  const starting = useRef(false)
  const retire = () => {
    generation.current++
    starting.current = false
    const current = take.current
    const work = finishing.current
    take.current = undefined
    finishing.current = undefined
    if (current)
      retired = Promise.allSettled([retired, current.cancel(), work]).then(() => undefined)
  }
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- retire reads only refs; always cancel on unmount
  useEffect(() => () => retire(), [])
  useEffect(() => {
    onResult(words)
  }, [words, onResult])

  const reset = () => {
    retire()
    setArming(false)
    setState(undefined)
    setStreamed([])
    setLevels(undefined)
    setStage("writing")
    setFailure(undefined)
  }
  const start = async () => {
    if (starting.current || take.current) return
    starting.current = true
    framed.current = false
    const issued = ++generation.current
    setArming(true)
    setWords("")
    setNote(undefined)
    try {
      await retired
      if (issued !== generation.current) return
      const setup = await localTakeSetup(bridge, enabled)
      if (issued !== generation.current) return
      if (!setup.local || setup.problem) {
        setNote(setup.problem || "AI Dictation isn’t enabled.")
        return
      }
      const current = new LocalTake(
        bridge,
        (next) => {
          if (issued === generation.current) setLevels(next)
        },
        (next) => {
          if (issued === generation.current) setStreamed(next)
        },
        (next) => {
          if (issued === generation.current) setStage(next)
        },
      )
      take.current = current
      // Do not expose Stop while the OS permission request or audio setup is in flight.
      // Cancel still works, and LocalTake releases any stream that comes back late.
      await current.start()
      if (issued !== generation.current) await current.cancel()
      else setState("listening")
    } catch (error) {
      if (issued !== generation.current) return
      reset()
      setNote(micError(error))
    } finally {
      if (issued === generation.current) {
        starting.current = false
        setArming(false)
      }
    }
  }

  const stop = () => {
    const current = take.current
    if (!current || starting.current || finishing.current) return
    setState("hearing")
    setStage("writing")
    let work!: Promise<void>
    work = (async () => {
      try {
        const result = await current.finish()
        if (take.current !== current) return
        take.current = undefined
        setState(undefined)
        setStreamed([])
        setLevels(undefined)
        setStage("writing")
        if (result.text.trim()) setWords(result.text.trim())
        else setNote("Nothing was heard. Try again.")
      } catch (error) {
        if (take.current !== current) return
        setFailure(
          error instanceof Error && error.message
            ? error.message
            : "Couldn’t write down what you said.",
        )
        setState("failed")
      } finally {
        if (finishing.current === work) finishing.current = undefined
      }
    })()
    finishing.current = work
  }

  return (
    <div
      ref={recorder}
      className="flex flex-col gap-2"
      data-setup-anchor="ai-dictation-recorder"
      onTransitionEnd={(event) => {
        if (
          state === "listening" &&
          event.propertyName === "height" &&
          (event.target as HTMLElement).dataset.grown === "1"
        )
          frameStop()
      }}
    >
      {arming ? (
        <div className="flex items-center gap-2 rounded-[24px] bg-card p-2 ring-1 ring-border">
          <p role="status" className="min-w-0 flex-1 px-2 text-sm text-muted-foreground">
            Waiting for microphone…
          </p>
          <Button size="lg" variant="ghost" onClick={reset}>
            Cancel
          </Button>
        </div>
      ) : state ? (
        <div className="overflow-hidden rounded-[26px] bg-card ring-1 ring-border">
          {state === "failed" ? (
            <VoiceBar
              state="failed"
              ariaLabel="Private practice recording"
              retryGuideAnchor="ai-dictation-practice-mic"
              failure={failure}
              onCancel={reset}
              onStop={stop}
              onSend={stop}
              onRetry={stop}
              end={<span aria-hidden />}
            />
          ) : (
            <LocalVoiceBar
              state={state}
              ariaLabel="Private practice recording"
              stopGuideAnchor="ai-dictation-practice-mic"
              words={streamed}
              levels={levels}
              cleaning={stage === "cleaning"}
              onCancel={reset}
              onStop={stop}
              onSend={stop}
              end={<span aria-hidden />}
            />
          )}
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-[24px] bg-card p-2 ring-1 ring-border">
          <div className="min-w-0 flex-1 px-2 text-sm leading-relaxed">
            {words || <span className="text-muted-foreground">Your words appear here…</span>}
          </div>
          <Button
            size="icon-lg"
            aria-label="Record practice take"
            data-setup-anchor="ai-dictation-practice-mic"
            className="size-12"
            onClick={() => void start()}
          >
            <MicIcon />
          </Button>
        </div>
      )}
      {note && (
        <p role="status" className="text-sm text-destructive-ink">
          {note}
        </p>
      )}
      {words && !state && !arming && (
        <p className="text-xs text-muted-foreground">Hear something different? Try another take.</p>
      )}
    </div>
  )
}
