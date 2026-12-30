/**
 * A research mission's page and the sheets over it, drawn the same for the board and for a real
 * bot's host: the header, the brief and the outline gate, the progress of a mission at work, and the
 * delivered answer in its kind's own shape with its sources, Missed something? and versions. What a
 * page can do comes in as callbacks, so the board walks its timers and the place calls the host.
 */
import {
  ChartColumnIcon,
  CheckIcon,
  CircleHelpIcon,
  CopyIcon,
  LinkIcon,
  LoaderCircleIcon,
  RotateCcwIcon,
  Share2Icon,
  Trash2Icon,
} from "lucide-react"
import { type ReactNode, type RefObject } from "react"

import { useResearchReferences, setResearchReferences } from "@/lib/research-references"
import { syncNow } from "@/lib/sync"
import { ResearchReferencesRow } from "./research-references-row"
import { SHARE_DAYS, type ShareDays } from "@/lib/share-crypto"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import { botById, type Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { HeadCoin } from "./thread-bar"
import { MoreButton, OptionsMenu } from "./options-menu"
import { BackButton, HeadAction, INPUT, PageSheet, PillButton, SheetField } from "./page-frame"
import { useDevice } from "./responsive"
import { AskOnce, SheetRow } from "./sheets"
import { LearnWorkspace } from "./research-learn-workspace"
import { CompareWorkspace } from "./research-compare-workspace"
import { ReviewWorkspace } from "./research-review-workspace"
import { VerifyWorkspace, type VerifyMode } from "./research-verify-workspace"
import { VisitWorkspace, type VisitMode } from "./research-visit-workspace"
import type { VisitPart } from "@/lib/research-plan"
import { CompareMemo } from "./research-compare"
import {
  ClaimChip,
  MissionFacts,
  MissionHeading,
  ResearchSegments,
  ScoreTable,
  SideCard,
  VerdictPill,
} from "./research-parts"
import {
  KINDS,
  STAGES,
  decision,
  feedOf,
  meterOf,
  sourceKind,
  stageAt,
  stageHead,
  type Content,
  type FeedItem,
  type Mission,
  type Seg,
  type ShareLink,
  type Source,
} from "./research-data"
import { GREEN_TEXT, StageList } from "./work-marks"

export type Sheet =
  "" | "claim" | "share" | "missed" | "models" | "stats" | "sources" | "menu" | "delete" | "unlink"

/** How sharing stands: a new link's length, whether it carries the searches, and the links made. */
export interface Sharing {
  days: number
  incl: boolean
  links: Record<string, ShareLink[]>
  /** The link the delete sheet asks about. */
  unlink: string
}

/** One change to sharing: a new length, the searches on or off, a new link, or a link to delete. */
export type ShareChange =
  | { set: "days"; days: ShareDays }
  | { set: "incl" }
  | { set: "link" }
  | { set: "unlink"; id: string }
  | { set: "unlinked" }

/** One mission's sharing as its sheet sees it, with the one way to change it. */
export interface Share {
  days: number
  incl: boolean
  /** What the switch adds to a link, or "" where the kind has nothing to add. */
  include: string
  links: ShareLink[]
  /** A link is being made. */
  making?: boolean
  change: (c: ShareChange) => void
  copy: (l: ShareLink) => void
}

/** Missed something?: the suggested questions ticked and the one typed. */
export interface MissedState {
  picks: Record<number, boolean>
  text: string
}

export interface Missed extends MissedState {
  /** The page offers it at all. */
  on: boolean
  /** The questions the host suggests. */
  sugg: string[]
  /** How many questions this round can take. */
  room: number
  change: (more: Partial<MissedState>) => void
}

/** What a mission's page shows beyond the mission: the tab, its versions and the formats made. */
export interface MissionView {
  tab: string
  revs: [string, string][]
  /** The formats made so far, by name. */
  made: string[]
  /** The format being made, by name, or "". */
  making: string
  picked: Record<string, number>
  /** The latest claims while it reads, where the board's own feed won't do. */
  feed?: FeedItem[]
  /** Missed something? can be asked: a delivered guide on a host that reads for more. */
  missed: boolean
  /** The brief or the outline as a form of its own, in place of the board's. */
  form?: ReactNode
  /** Work in hand on a delivered mission, such as more questions being read, in a few words. */
  busy?: string
  /** The approved delivered Learn workspace, wired to host data. */
  learnWorkspace?: boolean
  /** Interactive Compare for a delivered scored memo; legacy and shared pages keep their format. */
  compareWorkspace?: boolean
  /** Evidence-first Verify for a stored host verdict. Shared pages keep their existing reader. */
  verifyWorkspace?: boolean
  verifyMode?: VerifyMode
  visitMode?: VisitMode
  locatingParts?: VisitPart[]
  keepDelivery?: boolean
  makingRequest?: boolean
  revision?: number
}

/** What a mission's page can do. */
export interface MissionActions {
  /** The page Back names, from the history entry that opened the mission. */
  backTo?: string
  onTab: (t: string) => void
  onPick: (key: string, i: number) => void
  onMake: (format: string) => void
  onSource: (s: Source) => void
  onBack: () => void
  onSheet: (s: Sheet) => void
  onClaim: (id: string) => void
  onRetry: () => void
  onLocate?: (part: VisitPart) => void
  onExternalLink?: (url: string) => void
  /** Opens the … menu from its button. */
  onMenu: (button: HTMLElement) => void
}

/** What the sheets over a mission can do. */
export interface SheetActions {
  onSheet: (s: Sheet) => void
  onMore: (questions: string[]) => void
  /** Rewrite with another model; none where the host can't. */
  onModel?: (id: string, name: string) => void
  onCopy: () => void
  onSource: (s: Source) => void
  onDelete: () => void
  /** The … button the menu opened from. */
  menu?: RefObject<HTMLElement | null>
}

/** One mission's page: the standard detail header, the facts, then whatever its stage shows. A
 *  shared page has no bar: a strip names where it came from and the page keeps its own title. */
export function MissionPage({
  m,
  c,
  coin,
  view,
  act,
  shared,
  signedIn = false,
  className,
}: {
  m: Mission
  c: Content
  /** The bot whose host runs it; the board's own bot by the mission's `who` otherwise. */
  coin?: Bot
  view: MissionView
  act: MissionActions
  /** Drawn as a shared link's read-only page, and how long the link has left. */
  shared?: { left: string }
  /** Whether the reader is signed in to an account, so a finished mission can be shared. */
  signedIn?: boolean
  className?: string
}) {
  const device = useDevice()
  const references = useResearchReferences()
  const { tab, revs, made, making, picked } = view
  const { onTab, onPick, onMake, onSource, onBack, onSheet, onClaim, onRetry, backTo } = act
  const phone = device === "phone"
  const K = KINDS[m.kind]
  const bot = coin ?? botById(m.who)
  const isDone = m.stage === "done"
  const failed = m.stage === "failed"
  const running = !isDone && m.stage !== "brief" && m.stage !== "scope"
  const fmt = K.outs.includes(tab) ? tab : (K.outs.find((o) => made.includes(o)) ?? K.outs[0])
  const isMade = made.includes(fmt)
  const side = phone
    ? "grid-cols-1"
    : device === "tablet"
      ? "grid-cols-[1fr_280px]"
      : "grid-cols-[1fr_320px]"
  const sum = phone ? "text-lg" : "text-[21px]"
  const learn = m.kind === "learn"
  const showLearn = learn && view.learnWorkspace && !shared && (isDone || view.keepDelivery)
  const d = m.kind === "compare" ? decision(c) : null

  // Shared links retain their visible provenance; the private reading preference never changes them.
  const cite = (cid: string) =>
    shared || references ? (
      <ClaimChip n={cid.replace("c", "")} onClick={() => onClaim(cid)} className="mr-1.5 ml-0.5" />
    ) : null
  const run = (segs: Seg[]) => (
    <ResearchSegments
      segs={segs}
      claims={c.cl}
      references={Boolean(shared) || references}
      onClaim={onClaim}
      warnMissing={view.feed !== undefined || Boolean(c.sumSegs)}
    />
  )

  const at = stageAt(m)
  const stages = [...STAGES, "Ready"].map((t, i) => {
    const now = i === at
    const you = m.stage === "brief" || m.stage === "scope"
    return {
      t,
      done: i < at,
      now,
      tone: now ? (failed ? ("stopped" as const) : you ? ("you" as const) : undefined) : undefined,
      sub: now
        ? failed
          ? `Stopped after ${m.src ?? 0} sources and ${m.claims ?? 0} claims. They’re kept.`
          : you
            ? "Waiting for you"
            : meterOf(m)
        : undefined,
    }
  })
  const feed =
    m.stage !== "reading"
      ? []
      : (view.feed ??
        feedOf(m, c).slice(0, Math.min(4, Math.max(1, Math.round((m.claims ?? 0) / 6)))))
  const sources = Object.values(c.src)
  const memo = m.kind === "compare" ? c.memo : undefined
  const showCompare =
    isDone &&
    !shared &&
    view.compareWorkspace &&
    memo &&
    memo.opts.length >= 2 &&
    memo.rows.length > 0

  const showReview = isDone && !shared && m.kind === "review" && c.review
  const showVerify =
    isDone && !shared && view.verifyWorkspace && m.kind === "verify" && c.verification && c.verdict

  const showVisit = isDone && !shared && m.kind === "visit" && c.visitGuide

  const depth =
    isDone && (m.kind === "learn" || m.kind === "compare")
      ? m.depth === "deep"
        ? "Deep"
        : "Overview"
      : ""
  const factsLine = (
    <MissionFacts
      botName={shared ? undefined : bot.name}
      when={m.at}
      depth={depth}
      evidence={
        isDone
          ? {
              sources: c.nsrc,
              claims: c.nclaims,
              ...(showReview
                ? { unit: "paper" as const, onSources: () => onTab("Papers") }
                : { onSources: () => onSheet("sources") }),
            }
          : undefined
      }
    />
  )

  return (
    <div className={cn("flex min-h-full flex-col", className)}>
      {shared ? (
        <div
          className={cn(
            "flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border",
            phone ? "px-4" : "px-7",
          )}
        >
          <span className="inline-flex items-center gap-2 text-sm font-semibold">
            <CoinFace coin={bot} size={24} />
            Shared from Gots
          </span>
          <span className="text-[13px] text-muted-foreground">Read-only · {shared.left}</span>
        </div>
      ) : (
        <header className={cn("flex items-center gap-3", phone ? "px-3 py-2" : "px-7 pt-5 pb-2")}>
          <BackButton to={backTo ?? "Research"} onClick={onBack} />
          <HeadCoin bot={bot} />
          <span className="flex-1" aria-hidden />
          {isDone && signedIn && (
            <HeadAction icon={Share2Icon} onClick={() => onSheet("share")}>
              Share
            </HeadAction>
          )}
          <MoreButton label="Mission options" onOpen={act.onMenu} />
        </header>
      )}

      <div
        className={cn(
          "mx-auto flex w-full max-w-[1120px] flex-col gap-[18px]",
          phone ? "p-4" : "px-7 py-6",
        )}
      >
        <MissionHeading
          kind={m.kind}
          title={m.title}
          shared={Boolean(shared)}
          facts={factsLine}
          learningGoal={
            showLearn
              ? m.goal
              : showVerify
                ? c.verification?.restatement
                : showReview && c.review?.question !== m.title
                  ? c.review?.question
                  : undefined
          }
          question={!isDone ? m.q : undefined}
        />

        {view.form}

        {running && (
          <section aria-label="Progress" className={cn("grid items-start gap-[18px]", side)}>
            <div
              className={cn(
                "flex flex-col gap-4 rounded-[26px] p-[22px]",
                failed
                  ? "bg-destructive/5 ring-[1.5px] ring-destructive/30"
                  : "bg-primary/6 dark:bg-success/8",
              )}
            >
              <span className="flex items-center gap-3.5">
                <CoinFace coin={bot} size={56} state={failed ? "idle" : "busy"} />
                <span className="flex flex-col gap-0.5">
                  <span
                    className={cn(
                      "text-2xl font-semibold tracking-tight",
                      failed && "text-destructive-ink",
                    )}
                  >
                    {stageHead(m)}
                  </span>
                  <span className="font-mono text-sm text-foreground/75">
                    {failed
                      ? `On ${bot.name}’s host`
                      : m.stage === "drafting" || m.stage === "outlining"
                        ? `${bot.name} is on it`
                        : meterOf(m)}
                  </span>
                </span>
              </span>
              {failed && m.error && (
                <p className="font-mono text-[13px] leading-normal text-destructive-ink">
                  {m.error}
                </p>
              )}
              {failed && (
                <PillButton
                  dark
                  size={44}
                  onClick={onRetry}
                  className="self-start px-5 text-[15px]"
                >
                  Try again
                </PillButton>
              )}
              {feed.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h2 className="text-[13px] font-semibold text-foreground/70">
                    Latest claims, each checked on its page
                  </h2>
                  {feed.map(([t, site, k], i) => {
                    const Icon = sourceKind(k)[1]
                    return (
                      <span
                        key={`${i}${t}`}
                        className="flex gap-2.5 rounded-2xl bg-card px-3.5 py-3 ring-1 ring-border motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4"
                      >
                        <Icon
                          aria-hidden
                          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                        />
                        <span className="flex flex-col gap-0.5">
                          <span className="text-[15px] leading-snug">{t}</span>
                          <span className="text-xs text-muted-foreground">{site}</span>
                        </span>
                      </span>
                    )
                  })}
                </div>
              )}
              <p className="text-sm leading-normal text-foreground/75">
                {failed
                  ? "What was read is kept, so trying again picks up from there."
                  : "You can close Gots. A push tells you when it’s ready."}
              </p>
            </div>
            <StageList steps={stages} />
          </section>
        )}

        {showLearn && (
          <LearnWorkspace
            key={m.id}
            content={c}
            missionId={m.id}
            initialMode={
              made.includes("Guide") ? "Guide" : made.includes("Quiz") ? "Practice" : "Guide"
            }
            made={made}
            making={making}
            pending={view.busy}
            makingRequest={view.makingRequest}
            revision={view.revision}
            references={references}
            onMake={onMake}
            onClaim={onClaim}
            onSource={onSource}
            onMore={view.missed && !view.busy ? () => onSheet("missed") : undefined}
            onStats={c.stats.length ? () => onSheet("stats") : undefined}
          />
        )}
        {showCompare && memo && (
          <CompareWorkspace
            key={`${m.id}:${view.revision ?? 1}`}
            memo={memo}
            content={c}
            references={references}
            onClaim={onClaim}
            onSource={(id) => {
              const source = c.src[id]
              if (source) onSource(source)
            }}
          />
        )}
        {showReview && c.review && (
          <ReviewWorkspace
            key={m.id}
            content={c}
            review={c.review}
            mode={tab === "Papers" || tab === "Method" ? tab : "Findings"}
            onMode={onTab}
            references={references}
            onClaim={onClaim}
            onSource={(id) => {
              const source = c.src[id]
              if (source) onSource(source)
            }}
          />
        )}
        {showVerify && c.verification && c.verdict && (
          <VerifyWorkspace
            key={m.id}
            content={c}
            verification={c.verification}
            initialMode={view.verifyMode}
            verdict={c.verdict}
            references={references}
            onClaim={onClaim}
            onSource={(id) => {
              const source = c.src[id]
              if (source) onSource(source)
            }}
          />
        )}
        {showVisit && c.visitGuide && (
          <VisitWorkspace
            key={m.id}
            content={c}
            guide={c.visitGuide}
            initialMode={view.visitMode}
            references={references}
            locating={view.locatingParts}
            onLocate={act.onLocate}
            onExternalLink={act.onExternalLink}
            onClaim={onClaim}
            onSource={(id) => {
              const source = c.src[id]
              if (source) onSource(source)
            }}
          />
        )}
        {isDone && !showLearn && !showCompare && !showReview && !showVerify && !showVisit && (
          <div className={cn("grid items-start gap-6", side)}>
            <div className="flex min-w-0 flex-col gap-[18px]">
              {K.outs.length > 1 && (
                <div
                  role="tablist"
                  aria-label="Formats"
                  className="inline-flex gap-0.5 self-start rounded-full bg-muted p-1"
                >
                  {K.outs.map((o) => (
                    <button
                      key={o}
                      type="button"
                      role="tab"
                      aria-selected={fmt === o}
                      onClick={() => onTab(o)}
                      className={cn(
                        "h-9 rounded-full px-4 text-sm font-medium",
                        fmt === o
                          ? "bg-foreground text-background"
                          : "text-foreground/75 hover:bg-accent",
                      )}
                    >
                      {o}
                    </button>
                  ))}
                </div>
              )}

              {fmt === K.outs[0] && isMade && (
                <>
                  {m.kind === "verify" && (
                    <div className="flex flex-col gap-3.5 rounded-[26px] bg-muted/50 p-[22px]">
                      {c.verdict ? (
                        <VerdictPill verdict={c.verdict} big />
                      ) : (
                        <p className="font-semibold">No verdict recorded</p>
                      )}
                      <p className={cn("leading-snug tracking-tight", sum)}>{c.sum}</p>
                      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-2.5">
                        {(
                          [
                            ["For", c.pro ?? [], GREEN_TEXT],
                            ["Against", c.con ?? [], "text-destructive-ink"],
                          ] as const
                        ).map(([name, list, tone]) => (
                          <div
                            key={name}
                            className="flex flex-col gap-2 rounded-[18px] bg-card p-3.5"
                          >
                            <h2 className={cn("text-[13px] font-semibold", tone)}>{name}</h2>
                            {list.length ? (
                              list.map(([t, cid]) => (
                                <p key={cid} className="text-[15px] leading-snug">
                                  {t} {cite(cid)}
                                </p>
                              ))
                            ) : (
                              <p className="text-[15px] text-muted-foreground">Nothing found</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {memo && <CompareMemo memo={memo} run={run} cite={cite} phone={phone} />}
                  {d && c.opts && !memo && (
                    <div className={cn("flex flex-col gap-3.5 rounded-[26px] p-[22px]", K.wash)}>
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-[26px] font-bold tracking-tight text-merged">
                          {c.opts[d.best]}
                        </span>
                        {d.close >= 0 && (
                          <span className="inline-flex h-[26px] items-center rounded-full bg-warning/16 px-2.5 text-[13px] font-semibold text-warning-ink">
                            Close call with {c.opts[d.close]}
                          </span>
                        )}
                      </span>
                      <p className={cn("leading-snug tracking-tight", sum)}>
                        {c.sumSegs ? run(c.sumSegs) : c.sum}
                      </p>
                      {c.crit && <ScoreTable opts={c.opts} crit={c.crit} best={d.best} />}
                    </div>
                  )}
                  {m.kind === "review" && (
                    <div className={cn("flex flex-col gap-3 rounded-[26px] p-[22px]", K.wash)}>
                      <span className="font-mono text-sm text-warning-ink">{c.funnel}</span>
                      <p className={cn("leading-snug tracking-tight", sum)}>{c.sum}</p>
                    </div>
                  )}
                  {m.kind === "visit" && (
                    <div className={cn("flex flex-col gap-3.5 rounded-[26px] p-[22px]", K.wash)}>
                      <p className={cn("leading-snug tracking-tight", sum)}>
                        {c.sumSegs ? run(c.sumSegs) : c.sum}
                      </p>
                      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2">
                        {(c.visit ?? []).map(([t, holds]) => (
                          <span
                            key={t}
                            className="flex flex-col gap-0.5 rounded-2xl bg-card px-3.5 py-3"
                          >
                            <span className="text-sm font-semibold">{t}</span>
                            <span className="text-[13px] leading-snug text-foreground/70">
                              {holds}
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {(learn || (m.kind === "compare" && !d)) && c.sum && (
                    <div className={cn("rounded-[26px] p-[22px]", K.wash)}>
                      <p className={cn("leading-snug tracking-tight", sum)}>{c.sum}</p>
                    </div>
                  )}
                  {!memo &&
                    c.secs.map(([t, segs], i) => (
                      <section key={`${i}${t}`} className="flex flex-col gap-2">
                        <h2 className="flex items-baseline gap-2.5 text-xl font-semibold tracking-tight">
                          <span className="font-mono text-[13px] font-normal text-muted-foreground">
                            {i + 1}
                          </span>
                          {t}
                        </h2>
                        <p className="text-[17px] leading-relaxed text-foreground/90">
                          {run(segs)}
                        </p>
                      </section>
                    ))}
                </>
              )}

              {!isMade && (
                <MakePanel name={fmt} making={making === fmt} onMake={() => onMake(fmt)} />
              )}

              {fmt === "Quiz" &&
                isMade &&
                (c.quiz ?? []).map(([q, opts, ans], qi) => {
                  const key = m.id + qi
                  const pk = picked[key]
                  const shown = pk !== undefined
                  return (
                    <div key={q} className="flex flex-col gap-2">
                      <h2 className="text-[17px] leading-snug font-semibold">
                        <span className="mr-2 font-mono text-[13px] font-normal text-muted-foreground">
                          {qi + 1}
                        </span>
                        {q}
                      </h2>
                      {opts.map((o, oi) => {
                        const right = shown && oi === ans
                        const wrong = shown && pk === oi && oi !== ans
                        return (
                          <button
                            key={o}
                            type="button"
                            onClick={() => onPick(key, oi)}
                            className={cn(
                              "flex min-h-12 items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left text-[15px]",
                              right
                                ? "bg-primary/12 ring-[1.5px] ring-primary dark:bg-success/15 dark:ring-success"
                                : wrong
                                  ? "bg-destructive/8 ring-[1.5px] ring-destructive/50"
                                  : "bg-muted/60 hover:bg-accent",
                            )}
                          >
                            <span className="flex-1">{o}</span>
                            {right && (
                              <span className={cn("text-[13px] font-semibold", GREEN_TEXT)}>
                                Right
                              </span>
                            )}
                            {wrong && (
                              <span className="text-[13px] font-semibold text-destructive-ink">
                                Not quite
                              </span>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  )
                })}

              {fmt === "Glossary" && isMade && (
                <dl className="flex flex-col gap-0.5">
                  {(c.gloss ?? []).map(([t, says, cid]) => (
                    <div key={t} className="flex flex-col gap-1 border-b border-border py-3.5">
                      <dt className="text-[17px] font-semibold">{t}</dt>
                      <dd className="text-[15px] leading-normal text-foreground/80">
                        {says} {cite(cid)}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>

            <aside className="flex flex-col gap-3">
              <SideCard>
                <h2 className="text-[15px] font-semibold">Sources</h2>
                {sources.slice(0, 4).map((s, i) => (
                  <SourceRow key={i} s={s} onOpen={() => onSource(s)} />
                ))}
                <span className="flex gap-1.5">
                  <PillButton className="bg-card" onClick={() => onSheet("sources")}>
                    See all
                  </PillButton>
                  {!shared && (
                    <PillButton className="bg-card" onClick={() => onSheet("stats")}>
                      Reading stats
                    </PillButton>
                  )}
                </span>
              </SideCard>
              {view.busy && !shared && (
                <span
                  className={cn(
                    "flex items-center gap-2.5 rounded-[22px] bg-primary/6 p-4 text-[15px] dark:bg-success/8",
                    GREEN_TEXT,
                  )}
                >
                  <LoaderCircleIcon aria-hidden className="size-[18px] motion-safe:animate-spin" />
                  {view.busy}
                </span>
              )}
              {view.missed && !view.busy && !shared && (
                <button
                  type="button"
                  onClick={() => onSheet("missed")}
                  className="flex flex-col gap-1 rounded-[22px] bg-info/7 p-4 text-left hover:bg-info/12"
                >
                  <span className="flex items-center gap-2 text-[15px] font-semibold text-info">
                    <CircleHelpIcon aria-hidden className="size-4" />
                    Missed something?
                  </span>
                  <span className="text-sm leading-normal text-foreground/80">
                    Name what it missed, and {bot.name} reads more and rewrites it.
                  </span>
                </button>
              )}
              {c.revs.length + revs.length > 0 && !shared && (
                <SideCard>
                  <h2 className="text-[15px] font-semibold">Versions</h2>
                  {[...c.revs, ...revs].map(([t, when], i, all) => (
                    <span key={`${t}${i}`} className="flex items-center gap-2.5">
                      <span
                        aria-hidden
                        className={cn(
                          "size-2 shrink-0 rounded-full",
                          i === all.length - 1
                            ? "bg-primary dark:bg-success"
                            : "bg-muted-foreground/40",
                        )}
                      />
                      <span className="flex-1 text-sm">{t}</span>
                      <span className="text-xs text-muted-foreground">{when}</span>
                    </span>
                  ))}
                </SideCard>
              )}
            </aside>
          </div>
        )}

        {shared && (
          <div className="flex items-center gap-3 rounded-[22px] bg-muted/50 p-4">
            <CoinFace coin={bot} size={36} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-[15px] font-semibold">Made with Gots</span>
              <span className="text-[13px] text-muted-foreground">
                Research that cites every claim
              </span>
            </span>
            <a
              href="https://hermesgots.dev"
              className="inline-flex h-11 shrink-0 items-center rounded-full bg-foreground px-4 text-sm font-medium whitespace-nowrap text-background"
            >
              Get Gots
            </a>
          </div>
        )}
      </div>
    </div>
  )
}

/** A format not made yet: what it is made from, and the one button that makes it. */
function MakePanel({
  name,
  making,
  onMake,
}: {
  name: string
  making: boolean
  onMake: () => void
}) {
  const it = name.toLowerCase()
  return making ? (
    <span
      className={cn(
        "flex items-center gap-2.5 rounded-[20px] bg-primary/6 p-[18px] text-[15px] dark:bg-success/8",
        GREEN_TEXT,
      )}
    >
      <LoaderCircleIcon aria-hidden className="size-[18px] motion-safe:animate-spin" />
      Making the {it}
    </span>
  ) : (
    <div className="flex flex-col items-start gap-2.5 rounded-3xl bg-muted/50 p-[22px]">
      <h2 className="text-lg font-semibold">Make a {it} from what was read</h2>
      <p className="text-[15px] leading-normal text-foreground/75">
        It uses the same sources and claims, so nothing is read again.
      </p>
      <PillButton dark size={44} onClick={onMake} className="px-5 text-[15px]">
        Make the {it}
      </PillButton>
    </div>
  )
}

/** A labelled row of choices on the brief and the outline. */
export function Choice({
  label,
  grid,
  role = "radiogroup",
  children,
}: {
  label: string
  grid?: boolean
  role?: "radiogroup" | "group"
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-semibold text-foreground/70">{label}</span>
      <div
        role={role}
        aria-label={label}
        className={grid ? "grid grid-cols-2 gap-2" : "flex flex-wrap gap-1.5"}
      >
        {children}
      </div>
    </div>
  )
}

/** A chip that is picked in ink: one of several, or ticked on its own. */
export function Chip({
  on,
  check,
  onClick,
  children,
}: {
  on: boolean
  check?: boolean
  onClick?: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      role={check ? "checkbox" : "radio"}
      aria-checked={on}
      onClick={onClick}
      className={cn(
        "inline-flex h-11 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium whitespace-nowrap",
        on ? "bg-foreground text-background" : "bg-muted text-foreground/80 hover:bg-accent",
      )}
    >
      {children}
    </button>
  )
}

/** One source: its kind's mark, its title, and where it is and what kind it is. */
export function SourceRow({
  s,
  onOpen,
  boxed,
}: {
  s: Content["src"][string]
  onOpen?: () => void
  boxed?: boolean
}) {
  const [name, Icon] = sourceKind(s.kind)
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex gap-2.5 text-left",
        boxed
          ? "min-h-11 rounded-2xl bg-muted/60 px-3.5 py-3 hover:bg-accent"
          : "-mx-2 -my-1 min-h-[52px] rounded-xl px-2 py-1",
      )}
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-col gap-px">
        <span className={cn("leading-snug", boxed ? "text-[15px]" : "text-sm")}>{s.t}</span>
        <span className="text-xs text-muted-foreground">
          {s.site} · {name}
        </span>
      </span>
    </button>
  )
}

/** The sheets over a mission: a claim, sharing, Missed something?, a rewrite, stats, the menu. */
export function Sheets({
  m,
  c,
  sheet,
  claimId,
  share,
  missed,
  models,
  rewrite,
  coin,
  act,
  signedIn = false,
}: {
  m: Mission
  c: Content
  sheet: Sheet
  claimId: string
  share: Share
  missed: Missed
  /** The models a rewrite can use, after the bot's own: an id, a name and where it runs. */
  models?: [id: string, name: string, where: string][]
  /** The host can write a delivered guide again with another model. */
  rewrite: boolean
  coin?: Bot
  act: SheetActions
  /** Whether the reader is signed in, so a finished mission offers Share. */
  signedIn?: boolean
}) {
  const references = useResearchReferences()
  const { onSheet, onMore, onModel, onCopy, onSource, onDelete } = act
  const { days, incl, links } = share
  const { picks: miss, text: missText } = missed
  if (!sheet) return null
  const bot = (coin ?? botById(m.who)).name
  const close = () => onSheet(sheet === "unlink" ? "share" : "")
  const isDone = m.stage === "done"

  if (sheet === "claim") {
    const cl = c.cl[claimId]
    if (!cl) return null
    const src: Source = c.src[cl[1]] ?? {
      t: "A source no longer kept",
      site: "",
      kind: "articles",
      quote: "",
    }
    const quote = cl[2] ?? src.quote
    const used = c.secs
      .filter(([, segs]) =>
        segs.some(([, cid, more]) => cid === claimId || more?.includes(claimId)),
      )
      .map(([t]) => t)
    const paper = c.review?.papers.find((p) => p.id === cl[1])
    const reviewProvenance =
      paper?.level === "full"
        ? "Checked against full text"
        : paper?.level === "abstract"
          ? "Checked against the abstract"
          : paper?.level === "metadata"
            ? "Metadata only"
            : c.review
              ? "Reading depth not recorded"
              : undefined
    const verification = m.kind === "verify" ? c.verification : undefined
    const countedFor =
      verification?.parts.flatMap((part, i) =>
        part.for.includes(claimId) ? [`Supports part ${i + 1}`] : [],
      ) ?? []
    const countedAgainst =
      verification?.parts.flatMap((part, i) =>
        part.against.includes(claimId) ? [`Refutes part ${i + 1}`] : [],
      ) ?? []
    const counted = [...countedFor, ...countedAgainst]
    return (
      <PageSheet
        title={`Claim ${claimId.replace("c", "")}`}
        sub={
          cl[3]
            ? "Its page couldn’t be read again to check it"
            : (reviewProvenance ?? "Checked on the page it came from")
        }
        onClose={close}
      >
        <p className="text-lg leading-normal font-medium">{cl[0]}</p>
        <div className="flex flex-col gap-2 rounded-[18px] bg-muted/60 p-3.5">
          <SourceRow s={src} onOpen={src.url ? () => onSource(src) : undefined} />
          {quote && (
            <blockquote
              className={cn(
                "border-l-[3px] border-primary py-0.5 pl-3 text-[15px] leading-normal text-foreground/85 italic dark:border-success",
              )}
            >
              “{quote}”
            </blockquote>
          )}
        </div>
        <p className="text-[13px] text-muted-foreground">
          {verification
            ? counted.length
              ? counted.join(" · ")
              : "Not counted toward the verdict"
            : used.length
              ? `Used in “${used.join("”, “")}”`
              : (c.gloss ?? []).some(([, , id]) => id === claimId)
                ? "Used in the glossary"
                : c.review
                  ? "Extracted from this paper"
                  : "Used in the answer"}
        </p>
        {(src.url || !src.site.includes("/")) && src.site && (
          <PillButton
            dark
            size={44}
            onClick={() => onSource(src)}
            className="self-start px-5 text-[15px]"
          >
            Open the page
          </PillButton>
        )}
      </PageSheet>
    )
  }

  if (sheet === "share") {
    const what = share.include
    return (
      <PageSheet title="Share" sub="Read-only, for anyone with the link" onClose={close}>
        <Choice label="The link lasts">
          {SHARE_DAYS.map((d) => (
            <Chip key={d} on={days === d} onClick={() => share.change({ set: "days", days: d })}>
              {d} {d === 1 ? "day" : "days"}
            </Chip>
          ))}
        </Choice>
        {what && (
          <SwitchRow
            on={incl}
            label={`Include ${what}`}
            onChange={() => share.change({ set: "incl" })}
          />
        )}
        <PillButton
          dark
          size={44}
          onClick={() => share.change({ set: "link" })}
          disabled={share.making}
          className="h-12 text-[15px]"
        >
          {share.making ? (
            <LoaderCircleIcon aria-hidden className="size-4 motion-safe:animate-spin" />
          ) : (
            <LinkIcon aria-hidden className="size-4" />
          )}
          Create link
        </PillButton>
        {links.length > 0 && (
          <div className="flex flex-col gap-2">
            <h3 className="mt-1 text-[13px] font-semibold text-foreground/70">
              Links you’ve shared
            </h3>
            {links.map((l) => (
              <span
                key={l.id}
                className="flex items-center gap-2 rounded-2xl bg-muted/60 py-2.5 pr-2 pl-3.5"
              >
                <span className="flex flex-1 flex-col gap-px">
                  <span className="text-[15px] font-medium">
                    Link for {l.days} {l.days === 1 ? "day" : "days"}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Made {l.made} · {l.left}
                  </span>
                </span>
                <PillButton
                  size={44}
                  className="bg-card"
                  sound="none"
                  onClick={() => share.copy(l)}
                >
                  Copy
                </PillButton>
                <button
                  type="button"
                  aria-label="Delete this link"
                  onClick={() => share.change({ set: "unlink", id: l.id })}
                  className="inline-flex size-11 items-center justify-center rounded-full bg-card text-destructive-ink hover:bg-accent"
                >
                  <Trash2Icon aria-hidden className="size-[15px]" />
                </button>
              </span>
            ))}
          </div>
        )}
      </PageSheet>
    )
  }

  if (sheet === "missed") {
    const { sugg, room } = missed
    const asked = [...sugg.filter((_, i) => miss[i]), ...(missText.trim() ? [missText.trim()] : [])]
    const n = asked.length
    return (
      <PageSheet title="Missed something?" sub={m.title} onClose={close}>
        <p className="text-[15px] leading-normal text-foreground/80">
          Pick what it missed. {bot} reads more and writes a new version. This one stays until then.
        </p>
        {sugg.map((t, i) => {
          const on = Boolean(miss[i])
          return (
            <button
              key={t}
              type="button"
              role="checkbox"
              aria-checked={on}
              disabled={!on && n >= room}
              onClick={() => missed.change({ picks: { ...miss, [i]: !on } })}
              className={cn(
                "flex min-h-[52px] items-center gap-3 rounded-2xl px-3.5 py-2 text-left disabled:opacity-50",
                on ? "bg-info/8 ring-[1.5px] ring-info" : "bg-muted/60",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "inline-flex size-[22px] shrink-0 items-center justify-center rounded-[7px] text-background",
                  on ? "bg-info" : "bg-background ring-[1.5px] ring-border ring-inset",
                )}
              >
                {on && <CheckIcon aria-hidden className="size-[13px]" strokeWidth={3} />}
              </span>
              <span className="flex-1 text-[15px] leading-snug">{t}</span>
            </button>
          )
        })}
        <SheetField label="What didn’t it answer?">
          <textarea
            rows={2}
            placeholder="In your own words"
            value={missText}
            onChange={(e) => missed.change({ text: e.target.value })}
            className={cn(INPUT, "h-auto resize-none py-3 leading-snug")}
          />
        </SheetField>
        <span className="flex items-center gap-2.5">
          <span
            className={cn(
              "flex-1 font-mono text-[13px]",
              n > room ? "text-destructive-ink" : "text-muted-foreground",
            )}
          >
            {n} of {room}
          </span>
          <PillButton
            dark
            size={44}
            className="h-12 px-5 text-[15px]"
            disabled={!n || n > room}
            onClick={() => onMore(asked)}
          >
            Research these
          </PillButton>
        </span>
      </PageSheet>
    )
  }

  if (sheet === "models") {
    const rows: [string, string, string][] = [
      ["own", `${bot}’s model`, "Used now"],
      ...(models ?? []),
    ]
    return (
      <PageSheet
        title="Rewrite with another model"
        sub="Same sources and claims, written again"
        onClose={close}
      >
        <div role="radiogroup" aria-label="Model" className="flex flex-col gap-2">
          {rows.map(([id, name, where], i) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={i === 0}
              onClick={() => (i === 0 ? onSheet("") : onModel?.(id, name))}
              className={cn(
                "flex min-h-14 items-center gap-3 rounded-2xl px-3.5 py-2 text-left",
                i === 0
                  ? "bg-muted/60 ring-[1.5px] ring-foreground"
                  : "ring-1 ring-border hover:bg-accent",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "size-5 shrink-0 rounded-full border-foreground",
                  i === 0 ? "border-[5px]" : "border-[1.5px]",
                )}
              />
              <span className="flex flex-1 flex-col gap-px">
                <span className="text-[15px] font-medium">{name}</span>
                <span className="text-[13px] text-muted-foreground">{where}</span>
              </span>
            </button>
          ))}
        </div>
      </PageSheet>
    )
  }

  if (sheet === "stats")
    return (
      <PageSheet title="Reading stats" sub={m.title} onClose={close}>
        <div className="grid grid-cols-2 gap-2">
          {c.stats.map(([k, v]) => (
            <span key={k} className="flex flex-col gap-0.5 rounded-2xl bg-muted/60 p-3.5">
              <span className="text-[26px] font-semibold tracking-tight">{v}</span>
              <span className="text-[13px] text-foreground/70">{k}</span>
            </span>
          ))}
        </div>
      </PageSheet>
    )

  if (sheet === "sources")
    return (
      <PageSheet title={`${c.nsrc} sources`} sub={m.title} onClose={close}>
        {Object.values(c.src).map((s, i) => (
          <SourceRow key={i} s={s} boxed onOpen={() => onSource(s)} />
        ))}
      </PageSheet>
    )

  if (sheet === "menu")
    return (
      <OptionsMenu label="Mission options" title={m.title} anchor={act.menu} onClose={close}>
        <ResearchReferencesRow
          checked={references}
          onToggle={() => {
            setResearchReferences(!references)
            void syncNow()
            close()
          }}
        />
        {isDone && (
          <>
            {signedIn && (
              <SheetRow icon={Share2Icon} title="Share" onClick={() => onSheet("share")} />
            )}
            <SheetRow icon={CopyIcon} title="Copy as Markdown" sound="none" onClick={onCopy} />
            {(!c.review || c.stats.length > 0) && (
              <SheetRow
                icon={ChartColumnIcon}
                title="Reading stats"
                onClick={() => onSheet("stats")}
              />
            )}
            {/* Learn offers follow-up directly in its workspace; no duplicate menu action. */}
            {m.kind !== "learn" && missed.on && (
              <SheetRow
                icon={CircleHelpIcon}
                title="Missed something?"
                onClick={() => onSheet("missed")}
              />
            )}
            {rewrite && (
              <SheetRow
                icon={RotateCcwIcon}
                title="Rewrite with another model"
                onClick={() => onSheet("models")}
              />
            )}
          </>
        )}
        <SheetRow icon={Trash2Icon} title="Delete" danger onClick={() => onSheet("delete")} />
      </OptionsMenu>
    )

  const unlinking = sheet === "unlink"
  return (
    <AskOnce
      title={unlinking ? "Delete this link?" : "Delete this mission?"}
      body={
        unlinking
          ? "Anyone who has it can no longer open the mission."
          : "Its sources, claims and everything written from them go too."
      }
      yes="Delete"
      no="Keep it"
      onYes={unlinking ? () => share.change({ set: "unlinked" }) : onDelete}
      onNo={close}
    />
  )
}

/** A setting that is on or off, on one line, with the app's own switch. */
export function SwitchRow({
  on,
  label,
  onChange,
}: {
  on: boolean
  label: string
  onChange: () => void
}) {
  return (
    <div className="flex min-h-[52px] items-center gap-3 rounded-2xl bg-muted/60 px-3.5">
      <span className="flex-1 text-[15px]">{label}</span>
      <Switch checked={on} onCheckedChange={() => onChange()} aria-label={label} />
    </div>
  )
}

/** How deep to read: an overview or a deep read. The board's brief and the app's forms both draw it. */
export function Depth({
  value,
  onChange,
}: {
  value: string
  onChange: (v: "overview" | "deep") => void
}) {
  return (
    <Choice label="How deep" grid>
      {(
        [
          ["overview", "Overview", "Fewer sources, quicker"],
          ["deep", "Deep", "More sources, takes longer"],
        ] as const
      ).map(([k, t, sub]) => {
        const on = value === k
        return (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(k)}
            className={cn(
              "flex flex-col gap-0.5 rounded-2xl px-3.5 py-3 text-left",
              on ? "bg-muted/60 ring-[1.5px] ring-foreground" : "ring-1 ring-border",
            )}
          >
            <span className="text-[15px] font-semibold">{t}</span>
            <span className="text-[13px] text-muted-foreground">{sub}</span>
          </button>
        )
      })}
    </Choice>
  )
}
