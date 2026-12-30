/** Explore the delivered narrative review; no new search, screening, synthesis or quality score. */
import { CheckIcon, ChevronRightIcon, CopyIcon, SearchIcon, XIcon } from "lucide-react"
import { useRef, useState } from "react"
import type {
  Content,
  PaperField,
  PaperLevel,
  PaperMeta,
  ReviewDetails,
  Seg,
} from "@/lib/research-plan"
import { dateWords } from "@/lib/format"
import { copyText, useCopied } from "@/lib/copied"
import { cn } from "@/lib/utils"
import { PillButton } from "./page-frame"
import { ResearchSegments, ResearchVersions, SideCard } from "./research-parts"
import { useDevice } from "./responsive"
import { GREEN_SOFT, GREEN_TEXT } from "./work-marks"

export type ReviewMode = "Findings" | "Papers" | "Method"
type Paper = ReviewDetails["papers"][number]
type Group = "Included" | "Excluded" | "Not screened" | "All"
const modes: ReviewMode[] = ["Findings", "Papers", "Method"]
const groups: Group[] = ["Included", "Excluded", "Not screened", "All"]
const levels: Record<PaperLevel, string> = {
  full: "Full text",
  abstract: "Abstract only",
  metadata: "Metadata only",
}
const fieldNames: Record<PaperField, string> = {
  question: "Research question",
  design: "Study design",
  sample: "Sample",
  finding: "Findings",
  limitation: "Limitations",
}
const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`
const included = (p: PaperMeta) => p.screening === "include" || p.screening === "unsure"
const groupOf = (p: PaperMeta, group: Group) =>
  group === "All" ||
  (group === "Included" && included(p)) ||
  (group === "Excluded" && p.screening === "exclude") ||
  (group === "Not screened" && (p.screening === "unscreened" || p.screening === "found"))
const screeningName = (p: PaperMeta) =>
  p.screening === "include"
    ? "Included"
    : p.screening === "unsure"
      ? "Included · unsure"
      : p.screening === "exclude"
        ? "Excluded"
        : p.screening === "found" || p.screening === "unscreened"
          ? "Not screened"
          : "Screening not recorded"

function Tag({
  children,
  tone = "neutral",
}: {
  children: string
  tone?: "green" | "warning" | "neutral"
}) {
  return (
    <span
      className={cn(
        "inline-flex min-h-6 items-center rounded-full px-2 text-xs font-medium",
        tone === "green"
          ? cn(GREEN_SOFT, GREEN_TEXT)
          : tone === "warning"
            ? "bg-warning/16 text-warning-ink"
            : "bg-muted text-muted-foreground",
      )}
    >
      {children}
    </span>
  )
}
function ReadingTag({ paper }: { paper: PaperMeta }) {
  return paper.level ? (
    <Tag tone={paper.level === "full" ? "green" : "neutral"}>{levels[paper.level]}</Tag>
  ) : null
}
function Stat({ label, value, onClick }: { label: string; value?: number; onClick?: () => void }) {
  const words = (
    <>
      <span className="text-xl font-semibold tabular-nums">{value ?? "—"}</span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </>
  )
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-11 min-w-0 flex-col items-start gap-0.5 rounded-2xl bg-background p-3 text-left hover:bg-accent"
    >
      {words}
    </button>
  ) : (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-2xl bg-background p-3">{words}</div>
  )
}

function EvidenceBase({
  review,
  browse,
  method,
  methodView = false,
}: {
  review: ReviewDetails
  browse: (group: Group) => void
  method?: () => void
  methodView?: boolean
}) {
  const f = review.funnel
  const phone = useDevice() === "phone"
  return (
    <SideCard className="gap-3">
      <h2 className="font-semibold">{methodView ? "Reading depth" : "Evidence base"}</h2>
      {!methodView &&
        (phone ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="min-h-11 rounded-full bg-background px-3 text-sm font-medium hover:bg-accent"
              onClick={() => browse("All")}
            >
              {f?.found ?? "—"} found
            </button>
            <button
              type="button"
              className="min-h-11 rounded-full bg-background px-3 text-sm font-medium hover:bg-accent"
              onClick={() => browse("Included")}
            >
              {f?.included ?? "—"} included
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Papers found" value={f?.found} onClick={() => browse("All")} />
            <Stat label="Included" value={f?.included} onClick={() => browse("Included")} />
          </div>
        ))}
      <div
        className={cn(
          "flex gap-2 text-sm text-muted-foreground",
          phone ? "flex-wrap gap-x-3" : "flex-col",
        )}
      >
        {(["full", "abstract", "metadata"] as const).map((level) => (
          <div
            key={level}
            className={cn(
              "flex items-center gap-1",
              phone ? "flex-row-reverse" : "justify-between gap-2",
            )}
          >
            <span>{levels[level]}</span>
            <span className="font-semibold text-foreground tabular-nums">
              {review.read?.[level] ?? "—"}
            </span>
          </div>
        ))}
      </div>
      {!phone && review.read?.abstract !== undefined && review.read.abstract > 0 && (
        <p className="text-xs text-muted-foreground">
          Abstract-only findings come from summaries, not the full paper.
        </p>
      )}
      {!methodView && f?.unsure !== undefined && f.unsure > 0 && (
        <p className="text-xs text-warning-ink">
          {plural(f.unsure, "paper")} included with screening uncertainty.
        </p>
      )}
      {method && (
        <button
          type="button"
          className="flex min-h-11 items-center justify-between gap-2 border-t border-border text-left text-sm font-medium"
          onClick={method}
        >
          See the method <ChevronRightIcon className="size-4 shrink-0" aria-hidden />
        </button>
      )}
    </SideCard>
  )
}

/** The stored theme IDs/claim IDs connect a theme to actual papers; no text similarity guess. */
function themePaperIds(theme: ReviewDetails["themes"][number], content: Content) {
  const ids = [
    ...theme.claims,
    ...theme.paragraphs.flatMap((p) => p.flatMap(([, claim, more]) => [claim, ...(more ?? [])])),
  ]
  return new Set(ids.flatMap((id) => (content.cl[id] ? [content.cl[id][1]] : [])))
}

function PaperRow({
  paper,
  content,
  review,
  onClaim,
  onSource,
}: {
  paper: Paper
  content: Content
  review: ReviewDetails
  onClaim: (id: string) => void
  onSource: (id: string) => void
}) {
  const source = content.src[paper.id]
  const claims = Object.entries(content.cl).filter(([, c]) => c[1] === paper.id)
  const ref = review.references.find((r) => r.source === paper.id)
  const unclassified = claims.filter(([id]) => !review.fields[id])
  return (
    <details className="group min-w-0 rounded-[22px] bg-muted/50 p-4">
      <summary className="flex min-h-11 cursor-pointer list-none items-start gap-3 text-left [&::-webkit-details-marker]:hidden">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <h3 className="leading-snug font-semibold wrap-anywhere">
            {source?.t || "Paper no longer kept"}
          </h3>
          <p className="text-xs leading-relaxed wrap-anywhere text-muted-foreground">
            {[
              paper.authors.length
                ? paper.authors.slice(0, 2).join(", ") + (paper.authors.length > 2 ? " et al." : "")
                : "",
              paper.year,
              paper.venue,
            ]
              .filter(Boolean)
              .join(" · ") || "Publication details not recorded"}
          </p>
          <div className="flex flex-wrap gap-1.5">
            <Tag
              tone={
                paper.screening === "unsure"
                  ? "warning"
                  : paper.screening === "include"
                    ? "green"
                    : "neutral"
              }
            >
              {screeningName(paper)}
            </Tag>
            <ReadingTag paper={paper} />
            {included(paper) && !paper.level && <Tag>Reading depth not recorded</Tag>}
            {paper.preprint && <Tag tone="warning">Preprint</Tag>}
          </div>
          {paper.reason && (
            <p className="text-sm leading-snug wrap-anywhere text-muted-foreground">
              {paper.reason}
            </p>
          )}
        </div>
        <ChevronRightIcon
          className="mt-1 size-4 shrink-0 text-muted-foreground group-open:rotate-90"
          aria-hidden
        />
      </summary>
      <div className="mt-3 flex min-w-0 flex-col gap-3 border-t border-border pt-3">
        {paper.failedCriterion && (
          <p className="text-sm wrap-anywhere">
            <span className="font-semibold">Criterion not met:</span> {paper.failedCriterion}
          </p>
        )}
        {paper.authors.length > 2 && (
          <p className="text-xs wrap-anywhere text-muted-foreground">{paper.authors.join(", ")}</p>
        )}
        {paper.doi && (
          <p className="text-xs wrap-anywhere text-muted-foreground">DOI: {paper.doi}</p>
        )}
        {source?.url && (
          <PillButton size={44} className="self-start" onClick={() => onSource(paper.id)}>
            Open paper
          </PillButton>
        )}
        {paper.dropped !== undefined && paper.dropped > 0 && (
          <p className="text-xs text-warning-ink">
            {plural(paper.dropped, "extracted field")} omitted because its quotation could not be
            verified.
          </p>
        )}
        {claims.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {included(paper)
              ? "No checked fields retained for this paper."
              : "No extracted evidence for this paper."}
          </p>
        )}
        {([...(Object.keys(fieldNames) as PaperField[]), "other"] as const).map((field) => {
          const rows =
            field === "other" ? unclassified : claims.filter(([id]) => review.fields[id] === field)
          if (!rows.length) return null
          return (
            <section key={field} className="flex flex-col gap-1">
              <h4 className="text-xs font-semibold text-muted-foreground">
                {field === "other" ? "Other recorded fields" : fieldNames[field]}
              </h4>
              {rows.map(([id, c]) => (
                <button
                  key={id}
                  type="button"
                  className="flex min-h-11 items-center gap-2 rounded-xl bg-background px-3 py-2 text-left text-sm hover:bg-accent"
                  onClick={() => onClaim(id)}
                >
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    {c[0]}
                    {c[3] && <span className="block text-xs text-warning-ink">Not checked</span>}
                  </span>
                  <ChevronRightIcon aria-hidden className="size-4 shrink-0" />
                </button>
              ))}
            </section>
          )
        })}
        {ref && (
          <p className="text-xs leading-relaxed wrap-anywhere text-muted-foreground">{ref.text}</p>
        )}
      </div>
    </details>
  )
}

function Disagreement({
  pair,
  content,
  review,
  onClaim,
}: {
  pair: ReviewDetails["disagreements"][number]
  content: Content
  review: ReviewDetails
  onClaim: (id: string) => void
}) {
  return (
    <SideCard>
      {pair.about && <h3 className="font-semibold wrap-anywhere">{pair.about}</h3>}
      <div className="grid min-w-0 gap-2">
        {[pair.a, pair.b].map((id, i) => {
          const c = content.cl[id]
          const paper = c && review.papers.find((p) => p.id === c[1])
          if (!c)
            return (
              <p key={i} className="text-sm text-muted-foreground">
                Recorded finding no longer available.
              </p>
            )
          return (
            <button
              key={i}
              type="button"
              className="flex min-h-11 min-w-0 items-center gap-2 rounded-2xl bg-background p-3 text-left hover:bg-accent"
              onClick={() => onClaim(id)}
            >
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-sm font-medium wrap-anywhere">{c[0]}</span>
                <span className="text-xs wrap-anywhere text-muted-foreground">
                  {content.src[c[1]]?.t ?? "Source no longer kept"}
                </span>
                {paper && (
                  <span className="self-start">
                    <ReadingTag paper={paper} />
                  </span>
                )}
              </span>
              <ChevronRightIcon aria-hidden className="size-4 shrink-0" />
            </button>
          )
        })}
      </div>
    </SideCard>
  )
}

function ReviewMethodView({
  review,
  browse,
  versions,
}: {
  review: ReviewDetails
  browse: (group: Group) => void
  versions: Content["revs"]
}) {
  const f = review.funnel
  const m = review.method
  const phone = useDevice() === "phone"
  const { copied, noteCopied } = useCopied()
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <SideCard>
        <h2 className="font-semibold">Screening</h2>
        <div className="grid grid-cols-2 gap-2">
          <Stat label="Unique papers found" value={f?.found} onClick={() => browse("All")} />
          <Stat label="Screened" value={f?.screened} />
          <Stat label="Included" value={f?.included} onClick={() => browse("Included")} />
          <Stat label="Not screened" value={f?.unscreened} onClick={() => browse("Not screened")} />
        </div>
        {f?.duplicates !== undefined && f.duplicates > 0 && (
          <p className="text-sm text-muted-foreground">
            {plural(f.duplicates, "duplicate")} removed before screening.
          </p>
        )}
        {f?.unsure !== undefined && f.unsure > 0 && (
          <p className="text-sm text-muted-foreground">
            {plural(f.unsure, "paper")} included despite uncertain eligibility.
          </p>
        )}
        {f?.excluded !== undefined && (
          <section
            className="flex flex-col gap-2 border-t border-border pt-3"
            aria-label="Exclusion reasons"
          >
            <button
              type="button"
              onClick={() => browse("Excluded")}
              className="flex min-h-11 items-center justify-between gap-2 text-left font-semibold"
            >
              Excluded papers <ChevronRightIcon aria-hidden className="size-4 shrink-0" />
            </button>
            {f.excluded.length ? (
              f.excluded.map(([reason, n]) => (
                <div key={reason} className="flex min-w-0 justify-between gap-2 text-sm">
                  <span className="wrap-anywhere">{reason}</span>
                  <span className="font-semibold tabular-nums">{n}</span>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">No exclusions recorded.</p>
            )}
          </section>
        )}
      </SideCard>
      {phone && (
        <SideCard>
          <h2 className="font-semibold">Reading depth</h2>
          <div className="grid grid-cols-3 gap-2">
            {(["full", "abstract", "metadata"] as const).map((level) => (
              <Stat key={level} label={levels[level]} value={review.read?.[level]} />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            How much of each included paper was available to read.
          </p>
        </SideCard>
      )}
      <SideCard>
        <h2 className="font-semibold">Search and eligibility</h2>
        {m ? (
          <>
            <dl className="grid gap-2 text-sm">
              {m.index && (
                <>
                  <dt className="text-muted-foreground">Index</dt>
                  <dd className="font-medium wrap-anywhere">{m.index}</dd>
                </>
              )}
              {f?.searchedAt && (
                <>
                  <dt className="text-muted-foreground">Searched</dt>
                  <dd className="font-medium">
                    {dateWords(new Date(f.searchedAt), undefined, {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </dd>
                </>
              )}
              {m.field && (
                <>
                  <dt className="text-muted-foreground">Field</dt>
                  <dd className="font-medium wrap-anywhere">{m.field}</dd>
                </>
              )}
              {(m.fromYear || m.toYear) && (
                <>
                  <dt className="text-muted-foreground">Publication years</dt>
                  <dd>
                    {m.fromYear ?? "Any year"} – {m.toYear ?? "Now"}
                  </dd>
                </>
              )}
              {m.cap !== undefined && (
                <>
                  <dt className="text-muted-foreground">Paper limit</dt>
                  <dd>{m.cap}</dd>
                </>
              )}
              {m.preprints !== undefined && (
                <>
                  <dt className="text-muted-foreground">Preprints</dt>
                  <dd>{m.preprints ? "Allowed" : "Excluded"}</dd>
                </>
              )}
            </dl>
            {m.criteria && (
              <section className="flex flex-col gap-2 border-t border-border pt-3">
                <h3 className="font-semibold">Inclusion criteria</h3>
                {m.criteria.map((c, i) => (
                  <p key={i} className="text-sm wrap-anywhere">
                    {c}
                  </p>
                ))}
              </section>
            )}
            {m.queries && (
              <section className="flex flex-col gap-2 border-t border-border pt-3">
                <h3 className="font-semibold">Search queries</h3>
                {m.queries.map((q, i) => (
                  <p key={i} className="text-sm wrap-anywhere">
                    {q}
                  </p>
                ))}
              </section>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Search method was not recorded in this delivery.
          </p>
        )}
        {review.dropped !== undefined && review.dropped > 0 && (
          <p className="text-xs text-muted-foreground">
            {plural(review.dropped, "field")} omitted when its quotation could not be checked.
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Narrative review, not a systematic review. Reading depth is not a study-quality rating.
        </p>
      </SideCard>
      {phone && <ResearchVersions versions={versions} />}
      <SideCard>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">References</h2>
          {!!review.references.length && (
            <PillButton
              size={44}
              sound="none"
              onClick={() =>
                void copyText(review.references.map((r) => r.text).join("\n\n"), noteCopied)
              }
            >
              {copied ? (
                <CheckIcon className="size-4" aria-hidden />
              ) : (
                <CopyIcon className="size-4" aria-hidden />
              )}
              {copied ? "Copied" : "Copy references"}
            </PillButton>
          )}
        </div>
        {review.references.length ? (
          review.references.map((r, i) => (
            <p
              key={i}
              className="border-t border-border pt-2 text-sm leading-relaxed wrap-anywhere"
            >
              {r.text}
            </p>
          ))
        ) : (
          <p className="text-sm text-muted-foreground">No reference list recorded.</p>
        )}
      </SideCard>
    </div>
  )
}

export function ReviewWorkspace({
  content,
  review,
  mode,
  onMode,
  references = false,
  onClaim,
  onSource,
}: {
  content: Content
  review: ReviewDetails
  mode: ReviewMode
  onMode: (mode: ReviewMode) => void
  references?: boolean
  onClaim: (id: string) => void
  onSource: (id: string) => void
}) {
  const device = useDevice()
  const phone = device === "phone"
  const [group, setGroup] = useState<Group>(review.papers.some(included) ? "Included" : "All")
  const [theme, setTheme] = useState("")
  const [query, setQuery] = useState("")
  const [level, setLevel] = useState<PaperLevel | "">("")
  const tabs = useRef<HTMLDivElement>(null)
  const selectedTheme = review.themes.find((t) => t.id === theme)
  const themeIds = selectedTheme ? themePaperIds(selectedTheme, content) : undefined
  const open = (m: ReviewMode) => {
    onMode(m)
    tabs.current?.scrollIntoView?.({ block: "start" })
  }
  const browse = (g: Group, t = "") => {
    setGroup(g)
    setTheme(t)
    setQuery("")
    setLevel("")
    open("Papers")
  }
  const run = (p: Seg[]) => (
    <ResearchSegments segs={p} claims={content.cl} references={references} onClaim={onClaim} />
  )
  const excerpts = review.themes
    .slice(0, 2)
    .flatMap((t) => (t.paragraphs[0]?.length ? [t.paragraphs[0]] : []))
  const needle = query.trim().toLocaleLowerCase()
  const shown = review.papers.filter(
    (p) =>
      groupOf(p, group) &&
      (!themeIds || themeIds.has(p.id)) &&
      (!level || p.level === level) &&
      (!needle ||
        [content.src[p.id]?.t, p.venue, p.year, p.doi, ...p.authors]
          .join(" ")
          .toLocaleLowerCase()
          .includes(needle)),
  )
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div
        ref={tabs}
        role="tablist"
        aria-label="Literature review workspace"
        className={cn("flex gap-1 rounded-full bg-muted p-1", phone ? "w-full" : "self-start")}
      >
        {modes.map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => onMode(m)}
            className={cn(
              "h-11 rounded-full px-3 text-sm font-semibold whitespace-nowrap",
              phone && "min-w-0 flex-1",
              mode === m
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:bg-accent",
            )}
          >
            {m}
          </button>
        ))}
      </div>
      <div
        className={cn(
          "grid min-w-0 items-start gap-5",
          !phone &&
            (device === "tablet"
              ? "grid-cols-[minmax(0,1fr)_280px]"
              : "grid-cols-[minmax(0,1fr)_320px]"),
        )}
      >
        <div className="flex min-w-0 flex-col gap-5">
          {mode === "Findings" && (
            <>
              <SideCard className="gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-muted-foreground">TL;DR</h2>
                  <Tag>Narrative review</Tag>
                </div>
                {excerpts.length ? (
                  excerpts.map((paragraph, i) => (
                    <p key={i} className="leading-relaxed wrap-anywhere">
                      {run(paragraph)}
                    </p>
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No summary excerpts were recorded.
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  Opening excerpts from the review’s themes.
                </p>
              </SideCard>
              {phone && (
                <EvidenceBase review={review} browse={browse} method={() => open("Method")} />
              )}
              <section aria-label="Themes" className="flex min-w-0 flex-col gap-3">
                <h2 className="text-xl font-semibold">Themes</h2>
                {review.themes.map((t) => {
                  const linked = themePaperIds(t, content)
                  return (
                    <SideCard key={t.id}>
                      <h3 className="font-semibold wrap-anywhere">{t.title}</h3>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        {t.papers !== undefined && <span>{plural(t.papers, "paper")}</span>}
                        {t.full !== undefined && <span>{t.full} read in full</span>}
                      </div>
                      {t.paragraphs.map((p, i) => (
                        <p key={i} className="leading-relaxed wrap-anywhere">
                          {run(p)}
                        </p>
                      ))}
                      {linked.size > 0 && (
                        <button
                          type="button"
                          onClick={() => browse("All", t.id)}
                          className="flex min-h-11 items-center justify-between gap-2 border-t border-border text-left text-sm font-medium"
                        >
                          Explore papers for this theme{" "}
                          <ChevronRightIcon aria-hidden className="size-4 shrink-0" />
                        </button>
                      )}
                    </SideCard>
                  )
                })}
              </section>
              {!!review.disagreements.length && (
                <section aria-label="Disagreements" className="flex min-w-0 flex-col gap-3">
                  <h2 className="text-xl font-semibold">Where findings differ</h2>
                  {review.disagreements.map((d, i) => (
                    <Disagreement
                      key={i}
                      pair={d}
                      content={content}
                      review={review}
                      onClaim={onClaim}
                    />
                  ))}
                </section>
              )}
              {!!review.gaps.length && (
                <SideCard>
                  <h2 className="font-semibold">Research gaps</h2>
                  {review.gaps.map((p, i) => (
                    <p key={i} className="leading-relaxed wrap-anywhere">
                      {run(p)}
                    </p>
                  ))}
                </SideCard>
              )}
            </>
          )}
          {mode === "Papers" && (
            <section aria-label="Papers" className="flex min-w-0 flex-col gap-3">
              <h2 className="text-xl font-semibold">Papers</h2>
              {selectedTheme && (
                <div className="flex items-center gap-2 rounded-2xl bg-muted/50 p-3">
                  <span className="min-w-0 flex-1 text-sm wrap-anywhere">
                    Theme: {selectedTheme.title}
                  </span>
                  <button
                    aria-label="Clear theme filter"
                    type="button"
                    className="flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-accent"
                    onClick={() => setTheme("")}
                  >
                    <XIcon aria-hidden className="size-4" />
                  </button>
                </div>
              )}
              <div className="flex items-center gap-2 rounded-full bg-muted/50 px-3">
                <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <input
                  aria-label="Search papers"
                  placeholder="Search papers"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none"
                />
              </div>
              <div role="group" aria-label="Screening filter" className="flex flex-wrap gap-2">
                {groups.map((g) => (
                  <button
                    type="button"
                    key={g}
                    aria-pressed={group === g}
                    data-sound="select"
                    onClick={() => {
                      setGroup(g)
                      setLevel("")
                    }}
                    className={cn(
                      "min-h-11 rounded-full px-3 text-sm font-medium whitespace-nowrap",
                      group === g
                        ? "bg-foreground text-background"
                        : "bg-muted text-muted-foreground hover:bg-accent",
                    )}
                  >
                    {g} ·{" "}
                    {
                      review.papers.filter(
                        (p) => groupOf(p, g) && (!themeIds || themeIds.has(p.id)),
                      ).length
                    }
                  </button>
                ))}
              </div>
              {(group === "Included" || group === "All") && (
                <label className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  Reading depth{" "}
                  <select
                    aria-label="Reading depth"
                    value={level}
                    onChange={(e) => setLevel(e.target.value as PaperLevel | "")}
                    className="min-h-11 max-w-full rounded-xl border border-border bg-background px-3 text-foreground"
                  >
                    <option value="">All depths</option>
                    {Object.entries(levels).map(([v, label]) => (
                      <option key={v} value={v}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <p aria-live="polite" className="text-xs text-muted-foreground">
                {plural(shown.length, "paper")}
              </p>
              {shown.length ? (
                shown.map((p) => (
                  <PaperRow
                    key={p.id}
                    paper={p}
                    content={content}
                    review={review}
                    onClaim={onClaim}
                    onSource={onSource}
                  />
                ))
              ) : (
                <p className="rounded-2xl bg-muted/50 p-4 text-sm text-muted-foreground">
                  No papers match these filters.
                </p>
              )}
            </section>
          )}
          {mode === "Method" && (
            <ReviewMethodView review={review} browse={browse} versions={content.revs} />
          )}
        </div>
        {!phone && (
          <aside className="flex min-w-0 flex-col gap-3">
            <EvidenceBase
              review={review}
              browse={browse}
              method={mode === "Method" ? undefined : () => open("Method")}
              methodView={mode === "Method"}
            />
            <ResearchVersions versions={content.revs} />
          </aside>
        )}
      </div>
    </div>
  )
}
