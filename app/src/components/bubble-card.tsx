/**
 * Settings › Dictation's Bubble card, as the Bubble board draws it: the bot's coin over its name
 * and switch, the four Android grants while it is off, one step of the setup at a time while it is
 * being turned on, and the Bot row once it runs. Presentational: the screen wires the phone and
 * this draws what it says.
 */
import {
  AppWindowIcon,
  AudioWaveformIcon,
  BatteryChargingIcon,
  CheckIcon,
  ChevronRightIcon,
  KeyboardIcon,
  MicIcon,
  type LucideIcon,
} from "lucide-react"

import { lazy, Suspense, useState, type ReactNode } from "react"

import { Banner } from "@/components/banner"
import { BotCoin } from "@/components/bot-coin"
import { ResizeToggle } from "@/components/resize-corners"
import { BottomSheet } from "@/components/sheets"
import type { BubbleFrame } from "@/lib/bubble-frame"
import {
  BUBBLE_GRANTS,
  allGranted,
  bubbleChecks,
  bubbleStep,
  stepDots,
  type BubbleGrant,
  type BubbleState,
} from "@/lib/bubble-setup"
import { readyFace, type Face } from "@/lib/face"
import { cn } from "@/lib/utils"

/** The phone's answer when Gots itself holds the keyboard's microphone key. */
const VOICE_READY = "Gots"

const GRANT_ICONS: Record<BubbleGrant, LucideIcon> = {
  microphone: MicIcon,
  overlay: AppWindowIcon,
  accessibility: KeyboardIcon,
  battery: BatteryChargingIcon,
}

/** The bot the card draws: its name and its coin. */
export interface BubbleBotView {
  name: string
  face: Face
}

export interface BubbleCardProps {
  state: BubbleState
  bot?: BubbleBotView
  /** The chosen local transcription model's title, shown on the Model row. */
  modelName?: string
  /** What tidies a local take's words: "Normal" or "Smart", shown on the Cleanup row. */
  cleanupName?: string
  /** Whether Developer's Smart Cleanup switch is on; off hides the Cleanup row. */
  smartCleanup?: boolean
  /** Reveal native model controls while setting up, without switching actual dictation on. */
  preparingAI?: boolean
  /** The grant the setup is asking for now, or null when the card is not walking the grants. */
  asking?: BubbleGrant | null
  busy?: boolean
  onToggle: (on: boolean) => void
  onLocalTranscription: (on: boolean) => void
  onPickModel?: () => void
  onPickCleanup?: () => void
  onGrant: (grant: BubbleGrant) => void
  onNotNow: () => void
  onPickBot: () => void
  /** The Bubble's size and transparency; none until the phone answers, and then no Resize. */
  frame?: BubbleFrame
  onFrame?: (frame: BubbleFrame) => void
  /** Starts with Resize open, for its story. */
  resizing?: boolean
}

/** Drawn only while Resize is open, so it loads when Resize is pressed. */
const BubbleResize = lazy(() =>
  import("@/components/bubble-resize").then((module) => ({ default: module.BubbleResize })),
)

const FALLBACK_BOT: BubbleBotView = { name: "Bubble", face: readyFace(4) }

export function BubbleCard({
  state,
  bot = FALLBACK_BOT,
  modelName = "Fluid Speech Pro",
  cleanupName = "Normal",
  smartCleanup = false,
  preparingAI = false,
  asking = null,
  busy = false,
  onToggle,
  onLocalTranscription,
  onPickModel,
  onPickCleanup,
  onGrant,
  onNotNow,
  onPickBot,
  frame,
  onFrame,
  resizing = false,
}: BubbleCardProps) {
  const [resize, setResize] = useState(resizing)
  const on = state.enabled
  const lit = on || asking !== null
  const step = asking ? bubbleStep(asking) : null
  return (
    <div className="flex flex-col gap-3">
      <div
        data-setup-anchor="ai-dictation-card"
        className="flex flex-col gap-4 rounded-3xl bg-card p-[18px] ring-1 ring-border"
      >
        <div className="flex items-center gap-3.5">
          <CardDisc>
            {state.localTranscription ? (
              <AudioWaveformIcon className="size-6" />
            ) : (
              <BotCoin
                face={bot.face}
                label={bot.name}
                state={on ? "ready" : "offline"}
                size={42}
                still
                dark
              />
            )}
          </CardDisc>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-lg font-semibold">AI Dictation</span>
            <span className="text-sm leading-[1.4] text-muted-foreground">
              Talk into any app, from the mark or your keyboard’s mic.
            </span>
          </span>
        </div>

        <div className="flex flex-col">
          <div className="flex min-h-[60px] items-center gap-3 border-t border-border">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[15px]">Bubble</span>
              <span className="text-[13px] leading-[1.4] text-muted-foreground">
                Floats over your keyboard
              </span>
            </span>
            <CardSwitch
              guideAnchor="ai-dictation-bubble"
              label="Bubble"
              checked={on}
              lit={lit}
              disabled={busy}
              onChange={() => onToggle(!on)}
            />
          </div>

          {allGranted(state) && (
            <div className="flex min-h-[60px] items-center gap-3 border-t border-border">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[15px]">On this device</span>
                <span className="text-[13px] leading-[1.4] text-muted-foreground">
                  Transcribe your recordings here.
                </span>
              </span>
              <CardSwitch
                guideAnchor="ai-dictation-toggle"
                label="On this device"
                checked={state.localTranscription}
                disabled={busy}
                onChange={() => onLocalTranscription(!state.localTranscription)}
              />
            </div>
          )}

          {step && (
            <div data-bubble-setup className="flex flex-col gap-3 border-t border-border pt-3.5">
              <div className="flex items-center gap-1.5">
                {stepDots(step.grant).map((dot) => (
                  <span
                    key={dot.number}
                    aria-hidden
                    className={cn(
                      "h-1.5 rounded-full",
                      dot.number === step.number ? "w-[18px]" : "w-1.5",
                      dot.filled ? "bg-success-ink" : "bg-border",
                    )}
                  />
                ))}
                <span className="ml-1.5 text-[13px] text-muted-foreground">
                  Step {step.number} of {BUBBLE_GRANTS.length}
                </span>
              </div>
              <span className="text-[17px] font-semibold">{step.title}</span>
              <span className="text-sm leading-[1.45] text-muted-foreground">{step.why}</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => onGrant(step.grant)}
                  disabled={busy}
                  className="h-11 rounded-full bg-success-ink px-5 text-[15px] font-semibold whitespace-nowrap text-background disabled:opacity-60"
                >
                  {step.action}
                </button>
                <button
                  type="button"
                  onClick={onNotNow}
                  disabled={busy}
                  className="h-11 rounded-full bg-muted px-4 text-[15px] font-medium whitespace-nowrap disabled:opacity-60"
                >
                  Not now
                </button>
              </div>
            </div>
          )}

          {(!on || !allGranted(state)) && !step && (
            <div className="flex flex-col border-t border-border pt-1.5">
              <span className="pt-1.5 pb-1 text-[13px] text-muted-foreground">
                Android needs {BUBBLE_GRANTS.length} permissions
              </span>
              {bubbleChecks(state).map((check) => {
                const Icon = GRANT_ICONS[check.grant]
                const allowed = check.state === "Allowed"
                return (
                  <div key={check.grant} className="flex min-h-12 items-center gap-3">
                    <span
                      aria-hidden
                      className="inline-flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-muted text-muted-foreground"
                    >
                      <Icon className="size-[18px]" />
                    </span>
                    <span className="flex-1 text-[15px]">{check.title}</span>
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-[5px] text-xs font-semibold whitespace-nowrap",
                        allowed
                          ? "bg-success/12 text-success-ink"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {check.state}
                    </span>
                  </div>
                )
              })}
            </div>
          )}

          {(on || preparingAI) && (
            <div className="flex flex-col border-t border-border">
              {(state.localTranscription || preparingAI) && (
                <>
                  <button
                    type="button"
                    data-setup-anchor="ai-dictation-model"
                    aria-label={`Model, ${modelName}. Change model`}
                    onClick={onPickModel}
                    className="flex min-h-[60px] items-center gap-3 border-0 bg-transparent p-0 text-left"
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-[15px]">Model</span>
                      <span className="text-[13px] text-muted-foreground">
                        Local model for transcription
                      </span>
                    </span>
                    <span className="text-[15px] text-muted-foreground">{modelName}</span>
                    <ChevronRightIcon aria-hidden className="size-4 text-muted-foreground" />
                  </button>
                  {smartCleanup && (
                    <button
                      type="button"
                      aria-label={`Cleanup, ${cleanupName}. Change cleanup`}
                      onClick={onPickCleanup}
                      className="flex min-h-[60px] items-center gap-3 border-t border-border bg-transparent p-0 text-left"
                    >
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="text-[15px]">Cleanup</span>
                        <span className="text-[13px] text-muted-foreground">
                          How your recordings are cleaned up
                        </span>
                      </span>
                      <span className="text-[15px] text-muted-foreground">{cleanupName}</span>
                      <ChevronRightIcon aria-hidden className="size-4 text-muted-foreground" />
                    </button>
                  )}
                </>
              )}
              {on && allGranted(state) && !state.localTranscription && !preparingAI && (
                <button
                  type="button"
                  aria-label={`Transcription Bot, ${bot.name}. Change bot`}
                  onClick={onPickBot}
                  className="flex min-h-[60px] items-center gap-3 border-0 bg-transparent p-0 text-left"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-[15px]">Transcription Bot</span>
                    <span className="text-[13px] text-muted-foreground">Hears your recordings</span>
                  </span>
                  <span className="text-[15px] text-muted-foreground">{bot.name}</span>
                  <ChevronRightIcon aria-hidden className="size-4 text-muted-foreground" />
                </button>
              )}
              {frame && (
                <div
                  role="group"
                  aria-label="Bubble size"
                  className="flex flex-col gap-2 border-t border-border pb-1"
                >
                  <ResizeToggle open={resize} onOpen={setResize} />
                  {resize && (
                    <Suspense fallback={null}>
                      <BubbleResize
                        frame={frame}
                        onFrame={(next) => onFrame?.(next)}
                        bot={bot}
                        local={state.localTranscription}
                      />
                    </Suspense>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {on && (
        <CardNote>
          Works with Gots closed. To turn it off, drag it to the bottom or use the notification.
        </CardNote>
      )}
    </div>
  )
}

/** The line under a dictation card that says when it works, centred below the card. */
export function CardNote({ children }: { children: ReactNode }) {
  return (
    <p className="px-6 text-center text-[13px] leading-[1.45] text-muted-foreground">{children}</p>
  )
}

/** The dark disc that heads a dictation card, dark in both themes as the phone's is. */
export function CardDisc({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden
      className="inline-flex size-14 shrink-0 items-center justify-center rounded-full bg-disc text-disc-foreground"
    >
      {children}
    </span>
  )
}

/**
 * A dictation card's switch, drawn as the phone's. Its hit box reaches 44px tall around the 32px
 * track. `lit` greens the track while a setup is under way, before the switch is on.
 */
export function CardSwitch({
  guideAnchor,
  label,
  checked,
  lit = checked,
  disabled,
  onChange,
}: {
  guideAnchor?: string
  label: string
  checked: boolean
  lit?: boolean
  disabled?: boolean
  onChange: () => void
}) {
  return (
    <button
      type="button"
      role="switch"
      data-setup-anchor={guideAnchor}
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={cn(
        "relative h-8 w-[52px] shrink-0 rounded-full border-0 p-0 transition-colors after:absolute after:-inset-1.5 disabled:opacity-60",
        lit ? "bg-success-ink" : "bg-border",
      )}
    >
      <span
        aria-hidden
        className="absolute top-1 size-6 rounded-full bg-thumb shadow-sm transition-[left] duration-150 motion-reduce:transition-none"
        style={{ left: lit ? 24 : 4 }}
      />
    </button>
  )
}

/**
 * The warning above the card while the phone's keyboard is not Gots Voice Typing (ADR 0352): the
 * benefit first, one button that opens the phone's keyboard list, and nothing at all once the phone
 * answers Gots. A notice, never a row inside the card.
 */
export function VoiceInputWarning({ voice, onOpen }: { voice?: string; onOpen?: () => void }) {
  if (!voice || voice === VOICE_READY) return null
  return (
    <Banner
      tone="warning"
      actionKind="button"
      action={
        <button
          type="button"
          aria-label="Set up Gots Voice Typing as your keyboard"
          data-sound="select"
          onClick={onOpen}
          className="h-9 rounded-full bg-warning/15 px-3.5 text-[13px] font-semibold whitespace-nowrap text-warning-ink"
        >
          Set up
        </button>
      }
    >
      Set Gots Voice Typing as your keyboard to dictate in any app.
    </Banner>
  )
}

/** What the Transcription Bot sheet draws for one bot: its coin, name and what hears it. */
export interface BubblePickBot extends BubbleBotView {
  id: string
  speech: string
}

/** One host's bots, as the sheet lists them under the host's name. */
export interface BubblePickHost {
  name: string
  bots: BubblePickBot[]
}

export function BotBubbleSheet({
  hosts,
  chosenId,
  onPick,
  onClose,
}: {
  hosts: BubblePickHost[]
  chosenId?: string
  onPick: (bot: BubblePickBot) => void
  onClose: () => void
}) {
  return (
    <BottomSheet label="Transcription Bot" onClose={onClose}>
      <p className="px-1 text-lg font-semibold">Transcription Bot</p>
      <p className="px-1 pt-0.5 pb-2 text-sm text-muted-foreground">
        This phone only. Switching chats won’t change it.
      </p>
      {hosts.map((host) => (
        <div key={host.name} className="flex flex-col">
          <span className="px-1 pt-2.5 pb-0.5 text-xs font-semibold text-muted-foreground">
            {host.name}
          </span>
          {host.bots.map((bot) => {
            const chosen = bot.id === chosenId
            return (
              <button
                key={bot.id}
                type="button"
                aria-pressed={chosen}
                data-sound="select"
                onClick={() => onPick(bot)}
                className={cn(
                  "flex min-h-[60px] items-center gap-3 rounded-[14px] px-2.5 text-left",
                  chosen ? "bg-success/10" : "hover:bg-accent",
                )}
              >
                <BotCoin face={bot.face} label={bot.name} state="ready" size={36} still />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[15px] font-medium">{bot.name}</span>
                  <span className="text-[13px] text-muted-foreground">{bot.speech}</span>
                </span>
                {chosen && <CheckIcon aria-label="Chosen" className="size-5 text-success-ink" />}
              </button>
            )
          })}
        </div>
      ))}
    </BottomSheet>
  )
}
