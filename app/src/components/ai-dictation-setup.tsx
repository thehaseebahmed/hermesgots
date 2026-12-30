/** A small coaching layer over the real native settings, never a second model picker. */
import { useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { GuideTip } from "@/components/setup-guide-tip"
import { AskOnce } from "@/components/sheets"
import { AIDictationPracticeTake } from "@/components/ai-dictation-practice-take"
import { chosenModelId } from "@/lib/local-model"
import type { LocalModelBridge } from "@/lib/local-model-bridge"
import type { useLocalModels } from "@/lib/use-local-models"
import type { AIDictationStage } from "@/lib/use-ai-dictation-guide"

type Models = ReturnType<typeof useLocalModels>

type GuideProps = {
  stage: AIDictationStage
  setStage: (stage: AIDictationStage) => void
  models: Pick<Models, "state" | "pending" | "busy" | "picking">
  smartCleanup: boolean
  onClose: () => void
  renderPractice: (index: number, result: (words: string) => void) => ReactNode
  active?: boolean
  onRecoverPermissions?: () => void
  needsPermissions?: boolean
  replay?: boolean
  onDecline?: () => void
  initialHeard?: boolean
}

export function AIDictationGuide({
  stage,
  setStage,
  models,
  smartCleanup,
  onClose,
  renderPractice,
  initialHeard = false,
  active = false,
  needsPermissions = false,
  onRecoverPermissions,
  onDecline = onClose,
  replay = false,
}: GuideProps) {
  const [index, setIndex] = useState(0)
  const [words, setWords] = useState(initialHeard ? "Help me plan my day." : "")
  const [count, setCount] = useState(stage === "done" ? 1 : 0)
  const ready = Boolean(
    chosenModelId(models.state) && !models.pending.speech && !models.pending.smart && !models.busy,
  )
  const failed = models.state?.models.some((m) => m.phase === "error")
  const advance = () => {
    setCount((n) => n + (words.trim() ? 1 : 0))
    if (index === 0) {
      setIndex(1)
      setWords("")
    } else setStage("done")
  }
  const configured = active && ready && !needsPermissions
  if (stage === "intro")
    return (
      <AskOnce
        title={configured ? "Try AI Dictation?" : "Set up AI Dictation?"}
        body={
          configured
            ? "Your local model is ready. Try a private recording or review your settings."
            : "Choose a speech model for this device, then try it with your own voice. Your audio stays here."
        }
        yes={configured ? "Use current setup" : "Guide me"}
        no={configured ? "Review setup" : "Not now"}
        neutral
        danger={false}
        onYes={() => setStage(configured ? "practice" : "model")}
        onNo={configured ? () => setStage("model") : replay ? onClose : onDecline}
        dismissLabel={configured ? "Close guide" : undefined}
        onDismiss={onClose}
      />
    )
  if (stage === "model") {
    if (needsPermissions)
      return (
        <GuideTip
          anchor="ai-dictation-bubble"
          alignAnchor="ai-dictation-card"
          title={onRecoverPermissions ? "Review Bubble permissions" : "Set up the Bubble first"}
          body={
            onRecoverPermissions
              ? "Bubble is already on. Review the missing permissions to get its AI Dictation controls back."
              : "Turn on Bubble to review the permissions Android needs. The AI Dictation switch appears once they’re allowed."
          }
          actions={
            onRecoverPermissions && (
              <Button variant="secondary" size="lg" onClick={onRecoverPermissions}>
                Review permissions
              </Button>
            )
          }
          onClose={onClose}
        />
      )
    if (models.picking)
      return (
        <GuideTip
          anchor="ai-dictation-picker"
          title="Choose a speech model"
          body={
            smartCleanup
              ? "Choose or download a model here. Cleanup is optional; Normal keeps your words as spoken."
              : "Choose or download a model here. The sizes help you decide."
          }
          onClose={onClose}
        />
      )
    if (configured)
      return (
        <GuideTip
          anchor="ai-dictation-model"
          alignAnchor="ai-dictation-card"
          title="Review your model"
          body="Your current model is ready. Keep it for practice or open Model to choose another."
          onClose={onClose}
          actions={
            <Button variant="secondary" size="lg" onClick={() => setStage("practice")}>
              Continue to practice
            </Button>
          }
        />
      )
    if (ready)
      return (
        <GuideTip
          anchor="ai-dictation-toggle"
          alignAnchor="ai-dictation-card"
          title="Turn on AI Dictation"
          body="Your speech model is ready. Turn on the switch to start using it on this device."
          onClose={onClose}
        />
      )
    if (models.pending.speech || models.pending.smart || models.busy)
      return (
        <GuideTip
          anchor="ai-dictation-model"
          alignAnchor="ai-dictation-card"
          title="Getting your model ready"
          body="The Model row shows download progress. You can leave and return when it's ready."
          onClose={onClose}
        />
      )
    return (
      <GuideTip
        anchor="ai-dictation-model"
        alignAnchor="ai-dictation-card"
        title={failed ? "Try the download again" : "Choose a speech model"}
        body={
          failed
            ? "The model download failed. Open Model to try again or choose another."
            : "Tap Model to see the speech models available on this device."
        }
        onClose={onClose}
      />
    )
  }
  if (stage === "try")
    return (
      <GuideTip
        anchor="ai-dictation-toggle"
        alignAnchor="ai-dictation-card"
        title="AI Dictation is on"
        body="Try saying a phrase to check that your local model hears you. Nothing is sent or saved in practice."
        onClose={onClose}
        actions={
          <>
            <Button size="lg" variant="ghost" onClick={onClose}>
              Skip practice
            </Button>
            <Button variant="secondary" size="lg" onClick={() => setStage("practice")}>
              Try it
            </Button>
          </>
        }
      />
    )
  if (stage === "done")
    return (
      <GuideTip
        anchor="ai-dictation-toggle"
        alignAnchor="ai-dictation-card"
        title="You're ready"
        body={`AI Dictation is on. ${count} of 2 practice takes completed.`}
        onClose={onClose}
        actions={
          <Button variant="secondary" size="lg" onClick={onClose}>
            Done
          </Button>
        }
      />
    )
  return (
    <>
      <div
        className="flex flex-col gap-3 rounded-3xl bg-card p-[18px] ring-1 ring-border"
        data-setup-anchor="ai-dictation-practice"
      >
        <p className="text-sm font-semibold">Practice · {index + 1} of 2</p>
        <p className="text-sm text-muted-foreground">
          {index
            ? "Make a list: review my notes, reply to emails, and take a break."
            : "Help me plan my day."}
        </p>
        {renderPractice(index, setWords)}
      </div>
      <GuideTip
        anchor={words ? "ai-dictation-recorder" : "ai-dictation-practice-mic"}
        alignAnchor="ai-dictation-practice"
        placement="above"
        title={words ? "Your words are here" : "Try a practice recording"}
        body={
          words
            ? "You can try recording again or go on."
            : "Tap the microphone, say a phrase, then tap Stop. Nothing is sent or saved."
        }
        onClose={onClose}
        actions={
          <>
            <Button variant="ghost" size="lg" onClick={advance}>
              Skip test
            </Button>
            <Button variant="secondary" size="lg" disabled={!words.trim()} onClick={advance}>
              {index ? "Finish" : "Next test"}
            </Button>
          </>
        }
      />
    </>
  )
}

/** Actual recorder, no host or bot. Every exercise uses its own disposable draft. */
export function NativeAIDictationGuide({
  modelBridge,
  enabled,
  models,
  ...props
}: Omit<GuideProps, "renderPractice" | "models"> & {
  models: Models
  modelBridge: LocalModelBridge
  enabled: () => Promise<boolean>
}) {
  if ((!models.state || models.readError) && (props.stage === "intro" || props.stage === "model")) {
    if (!models.readError)
      return (
        <p role="status" className="text-sm text-muted-foreground">
          Checking this device’s models…
        </p>
      )
    return (
      <AskOnce
        title="Couldn’t read this device’s models"
        body="Check the local model list again or return to Settings. Nothing has changed."
        yes="Try again"
        no="Not now"
        neutral
        danger={false}
        onYes={() => void models.refresh()}
        onNo={props.onClose}
        onDismiss={props.onClose}
      />
    )
  }
  return (
    <AIDictationGuide
      {...props}
      models={models}
      renderPractice={(index, onResult) => (
        <AIDictationPracticeTake
          key={index}
          bridge={modelBridge}
          enabled={enabled}
          onResult={onResult}
        />
      )}
    />
  )
}
