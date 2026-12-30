import { useState } from "react"
import { ChevronDownIcon, CircleSlashIcon, TriangleAlertIcon } from "lucide-react"

import { Banner } from "@/components/banner"
import { Popup, PopupContent, PopupHeader, PopupTitle } from "@/components/popup"
import { Bars, CiteChip, Spans } from "@/components/research-view/common"
import { Spinner } from "@/components/ui/spinner"
import { MAX_SCORE, type Mission } from "@/lib/research-model"
import { cn } from "@/lib/utils"

/** A score from 0 to 10, as how full its bar is. */
function ScoreCell({
  score,
  thin,
  onOpen,
  label,
}: {
  score: number | null
  thin: boolean
  onOpen: () => void
  label: string
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={label}
      className="relative flex min-h-11 min-w-16 flex-col items-center justify-center gap-1 rounded-2xl px-2 transition-colors hover:bg-muted"
    >
      <span className="flex items-center gap-1 text-sm font-semibold tabular-nums">
        {score ?? "–"}
        {thin && <TriangleAlertIcon className="size-3.5 text-warning" aria-label="Thin" />}
      </span>
      <span className="h-1 w-10 overflow-hidden rounded-full bg-muted">
        <span
          className={cn("block h-full rounded-full", thin ? "bg-warning" : "bg-primary")}
          style={{ width: `${((score ?? 0) / MAX_SCORE) * 100}%` }}
        />
      </span>
    </button>
  )
}

/** The memo: the verdict and its flip, every option scored on every criterion, and each case. */
export function MemoCanvas({
  mission,
  onCite,
}: {
  mission: Mission
  onCite: (id: string) => void
}) {
  const memo = mission.outputs?.memo
  const decision = mission.decision
  const [cell, setCell] = useState<{ option: string; criterion: string }>()
  const options = memo?.options ?? []
  const name = (id: string) => options.find((o) => o.id === id)?.name ?? id
  const delivered = mission.stage === "delivered"
  const ranked = decision?.ranking.length
    ? decision.ranking
    : options.map((o) => ({ option: o.id, total: 0, ruledOut: false, thin: [] as string[] }))
  const leader = decision?.leader
  const runnerUp = decision?.ranking.find((row) => row.option !== leader && !row.ruledOut)
  const detail = cell && memo?.scores?.[cell.option]?.[cell.criterion]
  const ruling =
    cell && memo?.ruledOut.find((r) => r.option === cell.option && r.criterion === cell.criterion)

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3 rounded-3xl border bg-card p-4 md:p-5">
        {leader ? (
          <>
            <h3 className="text-lg font-semibold tracking-tight">
              {name(leader)} leads
              {decision?.close && runnerUp && (
                <span className="ml-2 text-sm font-normal text-warning">
                  Close call with {name(runnerUp.option)}
                </span>
              )}
            </h3>
            <div className="flex flex-col gap-3 leading-7">
              {memo?.verdict.map((paragraph, index) => (
                <p key={index}>
                  <Spans spans={paragraph} onCite={onCite} />
                </p>
              ))}
            </div>
          </>
        ) : (
          <>
            <h3 className="text-lg font-semibold tracking-tight">Verdict</h3>
            <Bars />
          </>
        )}
        {memo && memo.flip.length > 0 && (
          <div className="flex flex-col gap-1 border-t pt-3">
            <h4 className="text-sm font-medium">What would change this</h4>
            {memo.flip.map((paragraph, index) => (
              <p key={index} className="leading-7 text-muted-foreground">
                <Spans spans={paragraph} onCite={onCite} />
              </p>
            ))}
          </div>
        )}
      </section>

      {decision?.ranking.length ? (
        <section className="flex flex-col gap-2">
          <h3 className="font-semibold">Scores</h3>
          <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
            <table className="w-full border-separate border-spacing-0 text-left">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th className="sticky left-0 bg-background py-2 pr-3 font-medium">Option</th>
                  {mission.criteria.map((criterion) => (
                    <th key={criterion.id} className="px-2 py-2 text-center font-medium">
                      {criterion.name}
                      <span className="block font-normal tabular-nums">×{criterion.weight}</span>
                    </th>
                  ))}
                  <th className="py-2 pl-3 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody>
                {ranked.map((row) => (
                  <tr key={row.option} className={cn(row.ruledOut && "text-muted-foreground")}>
                    <th className="sticky left-0 bg-background py-1 pr-3 text-sm font-medium whitespace-nowrap">
                      {name(row.option)}
                      {row.ruledOut && (
                        <span className="ml-1.5 inline-flex items-center gap-1 rounded-full bg-destructive/10 px-1.5 text-[11px] leading-5 font-semibold text-destructive">
                          <CircleSlashIcon className="size-3" />
                          Ruled out
                        </span>
                      )}
                    </th>
                    {mission.criteria.map((criterion) => {
                      const found = memo?.scores?.[row.option]?.[criterion.id]
                      return (
                        <td key={criterion.id} className="px-0 py-1 text-center">
                          <ScoreCell
                            score={found?.score ?? null}
                            thin={row.thin.includes(criterion.id)}
                            label={`${name(row.option)} on ${criterion.name}`}
                            onOpen={() => setCell({ option: row.option, criterion: criterion.id })}
                          />
                        </td>
                      )
                    })}
                    <td className="py-1 pl-3 text-right text-base font-semibold whitespace-nowrap tabular-nums">
                      {row.total}
                      <span className="text-xs font-normal text-muted-foreground max-sm:hidden">
                        {" "}
                        / 100
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="flex flex-col gap-2">
        <h3 className="font-semibold">The cases</h3>
        {options.map((option) => (
          <details key={option.id} className="group rounded-3xl border bg-card" open={!delivered}>
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-2 font-medium">
              <span className="flex-1">{option.name}</span>
              {!option.case.length && <Spinner className="size-4" />}
              <ChevronDownIcon className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <div className="flex flex-col gap-3 px-4 pb-4 leading-7">
              {option.case.length ? (
                option.case.map((paragraph, index) => (
                  <p key={index}>
                    <Spans spans={paragraph} onCite={onCite} />
                  </p>
                ))
              ) : (
                <Bars />
              )}
              {option.rebuttal.length > 0 && (
                <>
                  <h4 className="text-sm font-medium text-muted-foreground">
                    Answering the others
                  </h4>
                  {option.rebuttal.map((paragraph, index) => (
                    <p key={index}>
                      <Spans spans={paragraph} onCite={onCite} />
                    </p>
                  ))}
                </>
              )}
            </div>
          </details>
        ))}
      </section>

      {memo?.scores && !memo.judgedBy && (
        <p className="text-xs text-muted-foreground">Judged by the bot's own model.</p>
      )}
      {memo?.judgedBy && (
        <p className="text-xs text-muted-foreground">Judged by {memo.judgedBy.model}.</p>
      )}

      <Popup open={Boolean(cell)} onOpenChange={(open) => !open && setCell(undefined)}>
        <PopupContent initialFocus={false}>
          <PopupHeader>
            <PopupTitle>
              {cell &&
                `${name(cell.option)} · ${mission.criteria.find((k) => k.id === cell.criterion)?.name}`}
            </PopupTitle>
          </PopupHeader>
          <div className="flex flex-col gap-3 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {detail ? (
              <>
                <p className="text-2xl font-semibold tabular-nums">
                  {detail.score ?? "–"}
                  <span className="text-sm font-normal text-muted-foreground"> / {MAX_SCORE}</span>
                </p>
                <p className="leading-7">
                  {detail.reason}
                  {detail.claims.map((id) => (
                    <CiteChip key={id} id={id} onCite={onCite} />
                  ))}
                </p>
                {detail.flagged && (
                  <Banner tone="warning">No claim backs this score, so it counts as thin.</Banner>
                )}
              </>
            ) : (
              <Banner tone="warning">The judge didn't score this.</Banner>
            )}
            {ruling && (
              <p className="flex items-center gap-1 text-sm text-destructive">
                <CircleSlashIcon className="size-4" />
                Ruled out here
                <CiteChip id={ruling.claim} onCite={onCite} />
              </p>
            )}
          </div>
        </PopupContent>
      </Popup>
    </div>
  )
}
