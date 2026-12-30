import type { Memo } from "./research-plan.ts"

export interface ScenarioOption {
  index: number
  total: number | null
  ruledOut: boolean
  thin: number
}

/** Python's round (ties to even), as used by the host for weighted totals. */
const roundTotal = (n: number) => {
  const floor = Math.floor(n)
  return n - floor === 0.5 ? floor + (floor % 2) : Math.round(n)
}

/** Reweight the existing scores, never rejudge or discard the host's hard exclusions.
 * Missing scores stay unknown. If an eligible option is incomplete there is no reliable leader.
 */
export function compareScenario(memo: Memo, weights: readonly number[]) {
  const effective = memo.rows.map((row, i) => {
    const w = weights[i]
    return typeof w === "number" && Number.isInteger(w) && w >= 1 && w <= 5 ? w : row.weight
  })
  const sum = effective.reduce((a, b) => a + b, 0)
  const ranking: ScenarioOption[] = memo.opts.map((_, index) => {
    let got = 0
    let thin = 0
    let missing = !sum
    memo.rows.forEach((row, i) => {
      const cell = row.cells[index]
      if (!cell || cell.thin || cell.score === null) thin++
      if (cell?.score == null || !Number.isFinite(cell.score) || cell.score < 0 || cell.score > 10)
        missing = true
      else got += cell.score * effective[i]!
    })
    return {
      index,
      total: missing ? null : roundTotal((got / (sum * 10)) * 100),
      ruledOut: memo.out.some((o) => o.option === index),
      thin,
    }
  })
  ranking.sort(
    (a, b) =>
      Number(a.ruledOut) - Number(b.ruledOut) ||
      (b.total ?? -1) - (a.total ?? -1) ||
      a.index - b.index,
  )
  const eligible = ranking.filter((o) => !o.ruledOut)
  const incomplete = eligible.some((o) => o.total === null)
  const lead = incomplete ? null : (eligible[0] ?? null)
  const margin =
    lead?.total != null && eligible[1]?.total != null ? lead.total - eligible[1].total : null
  const leaders =
    lead && !incomplete ? eligible.filter((o) => o.total === lead.total).map((o) => o.index) : []
  return { ranking, leaders, margin, incomplete, allOut: ranking.length > 0 && !eligible.length }
}
