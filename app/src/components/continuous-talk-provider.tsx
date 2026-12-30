/** Tiny launch context. Media, the controller and the call UI load only after a launch. */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react"
import type { Bot } from "./bots"
import type { TalkCapability } from "@/lib/continuous-talk-api"
import type { TourAction, TalkOnboardingProps } from "./continuous-talk-onboarding"
import type { TalkController } from "@/lib/continuous-talk-controller"
import { hostSpeaks, usePluginInfo, type HostConnection } from "@/lib/plugin-info"
import { tell } from "@/lib/tell"
import { pluginCall } from "@/lib/plugin-info"
import { readSyncServer } from "@/lib/link-host"
import {
  finishTalkOnboarding,
  pullTalkOnboarding,
  talkOnboardingEntry,
} from "@/lib/talk-onboarding-state"
import { syncNow } from "@/lib/sync"

type Target = { bot: Bot; host: HostConnection; capability: TalkCapability }
type Launch = {
  available: boolean
  launch: (bot: Bot, host: HostConnection, capability: TalkCapability) => void
  replay: () => void
}
const TalkContext = createContext<Launch | undefined>(undefined)
// oxlint-disable-next-line react/only-export-components
export function useTalkContext() {
  return useContext(TalkContext)
}
// oxlint-disable-next-line react/only-export-components
export function useContinuousTalk(bot: Bot, host: HostConnection | undefined) {
  const context = useTalkContext()
  const baseUrl = host?.baseUrl,
    apiKey = host?.apiKey
  const info = usePluginInfo(host)
  // A call speaks every reply, so a host that can't speak offers none, whatever it advertises.
  const supported = Boolean(info?.features.includes("continuous_talk")) && hostSpeaks(info)
  const [ready, setReady] = useState<{ key: string; capability: TalkCapability }>()
  const key = `${baseUrl}\n${apiKey}`
  useEffect(() => {
    if (!supported || baseUrl === undefined || apiKey === undefined) return
    let gone = false
    const abort = new AbortController()
    void pluginCall<TalkCapability>({ baseUrl, apiKey }, "/continuous-talk/status", {
      signal: abort.signal,
    }).then(
      (data) => {
        if (!gone) setReady({ key, capability: data })
      },
      () => {
        if (!gone) setReady(undefined)
      },
    )
    return () => {
      gone = true
      abort.abort()
    }
  }, [supported, baseUrl, apiKey, key])
  return supported && ready?.key === key && ready.capability.ready && context?.available && host
    ? () => context.launch(bot, host, ready.capability)
    : undefined
}

type Call = { controller: TalkController; bot: Bot; host: HostConnection; group?: string }
type ActiveProps = { call: Call; onClose: () => void; onRetry: () => void }
export function ContinuousTalkProvider({ children }: { children: ReactNode }) {
  const [call, setCall] = useState<Call>()
  const [loading, setLoading] = useState(false)
  const [Active, setActive] = useState<ComponentType<ActiveProps>>()
  const [Tour, setTour] = useState<ComponentType<TalkOnboardingProps>>()
  const [tour, setTourTarget] = useState<{ target?: Target; group?: string }>()
  const tourHeld = useRef<{ target?: Target; group?: string }>(undefined)
  const completing = useRef(false)
  const [busy, setBusy] = useState(false)
  const held = useRef<Call>(undefined)
  const opening = useRef(false)
  const alive = useRef(true)
  const close = useCallback(() => {
    held.current?.controller.end()
    held.current = undefined
    setCall(undefined)
  }, [])
  const startReal = useCallback(
    async (bot: Bot, host: HostConnection, group: string | undefined) => {
      const { ActiveTalk, makeTalkController } = await import("./continuous-talk-active")
      if (!alive.current || readSyncServer()?.group !== group) return
      const controller = makeTalkController(host, bot.id)
      const next = { controller, bot, host, group }
      held.current = next
      setActive(() => ActiveTalk)
      setCall(next)
      void controller.start()
    },
    [],
  )
  const begin = useCallback(
    (target?: Target) => {
      if (held.current || opening.current || tourHeld.current) return
      opening.current = true
      setLoading(true)
      void (async () => {
        const group = readSyncServer()?.group
        // A linked returning device's first tap can race its startup pull. Read only the small
        // settings document if the local completion is missing; a refused/offline read is not a call
        // failure and the tour remains available. After completion, later launches need no extra read.
        // If a reader defers practice, the next tap can discover completion on another device.
        if (target && !(await talkOnboardingEntry(group))) {
          const server = readSyncServer()
          if (server) await pullTalkOnboarding(server).catch(() => undefined)
        }
        if (!alive.current || readSyncServer()?.group !== group) return
        if (target && (await talkOnboardingEntry(group))) {
          await startReal(target.bot, target.host, group)
          return
        }
        const { TalkOnboarding } = await import("./continuous-talk-onboarding")
        if (!alive.current || readSyncServer()?.group !== group) return
        const next = { target, group }
        tourHeld.current = next
        setTour(() => TalkOnboarding)
        setTourTarget(next)
      })()
        .catch(() => tell.error("Couldn’t open the call."))
        .finally(() => {
          opening.current = false
          if (alive.current) setLoading(false)
        })
    },
    [startReal],
  )
  const launch = useCallback(
    (bot: Bot, host: HostConnection, capability: TalkCapability) =>
      begin({ bot, host, capability }),
    [begin],
  )
  const replay = useCallback(() => begin(), [begin])
  const tourAction = useCallback(
    (action: TourAction) => {
      const previous = tourHeld.current
      if (!previous || completing.current) return
      if (action === "cancel") {
        tourHeld.current = undefined
        setTourTarget(undefined)
        return
      }
      completing.current = true
      setBusy(true)
      void (async () => {
        const already = await talkOnboardingEntry(previous.group)
        if (!(await finishTalkOnboarding(previous.group))) throw new Error("Sync group changed")
        // A replay never clears the completed record or makes other devices replay too.
        if (!already) void syncNow()
        if (!alive.current) return
        tourHeld.current = undefined
        setTourTarget(undefined)
        if (action === "call" && previous.target) {
          opening.current = true
          setLoading(true)
          await startReal(previous.target.bot, previous.target.host, previous.group)
        }
      })()
        .catch(() => tell.error("Couldn’t finish the tour. Try again."))
        .finally(() => {
          completing.current = false
          opening.current = false
          if (alive.current) {
            setBusy(false)
            setLoading(false)
          }
        })
    },
    [startReal],
  )
  const retry = useCallback(() => {
    const previous = held.current
    if (!previous || opening.current) return
    close()
    opening.current = true
    setLoading(true)
    void startReal(previous.bot, previous.host, previous.group)
      .catch(() => tell.error("Couldn’t open the call."))
      .finally(() => {
        opening.current = false
        if (alive.current) setLoading(false)
      })
  }, [close, startReal])
  useEffect(() => {
    alive.current = true
    const pagehide = () => held.current?.controller.end()
    window.addEventListener("pagehide", pagehide)
    return () => {
      alive.current = false
      window.removeEventListener("pagehide", pagehide)
      held.current?.controller.end()
      held.current = undefined
      tourHeld.current = undefined
    }
  }, [])
  const available = !call && !loading && !tour
  const value = useMemo(() => ({ available, launch, replay }), [available, launch, replay])
  return (
    <TalkContext.Provider value={value}>
      {children}
      {Active && call && <Active call={call} onClose={close} onRetry={retry} />}
      {Tour && tour && (
        <Tour
          bot={tour.target?.bot}
          capability={tour.target?.capability}
          canStartCall={!!tour.target}
          busy={busy}
          onAction={tourAction}
        />
      )}
    </TalkContext.Provider>
  )
}
