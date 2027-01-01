import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import {
  clearPendingHostLink,
  describeHostLink,
  peekPendingHostLink,
  receiveHostLink,
} from "../src/lib/host-link-confirm.ts"
import {
  HostLinkError,
  hostBotId,
  linkErrorText,
  linkHost,
  normalizeHostAddress,
  parseHostLink,
  readSyncServer,
} from "../src/lib/link-host.ts"

const INFO = {
  name: "gots",
  version: "1.0.0",
  profile: "default",
  display_name: "Hermes",
  features: ["sync_host"],
}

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

function fakeHost(answers) {
  const calls = []
  const connect = async (host, path, options = {}) => {
    const method = options.method ?? (options.body === undefined ? "GET" : "POST")
    calls.push({ host: { ...host }, method, path, body: options.body })
    const answer = answers[`${method} ${path}`]
    if (answer instanceof Error) throw answer
    if (answer === undefined) throw new Error(`unexpected ${method} ${path}`)
    return answer
  }
  return { calls, connect }
}

const storedServer = (storage) => JSON.parse(storage.getItem("gots-next:sync-server"))

test("first link creates the sync group and stores the server", async () => {
  const storage = memoryStorage()
  const { calls, connect } = fakeHost({
    "GET /info": INFO,
    "GET /sync/group": { hostId: "host-1", group: null },
    "POST /sync/group": { hostId: "host-1", group: "group-1" },
  })
  const bots = []
  const linked = await linkHost(
    { url: "https://Hermes.example/", key: "secret-key" },
    { connect, saveBot: (bot) => void bots.push(bot) },
  )

  assert.deepEqual(storedServer(storage), {
    url: "https://hermes.example",
    key: "secret-key",
    group: "group-1",
  })
  assert.deepEqual(
    calls.map(({ method, path }) => `${method} ${path}`),
    ["GET /info", "GET /sync/group", "POST /sync/group"],
  )
  assert.equal(calls[0].host.apiKey, "secret-key")
  assert.equal(bots.length, 1)
  const bot = bots[0]
  assert.equal(bot.id, hostBotId("https://hermes.example"))
  assert.equal(bot.name, "Hermes")
  assert.equal(bot.baseUrl, "https://hermes.example/v1")
  assert.equal(bot.apiKey, "secret-key")
  assert.equal(bot.model, "hermes-agent")
  assert.equal(bot.botId, "bubble")
  assert.equal(bot.hostId, "host-1")
  assert.equal(bot.hermesProfile, "default")
  assert.equal(typeof bot.createdAt, "number")
  assert.equal(bot.updatedAt, bot.createdAt)
  assert.equal(linked.bot.id, bot.id)
})

test("second link joins the group and stores the host bot", async () => {
  const storage = memoryStorage({
    "sync-server": { url: "https://sync.example", key: "sync-key", group: "group-1" },
  })
  const { calls, connect } = fakeHost({
    "GET /info": { ...INFO, display_name: "Work" },
    "GET /sync/group": { hostId: "host-2", group: null },
    "POST /sync/group/join": { hostId: "host-2", group: "group-1", peers: [] },
  })
  const bots = []
  await linkHost(
    { url: "work.example/", key: "work-key" },
    { connect, saveBot: (bot) => void bots.push(bot) },
  )

  assert.deepEqual(
    calls.map(({ method, path }) => `${method} ${path}`),
    ["GET /info", "GET /sync/group", "POST /sync/group/join"],
  )
  assert.deepEqual(calls[2].body, {
    group: "group-1",
    syncServer: "https://sync.example",
    address: "https://work.example",
  })
  assert.deepEqual(storedServer(storage), {
    url: "https://sync.example",
    key: "sync-key",
    group: "group-1",
  })
  assert.equal(bots.length, 1)
  const bot = bots[0]
  assert.equal(bot.id, hostBotId("https://work.example"))
  assert.equal(bot.name, "Work")
  assert.equal(bot.baseUrl, "https://work.example/v1")
  assert.equal(bot.apiKey, "work-key")
  assert.equal(bot.hostId, "host-2")
})

test("the app refuses a host in another sync group", async () => {
  const server = { url: "https://sync.example", key: "sync-key", group: "group-1" }
  const storage = memoryStorage({ "sync-server": server })
  const { calls, connect } = fakeHost({
    "GET /info": INFO,
    "GET /sync/group": { hostId: "host-3", group: "group-2" },
  })
  const bots = []
  await assert.rejects(
    () =>
      linkHost(
        { url: "https://other.example", key: "other-key" },
        { connect, saveBot: (bot) => void bots.push(bot) },
      ),
    (error) => {
      assert.equal(error.code, "another_group")
      assert.equal(error.status, 409)
      return true
    },
  )

  assert.equal(bots.length, 0)
  assert.equal(
    calls.some((call) => call.path === "/sync/group/join"),
    false,
  )
  assert.deepEqual(storedServer(storage), server)
})

test("a host whose join answers 409 adds no bot", async () => {
  const storage = memoryStorage({
    "sync-server": { url: "https://sync.example", key: "sync-key", group: "group-1" },
  })
  const { connect } = fakeHost({
    "GET /info": INFO,
    "GET /sync/group": { hostId: "host-4", group: null },
    "POST /sync/group/join": new HostLinkError("This host belongs to another sync group.", {
      status: 409,
      code: "another_group",
      syncServer: "https://elsewhere.example",
    }),
  })
  const bots = []
  let errorMessage
  await assert.rejects(
    () =>
      linkHost(
        { url: "https://taken.example", key: "taken-key" },
        { connect, saveBot: (bot) => void bots.push(bot) },
      ),
    (error) => {
      assert.equal(error.code, "another_group")
      assert.equal(error.status, 409)
      assert.equal(error.syncServer, "https://elsewhere.example")
      errorMessage = error.message
      assert.match(error.message, /https:\/\/elsewhere\.example/)
      return true
    },
  )
  assert.equal(bots.length, 0)
  assert.equal(storedServer(storage).group, "group-1")
  assert.match(errorMessage ?? "", /https:\/\/elsewhere\.example/)
})

test("a host already in the group adds its bot without joining again", async () => {
  memoryStorage({
    "sync-server": { url: "https://sync.example", key: "sync-key", group: "group-1" },
  })
  const { calls, connect } = fakeHost({
    "GET /info": INFO,
    "GET /sync/group": { hostId: "host-5", group: "group-1" },
  })
  const bots = []
  await linkHost(
    { url: "https://joined.example", key: "joined-key" },
    { connect, saveBot: (bot) => void bots.push(bot) },
  )
  assert.equal(
    calls.some((call) => call.path.endsWith("/join")),
    false,
  )
  assert.equal(bots.length, 1)
  assert.equal(bots[0].hostId, "host-5")
})

test("a host without sync_host is refused and adds no bot", async () => {
  const storage = memoryStorage()
  const { calls, connect } = fakeHost({
    "GET /info": { ...INFO, features: [] },
  })
  const bots = []
  await assert.rejects(
    () =>
      linkHost(
        { url: "https://old.example", key: "old-key" },
        { connect, saveBot: (bot) => void bots.push(bot) },
      ),
    (error) => {
      assert.equal(error.code, "not_sync_host")
      return true
    },
  )
  assert.equal(bots.length, 0)
  assert.equal(storage.getItem("gots-next:sync-server"), null)
  assert.deepEqual(
    calls.map((call) => call.path),
    ["/info"],
  )
})

test("a named profile is refused and adds no bot", async () => {
  const storage = memoryStorage()
  const { connect } = fakeHost({
    "GET /info": { ...INFO, profile: "alpha", display_name: "Alpha" },
  })
  const bots = []
  await assert.rejects(
    () =>
      linkHost(
        { url: "https://alpha.example", key: "alpha-key" },
        { connect, saveBot: (bot) => void bots.push(bot) },
      ),
    (error) => {
      assert.equal(error.code, "not_default_profile")
      return true
    },
  )
  assert.equal(bots.length, 0)
  assert.equal(storage.getItem("gots-next:sync-server"), null)
})

test("a gots link gives its host and key", () => {
  assert.deepEqual(parseHostLink("gots://link?url=https%3A%2F%2FHermes.example%2F&key=abc%2B123"), {
    url: "https://hermes.example",
    key: "abc+123",
  })
  assert.equal(parseHostLink("gots://canvas?id=1"), null)
  // A code makes it a sign-in's return, which has checks a key link doesn't (ADR 0365).
  assert.equal(parseHostLink("gots://link?url=https%3A%2F%2Fhermes.example&key=abc&code=x"), null)
  assert.equal(parseHostLink("gots://link?url=https%3A%2F%2Fhermes.example"), null)
  assert.equal(parseHostLink("gots://link?url=ftp%3A%2F%2Fhermes.example&key=abc"), null)
})

test("a typed host address is normalized before it links", () => {
  assert.equal(normalizeHostAddress("  hermes.example/ "), "https://hermes.example")
  assert.equal(normalizeHostAddress("HTTP://192.168.1.2:8642//"), "http://192.168.1.2:8642")
  assert.equal(normalizeHostAddress("https://hermes.example/v1/"), "https://hermes.example")
  assert.equal(normalizeHostAddress("https://Hermes.example/base/"), "https://hermes.example/base")
  assert.equal(normalizeHostAddress("ftp://hermes.example"), undefined)
  assert.equal(normalizeHostAddress("https://user:pass@hermes.example"), undefined)
  assert.equal(normalizeHostAddress("https://hermes.example?x=1"), undefined)
  assert.equal(normalizeHostAddress(""), undefined)
})

test("manual entry links the same way as a deep link", async () => {
  const storage = memoryStorage()
  const bots = []
  const { connect } = fakeHost({
    "GET /info": INFO,
    "GET /sync/group": { hostId: "host-1", group: null },
    "POST /sync/group": { hostId: "host-1", group: "group-1" },
  })
  await linkHost(
    { url: "Hermes.example/", key: "secret-key" },
    { connect, saveBot: (bot) => void bots.push(bot) },
  )
  assert.deepEqual(storedServer(storage), {
    url: "https://hermes.example",
    key: "secret-key",
    group: "group-1",
  })
  assert.equal(bots[0].baseUrl, "https://hermes.example/v1")
})

test("a host's bot id comes from its normalized address", () => {
  assert.equal(hostBotId("https://Hermes.example/"), hostBotId("https://hermes.example"))
  assert.notEqual(hostBotId("https://one.example"), hostBotId("https://two.example"))
})

test("re-linking the sync server with a rotated key stores the new key", async () => {
  const storage = memoryStorage({
    "sync-server": { url: "https://hermes.example", key: "old-key", group: "group-1" },
  })
  const { connect } = fakeHost({
    "GET /info": INFO,
    "GET /sync/group": { hostId: "host-1", group: "group-1" },
  })
  const bots = []
  const linked = await linkHost(
    { url: "https://hermes.example", key: "new-key" },
    { connect, saveBot: (bot) => void bots.push(bot) },
  )
  assert.deepEqual(storedServer(storage), {
    url: "https://hermes.example",
    key: "new-key",
    group: "group-1",
  })
  assert.equal(linked.server.key, "new-key")
  assert.equal(bots[0].apiKey, "new-key")
})

test("a malformed stored sync server reads as no server", () => {
  memoryStorage({ "sync-server": "{not json" })
  assert.equal(readSyncServer(), null)
  memoryStorage({ "sync-server": { url: "https://sync.example", key: "", group: "group-1" } })
  assert.equal(readSyncServer(), null)
  memoryStorage({ "sync-server": { url: "https://sync.example", key: "k", group: "group-1" } })
  assert.deepEqual(readSyncServer(), {
    url: "https://sync.example",
    key: "k",
    group: "group-1",
  })
})

test("the Android shell opens gots link addresses", () => {
  const manifest = readFileSync(
    new URL("../android/app/src/main/AndroidManifest.xml", import.meta.url),
    "utf8",
  )
  assert.match(manifest, /<data[^>]*android:scheme="gots"[^>]*android:host="link"/)
})

test("a host with no display_name is named Claude, Codex, or Hermes by its runtime", async () => {
  for (const [runtime, expected] of [
    ["claude", "Claude"],
    ["codex", "Codex"],
    [undefined, "Hermes"],
  ]) {
    memoryStorage()
    const { connect } = fakeHost({
      "GET /info": {
        name: "gots",
        version: "0.1.0",
        profile: "default",
        display_name: "",
        ...(runtime ? { runtime } : {}),
        features: ["sync_host"],
      },
      "GET /sync/group": { hostId: "host-cli", group: null },
      "POST /sync/group": { hostId: "host-cli", group: "group-cli" },
    })
    const bots = []
    await linkHost(
      { url: "https://cli.example", key: "cli-key" },
      { connect, saveBot: (bot) => void bots.push(bot) },
    )
    assert.equal(bots[0].name, expected)
  }
})

test("link refusal messages do not say Hermes or plugin", async () => {
  memoryStorage()
  const notDefault = fakeHost({
    "GET /info": { ...INFO, profile: "alpha", display_name: "Alpha" },
  })
  await assert.rejects(
    () =>
      linkHost(
        { url: "https://alpha.example", key: "k" },
        { connect: notDefault.connect, saveBot: () => {} },
      ),
    (error) => {
      assert.equal(error.code, "not_default_profile")
      assert.doesNotMatch(error.message, /Hermes|plugin/i)
      return true
    },
  )

  memoryStorage()
  const notSync = fakeHost({
    "GET /info": { ...INFO, features: [] },
  })
  await assert.rejects(
    () =>
      linkHost(
        { url: "https://old.example", key: "k" },
        { connect: notSync.connect, saveBot: () => {} },
      ),
    (error) => {
      assert.equal(error.code, "not_sync_host")
      assert.doesNotMatch(error.message, /Hermes|plugin/i)
      return true
    },
  )
})

test("a failed link says why in words a reader can act on", () => {
  const away = "Couldn’t reach the host. Check the address, and that Gots is installed on it."
  assert.equal(linkErrorText(new TypeError("Failed to fetch")), away)
  assert.equal(linkErrorText(new DOMException("signal timed out", "TimeoutError")), away)
  assert.equal(
    linkErrorText(new HostLinkError("Unauthorized", { status: 401 })),
    "The host didn’t accept that key.",
  )
  assert.equal(
    linkErrorText(
      new HostLinkError("Only the default profile can link.", { code: "not_default_profile" }),
    ),
    "Only the default profile can link.",
  )
  assert.equal(linkErrorText("not an error"), away)
})

const answering = {
  "GET /info": INFO,
  "GET /sync/group": { hostId: "host-1", group: null },
  "POST /sync/group": { hostId: "host-1", group: "group-1" },
}

test("a typed address and key reach a local host that answers over http alone", async () => {
  memoryStorage()
  const probed = []
  globalThis.fetch = async (url) => {
    probed.push(String(url))
    if (String(url).startsWith("https:")) throw new TypeError("refused")
    return new Response("{}")
  }
  const { calls, connect } = fakeHost(answering)

  const { server } = await linkHost(
    { url: "192.168.1.5:8642", key: "k" },
    { connect, saveBot: () => {} },
  )

  assert.equal(server.url, "http://192.168.1.5:8642")
  assert.equal(calls[0].host.baseUrl, "http://192.168.1.5:8642/v1")
  assert.deepEqual(probed, ["https://192.168.1.5:8642/health", "http://192.168.1.5:8642/health"])
})

test("only an app's https page tries a typed address over http", async () => {
  const plain = "http://192.168.1.5:8642"
  Object.defineProperty(globalThis, "location", {
    value: { protocol: "https:" },
    configurable: true,
  })
  try {
    for (const [app, linked, reached] of [
      [true, [], plain],
      [false, [], "https://192.168.1.5:8642"],
      [true, ["https://192.168.1.5:8642/v1"], "https://192.168.1.5:8642"],
    ]) {
      memoryStorage()
      globalThis.fetch = async (url) => {
        if (String(url).startsWith("https:")) throw new TypeError("refused")
        return new Response("{}")
      }
      const { connect } = fakeHost(answering)
      const input = { url: "192.168.1.5:8642", key: "k" }
      const { server } = await linkHost(input, { connect, saveBot: () => {}, app, linked })
      assert.equal(server.url, reached)
    }
  } finally {
    delete globalThis.location
  }
})

test("a link that names no scheme leaves it open at parse time; confirm pins HTTPS", () => {
  const link = (url) => parseHostLink(`gots://link?${new URLSearchParams({ url, key: "k" })}`).url
  assert.equal(link("192.168.1.5:8642/"), "192.168.1.5:8642")
  assert.equal(link("https://192.168.1.5:8642/"), "https://192.168.1.5:8642")
  assert.deepEqual(
    describeHostLink({ url: link("192.168.1.5:8642/"), key: "k" }, { syncServer: null, signedIn: false }),
    {
      origin: "https://192.168.1.5:8642",
      address: "https://192.168.1.5:8642",
      plainHttp: false,
      schemeLabel: "HTTPS",
      syncImpact: "Becomes this device’s sync server",
      sharesAccount: false,
    },
  )
})

test("a Nous Portal host is refused before any request, however it arrives", async () => {
  memoryStorage()
  const { calls, connect } = fakeHost(answering)
  globalThis.fetch = async () => assert.fail("nothing is sent")

  for (const url of ["abc.agents.nousresearch.com", "https://abc.agents.nousresearch.com:443"])
    await assert.rejects(linkHost({ url, key: "k" }, { connect, saveBot: () => {} }), {
      code: "nous_hosted",
      message: "Hosts on Nous Portal can’t be linked yet.",
    })
  assert.equal(calls.length, 0)
})

test("receiveHostLink holds valid key links in memory and clears only the exact arrival reference", () => {
  clearPendingHostLink()
  assert.equal(receiveHostLink("gots://canvas?id=1"), false)
  assert.equal(
    receiveHostLink("gots://link?url=https%3A%2F%2Fhost.example&key=k&code=abc"),
    false,
  )
  assert.equal(peekPendingHostLink(), null)

  assert.equal(receiveHostLink("gots://link?url=http%3A%2F%2Fbox.example%3A8642&key=secret"), true)
  const first = peekPendingHostLink()
  assert.deepEqual(first, { url: "http://box.example:8642", key: "secret" })

  // Receiving the same URL and key again replaces the reference, so releasing the first leaves the second intact.
  assert.equal(receiveHostLink("gots://link?url=http%3A%2F%2Fbox.example%3A8642&key=secret"), true)
  const second = peekPendingHostLink()
  assert.notEqual(second, first)
  clearPendingHostLink(first)
  assert.equal(peekPendingHostLink(), second)

  clearPendingHostLink(second)
  assert.equal(peekPendingHostLink(), null)
})

test("describeHostLink reports origin, scheme warning, sync impact and account impact", () => {
  assert.deepEqual(
    describeHostLink(
      { url: "https://host.example/sub", key: "k" },
      { syncServer: null, signedIn: false },
    ),
    {
      origin: "https://host.example",
      address: "https://host.example/sub",
      plainHttp: false,
      schemeLabel: "HTTPS",
      syncImpact: "Becomes this device’s sync server",
      sharesAccount: false,
    },
  )
  assert.deepEqual(
    describeHostLink(
      { url: "http://box.example:8642", key: "k" },
      {
        syncServer: { url: "https://sync.example/v1", key: "s", group: "g1" },
        signedIn: true,
      },
    ),
    {
      origin: "http://box.example:8642",
      address: "http://box.example:8642",
      plainHttp: true,
      schemeLabel: "HTTP (unencrypted)",
      syncImpact: "Joins sync group with https://sync.example",
      sharesAccount: true,
    },
  )
  assert.equal(
    describeHostLink({ url: "ftp://bad.example", key: "k" }, { syncServer: null, signedIn: false }),
    null,
  )
})

