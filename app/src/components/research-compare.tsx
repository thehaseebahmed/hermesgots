/**
 * A finished comparison, drawn as a scorecard: the pick and its total, one table of every score
 * with the reason for the one you tap, what would change the pick, then each side's case and its
 * answer to the others, folded. Everything comes from the host's memo and ranking as they are.
 */
import { ChevronDownIcon, RefreshCwIcon, TriangleAlertIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import type { Memo, Seg } from "@/lib/research-plan"
import { cn } from "@/lib/utils"

/** What a criterion's weight (1 to 5) means, in words. */
const WEIGHT_WORDS: Record<number, string> = {
  5: "Matters most",
  4: "Matters a lot",
  3: "Matters",
  2: "Matters a little",
  1: "Nice to have",
}

const weightWords = (w: number) => WEIGHT_WORDS[Math.max(1, Math.min(5, Math.round(w)))]

/** The cell a page opens on: the pick's lowest score, the one most worth a reason (the first
 *  option's when there's no pick). */
function firstCell(memo: Memo): [row: number, col: number] {
  const col = Math.max(0, memo.best)
  let at: [number, number] = [0, col]
  let low = Infinity
  memo.rows.forEach((r, i) => {
    const s = r.cells[col]?.score ?? 0
    if (s < low) {
      low = s
      at = [i, col]
    }
  })
  return at
}

export function CompareMemo({
  memo,
  run,
  cite,
  phone,
}: {
  memo: Memo
  /** A run of words with its claim chips, as the page draws them. */
  run: (segs: Seg[]) => ReactNode
  /** One claim's chip. */
  cite: (id: string) => ReactNode
  phone: boolean
}) {
  const [sel, setSel] = useState<[number, number]>(() => firstCell(memo))
  const [open, setOpen] = useState<Record<number, boolean>>({})
  const { opts, best, close } = memo
  const total = best >= 0 ? memo.totals[best] : null
  const paras = (ps: Seg[][], className?: string) =>
    ps.map((p, i) => (
      <p key={i} className={className}>
        {run(p)}
      </p>
    ))
  const [r, col] = sel
  const row = memo.rows[r]
  const cell = row?.cells[col]
  const out = memo.out.filter((o) => o.option >= 0)
  const allOut = opts.length > 0 && opts.every((_, i) => out.some((o) => o.option === i))

  return (
    <>
      {best >= 0 ? (
        <section
          aria-label="The pick"
          className="flex flex-col gap-3.5 rounded-[26px] bg-merged/6 p-[22px]"
        >
          <span className="text-[13px] font-semibold text-foreground/60">The pick</span>
          <span className="-mt-2 flex items-baseline gap-3">
            <span
              className={cn(
                "min-w-0 flex-1 font-bold tracking-tight text-merged",
                phone ? "text-[26px]" : "text-[30px]",
              )}
            >
              {opts[best]}
            </span>
            {total !== null && total !== undefined && (
              <span className="shrink-0 font-semibold tracking-tight">
                <span className={phone ? "text-[26px]" : "text-[30px]"}>{total}</span>
                <span className="text-sm font-medium text-muted-foreground">/100</span>
              </span>
            )}
          </span>
          {close >= 0 && (
            <span className="-mt-1 inline-flex min-h-[26px] items-center self-start rounded-full bg-warning/16 px-2.5 py-0.5 text-[13px] font-semibold text-warning-ink">
              {memo.margin !== undefined
                ? `Close call: ${memo.margin} ${memo.margin === 1 ? "point" : "points"} ahead of ${opts[close]}`
                : `Close call with ${opts[close]}`}
            </span>
          )}
          <div className="flex flex-col gap-3">
            {paras(memo.verdict, cn("leading-relaxed", phone ? "text-[17px]" : "text-lg"))}
          </div>
        </section>
      ) : (
        <section
          aria-label="No pick"
          className="flex flex-col gap-3.5 rounded-[26px] bg-muted/60 p-[22px]"
        >
          <span className={cn("font-bold tracking-tight", phone ? "text-[26px]" : "text-[30px]")}>
            {allOut ? "Every option is ruled out" : "No pick"}
          </span>
          {memo.verdict.length > 0 && (
            <div className="flex flex-col gap-3">
              {paras(memo.verdict, cn("leading-relaxed", phone ? "text-[17px]" : "text-lg"))}
            </div>
          )}
        </section>
      )}

      <section aria-label="Scores" className="flex flex-col gap-2.5">
        <h2 className="text-xl font-semibold tracking-tight">Scores</h2>
        <div className="overflow-x-auto rounded-[18px] ring-1 ring-border">
          <table className="w-full min-w-[320px] border-separate border-spacing-0 text-left">
            <thead>
              <tr>
                <th scope="col" className="w-[30%] border-b border-border p-2.5">
                  <span className="sr-only">What matters</span>
                </th>
                {opts.map((o, i) => (
                  <th
                    key={o}
                    scope="col"
                    className={cn(
                      "border-b border-border p-2.5 text-sm leading-tight",
                      i === best
                        ? "bg-merged/6 font-bold text-merged"
                        : "font-medium text-foreground/80",
                    )}
                  >
                    {o}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {memo.rows.map((k, ri) => (
                <tr key={k.name}>
                  <th scope="row" className="border-b border-border p-2.5 align-top font-normal">
                    <span className="block text-sm leading-tight font-medium">{k.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {weightWords(k.weight)}
                    </span>
                  </th>
                  {k.cells.map((c, ci) => {
                    const on = ri === r && ci === col
                    const s = c.score
                    return (
                      <td
                        key={ci}
                        className={cn("border-b border-border p-1", ci === best && "bg-merged/6")}
                      >
                        <button
                          type="button"
                          aria-pressed={on}
                          data-sound="select"
                          aria-label={`${opts[ci]}, ${k.name}: ${s === null ? "no score" : `${s} of 10`}${c.thin ? ", no source" : ""}`}
                          onClick={() => setSel([ri, ci])}
                          className={cn(
                            "flex min-h-11 w-full flex-col justify-center gap-1.5 rounded-xl px-1.5 py-1 text-left",
                            on ? "ring-2 ring-merged" : "hover:bg-accent",
                          )}
                        >
                          <span className="flex items-center gap-1 text-[15px] font-semibold tabular-nums">
                            {s ?? "–"}
                            {c.thin && (
                              <TriangleAlertIcon
                                aria-hidden
                                className="size-3.5 text-warning-ink"
                              />
                            )}
                          </span>
                          <span aria-hidden className="h-1 w-full rounded-full bg-muted">
                            <span
                              className={cn(
                                "block h-full rounded-full",
                                ci === best ? "bg-merged" : "bg-foreground/45",
                              )}
                              style={{ width: `${((s ?? 0) / 10) * 100}%` }}
                            />
                          </span>
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
            {memo.totals.some((t) => t !== null) && (
              <tfoot>
                <tr>
                  <th scope="row" className="p-2.5 text-sm font-semibold">
                    Total
                  </th>
                  {memo.totals.map((t, i) => (
                    <td
                      key={i}
                      className={cn(
                        "p-2.5 text-[17px] font-bold tabular-nums",
                        i === best && "bg-merged/6 text-merged",
                      )}
                    >
                      {t ?? "–"}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        {row && cell && (
          <div
            aria-live="polite"
            className="flex flex-col gap-1 rounded-[18px] bg-muted/60 px-4 py-3"
          >
            <span className="text-xs text-muted-foreground">
              {opts[col]} · {row.name} · {cell.score === null ? "No score" : `${cell.score} of 10`}
            </span>
            {cell.why.length > 0 && (
              <p className="text-[15px] leading-normal">
                {/* A reason with no claim is said once, by the line under it, not by a chip too. */}
                {cell.why.map((seg, i) => (
                  <span key={i}>{seg[1] ? run([seg]) : seg[0]}</span>
                ))}
              </p>
            )}
            {cell.thin && (
              <span className="flex items-center gap-1.5 text-[13px] font-medium text-warning-ink">
                <TriangleAlertIcon aria-hidden className="size-3.5" />
                No source behind this score
              </span>
            )}
          </div>
        )}
        {out.map((o) => (
          <p key={`${o.option}${o.row}`} className="text-[15px] leading-normal text-foreground/85">
            <span className="font-semibold">{opts[o.option]}</span> is ruled out
            {memo.rows[o.row] ? `: it can’t meet ${memo.rows[o.row].name}.` : "."}
            {o.claim && cite(o.claim)}
          </p>
        ))}
      </section>

      {memo.flip.length > 0 && (
        <section
          aria-label="What would change the pick"
          className="flex flex-col gap-1.5 rounded-[22px] bg-info/7 p-4"
        >
          <h2 className="flex items-center gap-2 text-[15px] font-semibold text-info-ink">
            <RefreshCwIcon aria-hidden className="size-4" />
            What would change the pick
          </h2>
          {paras(memo.flip, "text-[15px] leading-normal")}
        </section>
      )}

      {memo.cases.length > 0 && (
        <section aria-label="Each side’s case" className="flex flex-col">
          <h2 className="pb-2 text-xl font-semibold tracking-tight">Each side’s case</h2>
          {memo.cases.map((c, i) => {
            const on = Boolean(open[i])
            const first = c.case[0]?.map((s) => s[0]).join("") ?? ""
            return (
              <div key={c.name} className="flex flex-col border-t border-border">
                <button
                  type="button"
                  aria-expanded={on}
                  onClick={() => setOpen({ ...open, [i]: !on })}
                  className="flex min-h-14 items-center gap-3 py-2.5 text-left"
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-[17px] font-semibold">
                      The case for {c.name}
                    </span>
                    {!on && first && (
                      <span className="truncate text-[13px] text-muted-foreground">{first}</span>
                    )}
                  </span>
                  <ChevronDownIcon
                    aria-hidden
                    className={cn(
                      "size-[18px] shrink-0 text-muted-foreground transition-transform",
                      on && "rotate-180",
                    )}
                  />
                </button>
                {on && (
                  <div className="flex flex-col gap-3 pb-4">
                    <h3 className="text-[13px] font-semibold text-muted-foreground">The case</h3>
                    {paras(c.case, "text-[17px] leading-relaxed text-foreground/90")}
                    {c.answer.length > 0 && (
                      <>
                        <h3 className="pt-1 text-[13px] font-semibold text-muted-foreground">
                          Its answer to the others
                        </h3>
                        {paras(c.answer, "text-[17px] leading-relaxed text-foreground/90")}
                      </>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </section>
      )}

      <p className="text-xs text-muted-foreground">
        Judged by {memo.judge ?? "the bot’s own model"}.
      </p>
    </>
  )
}
