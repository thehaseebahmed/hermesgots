import assert from "node:assert/strict"
import { mkdtemp, readFile, rm, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

import { HostLinkError, hostBotId, linkHost, parseHostLink } from "../../app/src/lib/link-host.ts"
import { mergeDocs } from "../../app/src/lib/merge.ts"
import { pluginRequest, readRefusal } from "../../app/src/lib/plugin-request.ts"
import { startsCode } from "../../app/src/lib/session-work.ts"
import { hostDocs } from "../../app/src/lib/sync-server.ts"

import { rotateKeys, runLink } from "../src/link/link.ts"
import { startServer } from "../src/api/serve.ts"
import { HostStore } from "../src/store/host-store.ts"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const FIXTURES_DIR = path.join(__dirname, "fixtures")

function memoryStorage(initial = {}) {
  const items = new Map()
  for (const [key, value] of Object.entries(initial)) {
    items.set(`gots-next:${key}`, typeof value === "string" ? value : JSON.stringify(value))
  }
  const storage = {
    getItem: (key) => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: (key) => items.delete(key),
    clear: () => items.clear(),
  }
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
    writable: true,
  })
  return storage
}

function appConnect(origin = "https://app.hermesgots.dev") {
  return async (host, routePath, options = {}) => {
    const method = options.method ?? (options.body === undefined ? "GET" : "POST")
    const hasBody = options.body !== undefined
    const response = await fetch(
      `${host.baseUrl.replace(/\/v1$/, "")}/api/plugins/gots${routePath}`,
      {
        method,
        headers: {
          Origin: origin,
          Authorization: `Bearer ${host.apiKey}`,
          ...(hasBody ? { "Content-Type": "application/json" } : {}),
        },
        ...(hasBody ? { body: JSON.stringify(options.body) } : {}),
      },
    )
    if (!response.ok) {
      const { message, code, syncServer } = await readRefusal(response)
      throw new HostLinkError(message ?? `The host answered ${response.status}.`, {
        status: response.status,
        code,
        syncServer,
      })
    }
    return response.json()
  }
}

async function makeTempHome(prefix = "gots-cli-link-") {
  return mkdtemp(path.join(os.tmpdir(), prefix))
}

async function loadFixture(name) {
  return JSON.parse(await readFile(path.join(FIXTURES_DIR, name), "utf8"))
}

test("L1: linkHost links a fresh host as sync server and sync docs/chats/reads work", async () => {
  const home = await makeTempHome()
  let server
  try {
    const storage = memoryStorage()
    const linkedCli = await runLink({
      home,
      url: "https://box.example",
      origins: [],
      detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.346" }],
    })
    const parsedLink = parseHostLink(linkedCli.deepLink)
    assert.deepEqual(parsedLink, { url: "https://box.example", key: linkedCli.defaultKey })
    assert.ok(linkedCli.qr.length > 0)
    assert.match(linkedCli.warning ?? "", /credential/i)

    const configMode = (await stat(path.join(home, "config.json"))).mode & 0o777
    const keysMode = (await stat(path.join(home, "keys.json"))).mode & 0o777
    assert.equal(configMode, 0o600)
    assert.equal(keysMode, 0o600)

    const store = await HostStore.open(home)
    server = await startServer({ store, port: 0 })
    const localUrl = `http://127.0.0.1:${server.port}`

    // Re-save URL? No, linkHost tests with localUrl; verify HostStore keeps box.example in base_url
    // and loopback Host is always allowed.
    const bots = []
    const linked = await linkHost(
      { url: localUrl, key: linkedCli.defaultKey },
      { connect: appConnect(), saveBot: (bot) => void bots.push(bot) },
    )
    assert.equal(bots.length, 1)
    assert.equal(linked.bot.name, "Claude")
    assert.equal(linked.bot.hermesProfile, "default")
    assert.equal(linked.bot.id, hostBotId(localUrl))
    assert.ok(linked.bot.hostId)
    assert.equal(JSON.parse(storage.getItem("gots-next:sync-server")).group, linked.server.group)

    // Verify /info matches default fixture shape.
    const infoFixture = await loadFixture("info-default.json")
    const infoRes = await fetch(`${localUrl}/api/plugins/gots/info`, {
      headers: { Authorization: `Bearer ${linkedCli.defaultKey}` },
    })
    assert.equal(infoRes.status, 200)
    const info = await infoRes.json()
    assert.deepEqual(info, infoFixture)
    assert.ok(startsCode(info.features), "the app's Code draws its start composer for this host")

    // Verify app's hostDocs works end-to-end against real HTTP server.
    const docs = hostDocs(linked.server)
    assert.equal(await docs.getDoc("bots"), null)
    assert.equal(await docs.putDoc("bots", { bot1: { at: 1, value: { name: "Claude" } } }), true)
    const fetched = await docs.getDoc("bots")
    assert.ok(fetched?.etag)
    assert.deepEqual(fetched.data, { bot1: { at: 1, value: { name: "Claude" } } })
    assert.equal(
      await docs.putDoc("bots", { bot1: { at: 2, value: { name: "Updated" } } }, fetched.etag),
      true,
    )
    await docs.deleteDoc("bots")
    assert.equal(await docs.getDoc("bots"), null)

    // Verify /chats and /reads work and merge cleanly with app's mergeDocs.
    const chatsFixture = await loadFixture("chats.json")
    const chatsRes = await pluginRequest(
      { baseUrl: `${localUrl}/v1`, apiKey: linkedCli.defaultKey },
      "/chats",
      { body: JSON.stringify({ chats: chatsFixture.chats }), type: "application/json" },
    )
    assert.equal(chatsRes.status, 200)
    const chatsBody = await chatsRes.json()
    assert.equal(chatsBody.object, "gots.chats")
    // The device's own chat, and the Main the host makes for a list with none.
    const { "chat-1": sent, ...made } = chatsBody.chats
    assert.deepEqual(sent, chatsFixture.chats["chat-1"])
    assert.deepEqual(
      Object.values(made).map((entry) => entry.value.main),
      [true],
    )
    assert.equal(mergeDocs(chatsBody.chats, chatsFixture.chats).pull.length, 1)

    const readsFixture = await loadFixture("reads.json")
    const readsRes = await pluginRequest(
      { baseUrl: `${localUrl}/v1`, apiKey: linkedCli.defaultKey },
      "/reads",
      { body: JSON.stringify({ reads: readsFixture.reads }), type: "application/json" },
    )
    assert.equal(readsRes.status, 200)
    assert.deepEqual(await readsRes.json(), readsFixture)

    // Health works without auth.
    const healthRes = await fetch(`${localUrl}/health`)
    assert.equal(healthRes.status, 200)
    assert.equal((await healthRes.json()).ok, true)
  } finally {
    await server?.close()
    await rm(home, { recursive: true, force: true })
  }
})

test("L2: host joins an existing sync server's group and registers via keyless /sync/members", async () => {
  const homeA = await makeTempHome("gots-cli-a-")
  const homeB = await makeTempHome("gots-cli-b-")
  let serverA
  let serverB
  try {
    const linkA = await runLink({
      home: homeA,
      url: "https://sync.example",
      origins: [],
      detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.346" }],
    })
    const linkB = await runLink({
      home: homeB,
      url: "https://worker.example",
      origins: [],
      detectAgents: async () => [{ kind: "codex", path: "/usr/bin/codex", version: "0.160.0" }],
    })
    const storeA = await HostStore.open(homeA)
    const storeB = await HostStore.open(homeB)
    serverA = await startServer({ store: storeA, port: 0 })
    serverB = await startServer({ store: storeB, port: 0 })
    const urlA = `http://127.0.0.1:${serverA.port}`
    const urlB = `http://127.0.0.1:${serverB.port}`

    const storage = memoryStorage()
    const linkedA = await linkHost(
      { url: urlA, key: linkA.defaultKey },
      { connect: appConnect(), saveBot: () => {} },
    )

    const bots = []
    await linkHost(
      { url: urlB, key: linkB.defaultKey },
      { connect: appConnect(), saveBot: (bot) => void bots.push(bot) },
    )

    assert.equal(bots.length, 1)
    assert.equal(bots[0].name, "Codex")
    assert.equal(JSON.parse(storage.getItem("gots-next:sync-server")).url, urlA)
    assert.equal(JSON.parse(storage.getItem("gots-next:sync-server")).group, linkedA.server.group)

    // Sync server A recorded member B via keyless POST /sync/members.
    const membersA = await storeA.listMembers(linkedA.server.group)
    assert.equal(membersA.length, 1)
    assert.equal(membersA[0].name, "Codex")
    assert.equal(membersA[0].address, urlB)
  } finally {
    await serverA?.close()
    await serverB?.close()
    await rm(homeA, { recursive: true, force: true })
    await rm(homeB, { recursive: true, force: true })
  }
})

test("L3: host in another group refuses with 409 another_group and syncServer", async () => {
  const home = await makeTempHome()
  let server
  try {
    const link = await runLink({
      home,
      url: "https://other.example",
      origins: [],
      detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.346" }],
    })
    const store = await HostStore.open(home)
    await store.joinSyncGroup("group-2", "https://existing-sync.example", "https://other.example")
    server = await startServer({ store, port: 0 })
    const url = `http://127.0.0.1:${server.port}`

    // Direct POST /sync/group on member host returns 409 another_group + syncServer.
    const mintRes = await fetch(`${url}/api/plugins/gots/sync/group`, {
      method: "POST",
      headers: { Authorization: `Bearer ${link.defaultKey}` },
    })
    assert.equal(mintRes.status, 409)
    const mintBody = await mintRes.json()
    assert.equal(mintBody.error.code, "another_group")
    assert.equal(mintBody.syncServer, "https://existing-sync.example")

    // Direct POST /sync/group/join with different group returns 409 another_group + syncServer.
    const joinRes = await fetch(`${url}/api/plugins/gots/sync/group/join`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${link.defaultKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        group: "group-1",
        syncServer: "https://sync.example",
        address: url,
      }),
    })
    assert.equal(joinRes.status, 409)
    const joinBody = await joinRes.json()
    assert.equal(joinBody.error.code, "another_group")
    assert.equal(joinBody.syncServer, "https://existing-sync.example")

    // The app's linkHost refuses and saves no bot.
    memoryStorage({
      "sync-server": { url: "https://sync.example", key: "sync-key", group: "group-1" },
    })
    const bots = []
    await assert.rejects(
      () =>
        linkHost(
          { url, key: link.defaultKey },
          { connect: appConnect(), saveBot: (bot) => void bots.push(bot) },
        ),
      (error) => {
        assert.equal(error.status, 409)
        assert.equal(error.code, "another_group")
        return true
      },
    )
    assert.equal(bots.length, 0)
  } finally {
    await server?.close()
    await rm(home, { recursive: true, force: true })
  }
})

test("L4: both agents yield two bots and default profile stays sticky across restart and agent removal", async () => {
  const home = await makeTempHome()
  let server
  try {
    const first = await runLink({
      home,
      url: "https://box.example",
      origins: [],
      detectAgents: async () => [
        { kind: "claude", path: "/usr/bin/claude", version: "2.1.346" },
        { kind: "codex", path: "/usr/bin/codex", version: "0.160.0" },
      ],
    })
    assert.equal(first.profiles.length, 2)
    assert.equal(first.profiles[0].name, "default")
    assert.equal(first.profiles[0].agent, "claude")
    assert.equal(first.profiles[1].name, "codex")
    assert.equal(first.profiles[1].agent, "codex")

    // Re-run link after Claude disappears: default MUST remain Claude with same keys.
    const second = await runLink({
      home,
      url: "https://box.example",
      origins: [],
      detectAgents: async () => [{ kind: "codex", path: "/usr/bin/codex", version: "0.160.0" }],
    })
    assert.equal(second.profiles[0].name, "default")
    assert.equal(second.profiles[0].agent, "claude")
    assert.equal(second.defaultKey, first.defaultKey)

    const store = await HostStore.open(home)
    server = await startServer({ store, port: 0 })
    const url = `http://127.0.0.1:${server.port}`

    const profilesRes = await fetch(`${url}/api/plugins/gots/profiles`, {
      headers: { Authorization: `Bearer ${first.defaultKey}` },
    })
    assert.equal(profilesRes.status, 200)
    const profilesBody = await profilesRes.json()
    const fixture = await loadFixture("profiles.json")
    assert.equal(profilesBody.object, fixture.object)
    assert.equal(profilesBody.profiles.length, 2)
    assert.equal(profilesBody.profiles[0].base_url, "https://box.example/v1")
    assert.equal(profilesBody.profiles[1].base_url, "https://box.example/p/codex/v1")
    assert.equal(profilesBody.profiles[0].runtime, fixture.profiles[0].runtime)
    assert.equal(profilesBody.profiles[1].runtime, fixture.profiles[1].runtime)
    assert.notEqual(profilesBody.profiles[0].api_key, profilesBody.profiles[1].api_key)

    // Secondary /info matches fixture and omits sync_host / profiles_list.
    const codexKey = profilesBody.profiles[1].api_key
    const codexInfoRes = await fetch(`${url}/api/plugins/gots/p/codex/info`, {
      headers: { Authorization: `Bearer ${codexKey}` },
    })
    assert.equal(codexInfoRes.status, 200)
    const codexInfo = await codexInfoRes.json()
    assert.deepEqual(codexInfo, await loadFixture("info-secondary.json"))
    assert.equal(codexInfo.features.includes("sync_host"), false)
    assert.equal(codexInfo.features.includes("profiles_list"), false)
    assert.ok(startsCode(codexInfo.features), "a second profile's Code can start sessions too")

    // Restart server and verify default is unchanged.
    await server.close()
    const store2 = await HostStore.open(home)
    server = await startServer({ store: store2, port: 0 })
    const url2 = `http://127.0.0.1:${server.port}`
    const rootInfo = await (
      await fetch(`${url2}/api/plugins/gots/info`, {
        headers: { Authorization: `Bearer ${first.defaultKey}` },
      })
    ).json()
    assert.equal(rootInfo.profile, "default")
    assert.equal(rootInfo.runtime, "claude")
  } finally {
    await server?.close()
    await rm(home, { recursive: true, force: true })
  }
})

test("L4b: --default codex puts codex on root and claude on /p/claude", async () => {
  const home = await makeTempHome()
  try {
    const linked = await runLink({
      home,
      url: "https://box.example",
      origins: [],
      defaultAgent: "codex",
      detectAgents: async () => [
        { kind: "claude", path: "/usr/bin/claude", version: "2.1.346" },
        { kind: "codex", path: "/usr/bin/codex", version: "0.160.0" },
      ],
    })
    assert.equal(linked.profiles[0].name, "default")
    assert.equal(linked.profiles[0].agent, "codex")
    assert.equal(linked.profiles[1].name, "claude")
    assert.equal(linked.profiles[1].agent, "claude")
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("L5: missing/wrong key gets 401 with CORS headers and profiles are strictly isolated", async () => {
  const home = await makeTempHome()
  let server
  try {
    const linked = await runLink({
      home,
      url: "https://box.example",
      origins: [],
      detectAgents: async () => [
        { kind: "claude", path: "/usr/bin/claude", version: "2.1.346" },
        { kind: "codex", path: "/usr/bin/codex", version: "0.160.0" },
      ],
    })
    const store = await HostStore.open(home)
    const keys = await store.readKeys()
    const claudeKey = keys.keys.default
    const codexKey = keys.keys.codex
    server = await startServer({ store, port: 0 })
    const url = `http://127.0.0.1:${server.port}`
    const origin = "https://app.hermesgots.dev"

    // Missing key -> 401 with CORS headers.
    const noKey = await fetch(`${url}/api/plugins/gots/chats`, { headers: { Origin: origin } })
    assert.equal(noKey.status, 401)
    assert.equal(noKey.headers.get("access-control-allow-origin"), origin)

    // Wrong key -> 401 with CORS headers.
    const badKey = await fetch(`${url}/api/plugins/gots/chats`, {
      headers: { Origin: origin, Authorization: "Bearer nope" },
    })
    assert.equal(badKey.status, 401)
    assert.equal(badKey.headers.get("access-control-allow-origin"), origin)

    // Codex key cannot access default/Claude routes.
    for (const p of ["/info", "/profiles", "/chats", "/sync/docs/bots"]) {
      const res = await fetch(`${url}/api/plugins/gots${p}`, {
        headers: { Origin: origin, Authorization: `Bearer ${codexKey}` },
      })
      assert.equal(res.status, 401, `codex key should get 401 on ${p}`)
      assert.equal(res.headers.get("access-control-allow-origin"), origin)
    }

    // Claude key cannot access Codex routes.
    const claudeOnCodex = await fetch(`${url}/api/plugins/gots/p/codex/chats`, {
      headers: { Origin: origin, Authorization: `Bearer ${claudeKey}` },
    })
    assert.equal(claudeOnCodex.status, 401)
    assert.equal(claudeOnCodex.headers.get("access-control-allow-origin"), origin)

    // Named profile /profiles and /sync/* refuse even with valid Codex key (or keyless members).
    const codexProfiles = await fetch(`${url}/api/plugins/gots/p/codex/profiles`, {
      headers: { Origin: origin, Authorization: `Bearer ${codexKey}` },
    })
    assert.equal(codexProfiles.status, 403)
    assert.equal((await codexProfiles.json()).error.code, "not_default_profile")

    const codexSyncMembers = await fetch(`${url}/api/plugins/gots/p/codex/sync/members`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ group: "g", hostId: "h", name: "n", address: "https://x.example" }),
    })
    assert.equal(codexSyncMembers.status, 403)
    assert.equal((await codexSyncMembers.json()).error.code, "forbidden")

    // Chat written to Claude does not appear in Codex.
    await fetch(`${url}/api/plugins/gots/chats`, {
      method: "POST",
      headers: { Authorization: `Bearer ${claudeKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ chats: { "claude-only": { at: 10, value: { title: "Secret" } } } }),
    })
    const codexChats = await (
      await fetch(`${url}/api/plugins/gots/p/codex/chats`, {
        headers: { Authorization: `Bearer ${codexKey}` },
      })
    ).json()
    assert.equal(codexChats.chats["claude-only"], undefined)
    assert.deepEqual(
      Object.values(codexChats.chats).map((entry) => entry.value.main),
      [true],
      "only its own Main",
    )

    // Rotate keys invalidates old keys.
    const rotated = await rotateKeys(home)
    assert.notEqual(rotated.default, linked.defaultKey)
    const oldAfterRotate = await fetch(`${url}/api/plugins/gots/info`, {
      headers: { Authorization: `Bearer ${claudeKey}` },
    })
    assert.equal(oldAfterRotate.status, 401)
    const newAfterRotate = await fetch(`${url}/api/plugins/gots/info`, {
      headers: { Authorization: `Bearer ${rotated.default}` },
    })
    assert.equal(newAfterRotate.status, 200)
  } finally {
    await server?.close()
    await rm(home, { recursive: true, force: true })
  }
})

test("two hosts with a profile of one name mint Mains the app can hold side by side", async () => {
  const ids = []
  for (const url of ["https://one.example", "https://two.example"]) {
    const home = await makeTempHome()
    try {
      await runLink({
        home,
        url,
        origins: [],
        detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.346" }],
      })
      const store = await HostStore.open(home)
      ids.push(...Object.keys(await store.listChats("default")))
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  }
  assert.equal(new Set(ids).size, 2, "the app keys every bot's chats in one table")
})

test("L6: sync doc etags, unknown docs, 1 MiB cap, PUT alias, and DELETE 204", async () => {
  const home = await makeTempHome()
  let server
  try {
    const link = await runLink({
      home,
      url: "https://box.example",
      origins: [],
      detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.346" }],
    })
    const store = await HostStore.open(home)
    server = await startServer({ store, port: 0 })
    const url = `http://127.0.0.1:${server.port}`
    const headers = {
      Authorization: `Bearer ${link.defaultKey}`,
      "Content-Type": "application/json",
    }

    // Create without etag -> 200.
    const createRes = await fetch(`${url}/api/plugins/gots/sync/docs/bots`, {
      method: "POST",
      headers,
      body: JSON.stringify({ data: { a: 1 } }),
    })
    assert.equal(createRes.status, 200)
    const { etag } = await createRes.json()
    assert.ok(etag)

    // Second create without etag -> 412.
    const dupRes = await fetch(`${url}/api/plugins/gots/sync/docs/bots`, {
      method: "POST",
      headers,
      body: JSON.stringify({ data: { a: 2 } }),
    })
    assert.equal(dupRes.status, 412)

    // Stale etag -> 412.
    const staleRes = await fetch(`${url}/api/plugins/gots/sync/docs/bots`, {
      method: "POST",
      headers,
      body: JSON.stringify({ data: { a: 3 }, etag: "stale" }),
    })
    assert.equal(staleRes.status, 412)

    // PUT alias with valid etag -> 200.
    const putRes = await fetch(`${url}/api/plugins/gots/sync/docs/bots`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ data: { a: 4 }, etag }),
    })
    assert.equal(putRes.status, 200)

    // Unknown doc (including retired vault/inbox) -> 400.
    for (const badDoc of ["vault", "inbox", "unknown"]) {
      assert.equal(
        (await fetch(`${url}/api/plugins/gots/sync/docs/${badDoc}`, { headers })).status,
        400,
      )
      assert.equal(
        (
          await fetch(`${url}/api/plugins/gots/sync/docs/${badDoc}`, {
            method: "POST",
            headers,
            body: JSON.stringify({ data: {} }),
          })
        ).status,
        400,
      )
      assert.equal(
        (
          await fetch(`${url}/api/plugins/gots/sync/docs/${badDoc}`, {
            method: "DELETE",
            headers,
          })
        ).status,
        400,
      )
    }

    // Over 1 MiB -> 413.
    const huge = JSON.stringify({ data: { pad: "x".repeat(1024 * 1024 + 64) } })
    const hugeRes = await fetch(`${url}/api/plugins/gots/sync/docs/settings`, {
      method: "POST",
      headers,
      body: huge,
    })
    assert.equal(hugeRes.status, 413)

    // DELETE missing returns 204.
    const delMissing = await fetch(`${url}/api/plugins/gots/sync/docs/shares`, {
      method: "DELETE",
      headers,
    })
    assert.equal(delMissing.status, 204)
  } finally {
    await server?.close()
    await rm(home, { recursive: true, force: true })
  }
})

test("L7: Host and Origin checks block DNS rebinding and unauthorized origins with no CORS leak", async () => {
  const home = await makeTempHome()
  let server
  try {
    const link = await runLink({
      home,
      url: "https://box.example",
      origins: ["https://custom.example"],
      detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.346" }],
    })
    const store = await HostStore.open(home)
    server = await startServer({ store, port: 0 })
    const url = `http://127.0.0.1:${server.port}`

    // Allowed custom origin + OPTIONS preflight without key.
    const optOk = await fetch(`${url}/api/plugins/gots/info`, {
      method: "OPTIONS",
      headers: { Origin: "https://custom.example" },
    })
    assert.equal(optOk.status, 204)
    assert.equal(optOk.headers.get("access-control-allow-origin"), "https://custom.example")
    assert.match(optOk.headers.get("access-control-allow-headers") ?? "", /Idempotency-Key/)

    // Disallowed origin refused on GET and OPTIONS with NO ACAO header.
    const evilGet = await fetch(`${url}/health`, { headers: { Origin: "https://evil.example" } })
    assert.equal(evilGet.status, 403)
    assert.equal(evilGet.headers.get("access-control-allow-origin"), null)

    const evilOpt = await fetch(`${url}/api/plugins/gots/info`, {
      method: "OPTIONS",
      headers: { Origin: "https://evil.example" },
    })
    assert.equal(evilOpt.status, 403)
    assert.equal(evilOpt.headers.get("access-control-allow-origin"), null)

    // Unknown Host header refused via app.fetch (fetch overrides Host header on Node).
    const { createApp } = await import("../src/api/app.ts")
    const app = createApp({ store })
    const badHostRes = await app.fetch(
      new Request("http://evil.example/health", {
        headers: { Host: "evil.example" },
      }),
    )
    assert.equal(badHostRes.status, 403)
    assert.equal((await badHostRes.json()).error.code, "forbidden_host")

    // Configured public Host is allowed.
    const goodHostRes = await app.fetch(
      new Request("https://box.example/api/plugins/gots/info", {
        headers: {
          Host: "box.example",
          Origin: "tauri://localhost",
          Authorization: `Bearer ${link.defaultKey}`,
        },
      }),
    )
    assert.equal(goodHostRes.status, 200)
    assert.equal(goodHostRes.headers.get("access-control-allow-origin"), "tauri://localhost")

    // Unknown route 404 still carries CORS headers for allowed origin.
    const notFoundRes = await fetch(`${url}/api/plugins/gots/does-not-exist`, {
      headers: { Origin: "https://app.hermesgots.dev" },
    })
    assert.equal(notFoundRes.status, 404)
    assert.equal(
      notFoundRes.headers.get("access-control-allow-origin"),
      "https://app.hermesgots.dev",
    )
    assert.equal(notFoundRes.headers.get("vary"), "Origin")
    assert.equal(goodHostRes.headers.get("vary"), "Origin")

    // Unknown profile returns 401 (same as wrong/missing key on a real profile) to prevent enumeration.
    const unknownProfRes = await fetch(`${url}/api/plugins/gots/p/nonexistent/info`, {
      headers: { Origin: "https://app.hermesgots.dev" },
    })
    assert.equal(unknownProfRes.status, 401)
    assert.equal(unknownProfRes.headers.get("vary"), "Origin")
    const badKeyRealProfRes = await fetch(`${url}/api/plugins/gots/info`, {
      headers: { Origin: "https://app.hermesgots.dev", Authorization: "Bearer wrong" },
    })
    assert.equal(badKeyRealProfRes.status, 401)
    assert.equal(badKeyRealProfRes.headers.get("vary"), "Origin")

    // Internal 500 responses must not leak filesystem paths or internal error messages.
    const { mkdir, writeFile } = await import("node:fs/promises")
    const path = await import("node:path")
    const docsDir = path.join(home, "sync", "docs")
    await mkdir(docsDir, { recursive: true, mode: 0o700 })
    await writeFile(path.join(docsDir, "bots.json"), "{not-json", { mode: 0o600 })
    const errRes = await fetch(`${url}/api/plugins/gots/sync/docs/bots`, {
      headers: { Authorization: `Bearer ${link.defaultKey}` },
    })
    assert.equal(errRes.status, 500)
    const errBody = await errRes.json()
    assert.equal(errBody.error.message, "Internal server error")
    assert.equal(errBody.error.code, "internal_error")
    assert.ok(!JSON.stringify(errBody).includes(home))
  } finally {
    await server?.close()
    await rm(home, { recursive: true, force: true })
  }
})

test("gots link --json prints one line a program can link with, and no QR code", async () => {
  const { execFile } = await import("node:child_process")
  const { promisify } = await import("node:util")
  const { chmod, mkdir, writeFile } = await import("node:fs/promises")
  const dir = await mkdtemp(path.join(os.tmpdir(), "gots-link-json-"))
  try {
    const bin = path.join(dir, "bin")
    await mkdir(bin)
    const claude = path.join(bin, "claude")
    await writeFile(claude, "#!/bin/sh\necho '2.1.0 (Claude Code)'\n")
    await chmod(claude, 0o755)
    const main = path.join(__dirname, "..", "src", "main.ts")
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [
        "--experimental-strip-types",
        "--no-warnings",
        main,
        "link",
        "--url",
        "http://127.0.0.1:8765",
        "--yes",
        "--json",
      ],
      {
        env: {
          ...process.env,
          GOTS_HOME: path.join(dir, "home"),
          PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
        },
      },
    )
    const lines = stdout.trim().split("\n")
    assert.equal(lines.length, 1, "one JSON line and nothing else")
    const linked = JSON.parse(lines[0])
    assert.equal(linked.url, "http://127.0.0.1:8765")
    assert.match(linked.key, /^[A-Za-z0-9_-]{20,}$/)
    assert.equal(parseHostLink(linked.deepLink)?.key, linked.key)
    assert.deepEqual(linked.profiles[0], { name: "default", agent: "claude" })
    const keys = JSON.parse(await readFile(path.join(dir, "home", "keys.json"), "utf8"))
    assert.equal(keys.keys.default, linked.key, "the printed key is the one the host keeps")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("gots link --name calls each bot it links, and a re-link keeps the names", async () => {
  const { execFile } = await import("node:child_process")
  const { promisify } = await import("node:util")
  const { chmod, mkdir, writeFile } = await import("node:fs/promises")
  const dir = await mkdtemp(path.join(os.tmpdir(), "gots-link-name-"))
  const home = path.join(dir, "home")
  const link = async (extra) => {
    const bin = path.join(dir, "bin")
    await mkdir(bin, { recursive: true })
    for (const agent of ["claude", "codex"]) {
      const file = path.join(bin, agent)
      await writeFile(file, `#!/bin/sh\necho '2.1.0 (${agent})'\n`)
      await chmod(file, 0o755)
    }
    const main = path.join(__dirname, "..", "src", "main.ts")
    return promisify(execFile)(
      process.execPath,
      [
        "--experimental-strip-types",
        "--no-warnings",
        main,
        "link",
        "--url",
        "https://box.example",
        "--yes",
        ...extra,
      ],
      {
        env: {
          ...process.env,
          GOTS_HOME: home,
          PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
        },
      },
    )
  }
  try {
    // Two agents, two bots, a name for each: bare names the default bot, `profile=` the other.
    await link(["--name", "Sam", "--name", "codex=Codes"])
    const named = await HostStore.open(home)
    assert.equal(
      (await named.getProfile("default"))?.displayName,
      "Sam",
      "the default bot carries the bare name",
    )
    assert.equal(
      (await named.getProfile("codex"))?.displayName,
      "Codes",
      "the second bot carries the name its profile key names",
    )
    assert.equal(
      (await named.getProfile("default"))?.name,
      "default",
      "the profile's own name is the link's, not the reader's",
    )

    // Re-linking without a name keeps every name already given.
    await link([])
    const relinked = await HostStore.open(home)
    assert.equal((await relinked.getProfile("default"))?.displayName, "Sam")
    assert.equal((await relinked.getProfile("codex"))?.displayName, "Codes")

    // A second name replaces the first, so the flag is the terminal's way to rename a bot.
    await link(["--name", "Scout"])
    const renamed = await HostStore.open(home)
    assert.equal((await renamed.getProfile("default"))?.displayName, "Scout")

    // A name for a profile this link doesn't serve is refused, and nothing is written.
    const refused = await link(["--name", "piper=Piper"]).then(
      () => null,
      (error) => error,
    )
    assert.ok(refused, "the link exits non-zero")
    assert.match(String(refused.stderr), /piper/, "the refusal names what was asked for")
    assert.match(String(refused.stderr), /default, codex/, "and the profiles the link serves")
    assert.equal(
      (await HostStore.open(home).then((s) => s.getProfile("default")))?.displayName,
      "Scout",
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("L8: a CLI host renames a bot's name at its own page, and its address stays", async () => {
  const home = await makeTempHome()
  let server
  try {
    await runLink({
      home,
      url: "https://box.example",
      origins: [],
      detectAgents: async () => [
        { kind: "claude", path: "/usr/bin/claude", version: "2.1.346" },
        { kind: "codex", path: "/usr/bin/codex", version: "0.160.0" },
      ],
    })
    const store = await HostStore.open(home)
    const keys = await store.readKeys()
    server = await startServer({ store, port: 0 })
    // The server is restarted below, so every call reads its address when it is made.
    const root = () => `http://127.0.0.1:${server.port}/api/plugins/gots`
    const rename = (path, key, body) =>
      fetch(`${root()}${path}/profiles/rename`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify(body),
      })

    // The second bot renames itself through the route the app's page posts to.
    const renamedRes = await rename("/p/codex", keys.keys.codex, {
      name: "codex",
      new_name: "Codes",
    })
    assert.equal(renamedRes.status, 200)
    const renamed = await renamedRes.json()
    assert.equal(renamed.object, "gots.profile")
    assert.equal(renamed.name, "codex", "the profile's own name did not move")
    assert.equal(renamed.display_name, "Codes")

    // Both bots offer the rename, each on its own page (`profiles_rename`).
    const info = await (
      await fetch(`${root()}/info`, { headers: { Authorization: `Bearer ${keys.keys.default}` } })
    ).json()
    const codexInfo = await (
      await fetch(`${root()}/p/codex/info`, {
        headers: { Authorization: `Bearer ${keys.keys.codex}` },
      })
    ).json()
    assert.ok(info.features.includes("profiles_rename"), "the default bot offers a rename")
    assert.ok(codexInfo.features.includes("profiles_rename"), "the second bot offers one too")

    const after = await (
      await fetch(`${root()}/profiles`, {
        headers: { Authorization: `Bearer ${keys.keys.default}` },
      })
    ).json()
    const codexBots = after.profiles.filter((p) => p.name === "codex")
    assert.equal(codexBots.length, 1)
    assert.equal(codexBots[0].display_name, "Codes")
    assert.equal(
      codexBots[0].base_url,
      "https://box.example/p/codex/v1",
      "the address did not move",
    )
    assert.equal(codexBots[0].api_key, keys.keys.codex, "its key did not move")
    assert.equal(after.profiles[0].display_name, "Claude", "the other bot is untouched")
    const codexPage = await (
      await fetch(`${root()}/p/codex/info`, {
        headers: { Authorization: `Bearer ${keys.keys.codex}` },
      })
    ).json()
    assert.equal(codexPage.profile, "codex")
    assert.equal(codexPage.display_name, "Codes", "the bot's own page reads its new name")

    // The name is written to the host, so a restart answers it.
    await server.close()
    server = await startServer({ store: await HostStore.open(home), port: 0 })
    const again = await HostStore.open(home)
    assert.equal((await again.getProfile("codex"))?.displayName, "Codes")

    // The default bot renames through the root route the app uses for it.
    const defaultRenamed = await rename("", keys.keys.default, { new_name: "Sam" })
    assert.equal(defaultRenamed.status, 200)
    assert.equal((await defaultRenamed.json()).name, "default")
    const rootAfter = await (
      await fetch(`${root()}/info`, {
        headers: { Authorization: `Bearer ${keys.keys.default}` },
      })
    ).json()
    assert.equal(rootAfter.display_name, "Sam")

    // Refusals: an empty name, a profile this host lacks, another bot's key, and a body that names
    // a different profile than the page it was posted to.
    assert.equal((await rename("/p/codex", keys.keys.codex, { new_name: "  " })).status, 400)
    // A name is a count of characters a reader typed, so 60 emoji is a name and 61 is refused.
    assert.equal(
      (await rename("", keys.keys.default, { new_name: "😀".repeat(60) })).status,
      200,
      "60 emoji is 60 characters",
    )
    assert.equal((await rename("", keys.keys.default, { new_name: "😀".repeat(61) })).status, 400)
    assert.equal(
      (await rename("", keys.keys.default, { name: "piper", new_name: "Piper" })).status,
      404,
    )
    assert.equal((await rename("", keys.keys.codex, { new_name: "Nope" })).status, 401)
    assert.equal((await rename("/p/codex", keys.keys.default, { new_name: "Nope" })).status, 401)
    const wrongPage = await rename("/p/codex", keys.keys.codex, {
      name: "default",
      new_name: "Nope",
    })
    assert.equal(wrongPage.status, 403)
    assert.equal((await wrongPage.json()).error.code, "not_this_profile")
    assert.equal(
      (await HostStore.open(home).then((s) => s.getProfile("codex")))?.displayName,
      "Codes",
    )
  } finally {
    await server?.close()
    await rm(home, { recursive: true, force: true })
  }
})
