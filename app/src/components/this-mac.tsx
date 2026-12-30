/**
 * This Mac as a host, in the Mac app only (ADR 0345): the setup that installs, links and starts the
 * gots CLI the app carries, drawn in first run's "Use this Mac" step and on the Hosts page, and the
 * Hosts page's rows that run it once it is set up.
 */
import { useCallback, useEffect, useState } from "react"
import {
  FolderPlusIcon,
  GlobeIcon,
  LaptopIcon,
  PlayIcon,
  RotateCwIcon,
  SquareIcon,
} from "lucide-react"

import { SettingsRow, SettingsSection } from "@/components/profile-parts"
import { AskOnce } from "@/components/sheets"
import { Spinner } from "@/components/ui/spinner"
import {
  addLocalProject,
  completeLocalHostMigration,
  linkThisMac,
  localHostService,
  localHostState,
  migrateThisMac,
  onLocalHostStep,
  shownAddress,
  stepLabel,
  tailscaleReady,
  type LocalHostLink,
  type LocalHostState,
  type LocalHostStep,
} from "@/lib/desktop-local-host"
import { linkHostFromEntry } from "@/lib/link-host-runtime"
import { play } from "@/lib/sounds"
import { tell } from "@/lib/tell"

function errorText(error: unknown, fallback: string) {
  const words = error instanceof Error ? error.message.trim() : String(error ?? "").trim()
  return words || fallback
}

/** The shell's state, read on mount and again on `reload`. */
function useLocalHost() {
  const [state, setState] = useState<LocalHostState>()
  const [failed, setFailed] = useState<string>()
  const reload = useCallback(async () => {
    try {
      setState(await localHostState())
      setFailed(undefined)
    } catch (error) {
      setFailed(errorText(error, "Couldn’t read this Mac."))
    }
  }, [])
  useEffect(() => {
    let live = true
    localHostState().then(
      (read) => {
        if (live) setState(read)
      },
      (error: unknown) => {
        if (live) setFailed(errorText(error, "Couldn’t read this Mac."))
      },
    )
    return () => {
      live = false
    }
  }, [])
  return { state, failed, reload }
}

function tailscaleSub(state: LocalHostState) {
  if (!state.tailscale) return "Needs Tailscale on this Mac"
  if (state.tailscale.port === "other") return "Tailscale already serves something on port 8443"
  return shownAddress(state.tailscale.address)
}

/**
 * Installs the CLI, links this Mac and starts its service. The link is the app's own, so a device
 * with no sync server makes this Mac its sync server, and one that has one adds this Mac to it.
 */
export function ThisMacSetup({
  onLinked,
  onBusy,
  host,
}: {
  onLinked?: () => void
  /** Told as the setup starts and ends, for a page that shows it. */
  onBusy?: (busy: boolean) => void
  host?: ReturnType<typeof useLocalHost>
}) {
  const own = useLocalHost()
  const { state, failed, reload } = host ?? own
  const [phone, setPhone] = useState<boolean>()
  const [busy, setBusy] = useState(false)
  const [step, setStep] = useState<LocalHostStep>()
  const [error, setError] = useState<string>()
  const ready = tailscaleReady(state)
  const viaTailscale = (phone ?? ready) && ready

  const run = async () => {
    setBusy(true)
    onBusy?.(true)
    setError(undefined)
    setStep(undefined)
    let stop: (() => void) | undefined
    try {
      stop = await onLocalHostStep(setStep).catch(() => undefined)
      await linkThisMac(viaTailscale, linkHostFromEntry)
      play("connect")
      await reload()
      onLinked?.()
    } catch (reason) {
      setError(errorText(reason, "Couldn’t set up this Mac."))
      play("failure")
      void reload()
    } finally {
      stop?.()
      setBusy(false)
      onBusy?.(false)
    }
  }

  if (!state)
    return (
      <div className="flex items-center gap-2 px-1 py-3 text-sm text-muted-foreground">
        {failed ?? (
          <>
            <Spinner className="size-4" />
            Checking this Mac…
          </>
        )}
      </div>
    )

  const outside = state.running && !state.setUp

  return (
    <div className="flex flex-col gap-2.5">
      <div className="overflow-hidden rounded-[18px] bg-muted/60">
        <SettingsRow
          icon={GlobeIcon}
          title="Reach it from your phone"
          sub={tailscaleSub(state)}
          checked={viaTailscale}
          disabled={!ready || busy}
          onCheckedChange={setPhone}
          switchLabel="Reach it from your phone"
        />
      </div>
      {outside && (
        <p className="m-0 rounded-xl bg-muted px-3 py-2 text-[13px] leading-snug text-muted-foreground">
          Running outside the app
        </p>
      )}
      {!state.claude && (
        <p
          role="alert"
          className="m-0 rounded-xl bg-warning/10 px-3 py-2 text-[13px] leading-snug text-warning-ink"
        >
          Install Claude Code and run <code>claude</code> once to sign in, then check again.
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="m-0 rounded-xl bg-destructive/10 px-3 py-2 text-[13px] leading-snug text-destructive-ink"
        >
          {error}
        </p>
      )}
      {state.claude ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void run()}
          className="flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-5 text-[15px] font-semibold whitespace-nowrap text-primary-foreground transition-opacity disabled:bg-muted disabled:text-muted-foreground"
        >
          {busy ? (
            <>
              <Spinner className="size-4" />
              {stepLabel(step)}
            </>
          ) : outside ? (
            "Take over with Gots"
          ) : (
            "Use this Mac"
          )}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void reload()}
          className="flex h-11 items-center justify-center rounded-full bg-muted px-5 text-[15px] font-semibold whitespace-nowrap text-foreground"
        >
          Check again
        </button>
      )}
    </div>
  )
}

/** The Hosts page's This Mac group, in the Mac app: set it up, migrate a manual CLI or run it. */
export function ThisMacSettings() {
  const host = useLocalHost()
  const { state, reload } = host
  const [adding, setAdding] = useState(false)
  const [ask, setAsk] = useState(false)
  const [migrating, setMigrating] = useState(false)
  const [linkFailed, setLinkFailed] = useState(false)
  const [step, setStep] = useState<LocalHostStep>()
  const [working, setWorking] = useState<string>()

  const runMigration = useCallback(async () => {
    setMigrating(true)
    setLinkFailed(false)
    setStep(undefined)
    let stop: (() => void) | undefined
    try {
      stop = await onLocalHostStep(setStep).catch(() => undefined)
      await migrateThisMac(linkHostFromEntry)
      play("connect")
      await reload()
    } catch (error) {
      tell.error(errorText(error, "Couldn’t migrate the gots CLI."))
      await reload()
    } finally {
      stop?.()
      setMigrating(false)
    }
  }, [reload])

  const finishLink = useCallback(
    async (linked: LocalHostLink) => {
      setMigrating(true)
      setLinkFailed(false)
      try {
        await completeLocalHostMigration(linked, linkHostFromEntry)
        play("connect")
        await reload()
      } catch (error) {
        setLinkFailed(true)
        tell.error(errorText(error, "Couldn’t link the migrated CLI."))
        await reload()
      } finally {
        setMigrating(false)
      }
    },
    [reload],
  )

  const act = async (label: string, work: () => Promise<unknown>, done?: string) => {
    setWorking(label)
    try {
      await work()
      if (done) tell(done)
    } catch (error) {
      tell.error(errorText(error, "That didn’t work."))
    } finally {
      setWorking(undefined)
      void reload()
    }
  }

  const confirm = (
    <AskOnce
      title="Migrate the gots CLI?"
      body="Removes the manually installed gots CLI and puts the app’s copy on your PATH."
      yes="Migrate"
      no="Cancel"
      danger={false}
      onYes={() => {
        setAsk(false)
        setTimeout(() => void runMigration(), 0)
      }}
      onNo={() => setAsk(false)}
    />
  )

  if (!state) return null
  if (!state.setUp) {
    const outside = state.running
    const migration = state.migration
    if (migration || migrating) {
      const running = migrating || migration?.status === "running"
      const failed = !migrating && migration?.status === "failed"
      const awaiting = !migrating && migration?.status === "awaiting_link"
      const current = step ?? migration?.step ?? undefined
      const linked = migration?.linked
      const detail = running
        ? stepLabel(current)
        : failed
          ? (migration?.error ?? "Manually installed · Click to migrate")
          : awaiting
            ? linkFailed
              ? "Couldn’t link — click to retry"
              : "Linking…"
            : "Manually installed · Click to migrate"
      return (
        <>
          {ask && confirm}
          <SettingsSection title="This Mac">
            <SettingsRow
              icon={LaptopIcon}
              title="Gots CLI"
              sub={detail}
              disabled={running}
              end={running ? <Spinner className="size-4" /> : undefined}
              onClick={
                failed
                  ? () => setAsk(true)
                  : awaiting && linked
                    ? () => void finishLink(linked)
                    : undefined
              }
            />
          </SettingsSection>
        </>
      )
    }
    if (adding) {
      return (
        <SettingsSection title="This Mac">
          <div className="flex flex-col gap-2.5 p-4">
            <div className="flex items-center justify-between px-1">
              <span className="text-[13px] font-semibold text-muted-foreground">
                {outside ? "Take over with Gots" : "Use this Mac as a host"}
              </span>
              <button
                type="button"
                onClick={() => setAdding(false)}
                className="h-8 rounded-full px-3 text-[13px] font-medium whitespace-nowrap text-muted-foreground hover:bg-accent"
              >
                Cancel
              </button>
            </div>
            <ThisMacSetup host={host} onLinked={() => setAdding(false)} />
          </div>
        </SettingsSection>
      )
    }
    if (outside) {
      return (
        <>
          {ask && confirm}
          <SettingsSection title="This Mac">
            <SettingsRow
              icon={LaptopIcon}
              title="Gots CLI"
              sub="Manually installed · Click to migrate"
              onClick={() => setAsk(true)}
            />
          </SettingsSection>
        </>
      )
    }
    return (
      <SettingsSection title="This Mac">
        <SettingsRow
          icon={LaptopIcon}
          title="Use this Mac"
          sub="Run Claude Code here with the gots CLI"
          onClick={() => setAdding(true)}
        />
      </SettingsSection>
    )
  }

  const status = state.running ? "Running" : "Stopped"
  return (
    <SettingsSection title="This Mac">
      <SettingsRow
        icon={LaptopIcon}
        title="gots CLI"
        value={state.version ? `${status} · ${state.version}` : status}
        sub={state.url ? shownAddress(state.url) : undefined}
        end={working ? <Spinner className="size-4" /> : undefined}
      />
      <SettingsRow
        icon={state.running ? SquareIcon : PlayIcon}
        title={state.running ? "Stop" : "Start"}
        disabled={Boolean(working)}
        onClick={() =>
          void act("service", () => localHostService(state.running ? "stop" : "start"))
        }
      />
      <SettingsRow
        icon={RotateCwIcon}
        title="Restart"
        disabled={Boolean(working)}
        onClick={() => void act("service", () => localHostService("restart"), "Restarted.")}
      />
      <SettingsRow
        icon={FolderPlusIcon}
        title="Add a project"
        sub="A folder its bots can work in"
        disabled={Boolean(working)}
        onClick={() =>
          void act("project", async () => {
            const said = await addLocalProject()
            if (said) tell(said)
          })
        }
      />
    </SettingsSection>
  )
}
