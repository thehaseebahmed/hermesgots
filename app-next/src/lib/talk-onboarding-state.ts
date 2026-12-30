/** One app-wide tour completion in the sync group's settings document; no bot IDs or voice data. */
import { db } from "@/lib/db"
import { readSyncServer } from "@/lib/link-host"
import { mergeDocs, type Doc, type Entry } from "./merge"
import { hostDocs } from "./sync-server"
import type { SyncServerRecord } from "./setup-step"

export const TALK_ONBOARDING_KEY = "onboarding:continuous-talk"
const VERSION = 1

type Completion = Entry<number> & { value: number }
type Stored = { group: string | null; entry: Completion }

function completion(raw: unknown): Completion | undefined {
  if (!raw || typeof raw !== "object") return
  const entry = raw as Entry<number>
  if (
    entry.deleted ||
    !Number.isFinite(entry.at) ||
    entry.at <= 0 ||
    !Number.isSafeInteger(entry.value) ||
    (entry.value ?? 0) < VERSION
  )
    return
  return { at: entry.at, value: entry.value! }
}

/** An unlinked device can finish the tour; the first group it joins inherits that answer. */
export async function talkOnboardingEntry(group?: string): Promise<Completion | undefined> {
  const stored = (await db.settings.get(TALK_ONBOARDING_KEY))?.value as Stored | undefined
  if (!stored || (stored.group !== null && stored.group !== (group ?? null))) return
  return completion(stored.entry)
}

export async function finishTalkOnboarding(group?: string) {
  return db.transaction("rw", db.settings, async () => {
    if (readSyncServer()?.group !== group) return false
    if (await talkOnboardingEntry(group)) return true
    await db.settings.put({
      key: TALK_ONBOARDING_KEY,
      value: { group: group ?? null, entry: { at: Date.now(), value: VERSION } },
    })
    return true
  })
}

/** The sync pass binds a pre-link completion once, and never exports it to another group. */
export async function exportTalkOnboarding(group: string | undefined) {
  const entry = await talkOnboardingEntry(group)
  if (!entry || !group) return entry
  const stored = (await db.settings.get(TALK_ONBOARDING_KEY))?.value as Stored | undefined
  if (stored?.group === null)
    await db.settings.put({ key: TALK_ONBOARDING_KEY, value: { group, entry } })
  return entry
}

/** Called in the same transaction as the other app settings; a late pull cannot undo a new edit. */
export async function adoptTalkOnboarding(raw: Entry<unknown>, group: string | undefined) {
  const entry = completion(raw)
  if (!entry) return
  const prior = await talkOnboardingEntry(group)
  if (prior && !mergeDocs({ tour: entry }, { tour: prior }).pull.length) return
  await db.settings.put({ key: TALK_ONBOARDING_KEY, value: { group: group ?? null, entry } })
}

/** First launch can race the startup sync on a newly linked device. Read once, without pushing
 * other settings or replaying all six documents. The normal sync pass still owns all writes. */
export async function pullTalkOnboarding(server: SyncServerRecord) {
  const answer = await hostDocs(server).getDoc<Doc<unknown>>("settings")
  const raw = answer?.data?.[TALK_ONBOARDING_KEY]
  if (!raw) return
  await db.transaction("rw", db.settings, async () => {
    if (readSyncServer()?.group === server.group) await adoptTalkOnboarding(raw, server.group)
  })
}
