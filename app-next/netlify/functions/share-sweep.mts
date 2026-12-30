import { getStore } from "@netlify/blobs"
import type { Config } from "@netlify/functions"

import { SHARE_STORES, sweepShares } from "../lib/share.ts"

/**
 * A schedule runs on the published deploy alone, so this one sweep keeps the candidate's store too.
 * The stores are swept at once rather than one after the other: Netlify kills a scheduled
 * invocation at 30 seconds, and a first store that overran would leave the second's expiry markers
 * untouched — a store's markers are only reclaimed by a sweep that finishes.
 */
export default async () => {
  await Promise.all(
    SHARE_STORES.map((name) => sweepShares(getStore({ name, consistency: "strong" }), Date.now())),
  )
}

export const config: Config = { schedule: "@daily" }
