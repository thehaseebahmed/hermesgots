import assert from "node:assert/strict"
import test from "node:test"
import { db, type Profile } from "@/lib/db"
import { getSettings, saveBotPlaceOrder, saveSettings } from "@/lib/device-settings"
import type { DocTransport } from "@/lib/doc-transport"
import { DEFAULT_PLACE_ORDER, LINEUP_ID } from "@/lib/place-order"
import { syncAppSettings } from "@/lib/place-order-sync"
import { moveNavigationPlace } from "@/lib/places-navigation"
import { usePlaceOrder } from "@/lib/use-place-order"
import { act } from "react"
import { click, find, mount, until } from "./component-kit"

const profile = (id: string) =>
  ({
    id,
    name: id,
    createdAt: 1,
    updatedAt: 1,
    baseUrl: "https://example.invalid/v1",
    apiKey: "test-key",
    model: "",
    botId: id,
  }) as Profile

test("Places arrangement converges across empty/legacy devices, resets, and independent bot edits", async () => {
  let remote: Record<string, unknown> = { unrelated: { at: 1, value: true } }
  const transport: DocTransport = {
    async getDoc<T>(name: string) {
      assert.equal(name, "settings")
      return { data: structuredClone(remote) as T, etag: "v1" }
    },
    async putDoc(name, data) {
      assert.equal(name, "settings")
      remote = structuredClone(data) as Record<string, unknown>
      return true
    },
    async deleteDoc() {
      assert.fail("must not delete settings")
    },
  }
  const custom = moveNavigationPlace(DEFAULT_PLACE_ORDER, "code", 0)
  const legacy = moveNavigationPlace(DEFAULT_PLACE_ORDER, "threads", 0)
  const resetDevice = async () => {
    await db.settings.clear()
    await db.profiles.clear()
    await db.profiles.bulkPut([profile("a"), profile("b")])
  }
  try {
    await resetDevice()
    await saveSettings({ placeOrder: legacy, widePlacesMoreOpen: true })
    await syncAppSettings(transport)
    assert.deepEqual(remote["places:a"], { at: 1, value: { order: legacy, pinCount: 4 } })
    await saveBotPlaceOrder("a", custom, 2)
    await syncAppSettings(transport)
    assert.ok((remote["places:a"] as { at: number }).at > 1)
    assert.deepEqual(remote.unrelated, { at: 1, value: true })
    // Another device with a conflicting legacy value must not overwrite the actual edit.
    await resetDevice()
    await saveSettings({ placeOrder: DEFAULT_PLACE_ORDER.slice(), widePlacesMoreOpen: false })
    await syncAppSettings(transport)
    assert.deepEqual((await getSettings()).botPlaceOrders?.a, custom)
    assert.equal((await getSettings()).botPlacePinCounts?.a, 2)
    assert.equal((await getSettings()).widePlacesMoreOpen, false)
    // An actual save through the mounted hook changes one bot only.
    function Fixture() {
      const [order, save, count] = usePlaceOrder("a")
      return (
        <>
          <output>
            {order[0]}:{count}
          </output>
          <button onClick={() => save(DEFAULT_PLACE_ORDER, 4)}>Reset</button>
        </>
      )
    }
    await mount(<Fixture />, async () => {
      await until(() => find("output")?.textContent === "code:2", "pulled arrangement in live hook")
      await click(find("button"))
      await until(() => find("output")?.textContent === "chat:4", "reset immediately visible")
      await act(async () => {
        await syncAppSettings(transport)
      })
    })
    await saveBotPlaceOrder("b", legacy, 3)
    await syncAppSettings(transport)
    await resetDevice()
    await syncAppSettings(transport)
    const result = await getSettings()
    assert.deepEqual(result.botPlaceOrders?.a, DEFAULT_PLACE_ORDER)
    assert.equal(result.botPlacePinCounts?.a, 4)
    assert.deepEqual(result.botPlaceOrders?.b, legacy)
    assert.equal(result.botPlacePinCounts?.b, 3)
    assert.equal(result.widePlacesMoreOpen, undefined)
  } finally {
    await db.profiles.clear()
    await db.settings.clear()
  }
})

test("the mounted editor pushes through syncNow; an offline edit is kept until reconnection", async () => {
  const { syncNow } = await import("@/lib/sync")
  const oldFetch = globalThis.fetch
  let offline = false
  let remote: Record<string, unknown> = {}
  const custom = moveNavigationPlace(DEFAULT_PLACE_ORDER, "research", 0)
  const other = moveNavigationPlace(DEFAULT_PLACE_ORDER, "canvas", 0)
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
  try {
    await db.profiles.put(profile("a"))
    localStorage.setItem(
      "gots-next:sync-server",
      JSON.stringify({
        url: "https://sync.example",
        key: "test-key",
        group: "test-group",
      }),
    )
    localStorage.setItem("gots-next:legacy-import-done", "1")
    globalThis.fetch = (async (input, init) => {
      if (offline) throw new Error("offline")
      const doc = /\/sync\/docs\/([^?]+)/.exec(String(input))?.[1]
      if (!doc) return new Response(null, { status: 404 })
      if (doc === "settings") {
        if (init?.method === "POST") {
          remote = JSON.parse(String(init.body)).data
          return json({ etag: "v2" })
        }
        return json({ data: remote, etag: "v1" })
      }
      return init?.method === "POST" ? json({ etag: "v1" }) : new Response(null, { status: 404 })
    }) as typeof fetch
    function Fixture() {
      const [order, save, count] = usePlaceOrder("a")
      return (
        <>
          <output>
            {order[0]}:{count}
          </output>
          <button id="first" onClick={() => save(custom, 3)}>
            First
          </button>
          <button id="second" onClick={() => save(other, 2)}>
            Second
          </button>
        </>
      )
    }
    await mount(<Fixture />, async () => {
      await click(find("#first"))
      await until(() => Boolean(remote["places:a"]), "edit triggers real host settings push")
      assert.deepEqual((remote["places:a"] as { value: unknown }).value, {
        order: custom,
        pinCount: 3,
      })
      await syncNow()
      offline = true
      await click(find("#second"))
      await until(() => find("output")?.textContent === "canvas:2", "edit works offline")
      assert.equal(await syncNow(), false)
      assert.deepEqual((await getSettings()).botPlaceOrders?.a, other)
      offline = false
      assert.equal(await syncNow(), true)
      assert.deepEqual((remote["places:a"] as { value: unknown }).value, {
        order: other,
        pinCount: 2,
      })
      // A newer change adopted before the optimistic cache catches up must
      // still replace the local edit, rather than being masked indefinitely.
      remote["places:a"] = {
        at: Date.now() + 10_000,
        value: { order: custom, pinCount: 4 },
      }
      await act(async () => {
        await syncNow()
      })
      await until(
        () => find("output")?.textContent === "research:4",
        "newer remote edit replaces optimistic view",
      )
    })
  } finally {
    globalThis.fetch = oldFetch
    localStorage.clear()
    await db.profiles.clear()
    await db.settings.clear()
  }
})

test("the Lineup sidebar's arrangement reaches the host, and comes back", async () => {
  let remote: Record<string, unknown> = {}
  const transport: DocTransport = {
    async getDoc<T>() {
      return { data: structuredClone(remote) as T, etag: "v1" }
    },
    async putDoc(_name, data) {
      remote = structuredClone(data) as Record<string, unknown>
      return true
    },
    async deleteDoc() {
      assert.fail("must not delete settings")
    },
  }
  // The sidebar is no bot, so the arrangement it files is the one no profile list names.
  const moved = moveNavigationPlace(DEFAULT_PLACE_ORDER, "code", 0)
  try {
    await db.profiles.bulkPut([profile("a")])
    await saveBotPlaceOrder(LINEUP_ID, moved, 2)
    await syncAppSettings(transport, () => true, "g1")
    assert.deepEqual((remote[`places:${LINEUP_ID}`] as { value: unknown } | undefined)?.value, {
      order: moved,
      pinCount: 2,
    })
    // Another device on the same host document: nothing local yet, and the sidebar's order arrives.
    await db.settings.clear()
    await syncAppSettings(transport, () => true, "g1")
    assert.deepEqual((await getSettings()).botPlaceOrders?.[LINEUP_ID], moved)
    assert.equal((await getSettings()).botPlacePinCounts?.[LINEUP_ID], 2)
  } finally {
    await db.profiles.clear()
    await db.settings.clear()
  }
})

test("migration belongs to the first group and cannot replay to a different group", async () => {
  const docs = new Map<string, Record<string, unknown>>()
  const transport = (group: string): DocTransport => ({
    async getDoc<T>() {
      return { data: (docs.get(group) ?? {}) as T }
    },
    async putDoc(_name, data) {
      docs.set(group, data as Record<string, unknown>)
      return true
    },
    async deleteDoc() {
      assert.fail("must not delete")
    },
  })
  const legacy = moveNavigationPlace(DEFAULT_PLACE_ORDER, "projects", 0)
  const custom = moveNavigationPlace(DEFAULT_PLACE_ORDER, "threads", 0)
  try {
    await db.profiles.bulkPut([profile("a"), profile("b")])
    await saveSettings({
      placeOrder: legacy,
      botPlaceOrders: { a: custom },
      botPlacePinCounts: { a: 2 },
    })
    await syncAppSettings(transport("first"), () => true, "first")
    assert.equal((await getSettings()).botPlaceOrderGroups?.a, "first")
    assert.equal((await getSettings()).placeOrderMigrationGroup, "first")
    await syncAppSettings(transport("other"), () => true, "other")
    assert.equal(docs.has("other"), false, "old group's local values never upload to the new group")
    docs.set("other", { "places:a": { at: 1, value: { order: DEFAULT_PLACE_ORDER, pinCount: 3 } } })
    await syncAppSettings(transport("other"), () => true, "other")
    assert.equal((await getSettings()).botPlaceOrderGroups?.a, "other")
    assert.equal((await getSettings()).botPlacePinCounts?.a, 3)
    await db.settings.clear()
    await syncAppSettings(transport("first"), () => false, "first")
    assert.deepEqual(
      await getSettings(),
      {},
      "a disconnected/in-flight pull cannot repopulate forgotten cache",
    )
  } finally {
    await db.profiles.clear()
    await db.settings.clear()
  }
})
