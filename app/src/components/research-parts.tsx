/**
 * The pieces of the Research board: the ask box with the kinds as chips, the card for a brief, an
 * outline or a mission that stopped, the card for one being read or written, a library card that
 * previews the answer, the claim number after a sentence, a verdict, a comparison's scores and the
 * stages down a mission's page. Each kind wears its own tone, the same on every piece.
 */
import { ChevronRightIcon, LoaderCircleIcon } from "lucide-react"
import type { ReactNode } from "react"

import { cn } from "@/lib/utils"
import { Acts, PillButton, type Act } from "./page-frame"
import { useDevice } from "./responsive"
import { PICKED, usePick } from "./selection"
import {
  KINDS,
  VERDICT_TONE,
  type Content,
  type Kind,
  type NeedKind,
  type Seg,
  type Verdict,
} from "./research-data"
import { GREEN_FILL, GREEN_TEXT } from "./work-marks"

export type ResearchAct = Act

/** A mission's kind, as a small pill in its tone. */
export function KindPill({
  kind,
  big,
  className,
}: {
  kind: Kind
  big?: boolean
  className?: string
}) {
  const K = KINDS[kind]
  const Icon = K.icon
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full font-semibold",
        big ? "h-[26px] px-2.5 text-[13px]" : "h-6 px-2.5 text-xs",
        K.soft,
        K.text,
        className,
      )}
    >
      <Icon aria-hidden className={big ? "size-[13px]" : "size-3"} />
      {K.short}
    </span>
  )
}

/** Keep provenance and evidence counts together, so a phone never gets a lonely claim count. */
export function MissionFacts({
  botName,
  when,
  depth,
  evidence,
}: {
  botName?: string
  when: string
  depth?: string
  evidence?: { sources: number; claims: number; onSources?: () => void; unit?: "paper" | "source" }
}) {
  const provenance = [botName, when, depth].filter(Boolean)
  const unit = evidence?.unit ?? "source"
  const sources = evidence && `${evidence.sources} ${unit}${evidence.sources === 1 ? "" : "s"}`
  return (
    <p className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
      <span className="inline-flex max-w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {provenance.map((fact, i) => (
          <span key={i} className="inline-flex max-w-full min-w-0 items-center gap-2">
            {i > 0 && <span aria-hidden>·</span>}
            <span className="min-w-0 wrap-anywhere">{fact}</span>
          </span>
        ))}
      </span>
      {evidence && (
        <span className="inline-flex max-w-full items-center gap-2">
          {evidence.onSources ? (
            <button
              type="button"
              onClick={evidence.onSources}
              className="-my-3 inline-flex min-h-11 items-center underline decoration-muted-foreground/60 underline-offset-[3px] hover:text-foreground"
            >
              {sources}
            </button>
          ) : (
            <span>{sources}</span>
          )}
          <span aria-hidden>·</span>
          <span>
            {evidence.claims} {evidence.claims === 1 ? "claim" : "claims"}
          </span>
        </span>
      )}
    </p>
  )
}

/** The full title belongs in the scrolling page, never the navigation bar. */
export function MissionHeading({
  kind,
  title,
  facts,
  learningGoal,
  shared,
  question,
}: {
  kind: Kind
  title: string
  facts: ReactNode
  learningGoal?: string
  shared?: boolean
  question?: string
}) {
  const phone = useDevice() === "phone"
  return (
    <section aria-label="Mission details" className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-col gap-1.5">
        {shared ? (
          <KindPill kind={kind} big className="self-start" />
        ) : (
          <p className="text-sm font-medium text-muted-foreground">{KINDS[kind].name}</p>
        )}
        <h1
          className={cn(
            "min-w-0 font-semibold tracking-tight wrap-anywhere",
            phone ? "text-[26px]/[1.16]" : "text-[34px]/[1.15]",
          )}
        >
          {title}
        </h1>
        {learningGoal && (
          <p
            className={cn(
              "leading-snug wrap-anywhere text-muted-foreground",
              phone ? "text-base" : "text-lg",
            )}
          >
            {learningGoal}
          </p>
        )}
      </div>
      {facts}
      {question && (
        <p className="text-base leading-normal wrap-anywhere text-foreground/70">
          You asked: “{question}”
        </p>
      )}
    </section>
  )
}

/**
 * A mission that waits on you, as a card you can act on without opening it: the brief to confirm,
 * the outline and its kinds of source to approve, or the host's own words when it stopped.
 */
export function NeedCard({
  need,
  kind,
  title,
  sub,
  facts,
  outline,
  looks,
  error,
  acts,
  fresh,
  onOpen,
}: {
  need: NeedKind
  kind: Kind
  title: string
  sub: string
  facts?: [string, string][]
  outline?: string[]
  looks?: string[]
  error?: string
  acts: ResearchAct[]
  fresh?: boolean
  onOpen?: () => void
}) {
  const failed = need === "failed"
  const what =
    need === "brief" ? "Brief to review" : need === "scope" ? "Outline to review" : "It stopped"
  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-[22px] p-[18px]",
        failed
          ? "bg-destructive/5 ring-[1.5px] ring-destructive/35"
          : "bg-card ring-[1.5px] ring-info/35",
        fresh && "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4",
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open ${title}, ${what}`}
        className="-m-2 flex flex-col gap-1.5 rounded-2xl p-2 text-left"
      >
        <span className="flex items-center gap-2">
          <KindPill kind={kind} />
          <span
            className={cn(
              "text-[13px] font-semibold",
              failed ? "text-destructive-ink" : "text-info",
            )}
          >
            {what}
          </span>
        </span>
        <span className="text-lg leading-tight font-semibold tracking-tight">{title}</span>
        <span className="text-[13px] text-muted-foreground">{sub}</span>
      </button>
      {facts && facts.length > 0 && (
        <span className="flex flex-col gap-2 rounded-2xl bg-muted/60 px-3.5 py-3">
          {facts.map(([k, v]) => (
            <span key={k} className="flex flex-col gap-px">
              <span className="text-xs font-semibold text-muted-foreground">{k}</span>
              <span className="text-[15px] leading-snug">{v}</span>
            </span>
          ))}
        </span>
      )}
      {outline && outline.length > 0 && (
        <>
          <ol className="flex flex-col gap-[7px] rounded-2xl bg-muted/60 px-3.5 py-3">
            {outline.map((o, i) => (
              <li key={i} className="flex gap-2.5 text-[15px] leading-snug">
                <span className="w-[18px] shrink-0 pt-px font-mono text-[13px] text-muted-foreground">
                  {i + 1}
                </span>
                {o}
              </li>
            ))}
          </ol>
          {looks && (
            <span className="flex flex-wrap gap-1.5">
              {looks.map((l) => (
                <span
                  key={l}
                  className="inline-flex h-[26px] items-center rounded-full bg-muted px-2.5 text-[13px] text-foreground/80"
                >
                  {l}
                </span>
              ))}
            </span>
          )}
        </>
      )}
      {error && (
        <p className="font-mono text-[13px] leading-normal text-destructive-ink">{error}</p>
      )}
      <Acts acts={acts} size={44} className="px-5 text-[15px]" />
    </div>
  )
}

export interface StepBar {
  t: string
  /** How far through this stage, from 0 to 100. */
  fill: number
  now: boolean
  done: boolean
}

/** A mission being read or written: its kind, the stages as bars, and the host's own count. */
export function WorkCard({
  kind,
  title,
  sub,
  meter,
  steps,
  fresh,
  onOpen,
}: {
  kind: Kind
  title: string
  sub: string
  meter: string
  steps: StepBar[]
  fresh?: boolean
  onOpen?: () => void
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open ${title}, ${meter}`}
      className={cn(
        "flex flex-col gap-3 rounded-[22px] bg-card p-4 text-left ring-1 ring-border hover:bg-accent/40",
        fresh && "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4",
      )}
    >
      <span className="flex w-full items-start gap-2.5">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate font-semibold">{title}</span>
          <span className="text-[13px] text-muted-foreground">
            {KINDS[kind].short} · {sub}
          </span>
        </span>
        <LoaderCircleIcon
          aria-hidden
          className={cn("size-[18px] shrink-0 motion-safe:animate-spin", GREEN_TEXT)}
        />
      </span>
      <span aria-hidden className="flex w-full gap-1">
        {steps.map((s) => (
          <span key={s.t} className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="h-1.5 overflow-hidden rounded-full bg-muted">
              <span
                className={cn(
                  "block h-full motion-safe:transition-[width] motion-safe:duration-500",
                  GREEN_FILL,
                )}
                style={{ width: `${s.done ? 100 : s.now ? s.fill : 0}%` }}
              />
            </span>
            <span
              className={cn(
                "truncate text-xs",
                s.now
                  ? cn("font-semibold", GREEN_TEXT)
                  : s.done
                    ? "text-foreground/75"
                    : "text-muted-foreground",
              )}
            >
              {s.t}
            </span>
          </span>
        ))}
      </span>
      <span className={cn("font-mono text-[13px]", GREEN_TEXT)}>{meter}</span>
    </button>
  )
}

/** A verdict in one word or two, on its own tone. */
export function VerdictPill({ verdict, big }: { verdict: Verdict; big?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center self-start rounded-full font-semibold text-background",
        big ? "h-10 px-4 text-lg font-bold tracking-tight" : "h-6 px-2.5 text-xs",
        VERDICT_TONE[verdict],
      )}
    >
      {verdict}
    </span>
  )
}

/** A finished mission in the library, previewing its answer: the verdict, the pick, the funnel. */
export function LibraryCard({
  kind,
  title,
  sum,
  line,
  meta,
  verdict,
  fresh,
  onOpen,
  pickKey,
}: {
  kind: Kind
  title: string
  sum: string
  line: string
  meta: string
  verdict?: Verdict
  fresh?: boolean
  onOpen?: () => void
  /** Its key in the selection drawn above it: a hold picks the card. */
  pickKey?: string
}) {
  const pick = usePick(pickKey ?? "", onOpen)
  const pickable = pickKey !== undefined
  return (
    <button
      type="button"
      {...(pickable ? pick.props : { onClick: onOpen })}
      aria-label={pickable && pick.selecting ? title : `Open ${title}`}
      className={cn(
        "flex flex-col gap-2.5 rounded-[22px] bg-muted/40 p-[18px] text-left ring-1 ring-border hover:bg-accent/50",
        fresh && "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4",
        pickable && pick.picked && PICKED,
      )}
    >
      <span className="flex w-full items-center gap-2">
        <KindPill kind={kind} />
        <span className="flex-1" />
        {verdict && <VerdictPill verdict={verdict} />}
      </span>
      <span className="text-lg leading-tight font-semibold tracking-tight">{title}</span>
      <span className="line-clamp-3 text-sm leading-normal text-foreground/75">{sum}</span>
      <span className="text-[13px] font-medium text-foreground/85">{line}</span>
      <span className="text-xs text-muted-foreground">{meta}</span>
    </button>
  )
}

/** The number of the claim a sentence came from, right after it. It opens the claim. */
export function ClaimChip({
  n,
  onClick,
  className,
}: {
  n: string
  onClick?: () => void
  className?: string
}) {
  return (
    <button
      type="button"
      aria-label={`Claim ${n}`}
      onClick={onClick}
      className={cn(
        "inline-flex h-[22px] items-center rounded-full bg-muted px-[7px] align-[2px] font-mono text-[11px] text-foreground/75 hover:bg-accent",
        className,
      )}
    >
      {n}
    </button>
  )
}

/** A paragraph and its inline evidence, with original punctuation and missing-source warnings. */
export function ResearchSegments({
  segs,
  claims,
  references,
  onClaim,
  warnMissing = true,
}: {
  segs: Seg[]
  claims: Content["cl"]
  references: boolean
  onClaim: (id: string) => void
  warnMissing?: boolean
}) {
  return segs.map(([text, cid, more], i) => {
    const ids = [...new Set([cid, ...(more ?? [])])].filter((id) => id && claims[id])
    return (
      <span key={i}>
        {text}
        {ids.length ? (
          references &&
          ids.map((id) => (
            <ClaimChip
              key={id}
              n={id.replace(/^c/, "")}
              onClick={() => onClaim(id)}
              className="mr-1.5 ml-0.5"
            />
          ))
        ) : warnMissing ? (
          <span className="mr-1.5 ml-0.5 inline-flex h-5 items-center rounded-full bg-warning/16 px-1.5 align-middle text-[11px] font-semibold text-warning-ink">
            No source
          </span>
        ) : null}
        {i + 1 < segs.length && !/\s$/.test(text) && !/^[\s.,;:!?)]/.test(segs[i + 1]![0])
          ? " "
          : null}
      </span>
    )
  })
}

/** A comparison's options scored against what matters: five dots each, the pick in purple. */
export function ScoreTable({
  opts,
  crit,
  best,
}: {
  opts: string[]
  crit: [string, number[]][]
  best: number
}) {
  const cols = { gridTemplateColumns: `1.2fr repeat(${opts.length}, 1fr)` }
  return (
    <div
      role="table"
      aria-label="Options scored against what matters"
      className="flex flex-col gap-0.5 overflow-x-auto rounded-[18px] bg-card p-3"
    >
      <span role="row" className="grid gap-2 pt-1 pb-2" style={cols}>
        <span role="columnheader" />
        {opts.map((o, i) => (
          <span
            key={o}
            role="columnheader"
            className={cn(
              "text-sm",
              i === best ? "font-bold text-merged" : "font-medium text-foreground/80",
            )}
          >
            {o}
          </span>
        ))}
      </span>
      {crit.map(([k, scores]) => (
        <span
          key={k}
          role="row"
          className="grid items-center gap-2 border-t border-border py-2"
          style={cols}
        >
          <span role="rowheader" className="text-sm text-foreground/75">
            {k}
          </span>
          {scores.map((n, i) => (
            <span
              key={i}
              role="cell"
              aria-label={`${opts[i]}: ${n} of 5`}
              className="flex gap-[3px]"
            >
              {[1, 2, 3, 4, 5].map((d) => (
                <span
                  key={d}
                  aria-hidden
                  className={cn(
                    "size-2.5 rounded-full",
                    d > n ? "bg-muted" : i === best ? "bg-merged" : "bg-muted-foreground/60",
                  )}
                />
              ))}
            </span>
          ))}
        </span>
      ))}
    </div>
  )
}

/** A labelled block of a mission's side column. */
export function SideCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-2.5 rounded-[22px] bg-muted/50 p-4", className)}>
      {children}
    </div>
  )
}

/** Expand the recorded evidence ledger without changing what the host checked. */
export function ResearchSources({
  content,
  label,
  noun = "claim",
  onClaim,
  onSource,
}: {
  content: Content
  label: string
  noun?: "claim" | "finding"
  onClaim: (id: string) => void
  onSource?: (id: string) => void
}) {
  return (
    <SideCard>
      <section aria-label={label} className="flex min-w-0 flex-col gap-2">
        <h2 className="font-semibold">Sources</h2>
        {Object.entries(content.src).map(([id, source]) => {
          const claims = Object.entries(content.cl).filter(([, claim]) => claim[1] === id)
          return (
            <details className="group min-w-0 border-t border-border" key={id}>
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 py-2 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium wrap-anywhere">{source.t}</span>
                  <span className="block text-xs wrap-anywhere text-muted-foreground">
                    {source.site} · {claims.length} {claims.length === 1 ? noun : noun + "s"}
                  </span>
                </span>
                <ChevronRightIcon className="size-4 shrink-0 group-open:rotate-90" aria-hidden />
              </summary>
              {source.url && onSource && (
                <PillButton size={44} onClick={() => onSource(id)}>
                  Open source
                </PillButton>
              )}
              {claims.map(([cid, claim]) => (
                <button
                  type="button"
                  key={cid}
                  onClick={() => onClaim(cid)}
                  className="flex min-h-11 w-full items-center gap-2 border-t border-border py-2 text-left text-sm"
                >
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    {claim[0]}
                    {claim[3] && (
                      <span className="block text-xs text-warning-ink">Not checked</span>
                    )}
                  </span>
                  <ChevronRightIcon className="size-4 shrink-0" aria-hidden />
                </button>
              ))}
            </details>
          )
        })}
        {!Object.keys(content.src).length && (
          <p className="text-sm text-muted-foreground">No sources were returned.</p>
        )}
      </section>
    </SideCard>
  )
}

/** Recorded revisions, newest marked with the same timeline dot across research workspaces. */
export function ResearchVersions({ versions }: { versions: Content["revs"] }) {
  if (!versions.length) return null
  return (
    <SideCard>
      <section aria-label="Versions" className="flex min-w-0 flex-col gap-2">
        <h2 className="font-semibold">Versions</h2>
        {versions.map(([title, when], i) => (
          <span key={i} className="flex items-center gap-2.5">
            <span
              aria-hidden
              className={cn(
                "size-2 shrink-0 rounded-full",
                i === versions.length - 1 ? "bg-primary dark:bg-success" : "bg-muted-foreground/40",
              )}
            />
            <span className="min-w-0 flex-1 text-sm wrap-anywhere">{title}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{when}</span>
          </span>
        ))}
      </section>
    </SideCard>
  )
}
