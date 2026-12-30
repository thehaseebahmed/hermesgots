/** A notice's arrival counts for a day, whether or not another notice came since. */
import assert from "node:assert/strict"
import test from "node:test"

import { freshNews } from "@/lib/notice-news"
import { ARRIVAL_MS } from "@/lib/tray-reads"

test("an arrival over a day old is dropped on read", () => {
  const now = 10 * ARRIVAL_MS
  assert.deepEqual(freshNews({ old: now - ARRIVAL_MS - 1, new: now - 5 }, now), { new: now - 5 })
  const kept = { new: now - 5 }
  assert.equal(freshNews(kept, now), kept, "nothing to drop answers the same record")
})
