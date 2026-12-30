/**
 * Settings › Dictation's Hold to dictate card, the Mac app's counterpart of the phone's Bubble card:
 * a key held in any app records a take, an overlay shows it at the bottom of the screen, and the words
 * are pasted where the person was typing. Local Transcription chooses who hears it, as on the phone:
 * on, the Mac's own model (the Model and Cleanup rows); off, a bot's host (the Bot row). Then the Key
 * row, the two overlay looks as pictures with Resize under them, and what macOS still has to allow; the line on when it
 * works sits under the card. Presentational: the screen wires the shell and this draws what
 * it says.
 */
import { AudioWaveformIcon, ChevronRightIcon, ClipboardPasteIcon, KeyboardIcon } from "lucide-react"
import { lazy, Suspense, useEffect, useState } from "react"

import { BottomSheet } from "@/components/sheets"
import { PickerCard } from "@/components/appearance-settings"
import { CardDisc, CardNote, CardSwitch } from "@/components/bubble-card"
import { ResizeToggle } from "@/components/resize-corners"
import {
  HOLD_LOOKS,
  type HoldLook,
  type HoldPermission,
  type HoldPermissions,
  type HoldSettings,
} from "@/lib/desktop-dictation"
import {
  RECORDING,
  keyName,
  orderKeys,
  record,
  shortcutName,
  shortcutProblem,
} from "@/lib/hold-shortcut"
import type { HoldFrame, HoldFrames } from "@/lib/hold-frame"
import { cn } from "@/lib/utils"

/** It draws the overlay itself, the Dune canvas included, so it loads when Resize is pressed. */
const HoldResize = lazy(() =>
  import("@/components/hold-resize").then((module) => ({ default: module.HoldResize })),
)

const PERMISSIONS: { id: HoldPermission; title: string; icon: typeof KeyboardIcon }[] = [
  // Accessibility first: it takes effect at once and hears the key too, so the second row goes.
  { id: "accessibility", title: "Paste where you type", icon: ClipboardPasteIcon },
  { id: "inputMonitoring", title: "Hear the key in other apps", icon: KeyboardIcon },
]

export interface HoldCardProps {
  settings: HoldSettings
  permissions?: HoldPermissions
  /**
   * Why this Mac can't run a local model, where it can't: the card offers no Local Transcription
   * switch and a bot's host hears every take.
   */
  problem?: string
  /** Settings' Local Transcription switch, as `holdLocal` reads it. */
  localTranscription?: boolean
  /** The bot whose host hears a take when Local Transcription is off. */
  botName?: string
  modelName?: string
  cleanupName?: string
  /** Whether Developer's Smart Cleanup switch is on; off hides the Cleanup row. */
  smartCleanup?: boolean
  preparingAI?: boolean
  busy?: boolean
  onToggle: (on: boolean) => void
  onAllow: (which: HoldPermission) => void
  /**
   * The permissions Allow was pressed for this visit. Input Monitoring still missing after that
   * offers Restart, since macOS hands that grant only to a new launch; Accessibility is read live.
   */
  asked?: readonly HoldPermission[]
  onRestart?: () => void
  onPickKey: () => void
  onLook: (look: HoldLook) => void
  /** Each look's size and transparency; none until the shell answers, and then no Resize. */
  frames?: HoldFrames
  onFrame?: (look: HoldLook, frame: HoldFrame) => void
  /** Starts with Resize open, for its story. */
  resizing?: boolean
  onPickModel: () => void
  onPickCleanup: () => void
  onLocalTranscription?: (on: boolean) => void
  onPickBot?: () => void
}

function Row({
  title,
  sub,
  value,
  label,
  first,
  anchor,
  onClick,
}: {
  title: string
  sub: string
  value: string
  label: string
  first?: boolean
  anchor?: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-label={label}
      data-setup-anchor={anchor}
      onClick={onClick}
      className={cn(
        "flex min-h-[60px] items-center gap-3 bg-transparent p-0 text-left",
        first ? "border-0" : "border-t border-border",
      )}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[15px]">{title}</span>
        <span className="text-[13px] text-muted-foreground">{sub}</span>
      </span>
      <span className="text-[15px] text-muted-foreground">{value}</span>
      <ChevronRightIcon aria-hidden className="size-4 text-muted-foreground" />
    </button>
  )
}

export function HoldCard({
  settings,
  permissions,
  problem,
  localTranscription = true,
  botName = "Not selected",
  modelName = "Not selected",
  cleanupName = "Normal",
  smartCleanup = false,
  preparingAI = false,
  busy = false,
  onToggle,
  onAllow,
  asked = [],
  onRestart,
  onPickKey,
  onLook,
  frames,
  onFrame,
  resizing = false,
  onPickModel,
  onPickCleanup,
  onLocalTranscription,
  onPickBot,
}: HoldCardProps) {
  const [resize, setResize] = useState(resizing)
  const on = settings.enabled
  const local = localTranscription && !problem
  const missing = PERMISSIONS.filter((one) => permissions && !permissions[one.id])
  return (
    <div className="flex flex-col gap-3">
      <div
        data-setup-anchor="ai-dictation-card"
        className="flex flex-col gap-4 rounded-3xl bg-card p-[18px] ring-1 ring-border"
      >
        <div className="flex items-center gap-3.5">
          <CardDisc>
            <AudioWaveformIcon className="size-6" />
          </CardDisc>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-lg font-semibold">Hold to dictate</span>
            <span className="text-sm leading-[1.4] text-muted-foreground">
              Hold or tap a key and talk into any app.
            </span>
          </span>
          <CardSwitch
            label="Hold to dictate"
            checked={on}
            disabled={busy}
            onChange={() => onToggle(!on)}
          />
        </div>

        <div className="flex flex-col border-t border-border">
          {!problem && (
            <div className="flex min-h-[60px] items-center gap-3">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[15px]">On this device</span>
                <span className="text-[13px] leading-[1.4] text-muted-foreground">
                  Transcribe your recordings here.
                </span>
              </span>
              <CardSwitch
                guideAnchor="ai-dictation-toggle"
                label="On this device"
                checked={local}
                disabled={busy}
                onChange={() => onLocalTranscription?.(!local)}
              />
            </div>
          )}
          {(local || preparingAI) && !problem ? (
            <Row
              anchor="ai-dictation-model"
              title="Model"
              sub="Local model for transcription"
              value={modelName}
              label={`Model, ${modelName}. Change model`}
              onClick={onPickModel}
            />
          ) : (
            <Row
              first={Boolean(problem)}
              title="Transcription Bot"
              sub="Hears your recordings"
              value={botName}
              label={`Transcription Bot, ${botName}. Change bot`}
              onClick={() => onPickBot?.()}
            />
          )}
          {(local || preparingAI) && !problem && smartCleanup && (
            <Row
              title="Cleanup"
              sub="How your recordings are cleaned up"
              value={cleanupName}
              label={`Cleanup, ${cleanupName}. Change cleanup`}
              onClick={onPickCleanup}
            />
          )}
          {on && (
            <Row
              title="Key"
              sub="Hold it to talk"
              value={shortcutName(settings.key)}
              label={`Key, ${shortcutName(settings.key)}. Change key`}
              onClick={onPickKey}
            />
          )}
          {on && (
            <div
              role="group"
              aria-label="Overlay"
              className="flex flex-col gap-2 border-t border-border pt-3 pb-4"
            >
              <span className="text-[15px]">Overlay</span>
              <div className="grid grid-cols-2 gap-3">
                {HOLD_LOOKS.map((look) => (
                  <PickerCard
                    key={look.id}
                    label={look.title}
                    pressed={settings.look === look.id}
                    onPress={() => onLook(look.id)}
                  >
                    <LookPreview look={look.id} />
                  </PickerCard>
                ))}
              </div>
              {frames && <ResizeToggle open={resize} onOpen={setResize} />}
              {frames && resize && (
                <Suspense fallback={null}>
                  <HoldResize
                    key={settings.look}
                    look={settings.look}
                    frame={frames[settings.look]}
                    onFrame={(frame) => onFrame?.(settings.look, frame)}
                  />
                </Suspense>
              )}
            </div>
          )}
          {on &&
            missing.map((one) => {
              const Icon = one.icon
              const restart =
                Boolean(onRestart) && one.id === "inputMonitoring" && asked.includes(one.id)
              return (
                <div
                  key={one.id}
                  className="flex min-h-[60px] items-center gap-3 border-t border-border"
                >
                  <span
                    aria-hidden
                    className="inline-flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-muted text-muted-foreground"
                  >
                    <Icon className="size-[18px]" />
                  </span>
                  <span className="flex-1 text-[15px]">{one.title}</span>
                  <button
                    type="button"
                    onClick={() => (restart ? onRestart?.() : onAllow(one.id))}
                    className="h-11 rounded-full bg-success-ink px-4 text-sm font-semibold whitespace-nowrap text-background"
                  >
                    {restart ? "Restart" : "Allow"}
                  </button>
                </div>
              )
            })}
        </div>
      </div>
      {on && <CardNote>Works while Gots is open, even with its window closed.</CardNote>}
    </div>
  )
}

/**
 * Each look in miniature. Dune fills the tile as the card fills the overlay: two lines of words,
 * room, then the mound at the foot. Compact is the pill alone, drawn larger in the middle, so the two
 * read as the size they are beside one another.
 */
function LookPreview({ look }: { look: HoldLook }) {
  if (look === "dune")
    return (
      <span aria-hidden className="flex h-full w-full flex-col justify-between bg-card px-3 pt-3">
        <span className="flex flex-col gap-1.5">
          <span className="h-1.5 w-4/5 rounded-full bg-foreground/70" />
          <span className="h-1.5 w-1/2 rounded-full bg-foreground/70" />
        </span>
        <span className="flex items-end justify-center gap-[2px]">
          {[2, 4, 7, 10, 14, 17, 19, 20, 19, 17, 14, 10, 7, 4, 2].map((height, index) => (
            <span
              key={index}
              className="w-[3px] rounded-t-full bg-muted-foreground/60"
              style={{ height }}
            />
          ))}
        </span>
      </span>
    )
  return (
    <span aria-hidden className="flex h-full w-full items-center justify-center bg-muted">
      <span className="flex h-9 w-[78%] items-center justify-center gap-[3px] rounded-full bg-card px-3 shadow-sm ring-1 ring-border">
        {[5, 10, 16, 8, 14, 6, 12, 18, 9, 5].map((height, index) => (
          <span key={index} className="w-[3px] rounded-full bg-foreground" style={{ height }} />
        ))}
      </span>
    </span>
  )
}

/**
 * The Key sheet: no list, a box that listens. Every key pressed while any is held joins the
 * shortcut; letting go of the last one saves it, or says why it can't be held. `onRecording` pauses
 * the saved shortcut meanwhile, so pressing it to replace it doesn't open the overlay.
 */
export function HoldKeyRecorder({
  chosen,
  onPick,
  onClose,
  onRecording,
  start,
}: {
  chosen: string[]
  onPick: (keys: string[]) => void
  onClose: () => void
  onRecording?: (on: boolean) => void
  /** The keys a story starts the box holding. */
  start?: string[]
}) {
  const [state, setState] = useState(() => (start ? { held: start, keys: start } : RECORDING))
  const problem = state.done ? shortcutProblem(state.done) : undefined

  useEffect(() => {
    onRecording?.(true)
    return () => onRecording?.(false)
  }, [onRecording])

  useEffect(() => {
    if (state.done && !problem) onPick(state.done)
  }, [state.done, problem, onPick])

  useEffect(() => {
    const on = (kind: "down" | "up") => (event: KeyboardEvent) => {
      if (event.repeat) return void event.preventDefault()
      // Escape alone closes, as a sheet's Escape does; with a modifier it is a key like any other.
      if (
        kind === "down" &&
        event.code === "Escape" &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey
      )
        return
      event.preventDefault()
      event.stopPropagation()
      setState((now) => record(now, kind, event.code))
    }
    const down = on("down")
    const up = on("up")
    // A key let go while the window is away never sends its up; start again rather than wait.
    const reset = () => setState(RECORDING)
    window.addEventListener("keydown", down, true)
    window.addEventListener("keyup", up, true)
    window.addEventListener("blur", reset)
    return () => {
      window.removeEventListener("keydown", down, true)
      window.removeEventListener("keyup", up, true)
      window.removeEventListener("blur", reset)
    }
  }, [])

  const showing = state.held.length ? state.keys : (state.done ?? chosen)
  return (
    <BottomSheet label="Key" onClose={onClose}>
      <p className="px-1 pb-2 text-lg font-semibold">Key</p>
      <div
        data-slot="hold-key-recorder"
        aria-live="polite"
        className={cn(
          "flex min-h-[120px] flex-col items-center justify-center gap-3 rounded-[20px] border-2 border-dashed px-4 py-5",
          state.held.length ? "border-foreground" : "border-border",
        )}
      >
        <span className="flex flex-wrap items-center justify-center gap-1.5">
          {orderKeys(showing).map((code) => (
            <kbd
              key={code}
              className="inline-flex h-10 min-w-10 items-center justify-center rounded-[10px] bg-muted px-3 font-sans text-[17px] font-medium shadow-[inset_0_-2px_0_var(--border)]"
            >
              {keyName(code)}
            </kbd>
          ))}
        </span>
        <span className="text-center text-sm text-muted-foreground">
          {problem ?? "Press the keys you want to hold"}
        </span>
      </div>
    </BottomSheet>
  )
}
