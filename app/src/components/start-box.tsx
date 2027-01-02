/**
 * The box every place starts from: the chat composer's own look and size, with a row of choices
 * above it for what you are starting. A place with one way in draws no row. The picked choice and
 * the typed words belong to the place; the row's keyboard, the saved choice per bot and place, the
 * files chip, and the target chip above the box live here.
 */
import {
  ArrowUpIcon,
  ChevronDownIcon,
  FileIcon,
  MicIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react"
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react"

import { type Draft, useDraftWords } from "@/lib/draft"
import { keyboardClick } from "@/lib/keyboard-click"
import { cn } from "@/lib/utils"
import { ComposerBox, PromptForm, type FieldMark } from "./composer"
import type { DictationField } from "@/chat-next/composer-dictation"
import {
  CompactComposerLauncher,
  type CompactComposerPlus,
  type PlaceLauncher,
} from "./compact-composer-launcher"

export type { PlaceLauncher }
import { Layer, Presence } from "./presence"

/** How a picked choice looks: the bot's hub colour, the red of Record, or a kind's own pair. */
export type StartTone = "hub" | "red" | { soft: string; text: string }

export interface StartChoice {
  id: string
  label: string
  icon: LucideIcon
  tone?: StartTone
  /** Shown faded, and pressing it says why: a host that can't transcribe audio. */
  off?: boolean
  /** This choice has a second step: its target chip joins the row once it is picked. */
  target?: boolean
}

export interface StartFile {
  name: string
  onRemove: () => void
}

/** A chip on top of the box: the project a code session works in, or the meeting to ask about. */
export function StartTarget({
  icon: Icon,
  name,
  label,
  onClick,
  buttonRef,
}: {
  icon: LucideIcon
  name: string
  /** The accessible name, such as `Project: Gots`. */
  label?: string
  onClick?: () => void
  /** The button itself, for an anchored menu that opens from it. */
  buttonRef?: RefObject<HTMLButtonElement | null>
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={label ?? name}
      onClick={onClick}
      // 44px to a finger, drawn 36px tall like the choices beside it.
      className="group/target inline-flex h-11 max-w-[150px] shrink-0 items-center rounded-full"
    >
      <span className="inline-flex h-9 min-w-0 items-center gap-1 rounded-full bg-background px-2.5 text-[13px] font-semibold whitespace-nowrap ring-1 ring-border ring-inset group-hover/target:bg-accent">
        <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate">{name}</span>
        <ChevronDownIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      </span>
    </button>
  )
}

/** Remember the last choice for one place and bot: `gots:start:<bot>:<place>`. */
// oxlint-disable-next-line react/only-export-components
export function useStartChoice(
  botId: string,
  place: string,
  choices: StartChoice[],
  fallback?: string,
): [string, (id: string) => void] {
  const key = `gots:start:${botId}:${place}`
  const read = (): string | undefined => {
    try {
      return globalThis.localStorage?.getItem(key) ?? undefined
    } catch {
      return undefined
    }
  }
  const first =
    (fallback && choices.some((c) => c.id === fallback) ? fallback : choices[0]?.id) ?? ""
  // What the device kept. Null until the reader picks here, so a choice that appears once the
  // host answers (Ask, Code session) becomes the default ahead of the ones already drawn.
  const [kept, setKept] = useState<{ key: string; value: string | null }>(() => ({
    key,
    value: read() ?? null,
  }))
  const keptValue = kept.key === key ? kept.value : (read() ?? null)
  const active = keptValue && choices.some((c) => c.id === keptValue) ? keptValue : first
  const pick = (next: string) => {
    setKept({ key, value: next })
    try {
      globalThis.localStorage?.setItem(key, next)
    } catch {
      // The choice simply isn't kept on this device.
    }
  }
  return [active, pick]
}

function toneClasses(tone?: StartTone) {
  if (!tone || tone === "hub") return { wash: "bg-(--hub-soft)", text: "text-(--hub-fg)" }
  if (tone === "red") return { wash: "bg-destructive/12", text: "text-destructive-ink" }
  return { wash: tone.soft, text: tone.text }
}

export interface StartBoxProps {
  /** What can be started here. The row draws only when there are two or more. */
  choices?: StartChoice[]
  /** The picked choice's id. */
  value: string
  onChoice?: (id: string) => void
  /** Fades the row and takes no presses, such as a host that can't research yet. */
  choicesOff?: boolean
  /** A line under the row, such as why a place can't start. */
  note?: ReactNode
  /** Files staged between the row and the box, each with a remove control. */
  files?: StartFile[]
  /** The chip in the row beside the picked choice, drawn with `StartBox.Target`. */
  target?: ReactNode
  /**
   * Shows the picked choice's target while the row still shows every choice, as Meetings does
   * with its default Record and No project. Other places reveal the target only on the second step.
   */
  targetAlways?: boolean
  /** The words in the box. */
  text: string
  /** The words as typed, with the caret the edit left. */
  onText?: (value: string, caret?: number) => void
  /** The caret or selection moved without an edit. */
  onCaret?: (start: number, end: number) => void
  /** A key in the words field before the box acts on it: the menu's arrows, Tab, Enter and Escape. */
  onFieldKey?: (event: ReactKeyboardEvent<HTMLTextAreaElement>) => void
  onSend?: () => void
  onEscape?: (typed: boolean) => void
  /** The visible placeholder. */
  placeholder: string
  /** The input's accessible name; defaults to the placeholder. */
  label?: string
  before?: ReactNode
  /** Only on the Spotlight board, whose actual onActivate opens the existing editor. */
  launcherPlus?: CompactComposerPlus
  /** Affirmatively ready selected STT route, never inferred from !micOff. */
  launcherMic?: boolean
  /**
   * A place's main screen on a phone: the box rests as one 52 px row holding the same leading and
   * end controls as the full box, and its field opens the place's start page, where the choices,
   * target and files show. Nothing is sent from the row.
   */
  launcher?: PlaceLauncher
  /** The mic, where this place can hear you: starts a new thread with the mic on. */
  onTalk?: () => void
  /** The mic under a finger or pointer: a tap starts a take, a hold talks until you let go. */
  onTalkPress?: (event: PointerEvent<HTMLButtonElement>) => void
  /** The host can't hear you yet: the mic is greyed, and pressing it says why. */
  micOff?: boolean
  /** Takes the form's place inside the box while you talk: the voice bar or local Dune panel. */
  voice?: ReactNode
  /** Keeps the words field while a take runs on words already there, tinting those old words. */
  voiceField?: DictationField
  /** What sits on the box's top edge, above the box: a note this place has for you. */
  edge?: ReactNode
  /** The end button, told whether there are words. */
  after?: (typed: boolean) => ReactNode
  /** Replaces the box itself while recording. */
  children?: ReactNode
  /** Sendable with no words: files are staged. */
  ready?: boolean
  /** The `/skill` and `@reference` ranges to accent in the words. */
  marks?: FieldMark[]
  /** The `/` or `@` menu, opened over the box rather than pushing the page up. */
  menu?: ReactNode
  /** The words field, for a caller that reads the caret or puts it back after a take. */
  fieldRef?: RefObject<HTMLTextAreaElement | null>
  /** Files a paste carried into the field; text pastes never call it. */
  onPasteFiles?: (files: File[]) => void
  /** Opens the full start when the reader clicks or focuses the box. */
  onActivate?: () => void
  /** Puts the cursor in the words field when the box appears. */
  autoFocus?: boolean
  className?: string
}

function StartBoxBase({
  choices = [],
  value,
  onChoice,
  choicesOff,
  note,
  files,
  target,
  targetAlways,
  text,
  onText,
  onCaret,
  onFieldKey,
  onSend,
  onEscape,
  placeholder,
  label,
  before,
  launcherPlus,
  launcherMic,
  launcher,
  after,
  onTalk,
  onTalkPress,
  micOff,
  voice,
  voiceField,
  edge,
  children,
  ready,
  marks,
  menu,
  fieldRef,
  onPasteFiles,
  onActivate,
  autoFocus,
  className,
}: StartBoxProps) {
  const row = useRef<HTMLDivElement>(null)
  const chips = useRef<(HTMLButtonElement | null)[]>([])
  const activated = useRef(false)
  useEffect(() => {
    if (!onActivate) activated.current = false
  }, [onActivate])
  const activate = () => {
    if (!onActivate || activated.current) return
    activated.current = true
    onActivate()
  }
  const activateClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!onActivate) return
    const hit = event.target as HTMLElement | null
    if (
      hit?.closest(
        "button, a, input, select, [role='button'], [role='option'], [role='radio'], [role='tab'], [role='menuitem'], [role='dialog'], [role='menu'], [role='listbox']",
      )
    )
      return
    const field = fieldRef?.current
    if (field && document.activeElement !== field) {
      field.focus()
      return
    }
    activate()
  }
  const [more, setMore] = useState(false)
  // A targeted choice already picked opens on its second step, so its target never goes unseen
  // when the box mounts on it (a story's start). A place that always shows targets keeps its row.
  const [drilled, setDrilled] = useState(
    () => !targetAlways && Boolean(choices.find((c) => c.id === value)?.target),
  )
  const targetOnly = choices.length < 2 && Boolean(target)
  const shown = choices.length >= 2 || targetOnly
  const at = choices.findIndex((c) => c.id === value)
  const active = choices.find((c) => c.id === value)
  const hasTargets = choices.some((c) => c.target)
  const open = drilled && Boolean(active?.target)
  const targetShown =
    Boolean(target) && (targetOnly || open || (Boolean(targetAlways) && Boolean(active?.target)))
  const measure = () => {
    const el = row.current
    if (!el) return
    setMore(el.scrollWidth - el.clientWidth - el.scrollLeft > 1)
  }
  useEffect(() => {
    measure()
    const el = row.current
    if (!el) return
    el.addEventListener("scroll", measure, { passive: true })
    const watch = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure)
    watch?.observe(el)
    return () => {
      el.removeEventListener("scroll", measure)
      watch?.disconnect()
    }
  }, [choices.length, drilled, active?.target, targetShown])
  const pick = (next: number) => {
    const choice = choices[next]
    if (!choice || choicesOff) return
    control(choice)
    chips.current[next]?.focus()
  }
  /** One step or two: a choice with a target drills the row in, and picking it again backs out. */
  const control = (choice: StartChoice) => {
    if (choicesOff) return
    if (!hasTargets) {
      onChoice?.(choice.id)
      return
    }
    if (open) {
      if (choice.id !== value) return
      onChoice?.(choices[0]?.id ?? choice.id)
      setDrilled(false)
      return
    }
    if (choice.id === value) {
      if (choice.target) setDrilled(true)
      return
    }
    onChoice?.(choice.id)
    if (choice.target) setDrilled(true)
  }
  const key = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!shown || choicesOff || open) return
    const from = at < 0 ? 0 : at
    const to =
      e.key === "ArrowRight"
        ? (from + 1) % choices.length
        : e.key === "ArrowLeft"
          ? (from - 1 + choices.length) % choices.length
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? choices.length - 1
              : -1
    if (to < 0) return
    e.preventDefault()
    pick(to)
  }
  const launching = launcherPlus !== undefined || launcher !== undefined
  const controls = (typed: boolean) => (
    <>
      {onTalk && (
        <button
          type="button"
          aria-label={micOff ? "Talk, not available yet" : "Talk"}
          aria-disabled={micOff || undefined}
          onPointerDown={onTalkPress}
          onClick={(event) => {
            // A pointer's press already started the take; a key's click has no pointer.
            if (!onTalkPress || keyboardClick(event)) onTalk()
          }}
          onContextMenu={(event) => event.preventDefault()}
          className={cn(
            "inline-flex size-11 shrink-0 touch-none items-center justify-center rounded-full select-none",
            micOff ? "text-muted-foreground opacity-50" : "text-muted-foreground hover:bg-accent",
          )}
        >
          <MicIcon className="size-5" />
        </button>
      )}
      {after?.(typed)}
    </>
  )
  return (
    <div
      data-start-box
      className={cn("relative flex flex-col gap-2 px-4", className)}
      onClick={onActivate ? activateClick : undefined}
    >
      {shown && !launching && (
        <div data-start-row className="relative -mx-1">
          <div
            ref={row}
            role={targetOnly ? undefined : "radiogroup"}
            aria-label={targetOnly ? undefined : "What to start"}
            aria-disabled={choicesOff || undefined}
            onKeyDown={key}
            className={cn(
              "flex [scrollbar-width:none] items-center overflow-x-auto px-0.5 [&::-webkit-scrollbar]:hidden",
              choicesOff && "opacity-50",
              // The row fades itself out where it goes on, since the page shows through behind it.
              more && "[mask-image:linear-gradient(to_left,transparent,black_40px)]",
            )}
          >
            {!targetOnly &&
              choices.map((c, i) => {
                const on = c.id === value
                const Icon = c.icon
                const hidden = open && !on
                const tone = toneClasses(c.tone)
                return (
                  <span
                    key={c.id}
                    data-in={!hidden ? "" : undefined}
                    className={cn(
                      "start-choice inline-flex shrink-0 items-center overflow-hidden",
                      hidden
                        ? "pointer-events-none max-w-0 -translate-x-2 pr-0 opacity-0"
                        : "max-w-[220px] translate-x-0 pr-1 opacity-100",
                    )}
                  >
                    <button
                      ref={(el) => {
                        chips.current[i] = el
                      }}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      aria-hidden={hidden || undefined}
                      aria-disabled={choicesOff || c.off || undefined}
                      tabIndex={hidden ? -1 : on ? 0 : -1}
                      onClick={() => {
                        if (!hidden) control(c)
                      }}
                      className="inline-flex h-11 shrink-0 items-center rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <span
                        className={cn(
                          "relative inline-flex h-9 items-center gap-1.5 rounded-full bg-background px-2.5 text-[13px] font-semibold whitespace-nowrap",
                          on ? tone.text : "text-muted-foreground ring-1 ring-border ring-inset",
                          c.off && "opacity-50",
                        )}
                      >
                        {on && (
                          <span
                            aria-hidden
                            className={cn("absolute inset-0 rounded-full", tone.wash)}
                          />
                        )}
                        <Icon aria-hidden className="relative size-[15px]" />
                        <span className="relative">{c.label}</span>
                      </span>
                    </button>
                  </span>
                )
              })}
            {target && (
              <span
                aria-hidden={!targetShown || undefined}
                data-in={targetShown ? "" : undefined}
                className={cn(
                  "start-choice inline-flex shrink-0 items-center overflow-hidden",
                  targetShown
                    ? "max-w-[320px] translate-x-0 gap-1.5 pr-1 opacity-100"
                    : "pointer-events-none invisible max-w-0 -translate-x-2 pr-0 opacity-0",
                )}
              >
                {target}
              </span>
            )}
          </div>
        </div>
      )}
      {note && !launching && (
        <p className="px-1 text-[13px] leading-snug text-muted-foreground">{note}</p>
      )}
      {edge}
      <ComposerBox
        className="relative"
        files={
          !launching && files && files.length > 0 ? (
            <ul aria-label="Files in your message" className="flex flex-wrap gap-1.5">
              {files.map((f, i) => (
                <li
                  key={`${f.name}-${i}`}
                  className="inline-flex h-9 max-w-[220px] items-center gap-1.5 rounded-full bg-background pr-1 pl-3 text-xs font-medium shadow-sm"
                >
                  <FileIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 truncate">{f.name}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${f.name}`}
                    data-sound="delete"
                    onClick={f.onRemove}
                    className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground before:absolute before:-inset-2 before:content-[''] hover:bg-accent hover:text-foreground"
                  >
                    <XIcon aria-hidden className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          ) : undefined
        }
      >
        <Presence>
          {menu && (
            <Layer className="absolute inset-x-0 bottom-full z-20 mb-2" data-slot="composer-menu">
              <div className="m-card origin-bottom">{menu}</div>
            </Layer>
          )}
        </Presence>
        {children ??
          (voice && !voiceField?.keep ? (
            voice
          ) : launcher ? (
            <div data-place-launcher="" className="contents">
              <CompactComposerLauncher
                text={text}
                placeholder={
                  files?.length && !text
                    ? `${files.length} file${files.length === 1 ? "" : "s"} attached`
                    : placeholder
                }
                fieldLabel={launcher.label}
                files={files?.length}
                ready={ready}
                lead={before}
                trail={controls(Boolean(text.trim()) || Boolean(ready))}
                onOpen={() => launcher.onOpen("focus")}
                onIntent={launcher.onOpen}
                opener={launcher.opener}
              />
            </div>
          ) : launcherPlus ? (
            <CompactComposerLauncher
              text={text}
              placeholder={
                files?.length && !text
                  ? `${files.length} file${files.length === 1 ? "" : "s"} attached`
                  : placeholder
              }
              fieldLabel={label ?? placeholder}
              files={files?.length}
              ready={ready}
              plus={launcherPlus}
              onOpen={activate}
              onTalk={launcherMic ? onTalk : undefined}
              activatingField={{
                ref: fieldRef,
                onText,
                onCaret,
                onKey: onFieldKey,
                onPasteFiles,
                onEscape,
                autoFocus,
              }}
            />
          ) : (
            <PromptForm
              multiline
              fieldRef={fieldRef}
              value={text}
              onChange={onText}
              onCaret={onCaret}
              onFieldKey={onFieldKey}
              onSend={onSend}
              onEscape={onEscape}
              onFieldFocus={onActivate ? activate : undefined}
              noKeyboard={Boolean(onActivate)}
              onPasteFiles={onPasteFiles}
              autoFocus={autoFocus}
              ready={ready}
              marks={marks}
              voiceBar={voice && voiceField?.keep ? voice : undefined}
              oldWords={voiceField?.keep ? voiceField.old : undefined}
              readOnly={Boolean(voice && voiceField?.keep)}
              label={placeholder}
              ariaLabel={label}
              before={
                before ? (
                  <span data-start-lead="" className="contents">
                    {before}
                  </span>
                ) : undefined
              }
              after={(typed) => (
                <span data-start-end="" className="contents">
                  {controls(typed)}
                </span>
              )}
            />
          ))}
      </ComposerBox>
    </div>
  )
}

// oxlint-disable-next-line react/only-export-components
export const StartBox = Object.assign(StartBoxBase, { Target: StartTarget })

/** The round send arrow of a box that starts from words alone: muted until ready, hub once ready. */
export function StartSend({ label = "Send", typed = true }: { label?: string; typed?: boolean }) {
  return (
    <button
      type="submit"
      data-sound="none"
      aria-label={label}
      disabled={!typed}
      className={cn(
        "inline-flex size-11 shrink-0 items-center justify-center rounded-full",
        typed ? "bg-(--hub) text-primary-foreground" : "bg-muted-foreground/25 text-background",
      )}
    >
      <ArrowUpIcon className="size-5" />
    </button>
  )
}

/** The send button's colours for a worded end control: Start, Ask, Save. */
export function StartButton({
  children,
  tone = "hub",
  disabled,
  off,
  round,
  onClick,
  type = "button",
  label,
  now,
}: {
  children: ReactNode
  tone?: "hub" | "foreground" | "destructive"
  disabled?: boolean
  /** Shown faded and presses still tell why, as a recording a host can't transcribe does. */
  off?: boolean
  /** A 44 px circle, for an action drawn as an icon alone. */
  round?: boolean
  onClick?: () => void
  type?: "button" | "submit"
  label?: string
  /** Acts on the resting row's own tap too, since what it opens (a file picker) needs the tap. */
  now?: boolean
}) {
  return (
    <button
      type={type}
      data-launch-now={now ? "" : undefined}
      // The form plays its own send, and a recording its own start.
      data-sound={type === "submit" || (tone === "destructive" && !off) ? "none" : undefined}
      aria-label={label}
      aria-disabled={off || undefined}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex shrink-0 items-center justify-center text-sm font-semibold whitespace-nowrap",
        round ? "size-11 rounded-full" : "h-11 gap-1.5 rounded-full px-4",
        off && "opacity-50",
        disabled && tone === "hub"
          ? "bg-muted-foreground/25 text-background"
          : tone === "hub"
            ? "bg-(--hub) text-primary-foreground"
            : tone === "destructive"
              ? "bg-destructive text-background disabled:opacity-50"
              : "bg-foreground text-background disabled:opacity-50",
      )}
    >
      {children}
    </button>
  )
}

/** The start box over a `Draft`: it draws the words, so a key draws the box and nothing above it. */
export function DraftStartBox({
  draft,
  marksFor,
  ...props
}: Omit<StartBoxProps, "text" | "marks"> & {
  draft: Draft
  marksFor: (words: string) => FieldMark[]
}) {
  const text = useDraftWords(draft)
  return <StartBox {...props} text={text} marks={marksFor(text)} />
}
