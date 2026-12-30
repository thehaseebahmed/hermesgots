/** Device-only guide and activation shared by Android Bubble and macOS Hold. */
import { useEffect, useEffectEvent, useRef, useState } from "react"
import { chosenModelId, statusOf } from "@/lib/local-model"
import type { LocalModelBridge } from "@/lib/local-model-bridge"
import { readAIDictationSetup, rememberAIDictationSetup } from "@/lib/ai-dictation-setup"
import type { useLocalModels } from "@/lib/use-local-models"
import { tell } from "@/lib/tell"

export type AIDictationStage = "intro" | "model" | "try" | "practice" | "done"

type Activation = {
  /** Native cards keep their own service/permission handling and refresh. */
  canEnable: boolean
  busy: boolean
  active: boolean
  enable: () => Promise<void>
  enabled: () => Promise<boolean>
  change: (on: boolean) => Promise<void>
  setBusy: (busy: boolean) => void
}

/**
 * What this device reports to the guide: whether AI Dictation is on here and whether the platform
 * allows it, each unknown until the device answers. `replay` is set when the visit came from
 * Settings › Guides.
 */
export type AIDictationDevice = {
  active?: boolean
  allowed?: boolean
  replay?: boolean
}

export function useAIDictationGuide(
  models: ReturnType<typeof useLocalModels>,
  modelBridge: LocalModelBridge,
  device: AIDictationDevice = {},
) {
  const { replay = false } = device
  const [stage, showStage] = useState<AIDictationStage | undefined>()
  const [dismissed, setDismissed] = useState(false)
  const generation = useRef(0)
  const activating = useRef(false)
  const decided = useRef(false)
  useEffect(
    () => () => {
      generation.current++
    },
    [],
  )
  const setStage = (next: AIDictationStage | undefined) => {
    generation.current++
    showStage(next)
  }
  const close = () => setStage(undefined)
  const decline = () => {
    close()
    if (replay) return
    setDismissed(true)
    void rememberAIDictationSetup().catch((error: unknown) =>
      console.debug("[gots] keeping AI Dictation guide", error),
    )
  }

  const ready = Boolean(
    chosenModelId(models.state) && !models.pending.speech && !models.pending.smart && !models.busy,
  )
  // A device is set up when AI Dictation is on here, a model is ready to hear a take, and the
  // platform allows it; unknown until the device's own state is read.
  const settled =
    (models.state !== undefined || models.readError) &&
    !models.isSettling() &&
    device.active !== undefined &&
    device.allowed !== undefined
  const configured = settled
    ? Boolean(!models.readError && device.active && device.allowed && ready)
    : undefined
  const startReplay = useEffectEvent(() => {
    if (!replay || decided.current || dismissed || stage !== undefined) return
    if (configured === undefined) return
    decided.current = true
    if (!configured) setStage("intro")
  })
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- opens the requested guide once the device's state is read
    startReplay()
  }, [replay, dismissed, configured, stage])

  const toggle = async (on: boolean, native: Activation) => {
    if (activating.current || native.busy) return
    activating.current = true
    native.setBusy(true)
    const issued = generation.current
    const current = () => issued === generation.current
    try {
      if (on && native.canEnable) {
        if (!stage && !dismissed && !(await readAIDictationSetup())) {
          if (current()) setStage("intro")
          return
        }
        if (!current() || stage === "intro") return
        // Read the native inventory, not stale card text. A picker mutation can
        // complete while this read is pending, so recheck its live lock too.
        if (!chosenModelId(await modelBridge.state()) || models.isSettling()) {
          if (current()) models.setPicking(true)
          return
        }
        if (!current()) return
        await native.enable()
        const { localTakeSetup } = await import("@/chat-next/local-take")
        const setup = await localTakeSetup(modelBridge, native.enabled)
        if (!setup.local || setup.problem)
          throw new Error(setup.problem || "AI Dictation isn’t enabled.")
        await rememberAIDictationSetup()
        if (current() && stage === "model") setStage("try")
      } else {
        const wasConfigured = !on && native.active && chosenModelId(models.state)
        await native.change(on)
        if (wasConfigured) {
          await rememberAIDictationSetup()
          if (current() && stage) close()
        }
      }
    } catch (error) {
      if (current())
        tell.error(error instanceof Error ? error.message : "Couldn’t change AI Dictation.")
    } finally {
      native.setBusy(false)
      activating.current = false
    }
  }

  // The actual picker (or an explicitly started, still-active download) owns the
  // temporary Model row. A canceled or settled manual pick never leaves it on.
  const pendingPhase = models.pending.speech
    ? statusOf(models.state, models.pending.speech)?.phase
    : undefined
  const preparing =
    stage === "model" ||
    models.picking ||
    Boolean(
      models.pending.speech &&
      (pendingPhase === "downloading" || pendingPhase === "ready" || models.busy),
    )
  return { stage, setStage, close, decline, preparing, toggle }
}
