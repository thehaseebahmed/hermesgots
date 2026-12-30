import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react"
import { useLiveQuery } from "dexie-react-hooks"
import { CheckIcon, ChevronLeftIcon, CopyIcon } from "lucide-react"

import { BotCoin } from "@/components/bot-coin"
import { accentForHue } from "@/components/coin"
import { LinkHostForm } from "@/components/link-host-form"
import { HelloArt, LinkArt, MeetArt } from "@/components/setup/setup-art"
import { ThisMacSetup } from "@/components/this-mac"
import { Spinner } from "@/components/ui/spinner"
import { renameBot, useHostAnswers, hostLabel } from "@/lib/bots"
import { db, updateProfile, writeSetting, type Profile } from "@/lib/db"
import { isDesktop } from "@/lib/desktop"
import {
  READY_FACES,
  agentStart,
  faceOf,
  readyFace,
  sameFace,
  savedFace,
  type Face,
} from "@/lib/face"
import { faceType, newFace } from "@/lib/new-face"
import { useSyncServer } from "@/lib/link-host-runtime"
import { setupFlow, setupStep, type Step } from "@/lib/setup-step"
import { syncNow } from "@/lib/sync"
import { tell } from "@/lib/tell"
import { play } from "@/lib/sounds"

/**
 * First run: welcome, link a host by the QR code `hermes gots link` prints or by its address and
 * key (or, in the Mac app, make this Mac the host), see the bots that joined, and make the first one
 * yours. Each step is an art band (on top on a
 * phone, to the right on wider screens), a heading, one control and one green button.
 */

const rowGroup = "flex flex-col overflow-hidden rounded-[20px] bg-muted"
const rowLine = "border-t border-border first:border-t-0"
const primary =
  "flex h-[52px] items-center justify-center gap-2 rounded-full bg-primary px-6 text-base font-semibold whitespace-nowrap text-primary-foreground transition-opacity disabled:bg-muted disabled:text-muted-foreground"
const quiet =
  "h-11 rounded-full px-6 text-[15px] font-semibold whitespace-nowrap text-foreground/80 hover:bg-muted"
const SPINNER = <Spinner className="size-[18px]" />

function band(step: Step) {
  if (step === "link" || step === "mac") return "var(--band-link)"
  return "var(--band-hello)"
}

/** The face step tints with the bot's own accent, part of the bots' Catppuccin palette. */
const faceBand = (hue: number): [string, string] => [
  `oklch(0.96 0.03 ${accentForHue(hue, false).h})`,
  `oklch(0.24 0.03 ${accentForHue(hue, true).h})`,
]

function bandHeight(step: Step) {
  if (step === "welcome") return 420
  if (step === "link" || step === "mac" || step === "meet") return 260
  return 300
}

interface BotView {
  id: string
  name: string
  face: Face
  host: string
  answer: boolean | undefined
}

export function Setup() {
  const syncServer = useSyncServer()
  const profiles = useLiveQuery(() => db.profiles.toArray(), [])
  const bots = useMemo(
    () => (profiles ?? []).filter((p) => !p.disabled).sort((a, b) => a.createdAt - b.createdAt),
    [profiles],
  )
  const answers = useHostAnswers(bots)
  const views: BotView[] = bots.map((p) => ({
    id: p.id,
    name: p.name,
    face: faceOf(p.face, p.id, p.runtime),
    host: hostLabel(p.baseUrl),
    answer: answers[p.id],
  }))

  const [chosen, setStep] = useState<Step>()
  const step = chosen ?? setupStep({ syncServer, bots: bots.length })

  const [busy, setBusy] = useState(false)
  const [coin, setCoin] = useState<number>()
  const [nameDraft, setNameDraft] = useState<string>()
  const [renameError, setRenameError] = useState<string>()

  const first = bots[0] as Profile | undefined
  const firstView = views[0]
  // A bot pulled from sync already wears the face picked for it, so "Make it yours" is skipped.
  const flow = setupFlow(Boolean(first?.face))
  const otherFaces = (profiles ?? [])
    .filter((p) => p.id !== first?.id)
    .map((p) => faceOf(p.face, p.id, p.runtime))
  const used = new Set(otherFaces.map(faceType))
  // A face as the first bot will wear it: a Claude or Codex bot draws its agent's outline.
  const wear = (face: Face) => (first ? faceOf(face, first.id, first.runtime) : face)
  const pickFace =
    first && firstView
      ? first.face
        ? firstView.face
        : coin !== undefined && !used.has(faceType(wear(readyFace(coin))))
          ? wear(readyFace(coin))
          : wear(agentStart(newFace(first.id, otherFaces), first.runtime))
      : undefined
  const botName = nameDraft ?? first?.name ?? "Bot"

  const finish = async () => {
    await writeSetting("setupDone", true)
    play("achievement")
  }
  const go = (next: Step) => setStep(next)
  const next = () => {
    const at = flow.indexOf(step)
    // A step the flow no longer walks (a synced face landed while "meet" was open) ends setup.
    const after = at < 0 ? undefined : flow[at + 1]
    if (!after) void finish()
    else go(after)
  }

  const keepFace = async () => {
    if (!first) return next()
    setBusy(true)
    setRenameError(undefined)
    try {
      const worn = first.face && faceOf(first.face, first.id, first.runtime)
      if (pickFace && !(worn && sameFace(worn, pickFace))) {
        await updateProfile(first.id, { face: savedFace(pickFace) })
      }
      const name = nameDraft?.trim()
      if (name && name !== first.name) await renameBot(first, name)
      void syncNow()
      next()
    } catch (error) {
      setRenameError(error instanceof Error ? error.message : "Couldn’t rename it.")
    } finally {
      setBusy(false)
    }
  }

  const hosts = [...new Set(views.map((v) => v.host))]
  const copy: Record<Step, { h: string; s: string }> = {
    welcome: {
      h: "All your bots. One app.",
      s: "Talk to your bots and see what they’re up to",
    },
    link: { h: "Link your host", s: "Run on your computer" },
    mac: { h: "Use this Mac", s: "Claude Code on this Mac, through the gots CLI" },
    found: {
      h: `${firstView?.name ?? "Your bot"} is here`,
      s: `${views.length} ${views.length === 1 ? "bot" : "bots"} joined from ${hosts.join(" and ")}`,
    },
    meet: { h: "Make it yours", s: "Pick a face and a name. Change them any time." },
  }

  let main: { label: string; go: () => void; off?: boolean } | undefined
  let second: { label: string; go: () => void } | undefined
  if (step === "welcome") {
    main = { label: "Link a host", go: () => go("link") }
    if (isDesktop()) second = { label: "Use this Mac", go: () => go("mac") }
  }
  if (step === "found") main = { label: "Next", go: next }
  if (step === "meet") {
    main = { label: "Looks good", go: keepFace, off: busy }
    second = { label: "Skip", go: next }
  }

  useEffect(() => {
    if ((step === "link" || step === "mac") && views.length > 0) {
      const timer = window.setTimeout(() => setStep("found"), 900)
      return () => window.clearTimeout(timer)
    }
  }, [step, views.length])

  const canBack = step === "link" || step === "mac"
  const at = flow.indexOf(step === "mac" ? "link" : step)
  const back = () => {
    if (canBack) go("welcome")
  }

  let art: ReactNode = null
  if (step === "welcome") art = <HelloArt />
  if (step === "link" || step === "mac" || step === "found")
    art = <LinkArt bots={views.map((v) => ({ face: v.face, name: v.name }))} />
  if (step === "meet" && pickFace) art = <MeetArt face={pickFace} name={botName} />
  const [light, dark] =
    step === "meet" && pickFace ? faceBand(pickFace.hue) : [band(step), band(step)]

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground lg:flex-row-reverse lg:p-4 lg:pl-0">
      <div
        className="flex h-(--band-h) shrink-0 items-center justify-center overflow-hidden rounded-b-[32px] bg-(--band-light) lg:h-auto lg:flex-1 lg:rounded-[32px] dark:bg-(--band-dark)"
        style={
          {
            "--band-light": light,
            "--band-dark": dark,
            "--band-h": `${bandHeight(step)}px`,
          } as CSSProperties
        }
      >
        <div key={step} className="contents">
          {art}
        </div>
      </div>

      <main className="flex flex-1 flex-col gap-[18px] px-6 pt-5 pb-[max(28px,var(--safe-bottom))] lg:w-[480px] lg:flex-none lg:px-11 lg:pt-12 lg:pb-11 xl:w-[520px] xl:px-14 xl:pt-16 xl:pb-14">
        {step !== "welcome" && (
          <div className="flex items-center gap-3">
            {canBack && (
              <button
                type="button"
                onClick={back}
                aria-label="Back"
                className="-ml-2.5 flex size-11 items-center justify-center rounded-full text-foreground/80 hover:bg-muted"
              >
                <ChevronLeftIcon className="size-5" aria-hidden />
              </button>
            )}
            <div
              role="progressbar"
              aria-label="Setup progress"
              aria-valuemin={0}
              aria-valuemax={flow.length - 1}
              aria-valuenow={Math.max(0, at)}
              className="flex flex-1 gap-1"
            >
              {flow.slice(1).map((s, i) => (
                <span
                  key={s}
                  className={`h-1 flex-1 rounded-full ${i < at ? "bg-primary" : "bg-border"}`}
                />
              ))}
            </div>
          </div>
        )}

        <div key={step} className="setup-rise flex flex-col gap-2">
          <h1 className="m-0 text-[28px] leading-[1.15] font-bold tracking-[-0.02em] lg:text-4xl">
            {copy[step].h}
          </h1>
          <p className="m-0 text-base leading-[1.45] text-muted-foreground">{copy[step].s}</p>
        </div>

        {step === "link" && <LinkStep />}
        {step === "mac" && <ThisMacSetup />}

        {step === "found" && views.length > 0 && (
          <div className={rowGroup}>
            {views.map((v) => (
              <BotRow key={v.id} view={v} />
            ))}
          </div>
        )}

        {step === "meet" && pickFace && (
          <div className="flex flex-col gap-3.5">
            <div
              role="radiogroup"
              aria-label="Face"
              className="grid grid-cols-5 justify-between gap-1.5"
            >
              {READY_FACES.map((f, i) => {
                const face = wear(readyFace(i))
                const on = sameFace(face, pickFace)
                const taken = used.has(faceType(face)) && !on
                return (
                  <button
                    key={f.name}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={taken ? `${f.name} (already used)` : f.name}
                    disabled={taken}
                    onClick={() => setCoin(i)}
                    className={`flex size-[52px] items-center justify-center justify-self-center rounded-full disabled:opacity-40 ${on ? "ring-[3px] ring-primary" : ""}`}
                  >
                    <BotCoin face={face} label={f.name} size={44} still />
                  </button>
                )
              })}
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-semibold text-muted-foreground">Name</span>
              <input
                value={botName}
                onChange={(e) => {
                  setNameDraft(e.target.value)
                  setRenameError(undefined)
                }}
                maxLength={24}
                className="h-12 rounded-full bg-muted px-4 text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>
            {renameError && (
              <span role="alert" className="setup-fade text-sm text-destructive-ink">
                {renameError}
              </span>
            )}
          </div>
        )}

        {main && (
          <div className="mt-auto flex flex-col gap-1.5">
            <button type="button" className={primary} disabled={main.off || busy} onClick={main.go}>
              {busy ? SPINNER : null}
              {main.label}
            </button>
            {second && (
              <button type="button" className={quiet} onClick={second.go} disabled={busy}>
                {second.label}
              </button>
            )}
          </div>
        )}
      </main>
    </div>
  )
}

/** Flip to true once @hermesgots/cli is published to npm, so the `gots link` row shows. */
export const SHOW_GOTS_CLI_LINK = false

const LINK_COMMANDS = [
  { label: "Hermes", command: "hermes gots link", cli: false },
  { label: "Gots CLI", command: "gots link", cli: true },
] as const

/** The commands that link a host, and inline entry for a host whose QR code isn't to hand. */
export function LinkStep({ showGotsCli = SHOW_GOTS_CLI_LINK }: { showGotsCli?: boolean }) {
  const commands = LINK_COMMANDS.filter(({ cli }) => showGotsCli || !cli)
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-hidden rounded-[18px] bg-terminal font-mono text-xs leading-[1.75] text-terminal-foreground">
        {commands.map(({ label, command }, index) => (
          <div
            key={command}
            className={`relative flex items-center gap-2 py-3 pr-[52px] pl-4 ${index > 0 ? "border-t border-terminal-foreground/15" : ""}`}
          >
            <div className="min-w-0 flex-1 break-all">
              <div className="font-sans text-[11px] font-medium tracking-wide text-terminal-muted uppercase">
                {label}
              </div>
              <div>
                <span className="text-terminal-prompt">$</span> {command}
              </div>
            </div>
            <button
              type="button"
              aria-label={`Copy ${command}`}
              data-sound="none"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(command)
                  play("copy")
                } catch {
                  tell.error("Couldn’t copy it.")
                }
              }}
              className="absolute top-1/2 right-1.5 flex size-11 -translate-y-1/2 items-center justify-center rounded-xl text-terminal-foreground hover:bg-terminal-foreground/10"
            >
              <CopyIcon className="size-[18px]" aria-hidden />
            </button>
          </div>
        ))}
      </div>
      <span className="text-[13px] leading-[1.4] text-muted-foreground">
        Scan the QR code it prints, or enter the address and key.
      </span>
      <div className="flex items-center gap-3">
        <span className="h-px flex-1 bg-border" />
        <span className="text-xs font-medium text-muted-foreground">or link manually</span>
        <span className="h-px flex-1 bg-border" />
      </div>
      <LinkHostForm />
    </div>
  )
}

function BotRow({ view }: { view: BotView }) {
  const away = view.answer === false
  const checking = view.answer === undefined
  const sub = away
    ? `${view.host} is offline. It’ll catch up.`
    : checking
      ? view.host
      : `${view.host} · Ready`
  return (
    <div className={`setup-rise flex min-h-16 items-center gap-3 px-4 ${rowLine}`}>
      <span className="inline-flex" style={{ opacity: away ? 0.55 : 1 }}>
        <BotCoin
          face={view.face}
          label={view.name}
          size={40}
          still
          state={away ? "offline" : "ready"}
        />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-base font-semibold">{view.name}</span>
        <span
          className={`text-[13px] ${away ? "text-warning-ink" : checking ? "text-muted-foreground" : "text-success-ink"}`}
        >
          {sub}
        </span>
      </span>
      {checking ? (
        <span className="text-muted-foreground">{SPINNER}</span>
      ) : away ? null : (
        <CheckIcon
          className="size-5 text-primary"
          strokeWidth={2.6}
          role="img"
          aria-label="Ready"
        />
      )}
    </div>
  )
}
