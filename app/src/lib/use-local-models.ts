/**
 * The model picker's state for Settings › Dictation: what the phone holds, which model is
 * selected, and the Download, Delete and pick actions. Polls while a download runs.
 *
 * Pressing a model that isn't downloaded chooses it and downloads it at once: the choice is kept
 * as pending (in device settings, so a reload keeps it) and made on the device when the download
 * lands, since the device only selects a model it holds. Smart cleanup works the same way.
 */
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react"

import { getSettings, saveSettings } from "@/lib/device-settings"
import {
  SMART_MODEL_ID,
  statusOf,
  type CleanupMode,
  type LocalModelId,
  type LocalModelsState,
  type PendingModels,
} from "@/lib/local-model"
import { liveLocalModelBridge, type LocalModelBridge } from "@/lib/local-model-bridge"
import { tell } from "@/lib/tell"
import { play } from "@/lib/sounds"

export function useLocalModels(bridge: LocalModelBridge = liveLocalModelBridge) {
  const [state, setState] = useState<LocalModelsState>()
  const [readError, setReadError] = useState(false)
  const picker = useRef({ open: false, id: 0 })
  const [{ open: picking, id: pickerId }, setPicker] = useState({ open: false, id: 0 })
  const setPicking = useCallback((open: boolean) => {
    if (picker.current.open === open) return
    const next = { open, id: picker.current.id + (open ? 1 : 0) }
    picker.current = next
    setPicker(next)
  }, [])
  const closePicker = useCallback(
    (id: number) => {
      if (picker.current.id === id) setPicking(false)
    },
    [setPicking],
  )
  const [busy, setBusy] = useState(false)
  const available = bridge.available()
  const [pending, setPendingNow] = useState<PendingModels>({})

  // The selection can be in flight before React commits the Busy state. Read the device
  // guide's readiness from these synchronous refs rather than a render's stale snapshot.
  const operation = useRef(false)
  // The Mac's download command waits for the entire transfer. Keep it separate from
  // select/remove so Stop and choosing another ready model remain available.
  const transfer = useRef<{ id: LocalModelId } | undefined>(undefined)
  const pendingRef = useRef<PendingModels>({})
  const pendingLoaded = useRef(false)
  const isBusy = useCallback(() => operation.current || !pendingLoaded.current, [])
  const isSettling = useCallback(
    () =>
      isBusy() ||
      Boolean(transfer.current || pendingRef.current.speech || pendingRef.current.smart),
    [isBusy],
  )
  const begin = useCallback(() => {
    if (operation.current || !pendingLoaded.current) return false
    operation.current = true
    setBusy(true)
    return true
  }, [])
  const end = useCallback(() => {
    operation.current = false
    setBusy(Boolean(transfer.current))
  }, [])
  const setPending = useCallback((change: (now: PendingModels) => PendingModels) => {
    const next = change(pendingRef.current)
    pendingRef.current = next
    setPendingNow(next)
    void saveSettings({ pendingModel: next.speech, pendingSmart: next.smart }).catch(
      (error: unknown) => console.debug("[gots] keeping a pending model", error),
    )
  }, [])

  useEffect(() => {
    if (!available) return
    let live = true
    void getSettings()
      .then((saved) => {
        if (!live) return
        const restored: PendingModels = {
          ...(saved.pendingModel ? { speech: saved.pendingModel as LocalModelId } : {}),
          ...(saved.pendingSmart ? { smart: true } : {}),
        }
        pendingLoaded.current = true
        pendingRef.current = restored
        setPendingNow(restored)
      })
      .catch((error: unknown) => {
        if (!live) return
        // A failed read must not leave the model picker permanently unusable.
        pendingLoaded.current = true
        setPendingNow({})
        console.debug("[gots] reading pending models", error)
      })
    return () => {
      live = false
    }
  }, [available])

  const readGeneration = useRef(0)
  const refresh = useCallback(async () => {
    const read = ++readGeneration.current
    const next = await bridge.state().catch(() => undefined)
    if (read !== readGeneration.current) return
    setReadError(!next)
    if (next) setState(next)
  }, [bridge])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- refresh awaits bridge.state() before setState
    if (available) void refresh()
  }, [available, refresh])

  const downloading = state?.models.some((one) => one.phase === "downloading") ?? false
  useEffect(() => {
    if (!available || !downloading) return
    const timer = setInterval(() => void refresh(), 800)
    return () => clearInterval(timer)
  }, [available, downloading, refresh])

  // A pending choice is made once its model is on the device, and dropped if its download failed.
  const settle = useEffectEvent(async (now: LocalModelsState) => {
    const { speech: chosen, smart: chosenSmart } = pendingRef.current
    const speech = chosen ? statusOf(now, chosen)?.phase : undefined
    const smart = chosenSmart ? statusOf(now, SMART_MODEL_ID)?.phase : undefined
    const settleSpeech = speech === "ready" || speech === "error"
    const settleSmart = smart === "ready" || smart === "error"
    if ((!settleSpeech && !settleSmart) || transfer.current || !begin()) return
    if (speech === "ready" || smart === "ready") play("complete")
    else play("failure")
    try {
      // Hold the pending selection until native selection finishes. In particular an older
      // ready model must not briefly look like the model chosen by the user.
      if (settleSpeech) {
        if (speech === "ready" && chosen)
          await bridge.select(chosen).catch(() => tell.error("Couldn’t choose the model."))
        setPending((was) => ({ ...was, speech: undefined }))
      }
      if (settleSmart) {
        if (smart === "ready") await bridge.setCleanup("smart").catch(() => undefined)
        setPending((was) => ({ ...was, smart: undefined }))
      }
      await refresh()
    } finally {
      end()
    }
  })
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- the device's answer is the outside system the choice waits on
    if (state && !busy) void settle(state)
  }, [state, busy, pending])

  const download = useCallback(
    async (id: LocalModelId) => {
      if (isBusy() || transfer.current) return
      const issued = { id }
      transfer.current = issued
      setBusy(true)
      setPending((now) =>
        id === SMART_MODEL_ID ? { ...now, smart: true } : { ...now, speech: id },
      )
      // Choosing a transcription model closes the sheet as a pick does; the card shows the percent.
      if (id !== SMART_MODEL_ID) setPicking(false)
      // The service may not have written its first progress tick yet: mark it here so the poll starts.
      setState((now) =>
        now
          ? {
              ...now,
              models: now.models.map((one) =>
                one.id === id ? { id, phase: "downloading", progress: 0 } : one,
              ),
            }
          : now,
      )
      try {
        await bridge.download(id)
        if (transfer.current !== issued) return
        const read = ++readGeneration.current
        const next = await bridge.state()
        if (transfer.current !== issued || read !== readGeneration.current) return
        if (next) {
          const started = next.models.find((one) => one.id === id)
          // The service may not have written its first progress tick by the time `state` answers:
          // keep the row downloading so the poll keeps asking until the phone reports it.
          const startedYet = started?.phase === "downloading" || started?.phase === "ready"
          if (!startedYet) {
            setState({
              ...next,
              models: next.models.map((one) =>
                one.id === id ? { id, phase: "downloading", progress: 0 } : one,
              ),
            })
          } else {
            setState(next)
          }
        }
      } catch (error) {
        if (transfer.current !== issued) return
        tell.error(
          error instanceof Error && error.message ? error.message : "Couldn’t download the model.",
        )
        // A rejected start cannot fulfill its pending choice. Preserve any other download.
        setPending((now) =>
          id === SMART_MODEL_ID
            ? { ...now, smart: undefined }
            : now.speech === id
              ? { ...now, speech: undefined }
              : now,
        )
        await refresh()
      } finally {
        if (transfer.current === issued) {
          transfer.current = undefined
          setBusy(operation.current)
        }
      }
    },
    [bridge, refresh, setPending, setPicking, isBusy],
  )

  const remove = useCallback(
    async (id: LocalModelId) => {
      if (!begin()) return
      // Invalidate a stopped transfer before native Remove. A late answer from the
      // cancelled command must not restore its pending choice or stale progress.
      if (transfer.current?.id === id) transfer.current = undefined
      readGeneration.current++
      setPending((now) =>
        id === SMART_MODEL_ID
          ? { ...now, smart: undefined }
          : now.speech === id
            ? { ...now, speech: undefined }
            : now,
      )
      try {
        try {
          await bridge.remove(id)
        } catch {
          tell.error("Couldn’t delete the model.")
        }
        await refresh()
      } finally {
        end()
      }
    },
    [bridge, refresh, setPending, begin, end],
  )

  const choose = useCallback(
    async (id: LocalModelId) => {
      if (!begin()) return
      // A model already here, chosen over one still downloading: the download no longer chooses.
      setPending((now) => ({ ...now, speech: undefined }))
      setPicking(false)
      try {
        try {
          await bridge.select(id)
        } catch {
          tell.error("Couldn’t choose the model.")
        }
        await refresh()
      } finally {
        end()
      }
    },
    [bridge, refresh, setPending, setPicking, begin, end],
  )

  /** Turns Smart cleanup on or off; choosing Smart needs its flag on and its downloaded model. */
  const chooseCleanup = useCallback(
    async (mode: CleanupMode) => {
      if (!begin()) return
      if (mode === "normal") setPending((now) => ({ ...now, smart: undefined }))
      try {
        try {
          await bridge.setCleanup(mode)
        } catch (error) {
          const words = error instanceof Error ? error.message.trim() : ""
          tell.error(
            words ||
              (mode === "smart"
                ? "Download Muesli Cleanup 0.8B first."
                : "Couldn’t change how your words are cleaned up."),
          )
        }
        await refresh()
      } finally {
        end()
      }
    },
    [bridge, refresh, setPending, begin, end],
  )

  return {
    available,
    readError,
    state,
    pending,
    picking,
    pickerId,
    setPicking,
    closePicker,
    busy,
    isBusy,
    isSettling,
    refresh,
    download,
    remove,
    choose,
    chooseCleanup,
  }
}
