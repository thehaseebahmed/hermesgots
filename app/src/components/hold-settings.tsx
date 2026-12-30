/**
 * Settings › Dictation in the Mac app: the Hold to dictate card wired to the shell, the model sheet
 * and the Bot sheet the phone uses, and the Key sheet that records a shortcut. macOS's permissions are read again
 * whenever the window comes back to the front, which is when one can have been given in System
 * Settings.
 */
import { useLiveQuery } from "dexie-react-hooks"
import { useCallback, useEffect, useRef, useState } from "react"

import { BotBubbleSheet } from "@/components/bubble-card"
import { pickHosts, useSpeechLines } from "@/components/bubble-pick"
import { HoldCard, HoldKeyRecorder } from "@/components/hold-card"
import { LocalModelSheet } from "@/components/local-model-sheet"
import { Presence } from "@/components/presence"
import { hasBubbleHost } from "@/lib/bubble-config"
import {
  DEFAULT_HOLD,
  holdLocal,
  liveHoldBridge,
  type DesktopAvailability,
  type HoldBridge,
  type HoldLook,
  type HoldPermission,
  type HoldPermissions,
  type HoldSettings,
} from "@/lib/desktop-dictation"
import type { HoldFrame, HoldFrames } from "@/lib/hold-frame"
import { chosenModelId, cleanupRowValue, modelRowValue } from "@/lib/local-model"
import { liveLocalModelBridge, type LocalModelBridge } from "@/lib/local-model-bridge"
import { getBubbleProfile, setBubbleProfile } from "@/lib/device-settings"
import { tell } from "@/lib/tell"
import { useLocalModels } from "@/lib/use-local-models"
import { useSmartCleanupShown } from "@/lib/use-developer-settings"
import { useAllProfiles } from "@/lib/shared-records"

import { NativeAIDictationGuide } from "@/components/native-ai-guide-lazy"
import { useAIDictationGuide } from "@/lib/use-ai-dictation-guide"

/** How often a missing permission is read again while the card shows. */
const PERMISSIONS_POLL_MS = 2000

export function HoldSettingsCard({
  bridge = liveHoldBridge,
  modelBridge = liveLocalModelBridge,
  replay = false,
}: {
  bridge?: HoldBridge
  modelBridge?: LocalModelBridge
  replay?: boolean
}) {
  const [settings, setSettings] = useState<HoldSettings>()
  const [permissions, setPermissions] = useState<HoldPermissions>()
  const [availability, setAvailability] = useState<DesktopAvailability>()
  const [frames, setFrames] = useState<HoldFrames>()
  const pinningModel = useRef(false)
  const [recordingKey, setRecordingKey] = useState(false)
  const recording = useCallback(
    (on: boolean) =>
      void bridge
        .recording(on)
        .catch((error: unknown) => console.debug("[gots] pausing the hold key", error)),
    [bridge],
  )
  const [busy, setBusy] = useState(false)
  const [asked, setAsked] = useState<HoldPermission[]>([])
  const models = useLocalModels(modelBridge)
  // The model card's own answer is the one that counts for "no model": the shell's can lag a download.
  const problem =
    availability && !availability.available
      ? (availability.problem ?? "Local transcription isn’t available on this Mac.")
      : undefined
  const ai = useAIDictationGuide(models, modelBridge, {
    replay,
    active:
      settings !== undefined && availability !== undefined
        ? Boolean(!problem && holdLocal(settings, models.state))
        : undefined,
    allowed: permissions ? permissions.accessibility && permissions.inputMonitoring : undefined,
  })
  const smartOn = useSmartCleanupShown() === true
  const [pickingBot, setPickingBot] = useState(false)
  const profiles = useAllProfiles()
  // The phone's Bubble bot: one pick per device, which the Mac's held key reads too.
  const heardBy = useLiveQuery(getBubbleProfile, [])
  const bots = (profiles ?? []).filter((bot) => !bot.disabled && hasBubbleHost(bot))
  const lines = useSpeechLines(bots, pickingBot)

  const refresh = useCallback(async () => {
    try {
      const [saved, allowed, can] = await Promise.all([
        bridge.settings(),
        bridge.permissions(),
        bridge.availability(),
      ])
      setSettings(saved)
      setPermissions(allowed)
      setAvailability(can)
    } catch (error) {
      console.debug("[gots] reading hold to dictate", error)
      setSettings((now) => now ?? DEFAULT_HOLD)
    }
  }, [bridge])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- refresh awaits the shell before setState
    void refresh()
    const again = () => {
      if (document.visibilityState === "visible") void refresh()
    }
    window.addEventListener("focus", again)
    document.addEventListener("visibilitychange", again)
    return () => {
      window.removeEventListener("focus", again)
      document.removeEventListener("visibilitychange", again)
    }
  }, [refresh])

  // System Settings is a window of its own, and coming back from it may not focus this one: while
  // a permission is missing, read the grants (only they change) again every few seconds.
  const missing = Boolean(
    settings?.enabled &&
    permissions &&
    (!permissions.accessibility || !permissions.inputMonitoring),
  )
  useEffect(() => {
    if (!missing) return
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return
      bridge
        .permissions()
        .then(setPermissions)
        .catch((error: unknown) => console.debug("[gots] reading macOS's grants", error))
    }, PERMISSIONS_POLL_MS)
    return () => clearInterval(timer)
  }, [missing, bridge])

  // A corner of the overlay itself changes a frame too, while a take shows over this page.
  useEffect(() => {
    let live = true
    const hear = (next: HoldFrames) => live && setFrames(next)
    void bridge
      .frames()
      .then(hear)
      .catch((error: unknown) => console.debug("[gots] reading the overlay's frames", error))
    const hearing = bridge.onFrames(hear)
    hearing.catch((error: unknown) => console.debug("[gots] hearing the overlay's frames", error))
    return () => {
      live = false
      void hearing.then((stop) => stop()).catch(() => undefined)
    }
  }, [bridge])

  const saveFrame = async (look: HoldLook, frame: HoldFrame) => {
    setFrames((now) => now && { ...now, [look]: frame })
    try {
      await bridge.setFrame(look, frame)
    } catch (error) {
      console.debug("[gots] sizing the overlay", error)
      tell.error("Couldn’t resize the overlay.")
      setFrames(await bridge.frames().catch(() => undefined))
    }
  }

  const save = async (next: HoldSettings) => {
    setBusy(true)
    setSettings(next)
    try {
      await bridge.setSettings(next)
    } catch (error) {
      tell.error(
        error instanceof Error && error.message
          ? error.message
          : "Couldn’t change hold to dictate.",
      )
    }
    await refresh()
    setBusy(false)
  }

  if (!settings) return null
  const selected = chosenModelId(models.state)
  const modelName = modelRowValue(models.state, models.pending)
  // A Mac that can run no model of its own has its takes heard by a bot's host, whatever was saved.
  const local = !problem && holdLocal(settings, models.state)

  const toggle = async (on: boolean) => {
    if (on && local && !selected && !models.pending.speech) {
      models.setPicking(true)
      tell.error("Choose a transcription model first.", "warning")
      return
    }
    if (on && !local && !heardBy) {
      tell.error("Link a bot first.", "warning")
      return
    }
    if (on && permissions && !permissions.inputMonitoring) void bridge.request("inputMonitoring")
    await save({ ...settings, enabled: on })
  }

  const deviceEnabled = async () => holdLocal(await bridge.settings(), await modelBridge.state())
  const enableAI = async () => {
    const held = await bridge.settings()
    await bridge.setSettings({ ...held, localTranscription: true })
    if (!(await deviceEnabled())) throw new Error("Couldn’t enable AI Dictation. Try again.")
    await refresh()
  }
  // Older Macs derive local mode from the selected model. Preserve their current
  // off state only when the user actually chooses a speech model, never just for
  // opening or dismissing the picker. Keep shortcuts/look and other fields intact.
  const pickSpeech = async (choose: () => Promise<void>) => {
    if (!models.picking || models.isBusy() || pinningModel.current) return
    pinningModel.current = true
    try {
      if (!local && settings.localTranscription === undefined) {
        const saved = await bridge.settings()
        if (saved.localTranscription === undefined && !chosenModelId(await modelBridge.state())) {
          await bridge.setSettings({ ...saved, localTranscription: false })
          await refresh()
        }
      }
      await choose()
    } catch {
      tell.error("Couldn’t update the speech model. Try again.")
    } finally {
      pinningModel.current = false
    }
  }
  const chooseLocal = (on: boolean) =>
    ai.toggle(on, {
      busy,
      active: local,
      canEnable: models.available && !problem,
      enable: enableAI,
      enabled: deviceEnabled,
      change: async (next) => {
        await bridge.setSettings({ ...(await bridge.settings()), localTranscription: next })
        await refresh()
      },
      setBusy,
    })
  return (
    <>
      <HoldCard
        settings={settings}
        permissions={permissions}
        problem={problem}
        localTranscription={local}
        botName={heardBy?.name}
        modelName={modelName}
        cleanupName={cleanupRowValue(models.state, smartOn, models.pending)}
        smartCleanup={smartOn}
        preparingAI={ai.preparing}
        busy={busy}
        onToggle={(on) => void toggle(on)}
        onAllow={(which) => {
          setAsked((now) => (now.includes(which) ? now : [...now, which]))
          void bridge.request(which).then(refresh)
        }}
        asked={asked}
        onRestart={() =>
          void bridge
            .restart()
            .catch((error: unknown) => console.debug("[gots] restarting for a grant", error))
        }
        onPickKey={() => setRecordingKey(true)}
        onLook={(look) => void save({ ...settings, look })}
        frames={frames}
        onFrame={(look, frame) => void saveFrame(look, frame)}
        onPickModel={() => models.setPicking(true)}
        onPickCleanup={() => models.setPicking(true)}
        onLocalTranscription={(on) => void chooseLocal(on)}
        onPickBot={() => setPickingBot(true)}
      />
      <Presence>
        {pickingBot && (
          <BotBubbleSheet
            hosts={pickHosts(bots, lines)}
            chosenId={heardBy?.id}
            onPick={(picked) => {
              setPickingBot(false)
              void setBubbleProfile(picked.id)
            }}
            onClose={() => setPickingBot(false)}
          />
        )}
      </Presence>
      <Presence>
        {recordingKey && (
          <HoldKeyRecorder
            chosen={settings.key}
            onRecording={recording}
            onPick={(key) => {
              setRecordingKey(false)
              void save({ ...settings, key })
            }}
            onClose={() => setRecordingKey(false)}
          />
        )}
      </Presence>
      {ai.stage && availability?.available && models.available && (
        <NativeAIDictationGuide
          stage={ai.stage}
          setStage={ai.setStage}
          models={models}
          modelBridge={modelBridge}
          smartCleanup={smartOn}
          enabled={deviceEnabled}
          onClose={ai.close}
          active={local}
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
            onPick={(id) => void pickSpeech(() => models.choose(id))}
            onCleanup={(mode) => void models.chooseCleanup(mode)}
            onDownload={(id) => {
              if (id === "smart") void models.download(id)
              else void pickSpeech(() => models.download(id))
            }}
            onDelete={(id) => void models.remove(id)}
            onClose={() => models.closePicker(models.pickerId)}
          />
        )}
      </Presence>
    </>
  )
}
