/**
 * The box at the bottom of a chat, and what sits on its top edge. Every composer in the app shares
 * `ComposerBox`. The full writer uses two rows inside `rounded-[26px] bg-muted` — the words on top,
 * the controls under them — with any attached files standing as the topmost row inside the box.
 * `CompactComposerLauncher` presents the separate 52px resting phone row. In the full writer the
 * mic stays beside one action button: Send (muted until there is something to send, the bot's colour once there is)
 * and Stop while the bot works with an empty box. While the bot is busy and you type, the edge asks
 * how to send it: Next joins the host's queue, Right now is a steer.
 */
import { ArrowUpIcon, AudioLinesIcon, FileIcon, MicIcon, PlusIcon, SquareIcon } from "lucide-react"
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react"

import { type Draft, useDraftWords } from "@/lib/draft"
import type { DictationField, TextSpan } from "@/chat-next/composer-dictation"
import { pastedFiles } from "@/lib/attachment-caps"
import { afterPageMoves } from "@/lib/motion"
import { cn } from "@/lib/utils"
import { MODE_WORDS, type SessionMode } from "@/lib/session-work"
import { ModeBadge } from "./mode-badge"
import { PlaceWeather } from "./place-weather"
import { Layer, Presence } from "./presence"
import { keyboardClick } from "@/lib/keyboard-click"
import { play } from "@/lib/sounds"

interface ComposerProps {
  botName: string
  value: string
  /** The words as typed, with the caret the edit left. */
  onChange?: (value: string, caret?: number) => void
  /** The caret or selection moved without an edit. */
  onCaret?: (start: number, end: number) => void
  /** A key in the words field before the box acts on it: the menu's arrows, Tab, Enter and Escape. */
  onFieldKey?: (event: KeyboardEvent<HTMLTextAreaElement>) => void
  /** `false` when the words were kept, so nothing sounds as sent. */
  onSend?: () => unknown
  onStop?: () => void
  onPlus?: () => void
  /** What + is called, where it adds less than a photo, file or skill: a room's files. */
  plusLabel?: string
  /** No + at all, where nothing can be added: a room whose host keeps no files. */
  noPlus?: boolean
  /** The + button, which the add menu hangs from on a wider screen. */
  plusAnchor?: RefObject<HTMLButtonElement | null>
  /** Whether the add menu is open, for the + button's state. */
  plusOpen?: boolean
  busy?: boolean
  /** While busy: what's typed goes into the reply now, rather than after it. */
  steer?: boolean
  /** The mic, from the keyboard or a story: talk, where the app can hear you. */
  onTalk?: () => void
  /** Continuous voice conversation with the current bot, separate from dictation. */
  onContinuousTalk?: () => void
  /** The mic under a finger or pointer: a tap starts a take, a hold talks until you let go. */
  onTalkPress?: (event: PointerEvent<HTMLButtonElement>) => void
  /** The words field, for a caller that reads the caret or puts it back after a take. */
  fieldRef?: RefObject<HTMLTextAreaElement | null>
  /** The mic is listening: the button stops it. */
  listening?: boolean
  /** The host can't hear you yet: the mic is greyed, and pressing it says why. */
  micOff?: boolean
  /** Optional coachmark anchors on the real composer and mic. */
  micGuideAnchor?: string
  draftGuideAnchor?: string
  fieldGuideAnchor?: string
  /** Takes the form's place inside the box while you talk: the voice bar or local Dune panel. */
  voice?: ReactNode
  /** Keeps the words field while a voice take runs, with the bar under it and the old words tinted. */
  voiceField?: DictationField
  placeholder?: string
  /** What sits on the box's top edge: the busy choice, or a note the app has for you. */
  edge?: ReactNode
  /**
   * What a message carries, inside the box above the words: the staged files and the host files it
   * quotes. A chip stands on the box's own top edge rather than a row above it, so the surface that
   * sends a message is the surface that holds it.
   */
  files?: ReactNode
  /** What sits inside the box beside +, such as the thinking level chip. */
  tools?: ReactNode
  /**
   * A coding session's mode: drawn as a badge on + for Plan and Accept edits and spoken in its
   * label.
   */
  mode?: SessionMode
  /**
   * The `/` or `@` menu, opened over the box rather than pushing the chat up, so typing past it or
   * taking the sign out never moves the page.
   */
  menu?: ReactNode
  /** A canvas over the box's plate and behind everything in it, such as a story's weather. */
  backdrop?: ReactNode
  /** Something other than words can be sent: files picked for the message. */
  ready?: boolean
  /** Puts the cursor in the words field when the box appears. */
  autoFocus?: boolean
  /** The `/skill` words and `@reference` names to accent in the field. */
  marks?: FieldMark[]
  /** Files a paste carried into the field; text pastes never call it. */
  onPasteFiles?: (files: File[]) => void
  className?: string
}

/** Where a matched `/skill` or `@reference` sits in the field's words. */
export interface FieldMark {
  start: number
  end: number
}

/**
 * The shared outer shell of every composer across the app: `rounded-[26px] bg-muted` with any
 * attached files standing as the topmost row inside it, above the words or voice surface.
 */
/** Shared geometry inside `ComposerBox`: single-row (52 px) and two-row (40 px + 50 px = 90 px). */
export const COMPOSER_SINGLE_ROW = "flex min-h-[52px] items-center gap-2 py-1 pr-1.5 pl-4"
export const COMPOSER_FIELD_ROW = "px-4 pt-3 pb-1"
export const COMPOSER_CONTROLS_PAD = "pt-0.5 pr-1.5 pb-1 pl-1"
export const COMPOSER_CONTROLS_ROW = `flex min-h-[50px] items-center gap-1 ${COMPOSER_CONTROLS_PAD}`
export const COMPOSER_TWO_ROW_HEIGHT = 40 + 50

export function ComposerBox({
  files,
  backdrop,
  className,
  guideAnchor,
  children,
}: {
  files?: ReactNode
  /** A canvas over the plate and behind the words, in place of the home screen's own weather. */
  backdrop?: ReactNode
  className?: string
  guideAnchor?: string
  children: ReactNode
}) {
  return (
    <div
      data-slot="composer-box"
      data-setup-anchor={guideAnchor}
      className={cn(
        "flex flex-col rounded-[26px] bg-muted has-[input:focus-visible]:ring-[3px] has-[input:focus-visible]:ring-ring/60 has-[textarea:focus-visible]:ring-[3px] has-[textarea:focus-visible]:ring-ring/60",
        // A box holding files pads its top so the chips sit on its own edge, not on its rim.
        files && "pt-2",
        // Its own stacking context, so a negative `z-index` lands on the plate, not under it.
        "has-[>canvas]:relative has-[>canvas]:isolate",
        className,
      )}
    >
      {backdrop ?? <PlaceWeather />}
      {files && (
        <div data-slot="composer-files" className="flex flex-wrap gap-1.5 px-3">
          {files}
        </div>
      )}
      {children}
    </div>
  )
}

/**
 * The form inside every box that asks a bot for something: two rows when multiline — the words on
 * top, growing to eight lines and then scrolling, and the controls under them (`before` on the left,
 * `after` on the right). Enter sends on a keyboard and Shift+Enter starts a line; on a touch screen
 * Enter starts a line and the button sends.
 */
export function PromptForm({
  value,
  onChange,
  onCaret,
  onFieldKey,
  onSend,
  onEscape,
  onFieldFocus,
  noKeyboard,
  autoFocus,
  label,
  ariaLabel,
  before,
  after,
  ready,
  className,
  inputClassName,
  fieldClassName,
  multiline,
  fieldRef,
  fieldGuideAnchor,
  marks,
  onPasteFiles,
  voiceBar,
  oldWords,
  readOnly,
}: {
  value: string
  /** Sendable with no words: files are there. */
  ready?: boolean
  /** The words as typed, with the caret the edit left. */
  onChange?: (value: string, caret?: number) => void
  /** The caret or selection moved without an edit. */
  onCaret?: (start: number, end: number) => void
  /**
   * A key in the words field before the form acts on it; one it calls `preventDefault` on is taken,
   * which is how an open menu has the arrows, Tab, Enter and Escape.
   */
  onFieldKey?: (event: KeyboardEvent<HTMLTextAreaElement>) => void
  /** `false` when the words were kept, so nothing sounds as sent. */
  onSend?: () => unknown
  /**
   * Escape in a box with no words, told whether a file is staged. Escape with words typed is the
   * form's own: twice in quick succession clears them.
   */
  onEscape?: (typed: boolean) => void
  /** The words field took focus. */
  onFieldFocus?: () => void
  /**
   * Focusing the field raises no on-screen keyboard: a box that only opens the start, whose own
   * field raises it once the page has moved.
   */
  noKeyboard?: boolean
  /** Puts the cursor in the words field when the form appears. */
  autoFocus?: boolean
  label: string
  /** The accessible name, where it differs from the placeholder. */
  ariaLabel?: string
  before?: ReactNode
  /** What follows the words, told whether anything is typed: the send, stop or talk button. */
  after: (typed: boolean) => ReactNode
  className?: string
  inputClassName?: string
  /** Extra classes on the words' own field wrapper. */
  fieldClassName?: string
  /** The words field, handed out for a caller that needs its caret. */
  fieldRef?: RefObject<HTMLTextAreaElement | null>
  fieldGuideAnchor?: string
  /** Files a paste carried into the field; text pastes never call it. */
  onPasteFiles?: (files: File[]) => void
  /**
   * Two-row layout: the words wrap onto as many lines as they take, up to eight, then scroll, with
   * the controls on the row below. On a keyboard Enter sends and Shift+Enter starts a line; on a
   * touch screen Enter starts a line and the button sends.
   */
  multiline?: boolean
  /** The `/skill` and `@reference` ranges to accent in the words. */
  marks?: FieldMark[]
  /** The voice bar drawn under the words while a take runs, in place of the box's own controls. */
  voiceBar?: ReactNode
  /** Ranges of the words to tint muted: the words that were there before the take. */
  oldWords?: TextSpan[]
  /** The words are being heard, not typed: the field takes no edits while a take runs. */
  readOnly?: boolean
}) {
  const typed = value.trim().length > 0 || Boolean(ready)
  // The words leave on the press, so that is when they sound; a caller that kept them says so.
  const sendIt = () => {
    if (onSend && onSend() !== false) play("send")
  }
  const compact = !before
  const box = useRef<HTMLTextAreaElement>(null)
  const mirror = useRef<HTMLDivElement>(null)
  const [wrapped, setWrapped] = useState(false)
  const wrappedAt = useRef(Infinity)
  const lastEscape = useRef(-Infinity)
  const twoRow =
    Boolean(voiceBar) || !compact || (value.length > 0 && (value.includes("\n") || wrapped))
  const pasted = (event: ClipboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    if (!onPasteFiles) return
    const files = pastedFiles(event.clipboardData)
    if (!files.length) return
    event.preventDefault()
    onPasteFiles(files)
  }
  const attachMirror = useCallback((node: HTMLDivElement | null) => {
    mirror.current = node
    if (node && box.current) node.scrollTop = box.current.scrollTop
  }, [])
  const attachBox = useCallback(
    (node: HTMLTextAreaElement | null) => {
      box.current = node
      if (fieldRef) fieldRef.current = node
    },
    [fieldRef],
  )
  const syncWrap = useCallback(
    (el: HTMLTextAreaElement) => {
      fitBox(el)
      if (!compact) return
      const text = el.value
      if (!text) {
        wrappedAt.current = Infinity
        setWrapped(false)
        return
      }
      if (text.includes("\n")) {
        wrappedAt.current = Infinity
        setWrapped(true)
        return
      }
      // The single-row field is narrower than the two-row one, so folding back requires 6 chars of
      // slack under the wrap length (`wrappedAt`) to prevent expand/fold-back oscillation.
      if (el.scrollHeight > ONE_LINE_MAX) {
        if (wrappedAt.current === Infinity) wrappedAt.current = text.length
        setWrapped(true)
      } else if (text.length <= Math.max(0, wrappedAt.current - 6)) {
        wrappedAt.current = Infinity
        setWrapped(false)
      }
    },
    [compact],
  )
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    syncWrap(el)
  }, [value, multiline, syncWrap])
  // Waits out a page change under way, so a phone's keyboard rising never cuts its motion short.
  useEffect(() => {
    if (!autoFocus) return
    return afterPageMoves(() => box.current?.focus())
  }, [autoFocus])
  // A box drawn wider or narrower wraps its words afresh, so it fits them again.
  useLayoutEffect(() => {
    const el = box.current
    if (!el || typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(() => {
      if (box.current) syncWrap(box.current)
    })
    watch.observe(el)
    return () => watch.disconnect()
  }, [multiline, syncWrap])
  const pieces = splitRanges(value, marks, oldWords)
  const styled = pieces.some((one) => one.tone)
  if (multiline)
    return (
      <form
        data-layout={twoRow ? "two-row" : "single-row"}
        className={cn(twoRow ? "flex flex-col" : COMPOSER_SINGLE_ROW, className)}
        onSubmit={(e) => {
          e.preventDefault()
          if (typed) sendIt()
        }}
      >
        <div
          data-slot="composer-field"
          className={cn(
            twoRow
              ? cn("relative w-full min-w-0", COMPOSER_FIELD_ROW)
              : "relative min-w-0 flex-1 py-1.5",
            fieldClassName,
          )}
        >
          <div className="relative">
            <textarea
              data-setup-anchor={fieldGuideAnchor}
              ref={attachBox}
              rows={1}
              value={value}
              readOnly={readOnly}
              onChange={(e) => onChange?.(e.target.value, e.target.selectionStart)}
              onSelect={(e) =>
                onCaret?.(e.currentTarget.selectionStart, e.currentTarget.selectionEnd)
              }
              onFocus={onFieldFocus}
              inputMode={noKeyboard ? "none" : undefined}
              onPaste={pasted}
              onScroll={(e) => {
                if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop
              }}
              onKeyDown={(e) => {
                onFieldKey?.(e)
                if (e.defaultPrevented) return
                if (e.key === "Escape") {
                  if (!value) return onEscape?.(typed)
                  // Words typed: one Escape arms, a second within the window clears them.
                  const now = performance.now()
                  if (now - lastEscape.current > ESCAPE_TWICE_MS) {
                    lastEscape.current = now
                    return
                  }
                  lastEscape.current = -Infinity
                  e.preventDefault()
                  onChange?.("", 0)
                  return
                }
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || !enterSends())
                  return
                e.preventDefault()
                if (typed) sendIt()
              }}
              placeholder={label}
              aria-label={ariaLabel ?? label}
              className={cn(
                "block max-h-[192px] w-full min-w-0 resize-none overflow-hidden bg-transparent text-base leading-6 outline-none placeholder:text-muted-foreground",
                styled && "text-transparent caret-foreground",
                inputClassName,
              )}
            />
            {styled && (
              <div
                ref={attachMirror}
                aria-hidden="true"
                data-slot="composer-marks"
                className={cn(
                  "pointer-events-none absolute inset-0 overflow-hidden text-base leading-6 break-words whitespace-pre-wrap",
                  inputClassName,
                )}
              >
                {pieces.map((one, i) => {
                  if (one.tone === "pick")
                    return (
                      <span key={i} data-pick="" className="text-(--hub-fg)">
                        {one.text}
                      </span>
                    )
                  if (one.tone === "old")
                    return (
                      <span key={i} data-old-words="" className="text-muted-foreground">
                        {one.text}
                      </span>
                    )
                  return one.text
                })}
              </div>
            )}
          </div>
        </div>
        {voiceBar ? (
          <div data-slot="composer-voice" className="contents">
            {voiceBar}
          </div>
        ) : (
          <div
            data-slot="composer-controls"
            className={
              twoRow ? cn(COMPOSER_CONTROLS_ROW, "flex-wrap") : "flex shrink-0 items-center gap-0.5"
            }
          >
            {twoRow && before}
            <span className={cn("flex shrink-0 items-center gap-0.5", twoRow && "ml-auto")}>
              {after(typed)}
            </span>
          </div>
        )}
      </form>
    )
  return (
    <form
      className={className}
      onSubmit={(e) => {
        e.preventDefault()
        if (typed) sendIt()
      }}
    >
      {before}
      <input
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        onFocus={onFieldFocus}
        onPaste={pasted}
        onKeyDown={(e) => {
          if (e.key === "Escape") onEscape?.(typed)
        }}
        placeholder={label}
        aria-label={ariaLabel ?? label}
        className={cn(
          "min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground",
          inputClassName,
        )}
      />
      {after(typed)}
    </form>
  )
}

/** How close two Escapes come to clear the words: the gap a double press leaves. */
const ESCAPE_TWICE_MS = 800

/** One line of `leading-6` text is 24 px; anything past 30 px has wrapped onto a second line. */
const ONE_LINE_MAX = 30
/**
 * The tallest the words grow before they scroll: eight 24px lines. The field's own padding sits on
 * its wrapper so the eight lines are its whole.
 */
const MAX_BOX = 192

/** Sets the box as tall as its words, up to `MAX_BOX`, scrolling only past eight lines. An empty
 * box keeps its one line without scrolling: Chrome counts a wrapped placeholder in scrollHeight. */
function fitBox(el: HTMLTextAreaElement) {
  el.style.height = "auto"
  if (!el.value) {
    el.style.overflowY = "hidden"
    return
  }
  const height = el.scrollHeight
  if (height) el.style.height = `${Math.min(height, MAX_BOX)}px`
  el.style.overflowY = height > MAX_BOX ? "auto" : "hidden"
}

/** Splits the field's words at the marked and old-word ranges, so the mirror can style them. */
function splitRanges(
  value: string,
  marks: FieldMark[] = [],
  oldWords: TextSpan[] = [],
): { text: string; tone?: "pick" | "old" }[] {
  const bounds = new Set<number>([0, value.length])
  const valid = <T extends TextSpan>(span: T) =>
    span.start >= 0 && span.end > span.start && span.end <= value.length
  for (const mark of marks) {
    if (!valid(mark)) continue
    bounds.add(mark.start)
    bounds.add(mark.end)
  }
  for (const span of oldWords) {
    if (!valid(span)) continue
    bounds.add(span.start)
    bounds.add(span.end)
  }
  const points = [...bounds].sort((a, b) => a - b)
  const pieces: { text: string; tone?: "pick" | "old" }[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i]
    const end = points[i + 1]
    if (end <= start) continue
    const tone = marks.some((one) => one.start <= start && one.end >= end)
      ? "pick"
      : oldWords.some((one) => one.start <= start && one.end >= end)
        ? "old"
        : undefined
    const text = value.slice(start, end)
    const last = pieces[pieces.length - 1]
    if (last && last.tone === tone) last.text += text
    else pieces.push({ text, tone })
  }
  return pieces
}

/**
 * The composer over a `Draft`: it reads the words itself, so a keystroke draws this box and nothing
 * that holds it. `marksFor` accents the words picked from a menu, read from the words as they stand.
 */
export function DraftComposer({
  draft,
  marksFor,
  ...props
}: Omit<ComposerProps, "value" | "onChange" | "marks"> & {
  draft: Draft
  marksFor?: (words: string) => FieldMark[]
}) {
  const words = useDraftWords(draft)
  return (
    <Composer
      {...props}
      value={words}
      onChange={draft.edit}
      onCaret={draft.moved}
      marks={marksFor?.(words)}
    />
  )
}

/** Whether Enter sends: on a screen driven by a mouse and keyboard, not on a touch screen. */
const enterSends = () =>
  typeof window !== "undefined" &&
  !!window.matchMedia?.("(hover: hover) and (pointer: fine)").matches

export function Composer({
  botName,
  value,
  onChange,
  onCaret,
  onFieldKey,
  onSend,
  onStop,
  onPlus,
  plusLabel,
  noPlus,
  plusAnchor,
  plusOpen,
  busy,
  steer,
  onTalk,
  onContinuousTalk,
  onTalkPress,
  listening,
  micOff,
  micGuideAnchor,
  draftGuideAnchor,
  fieldGuideAnchor,
  voice,
  voiceField,
  placeholder,
  edge,
  files,
  tools,
  mode,
  menu,
  backdrop,
  marks,
  ready,
  autoFocus,
  className,
  fieldRef,
  onPasteFiles,
}: ComposerProps) {
  const words = placeholder ?? (busy ? "Add to it, or ask something next" : `Message ${botName}`)
  const keepField = Boolean(voice) && Boolean(voiceField?.keep)
  const voiceControl =
    "inline-flex size-11 shrink-0 items-center justify-center rounded-full select-none"
  const idleVoice = "text-muted-foreground hover:bg-accent"
  const micButton = (
    <button
      type="button"
      data-sound={micOff ? undefined : "none"}
      aria-label={micOff ? "Talk, not available yet" : listening ? "Stop listening" : "Talk"}
      aria-pressed={listening ?? undefined}
      data-setup-anchor={micGuideAnchor}
      onPointerDown={onTalkPress}
      onClick={(event) => {
        // A pointer's press already started the take; a key's click has no pointer.
        if (!onTalkPress || keyboardClick(event)) onTalk?.()
      }}
      onContextMenu={(event) => event.preventDefault()}
      className={cn(
        voiceControl,
        "touch-none",
        listening
          ? "bg-(--hub) text-primary-foreground motion-safe:animate-pulse"
          : micOff
            ? "text-muted-foreground opacity-50"
            : idleVoice,
      )}
    >
      <MicIcon className="size-5" />
    </button>
  )
  return (
    <div className={cn("relative flex flex-col gap-2 px-4", className)}>
      {edge}
      <ComposerBox
        files={files}
        backdrop={backdrop}
        className="relative"
        guideAnchor={draftGuideAnchor}
      >
        <Presence>
          {menu && (
            <Layer className="absolute inset-x-0 bottom-full z-20 mb-2" data-slot="composer-menu">
              <div className="m-card origin-bottom">{menu}</div>
            </Layer>
          )}
        </Presence>
        {voice && !keepField ? (
          voice
        ) : (
          <PromptForm
            multiline
            fieldRef={fieldRef}
            fieldGuideAnchor={fieldGuideAnchor}
            value={value}
            onChange={onChange}
            onCaret={onCaret}
            onFieldKey={onFieldKey}
            onSend={onSend}
            ready={ready}
            marks={marks}
            voiceBar={keepField ? voice : undefined}
            oldWords={keepField ? voiceField?.old : undefined}
            readOnly={keepField}
            onPasteFiles={onPasteFiles}
            autoFocus={autoFocus}
            onEscape={(typed) => {
              if (busy && !typed) onStop?.()
            }}
            label={words}
            before={
              <>
                {!noPlus && (
                  <button
                    ref={plusAnchor}
                    type="button"
                    aria-label={
                      mode
                        ? `Add a photo, file or skill. Mode: ${MODE_WORDS[mode]}`
                        : (plusLabel ?? "Add a photo, file or skill")
                    }
                    aria-haspopup="dialog"
                    data-popup-swap=""
                    aria-expanded={plusOpen ?? undefined}
                    onClick={onPlus}
                    className="relative inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
                  >
                    <PlusIcon className="size-5" />
                    {mode && <ModeBadge mode={mode} />}
                  </button>
                )}
                {tools && (
                  // Pulled in against +: the button is 44px with its glyph in the middle, so the
                  // pill's own inset is most of the space a reader reads as a gap.
                  <span className="mr-1 -ml-1.5 flex min-w-0 shrink items-center">
                    <Presence>{tools}</Presence>
                  </span>
                )}
              </>
            }
            after={(typed) => (
              <>
                {onContinuousTalk && (
                  <button
                    type="button"
                    aria-label="Start a call"
                    onClick={onContinuousTalk}
                    className={cn(voiceControl, idleVoice)}
                  >
                    <AudioLinesIcon className="size-5" aria-hidden />
                  </button>
                )}
                {micButton}
                {busy && !typed ? (
                  <button
                    type="button"
                    aria-label={`Stop ${botName}`}
                    onClick={onStop}
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-foreground text-background"
                  >
                    <SquareIcon className="size-3.5 fill-current" />
                  </button>
                ) : (
                  // Send is always in the box's row, so the control a message goes by never appears
                  // from nowhere: muted until there is something to send, the bot's colour once
                  // there is, and the same press either way.
                  <button
                    type="submit"
                    data-sound="none"
                    aria-label={busy ? (steer ? "Send now" : "Send next") : "Send"}
                    disabled={!typed}
                    className={cn(
                      "inline-flex size-11 shrink-0 items-center justify-center rounded-full",
                      typed
                        ? "bg-(--hub) text-primary-foreground"
                        : "bg-muted-foreground/25 text-background",
                    )}
                  >
                    <ArrowUpIcon className="size-5" />
                  </button>
                )}
              </>
            )}
          />
        )}
      </ComposerBox>
    </div>
  )
}

/** Next or Right now, shown only while the bot works and you have typed something. */
export function SendChoice({
  botName,
  now,
  onChange,
}: {
  botName: string
  now: boolean
  onChange?: (now: boolean) => void
}) {
  const id = useId()
  return (
    <div className="flex items-center justify-between gap-2 px-1 text-sm">
      <span id={id} className="text-muted-foreground">
        {botName} is busy. Send it
      </span>
      <div role="radiogroup" aria-labelledby={id} className="flex rounded-full bg-muted p-0.5">
        {[
          ["Next", false],
          ["Right now", true],
        ].map(([label, value]) => (
          <button
            key={String(label)}
            type="button"
            role="radio"
            aria-checked={now === value}
            onClick={() => onChange?.(value as boolean)}
            className={cn(
              "h-11 rounded-full px-3 text-sm font-medium whitespace-nowrap",
              now === value ? "bg-background shadow-sm" : "text-muted-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** A line on the box's edge for an away host: the app's own words. */
export function EdgeNote({ children }: { children: ReactNode }) {
  return (
    <p className="self-center rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
      {children}
    </p>
  )
}

/** What this chat made, one tap from the box. */
export function MadeChip({ label }: { label: string }) {
  return (
    <button
      type="button"
      className="inline-flex h-11 items-center gap-1.5 self-start rounded-full bg-muted px-3 text-xs font-medium whitespace-nowrap text-muted-foreground hover:bg-accent"
    >
      <FileIcon className="size-3.5" /> {label}
    </button>
  )
}
