/**
 * One automation from the host, on the Routines address: `routines/automation/<id>`, and one of its
 * runs at `.../run/<run>`. `AutomationView`'s parts stand in the hub's own slots.
 */
import { useEffect, useEffectEvent, useMemo, useState, useSyncExternalStore } from "react"

import { useAutomationParts, type AutomationActions } from "@/components/automation-view"
import type { Bot } from "@/components/bots"
import { InSlot } from "@/components/lineup-gather"
import { BackButton, PillButton } from "@/components/page-frame"
import { useDevice } from "@/components/responsive"
import { Skeleton } from "@/components/skeleton"
import { draftOf, dropDraft, heldDraft, type AutomationDraft } from "@/lib/automation-draft"
import type { Catalogue, Run, RunRow } from "@/lib/automation-plan"
import {
  createAutomation,
  listRuns,
  readAutomation,
  readRun,
  readServerTools,
  readTools,
  readRunStep,
  runAutomation,
  stopRun,
} from "@/lib/automations-host"
import { faceOf } from "@/lib/face"
import { READ_TIMEOUT_MS, ROUTINES_MS } from "@/lib/freshness"
import { hostLabel, hostOriginUrl, profileSlugOf } from "@/lib/host-url"
import { hubBot } from "@/lib/hub-bots"
import { PluginRefused, type HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"
import { useAllProfiles } from "@/lib/shared-records"
import { tell } from "@/lib/tell"
import { useHostAutomations } from "./automations-home"

/** How often an open run is read while it goes. */
export const RUN_POLL_MS = 1_500

export interface AutomationPlaceOptions {
  id: string
  /** The run open, from `.../run/<run>`. */
  runId?: string
  onScreen: boolean
  backTo?: string
  /** Back to where this was opened from. */
  onBack: () => void
  /** `replace` where one run takes another's place. */
  onOpenRun: (runId: string, replace: boolean) => void
  onCloseRun: () => void
  /** Opens another automation in this one's place. */
  onOpen: (id: string) => void
}

interface Slots {
  head: HTMLElement | null
  dock: HTMLElement | null
  over: HTMLElement | null
}

export function AutomationPlace({
  bot,
  slots,
  onDock,
  ...options
}: AutomationPlaceOptions & {
  bot: Bot
  slots: Slots
  /** Told whether there is a box for the hub's foot. */
  onDock: (has: boolean) => void
}) {
  const phone = useDevice() === "phone"
  const host = useHostAutomations(bot.id, options.onScreen)
  const leave = useEffectEvent(options.onBack)
  useEffect(() => {
    if (host.none) leave()
  }, [host.none])
  const draft = useDraft(host.host, options.id, options.onBack)
  if (host.host && draft.draft)
    return (
      <Builder
        {...options}
        bot={bot}
        host={host.host}
        draft={draft.draft}
        slots={slots}
        onDock={onDock}
      />
    )
  const failed = host.failed || draft.failed
  return (
    <>
      <InSlot slot={slots.head}>
        <div className="pointer-events-auto flex min-h-14 items-center bg-background px-2 pt-[var(--safe-top)]">
          <BackButton to={options.backTo ?? "Routines"} onClick={options.onBack} />
        </div>
      </InSlot>
      <div className={phone ? "py-4" : "p-6"}>
        {failed ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-muted-foreground">Couldn’t reach {bot.host}</p>
            <PillButton
              size={44}
              onClick={() => {
                host.reread()
                draft.reread()
              }}
            >
              Try again
            </PillButton>
          </div>
        ) : (
          <Skeleton label="Reading the automation…" />
        )}
      </div>
    </>
  )
}

/** The automation's draft, read from the host. One that is gone is left. */
function useDraft(host: HostConnection | undefined, id: string, onGone: () => void) {
  const [held, setHeld] = useState<{ id: string; draft?: AutomationDraft; failed?: boolean }>()
  const [round, setRound] = useState(0)
  const gone = useEffectEvent((error: unknown) => {
    tell(words(error, "This automation is gone"), "failure")
    onGone()
  })
  useEffect(() => {
    if (!host) return
    let left = false
    readAutomation(host, id, AbortSignal.timeout(READ_TIMEOUT_MS)).then(
      (read) => !left && setHeld({ id, draft: draftOf(host, read) }),
      (error) => {
        if (left) return
        if (error instanceof PluginRefused && error.status === 404) return gone(error)
        setHeld({ id, draft: heldDraft(host, id), failed: true })
      },
    )
    return () => {
      left = true
    }
  }, [host, id, round])
  const mine = held?.id === id ? held : undefined
  return { draft: mine?.draft, failed: mine?.failed, reread: () => setRound((n) => n + 1) }
}

function Builder({
  bot,
  host,
  draft,
  slots,
  onDock,
  id,
  runId,
  onScreen,
  backTo,
  onBack,
  onOpenRun,
  onCloseRun,
  onOpen,
}: AutomationPlaceOptions & {
  bot: Bot
  host: HostConnection
  draft: AutomationDraft
  slots: Slots
  onDock: (has: boolean) => void
}) {
  const phone = useDevice() === "phone"
  const automation = useSyncExternalStore(draft.subscribe, draft.get)
  const other = useSyncExternalStore(draft.subscribe, draft.getOther)
  const [tools, setTools] = useTools(host)
  const { run, setRun } = useRun(host, runId, onScreen, onCloseRun)
  const runs = useRuns(host, draft, onScreen, run?.state)
  const bots = useCatalogueBots(host, bot, tools)

  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === "hidden") void draft.save(true)
    }
    document.addEventListener("visibilitychange", hidden)
    window.addEventListener("pagehide", hidden)
    return () => {
      document.removeEventListener("visibilitychange", hidden)
      window.removeEventListener("pagehide", hidden)
      void draft.save()
    }
  }, [draft])

  const refused = (error: unknown, fallback: string) => tell(words(error, fallback), "failure")

  const actions: AutomationActions = {
    change: draft.edit,
    turn: draft.turn,
    tryIt: async () => {
      // A save that turned it off has said so; the next Try it asks to turn it on.
      if (!(await draft.save()) || !draft.get().on) return
      try {
        const started = await runAutomation(host, id)
        setRun(started)
        onOpenRun(started.id, Boolean(runId))
      } catch (error) {
        refused(error, "Couldn’t run it")
      }
    },
    stop: async () => {
      if (!runId) return
      try {
        setRun(await stopRun(host, runId))
      } catch (error) {
        refused(error, "Couldn’t stop it")
      }
    },
    openRun: (next) => (next ? onOpenRun(next, false) : onCloseRun()),
    copy: async () => {
      await draft.save()
      const { name, when, first, steps } = draft.get()
      try {
        const made = await createAutomation(host, { name: `${name}, copy`, when, first, steps })
        onOpen(made.id)
      } catch (error) {
        refused(error, "Couldn’t copy it")
      }
    },
    remove: async () => {
      const { name } = draft.get()
      try {
        await draft.remove()
        dropDraft(host, id)
        tell(`Deleted “${name}”`)
        onBack()
      } catch (error) {
        refused(error, "Couldn’t delete it")
      }
    },
    back: onBack,
  }

  const parts = useAutomationParts({
    automation,
    bots,
    tools,
    run: runId ? run : undefined,
    runs,
    actions,
    backTo,
    onSettle: other && draft.settle,
    onReadStep: async (entry) => {
      try {
        return (await readRunStep(host, runId ?? "", entry.seq)).result
      } catch (error) {
        refused(error, "Couldn’t read the rest")
        throw error
      }
    },
    onLoadTools: async (owner, server) => {
      try {
        const group = await readServerTools(host, owner, server)
        setTools(
          (held) =>
            held && {
              ...held,
              bots: held.bots.map((b) =>
                b.bot !== owner
                  ? b
                  : { ...b, groups: b.groups.map((g) => (g.server === server ? group : g)) },
              ),
            },
        )
      } catch (error) {
        refused(error, "Couldn’t read its tools")
        throw error
      }
    },
  })

  const reading = Boolean(runId) && !run
  const hasFoot = Boolean(parts.foot) && !reading
  useEffect(() => onDock(hasFoot), [hasFoot, onDock])

  return (
    <>
      <InSlot slot={slots.head}>
        <div className="pointer-events-auto bg-background">{parts.head}</div>
      </InSlot>
      {reading ? (
        <Skeleton label="Reading the run…" />
      ) : phone ? (
        parts.body
      ) : (
        // The list and the map meet the header: the hub's gap under a floating head is taken back.
        <div className="-mt-2 flex min-h-0 flex-1 flex-col">{parts.body}</div>
      )}
      {hasFoot && <InSlot slot={slots.dock}>{parts.foot}</InSlot>}
      <InSlot slot={slots.over}>{parts.over}</InSlot>
    </>
  )
}

/** The host's tool list, read as a builder opens. */
function useTools(host: HostConnection) {
  const [tools, setTools] = useState<Catalogue>()
  useEffect(() => {
    let left = false
    readTools(host).then(
      (read) => !left && setTools(read),
      (error) => !left && tell(words(error, "Couldn’t read the tools"), "failure"),
    )
    return () => {
      left = true
    }
  }, [host])
  return [tools, setTools] as const
}

/** The open run, read every second or so while it runs and the page is in view. */
function useRun(
  host: HostConnection,
  runId: string | undefined,
  onScreen: boolean,
  onGone: () => void,
) {
  const [held, setRun] = useState<Run>()
  const run = held?.id === runId ? held : undefined
  const ended = Boolean(run && run.state !== "running")
  const gone = useEffectEvent((error: unknown) => {
    tell(words(error, "This run is gone"), "failure")
    onGone()
  })
  useEffect(() => {
    if (!runId || !onScreen || ended) return
    let left = false
    let timer: number | undefined
    const read = async () => {
      if (document.visibilityState === "visible") {
        try {
          const next = await readRun(host, runId, AbortSignal.timeout(READ_TIMEOUT_MS))
          if (left) return
          setRun(next)
          if (next.state !== "running") return
        } catch (error) {
          if (left) return
          if (error instanceof PluginRefused && error.status === 404) return gone(error)
        }
      }
      timer = window.setTimeout(() => void read(), RUN_POLL_MS)
    }
    void read()
    return () => {
      left = true
      window.clearTimeout(timer)
    }
  }, [host, runId, onScreen, ended])
  return { run, setRun }
}

/**
 * The past runs, read with how the automation stands: as the page opens, as the open run changes
 * state, and then once a minute, so a timer's run shows.
 */
function useRuns(
  host: HostConnection,
  draft: AutomationDraft,
  onScreen: boolean,
  runState: Run["state"] | undefined,
) {
  const [runs, setRuns] = useState<RunRow[]>([])
  useEffect(() => {
    if (!onScreen) return
    let left = false
    let timer: number | undefined
    const { id } = draft.get()
    const read = async () => {
      if (document.visibilityState === "visible") {
        const signal = AbortSignal.timeout(READ_TIMEOUT_MS)
        const [past, now] = await Promise.allSettled([
          listRuns(host, id, signal),
          readAutomation(host, id, signal),
        ])
        if (left) return
        if (past.status === "fulfilled") setRuns(past.value)
        if (now.status === "fulfilled") draft.refresh(now.value)
      }
      timer = window.setTimeout(() => void read(), ROUTINES_MS)
    }
    void read()
    return () => {
      left = true
      window.clearTimeout(timer)
    }
  }, [host, draft, onScreen, runState])
  return runs
}

/**
 * The coins and names of the host's bots, by the profile names the host knows them by: this
 * device's own where it has the bot linked, else the host's name for it.
 */
function useCatalogueBots(host: HostConnection, bot: Bot, tools?: Catalogue): Bot[] {
  const profiles = useAllProfiles()
  return useMemo(() => {
    const origin = hostOriginUrl(host.baseUrl)
    const linked = new Map(
      (profiles ?? [])
        .filter((p) => !p.disabled && hostOriginUrl(p.baseUrl) === origin)
        .map((p) => [profileSlugOf(p), { ...hubBot(p), id: profileSlugOf(p) }]),
    )
    for (const { bot: slug, name } of tools?.bots ?? [])
      if (!linked.has(slug))
        linked.set(slug, {
          id: slug,
          name,
          host: hostLabel(host.baseUrl),
          presence: "idle",
          face: faceOf(undefined, slug),
        })
    return linked.size ? [...linked.values()] : [bot]
  }, [profiles, host, bot, tools])
}
