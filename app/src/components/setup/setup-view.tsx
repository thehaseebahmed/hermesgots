/**
 * What first run draws, for any state it can be in: the threads behind, the mark or the bots over
 * them, and one card with the step's words and controls. It holds no data of its own; `setup.tsx`
 * runs it on this device's bots and `setup-preview.tsx` on made-up ones.
 *
 * Each thing is said once. The threads show where the link stands, a bot's name is written only
 * under its coin, where it is also typed, and the coin itself is the picker's preview.
 */
import { useId, useState, type ReactNode } from "react"
import { ChevronLeftIcon, PencilIcon } from "lucide-react"

import { BotCoin } from "@/components/bot-coin"
import { outlineOf } from "@/components/coin"
import { ThreadsCanvas } from "@/components/setup/threads-canvas"
import { Spinner } from "@/components/ui/spinner"
import type { Face } from "@/lib/face"
import type { Step } from "@/lib/setup-step"
import type { LinkState, ThreadFace } from "@/lib/setup-threads"
import { cn } from "@/lib/utils"

export interface SetupBot {
  id: string
  name: string
  face: Face
  host: string
  /** Its host didn't answer. */
  away: boolean
}

export interface FaceChoice {
  name: string
  face: Face
  on: boolean
  taken: boolean
}

const primary =
  "flex h-14 items-center justify-center gap-2 rounded-full bg-primary px-8 text-[17px] font-semibold whitespace-nowrap text-primary-foreground transition-colors disabled:bg-muted disabled:text-muted-foreground"
const quiet =
  "h-12 rounded-full px-6 text-base font-semibold whitespace-nowrap text-foreground hover:bg-muted md:h-14"
const heading = "m-0 text-2xl leading-[1.15] font-bold tracking-[-0.025em] whitespace-nowrap"
const plate = "rounded-full bg-background ring-1 ring-border"

export interface SetupViewProps {
  step: Step
  link: LinkState
  /** The commands and the fields of the link step. */
  linkStep: ReactNode
  /** The Mac app's own setup, for its step. */
  macStep: ReactNode
  /** Counts the command's copies, each of which sends light down the cable. */
  copies: number
  bots: SetupBot[]
  /** Which bot stands in the middle. */
  selected: number
  /** The ready faces while the bot in the middle can take one. */
  faces?: FaceChoice[]
  busy: boolean
  error?: string
  onLink: () => void
  /** The Mac app's second way in. */
  onMac?: () => void
  onBack: () => void
  onSelect: (index: number) => void
  onFace: (index: number) => void
  onName: (name: string) => void
  onDone: () => void
  /** Offered once a change couldn't be saved, so a host that is down never holds anyone here. */
  onSkip?: () => void
}

const thread = (bot: SetupBot): ThreadFace => ({
  hue: bot.face.hue,
  lobes: bot.face.shape ? 0 : bot.face.lobes,
  turn: bot.face.turn,
  away: bot.away,
})

export function SetupView(props: SetupViewProps) {
  const { step, link, bots, selected, copies } = props
  const bot = bots.at(selected) ?? bots[0]
  const others = bots.filter((one) => one !== bot)
  const linking = step === "link" || step === "mac"
  const shape = step === "welcome" ? "iris" : linking ? "cable" : "rings"
  return (
    <div
      data-setup={step}
      className={cn(
        "relative isolate flex min-h-dvh flex-col overflow-x-clip bg-background text-foreground",
        linking && "lg:justify-center",
      )}
    >
      <ThreadsCanvas
        pulse={copies}
        state={{
          shape,
          link,
          bots: shape === "rings" && bot ? [bot, ...others].map(thread) : [],
        }}
      />
      {step === "welcome" && (
        <div className="flex min-h-[220px] flex-1 items-center justify-center pt-(--safe-top)">
          <SetupMark />
        </div>
      )}
      {linking && <div className="min-h-[200px] flex-1 lg:hidden" />}
      {step === "meet" && bot && <Bots {...props} bot={bot} others={others} />}

      <main
        key={step}
        data-threads="card"
        className={cn(
          "setup-card rounded-t-[28px] bg-background px-5 pt-5 pb-[max(24px,var(--safe-bottom))] md:mx-auto md:mb-8 md:rounded-[28px] md:ring-1 md:ring-border",
          linking && "md:w-[460px] md:p-6 lg:mb-0",
          step === "welcome" && "pt-6 md:px-10 md:py-8 lg:px-12",
          step === "meet" && "md:w-[460px] md:p-6 xl:w-auto xl:px-7 xl:py-[18px]",
        )}
      >
        {step === "welcome" && <Welcome onLink={props.onLink} onMac={props.onMac} />}
        {linking && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={props.onBack}
                aria-label="Back"
                className="-my-1 -ml-2.5 flex size-11 items-center justify-center rounded-full hover:bg-muted"
              >
                <ChevronLeftIcon className="size-5" aria-hidden />
              </button>
              <h1 className={heading}>{step === "mac" ? "Use this Mac" : "Link your host"}</h1>
            </div>
            {step === "mac" ? props.macStep : props.linkStep}
          </div>
        )}
        {step === "meet" && bot && <Meet {...props} bot={bot} />}
      </main>
    </div>
  )
}

function Welcome({ onLink, onMac }: { onLink: () => void; onMac?: () => void }) {
  return (
    <div className="flex flex-col gap-5 md:items-center md:gap-6">
      <h1 className="m-0 text-[clamp(44px,15vw,72px)] leading-none font-bold tracking-[-0.04em] whitespace-nowrap md:flex md:gap-[0.24em] md:text-[56px] lg:text-[60px] xl:text-[72px]">
        <Line>All your bots.</Line> <Line late>One app.</Line>
      </h1>
      <div className="flex flex-col gap-2 md:flex-row">
        <button type="button" className={primary} onClick={onLink}>
          Link a host
        </button>
        {onMac && (
          <button type="button" className={quiet} onClick={onMac}>
            Use this Mac
          </button>
        )}
      </div>
    </div>
  )
}

/** A line of the headline, which rises out of its own baseline. */
function Line({ children, late = false }: { children: string; late?: boolean }) {
  return (
    <span className="-mb-[0.14em] block overflow-hidden pb-[0.14em]">
      <span className={cn("setup-line block", late && "[animation-delay:90ms]")}>{children}</span>
    </span>
  )
}

/** The bots that joined: one large with its name under it, the rest in a row below. */
function Bots({
  bot,
  others,
  bots,
  error,
  onSelect,
  onName,
}: SetupViewProps & { bot: SetupBot; others: SetupBot[] }) {
  // The first coin grows out of the cable; from the first change on, each one turns over instead.
  // Faces are compared by what they hold, since `setup.tsx` makes a new object on every render.
  const look = JSON.stringify([bot.id, bot.face])
  const [first] = useState(look)
  const [turned, setTurned] = useState(false)
  if (!turned && look !== first) setTurned(true)
  return (
    <div className="flex flex-1 flex-col items-center px-4 pt-[max(12px,var(--safe-top))] pb-4 lg:pb-6">
      <p role="status" className="sr-only">
        {`${bots.length} ${bots.length === 1 ? "bot" : "bots"} joined: ${bots
          .map((one) => (one.away ? `${one.name}, offline` : one.name))
          .join(", ")}`}
      </p>
      <div className="my-auto flex max-w-full flex-col items-center">
        <span
          key={look}
          data-threads="coin"
          data-bot-face
          className={cn(
            "-my-[calc(var(--setup-coin)*0.09)] flex size-(--setup-coin)",
            others.length
              ? "[--setup-coin:min(66vw,29dvh)] xl:[--setup-coin:min(36vw,42dvh,480px)]"
              : "[--setup-coin:min(76vw,40dvh)] xl:[--setup-coin:min(36vw,54dvh,600px)]",
            turned ? "setup-turn" : "setup-grow",
          )}
        >
          <BotCoin
            face={bot.face}
            label={bot.name}
            size={240}
            state={bot.away ? "offline" : "ready"}
            className="size-full"
          />
        </span>
        <div className="setup-late z-10 flex max-w-full flex-col items-center gap-1.5">
          {bot.away ? (
            <span className={cn(plate, "max-w-full truncate px-5 py-2 text-2xl font-bold")}>
              {bot.name}
            </span>
          ) : (
            <label
              className={cn(
                plate,
                "flex h-12 max-w-full items-center gap-2 pr-4 pl-5 focus-within:ring-[3px] focus-within:ring-ring",
              )}
            >
              <input
                aria-label="Name"
                value={bot.name}
                onChange={(event) => onName(event.target.value)}
                maxLength={24}
                autoComplete="off"
                spellCheck={false}
                size={Math.max(3, bot.name.length)}
                className="field-sizing-content max-w-[60vw] min-w-[3ch] bg-transparent text-center text-2xl font-bold tracking-[-0.02em] outline-none lg:max-w-80"
              />
              <PencilIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </label>
          )}
          {bot.away && (
            <span className={cn(plate, "px-3 py-1 text-[13px] font-medium text-warning-ink")}>
              {bot.host} is offline. It’ll catch up.
            </span>
          )}
          {error && (
            <span
              role="alert"
              className={cn(
                plate,
                "px-3 py-1 text-center text-sm font-medium text-destructive-ink",
              )}
            >
              {error}
            </span>
          )}
        </div>
        {others.length > 0 && (
          <ul
            aria-label="Other bots"
            className="m-0 mt-3 flex max-w-3xl list-none flex-wrap justify-center gap-x-3 gap-y-1 p-0 lg:gap-x-6"
          >
            {others.map((one, i) => (
              <li
                key={one.id}
                className="setup-join"
                style={{ animationDelay: `${700 + Math.min(i, 8) * 90}ms` }}
              >
                <button
                  type="button"
                  aria-label={`${one.name}${one.away ? ", offline" : ""}. Change its look`}
                  onClick={() => onSelect(bots.indexOf(one))}
                  className="flex flex-col items-center rounded-2xl px-1 pb-1 outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
                >
                  <span data-threads="beside" className="flex size-[72px] lg:size-[104px]">
                    <BotCoin
                      face={one.face}
                      label=""
                      size={72}
                      state={one.away ? "offline" : "ready"}
                      className="size-full"
                    />
                  </span>
                  <span
                    className={cn(
                      plate,
                      "max-w-24 truncate px-2.5 py-0.5 text-sm font-semibold lg:max-w-32",
                    )}
                  >
                    {one.name}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function Meet({
  bot,
  bots,
  faces,
  busy,
  onFace,
  onDone,
  onSkip,
}: SetupViewProps & { bot: SetupBot }) {
  const at = faces?.findIndex((one) => one.on) ?? -1
  const move = (from: number, by: number) => {
    if (!faces) return
    let next = from
    do next = (next + by + faces.length) % faces.length
    while (faces[next].taken && next !== from)
    onFace(next)
    document.querySelector<HTMLElement>(`[data-setup-face="${next}"]`)?.focus()
  }
  return (
    <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:gap-6">
      <h1 className={heading}>
        {faces ? "Make it yours" : bots.length > 1 ? "Your bots are here" : "Your bot is here"}
      </h1>
      {faces && (
        <div
          role="radiogroup"
          aria-label="Face"
          className="grid grid-cols-5 justify-items-center gap-1 xl:flex"
        >
          {faces.map((one, i) => (
            <button
              key={one.name}
              type="button"
              role="radio"
              data-setup-face={i}
              aria-checked={one.on}
              aria-label={one.taken ? `${one.name} (already used)` : one.name}
              disabled={one.taken}
              tabIndex={i === at || (at < 0 && i === faces.findIndex((f) => !f.taken)) ? 0 : -1}
              onClick={() => onFace(i)}
              onKeyDown={(event) => {
                const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
                if (!by) return
                event.preventDefault()
                move(i, by)
              }}
              className={cn(
                "flex size-[54px] shrink-0 items-center justify-center rounded-full disabled:opacity-30",
                bot && one.on && "ring-[3px] ring-foreground ring-inset",
              )}
            >
              <BotCoin face={one.face} label="" size={52} still />
            </button>
          ))}
        </div>
      )}
      <div className="flex gap-1">
        {onSkip && (
          <button type="button" className={quiet} onClick={onSkip} disabled={busy}>
            Skip
          </button>
        )}
        <button type="button" className={cn(primary, "flex-1")} onClick={onDone} disabled={busy}>
          {busy ? <Spinner className="size-[18px]" /> : null}
          Open Gots
        </button>
      </div>
    </div>
  )
}

const MARK = { lobes: 9, turn: 0.86 }

/** The app mark as a face that is awake: its eyes blink and follow the pointer like a bot's. */
function SetupMark() {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "")
  return (
    <span
      data-threads="coin"
      aria-hidden="true"
      className="setup-grow size-[min(56vw,30dvh)] lg:size-[min(26vw,40dvh)]"
    >
      <svg className="bc bc-ready size-full overflow-visible" viewBox="0 0 48 48">
        <defs>
          <linearGradient id={id} x1="9" y1="9" x2="39" y2="39" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="var(--thread-mark-from)" />
            <stop offset="0.55" stopColor="var(--thread-mark-mid)" />
            <stop offset="1" stopColor="var(--thread-mark-to)" />
          </linearGradient>
        </defs>
        <path d={outlineOf(MARK)} fill={`url(#${id})`} />
        <g className="bc-look">
          {[18.8, 29.2].map((x) => (
            <g key={x} className="bc-lid" style={{ transformOrigin: `${x}px 22.4px` }}>
              <rect x={x - 1.8} y={18.8} width={3.6} height={7.2} rx={1.8} fill="#fff" />
            </g>
          ))}
        </g>
      </svg>
    </span>
  )
}
