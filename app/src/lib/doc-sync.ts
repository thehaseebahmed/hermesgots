/**
 * One synced document, as a rule rather than a network call: read the account's copy, merge it
 * with this device's records on their clocks, write back when this device has the newer side, and
 * apply what the account's copy pulled. Retries when another device wrote in between.
 */
import { mergeDocs, type Doc, type Entry } from "./merge.ts"

/** The storage a sync reads and writes, by document name: account.ts over the network. */
export interface DocStore {
  read<T>(name: string): Promise<{ entries: Doc<T>; etag?: string }>
  write<T>(name: string, entries: Doc<T>, etag?: string): Promise<boolean>
}

export const DOC_ATTEMPTS = 4

export async function syncDocument<T>(
  store: DocStore,
  name: string,
  local: () => Promise<Doc<T>> | Doc<T>,
  apply: (pull: [string, Entry<T>][]) => Promise<void> | void,
): Promise<Doc<T>> {
  for (let attempt = 0; attempt < DOC_ATTEMPTS; attempt++) {
    const remote = await store.read<T>(name)
    const { merged, pull, changed } = mergeDocs(remote.entries, await local())
    if (changed && !(await store.write<T>(name, merged, remote.etag))) continue
    await apply(pull)
    return merged
  }
  throw new Error("Another device kept changing the same data. Try again.")
}
