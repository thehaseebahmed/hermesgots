import assert from "node:assert/strict"
import test from "node:test"

import { handleRegistry, sha256 } from "../netlify/lib/registry.ts"
import { memoryStore } from "./netlify-store.mjs"

const NOW = Date.UTC(2026, 10, 13, 12)
const USER_ID = "u1"
const TOKEN = "mh_registry_test"
/** What the plugin's token hashes to, by the rule the handler reads it with. */
const TOKEN_HASH = await sha256(TOKEN)
const HOST_ID = "3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b"
const OTHER_HOST_ID = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d"
const KEY_ID = "0123456789abcdef"
const SEALED = { v: 1, epk: "ZXBr", iv: "aXY=", ct: "Y3Q=" }

/** The account's inbox, as the site's vault document publishes it. */
const INBOX = { keyId: KEY_ID, publicKey: "-----BEGIN PUBLIC KEY-----\nnot read here\n" }

const user = { kind: "user", userId: USER_ID }
const host = { kind: "host", token: TOKEN }

/** A store holding this site's one linked host: the credential, and its host record. */
function setup() {
  const store = memoryStore()
  store.data.set(`host_credentials/${TOKEN_HASH}`, { userId: USER_ID, hostId: HOST_ID })
  store.data.set(`users/${USER_ID}/hosts/${HOST_ID}`, { tokenHash: TOKEN_HASH, createdAt: NOW })
  return store
}

/** A bot the host published, as the registry holds it: ids, a flag and a sealed record. */
function publish(store, botId, hostId = HOST_ID) {
  store.data.set(`users/${USER_ID}/bots/${botId}`, {
    hostId,
    keyId: KEY_ID,
    sealed: SEALED,
    enabled: true,
    createdAt: NOW,
    updatedAt: NOW,
  })
}

function register(store, deviceId) {
  store.data.set(`users/${USER_ID}/devices/${deviceId}`, {
    token: `token-${deviceId}`,
    updatedAt: NOW,
  })
}

/**
 * A sender that takes everything, so a push's own path is what the test reads. `gone` names a token
 * Firebase no longer knows, which a clear is answered with exactly as a push is.
 */
function sender(gone = "") {
  const sent = []
  const cleared = []
  const widgetRefreshed = []
  const answer = (token) => (token === gone ? "gone" : "ok")
  return {
    sent,
    cleared,
    widgetRefreshed,
    async send(token, kind, category) {
      sent.push({ token, kind, category })
      return answer(token)
    },
    async clear(token, sessionId) {
      cleared.push({ token, session_id: sessionId })
      return answer(token)
    },
    async widgetRefresh(token, canvasId) {
      widgetRefreshed.push({ token, canvas_id: canvasId })
      return answer(token)
    },
    async test() {
      return null
    },
  }
}

async function call(store, caller, method, route, options = {}) {
  const { query = {}, body, now = NOW, fcm } = options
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
    inbox: async () => INBOX,
    origins: ["https://hermesgots.dev"],
    fcm,
    now,
  })
  return { status: res.status, body: res.status === 204 ? null : await res.json() }
}

test("the host code link routes are gone", async () => {
  const store = setup()

  const claim = await call(store, user, "POST", "claim", {
    body: { codeId: "ABCDEFGH", secret: "ABCDEFGH12345678" },
  })
  const codes = await call(store, user, "POST", "codes", {
    body: { codeId: "ABCDEFGH", secretHash: "a".repeat(64) },
  })

  assert.equal(claim.status, 404)
  assert.equal(codes.status, 404)
})

test("a host token is refused after the link retirement", async () => {
  const store = memoryStore()
  store.data.set(`tokens/${TOKEN_HASH}`, { userId: USER_ID, hostId: HOST_ID })

  const res = await call(store, host, "GET", "inbox")

  assert.equal(res.status, 410)
  assert.equal(res.body.error, "Host links are retired")
})

test("an account mints a scoped host credential and an old host token stays refused", async () => {
  const store = memoryStore()
  // An mh_-shaped bearer token, as a plugin would send it.
  const minted = await call(store, user, "POST", "host", { body: {} })

  assert.equal(minted.status, 200)
  assert.match(minted.body.hostId, /^[0-9a-f-]{36}$/)
  assert.match(minted.body.token, /^mh_[0-9a-f]{48}$/)
  const hash = await sha256(minted.body.token)
  assert.deepEqual(store.data.get(`host_credentials/${hash}`), {
    userId: USER_ID,
    hostId: minted.body.hostId,
  })
  assert.deepEqual(store.data.get(`users/${USER_ID}/hosts/${minted.body.hostId}`), {
    tokenHash: hash,
    createdAt: NOW,
  })
  assert.equal(store.data.has(`tokens/${hash}`), false, "the new credential is no legacy record")

  const mintedHost = { kind: "host", token: minted.body.token }
  register(store, "d1")
  const relay = await call(store, mintedHost, "POST", "push/dismiss", {
    body: { session_id: "s1" },
    fcm: sender(),
  })
  assert.equal(relay.status, 200)
  assert.deepEqual(relay.body, { sent: 1, failed: 0 })

  // An old token record is refused with 410, and a credential shaped like one but never issued is 401.
  store.data.set(`tokens/${await sha256("mh_old_token")}`, { userId: USER_ID, hostId: HOST_ID })
  const legacy = await call(store, { kind: "host", token: "mh_old_token" }, "POST", "push/dismiss", {
    body: { session_id: "s1" },
    fcm: sender(),
  })
  assert.equal(legacy.status, 410)
  const unknown = await call(store, { kind: "host", token: "mh_never_issued" }, "POST", "push/dismiss", {
    body: { session_id: "s1" },
    fcm: sender(),
  })
  assert.equal(unknown.status, 401)
})

test("a host credential relays an approval to a registered Android device", async () => {
  const store = setup()
  register(store, "d1")
  const fcm = sender()

  const res = await call(store, host, "POST", "push", {
    body: {
      kind: "approval",
      category: "chat_input",
      session_id: "s1",
      title: "Fix the build",
      body: "Clear the build",
      actions: [{ label: "Allow once", url: "https://bot.example/api/plugins/gots/push/answer/once-1" }],
    },
    fcm,
  })

  assert.equal(res.status, 200)
  assert.deepEqual(res.body, { sent: 1, failed: 0, skipped: 0, muted: 0 })
  assert.deepEqual(fcm.sent, [{ token: "token-d1", kind: "approval", category: "chat_input" }])
})

test("revoking the account host credentials refuses the relay at once", async () => {
  const store = setup()

  const revoked = await call(store, user, "POST", "hosts/revoke")

  assert.equal(revoked.status, 200)
  assert.deepEqual(revoked.body, { revoked: 1 })
  assert.equal(store.data.has(`host_credentials/${TOKEN_HASH}`), false)
  assert.equal(store.data.has(`users/${USER_ID}/hosts/${HOST_ID}`), false)
  const after = await call(store, host, "POST", "push/dismiss", {
    body: { session_id: "s1" },
    fcm: sender(),
  })
  assert.equal(after.status, 401)
})

test("host routes inbox, bots and seen stay closed to a credential", async () => {
  const store = setup()
  publish(store, "b1")

  const inbox = await call(store, host, "GET", "inbox")
  const put = await call(store, host, "PUT", "bots", {
    query: { id: "b1" },
    body: { keyId: KEY_ID, sealed: SEALED },
  })
  const remove = await call(store, host, "DELETE", "bots", { query: { id: "b1" } })
  const seen = await call(store, host, "POST", "seen", {
    body: { bots: ["b1"], pluginVersion: "0.41.2" },
  })

  assert.deepEqual([inbox.status, put.status, remove.status, seen.status], [404, 404, 404, 404])
  assert.equal(store.data.has(`users/${USER_ID}/bots/b1`), true)
  assert.equal(store.data.has(`users/${USER_ID}/seen/b1`), false)
})

test("deleting a host takes its token and its bots, and no other host's", async () => {
  const store = setup()
  publish(store, "b1")
  publish(store, "b2", OTHER_HOST_ID)

  const res = await call(store, user, "DELETE", "hosts", { query: { id: HOST_ID } })

  assert.equal(res.status, 204)
  // The plugin loses its way in, and everything the host published is unreachable with it.
  assert.equal(store.data.has(`host_credentials/${TOKEN_HASH}`), false)
  assert.equal(store.data.has(`users/${USER_ID}/hosts/${HOST_ID}`), false)
  assert.equal(store.data.has(`users/${USER_ID}/bots/b1`), false)
  // Another host's bot is not this host's to delete.
  assert.equal(store.data.has(`users/${USER_ID}/bots/b2`), true)
})

test("a push inside the second is refused and leaves the host record as it was", async () => {
  const store = setup()
  register(store, "d1")
  const fcm = sender()
  const body = { kind: "approval", session_id: "s1" }
  const hostKey = `users/${USER_ID}/hosts/${HOST_ID}`

  const first = await call(store, host, "POST", "push", { body, fcm })
  assert.equal(first.status, 200)
  assert.deepEqual(first.body, { sent: 1, failed: 0, skipped: 0, muted: 0 })
  // The gap rides the host's own record, which this route already reads to learn whose push it is.
  const stamped = structuredClone(store.data.get(hostKey))
  assert.deepEqual(stamped, { tokenHash: TOKEN_HASH, createdAt: NOW, pushedAt: NOW })
  assert.equal(store.data.has(`users/${USER_ID}/pushed/${HOST_ID}`), false)

  const again = await call(store, host, "POST", "push", { body, fcm, now: NOW + 999 })
  assert.equal(again.status, 429)
  assert.deepEqual(again.body, { error: "Slow down" })
  // The refused push sent nothing and wrote nothing: the record is byte for byte what it was.
  assert.equal(fcm.sent.length, 1)
  assert.equal(JSON.stringify(store.data.get(hostKey)), JSON.stringify(stamped))

  const later = await call(store, host, "POST", "push", { body, fcm, now: NOW + 1000 })
  assert.equal(later.status, 200)
  assert.equal(store.data.get(hostKey).pushedAt, NOW + 1000)
})

test("two devices' tests do not throttle each other", async () => {
  const store = setup()
  register(store, "d1")
  register(store, "d2")
  const fcm = sender()
  const device = (deviceId) => store.data.get(`users/${USER_ID}/devices/${deviceId}`)

  const first = await call(store, user, "POST", "push-test", { query: { id: "d1" }, fcm })
  assert.equal(first.status, 200)
  assert.deepEqual(first.body, { ok: true })
  // The second device's test is no business of the first's: the gap is each device's own record.
  const other = await call(store, user, "POST", "push-test", { query: { id: "d2" }, fcm })
  assert.equal(other.status, 200)
  assert.deepEqual(other.body, { ok: true })
  assert.equal(device("d1").testedAt, NOW)
  assert.equal(device("d2").testedAt, NOW)
  assert.equal(store.data.has(`users/${USER_ID}/tested`), false)

  // The same device, inside its three seconds, is refused and left as it was.
  const again = await call(store, user, "POST", "push-test", {
    query: { id: "d1" },
    fcm,
    now: NOW + 2999,
  })
  assert.equal(again.status, 429)
  assert.deepEqual(again.body, { error: "Slow down" })
  assert.equal(device("d1").testedAt, NOW)

  const later = await call(store, user, "POST", "push-test", {
    query: { id: "d1" },
    fcm,
    now: NOW + 3000,
  })
  assert.equal(later.status, 200)
  assert.equal(device("d1").testedAt, NOW + 3000)
})

test("a dismissal clears every device but the one that dismissed it", async () => {
  const store = setup()
  register(store, "d1")
  register(store, "d2")
  const fcm = sender()

  const res = await call(store, user, "POST", "dismiss", {
    body: { session_id: "s1", device: "d1" },
    fcm,
  })

  assert.equal(res.status, 200)
  assert.deepEqual(res.body, { sent: 1, failed: 0, skipped: 1 })
  // The device that dismissed it closed its own entry already; the other is told to drop it.
  assert.deepEqual(fcm.cleared, [{ token: "token-d2", session_id: "s1" }])
})

test("a dismissal from the web, which holds no device here, tells every phone", async () => {
  const store = setup()
  register(store, "d1")
  const fcm = sender()

  const res = await call(store, user, "POST", "dismiss", { body: { session_id: "s1" }, fcm })

  assert.deepEqual(res.body, { sent: 1, failed: 0, skipped: 0 })
  assert.deepEqual(fcm.cleared, [{ token: "token-d1", session_id: "s1" }])
})

test("a host's dismissal tells every device, and two in a row sit behind no gap", async () => {
  const store = setup()
  register(store, "d1")
  const fcm = sender()
  const hostKey = `users/${USER_ID}/hosts/${HOST_ID}`

  const first = await call(store, host, "POST", "push/dismiss", { body: { session_id: "s1" }, fcm })
  assert.deepEqual(first.body, { sent: 1, failed: 0 })
  // A clear is idempotent and alerts nothing, so two subjects dismissed in a burst are two facts.
  const second = await call(store, host, "POST", "push/dismiss", { body: { session_id: "s2" }, fcm })
  assert.deepEqual(second.body, { sent: 1, failed: 0 })
  assert.deepEqual(fcm.cleared, [
    { token: "token-d1", session_id: "s1" },
    { token: "token-d1", session_id: "s2" },
  ])
  // No push was asked for, so the host's own record is left as it was.
  assert.equal(store.data.get(hostKey).pushedAt, undefined)
})

test("a clear a device can't take drops it, as a push does", async () => {
  const store = setup()
  register(store, "d1")
  register(store, "d2")
  const fcm = sender("token-d2")

  const res = await call(store, user, "POST", "dismiss", { body: { session_id: "s1" }, fcm })

  assert.deepEqual(res.body, { sent: 1, failed: 1, skipped: 0 })
  assert.equal(store.data.has(`users/${USER_ID}/devices/d2`), false)
  assert.equal(store.data.has(`users/${USER_ID}/devices/d1`), true)
})

test("a dismissal that names nothing is refused", async () => {
  const store = setup()
  for (const body of [{}, { session_id: "" }, { session_id: "x".repeat(201) }, { session_id: 5 }]) {
    const res = await call(store, user, "POST", "dismiss", { body, fcm: sender() })
    assert.equal(res.status, 400)
    assert.deepEqual(res.body, { error: "Invalid session" })
  }
})

test("only the account's own app dismisses, and only a host relays a dismissal", async () => {
  const store = setup()
  // The host's routes are the plugin's and the account's are the app's: neither reaches the other's.
  const hostDismiss = await call(store, host, "POST", "dismiss", { body: { session_id: "s1" } })
  assert.equal(hostDismiss.status, 404)
  const userClear = await call(store, user, "POST", "push/dismiss", { body: { session_id: "s1" } })
  assert.equal(userClear.status, 404)
})

test("a host's widget refresh nudges every device, enforces host gap, drops gone tokens, and refuses bad ids", async () => {
  const store = setup()
  register(store, "d1")
  register(store, "d2")
  const fcm = sender("token-d2")

  const res = await call(store, host, "POST", "push/widget-refresh", {
    body: { canvas_id: "cv-habits" },
    fcm,
  })
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, { sent: 1, failed: 1 })
  assert.deepEqual(fcm.widgetRefreshed, [
    { token: "token-d1", canvas_id: "cv-habits" },
    { token: "token-d2", canvas_id: "cv-habits" },
  ])
  assert.equal(store.data.has(`users/${USER_ID}/devices/d2`), false)
  assert.equal(store.data.has(`users/${USER_ID}/devices/d1`), true)

  // Immediate second refresh from the same host hits PUSH_GAP_MS (429).
  const throttled = await call(store, host, "POST", "push/widget-refresh", {
    body: { canvas_id: "cv-habits" },
    fcm,
    now: NOW + 100,
  })
  assert.equal(throttled.status, 429)

  const bad = await call(store, host, "POST", "push/widget-refresh", {
    body: { canvas_id: "bad id!" },
    fcm,
    now: NOW + 2000,
  })
  assert.equal(bad.status, 400)

  const fromUser = await call(store, user, "POST", "push/widget-refresh", {
    body: { canvas_id: "cv-habits" },
    fcm,
    now: NOW + 2000,
  })
  assert.equal(fromUser.status, 404)

  const { widgetRefreshMessage } = await import("../netlify/lib/fcm.ts")
  assert.deepEqual(widgetRefreshMessage("tok", "cv-habits"), {
    message: {
      token: "tok",
      data: { kind: "widget_refresh", canvas_id: "cv-habits" },
      android: { priority: "HIGH", ttl: "600s" },
    },
  })
})
