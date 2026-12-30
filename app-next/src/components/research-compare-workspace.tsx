/** Interactive comparison using only delivered memo scores; the host verdict is immutable. */
import { ChevronRightIcon, MinusIcon, PlusIcon, TriangleAlertIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { compareScenario, type ScenarioOption } from "@/lib/compare-scenario"
import type { Content, Memo, Seg } from "@/lib/research-plan"
import { cn } from "@/lib/utils"
import { PageSheet, PillButton } from "./page-frame"
import { ResearchSegments, ResearchSources, SideCard } from "./research-parts"
import { useDevice } from "./responsive"

type CompareMode = "Decision" | "Scorecard" | "Sources"
const modes: CompareMode[] = ["Decision", "Scorecard", "Sources"]
const weightWords = [
  "",
  "Nice to have",
  "Matters a little",
  "Matters",
  "Matters a lot",
  "Matters most",
]

function Ranking({
  memo,
  ranking,
  leaders,
  title,
}: {
  memo: Memo
  ranking: ScenarioOption[]
  leaders: number[]
  title: string
}) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-3">
      {ranking.map((o) => (
        <div key={o.index} className="flex min-w-0 flex-col gap-1.5">
          <div className="flex min-w-0 items-baseline justify-between gap-3">
            <div className="min-w-0">
              <span
                className={cn(
                  "font-semibold wrap-anywhere",
                  leaders.includes(o.index) && "text-merged",
                )}
              >
                {memo.opts[o.index]}
              </span>
              {o.ruledOut && (
                <span className="ml-2 text-xs font-medium text-destructive-ink">Ruled out</span>
              )}
              {o.thin > 0 && (
                <span className="block text-xs text-warning-ink">
                  {o.thin} {o.thin === 1 ? "score" : "scores"} with thin evidence
                </span>
              )}
            </div>
            <span className="shrink-0 text-lg font-semibold tabular-nums">
              {o.total ?? "–"}
              <span className="text-xs font-normal text-muted-foreground">/100</span>
            </span>
          </div>
          <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                "h-full rounded-full",
                leaders.includes(o.index) ? "bg-merged" : "bg-foreground/30",
              )}
              style={{ width: `${o.total ?? 0}%` }}
            />
          </div>
        </div>
      ))}
    </section>
  )
}

export function CompareWorkspace({
  memo,
  content,
  initialMode = "Decision",
  initialWeights,
  references = false,
  onClaim,
  onSource,
}: {
  memo: Memo
  content: Content
  initialMode?: CompareMode
  initialWeights?: number[]
  references?: boolean
  onClaim: (id: string) => void
  onSource?: (id: string) => void
}) {
  const phone = useDevice() === "phone"
  const [selected, setSelected] = useState<CompareMode>(initialMode)
  const mode = !phone && selected === "Sources" ? "Decision" : selected
  const original = memo.rows.map((r) => r.weight)
  const [weights, setWeights] = useState(initialWeights ?? original)
  const [detail, setDetail] = useState<[number, number] | null>(null)
  const changed = weights.some((w, i) => w !== original[i])
  const scenario = compareScenario(memo, weights)
  const baseRanking: ScenarioOption[] = memo.opts.map((_, index) => ({
    index,
    total: memo.totals[index] ?? null,
    ruledOut: memo.out.some((o) => o.option === index),
    thin: memo.rows.filter(
      (r) => !r.cells[index] || r.cells[index]?.thin || r.cells[index]?.score === null,
    ).length,
  }))
  const baseLeaders = memo.best >= 0 ? [memo.best] : []
  const cite = (segs: Seg[]) => (
    <ResearchSegments segs={segs} claims={content.cl} references={references} onClaim={onClaim} />
  )
  const paras = (ps: Seg[][]): ReactNode =>
    ps.map((p, i) => (
      <p key={i} className="leading-relaxed">
        {cite(p)}
      </p>
    ))
  const scenarioTitle = scenario.allOut
    ? "Every option is ruled out"
    : scenario.incomplete
      ? "Not enough scores to rank"
      : scenario.leaders.length > 1
        ? "Tied on your priorities"
        : scenario.leaders.length === 1
          ? memo.opts[scenario.leaders[0]!]!
          : "No calculated leader"
  const detailRow = detail && memo.rows[detail[0]]
  const detailCell = detail && detailRow && detailRow.cells[detail[1]]
  const changeWeight = (i: number, delta: number) =>
    setWeights((current) =>
      current.map((w, j) => (j === i ? Math.max(1, Math.min(5, w + delta)) : w)),
    )
  const showScenario = () => (
    <SideCard className="gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Your priorities</h2>
        <PillButton size={44} disabled={!changed} onClick={() => setWeights(original)}>
          Reset
        </PillButton>
      </div>
      <div aria-live="polite" className="flex flex-col gap-1">
        <p className="text-xs font-medium text-muted-foreground">
          {changed ? "What-if ranking · original research unchanged" : "Original weights"}
        </p>
        <p className="text-2xl font-semibold tracking-tight wrap-anywhere">
          {changed ? scenarioTitle : memo.best >= 0 ? memo.opts[memo.best] : "No pick"}
        </p>
        {changed && scenario.leaders.length === 1 && scenario.margin !== null && (
          <p
            className={cn(
              "text-sm",
              scenario.margin <= 5 ? "text-warning-ink" : "text-muted-foreground",
            )}
          >
            {scenario.margin} {scenario.margin === 1 ? "point" : "points"} ahead
            {scenario.margin <= 5 ? " · Close call" : ""}
          </p>
        )}
        {changed && scenario.leaders.length > 1 && (
          <p className="text-sm text-muted-foreground">
            {scenario.leaders.map((i) => memo.opts[i]).join(" · ")}
          </p>
        )}
      </div>
      <Ranking
        memo={memo}
        ranking={changed ? scenario.ranking : baseRanking}
        leaders={changed ? scenario.leaders : baseLeaders}
        title="Calculated ranking"
      />
    </SideCard>
  )
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div
        role="tablist"
        aria-label="Comparison workspace"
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
          !phone && "grid-cols-[minmax(0,1fr)_250px]",
        )}
      >
        <div className="flex min-w-0 flex-col gap-5">
          {mode === "Decision" && (
            <>
              <SideCard className="gap-3 bg-merged/6">
                <h2 className="text-sm font-semibold text-muted-foreground">
                  TL;DR · Research recommendation
                </h2>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-3xl font-semibold tracking-tight wrap-anywhere text-merged">
                    {memo.best >= 0
                      ? memo.opts[memo.best]
                      : memo.opts.length &&
                          memo.opts.every((_, i) => memo.out.some((o) => o.option === i))
                        ? "Every option is ruled out"
                        : "No pick"}
                  </p>
                  {memo.best >= 0 && memo.totals[memo.best] != null && (
                    <span className="text-2xl font-semibold tabular-nums">
                      {memo.totals[memo.best]}
                      <span className="text-sm font-normal text-muted-foreground">/100</span>
                    </span>
                  )}
                </div>
                {memo.close >= 0 && (
                  <span className="self-start rounded-full bg-warning/16 px-3 py-1 text-sm font-medium text-warning-ink">
                    {memo.margin === 0
                      ? "Tied with"
                      : memo.margin === undefined
                        ? "Close call with"
                        : `Close call · ${memo.margin} ${memo.margin === 1 ? "point" : "points"} ahead of`}{" "}
                    {memo.opts[memo.close]}
                  </span>
                )}
                {paras(memo.verdict)}
              </SideCard>
              {changed ? (
                showScenario()
              ) : (
                <SideCard className="gap-3">
                  <h2 className="font-semibold">How the options rank</h2>
                  <Ranking
                    memo={memo}
                    ranking={baseRanking}
                    leaders={baseLeaders}
                    title="Original ranking"
                  />
                </SideCard>
              )}
              {memo.out.length > 0 && (
                <SideCard>
                  <h2 className="font-semibold">Ruled out</h2>
                  {memo.out.map((o, i) => (
                    <div key={i}>
                      <p className="font-medium">{memo.opts[o.option]}</p>
                      <p className="text-sm text-muted-foreground">
                        Can’t meet {memo.rows[o.row]?.name ?? "a requirement"}
                      </p>
                      {o.claim && content.cl[o.claim] && (
                        <PillButton size={44} onClick={() => onClaim(o.claim)}>
                          View evidence
                        </PillButton>
                      )}
                    </div>
                  ))}
                </SideCard>
              )}
              {memo.flip.length > 0 && (
                <SideCard>
                  <h2 className="font-semibold">What would change the pick</h2>
                  {paras(memo.flip)}
                </SideCard>
              )}
              {memo.cases.length > 0 && (
                <section aria-label="Option trade-offs" className="flex flex-col gap-1">
                  <h2 className="text-xl font-semibold">Option trade-offs</h2>
                  {memo.cases.map((c) => (
                    <details key={c.name} className="group min-w-0 border-b border-border">
                      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-2 py-2 font-semibold [&::-webkit-details-marker]:hidden">
                        <span className="min-w-0 wrap-anywhere">{c.name}</span>
                        <ChevronRightIcon
                          className="size-4 shrink-0 group-open:rotate-90"
                          aria-hidden
                        />
                      </summary>
                      <div className="flex flex-col gap-3 pb-4">
                        {paras(c.case)}
                        {c.answer.length > 0 && (
                          <>
                            <h3 className="text-sm font-semibold text-muted-foreground">
                              Against the alternatives
                            </h3>
                            {paras(c.answer)}
                          </>
                        )}
                      </div>
                    </details>
                  ))}
                </section>
              )}
              <p className="text-xs text-muted-foreground">
                Judged by {memo.judge ?? "the bot’s own model"}
              </p>
            </>
          )}
          {mode === "Scorecard" && (
            <>
              {showScenario()}
              <section aria-label="Criteria and scores" className="flex min-w-0 flex-col gap-3">
                <h2 className="text-xl font-semibold">Criteria and scores</h2>
                {memo.rows.map((row, ri) => (
                  <SideCard key={ri} className="gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <h3 className="font-semibold wrap-anywhere">{row.name}</h3>
                        <span className="text-sm text-muted-foreground">
                          {weightWords[weights[ri] ?? row.weight]}
                          {weights[ri] !== row.weight ? ` · Was ${row.weight}/5` : ""}
                        </span>
                      </div>
                      <div
                        className="flex shrink-0 items-center gap-1"
                        role="group"
                        aria-label={`${row.name} importance`}
                      >
                        <button
                          type="button"
                          aria-label={`Decrease ${row.name} importance`}
                          disabled={(weights[ri] ?? row.weight) <= 1}
                          onClick={() => changeWeight(ri, -1)}
                          className="grid size-11 place-items-center rounded-full bg-muted disabled:opacity-40"
                        >
                          <MinusIcon className="size-4" aria-hidden />
                        </button>
                        <span className="min-w-9 text-center font-mono text-sm tabular-nums">
                          {weights[ri] ?? row.weight}/5
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase ${row.name} importance`}
                          disabled={(weights[ri] ?? row.weight) >= 5}
                          onClick={() => changeWeight(ri, 1)}
                          className="grid size-11 place-items-center rounded-full bg-muted disabled:opacity-40"
                        >
                          <PlusIcon className="size-4" aria-hidden />
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(86px,1fr))] gap-2">
                      {memo.opts.map((name, ci) => {
                        const cell = row.cells[ci]
                        return (
                          <button
                            key={ci}
                            type="button"
                            aria-label={`${name}, ${row.name}: ${cell?.score == null ? "no score" : `${cell.score} of 10`}${cell?.thin ? ", thin evidence" : ""}`}
                            onClick={() => setDetail([ri, ci])}
                            className="flex min-h-20 min-w-0 flex-col justify-between gap-1.5 rounded-xl bg-muted/50 p-2 text-left hover:bg-accent"
                          >
                            <span className="text-xs font-medium wrap-anywhere">{name}</span>
                            <span className="flex items-center gap-1 text-lg font-semibold tabular-nums">
                              {cell?.score ?? "–"}
                              <span className="text-xs font-normal text-muted-foreground">/10</span>
                              {(!cell || cell.thin) && (
                                <TriangleAlertIcon
                                  className="size-3.5 text-warning-ink"
                                  aria-hidden
                                />
                              )}
                            </span>
                            <span aria-hidden className="h-1 w-full rounded-full bg-muted">
                              <span
                                className="block h-full rounded-full bg-foreground/45"
                                style={{ width: `${(cell?.score ?? 0) * 10}%` }}
                              />
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </SideCard>
                ))}
              </section>
            </>
          )}
          {mode === "Sources" && (
            <ResearchSources
              label="Comparison sources"
              content={content}
              onClaim={onClaim}
              onSource={onSource}
            />
          )}
        </div>
        {!phone && (
          <aside className="min-w-0">
            <ResearchSources
              label="Comparison sources"
              content={content}
              onClaim={onClaim}
              onSource={onSource}
            />
          </aside>
        )}
      </div>
      {detail && detailRow && (
        <PageSheet
          title={`${memo.opts[detail[1]]} · ${detailRow.name}`}
          sub={detailCell?.score == null ? "No score" : `${detailCell.score}/10`}
          onClose={() => setDetail(null)}
        >
          {detailCell?.why.length ? (
            <p className="text-base leading-relaxed">
              <ResearchSegments
                segs={detailCell.why}
                claims={content.cl}
                references={references}
                warnMissing={!detailCell.thin}
                onClaim={(id) => {
                  setDetail(null)
                  onClaim(id)
                }}
              />
            </p>
          ) : (
            <p className="text-muted-foreground">No reason was returned.</p>
          )}
          {(!detailCell || detailCell.thin) && (
            <p className="flex items-center gap-2 text-sm text-warning-ink">
              <TriangleAlertIcon className="size-4 shrink-0" aria-hidden /> Thin evidence
            </p>
          )}
          {[...new Set((detailCell?.why ?? []).flatMap(([, id, more]) => [id, ...(more ?? [])]))]
            .filter((id) => id && content.cl[id])
            .map((id) => (
              <button
                type="button"
                key={id}
                onClick={() => {
                  setDetail(null)
                  onClaim(id)
                }}
                className="flex min-h-11 items-center gap-3 rounded-xl bg-muted p-3 text-left"
              >
                <span className="flex-1 text-sm wrap-anywhere">{content.cl[id]![0]}</span>
                <ChevronRightIcon className="size-4 shrink-0" aria-hidden />
              </button>
            ))}
        </PageSheet>
      )}
    </div>
  )
}
