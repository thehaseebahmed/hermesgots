import assert from "node:assert/strict"
import test from "node:test"

import { handleCommunity } from "../netlify/lib/community.ts"
import {
  handleRegistry,
  resolveDeviceSession,
  resolveHost,
  sha256,
} from "../netlify/lib/registry.ts"
import { memoryStore } from "./netlify-store.mjs"

const NOW = Date.UTC(2026, 10, 20, 12)
const USER_ID = "u1"
const TOKEN = "mh_signed_in_devices_test"
const TOKEN_HASH = await sha256(TOKEN)
const HOST_ID = "3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b"
const PICTURE = "https://avatars.githubusercontent.com/u/583231?v=4"

const host = { kind: "host", token: TOKEN }
const identity = {
  kind: "user",
  userId: USER_ID,
  provider: "github",
  pictureUrl: PICTURE,
}

function setup(options = { provider: "github", pictureUrl: PICTURE }) {
  const { provider, pictureUrl } = options
  const store = memoryStore()
  store.data.set(`host_credentials/${TOKEN_HASH}`, { userId: USER_ID, hostId: HOST_ID })
  store.data.set(`users/${USER_ID}/hosts/${HOST_ID}`, {
    tokenHash: TOKEN_HASH,
    createdAt: NOW,
    ...(provider ? { provider } : {}),
    ...(pictureUrl ? { pictureUrl } : {}),
  })
  return store
}

async function call(store, caller, method, route, options = {}) {
  const { query = {}, body, now = NOW } = options
  const url = new URL("https://x.test/api")
  url.searchParams.set("route", route)
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value)
  const req = new Request(url, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const res = await handleRegistry(req, {
    store,
    caller,
    inbox: async () => undefined,
    origins: ["https://hermesgots.dev"],
    now,
  })
  return { status: res.status, body: res.status === 204 ? null : await res.json() }
}

async function enrollDevice(
  store,
  deviceId,
  callerHost = host,
  body = { deviceId },
  expectedAccountId = USER_ID,
) {
  const res = await call(store, callerHost, "POST", "host-device", {
    body: { deviceId, ...body },
  })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.match(res.body.token, /^md_[0-9a-f]{48}$/)
  assert.equal(res.body.deviceId, deviceId)
  assert.equal(res.body.accountId, expectedAccountId)
  const auth = await resolveDeviceSession(store, res.body.token)
  assert.ok(auth, "the enrolled token resolves")
  return { token: res.body.token, caller: { kind: "device", ...auth } }
}

test("a host enrolls a device and the last sign-out disconnects it", async () => {
  const store = setup()
  const device = await enrollDevice(store, "device-a")
  assert.equal(device.caller.userId, USER_ID)
  assert.equal(device.caller.deviceId, "device-a")
  assert.equal(device.caller.provider, "github")
  assert.equal(device.caller.pictureUrl, PICTURE)

  const registered = await call(store, device.caller, "POST", "devices", {
    query: { id: "push-a" },
    body: { token: `token-${"a".repeat(30)}`, categories: ["chat_input"] },
  })
  assert.equal(registered.status, 200)
  assert.ok(store.data.has(`users/${USER_ID}/devices/push-a`))

  const out = await call(store, device.caller, "POST", "signed-in-device/signout", {
    body: { deviceId: "device-a", pushDevice: "push-a" },
  })
  assert.equal(out.status, 200)
  assert.deepEqual(out.body, { remaining: 0, disconnected: true, revoked: 1 })
  assert.equal(store.data.has(`users/${USER_ID}/devices/push-a`), false)
  assert.equal(await resolveDeviceSession(store, device.token), null)
  assert.equal((await resolveHost(store, TOKEN)).kind, "unknown")
  assert.equal(store.data.has(`users/${USER_ID}/hosts/${HOST_ID}`), false)
})

test("enrolling another device does not disconnect a host on the first sign-out", async () => {
  const store = setup()
  const first = await enrollDevice(store, "device-a")
  const second = await enrollDevice(store, "device-b")

  const one = await call(store, first.caller, "POST", "signed-in-device/signout", {
    body: { deviceId: "device-a" },
  })
  assert.equal(one.status, 200)
  assert.deepEqual(one.body, { remaining: 1, disconnected: false, revoked: 0 })
  assert.equal((await resolveHost(store, TOKEN)).kind, "credential")
  assert.equal(await resolveDeviceSession(store, first.token), null)
  assert.ok(await resolveDeviceSession(store, second.token), "the other device stays signed in")

  const last = await call(store, second.caller, "POST", "signed-in-device/signout", {
    body: { deviceId: "device-b" },
  })
  assert.deepEqual(last.body, { remaining: 0, disconnected: true, revoked: 1 })
  assert.equal((await resolveHost(store, TOKEN)).kind, "unknown")
})

test("a concurrent host rotation leaves one credential current and revoke refuses every orphan", async () => {
  const base = memoryStore()
  let waiting = []
  let armed = false
  const store = {
    ...base,
    async getWithMetadata(key, options) {
      const result = await base.getWithMetadata(key, options)
      if (armed && key.startsWith(`users/${USER_ID}/hosts/`)) {
        await new Promise((resolve) => {
          waiting.push(resolve)
          if (waiting.length === 2) {
            const waitingNow = waiting
            waiting = []
            for (const done of waitingNow) done()
          }
        })
      }
      return result
    },
  }
  const started = await call(store, identity, "POST", "host", { body: {} })
  assert.equal(started.status, 200)
  armed = true
  const [first, second] = await Promise.all([
    call(store, identity, "POST", "host", { body: { hostId: started.body.hostId } }),
    call(store, identity, "POST", "host", { body: { hostId: started.body.hostId } }),
  ])
  armed = false
  assert.deepEqual([first.status, second.status], [200, 200])
  const live = (
    await Promise.all([
      resolveHost(store, first.body.token),
      resolveHost(store, second.body.token),
    ])
  ).filter((auth) => auth.kind === "credential")
  assert.equal(live.length, 1, "only the host record's current token resolves")
  const revoked = await call(store, identity, "POST", "hosts/revoke", { body: {} })
  assert.equal(revoked.status, 200)
  assert.equal((await resolveHost(store, started.body.token)).kind, "unknown")
  assert.equal((await resolveHost(store, first.body.token)).kind, "unknown")
  assert.equal((await resolveHost(store, second.body.token)).kind, "unknown")
})

test("a device token authorises Community but not owner or host minting", async () => {
  const store = setup()
  const enrolled = await call(store, identity, "POST", "signed-in-devices", {
    body: { deviceId: "device-a" },
  })
  assert.equal(enrolled.status, 200)
  assert.equal(enrolled.body.devices, 1)
  const auth = await resolveDeviceSession(store, enrolled.body.token)
  assert.ok(auth)
  const device = { kind: "device", ...auth }

  const hostMint = await call(store, device, "POST", "host", { body: {} })
  const revoke = await call(store, device, "POST", "hosts/revoke", { body: {} })
  const bots = await call(store, device, "GET", "bots")
  assert.deepEqual([hostMint.status, revoke.status, bots.status], [404, 404, 404])
  assert.ok(store.data.has(`host_credentials/${TOKEN_HASH}`), "host minting stays closed")

  const push = await call(store, device, "POST", "devices", {
    query: { id: "push-a" },
    body: { token: `token-${"b".repeat(30)}` },
  })
  assert.equal(push.status, 200)

  // Device tokens carry no verified githubId and cannot join as GitHub.
  const registry = memoryStore()
  const communityStore = memoryStore()
  const deviceJoin = await handleCommunity(
    new Request("https://x.test/api?route=join", {
      method: "POST",
      body: JSON.stringify({}),
    }),
    {
      store: communityStore,
      registry,
      caller: {
        kind: "device",
        userId: auth.userId,
        provider: auth.provider,
      },
      github: async () => "octocat",
      githubHas: async () => false,
      now: NOW,
    },
  )
  assert.equal(deviceJoin.status, 403)

  // A direct Identity user carrying a server-managed githubId joins normally.
  const join = await handleCommunity(
    new Request("https://x.test/api?route=join", {
      method: "POST",
      body: JSON.stringify({}),
    }),
    {
      store: communityStore,
      registry,
      caller: {
        kind: "user",
        userId: auth.userId,
        provider: auth.provider,
        githubId: "583231",
      },
      github: async () => "octocat",
      githubHas: async () => false,
      now: NOW,
    },
  )
  assert.equal(join.status, 200)
  assert.equal((await join.json()).login, "octocat")
})

test("POST host persists Identity metadata and host-device ignores caller-supplied metadata", async () => {
  const store = memoryStore()
  const googleIdentity = {
    kind: "user",
    userId: "u-google",
    provider: "google",
    pictureUrl: "https://lh3.googleusercontent.com/a/real",
  }
  const minted = await call(store, googleIdentity, "POST", "host", { body: {} })
  assert.equal(minted.status, 200)
  const storedHost = store.data.get(`users/u-google/hosts/${minted.body.hostId}`)
  assert.equal(storedHost?.provider, "google")
  assert.equal(storedHost?.pictureUrl, "https://lh3.googleusercontent.com/a/real")

  const spoofed = await enrollDevice(
    store,
    "device-spoof",
    { kind: "host", token: minted.body.token },
    {
      provider: "github",
      pictureUrl: "https://avatars.githubusercontent.com/u/999?v=4",
    },
    "u-google",
  )
  assert.equal(spoofed.caller.provider, "google")
  assert.equal(spoofed.caller.pictureUrl, "https://lh3.googleusercontent.com/a/real")

  // Even a host record with no stored Identity metadata ignores caller-supplied values.
  const bareStore = setup({ provider: undefined, pictureUrl: undefined })
  const bare = await enrollDevice(bareStore, "device-bare", host, {
    provider: "github",
    pictureUrl: "https://avatars.githubusercontent.com/u/999?v=4",
  })
  assert.equal(bare.caller.provider, undefined)
  assert.equal(bare.caller.pictureUrl, undefined)

  // Rotating a host keeps stored Identity metadata when the rotating caller omits it.
  const rotated = await call(
    store,
    { kind: "user", userId: "u-google" },
    "POST",
    "host",
    { body: { hostId: minted.body.hostId } },
  )
  assert.equal(rotated.status, 200)
  const afterRotate = store.data.get(`users/u-google/hosts/${minted.body.hostId}`)
  assert.equal(afterRotate?.provider, "google")
  assert.equal(afterRotate?.pictureUrl, "https://lh3.googleusercontent.com/a/real")
})

