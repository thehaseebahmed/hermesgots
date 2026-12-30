/**
 * What an account's retired sync documents still need: the names they are stored under, so an
 * account can be told it left some behind and can forget them. No route reads or writes one now;
 * the documents live on the user's own host (ADR 0274).
 */

export interface DocStore {
  delete(key: string): Promise<void>
}

/** The names the store was ever written under, an account's vault among them. */
const DOCUMENTS = ["vault", "bots", "prompts", "settings", "appearance", "shares", "code"] as const

const USER = /^[A-Za-z0-9_-]{1,128}$/

/** Everything this id ever stored here — the seven documents, its vault among them, nothing else. */
export async function forgetDocs(userId: string, store: DocStore): Promise<void> {
  if (!USER.test(userId)) return
  for (const doc of DOCUMENTS) await store.delete(`${userId}/${doc}`)
}
