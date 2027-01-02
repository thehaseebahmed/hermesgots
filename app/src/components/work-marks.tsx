/**
 * The small marks Projects, Code and Routines share: a project's letter Coin, the pills that say what
 * a project or session is doing, the ring that counts a session's steps, a routine's run strip, the
 * lines a change added and removed, and the chips that filter a home. Each is one element with no
 * parts, so the three screens read the same way.
 */
import { CheckIcon } from "lucide-react"
import { useEffect, useRef, useState, type ReactNode } from "react"

import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"
import { HUB_CLASS, coinPath, hubStyle } from "./coin"
import { TONE_CLASS, type LineTone } from "./menu-data"

/** Green for work going well, in both themes: the app's primary, lifted in the dark. */
export const GREEN_TEXT = "text-primary dark:text-success"
export const GREEN_SOFT = "bg-primary/12 dark:bg-success/15"
export const GREEN_FILL = "bg-primary dark:bg-success"

/** Every tone a line, a lead or a lane's name is drawn in: the menu's four, green, and merged's purple. */
export type Tone = LineTone | "green" | "merged"

/** A tone's text colour: the one mapping every status line reads. */
// oxlint-disable-next-line react/only-export-components
export const toneText = (tone: Tone = "muted") =>
  tone === "green" ? GREEN_TEXT : tone === "merged" ? "text-merged" : TONE_CLASS[tone]

/** Something running, beside the words it belongs to: the app's one spinner, green unless a tone says else. */
export function WorkSpinner({ tone = "green", className }: { tone?: Tone; className?: string }) {
  return <Spinner aria-hidden className={cn(toneText(tone), className)} />
}

/** A screen, list or lane with nothing in it: one disc, one sentence saying what would fill it. */
export function EmptyState({
  icon,
  children,
  action,
  className,
}: {
  icon: ReactNode
  children: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn("flex flex-col items-center gap-4 p-6 text-center", className)}>
      <span className="inline-flex size-16 items-center justify-center rounded-full bg-primary/10 text-primary [&_svg]:size-7">
        {icon}
      </span>
      <p className="max-w-sm text-pretty text-muted-foreground">{children}</p>
      {action}
    </div>
  )
}

/** A project's mark: a Coin in its own colour with its first letter, so no two projects blur. Its
 * colours are the Coin's own variables, so a project and a bot of one hue are one colour. */
export function LetterCoin({
  hue,
  lobes,
  phase,
  letter,
  size = 52,
  className,
}: {
  hue: number
  lobes: number
  phase: number
  letter: string
  size?: number
  className?: string
}) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 48 48"
      className={cn("shrink-0 overflow-visible", HUB_CLASS, className)}
      style={{ ...hubStyle(hue), width: size, height: size }}
    >
      <path d={coinPath(lobes, phase)} fill="var(--coin-main)" />
      <text
        x="24"
        y="24"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize="17"
        fontWeight="600"
        fill="var(--coin-white)"
      >
        {letter}
      </text>
    </svg>
  )
}

export type Flow = "needs" | "working" | "todo" | "rest"

const FLOW: Record<Flow, string> = {
  needs: "bg-info/10 text-info",
  working: cn(GREEN_SOFT, GREEN_TEXT),
  todo: "bg-muted text-foreground/75",
  rest: "bg-muted text-foreground/75",
}

/** What a project or session is doing, in a few words: a blue dot for needs you, a spinner for work. */
export function FlowPill({
  flow,
  children,
  className,
}: {
  flow: Flow
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium",
        FLOW[flow],
        className,
      )}
    >
      {flow === "needs" && <span aria-hidden className="size-1.5 rounded-full bg-info" />}
      {flow === "working" && <Spinner aria-hidden className="size-3.5" />}
      {children}
    </span>
  )
}

/** A session's steps as a ring: how many of its to-do list are done, with the count inside. */
export function StepRing({
  done,
  total,
  size = 52,
  bare,
}: {
  done: number
  total: number
  size?: number
  /** Draw the ring alone, without its count, as a small section mark does. */
  bare?: boolean
}) {
  const r = 22
  const c = 2 * Math.PI * r
  const part = total ? (done / total) * c : 0
  const count = `${done}/${total}`
  // The count sits in the ring's 40-unit hole, in viewBox units so it scales with the ring. At 11
  // units "99/99" spans 32 units, clear of the 4-unit stroke at every size; a longer count shrinks
  // to the same span.
  const countSize = 11 * Math.min(1, 5 / count.length)
  return (
    <span
      role="img"
      aria-label={`${done} of ${total} steps done`}
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      {/* A button that sizes the icons inside it would shrink the ring into its corner. */}
      <svg viewBox="0 0 52 52" className="absolute inset-0 size-full!">
        <g transform="rotate(-90 26 26)">
          <circle cx="26" cy="26" r={r} fill="none" strokeWidth="4" className="stroke-muted" />
          <circle
            data-step-arc
            cx="26"
            cy="26"
            r={r}
            fill="none"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={`${part} ${c}`}
            className="stroke-primary dark:stroke-success"
          />
        </g>
        {!bare && (
          <text
            x="26"
            y="26"
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={countSize}
            fontWeight={600}
            fill="currentColor"
            className="tabular-nums"
          >
            {count}
          </text>
        )}
      </svg>
    </span>
  )
}

export type Run = "ok" | "fail" | null

/**
 * A routine's last runs, oldest first: green for done, red for failed, grey where there was none yet.
 * With `onPick` each bar opens its run.
 */
export function RunStrip({
  runs,
  height = 20,
  label,
  onPick,
  className,
}: {
  runs: Run[]
  height?: number
  /** What the strip says as a whole, read out in place of every bar. */
  label: string
  onPick?: (i: number) => void
  className?: string
}) {
  const bar = (r: Run) =>
    r === "ok" ? GREEN_FILL : r === "fail" ? "bg-destructive" : "bg-muted-foreground/25"
  if (!onPick)
    return (
      <span role="img" aria-label={label} className={cn("flex gap-[3px]", className)}>
        {runs.map((r, i) => (
          <span key={i} className={cn("w-1.5 rounded-full", bar(r))} style={{ height }} />
        ))}
      </span>
    )
  return (
    <span role="group" aria-label={label} className={cn("flex gap-[3px]", className)}>
      {runs.map((r, i) => (
        <button
          key={i}
          type="button"
          disabled={!r}
          aria-label={r ? `Run ${i + 1} of ${runs.length}, ${r === "ok" ? "succeeded" : "failed"}` : "No run yet"}
          onClick={() => onPick(i)}
          className={cn("w-2 rounded-full disabled:cursor-default", bar(r))}
          style={{ height }}
        />
      ))}
    </span>
  )
}

/** One run's bar width and the gap between bars, so the strip can fill the width it stands in. */
const BAR_W = 8
const BAR_GAP = 3

/** The line under a run strip: how many runs it draws and how many of them failed. */
function runLineOf(runs: Run[]) {
  const bad = runs.filter((r) => r === "fail").length
  return runs.length
    ? `Last ${runs.length} ${runs.length === 1 ? "run" : "runs"} · ${bad ? `${bad} failed` : runs.length === 1 ? "it succeeded" : "all succeeded"}`
    : "No runs yet"
}

/**
 * A routine's run history as wide as the space it stands in: the newest runs fill the strip, and
 * the rest of the width is grey where the host has fewer runs than fit. The line above names how
 * many bars the strip draws, so `Last 52 runs` is the strip the reader is looking at.
 */
export function RunHistory({
  runs,
  height = 20,
  onPick,
  className,
}: {
  /** Finished runs oldest first, as bars; grey is drawn before them where fewer exist than fit. */
  runs: Run[]
  height?: number
  /** Opens the run at its place in `runs`. */
  onPick?: (i: number) => void
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setWidth(el.getBoundingClientRect().width)
    measure()
    if (typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  const fit = width > 0 ? Math.max(1, Math.floor((width + BAR_GAP) / (BAR_W + BAR_GAP))) : 0
  const count = fit > 0 ? Math.min(runs.length, fit) : runs.length
  const shown = runs.slice(runs.length - count)
  const pad = fit > 0 ? Math.max(0, fit - count) : 0
  const bars: Run[] = [...Array.from({ length: pad }, () => null), ...shown]
  const line = runLineOf(shown)
  return (
    <div ref={ref} className={cn("flex w-full flex-col gap-2", className)}>
      <span className="text-xs text-muted-foreground">{line}</span>
      <RunStrip
        runs={bars}
        label={line}
        height={height}
        onPick={
          onPick
            ? (i) => {
                const at = i - pad
                if (at >= 0) onPick(runs.length - count + at)
              }
            : undefined
        }
      />
    </div>
  )
}

/** The lines a change added and removed, in the code font. */
export function LineDiff({ add, rem, className }: { add: number; rem: number; className?: string }) {
  return (
    <span
      aria-label={`${add} lines added, ${rem} removed`}
      className={cn("font-mono text-xs tabular-nums", className)}
    >
      <span className={GREEN_TEXT}>+{add}</span>{" "}
      <span className="text-destructive-ink">−{rem}</span>
    </span>
  )
}

/** A home's filter: one chip per choice, the chosen one in ink. */
export function FilterChips<K extends string>({
  label,
  items,
  value,
  onChange,
  className,
  disabled,
}: {
  label: string
  items: { key: K; name: string; count?: number; dot?: string }[]
  value: K
  onChange?: (k: K) => void
  className?: string
  /** Shown but not yet usable: the list under it is still loading. */
  disabled?: boolean
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn("flex gap-2 overflow-x-auto pb-1", className)}
    >
      {items.map((it) => {
        const on = it.key === value
        return (
          <button
            key={it.key}
            type="button"
            role="tab"
            aria-selected={on}
            disabled={disabled}
            onClick={() => onChange?.(it.key)}
            className={cn(
              "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium whitespace-nowrap",
              on ? "bg-foreground text-background" : "bg-muted text-foreground/80 hover:bg-accent",
              disabled && "cursor-default opacity-55 hover:bg-muted",
            )}
          >
            {it.dot && !on && <span aria-hidden className={cn("size-1.5 rounded-full", it.dot)} />}
            {it.name}
            {it.count !== undefined && (
              <span className={on ? "text-background/70" : "text-muted-foreground"}>
                {it.count}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

/** A home's summary words, each in its own tone, without the line around them. */
export function LeadParts({ parts }: { parts: { t: string; tone?: Tone }[] }) {
  return (
    <>
      {parts.map((p, i) => (
        <span
          key={i}
          className={cn(p.tone && p.tone !== "muted" && cn("font-semibold", toneText(p.tone)))}
        >
          {p.t}
        </span>
      ))}
    </>
  )
}

/** A page's one-line summary, in the large home size; a page header's subtitle uses `LeadParts`. */
export function LeadLine({
  parts,
  className,
}: {
  parts: { t: string; tone?: Tone }[]
  className?: string
}) {
  return (
    <p className={cn("text-[17px] text-foreground/70 md:text-lg", className)}>
      <LeadParts parts={parts} />
    </p>
  )
}

export interface StageRow {
  t: string
  sub?: string
  done: boolean
  now: boolean
  /** Who the stage waits on now: you, the host, or nobody because it stopped. */
  tone?: "you" | "stopped"
}

/**
 * Stages down a page, a research mission's or a meeting being written up: ticked when done, the one
 * it is on in ink, blue when it waits for you, red when it stopped.
 */
export function StageList({ steps, className }: { steps: StageRow[]; className?: string }) {
  return (
    <ol
      aria-label="Stages"
      className={cn("flex flex-col gap-1 rounded-[22px] bg-muted/50 p-[18px]", className)}
    >
      {steps.map((s, i) => (
        <li key={s.t} className="flex gap-3 py-1.5" aria-current={s.now ? "step" : undefined}>
          <span
            aria-hidden
            className={cn(
              "inline-flex size-7 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold",
              s.done
                ? cn(GREEN_FILL, "text-background")
                : s.now
                  ? s.tone === "stopped"
                    ? "bg-destructive text-background"
                    : s.tone === "you"
                      ? "bg-info text-background"
                      : "bg-foreground text-background"
                  : "bg-muted text-muted-foreground",
            )}
          >
            {s.done ? <CheckIcon className="size-3.5" strokeWidth={3} /> : i + 1}
          </span>
          <span className="flex flex-col gap-0.5 pt-1">
            <span
              className={cn(
                "text-[15px]",
                s.now
                  ? cn("font-semibold", s.tone === "stopped" && "text-destructive-ink")
                  : s.done
                    ? "text-foreground/75"
                    : "text-muted-foreground",
              )}
            >
              {s.t}
            </span>
            {s.sub && (
              <span
                className={cn(
                  "text-[13px] leading-snug",
                  s.tone === "stopped" ? "text-destructive-ink" : s.tone === "you" ? "text-info" : "text-muted-foreground",
                )}
              >
                {s.sub}
              </span>
            )}
          </span>
        </li>
      ))}
    </ol>
  )
}
