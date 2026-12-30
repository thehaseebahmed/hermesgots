/** A verification's stored verdict, its counted evidence and the search trail. Never rejudge it. */
import { ChevronRightIcon, SearchIcon, TriangleAlertIcon } from "lucide-react"
import { useRef, useState } from "react"
import type { Content, Verdict, Verification, VerifyPart } from "@/lib/research-plan"
import { cn } from "@/lib/utils"
import { dateWords } from "@/lib/format"
import { ResearchSegments, ResearchSources, ResearchVersions, SideCard } from "./research-parts"
import { GREEN_SOFT, GREEN_TEXT } from "./work-marks"
import { useDevice } from "./responsive"

export type VerifyMode = "Verdict" | "Evidence" | "Sources"
const modes: VerifyMode[] = ["Verdict", "Evidence", "Sources"]
const stanceNames: Record<NonNullable<VerifyPart["stance"]>, Verdict> = {
  supported: "Supported",
  refuted: "Refuted",
  disputed: "Disputed",
  thin: "Thin evidence",
  not_supported: "Not supported",
  cant_tell: "Can’t tell",
}
const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`
const unique = (ids: string[]) => [...new Set(ids)]
const stanceLabel = (part: VerifyPart) =>
  part.stance === "thin" && part.direction
    ? part.direction === "supports"
      ? "Thin evidence for"
      : "Thin evidence against"
    : part.stance
      ? stanceNames[part.stance]
      : "No part verdict recorded"

/** Compact, quiet status tags; the explanation, rather than the label, leads the answer. */
function VerifyTag({ verdict }: { verdict: Verdict }) {
  const tone =
    verdict === "Supported"
      ? cn(GREEN_SOFT, GREEN_TEXT)
      : verdict === "Refuted"
        ? "bg-destructive/10 text-destructive-ink"
        : verdict === "Partly supported" || verdict === "Thin evidence" || verdict === "Disputed"
          ? "bg-warning/16 text-warning-ink"
          : "bg-muted text-muted-foreground"
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center rounded-full px-1.5 text-xs font-semibold whitespace-nowrap",
        tone,
      )}
    >
      {verdict}
    </span>
  )
}

/** Keep the stance and independent-source counts together; the numbers express direction. */
function PartMeta({ part }: { part: VerifyPart }) {
  return (
    <span data-verify-part-meta className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1">
      {part.stance ? (
        <VerifyTag verdict={stanceNames[part.stance]} />
      ) : (
        <span className="text-xs text-muted-foreground">No part verdict recorded</span>
      )}
      <span className="text-xs text-muted-foreground">
        {part.supporting !== undefined && (
          <span className="whitespace-nowrap">
            <span className="font-semibold text-foreground tabular-nums">{part.supporting}</span>{" "}
            for{" "}
          </span>
        )}
        {part.refuting !== undefined && (
          <span className="whitespace-nowrap">
            <span className="font-semibold text-foreground tabular-nums">{part.refuting}</span>{" "}
            against{" "}
          </span>
        )}
        {part.supporting !== undefined || part.refuting !== undefined ? (
          <span className="whitespace-nowrap">independent sources</span>
        ) : (
          <span>Source counts not recorded</span>
        )}
      </span>
    </span>
  )
}

function EvidenceRow({
  id,
  content,
  verification,
  group,
  scoped,
  onClaim,
}: {
  id: string
  content: Content
  verification: Verification
  group: "for" | "against" | "other"
  scoped: boolean
  onClaim: (id: string) => void
}) {
  const claim = content.cl[id]
  if (!claim)
    return (
      <p className="border-t border-border py-3 text-sm text-muted-foreground">
        Evidence {id} is no longer available.
      </p>
    )
  const source = content.src[claim[1]]
  const finding = verification.findings.find((f) => f.id === id)
  const part = verification.parts.find((p) => p.part === finding?.part)
  return (
    <button
      type="button"
      onClick={() => onClaim(id)}
      className="flex min-h-11 w-full items-center gap-3 border-t border-border py-3 text-left hover:bg-accent/40"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="leading-relaxed font-medium wrap-anywhere">{claim[0]}</span>
        <span className="text-xs leading-relaxed wrap-anywhere text-muted-foreground">
          {source?.t ?? "Source no longer kept"}
          {source?.site ? ` · ${source.site}` : ""}
        </span>
        <span className="flex flex-wrap gap-x-2 gap-y-1 text-xs leading-relaxed">
          <span
            className={cn("font-medium", claim[3] ? "text-warning-ink" : "text-muted-foreground")}
          >
            {claim[3] ? "Not checked" : "Checked on its page"}
          </span>
          {group === "other" && (
            <span className="text-muted-foreground">
              {scoped ? "Not counted for this part" : "Not counted toward the verdict"}
            </span>
          )}
          {part && (
            <span className="text-muted-foreground">
              Part {verification.parts.indexOf(part) + 1}
            </span>
          )}
        </span>
      </span>
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  )
}

function SearchTrail({
  verification,
  content,
  onClaim,
}: {
  verification: Verification
  content: Content
  onClaim: (id: string) => void
}) {
  const lanes = ["for", "against"] as const
  return (
    <SideCard>
      <section className="flex flex-col gap-2" aria-label="Search trail">
        <h2 className="font-semibold">How it was checked</h2>
        {verification.strictness && (
          <span className="text-xs text-muted-foreground">
            Source preference:{" "}
            {verification.strictness === "reputable" ? "Reputable only" : "Any source"}
          </span>
        )}
        {verification.original && verification.original !== verification.restatement && (
          <details className="group min-w-0 border-t border-border">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
              Original wording
              <ChevronRightIcon className="size-4 shrink-0 group-open:rotate-90" aria-hidden />
            </summary>
            <p className="pb-3 text-sm wrap-anywhere whitespace-pre-wrap">
              {verification.original}
            </p>
          </details>
        )}
        {verification.terms.length > 0 && (
          <p className="text-sm">Taken literally: {verification.terms.join(" · ")}</p>
        )}
        {lanes.map((lane) => {
          const findings = verification.findings.filter((f) => f.lane === lane)
          const queries = verification.searches?.[lane]
          return (
            <details key={lane} className="group min-w-0 border-t border-border">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 py-2 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">
                    Search {lane === "for" ? "for" : "against"} the claim
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {queries
                      ? `${queries.length} ${queries.length === 1 ? "query" : "queries"}`
                      : "Search history unavailable"}
                    {" · "}
                    {plural(findings.length, "finding")}
                  </span>
                </span>
                <ChevronRightIcon className="size-4 shrink-0 group-open:rotate-90" aria-hidden />
              </summary>
              {queries?.length ? (
                <ul className="flex flex-col gap-2 pb-3">
                  {queries.map((q, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm text-muted-foreground">
                      <SearchIcon className="mt-1 size-3.5 shrink-0" aria-hidden />
                      <span className="min-w-0 wrap-anywhere">{q}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="pb-3 text-sm text-muted-foreground">
                  {queries ? "No queries recorded." : "Search history was not returned."}
                </p>
              )}
              {findings.map(
                (f) =>
                  content.cl[f.id] && (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => onClaim(f.id)}
                      className="flex min-h-11 w-full items-center gap-2 border-t border-border py-2 text-left text-sm"
                    >
                      <span className="min-w-0 flex-1 wrap-anywhere">{content.cl[f.id]![0]}</span>
                      <ChevronRightIcon className="size-4 shrink-0" aria-hidden />
                    </button>
                  ),
              )}
            </details>
          )
        })}
      </section>
    </SideCard>
  )
}

export function VerifyWorkspace({
  content,
  verification,
  verdict,
  initialMode = "Verdict",
  references = false,
  onClaim,
  onSource,
}: {
  content: Content
  verification: Verification
  verdict: Verdict
  initialMode?: VerifyMode
  references?: boolean
  onClaim: (id: string) => void
  onSource?: (id: string) => void
}) {
  const device = useDevice()
  const phone = device === "phone"
  const tabsRef = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState<VerifyMode>(initialMode)
  const [partId, setPartId] = useState("")
  const mode = !phone && selected === "Sources" ? "Verdict" : selected
  const parts = verification.parts
  // The host's reason can be a generic count. Name a decisive part using its exact stored
  // wording, without inventing a prose conclusion or restating the whole claim.
  const keyPart = parts.find((p) =>
    verdict === "Partly supported"
      ? p.stance === "supported"
      : verdict === "Refuted"
        ? p.stance === "refuted"
        : verdict === "Disputed"
          ? p.stance === "disputed"
          : verdict === "Thin evidence"
            ? p.stance === "thin"
            : false,
  )
  const caveat =
    verdict === "Partly supported"
      ? parts.find((p) => p.stance && p.stance !== "supported")
      : undefined
  const selectedPart = parts.find((p) => p.part === partId)
  const scoped = selectedPart ? [selectedPart] : parts
  const forIds = unique(scoped.flatMap((p) => p.for))
  const againstIds = unique(scoped.flatMap((p) => p.against))
  const counted = new Set([...forIds, ...againstIds])
  const otherIds = unique(
    verification.findings
      .filter(
        (f) =>
          !counted.has(f.id) &&
          (!selectedPart ||
            f.part === selectedPart.part ||
            f.judgedParts.includes(selectedPart.part)),
      )
      .map((f) => f.id),
  )
  const sources = (
    <div className="flex min-w-0 flex-col gap-5">
      <ResearchSources
        label="Verification sources"
        noun="finding"
        content={content}
        onClaim={onClaim}
        onSource={onSource}
      />
      <ResearchVersions versions={content.revs} />
    </div>
  )
  const openEvidence = (id: string) => {
    setPartId(id)
    setSelected("Evidence")
    tabsRef.current?.scrollIntoView?.({ block: "start" })
  }
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div
        ref={tabsRef}
        role="tablist"
        aria-label="Verification workspace"
        className={cn("flex gap-1 rounded-full bg-muted p-1", phone ? "w-full" : "self-start")}
      >
        {modes
          .filter((m) => phone || m !== "Sources")
          .map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={mode === item}
              onClick={() => setSelected(item)}
              className={cn(
                "h-11 rounded-full px-3 text-sm font-semibold whitespace-nowrap",
                phone && "min-w-0 flex-1",
                mode === item
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:bg-accent",
              )}
            >
              {item}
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
          {mode === "Verdict" && (
            <>
              <SideCard className="gap-3">
                <div
                  data-verify-verdict-header
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <h2 className="text-sm font-semibold text-muted-foreground">TL;DR · Verdict</h2>
                  <VerifyTag verdict={verdict} />
                </div>
                {keyPart && (
                  <p className="text-lg leading-snug font-semibold wrap-anywhere">
                    {stanceLabel(keyPart)}: {keyPart.text}
                  </p>
                )}
                {caveat && (
                  <p className="text-sm leading-relaxed wrap-anywhere">
                    <span className="font-semibold">{stanceLabel(caveat)}:</span> {caveat.text}
                  </p>
                )}
                <p
                  className={cn(
                    "leading-relaxed",
                    keyPart ? "text-sm text-muted-foreground" : "text-lg",
                  )}
                >
                  {content.sum}
                </p>
                <span className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
                  {verification.independentSources !== undefined && (
                    <span>
                      {plural(verification.independentSources, "independent source")} counted
                    </span>
                  )}
                  {verification.uncheckedLeads !== undefined && verification.uncheckedLeads > 0 && (
                    <span className="flex items-center gap-1.5 text-warning-ink">
                      <TriangleAlertIcon className="size-3.5 shrink-0" aria-hidden />
                      {plural(verification.uncheckedLeads, "unchecked lead")}
                    </span>
                  )}
                  {verification.checkedAt && (
                    <span>
                      Checked{" "}
                      {dateWords(verification.checkedAt, undefined, {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </span>
                  )}
                </span>
              </SideCard>
              {parts.length > 0 && (
                <section aria-label="Claim breakdown" className="flex min-w-0 flex-col gap-3">
                  <h2 className="text-xl font-semibold">Claim breakdown</h2>
                  {parts.map((part) => (
                    <button
                      key={part.part}
                      type="button"
                      onClick={() => openEvidence(part.part)}
                      className="grid min-h-11 min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-[22px] bg-muted/50 p-4 text-left hover:bg-accent"
                    >
                      <span className="leading-snug font-semibold wrap-anywhere">{part.text}</span>
                      <ChevronRightIcon
                        className="size-5 shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                      <span className="col-span-2 min-w-0">
                        <PartMeta part={part} />
                      </span>
                    </button>
                  ))}
                </section>
              )}
              {verification.change.length > 0 && (
                <SideCard>
                  <h2 className="font-semibold">What would change this</h2>
                  {verification.change.map((p, i) => (
                    <p key={i} className="leading-relaxed">
                      <ResearchSegments
                        segs={p}
                        claims={content.cl}
                        references={references}
                        warnMissing
                        onClaim={onClaim}
                      />
                    </p>
                  ))}
                </SideCard>
              )}
              <SearchTrail verification={verification} content={content} onClaim={onClaim} />
            </>
          )}
          {mode === "Evidence" && (
            <>
              <section aria-label="Filter evidence" className="flex flex-col gap-2">
                <h2 className="text-xl font-semibold">Evidence</h2>
                <div role="group" aria-label="Claim parts" className="flex flex-wrap gap-2">
                  {[
                    { id: "", name: "All parts" },
                    ...parts.map((p, i) => ({ id: p.part, name: `Part ${i + 1}` })),
                  ].map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      aria-pressed={partId === p.id}
                      data-sound="select"
                      onClick={() => setPartId(p.id)}
                      className={cn(
                        "min-h-11 rounded-full px-3 text-sm font-semibold whitespace-nowrap",
                        partId === p.id
                          ? "bg-foreground text-background"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
                {selectedPart && (
                  <SideCard className="gap-2">
                    <h3 className="font-semibold wrap-anywhere">{selectedPart.text}</h3>
                    <PartMeta part={selectedPart} />
                  </SideCard>
                )}
              </section>
              {(
                [
                  {
                    title: "Supports",
                    ids: forIds,
                    group: "for",
                    empty: "No checked evidence counted in support.",
                  },
                  {
                    title: "Refutes",
                    ids: againstIds,
                    group: "against",
                    empty: "No checked evidence counted against.",
                  },
                  {
                    title: "Other findings",
                    ids: otherIds,
                    group: "other",
                    empty: "No other findings recorded.",
                  },
                ] as const
              ).map(({ title, ids, group, empty }) => (
                <SideCard key={group} className="gap-2">
                  <section aria-label={title} className="flex min-w-0 flex-col gap-1">
                    <h3 className="flex flex-wrap items-baseline gap-2 font-semibold">
                      {title}
                      <span className="text-xs font-normal text-muted-foreground">
                        {plural(ids.length, "finding")}
                      </span>
                    </h3>
                    {group === "other" && (
                      <p className="text-sm text-muted-foreground">
                        Context, unchecked leads, or evidence that did not count on either side.
                      </p>
                    )}
                    {ids.length ? (
                      ids.map((id) => (
                        <EvidenceRow
                          key={id}
                          id={id}
                          group={group}
                          scoped={Boolean(selectedPart)}
                          content={content}
                          verification={verification}
                          onClaim={onClaim}
                        />
                      ))
                    ) : (
                      <p className="py-2 text-sm text-muted-foreground">{empty}</p>
                    )}
                  </section>
                </SideCard>
              ))}
            </>
          )}
          {mode === "Sources" && sources}
        </div>
        {!phone && <aside className="min-w-0">{sources}</aside>}
      </div>
    </div>
  )
}
