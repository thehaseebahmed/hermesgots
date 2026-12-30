import assert from "node:assert/strict"
import { createECDH, createDecipheriv, hkdfSync, randomBytes } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"

import { postRun, readRunState } from "../../app-next/src/chat-next/api.ts"
import {
  PUSH_CATEGORIES,
  linkedPush,
  pushPath,
  wantedCategories,
} from "../../app-next/src/lib/push-kinds.ts"

import { startServer } from "../src/api/serve.ts"
import { runLink } from "../src/link/link.ts"
import { CATEGORIES } from "../src/push/notice.ts"
import { HostStore } from "../src/store/host-store.ts"

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** A browser subscription that can read what it is sent. */
function browser() {
  const ecdh = createECDH("prime256v1")
  const publicKey = ecdh.generateKeys()
  const auth = randomBytes(16)
  const vapid = createECDH("prime256v1")
  vapid.generateKeys()
  return {
    keys: { p256dh: publicKey.toString("base64url"), auth: auth.toString("base64url") },
    vapidKey: vapid.getPrivateKey().toString("base64url"),
    decrypt(body) {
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
      return JSON.parse(plain.subarray(0, -1).toString("utf8"))
    },
  }
}

/** An agent that asks for one approval, then answers; or fails when the prompt says so. */
class AskingAgent {
  kind = "fake"
  startTurn(request, callbacks) {
    const done = (async () => {
      if (request.prompt.includes("fail")) {
        await callbacks.emit({ type: "failed", error: "The model is overloaded." })
        return
      }
      if (request.prompt === "ask") {
        await callbacks.requestApproval({
          command: "rm -rf build",
          description: "Clean the build folder",
          choices: ["once", "deny"],
        })
      }
      await callbacks.emit({ type: "delta", text: "Done.\n\nThe build is clean." })
      await callbacks.emit({ type: "completed", output: "Done.\n\nThe build is clean." })
    })()
    return { done, stop: async () => {} }
  }
  async shutdown() {}
}

async function createRuntime() {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-push-"))
  const linked = await runLink({
    home,
    url: "https://box.example",
    origins: [],
    detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.346" }],
  })
  const outbound = []
  const fakeFetch = async (input, init = {}) => {
    const url = String(input)
    // Requests to the host itself go through; anything leaving it is recorded.
    if (url.startsWith("http://127.0.0.1")) return fetch(input, init)
    outbound.push({
      url,
      method: init.method ?? "GET",
      headers: Object.fromEntries(new Headers(init.headers).entries()),
      body: init.body ? Buffer.from(init.body) : undefined,
    })
    if (url.includes("registry")) {
      return new Response(JSON.stringify({ sent: 1 }), { status: 200 })
    }
    return new Response(null, { status: 201 })
  }
  const store = await HostStore.open(home)
  const agent = new AskingAgent()
  const server = await startServer({
    store,
    port: 0,
    agents: { claude: agent },
    fetch: fakeFetch,
    lookup: async () => ["93.184.216.34"],
    accessLog: false,
  })
  const url = `http://127.0.0.1:${server.port}`
  const key = linked.defaultKey
  const call = async (route, body, method = body === undefined ? "GET" : "POST") => {
    const response = await fetch(`${url}/api/plugins/gots${route}`, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    })
    return { status: response.status, body: await response.json() }
  }
  return {
    url,
    key,
    store,
    outbound,
    call,
    connection: { server: `${url}/v1`, key },
    run(sessionId, prompt) {
      return postRun(
        { server: `${url}/v1`, key },
        { session_id: sessionId, input: [{ role: "user", content: prompt }] },
        `idem-${sessionId}`,
      )
    },
    async cleanup() {
      await server.close()
      await rm(home, { recursive: true, force: true })
    },
  }
}

async function until(check, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = await check()
    if (value) return value
    await sleep(25)
  }
  throw new Error("timed out")
}

test("the CLI knows every category the app asks for, and the app opens what it pushes", () => {
  for (const category of PUSH_CATEGORIES) assert.ok(CATEGORIES.includes(category.id), category.id)
  for (const kind of ["approval", "question", "plan", "run_done", "run_failed"]) {
    assert.equal(pushPath(kind, "sess_1"), "/s/sess_1")
    assert.equal(linkedPush(`gots://open?kind=${kind}&id=sess_1`), "/s/sess_1")
  }
  assert.equal(pushPath("routine_failed", "job_1"), "/routines")
})

test("info advertises push and ntfy, and registry push once the account gives a credential", async () => {
  const rt = await createRuntime()
  try {
    let info = await rt.call("/info")
    assert.ok(info.body.features.includes("push"))
    assert.ok(info.body.features.includes("push_ntfy"))
    assert.equal(info.body.features.includes("registry_push"), false)
    assert.equal(info.body.features.includes("push_keys"), false, "no tray buttons yet")

    assert.deepEqual((await rt.call("/account")).body, {
      object: "gots.account",
      linked: false,
      hostId: null,
      site: null,
    })
    const refused = await rt.call("/account", { site: "https://gots.example", hostId: "x" })
    assert.equal(refused.status, 400)
    const hostId = "1b4e28ba-2fa1-11d2-883f-0016d3cca427"
    const written = await rt.call("/account", {
      site: "https://gots.example",
      hostId,
      token: "mh_secret",
      profile: { name: "Ada" },
    })
    assert.deepEqual(written.body, {
      object: "gots.account",
      linked: true,
      hostId,
      site: "https://gots.example",
      profile: { name: "Ada" },
    })
    assert.equal(JSON.stringify((await rt.call("/account")).body).includes("mh_secret"), false)
    info = await rt.call("/info")
    assert.ok(info.body.features.includes("registry_push"))
    assert.deepEqual((await rt.call("/account", undefined, "DELETE")).body, {
      object: "gots.account",
      linked: false,
    })
    info = await rt.call("/info")
    assert.equal(info.body.features.includes("registry_push"), false)

    const unauthorized = await fetch(`${rt.url}/api/plugins/gots/push`, { method: "POST" })
    assert.equal(unauthorized.status, 401)
  } finally {
    await rt.cleanup()
  }
})

test("an approval, a reply and a failure each reach a subscribed browser", async () => {
  const rt = await createRuntime()
  try {
    const b = browser()
    const subscribed = await rt.call("/push", {
      device: "dev-a",
      subscription: { endpoint: "https://push.example.com/send/a", keys: b.keys },
      vapid_key: b.vapidKey,
      subject: "https://app.gots.example",
      categories: wantedCategories(undefined),
    })
    assert.deepEqual(subscribed.body, { object: "gots.push", subscribed: true })
    const bad = await rt.call("/push", { device: "dev-b" })
    assert.equal(bad.status, 400)
    assert.equal(bad.body.error.message, "Missing subscription.")

    await rt.store.mergeProfileChats("default", {
      chat_1: { at: 1, value: { hermesSessionId: "sess_push", title: "Build cleanup" } },
    })
    const runId = await rt.run("sess_push", "ask")
    const asked = await until(() => rt.outbound.find((req) => req.url.includes("push.example.com")))
    assert.deepEqual(b.decrypt(asked.body), {
      kind: "approval",
      session_id: "sess_push",
      title: "Build cleanup",
      body: "Clean the build folder\n\nrm -rf build",
      chat: "chat_1",
    })
    const snap = await until(async () => {
      const state = await readRunState(rt.connection, runId)
      return state.pending_controls.length ? state : undefined
    })
    const [control] = snap.pending_controls
    const answered = await fetch(`${rt.url}/v1/runs/${runId}/approval`, {
      method: "POST",
      headers: { Authorization: `Bearer ${rt.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        request_id: control.prompt_id,
        execution_generation: control.execution_generation,
        choice: "once",
      }),
    })
    assert.equal(answered.status, 200)
    const replied = await until(() =>
      rt.outbound
        .filter((req) => req.url.includes("push.example.com"))
        .map((req) => b.decrypt(req.body))
        .find((payload) => payload.kind === "run_done"),
    )
    assert.deepEqual(replied, {
      kind: "run_done",
      session_id: "sess_push",
      title: "Build cleanup",
      body: "The build is clean.",
      chat: "chat_1",
    })

    await rt.run("sess_fail", "fail")
    const failed = await until(() =>
      rt.outbound
        .filter((req) => req.url.includes("push.example.com"))
        .map((req) => b.decrypt(req.body))
        .find((payload) => payload.kind === "run_failed"),
    )
    assert.equal(failed.session_id, "sess_fail")
    assert.equal(failed.body, "The model is overloaded.")
    assert.equal(failed.title, "fail", "a chat the app hasn't synced wears the session's title")

    // Muted: nothing more goes out.
    const muted = await rt.call("/push/mute", { muted: true, bot: null })
    assert.deepEqual(muted.body, { object: "gots.push", muted: true })
    const before = rt.outbound.length
    await rt.run("sess_quiet", "hello")
    await sleep(200)
    assert.equal(rt.outbound.length, before)

    const dismissed = await rt.call("/push/dismiss", { session_id: "sess_push", device: "dev-a" })
    assert.deepEqual(dismissed.body, { object: "gots.push", cleared: 0, ntfy: 0 })
    const removed = await rt.call("/push/remove", { endpoint: "https://push.example.com/send/a" })
    assert.deepEqual(removed.body, { object: "gots.push", subscribed: false })
  } finally {
    await rt.cleanup()
  }
})

test("ntfy is set a field at a time and publishes for the phone that joined", async () => {
  const rt = await createRuntime()
  try {
    const set = await rt.call("/push/ntfy", {
      server: "https://ntfy.example.com",
      topic: "gots-cli-news",
      token: "tk_abc",
      device: "phone-1",
      categories: ["chat_run_done"],
      priorities: { chat_run_done: 2 },
    })
    assert.equal(set.status, 200)
    assert.equal(set.body.token_set, true)
    assert.equal(JSON.stringify(set.body).includes("tk_abc"), false)
    const read = await rt.call("/push/ntfy?device=phone-1")
    assert.equal(read.body.joined, true)
    assert.equal(read.body.devices, 1)

    await rt.run("sess_ntfy", "hello")
    const published = await until(() =>
      rt.outbound.find((req) => req.url === "https://ntfy.example.com/"),
    )
    assert.equal(published.headers.authorization, "Bearer tk_abc")
    const message = JSON.parse(published.body.toString())
    assert.equal(message.topic, "gots-cli-news")
    assert.equal(message.priority, 2)
    assert.equal(message.click, "gots://open?kind=run_done&id=sess_ntfy")

    const left = await rt.call("/push/ntfy/remove", { device: "phone-1" })
    assert.equal(left.body.joined, false)
    assert.equal(left.body.configured, true)
    const cleared = await rt.call("/push/ntfy/remove", {})
    assert.equal(cleared.body.configured, false)
    assert.equal((await rt.call("/push/ntfy", { topic: "no spaces allowed" })).status, 400)
  } finally {
    await rt.cleanup()
  }
})

test("a routine whose run fails is pushed once, named, and its own session sends nothing", async () => {
  const rt = await createRuntime()
  try {
    const b = browser()
    await rt.call("/push", {
      device: "dev-a",
      subscription: { endpoint: "https://push.example.com/send/a", keys: b.keys },
      vapid_key: b.vapidKey,
      subject: "https://app.gots.example",
      categories: ["routine_failed", "chat_run_failed", "chat_input"],
    })
    const created = await fetch(`${rt.url}/api/jobs`, {
      method: "POST",
      headers: { Authorization: `Bearer ${rt.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Nightly digest", prompt: "fail", schedule: "30m" }),
    })
    assert.equal(created.status, 200, await created.clone().text())
    const job = (await created.json()).job
    const ran = await fetch(`${rt.url}/api/jobs/${job.id}/run`, {
      method: "POST",
      headers: { Authorization: `Bearer ${rt.key}` },
    })
    assert.equal(ran.status, 200)
    const told = await until(() => {
      const payloads = rt.outbound
        .filter((req) => req.url.includes("push.example.com"))
        .map((req) => b.decrypt(req.body))
      return payloads.some((p) => p.kind === "routine_failed") ? payloads : undefined
    })
    assert.deepEqual(told, [
      { kind: "routine_failed", session_id: job.id, title: "Nightly digest" },
    ])
  } finally {
    await rt.cleanup()
  }
})
