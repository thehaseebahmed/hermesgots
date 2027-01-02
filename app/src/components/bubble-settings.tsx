/**
 * Settings › Dictation's Bubble section: the Bubble card wired to the phone's grants and
 * the bot picker. The four-grant walk reads the phone on every return, skips what is already
 * allowed, and asks one missing grant at a time before it starts the service.
 */
import { useLiveQuery } from "dexie-react-hooks"
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react"

import { DictationHistory } from "@/components/dictation-history"
import {
  BotBubbleSheet,
  BubbleCard,
  VoiceInputWarning,
  type BubblePickBot,
} from "@/components/bubble-card"
import { HoldSettingsCard } from "@/components/hold-settings"
import { Presence } from "@/components/presence"
import { isDesktop } from "@/lib/desktop"
import { pickHosts, useSpeechLines } from "@/components/bubble-pick"
import { LocalModelSheet } from "@/components/local-model-sheet"
import { liveLocalModelBridge, type LocalModelBridge } from "@/lib/local-model-bridge"
import { cleanupRowValue, modelRowValue } from "@/lib/local-model"
import { useLocalModels } from "@/lib/use-local-models"
import { useSmartCleanupShown } from "@/lib/use-developer-settings"
import { liveBubbleBridge, type BubbleBridge } from "@/lib/bubble-bridge"
import { hasBubbleHost } from "@/lib/bubble-config"
import type { BubbleFrame } from "@/lib/bubble-frame"
import { allGranted, firstMissing, type BubbleGrant, type BubbleState } from "@/lib/bubble-setup"
import { getBubbleProfile } from "@/lib/device-settings"
import { faceOf } from "@/lib/face"
import { tell } from "@/lib/tell"
import { useAllProfiles } from "@/lib/shared-records"

import { NativeAIDictationGuide } from "@/components/native-ai-guide-lazy"
import { useAIDictationGuide } from "@/lib/use-ai-dictation-guide"

/** What the phone said when it would not start, in the words the setup showed why for. */
const REFUSED: Record<BubbleGrant, string> = {
  microphone: "Allow the microphone first.",
  overlay: "Without drawing over other apps there is no Bubble to tap.",
  accessibility: "Without the accessibility service the Bubble cannot type, so there is no Bubble.",
  battery: "Allow the Bubble to run in the background.",
}

export function DictationSection({
  bridge = liveBubbleBridge,
  modelBridge = liveLocalModelBridge,
  replay = false,
}: {
  bridge?: BubbleBridge
  modelBridge?: LocalModelBridge
  replay?: boolean
} = {}) {
  if (isDesktop()) {
    return (
      <div className="flex flex-col gap-5">
        <HoldSettingsCard modelBridge={modelBridge} replay={replay} />
        <DictationHistory />
      </div>
    )
  }
  if (!bridge.available()) return null
  return (
    <div className="flex flex-col gap-5">
      <BubbleSettings bridge={bridge} modelBridge={modelBridge} replay={replay} />
      <DictationHistory />
    </div>
  )
}

export function BubbleSettings({
  bridge = liveBubbleBridge,
  modelBridge = liveLocalModelBridge,
  replay = false,
}: {
  bridge?: BubbleBridge
  modelBridge?: LocalModelBridge
  replay?: boolean
}) {
  const [state, setState] = useState<BubbleState>()
  const [frame, setFrame] = useState<BubbleFrame>()
  const [voice, setVoice] = useState<string>()
  const [asking, setAsking] = useState<BubbleGrant | null>(null)
  const [waiting, setWaiting] = useState<BubbleGrant | null>(null)
  const [busy, setBusy] = useState(false)
  const checking = useRef(false)
  const [picking, setPicking] = useState(false)
  const models = useLocalModels(modelBridge)
  const ai = useAIDictationGuide(models, modelBridge, {
    replay,
    active: state ? state.localTranscription : undefined,
    allowed: state ? allGranted(state) : undefined,
  })
  const smartOn = useSmartCleanupShown() === true
  const profiles = useAllProfiles()
  const bubbleBot = useLiveQuery(getBubbleProfile, [])
  const bots = (profiles ?? []).filter((bot) => !bot.disabled && hasBubbleHost(bot))
  const lines = useSpeechLines(bots, picking)
  const available = bridge.available()

  const refresh = useCallback(async () => {
    const next = await bridge.state()
    setState(next)
    return next
  }, [bridge])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- refresh awaits bridge.state() before setState
    if (available) void refresh()
  }, [available, refresh])

  useEffect(() => {
    if (!available) return
    let live = true
    void bridge.frame().then((now) => live && setFrame(now))
    return () => {
      live = false
    }
  }, [available, bridge])

  // A grant can change in Android Settings while the app is closed: re-read the phone on every
  // return so a hidden permission row never stays hidden behind a stale answer.
  useEffect(() => {
    if (!available) return
    return bridge.onReturn(() => void refresh())
  }, [available, bridge, refresh])

  // The phone's voice input is read when the page opens and again on every return, because the
  // list it opens belongs to the phone and the choice is made there (ADR 0350).
  useEffect(() => {
    const read = bridge.voiceInput
    if (!available || !read) return
    let live = true
    const look = () => {
      void read().then((line) => {
        if (live) setVoice(line)
      })
    }
    look()
    const off = bridge.onReturn(look)
    return () => {
      live = false
      off()
    }
  }, [available, bridge])

  const saveFrame = async (next: BubbleFrame) => {
    setFrame(next)
    try {
      await bridge.setFrame(next)
    } catch (error) {
      console.debug("[gots] sizing the Bubble", error)
      tell.error("Couldn’t resize the Bubble.")
      setFrame(await bridge.frame())
    }
  }

  const start = useCallback(async () => {
    setBusy(true)
    const ended = await bridge.enable()
    if (!ended.started) {
      const why = REFUSED[ended.reason as BubbleGrant]
      tell.error(why ?? "The Bubble couldn’t start.")
    }
    await refresh()
    setBusy(false)
  }, [bridge, refresh])

  /** After one grant is given: ask the next missing one, or start the Bubble when none is left. */
  const advance = useCallback(
    async (now: BubbleState) => {
      const missing = firstMissing(now)
      if (missing) {
        setAsking(missing)
        setBusy(false)
        return
      }
      setAsking(null)
      await start()
    },
    [start],
  )

  // Coming back from one of the phone's screens is the only moment its grant can be read as given.
  // A resume and a tab shown again can both fire for one return, hence the synchronous guard.
  const returned = useEffectEvent(async () => {
    if (!waiting || checking.current) return
    checking.current = true
    try {
      const now = await refresh()
      const asked = waiting
      setWaiting(null)
      if (!now) {
        setBusy(false)
        return
      }
      if (now[asked]) await advance(now)
      else {
        setBusy(false)
        tell.error(REFUSED[asked])
      }
    } finally {
      checking.current = false
    }
  })
  useEffect(() => {
    if (!waiting) return
    return bridge.onReturn(() => void returned())
  }, [waiting, bridge])

  const toggle = async (on: boolean) => {
    if (busy) return
    // The card's switch is drawn on while it walks the grants: a press there puts the walk away.
    if (asking) {
      setAsking(null)
      return
    }
    if (!on) {
      setBusy(true)
      setAsking(null)
      setWaiting(null)
      await bridge.disable()
      await refresh()
      setBusy(false)
      return
    }
    const now = (await refresh()) ?? state
    if (!now) return
    const missing = firstMissing(now)
    if (missing) setAsking(missing)
    else await start()
  }

  const grant = async (asked: BubbleGrant) => {
    if (busy) return
    setBusy(true)
    if (asked === "microphone") {
      const allowed = await bridge.requestMicrophone()
      const now = await refresh()
      if (!allowed || !now?.microphone) {
        setBusy(false)
        tell.error(REFUSED.microphone)
        return
      }
      await advance(now)
      return
    }
    setWaiting(asked)
    const trouble =
      asked === "overlay"
        ? await bridge.openOverlay()
        : asked === "accessibility"
          ? await bridge.openAccessibility()
          : await bridge.openBattery()
    if (trouble) {
      setWaiting(null)
      setBusy(false)
      tell.error(trouble)
    }
  }

  const pick = async (picked: BubblePickBot) => {
    setPicking(false)
    if (picked.id === bubbleBot?.id) return
    await bridge.setBot(picked.id)
  }

  const deviceEnabled = async () => (await bridge.state())?.localTranscription === true
  const enableAI = async () => {
    await bridge.setLocalTranscription(true)
    const next = await refresh()
    if (!next?.localTranscription) throw new Error("Couldn’t enable AI Dictation. Try again.")
  }
  const local = (on: boolean) =>
    ai.toggle(on, {
      busy,
      active: state?.localTranscription === true,
      canEnable: models.available,
      enable: enableAI,
      enabled: deviceEnabled,
      change: async (next) => {
        await bridge.setLocalTranscription(next)
        await refresh()
      },
      setBusy,
    })

  if (!available || !state) return null
  const bot = bubbleBot
    ? { name: bubbleBot.name, face: faceOf(bubbleBot.face, bubbleBot.id, bubbleBot.runtime) }
    : undefined
  const modelName = modelRowValue(models.state, models.pending)
  const chosenCleanupName = cleanupRowValue(models.state, smartOn, models.pending)
  return (
    <>
      <VoiceInputWarning
        voice={bridge.voiceInput ? voice : undefined}
        onOpen={() => {
          void (async () => {
            const trouble = await bridge.openVoiceInput?.()
            if (trouble) tell.error(trouble)
          })()
        }}
      />
      <BubbleCard
        state={state}
        bot={bot}
        modelName={modelName}
        cleanupName={chosenCleanupName}
        smartCleanup={smartOn}
        preparingAI={ai.preparing && allGranted(state)}
        asking={asking}
        busy={busy}
        onToggle={(on) => void toggle(on)}
        onLocalTranscription={(on) => void local(on)}
        onPickModel={() => models.setPicking(true)}
        onPickCleanup={() => models.setPicking(true)}
        onGrant={(one) => void grant(one)}
        onNotNow={() => {
          setAsking(null)
        }}
        onPickBot={() => setPicking(true)}
        frame={frame}
        onFrame={(next) => void saveFrame(next)}
      />

      <Presence>
        {picking && (
          <BotBubbleSheet
            hosts={pickHosts(bots, lines)}
            chosenId={bubbleBot?.id}
            onPick={(picked) => void pick(picked)}
            onClose={() => setPicking(false)}
          />
        )}
      </Presence>
      {ai.stage && models.available && !asking && (
        <NativeAIDictationGuide
          stage={ai.stage}
          setStage={ai.setStage}
          models={models}
          modelBridge={modelBridge}
          smartCleanup={smartOn}
          enabled={deviceEnabled}
          onClose={ai.close}
          active={state.localTranscription}
          needsPermissions={!allGranted(state)}
          onRecoverPermissions={
            state.enabled && !allGranted(state) ? () => void toggle(true) : undefined
          }
          onDecline={ai.decline}
          replay={replay}
        />
      )}
      <Presence>
        {models.picking && (
          <LocalModelSheet
            key={models.pickerId}
            state={models.state}
            pending={models.pending}
            smartCleanup={smartOn}
            busy={models.busy}
            onPick={(id) => void models.choose(id)}
            onCleanup={(mode) => void models.chooseCleanup(mode)}
            onDownload={(id) => void models.download(id)}
            onDelete={(id) => void models.remove(id)}
            onClose={() => models.closePicker(models.pickerId)}
          />
        )}
      </Presence>
    </>
  )
}
