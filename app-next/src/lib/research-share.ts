/**
 * A delivered research mission shared with someone who has no Gots: the mission as the host
 * holds it now, cut to what a reader needs (the envelope, version 1, `share-format.ts`), sealed on this device with a key that only ever
 * travels in the link's fragment, and stored by the site's `share` function as bytes it can't open.
 *
 * The links live on this device alone: another device can't copy one or take it down.
 */
import { useLiveQuery } from "dexie-react-hooks"

import { callFunction, failure, functionUrl } from "@/lib/account"
import { db, type MissionShare } from "@/lib/db"
import type { HostConnection } from "@/lib/plugin-info"
import { pluginCall } from "@/lib/plugin-info"
import type { HostType } from "@/lib/research-plan"
import { sealShare, toBase64Url, type ShareDays } from "@/lib/share-crypto"
import { isRaw, shareEnvelope, type ShareOptions } from "@/lib/share-format"
import { shareSiteFor } from "@/lib/share-site"

export { SHARE_DAYS, type ShareDays } from "@/lib/share-crypto"
export { shareEnvelope, type ShareOptions } from "@/lib/share-format"

/** A share's link: the type rides in the path, so a messenger's preview can say what it is. */
export const shareLink = (site: string, type: HostType, id: string, key: string) =>
  `${site}/r/${type}/${id}#${key}`

const DAY_MS = 86_400_000

/** How long a link has left, in whole days, rounded up: a link with an hour left expires today. */
export function expiresLine(expiresAt: number, now = Date.now()) {
  const days = Math.ceil((expiresAt - now) / DAY_MS)
  if (days <= 0) return "Expired"
  if (days === 1) return "Expires within a day"
  return `Expires in ${days} days`
}

/** The share site this deploy's links go on, which the `share` function says by whether it's published. */
async function siteForThisDeploy() {
  const response = await callFunction("GET", functionUrl("share", { route: "site" }))
  if (!response.ok) throw await failure(response)
  const { published } = (await response.json()) as { published?: unknown }
  const site = shareSiteFor(
    published === true,
    import.meta.env.VITE_SHARE_URL,
    import.meta.env.VITE_SHARE_CANDIDATE_URL,
  )
  if (!site) throw new Error("This build of Gots has no share site to make a link on.")
  return site
}

/**
 * Shares a delivered mission: reads it afresh from the host (so what is sealed is the mission as it
 * stands now), cuts it, seals it here and stores only the sealed bytes. Answers the link's row.
 */
export async function shareMission(
  host: HostConnection,
  profileId: string,
  missionId: string,
  options: ShareOptions,
  days: ShareDays,
): Promise<MissionShare> {
  const answer = await pluginCall(host, `/research/${encodeURIComponent(missionId)}`)
  const raw = isRaw(answer) && isRaw(answer.mission) ? answer.mission : undefined
  if (!raw) throw new Error("This mission couldn’t be read from its host.")
  const { bytes, key } = await sealShare(shareEnvelope(raw, options))
  // Before the upload, not after: a link that can't be built must not leave bytes nothing names.
  const site = await siteForThisDeploy()
  const response = await callFunction("POST", functionUrl("share", { days: String(days) }), {
    data: toBase64Url(bytes),
  })
  if (!response.ok) throw await failure(response)
  const made = (await response.json()) as { id: string; deleteToken: string; expiresAt: number }
  const now = Date.now()
  const row: MissionShare = {
    id: made.id,
    missionId,
    profileId,
    title: typeof raw.title === "string" ? raw.title : "",
    link: shareLink(site, raw.type as HostType, made.id, key),
    deleteToken: made.deleteToken,
    days,
    createdAt: now,
    expiresAt: made.expiresAt,
  }
  try {
    await db.missionShares.put(row)
  } catch (error) {
    // The key and the token exist only here: a row that can't be kept is taken down at once.
    void takeDown(row).catch(() => undefined)
    throw error
  }
  return row
}

async function takeDown(row: MissionShare) {
  const response = await callFunction(
    "POST",
    functionUrl("share", { route: "delete", id: row.id }),
    { deleteToken: row.deleteToken },
  )
  if (!response.ok && response.status !== 404) throw await failure(response)
}

/** Takes a link down before it lapses. One the store no longer holds is gone already. */
export async function deleteShare(row: MissionShare) {
  await takeDown(row)
  await db.missionShares.delete(row.id)
}

/** Takes down every link to a mission, best effort, as the mission is deleted. */
export async function takeDownShares(missionId: string) {
  const all = await db.missionShares.where("missionId").equals(missionId).toArray()
  await Promise.all(all.map((row) => deleteShare(row).catch(() => undefined)))
}

/** Forgets links that have lapsed: the share site has dropped them already. */
export const pruneShares = (now = Date.now()) =>
  db.missionShares
    .filter((row) => row.expiresAt <= now)
    .delete()
    .catch(() => 0)

/** This device's live links to one mission, newest first. */
export function useMissionShares(missionId: string | undefined) {
  return useLiveQuery(async () => {
    if (!missionId) return []
    const now = Date.now()
    return (await db.missionShares.where("missionId").equals(missionId).toArray())
      .filter((row) => row.expiresAt > now)
      .sort((a, b) => b.createdAt - a.createdAt)
  }, [missionId])
}
