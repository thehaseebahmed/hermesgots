import { useLiveQuery } from "dexie-react-hooks"

import { callFunction, failure, functionUrl } from "@/lib/account"
import { db, pruneMissionShares, type MissionShareRow } from "@/lib/db"
import { getResearch } from "@/lib/hermes"
import type { Mission, MissionType } from "@/lib/research-model"
import { sealShare, toBase64Url, type ShareDays } from "@/lib/share-crypto"
import { SHAREABLE, shareEnvelope, type ShareOptions } from "@/lib/share-format"
import { shareSiteFor } from "@/lib/share-site"

export { SHARE_DAYS, type ShareDays } from "@/lib/share-crypto"

/**
 * The share site this deploy's links are built on, asked of the `share` function: it asks Netlify
 * whether the deploy it runs on is published, which is the fact its store is picked by too, so a
 * link and the bytes it names can never land on different pairs. Asked per share rather than kept:
 * the answer belongs to the deploy, and nothing in a page lives through a new one.
 */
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

const DAY_MS = 86_400_000

/** How long a link has left, in whole days, rounded up: a link with an hour left expires today. */
export function expiresLine(expiresAt: number, now = Date.now()) {
  const days = Math.ceil((expiresAt - now) / DAY_MS)
  if (days <= 0) return "Expired"
  if (days === 1) return "Expires within a day"
  return `Expires in ${days} days`
}

/**
 * A share's link, on the share site it was made for. The type rides in the path so the link's
 * preview can say what it is: a preview is fetched without the fragment, so the path is all a
 * messenger's crawler ever sees.
 */
export const shareLink = (site: string, type: MissionType, id: string, key: string) =>
  `${site}/r/${type}/${id}#${key}`

/** Whether a mission can be shared: delivered, and of a type the share page draws. */
export const canShare = (mission: Mission) =>
  mission.stage === "delivered" && SHAREABLE.includes(mission.type)

/**
 * Shares a delivered mission: reads the plugin's own answer for it afresh (so what is sealed is the
 * mission as the host holds it now, not what this screen last drew), cuts it to what the sharer
 * chose, seals it here, and stores only the sealed bytes. The key goes in the link and nowhere else.
 */
export async function shareMission(
  mission: Mission,
  options: ShareOptions,
  days: ShareDays,
): Promise<MissionShareRow> {
  const profile = await db.profiles.get(mission.profileId)
  if (!profile) throw new Error("The bot running this mission is gone.")
  const raw = await getResearch(profile, mission.id)
  if (!raw) throw new Error("This mission couldn't be read from its bot.")
  const { bytes, key } = await sealShare(shareEnvelope(raw, options))
  // Before the upload, not after: a link that can't be built must not leave bytes nothing names.
  const site = await siteForThisDeploy()
  const response = await callFunction("POST", functionUrl("share", { days: String(days) }), {
    data: toBase64Url(bytes),
  })
  if (!response.ok) throw await failure(response)
  const answer = (await response.json()) as { id: string; deleteToken: string; expiresAt: number }
  const now = Date.now()
  const row: MissionShareRow = {
    id: answer.id,
    missionId: mission.id,
    profileId: mission.profileId,
    title: mission.title,
    link: shareLink(site, mission.type, answer.id, key),
    deleteToken: answer.deleteToken,
    createdAt: now,
    expiresAt: answer.expiresAt,
    updatedAt: now,
  }
  try {
    await db.missionShares.put(row)
  } catch (error) {
    // The key and the token exist only here: a row that can't be kept would leave a share no device
    // can copy or take down, counted against the day's ten, so it is taken down at once.
    void callFunction("POST", functionUrl("share", { route: "delete", id: row.id }), {
      deleteToken: row.deleteToken,
    }).catch(() => undefined)
    throw error
  }
  void pruneMissionShares(now).catch(() => undefined)
  return row
}

/**
 * Takes a link down before it lapses. One the store no longer holds is gone already. The row stays,
 * marked, until the link would have lapsed, so the account's other devices learn it is gone.
 */
export async function deleteShare(row: MissionShareRow) {
  const response = await callFunction(
    "POST",
    functionUrl("share", { route: "delete", id: row.id }),
    { deleteToken: row.deleteToken },
  )
  if (!response.ok && response.status !== 404) throw await failure(response)
  const now = Date.now()
  await db.missionShares.update(row.id, { deletedAt: now, updatedAt: now })
}

/**
 * Takes down every link to a mission, best effort. One the store refused stays a live row, since the
 * store still serves it: it is never marked gone while it isn't, stays in Research's Shared links
 * to be taken down from there, and otherwise lapses by itself.
 */
export async function takeDownShares(missionId: string) {
  const rows = await db.missionShares.where("missionId").equals(missionId).toArray()
  await Promise.all(
    rows.filter((row) => !row.deletedAt).map((row) => deleteShare(row).catch(() => undefined)),
  )
}

const live = (rows: MissionShareRow[], now = Date.now()) =>
  rows
    .filter((row) => !row.deletedAt && row.expiresAt > now)
    .sort((a, b) => b.createdAt - a.createdAt)

/** The account's live links to one mission, newest first. A lapsed or deleted one is left out. */
export function useMissionShares(missionId: string) {
  return useLiveQuery(
    async () => live(await db.missionShares.where("missionId").equals(missionId).toArray()),
    [missionId],
  )
}

/**
 * Every live link the account made, to any mission, newest first. Read through `expiresAt`, so a
 * device that kept every row it ever made (a deletion stays until it would have lapsed) reads only
 * the ones not yet lapsed.
 */
export function useAccountShares() {
  return useLiveQuery(async () => {
    const now = Date.now()
    return live(await db.missionShares.where("expiresAt").above(now).toArray(), now)
  }, [])
}
