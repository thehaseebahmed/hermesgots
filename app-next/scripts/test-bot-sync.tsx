import assert from "node:assert/strict"
import test from "node:test"
import { act, useEffect } from "react"

import { renameBot } from "@/lib/bots"
import { db, deleteHostBots, saveLocalProfile, saveProfiles, type Profile } from "@/lib/db"
import { defaultFace, faceOf, readyFace, sameFace } from "@/lib/face"
import { faceType } from "@/lib/new-face"
import { hostBotId } from "@/lib/link-host"
import { linkHostFromInput } from "@/lib/link-host-runtime"
import { legacyImportDone } from "@/lib/legacy-netlify"
import { discoverProfiles } from "@/lib/profile-discovery"
import { syncNow, useSyncState } from "@/lib/sync"
import { mount, settle } from "./component-kit"

const DEFAULT_KEY = ["k", "host-default"].join("-")
const ALPHA_KEY = ["k", "host-alpha"].join("-")

const profile = (id: string, name: string, hostId?: string): Profile => ({
  id,
  name,
  baseUrl: `https://${hostId ?? id}.example/v1`,
  apiKey: "key",
  model: "hermes-agent",
  botId: "bubble",
  ...(hostId ? { hostId } : {}),
  hermesProfile: "default",
  createdAt: 1,
  updatedAt: 1,
})

async function clearDevice() {
  localStorage.clear()
  await db.profiles.clear()
  await db.conversations.clear()
  await db.tombstones.clear()
  await db.settings.clear()
}

function useSyncServer() {
  localStorage.setItem(
    "gots-next:sync-server",
    JSON.stringify({ url: "https://sync.example", key: "sync-key", group: "group-1" }),
  )
  localStorage.setItem("gots-next:legacy-import-done", "1")
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })

function fakeHost(
  initial: Record<string, Record<string, unknown>> = {},
  options: {
    features?: string[]
    profileFeatures?: string[]
    rootKey?: string
    profiles?: unknown[]
    runtime?: string
  } = {},
) {
  const docs = new Map<string, { etag: string; data: Record<string, unknown> }>(
    Object.entries(initial).map(([doc, data]) => [doc, { etag: `e0-${doc}`, data }]),
  )
  const calls: { method: string; url: string; doc?: string; body?: unknown }[] = []
  let etag = 0
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    if (url.includes("/.netlify/functions/sync")) {
      calls.push({ method, url, body })
      return json({ error: "Sign in first" }, 401)
    }
    if (url.endsWith("/info")) {
      const named = /\/p\/[^/]+\/info$/.test(url)
      const authorization = new Headers(init?.headers).get("authorization")
      if (!named && options.rootKey && authorization !== `Bearer ${options.rootKey}`) {
        return new Response(null, { status: 401 })
      }
      return json({
        name: "gots",
        profile: named ? "zero" : "default",
        display_name: named ? "Zero" : "Hermes",
        ...(!named && options.runtime ? { runtime: options.runtime } : {}),
        features: named
          ? (options.profileFeatures ?? options.features ?? ["sync_host"])
          : (options.features ?? ["sync_host"]),
      })
    }
    if (url.endsWith("/profiles")) {
      calls.push({ method, url, body })
      if (!options.profiles) return new Response(null, { status: 404 })
      return json({ object: "gots.profiles", profiles: options.profiles })
    }
    if (url.endsWith("/sync/group")) {
      return json({ hostId: "host-r", group: "group-1" })
    }
    if (url.endsWith("/profiles/rename")) {
      calls.push({ method, url, body })
      return json({ name: body.name, display_name: body.new_name })
    }
    const match = /\/sync\/docs\/([^?]+)/.exec(url)
    if (match) {
      const doc = decodeURIComponent(match[1])
      calls.push({ method, url, doc, body })
      if (method === "GET") {
        const held = docs.get(doc)
        return held ? json(held) : new Response(null, { status: 404 })
      }
      if (method === "POST" || method === "PUT") {
        const next = `e${++etag}`
        docs.set(doc, { etag: next, data: body.data })
        return json({ etag: next })
      }
    }
    calls.push({ method, url, body })
    return new Response("{}", { status: 404 })
  }) as typeof fetch
  return { docs, calls }
}

test("a bot rename updates the profile and the bots document with no registry call", async () => {
  await clearDevice()
  useSyncServer()
  const host = fakeHost()
  const realFetch = globalThis.fetch
  try {
    await db.profiles.put(profile("p1", "Hermes", "host-a"))
    await renameBot((await db.profiles.get("p1"))!, "Scout")

    const saved = await db.profiles.get("p1")
    assert.equal(saved?.name, "Scout", "the local profile carries the new name")
    assert.ok(saved && saved.updatedAt > 1, "the bot's merge clock moved")

    const put = host.calls.find((call) => call.method === "POST" && call.doc === "bots")
    assert.ok(put, "the rename writes the bots document")
    const remote = host.docs.get("bots")?.data as
      | Record<string, { value: { name: string } }>
      | undefined
    assert.equal(remote?.p1.value.name, "Scout")
    assert.equal(
      host.calls.some((call) => /registry|\.netlify\/functions/.test(call.url)),
      false,
      "the rename makes no registry call",
    )
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("a host that renames a bot without moving it keeps its address, and its name is the one answered", async () => {
  await clearDevice()
  useSyncServer()
  const host = fakeHost()
  const realFetch = globalThis.fetch
  try {
    // A Gots CLI bot: its profile's own name is its address, and its name is the display name.
    await db.profiles.put({
      ...profile("c1", "Codex", "host-c"),
      baseUrl: "https://host-c.example/p/codex/v1",
      hermesProfile: "codex",
      runtime: "codex",
    })

    await renameBot((await db.profiles.get("c1"))!, "Codes")

    const saved = await db.profiles.get("c1")
    assert.equal(saved?.name, "Codes", "the bot is called the name the host answered")
    assert.equal(
      saved?.baseUrl,
      "https://host-c.example/p/codex/v1",
      "the address it served at did not move",
    )
    assert.equal(saved?.hermesProfile, "codex", "the profile is still the one it was")

    const call = host.calls.find(
      (one) => one.method === "POST" && one.url.endsWith("/profiles/rename"),
    )
    assert.ok(call, "the rename is posted to the host")
    assert.deepEqual(
      call.body,
      { name: "codex", new_name: "Codes" },
      "the body names the profile that renames, not the name it takes",
    )
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("host removal deletes the host's bots and leaves bot tombstones for the bots document", async () => {
  await clearDevice()
  useSyncServer()
  const host = fakeHost()
  const realFetch = globalThis.fetch
  try {
    await db.profiles.bulkPut([
      profile("a1", "Alpha", "host-a"),
      profile("a2", "Beta", "host-a"),
      profile("b1", "Other", "host-b"),
    ])

    await deleteHostBots("host-a")

    assert.deepEqual(
      (await db.profiles.toArray()).map((one) => one.id),
      ["b1"],
      "only the removed host's bots are deleted",
    )
    assert.deepEqual(
      (await db.tombstones.toArray()).map((one) => one.id).sort(),
      ["bot:a1", "bot:a2"],
      "each deleted bot leaves its tombstone",
    )

    await syncNow()

    assert.deepEqual(
      host.calls
        .filter((call) => call.doc === "bots")
        .map(({ method }) => method)
        .slice(0, 2),
      ["GET", "POST"],
      "the tombstones reach the bots document",
    )
    const remote = host.docs.get("bots")!.data as Record<
      string,
      { deleted?: boolean; value?: { name: string } }
    >
    assert.equal(remote.a1.deleted, true)
    assert.equal(remote.a2.deleted, true)
    assert.equal(remote.b1.value?.name, "Other")
    assert.equal(await db.tombstones.count(), 0, "the pushed tombstones are cleared")
    assert.equal(
      host.calls.some((call) => /registry|\.netlify\/functions/.test(call.url)),
      false,
      "no registry call is made",
    )
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("sync adds a bot row for each profile the host serves", async () => {
  await clearDevice()
  useSyncServer()
  const host = fakeHost(
    {},
    {
      features: ["sync_host", "profiles_list"],
      profiles: [
        {
          name: "default",
          display_name: "Hermes",
          base_url: "https://profiles.example",
          api_key: DEFAULT_KEY,
          previous_names: [],
        },
        {
          name: "alpha",
          display_name: "Alpha",
          base_url: "https://profiles.example/p/alpha",
          api_key: ALPHA_KEY,
          previous_names: [],
        },
      ],
    },
  )
  const realFetch = globalThis.fetch
  try {
    await db.profiles.put({
      ...profile(hostBotId("https://profiles.example"), "Hermes", "host-r"),
      baseUrl: "https://profiles.example/v1",
      apiKey: DEFAULT_KEY,
      hermesProfile: "default",
    })

    await syncNow()

    const alpha = await db.profiles.get(hostBotId("https://profiles.example/p/alpha"))
    assert.ok(alpha, "the host's other profile becomes a bot")
    assert.equal(alpha.name, "Alpha")
    assert.equal(alpha.baseUrl, "https://profiles.example/p/alpha/v1")
    assert.equal(alpha.apiKey, ALPHA_KEY)
    assert.ok(alpha.face, "discovery saves a face")
    const root = await db.profiles.get(hostBotId("https://profiles.example"))
    assert.ok(root)
    assert.notEqual(faceType(alpha.face), faceType(faceOf(root.face, root.id)))
    assert.equal(alpha.hermesProfile, "alpha")
    assert.equal(alpha.hostId, "host-r", "it belongs to the linked host")

    const remote = host.docs.get("bots")?.data as
      | Record<string, { value: { name: string } }>
      | undefined
    assert.equal(remote?.alpha?.value?.name ?? remote?.[alpha.id]?.value?.name, "Alpha")
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("sync renames a bot row when the host renames its profile", async () => {
  await clearDevice()
  useSyncServer()
  const oldId = hostBotId("https://renames.example/p/alpha")
  fakeHost(
    {},
    {
      features: ["sync_host", "profiles_list"],
      profiles: [
        {
          name: "default",
          display_name: "Hermes",
          base_url: "https://renames.example",
          api_key: DEFAULT_KEY,
          previous_names: [],
        },
        {
          name: "beta",
          display_name: "Beta",
          base_url: "https://renames.example/p/beta",
          api_key: ALPHA_KEY,
          previous_names: ["alpha"],
        },
      ],
    },
  )
  const realFetch = globalThis.fetch
  try {
    await db.profiles.bulkPut([
      {
        ...profile(hostBotId("https://renames.example"), "Hermes", "host-r"),
        baseUrl: "https://renames.example/v1",
        apiKey: DEFAULT_KEY,
        hermesProfile: "default",
      },
      {
        ...profile(oldId, "Alpha", "host-r"),
        baseUrl: "https://renames.example/p/alpha/v1",
        apiKey: ALPHA_KEY,
        hermesProfile: "alpha",
        face: { hue: 12, eyes: "pill", finish: "chalk", lobes: 6, tone: "light", turn: 0.4 },
        createdAt: 5,
      },
    ])

    await syncNow()

    const renamed = await db.profiles.get(oldId)
    assert.ok(renamed, "the same row stays under its own id")
    assert.equal(renamed.name, "Beta")
    assert.equal(renamed.baseUrl, "https://renames.example/p/beta/v1")
    assert.equal(renamed.hermesProfile, "beta")
    assert.equal(renamed.face?.hue, 12, "the bot's local face survives the rename")
    assert.equal(
      await db.profiles.get(hostBotId("https://renames.example/p/beta")),
      undefined,
      "no second row is made at the new address",
    )
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

async function seedOldVaultKey() {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ])
  const opening = indexedDB.open("gots", 5)
  opening.onupgradeneeded = () => {
    opening.result.createObjectStore("vault", { keyPath: "id" })
  }
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    opening.onsuccess = () => resolve(opening.result)
    opening.onerror = () => reject(opening.error)
  })
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction("vault", "readwrite")
    transaction.objectStore("vault").put({ id: "key", userId: "old-account", key })
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
  })
  database.close()
}

async function dropOldVault() {
  await new Promise<void>((resolve) => {
    const removing = indexedDB.deleteDatabase("gots")
    removing.onsuccess = removing.onerror = removing.onblocked = () => resolve()
  })
}

test("a failing old Netlify session never blocks host sync or shows an error", async () => {
  await clearDevice()
  await dropOldVault()
  useSyncServer()
  localStorage.removeItem("gots-next:legacy-import-done")
  await seedOldVaultKey()
  document.cookie = `nf_jwt=${encodeURIComponent("old-session")}`
  const remote = {
    at: 100,
    value: {
      name: "Remote",
      baseUrl: "https://remote.example/v1",
      apiKey: "remote-key",
      model: "hermes-agent",
      botId: "bubble",
      createdAt: 100,
    },
  }
  const host = fakeHost({ bots: { remote } })
  const realFetch = globalThis.fetch
  const errorRef = { current: undefined as string | undefined }
  function Watch() {
    const sync = useSyncState()
    useEffect(() => {
      errorRef.current = sync.error
    }, [sync.error])
    return null
  }
  try {
    await mount(<Watch />, async () => {
      await act(async () => {
        await syncNow()
      })
      await settle()
      assert.equal(errorRef.current, undefined, "the old Netlify failure is not a sync error")
      assert.ok(
        host.calls.some((call) => call.method === "GET" && call.doc === "bots"),
        "the host bots document was still pulled",
      )
      assert.equal((await db.profiles.get("remote"))?.apiKey, "remote-key")
      assert.equal(legacyImportDone(), false, "the import stays pending for a later pass")
    })
  } finally {
    document.cookie = "nf_jwt=; expires=Thu, 01 Jan 1970 00:00:00 GMT"
    globalThis.fetch = realFetch
    await clearDevice()
    await dropOldVault()
  }
})

test("linking a host refuses when its synced bots cannot be read, leaving the saved bot untouched", async () => {
  await clearDevice()
  const realFetch = globalThis.fetch
  const id = hostBotId("https://sync.example")
  const face = readyFace(2)
  const host = fakeHost({
    bots: {
      [id]: {
        at: 100,
        value: {
          name: "Scout",
          baseUrl: "https://sync.example/v1",
          apiKey: "host-key",
          model: "hermes-agent",
          botId: "bubble",
          hostId: "host-r",
          face,
          vocabulary: ["Gots"],
          createdAt: 100,
        },
      },
    },
  })
  const baseFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if ((init?.method ?? "GET") === "GET" && url.includes("/sync/docs/bots")) {
      return json({ error: { message: "Host is busy" } }, 503)
    }
    return baseFetch(input, init)
  }) as typeof fetch
  try {
    await assert.rejects(
      linkHostFromInput({ url: "https://sync.example", key: "host-key" }),
      /Couldn't read this host's synced bots/,
    )
    assert.equal(
      await db.profiles.get(id),
      undefined,
      "no bare bot row is saved over the synced one",
    )
    const kept = host.docs.get("bots")?.data as
      Record<string, { value?: { name?: string } }> | undefined
    assert.equal(kept?.[id]?.value?.name, "Scout", "the synced bot row keeps its name")
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("a new device linking the sync host keeps the bot's name, coin and vocabulary another device saved", async () => {
  await clearDevice()
  const id = hostBotId("https://sync.example")
  const face = readyFace(4)
  const host = fakeHost({
    bots: {
      [id]: {
        at: 100,
        value: {
          name: "Scout",
          baseUrl: "https://sync.example/v1",
          apiKey: "host-key",
          model: "hermes-agent",
          botId: "bubble",
          hostId: "host-r",
          face,
          vocabulary: ["Gots", "Hermes"],
          muted: true,
          createdAt: 100,
        },
      },
    },
  })
  const realFetch = globalThis.fetch
  try {
    await linkHostFromInput({ url: "https://sync.example", key: "host-key" })
    const saved = await db.profiles.get(id)
    assert.equal(saved?.name, "Scout", "the bot keeps the name another device saved")
    assert.ok(saved?.face && sameFace(saved.face, face), "the bot keeps its coin face")
    assert.deepEqual(saved?.vocabulary, ["Gots", "Hermes"], "the bot keeps its vocabulary")
    assert.equal(saved?.muted, true, "the bot keeps its muted choice")
    const kept = host.docs.get("bots")?.data as
      | Record<string, { value?: { name?: string; face?: unknown; vocabulary?: string[] } }>
      | undefined
    assert.equal(kept?.[id]?.value?.name, "Scout", "the bots document keeps the synced name")
    assert.deepEqual(kept?.[id]?.value?.face, face, "the bots document keeps the coin face")
    assert.deepEqual(
      kept?.[id]?.value?.vocabulary,
      ["Gots", "Hermes"],
      "the bots document keeps the synced vocabulary",
    )
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("a device that returns after another device linked keeps its bot's coin face", async () => {
  await clearDevice()
  const id = hostBotId("https://sync.example")
  const face = readyFace(6)
  const value = {
    name: "Scout",
    baseUrl: "https://sync.example/v1",
    apiKey: "host-key",
    model: "hermes-agent",
    botId: "bubble",
    hostId: "host-r",
    face,
    vocabulary: ["Gots"],
    createdAt: 100,
  }
  fakeHost({ bots: { [id]: { at: 100, value } } })
  const realFetch = globalThis.fetch
  try {
    useSyncServer()
    await db.profiles.put({ ...value, id, updatedAt: 100 } as Profile)
    await syncNow()

    await clearDevice()
    await linkHostFromInput({ url: "https://sync.example", key: "host-key" })

    await clearDevice()
    useSyncServer()
    await db.profiles.put({ ...value, id, updatedAt: 100 } as Profile)
    await syncNow()

    const back = await db.profiles.get(id)
    assert.ok(back?.face && sameFace(back.face, face), "the returning device keeps the coin face")
    assert.equal(back?.name, "Scout", "the returning device keeps the bot's name")
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("re-linking a host clears its bot tombstone and writes a live row", async () => {
  await clearDevice()
  useSyncServer()
  const host = fakeHost()
  const realFetch = globalThis.fetch
  const id = hostBotId("https://relink.example")
  try {
    await db.tombstones.put({ id: `bot:${id}`, profileId: id, deletedAt: 5 })
    await linkHostFromInput({ url: "https://relink.example", key: "relink-key" })
    assert.equal(
      await db.tombstones.get(`bot:${id}`),
      undefined,
      "re-linking clears the bot's tombstone",
    )
    const saved = await db.profiles.get(id)
    assert.ok(saved, "the re-linked bot is saved locally")
    assert.equal(saved.apiKey, "relink-key")
    const bots = host.docs.get("bots")?.data as
      | Record<string, { deleted?: boolean; value?: { apiKey?: string } }>
      | undefined
    assert.ok(bots?.[id]?.value, "the first sync after re-linking carries the live row")
    assert.notEqual(bots?.[id]?.deleted, true)
    assert.equal(bots?.[id]?.value?.apiKey, "relink-key")
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("discovery uses the host this device dialled, not the host's saved address", async () => {
  await clearDevice()
  useSyncServer()
  fakeHost(
    {},
    {
      features: ["sync_host", "profiles_list"],
      profiles: [
        { name: "default", display_name: "Hermes", base_url: "http://container:8642", api_key: DEFAULT_KEY, previous_names: [] },
        { name: "alpha", display_name: "Alpha", base_url: "http://container:8642/p/alpha", api_key: ALPHA_KEY, previous_names: [] },
      ],
    },
  )
  const realFetch = globalThis.fetch
  try {
    await db.profiles.put({
      ...profile(hostBotId("https://public.example"), "Hermes", "host-r"),
      baseUrl: "https://public.example/v1",
      apiKey: DEFAULT_KEY,
      hermesProfile: "default",
    })

    await syncNow()

    const alpha = await db.profiles.get(hostBotId("https://public.example/p/alpha"))
    assert.ok(alpha, "the other profile arrives")
    assert.equal(alpha.baseUrl, "https://public.example/p/alpha/v1", "the phone's own host is used")
    assert.equal(alpha.apiKey, ALPHA_KEY)
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("profiles that share an API key do not overwrite one another", async () => {
  await clearDevice()
  useSyncServer()
  const shared = "k-shared"
  fakeHost(
    {},
    {
      features: ["sync_host", "profiles_list"],
      profiles: [
        { name: "default", display_name: "Hermes", base_url: "https://shared.example", api_key: shared, previous_names: [] },
        { name: "finance", display_name: "Finance", base_url: "https://shared.example/p/finance", api_key: shared, previous_names: [] },
        { name: "ops", display_name: "Ops", base_url: "https://shared.example/p/ops", api_key: shared, previous_names: [] },
        { name: "zero", display_name: "Zero", base_url: "https://shared.example/p/zero", api_key: shared, previous_names: [] },
        { name: "lobster", display_name: "Lobster", base_url: "https://shared.example/p/lobster", api_key: shared, previous_names: [] },
        { name: "sulehri", display_name: "Sulehri", base_url: "https://shared.example/p/sulehri", api_key: shared, previous_names: [] },
      ],
    },
  )
  const realFetch = globalThis.fetch
  try {
    await db.profiles.put({
      ...profile(hostBotId("https://shared.example"), "Hermes", "host-r"),
      baseUrl: "https://shared.example/v1",
      apiKey: shared,
      hermesProfile: "default",
    })

    await syncNow()

    const names = (await db.profiles.toArray()).map((one) => one.hermesProfile).sort()
    assert.deepEqual(names, ["default", "finance", "lobster", "ops", "sulehri", "zero"])
    const zero = await db.profiles.get(hostBotId("https://shared.example/p/zero"))
    assert.ok(zero, "zero keeps its own row")
    const root = await db.profiles.get(hostBotId("https://shared.example"))
    assert.equal(root?.hermesProfile, "default", "the default row stays at the root")
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("a root row left on a named profile is repaired with its chats", async () => {
  await clearDevice()
  useSyncServer()
  const root = hostBotId("https://repair.example")
  const shared = "k-repair"
  fakeHost(
    {},
    {
      features: ["sync_host", "profiles_list"],
      profiles: [
        { name: "default", display_name: "Hermes", base_url: "https://repair.example", api_key: shared, previous_names: [] },
        { name: "zero", display_name: "Zero", base_url: "https://repair.example/p/zero", api_key: shared, previous_names: [] },
      ],
    },
  )
  const realFetch = globalThis.fetch
  try {
    await db.profiles.put({
      ...profile(root, "Zero", "host-r"),
      baseUrl: "https://repair.example/p/zero/v1",
      apiKey: shared,
      hermesProfile: "zero",
    })
    await db.conversations.put({
      id: "chat-zero",
      profileId: root,
      hermesSessionId: "s1",
      title: "Zero's chat",
      createdAt: 1,
      updatedAt: 1,
      changedAt: 1,
    })

    await syncNow()

    const zero = hostBotId("https://repair.example/p/zero")
    assert.equal((await db.profiles.get(root))?.hermesProfile, "default")
    assert.equal((await db.profiles.get(zero))?.name, "Zero", "zero moves to its own id")
    assert.equal((await db.conversations.get("chat-zero"))?.profileId, zero, "its chat moves too")
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("a stale root row merges its chats into the named profile that already exists", async () => {
  await clearDevice()
  useSyncServer()
  const root = hostBotId("https://merge.example")
  const zero = hostBotId("https://merge.example/p/zero")
  const shared = "k-merge"
  fakeHost(
    {},
    {
      features: ["sync_host", "profiles_list"],
      profiles: [
        { name: "default", display_name: "Hermes", base_url: "https://merge.example", api_key: shared, previous_names: [] },
        { name: "zero", display_name: "Zero", base_url: "https://merge.example/p/zero", api_key: shared, previous_names: [] },
      ],
    },
  )
  const realFetch = globalThis.fetch
  try {
    await db.profiles.bulkPut([
      {
        ...profile(root, "Zero", "host-r"),
        baseUrl: "https://merge.example/p/zero/v1",
        apiKey: shared,
        hermesProfile: "zero",
      },
      {
        ...profile(zero, "Zero", "host-r"),
        baseUrl: "https://merge.example/p/zero/v1",
        apiKey: shared,
        hermesProfile: "zero",
      },
    ])
    await db.conversations.put({
      id: "chat-zero",
      profileId: root,
      hermesSessionId: "s1",
      title: "Zero's chat",
      createdAt: 1,
      updatedAt: 1,
      changedAt: 1,
    })

    await syncNow()

    assert.equal((await db.profiles.get(root))?.hermesProfile, "default")
    assert.equal((await db.profiles.get(zero))?.name, "Zero")
    assert.equal((await db.conversations.get("chat-zero"))?.profileId, zero)
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("discovery records each bot's agent, and its coin takes that agent's outline", async () => {
  await clearDevice()
  const key = "k-agents"
  const root = hostBotId("https://agents.example")
  const codex = hostBotId("https://agents.example/p/codex")
  const realFetch = globalThis.fetch
  fakeHost(
    {},
    {
      features: ["sync_host", "profiles_list"],
      runtime: "claude",
      profiles: [
        { name: "default", display_name: "Claude", base_url: "https://agents.example", api_key: key, previous_names: [] },
        { name: "codex", display_name: "Codex", runtime: "codex", base_url: "https://agents.example/p/codex", api_key: key, previous_names: [] },
      ],
    },
  )
  try {
    await db.profiles.put({ ...profile(root, "Claude"), baseUrl: "https://agents.example/v1", apiKey: key })

    await discoverProfiles()

    const claude = await db.profiles.get(root)
    const added = await db.profiles.get(codex)
    assert.equal(claude?.runtime, "claude", "the default row takes the root's own runtime")
    assert.equal(added?.runtime, "codex", "a listed row takes the listing's runtime")
    assert.equal(faceOf(claude?.face, root, claude?.runtime).shape, "terminal")
    assert.equal(faceOf(added?.face, codex, added?.runtime).shape, "dewdrop")
    assert.equal(added?.face?.finish, "matte", "a new Codex coin starts matte")
    assert.equal(added?.face?.shape, undefined, "the outline is never saved with the face")
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("a repair moves the row to its own address even when the host cannot answer", async () => {
  await clearDevice()
  const root = hostBotId("https://offline.example")
  const zero = hostBotId("https://offline.example/p/zero")
  const realFetch = globalThis.fetch
  try {
    await db.profiles.put({
      ...profile(root, "Zero", "host-r"),
      baseUrl: "https://offline.example/v1",
      apiKey: "k-offline",
      hermesProfile: "zero",
    })
    globalThis.fetch = (async () => {
      throw new Error("offline")
    }) as typeof fetch

    await discoverProfiles()

    assert.equal((await db.profiles.get(root))?.hermesProfile, undefined, "the root row moves")
    assert.equal((await db.profiles.get(zero))?.baseUrl, "https://offline.example/p/zero/v1")
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("a host with no default row is still listed through a named row's shared key", async () => {
  await clearDevice()
  useSyncServer()
  const shared = "k-no-default"
  const zero = hostBotId("https://nodefault.example/p/zero")
  const root = hostBotId("https://nodefault.example")
  fakeHost(
    {},
    {
      features: ["sync_host", "profiles_list"],
      profileFeatures: [],
      rootKey: shared,
      profiles: [
        { name: "default", display_name: "Hermes", base_url: "https://nodefault.example", api_key: shared, previous_names: [] },
        { name: "zero", display_name: "Zero", base_url: "https://nodefault.example/p/zero", api_key: shared, previous_names: [] },
      ],
    },
  )
  const realFetch = globalThis.fetch
  try {
    await db.profiles.put({
      ...profile(zero, "Zero", "host-r"),
      baseUrl: "https://nodefault.example/p/zero/v1",
      apiKey: shared,
      hermesProfile: "zero",
    })

    await syncNow()

    const rows = await db.profiles.toArray()
    assert.equal(rows.length, 2, "default and zero, with no duplicate zero")
    assert.equal((await db.profiles.get(root))?.hermesProfile, "default")
    assert.equal((await db.profiles.get(zero))?.name, "Zero")
    assert.equal((await db.profiles.get(root))?.name, "Hermes")
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("a named row with its own key does not hide another row's shared key", async () => {
  await clearDevice()
  useSyncServer()
  const shared = "k-shared-root"
  const own = "k-own-key"
  const lobster = hostBotId("https://many.example/p/lobster")
  const zero = hostBotId("https://many.example/p/zero")
  const root = hostBotId("https://many.example")
  fakeHost(
    {},
    {
      features: ["sync_host", "profiles_list"],
      profileFeatures: [],
      rootKey: shared,
      profiles: [
        { name: "default", display_name: "Hermes", base_url: "https://many.example", api_key: shared, previous_names: [] },
        { name: "lobster", display_name: "Lobster", base_url: "https://many.example/p/lobster", api_key: own, previous_names: [] },
        { name: "zero", display_name: "Zero", base_url: "https://many.example/p/zero", api_key: shared, previous_names: [] },
      ],
    },
  )
  const realFetch = globalThis.fetch
  try {
    await db.profiles.bulkPut([
      { ...profile(lobster, "Lobster", "host-r"), baseUrl: "https://many.example/p/lobster/v1", apiKey: own, hermesProfile: "lobster" },
      { ...profile(zero, "Zero", "host-r"), baseUrl: "https://many.example/p/zero/v1", apiKey: shared, hermesProfile: "zero" },
    ])

    await syncNow()

    assert.equal((await db.profiles.get(root))?.hermesProfile, "default")
    assert.equal((await db.profiles.get(lobster))?.name, "Lobster")
    assert.equal((await db.profiles.get(zero))?.name, "Zero")
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})


test("local allocation reserves a hidden legacy or saved coin and serializes simultaneous creates", async () => {
  await clearDevice()
  try {
    const old = profile("legacy", "Legacy")
    await db.profiles.put({ ...old, disabled: true })
    await db.profiles.put({ ...profile("hidden", "Hidden"), disabled: true, face: defaultFace("new-a") })
    await Promise.all(["new-a","new-b","new-c","new-d"].map(id => saveLocalProfile(profile(id,id))))
    const rows = await db.profiles.toArray()
    const before = rows.filter(p => p.disabled).map(p => faceType(faceOf(p.face,p.id)))
    const created = rows.filter(p => !p.disabled)
    assert.ok(created.every(p => p.face), "persist each coin at creation")
    assert.equal(new Set(created.map(p => faceType(p.face!))).size, created.length)
    assert.ok(created.every(p => !before.includes(faceType(p.face!))))
    const one = created[0]
    await saveLocalProfile(profile(one.id,"Renamed"))
    assert.deepEqual((await db.profiles.get(one.id))?.face,one.face,"a duplicate discovery/create race keeps the already reserved face")
    const synced = { ...profile("remote","Remote"), face: one.face }
    await saveProfiles([synced])
    assert.deepEqual((await db.profiles.get("remote"))?.face,one.face,"do not overwrite existing synced or explicitly picked faces")
  } finally { await clearDevice() }
})

test("first link remains customizable, later local links reserve unused coins", async () => {
  await clearDevice()
  try {
    const first = profile("first","First")
    await saveLocalProfile(first,{firstLink:true})
    assert.equal((await db.profiles.get(first.id))?.face,undefined,"onboarding still offers the first face")
    const minted = profile("second","Second")
    await saveLocalProfile(minted,{firstLink:true})
    const after = await db.profiles.get(minted.id)
    assert.ok(after?.face)
    assert.notEqual(faceType(after.face),faceType(defaultFace(first.id)))
  } finally { await clearDevice() }
})
