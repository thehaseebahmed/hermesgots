/**
 * A list's selection as rules, with no React in them: how a pick changes, what a key names when a
 * list holds more than one bot's rows, and what a batch says once it is done (ADR 0245, ADR 0319).
 * Import-free, so `scripts/test-selection.mjs` runs it as a pure rule.
 */

/** The pick with this row added, or taken out when it was already in. */
export function toggled(picked: readonly string[], key: string): string[] {
  return picked.includes(key) ? picked.filter((k) => k !== key) : [...picked, key]
}

/** The pick with this row in it, which a hold makes: holding a picked row keeps it picked. */
export function added(picked: readonly string[], key: string): string[] {
  return picked.includes(key) ? [...picked] : [...picked, key]
}

/** One row's key in a list that may hold several bots' rows: the bot first, so a batch can split. */
export function pickKey(botId: string, id: string): string {
  return `${botId}\n${id}`
}

/** A key back as its bot and its row. */
export function keyParts(key: string): { botId: string; id: string } {
  const at = key.indexOf("\n")
  return at < 0 ? { botId: "", id: key } : { botId: key.slice(0, at), id: key.slice(at + 1) }
}

/** The picked rows by bot, in the order they were picked, for a batch that goes to each bot's host. */
export function byBot(keys: readonly string[]): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const key of keys) {
    const { botId, id } = keyParts(key)
    out.set(botId, [...(out.get(botId) ?? []), id])
  }
  return out
}

/** A count and its noun, as one or many. */
export function counted(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`
}

/** The bar's title. */
export function selectionWords(count: number): string {
  return `${count} selected`
}

/**
 * What a batch says when it ends: nothing when every row landed, and the count the host refused
 * otherwise — one sentence for the whole press, never one a row.
 */
export function refusedWords(failed: number, verb: string, one: string, many = `${one}s`) {
  if (!failed) return ""
  return `Couldn’t ${verb} ${failed === 1 ? `1 ${one}` : `${failed} ${many}`}. Try again.`
}

/** Runs one task a row, a few side by side, and answers the rows whose task refused or threw. */
export async function eachSideBySide<T>(
  rows: readonly T[],
  task: (row: T) => Promise<unknown>,
  width = 4,
): Promise<T[]> {
  const failed: T[] = []
  let next = 0
  const lane = async () => {
    while (next < rows.length) {
      const row = rows[next++]
      try {
        if ((await task(row)) === false) failed.push(row)
      } catch {
        failed.push(row)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(width, rows.length) }, lane))
  return failed
}
