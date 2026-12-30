import assert from "node:assert/strict"
import {
  createDecipheriv,
  createECDH,
  createPublicKey,
  hkdfSync,
  randomBytes,
  verify,
} from "node:crypto"
import { mkdtemp, readFile, rm, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { approvalBody, flatten, paragraphOf, questionBody } from "../src/push/notice.ts"
import { baseAddress, publicView, remove, sequenceId, setTarget } from "../src/push/ntfy.ts"
import {
  botIdOf,
  cleanFace,
  notificationPicture,
  PushError,
  PushService,
} from "../src/push/service.ts"
import { encrypt, publicEndpoint, reachesPublic, vapidHeaders } from "../src/push/webpush.ts"
import { accountPath, pushPath } from "../src/store/paths.ts"

/** A browser's side of a subscription: its key pair and auth secret, able to read what it gets. */
function browser() {
  const ecdh = createECDH("prime256v1")
  const publicKey = ecdh.generateKeys()
  const auth = randomBytes(16)
  return {
    p256dh: publicKey.toString("base64url"),
    auth: auth.toString("base64url"),
    /** RFC 8291's receiving half: the record a push service would hand the service worker. */
    decrypt(body: Buffer): unknown {
      const salt = body.subarray(0, 16)
      const idLength = body[20]
      const senderPublic = body.subarray(21, 21 + idLength)
      const sealed = body.subarray(21 + idLength)
      const secret = ecdh.computeSecret(senderPublic)
      const info = Buffer.concat([Buffer.from("WebPush: info\0"), publicKey, senderPublic])
      const ikm = Buffer.from(hkdfSync("sha256", secret, auth, info, 32))
      const key = Buffer.from(
        hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16),
      )
      const nonce = Buffer.from(
        hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12),
      )
      const decipher = createDecipheriv("aes-128-gcm", key, nonce)
      decipher.setAuthTag(sealed.subarray(sealed.length - 16))
      const plain = Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()])
      assert.equal(plain[plain.length - 1], 2, "a single record ends on the last-record marker")
      return JSON.parse(plain.subarray(0, -1).toString("utf8"))
    },
  }
}

function vapidKey(): string {
  const ecdh = createECDH("prime256v1")
  ecdh.generateKeys()
  return ecdh.getPrivateKey().toString("base64url")
}

interface Sent {
  url: string
  method: string
  headers: Record<string, string>
  body?: Buffer
}

/** A `fetch` that records every request and answers from `answer`. */
function recorder(
  answer: (req: Sent) => { status: number; json?: unknown } = () => ({ status: 201 }),
) {
  const sent: Sent[] = []
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers: Record<string, string> = {}
    new Headers(init?.headers).forEach((value, key) => {
      headers[key] = value
    })
    const raw = init?.body
    const req: Sent = {
      url: String(input),
      method: init?.method ?? "GET",
      headers,
      ...(raw ? { body: Buffer.from(raw as Uint8Array | string) } : {}),
    }
    sent.push(req)
    const { status, json } = answer(req)
    return new Response(json === undefined ? null : JSON.stringify(json), { status })
  }) as typeof fetch
  return { sent, fetchImpl }
}

/** A resolver with no network: the push services are public, a rebinding name is loopback. */
const fakeLookup = async (host: string) => {
  if (host.endsWith("example.com")) return ["93.184.216.34"]
  if (host === "127.0.0.1.nip.io") return ["127.0.0.1"]
  if (host === "mixed.example.net") return ["93.184.216.34", "10.0.0.7"]
  if (host === "v6.example.net") return ["fd00::1"]
  throw new Error("ENOTFOUND")
}

async function serviceWith(
  options: {
    answer?: Parameters<typeof recorder>[0]
    chats?: Record<string, unknown>
    title?: string
  } = {},
) {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-push-"))
  const { sent, fetchImpl } = recorder(options.answer)
  let clock = 0
  const push = new PushService({
    home,
    fetch: fetchImpl,
    lookup: fakeLookup,
    now: () => clock,
    sleep: async () => {},
    readChats: async () => (options.chats ?? {}) as never,
    sessionTitle: async () => options.title,
  })
  return {
    home,
    push,
    sent,
    tick(ms: number) {
      clock += ms
    },
    cleanup: () => rm(home, { recursive: true, force: true }),
  }
}

function subscription(
  device: string,
  endpoint = `https://push.example.com/send/${device}`,
  categories?: string[],
) {
  const b = browser()
  return {
    browser: b,
    body: {
      device,
      subscription: { endpoint, keys: { p256dh: b.p256dh, auth: b.auth } },
      vapid_key: vapidKey(),
      subject: "https://app.gots.example",
      ...(categories ? { categories } : {}),
    },
  }
}

const CHATS = {
  chat_1: { at: 1, value: { hermesSessionId: "sess_1", title: "Deploy plan" } },
  chat_muted: { at: 1, value: { hermesSessionId: "sess_quiet", title: "Quiet", muted: true } },
}

test("a message is encrypted to the browser's key (RFC 8291) and reads back", () => {
  const b = browser()
  const body = encrypt(Buffer.from(JSON.stringify({ kind: "run_done", n: 1 })), b.p256dh, b.auth)
  assert.equal(body.readUInt32BE(16), 4096)
  assert.deepEqual(b.decrypt(body), { kind: "run_done", n: 1 })
  assert.throws(() => encrypt(Buffer.alloc(0), "AAAA", b.auth))
})

test("the VAPID header is an ES256 token for the push service's origin (RFC 8292)", () => {
  const key = vapidKey()
  const header = vapidHeaders("https://push.example.com/send/abc", key, "mailto:me@example.com", 0)
  const match = /^vapid t=([^,]+), k=(.+)$/.exec(header.Authorization)
  assert.ok(match)
  const [head, claims, signature] = match[1].split(".")
  assert.deepEqual(JSON.parse(Buffer.from(claims, "base64url").toString()), {
    aud: "https://push.example.com",
    exp: 12 * 3600,
    sub: "mailto:me@example.com",
  })
  const point = Buffer.from(match[2], "base64url")
  const publicKey = createPublicKey({
    key: {
      kty: "EC",
      crv: "P-256",
      x: point.subarray(1, 33).toString("base64url"),
      y: point.subarray(33).toString("base64url"),
    },
    format: "jwk",
  })
  assert.ok(
    verify(
      "sha256",
      Buffer.from(`${head}.${claims}`),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(signature, "base64url"),
    ),
  )
})

test("only a public https push service is posted to", () => {
  assert.equal(publicEndpoint("https://fcm.googleapis.com/fcm/send/x"), true)
  assert.equal(publicEndpoint("https://8.8.8.8/x"), true)
  for (const bad of [
    "http://push.example.com/x",
    "https://localhost/x",
    "https://127.0.0.1/x",
    "https://10.0.0.4/x",
    "https://192.168.1.2/x",
    "https://[::1]/x",
    "https://box.local/x",
    "https://user:pw@push.example.com/x",
    "https://intranet/x",
    "not a url",
  ]) {
    assert.equal(publicEndpoint(bad), false, bad)
  }
})

test("a push service's name is resolved, and a private answer is refused", async () => {
  assert.equal(await reachesPublic("https://push.example.com/x", fakeLookup), true)
  assert.equal(await reachesPublic("https://8.8.8.8/x", fakeLookup), true)
  for (const bad of [
    "https://127.0.0.1.nip.io/x",
    "https://mixed.example.net/x",
    "https://v6.example.net/x",
    "https://unknown.example.org/x",
    "https://127.1/x",
  ]) {
    assert.equal(await reachesPublic(bad, fakeLookup), false, bad)
  }
})

test("a subscription whose name answers privately is refused, and never posted to", async () => {
  const rt = await serviceWith()
  try {
    await assert.rejects(
      rt.push.subscribe("default", subscription("dev-a", "https://127.0.0.1.nip.io/x").body),
      /push service/,
    )
    // A name that answered publicly when it subscribed and privately now is skipped at send time.
    await rt.push.subscribe(
      "default",
      subscription("dev-b", "https://push.example.com/x", ["chat_input"]).body,
    )
    const rebinding = new PushService({
      home: rt.home,
      fetch: (async () => {
        throw new Error("must not be called")
      }) as typeof fetch,
      lookup: async () => ["192.168.1.2"],
    })
    assert.deepEqual(await rebinding.notify("default", "approval", "sess_x"), {
      web: 0,
      ntfy: false,
      relay: false,
    })
  } finally {
    await rt.cleanup()
  }
})

test("a notice says what the plugin's would", () => {
  assert.equal(
    paragraphOf("# Done\n\nI fixed the bug.\n\nThe tests pass  now."),
    "The tests pass now.",
  )
  assert.equal(paragraphOf("   "), undefined)
  assert.equal(questionBody("Which  branch?"), "Which branch?")
  assert.equal(
    approvalBody("Run the  tests", "npm test\r\n\n\n\ncd app  "),
    "Run the tests\n\nnpm test\n\ncd app",
  )
  const long = approvalBody(
    undefined,
    Array.from({ length: 200 }, (_, i) => `echo ${i}`).join("\n"),
  )
  assert.ok(long && long.length <= 800 && long.endsWith("…"))
  assert.ok(!long.includes("\necho 9…"), "a command is cut where a line ends")
  assert.equal(flatten("x".repeat(300)).length, 200)
})

test("ntfy targets are written a field at a time and never read back with the token", () => {
  assert.throws(() => setTarget(undefined, { topic: "has space" }), /topic/)
  assert.throws(() => setTarget(undefined, { device: "phone-1" }), /topic first/)
  assert.throws(() => setTarget(undefined, { server: "ftp://x" }), /server/)
  let record = setTarget(undefined, {
    topic: "gots-news",
    server: "https://ntfy.example.com/",
    token: "tk_secret",
    categories: ["chat_input", "nope"],
    priorities: { chat_input: 4, chat_run_done: 9 },
  })
  record = setTarget(record, { device: "phone-1" })
  assert.deepEqual(record.categories, ["chat_input"])
  assert.deepEqual(record.priorities, { chat_input: 4 })
  const view = publicView(record, "phone-1")
  assert.deepEqual(view, {
    object: "gots.push_ntfy",
    configured: true,
    server: "https://ntfy.example.com",
    server_set: true,
    topic: "gots-news",
    token_set: true,
    categories: ["chat_input"],
    devices: 1,
    joined: true,
  })
  assert.equal(JSON.stringify(view).includes("tk_secret"), false)
  assert.equal(publicView(remove(record, "phone-1")).devices, 0)
  assert.deepEqual(remove(record), { server: "https://ntfy.example.com", token: "tk_secret" })
  assert.equal(publicView(undefined).server, "https://ntfy.sh")
  assert.equal(baseAddress("https://x.example/a?b"), undefined)
  assert.equal(sequenceId("chat_input", "s").length, 24)
})

test("faces, pictures and bot ids match the plugin's", () => {
  const face = { hue: 210, tone: "light", lobes: 9, turn: 0.3, eyes: "dot", finish: "chalk" }
  assert.deepEqual(cleanFace(face), face)
  assert.equal(cleanFace({ ...face, lobes: 4 }), undefined)
  assert.equal(
    notificationPicture("https://app.example", face),
    "https://app.example/.netlify/functions/face?hue=210&tone=light&lobes=9&turn=0.3&eyes=dot&finish=chalk",
  )
  assert.equal(
    notificationPicture("https://app.example", undefined),
    "https://app.example/pwa-192x192.png",
  )
  assert.equal(notificationPicture(undefined, face), undefined)
  assert.match(botIdOf("1b4e28ba-2fa1-11d2-883f-0016d3cca427", "default"), /^[0-9a-f]{16}$/)
})

test("a finished run is pushed to each subscription that wants it, with the chat's title", async () => {
  const rt = await serviceWith({ chats: CHATS })
  try {
    const one = subscription("dev-a", undefined, ["chat_input", "chat_run_done"])
    const two = subscription("dev-b", undefined, ["chat_input"])
    await rt.push.subscribe("default", one.body)
    await rt.push.subscribe("default", two.body)
    assert.equal((await stat(pushPath(rt.home, "default"))).mode & 0o777, 0o600)

    const delivery = await rt.push.notify("default", "run_done", "sess_1", { body: "All done." })
    assert.deepEqual(delivery, { web: 1, ntfy: false, relay: false })
    assert.equal(rt.sent.length, 1, "the device that wants only input isn't told of a reply")
    const req = rt.sent[0]
    assert.equal(req.url, "https://push.example.com/send/dev-a")
    assert.equal(req.headers["content-encoding"], "aes128gcm")
    assert.equal(req.headers.ttl, "600")
    assert.match(req.headers.authorization, /^vapid t=/)
    assert.deepEqual(one.browser.decrypt(req.body!), {
      kind: "run_done",
      session_id: "sess_1",
      title: "Deploy plan",
      body: "All done.",
      chat: "chat_1",
    })

    // The same news again within five seconds is one notification.
    assert.equal(await rt.push.notify("default", "run_done", "sess_1"), null)
    rt.tick(6_000)
    // A project session's reply is Code's, which the first device never chose.
    assert.deepEqual(await rt.push.notify("default", "run_done", "sess_1", { project: true }), {
      web: 0,
      ntfy: false,
      relay: false,
    })
  } finally {
    await rt.cleanup()
  }
})

test("a muted bot, a muted chat and a routine's own session send nothing", async () => {
  const rt = await serviceWith({ chats: CHATS })
  try {
    await rt.push.subscribe("default", subscription("dev-a").body)
    assert.equal(await rt.push.notify("default", "approval", "sess_quiet"), null)
    assert.equal(await rt.push.notify("default", "approval", "gots-cron-exec_1"), null)
    await rt.push.setMute("default", { muted: true, bot: null })
    assert.equal(await rt.push.notify("default", "approval", "sess_1"), null)
    assert.equal(rt.sent.length, 0)
    await rt.push.setMute("default", { muted: false })
    rt.tick(6_000)
    assert.ok(await rt.push.notify("default", "approval", "sess_1"))
    assert.equal(rt.sent.length, 1)
    await assert.rejects(rt.push.setMute("default", { muted: "yes" }), PushError)
    await assert.rejects(rt.push.setMute("default", { muted: true, face: { hue: 1 } }), /face/)
  } finally {
    await rt.cleanup()
  }
})

test("a gone subscription is dropped, and a device keeps one subscription", async () => {
  const rt = await serviceWith({ answer: () => ({ status: 410 }), title: "From the session" })
  try {
    await rt.push.subscribe("default", subscription("dev-a", "https://push.example.com/old").body)
    await rt.push.subscribe("default", subscription("dev-a", "https://push.example.com/new").body)
    const file = JSON.parse(await readFile(pushPath(rt.home, "default"), "utf8"))
    assert.deepEqual(
      file.subscriptions.map((s: { endpoint: string }) => s.endpoint),
      ["https://push.example.com/new"],
    )
    assert.equal(file.web, "https://app.gots.example")
    await rt.push.notify("default", "question", "sess_9")
    const after = JSON.parse(await readFile(pushPath(rt.home, "default"), "utf8"))
    assert.deepEqual(after.subscriptions, [])
    await assert.rejects(
      rt.push.subscribe("default", {
        ...subscription("dev-b").body,
        subscription: { endpoint: "https://10.0.0.1/x", keys: { p256dh: "a", auth: "b" } },
      }),
      /push service/,
    )
  } finally {
    await rt.cleanup()
  }
})

test("ntfy publishes for a phone that chose it, and a dismissal clears it", async () => {
  const rt = await serviceWith({ chats: CHATS })
  try {
    await rt.push.writeNtfy("default", {
      topic: "gots-news",
      server: "https://ntfy.example.com",
      token: "user:pass",
      categories: ["chat_input", "chat_run_done"],
    })
    assert.equal(await rt.push.notify("default", "run_done", "sess_1"), null, "no phone chose it")
    await rt.push.writeNtfy("default", { device: "phone-1" })
    await rt.push.setMute("default", {
      muted: false,
      site: "https://app.gots.example",
      face: { hue: 25, tone: "solid", lobes: 6, turn: 0.1, eyes: "square", finish: "chalk" },
    })
    const delivery = await rt.push.notify("default", "approval", "sess_1", {
      body: "Run it?\n\nnpm test",
    })
    assert.deepEqual(delivery, { web: 0, ntfy: true, relay: false })
    const published = rt.sent[0]
    assert.equal(published.url, "https://ntfy.example.com/")
    assert.equal(
      published.headers.authorization,
      `Basic ${Buffer.from("user:pass").toString("base64")}`,
    )
    assert.match(published.headers["x-icon"], /\/\.netlify\/functions\/face\?hue=25&/)
    const message = JSON.parse(published.body!.toString())
    assert.deepEqual(message, {
      topic: "gots-news",
      title: "Deploy plan",
      message: "Run it?\n\nnpm test",
      priority: 3,
      click: "gots://open?kind=approval&id=sess_1",
      sequence_id: sequenceId("chat_input", "sess_1"),
    })

    const web = subscription("dev-a")
    await rt.push.subscribe("default", web.body)
    const counts = await rt.push.dismiss("default", { session_id: "sess_1", device: "dev-b" })
    assert.deepEqual(counts, { cleared: 1, ntfy: 1 })
    const clear = rt.sent.find((req) => req.method === "PUT")
    assert.equal(
      clear?.url,
      `https://ntfy.example.com/gots-news/${sequenceId("chat_input", "sess_1")}/clear`,
    )
    const webClear = rt.sent.find((req) => req.url.startsWith("https://push.example.com"))
    assert.deepEqual(web.browser.decrypt(webClear!.body!), { kind: "clear", session_id: "sess_1" })
    // Cleared once: a second dismissal has nothing left to clear on ntfy.
    assert.equal(
      (await rt.push.dismiss("default", { session_id: "sess_1", device: "dev-a" })).ntfy,
      0,
    )
    await assert.rejects(rt.push.dismiss("default", { session_id: "" }), /session/)
    await assert.rejects(rt.push.dismiss("default", { session_id: "s", device: "a b" }), /device/)
  } finally {
    await rt.cleanup()
  }
})

test("a linked profile relays to Android through the registry, and a refused credential is dropped", async () => {
  let status = 429
  const rt = await serviceWith({
    chats: CHATS,
    answer: (req) => {
      if (!req.url.includes("registry")) return { status: 201 }
      const answer = status === 429 ? { status: 429 } : { status, json: { sent: 1 } }
      if (status === 429) status = 200
      return answer
    },
  })
  try {
    const hostId = "1b4e28ba-2fa1-11d2-883f-0016d3cca427"
    await assert.rejects(
      rt.push.writeAccount("default", { site: "https://gots.example", hostId, token: "x" }),
      /token/,
    )
    const state = await rt.push.writeAccount("default", {
      site: "https://gots.example",
      hostId,
      token: "mh_abc",
      profile: { name: "Haseeb", provider: "gitlab" },
    })
    assert.deepEqual(state.profile, { name: "Haseeb" })
    assert.equal((await stat(accountPath(rt.home, "default"))).mode & 0o777, 0o600)
    assert.deepEqual(await rt.push.features("default"), ["push", "push_ntfy", "registry_push"])

    const delivery = await rt.push.notify("default", "approval", "sess_1", { body: "Allow?" })
    assert.deepEqual(delivery, { web: 0, ntfy: false, relay: true })
    const relays = rt.sent.filter((req) => req.url.includes("registry"))
    assert.equal(relays.length, 2, "a 429 is the registry's gap, asked again")
    assert.equal(relays[1].url, "https://gots.example/.netlify/functions/registry?route=push")
    assert.equal(relays[1].headers.authorization, "Bearer mh_abc")
    assert.deepEqual(JSON.parse(relays[1].body!.toString()), {
      kind: "approval",
      category: "chat_input",
      session_id: "sess_1",
      skip: [],
      title: "Deploy plan",
      body: "Allow?",
      chat: "chat_1",
      charm: botIdOf(hostId, "default"),
      charm_reason: "approval",
    })

    status = 401
    rt.tick(6_000)
    assert.deepEqual(await rt.push.notify("default", "approval", "sess_1"), {
      web: 0,
      ntfy: false,
      relay: false,
    })
    assert.equal(await rt.push.readAccount("default"), null)
    assert.deepEqual(await rt.push.features("default"), ["push", "push_ntfy"])
  } finally {
    await rt.cleanup()
  }
})

test("a failed routine names the routine", async () => {
  const rt = await serviceWith()
  try {
    const sub = subscription("dev-a", undefined, ["routine_failed"])
    await rt.push.subscribe("default", sub.body)
    await rt.push.notify("default", "routine_failed", "job_1", { title: "Nightly digest" })
    assert.deepEqual(sub.browser.decrypt(rt.sent[0].body!), {
      kind: "routine_failed",
      session_id: "job_1",
      title: "Nightly digest",
    })
  } finally {
    await rt.cleanup()
  }
})
