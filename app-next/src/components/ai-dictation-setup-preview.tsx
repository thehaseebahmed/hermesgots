/** Interactive native-only coaching fixture over the exact existing settings cards and model sheet. */
import { ArrowLeftIcon } from "lucide-react"
import { useState } from "react"
import { AIDictationGuide } from "./ai-dictation-setup"
import type { AIDictationStage } from "@/lib/use-ai-dictation-guide"
import { BubbleCard } from "./bubble-card"
import { HoldCard } from "./hold-card"
import { LocalModelSheet } from "./local-model-sheet"
import { AIDictationPracticeSample } from "./ai-dictation-practice-preview"
import { useDevice } from "./responsive"
import { type BubbleGrant, firstMissing } from "@/lib/bubble-setup"
import { START_FRAMES } from "@/lib/hold-frame"
import {
  cleanupRowValue,
  modelRowValue,
  chosenModelId,
  type LocalModelId,
  type LocalModelsState,
  type PendingModels,
} from "@/lib/local-model"

type Start =
  | AIDictationStage
  | "picker"
  | "downloading"
  | "downloaded"
  | "heard"
  | "failed"
  | "permission"
  | "configured"
  | "review-model"
const READY = new Set<Start>([
  "downloaded",
  "try",
  "practice",
  "heard",
  "done",
  "configured",
  "review-model",
])
const ENABLED = new Set<Start>(["try", "practice", "heard", "done", "configured", "review-model"])
export function AIDictationSetupPreview({
  start = "intro",
  platform,
}: {
  start?: Start
  platform?: "android" | "macos"
}) {
  const device = useDevice()
  const android = platform ? platform === "android" : device === "phone"
  const [grants, setGrants] = useState({
    microphone: start !== "permission",
    overlay: start !== "permission",
    accessibility: start !== "permission",
    battery: start !== "permission",
  })
  const [asking, setAsking] = useState<BubbleGrant | null>(null)
  const [bubbleOn, setBubbleOn] = useState(start !== "permission")
  const missing = firstMissing(grants)
  const grant = (which: BubbleGrant) => {
    const next = { ...grants, [which]: true }
    setGrants(next)
    const remaining = firstMissing(next)
    setAsking(remaining)
    if (!remaining) setBubbleOn(true)
  }
  const [stage, setStage] = useState<AIDictationStage | undefined>(
    start === "permission" ||
      start === "review-model" ||
      start === "picker" ||
      start === "downloading" ||
      start === "downloaded" ||
      start === "failed"
      ? "model"
      : start === "heard"
        ? "practice"
        : start === "configured"
          ? "intro"
          : start,
  )
  const [enabled, setEnabled] = useState(ENABLED.has(start))
  const [picking, setPicking] = useState(start === "picker")
  const [state, setState] = useState<LocalModelsState>({
    recommended: "lite",
    selected: READY.has(start) ? "lite" : null,
    cleanup: "normal",
    models: [
      { id: "full", phase: "missing" },
      {
        id: "lite",
        phase:
          start === "downloading"
            ? "downloading"
            : start === "failed"
              ? "error"
              : READY.has(start)
                ? "ready"
                : "missing",
        ...(start === "downloading" ? { progress: 46 } : {}),
      },
    ],
  })
  const [pending, setPending] = useState<PendingModels>(
    start === "downloading" ? { speech: "lite" } : {},
  )
  const pick = (id: LocalModelId) => {
    if (id !== "full" && id !== "lite" && id !== "apple") return
    setState((s) => ({
      ...s,
      selected: id,
      models: s.models.map((m) => (m.id === id ? { id, phase: "ready" } : m)),
    }))
    setPending({})
    setPicking(false)
  }
  const remove = (id: LocalModelId) => {
    setState((s) => ({
      ...s,
      selected: s.selected === id ? null : s.selected,
      models: s.models.map((m) => (m.id === id ? { id, phase: "missing" } : m)),
    }))
    setPending({})
  }
  const toggle = (on: boolean) => {
    if (!on) {
      setEnabled(false)
      return
    }
    if (!stage) {
      setStage("intro")
      return
    }
    if (stage === "intro") return
    if (!chosenModelId(state)) {
      setPicking(true)
      return
    }
    setEnabled(true)
    setStage("try")
  }
  const shared = {
    preparingAI: stage === "model",
    modelName: modelRowValue(state, pending),
    cleanupName: cleanupRowValue(state, false, pending),
    onLocalTranscription: toggle,
    onPickModel: () => setPicking(true),
    onPickCleanup: () => setPicking(true),
    onPickBot: () => {},
    onToggle: () => {
      if (android && missing) setAsking(missing)
      else setBubbleOn((on) => !on)
    },
  }
  return (
    <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-background text-foreground">
      <header className="flex h-15 shrink-0 items-center gap-2 px-2">
        <button
          type="button"
          aria-label="Back to Settings"
          className="inline-flex size-11 items-center justify-center rounded-full hover:bg-accent"
        >
          <ArrowLeftIcon className="size-[22px]" />
        </button>
        <h2 className="text-xl font-semibold">Dictation</h2>
      </header>
      <div className="flex flex-1 flex-col gap-3 overflow-auto px-4 pt-1 pb-6">
        <div className="mx-auto flex w-full max-w-[600px] flex-col gap-5">
          {android ? (
            <BubbleCard
              {...shared}
              state={{
                enabled: bubbleOn,
                running: bubbleOn,
                localTranscription: enabled,
                ...grants,
              }}
              frame={{ size: 1, transparency: 0 }}
              asking={asking}
              onGrant={grant}
              onNotNow={() => setAsking(null)}
            />
          ) : (
            <HoldCard
              {...shared}
              settings={{
                enabled: true,
                key: ["AltRight"],
                look: "dune",
                localTranscription: enabled,
              }}
              localTranscription={enabled}
              botName="Hermes"
              permissions={{ accessibility: true, inputMonitoring: true }}
              onAllow={() => {}}
              onPickKey={() => {}}
              onLook={() => {}}
              frames={START_FRAMES}
            />
          )}
          {stage && !asking && (
            <AIDictationGuide
              stage={stage}
              setStage={setStage}
              models={{ state, pending, picking, busy: false }}
              smartCleanup={false}
              active={enabled}
              needsPermissions={android && Boolean(missing)}
              replay={start === "configured" || start === "review-model" || start === "permission"}
              onDecline={() => setStage(undefined)}
              onClose={() => setStage(undefined)}
              renderPractice={(index, result) => (
                <AIDictationPracticeSample
                  key={index}
                  index={index}
                  onResult={result}
                  initial={start === "heard" && index === 0}
                />
              )}
              initialHeard={start === "heard"}
            />
          )}
          <section aria-label="Today" className="flex flex-col gap-2">
            <h3 className="px-4 text-[13px] font-semibold text-muted-foreground">Today</h3>
            <div className="rounded-[20px] bg-card p-4 ring-1 ring-border">
              <p className="text-base">Let’s put the next steps together.</p>
              <p className="text-sm text-muted-foreground">Hermes · 6 words</p>
            </div>
          </section>
        </div>
      </div>
      {picking && (
        <LocalModelSheet
          state={state}
          pending={pending}
          onPick={pick}
          onDownload={pick}
          onDelete={remove}
          onCleanup={() => {}}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  )
}
