/**
 * More held open on a wide screen stays open from the first frame of a hub that mounts later: Lineup
 * and a bot's own screens are two routes, so a move between them mounts a new hub.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { db } from "@/lib/db"
import { saveSettings } from "@/lib/device-settings"
import { normalizePlaceOrder, type PlaceId } from "@/lib/place-order"
import { saveBotPlaceOrder } from "@/lib/device-settings"
import { usePlaceOrder, useWidePlacesMore } from "@/lib/use-place-order"
import { mount, settle } from "./component-kit"

function Probe({ frames }: { frames: string[] }) {
  const [open] = useWidePlacesMore()
  const [order] = usePlaceOrder("p1")
  frames.push(`${open}:${order[0]}`)
  return null
}

test("a hub mounted after More was read draws More and Places as held, from its first frame", async () => {
  const moved = [...normalizePlaceOrder(undefined)].reverse() as PlaceId[]
  await saveSettings({ widePlacesMoreOpen: true })
  await saveBotPlaceOrder("p1", moved, 4)
  const first: string[] = []
  await mount(<Probe frames={first} />, async () => {
    await settle()
  })
  const held = `true:${normalizePlaceOrder(moved)[0]}`
  assert.equal(first.at(-1), held, "the first hub reads the held state")
  const second: string[] = []
  await mount(<Probe frames={second} />, async () => {
    await settle()
  })
  assert.deepEqual(
    [...new Set(second)],
    [held],
    "the next hub never draws More folded or the default order",
  )
  await db.settings.clear()
})
