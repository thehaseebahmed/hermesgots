import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

import {
  HostRefused,
  followRun,
  postRun,
  readLiveWork,
  readPage,
  readRunState,
  readTranscript,
  stopRun,
  supportsModelOptions,
} from "../../app/src/chat-next/api.ts"
import { foldTurns } from "../../app/src/chat-next/fold.ts"

import { FakeAgent } from "../src/agents/fake.ts"
import { startServer } from "../src/api/serve.ts"
import { runLink } from "../src/link/link.ts"
import { DEFAULT_KEEPALIVE_MS, EVENT_RETENTION_MS } from "../src/model/runs.ts"
import { HostStore } from "../src/store/host-store.ts"
import { registerAgentConformanceTests } from "./conformance.mjs"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CLI_MAIN = path.resolve(__dirname, "../src/main.ts")

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Waits for a state rather than a guessed time, which a busy machine outlasts. */
async function until(holds, what, timeoutMs = 5000) {
  const end = Date.now() + timeoutMs
  while (!(await holds())) {
    if (Date.now() > end) assert.fail(`timed out waiting: ${what}`)
    await sleep(5)
  }
}

function isPidAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err?.code === "EPERM"
  }
}

async function waitPidDead(pid, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!isPidAlive(pid)) return true
    await sleep(50)
  }
  return !isPidAlive(pid)
}

async function createFakeRuntime(extra = {}) {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-runs-"))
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
  const keys = (await store.readKeys()).keys
  const fake = new FakeAgent()
  const server = await startServer({
    store,
    port: 0,
    agents: { claude: fake, codex: fake },
    keepaliveMs: extra.keepaliveMs,
    clock: extra.clock,
  })
  const url = `http://127.0.0.1:${server.port}`
  const connection = { server: `${url}/v1`, key: linked.defaultKey }
  return {
    home,
    store,
    server,
    url,
    key: linked.defaultKey,
    codexKey: keys.codex,
    connection,
    fake,
    async cleanup() {
      await server.close()
      await rm(home, { recursive: true, force: true })
    },
  }
}

registerAgentConformanceTests("fake", () => createFakeRuntime())

async function spawnCliServer(home, port = 0) {
  const proc = spawn(
    process.execPath,
    ["--experimental-strip-types", CLI_MAIN, "serve", "--port", String(port)],
    {
      env: { ...process.env, GOTS_HOME: home, GOTS_FAKE_AGENTS: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  )
  let stderr = ""
  proc.stderr.setEncoding("utf8")
  proc.stderr.on("data", (chunk) => (stderr += chunk))
  const actualPort = await new Promise((resolve, reject) => {
    let out = ""
    const timer = setTimeout(
      () => reject(new Error(`Server start timeout. stderr=${stderr}`)),
      10_000,
    )
    proc.stdout.setEncoding("utf8")
    proc.stdout.on("data", (chunk) => {
      out += chunk
      const match = /listening on http:\/\/127\.0\.0\.1:(\d+)/.exec(out)
      if (match) {
        clearTimeout(timer)
        resolve(Number(match[1]))
      }
    })
    proc.once("exit", (code, sig) => {
      clearTimeout(timer)
      reject(new Error(`CLI exited early (code=${code}, sig=${sig}). stderr=${stderr}`))
    })
  })
  return { proc, port: actualPort, url: `http://127.0.0.1:${actualPort}` }
}

async function readSpawnedChildPid(home, runId, timeoutMs = 5000) {
  const metaPath = path.join(home, "profiles", "default", "runs", runId, "meta.json")
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const meta = JSON.parse(await readFile(metaPath, "utf8"))
      if (typeof meta.childPid === "number" && meta.childPid > 0) return meta.childPid
    } catch {
      // Wait until persisted.
    }
    await sleep(40)
  }
  throw new Error(`Timed out waiting for childPid on run ${runId}`)
}

test("C8: stop ends the run and leaves no child process behind", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-c8-"))
  let srv
  try {
    const linked = await runLink({
      home,
      url: "https://box.example",
      origins: [],
      detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.346" }],
    })
    srv = await spawnCliServer(home, 0)
    const connection = { server: `${srv.url}/v1`, key: linked.defaultKey }

    const runId = await postRun(
      connection,
      { session_id: "gots-c8", input: [{ role: "user", content: "spawn-slow" }] },
      "idem-c8",
    )
    const childPid = await readSpawnedChildPid(home, runId)
    assert.equal(isPidAlive(childPid), true, "expected spawned child process to be running")

    await stopRun(connection, runId)
    const state = await readRunState(connection, runId)
    assert.equal(state.status, "cancelled")
    assert.equal(await waitPidDead(childPid, 3000), true, `child PID ${childPid} survived /stop`)
  } finally {
    srv?.proc.kill("SIGTERM")
    await sleep(200)
    await rm(home, { recursive: true, force: true })
  }
})

test("C9: duplicate Idempotency-Key returns same run; busy session gets 409", async () => {
  const rt = await createFakeRuntime()
  try {
    const sessionId = "gots-c9"
    const body = { session_id: sessionId, input: [{ role: "user", content: "slow-stream" }] }
    const run1 = await postRun(rt.connection, body, "idem-same-key")
    const run2 = await postRun(rt.connection, body, "idem-same-key")
    assert.equal(run2, run1)

    await assert.rejects(
      () => postRun(rt.connection, body, "idem-different-key"),
      (err) => err instanceof HostRefused,
    )

    await followRun(rt.connection, run1, () => {})
  } finally {
    await rt.cleanup()
  }
})

test("C11: service killed mid-turn marks run interrupted, kills orphan child, and next turn works", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-c11-"))
  let srv1
  let srv2
  try {
    const linked = await runLink({
      home,
      url: "https://box.example",
      origins: [],
      detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.346" }],
    })
    srv1 = await spawnCliServer(home, 0)
    const port = srv1.port
    const connection = { server: `${srv1.url}/v1`, key: linked.defaultKey }

    const run1 = await postRun(
      connection,
      { session_id: "gots-c11", input: [{ role: "user", content: "spawn-slow" }] },
      "idem-c11-1",
    )
    const childPid = await readSpawnedChildPid(home, run1)
    assert.equal(isPidAlive(childPid), true)

    // Hard-kill the service process mid-turn (simulating power loss / crash).
    srv1.proc.kill("SIGKILL")
    await new Promise((resolve) => srv1.proc.once("exit", resolve))
    srv1 = undefined

    // Restart on the same GOTS_HOME and port.
    srv2 = await spawnCliServer(home, port)
    const state1 = await readRunState(connection, run1)
    assert.equal(state1.status, "interrupted")
    assert.equal(
      await waitPidDead(childPid, 3000),
      true,
      `orphan child PID ${childPid} survived restart`,
    )

    const replay = []
    await followRun(connection, run1, (ev) => replay.push(ev))
    assert.equal(replay.at(-1).event, "run.interrupted")

    const turnsAfterCrash = foldTurns(await readTranscript(connection, "gots-c11"))
    assert.equal(turnsAfterCrash.length, 1)
    assert.equal(turnsAfterCrash[0].done, true)

    // Next turn on same session succeeds cleanly.
    const run2 = await postRun(
      connection,
      { session_id: "gots-c11", input: [{ role: "user", content: "Follow-up after crash." }] },
      "idem-c11-2",
    )
    const events2 = []
    await followRun(connection, run2, (ev) => events2.push(ev))
    assert.equal(events2.at(-1).event, "run.completed")
  } finally {
    srv1?.proc.kill("SIGKILL")
    srv2?.proc.kill("SIGTERM")
    await sleep(200)
    await rm(home, { recursive: true, force: true })
  }
})

test("C13: keepalives arrive every 10s by default and prevent idle timeout while agent is quiet", async () => {
  assert.equal(DEFAULT_KEEPALIVE_MS, 10_000)
  // Scale 10s keepalive / 30s idle / 35s quiet down by 100x to 100ms / 250ms / 350ms.
  const rt = await createFakeRuntime({ keepaliveMs: 100 })
  try {
    const runId = await postRun(
      rt.connection,
      { session_id: "gots-c13", input: [{ role: "user", content: "quiet:350" }] },
      "idem-c13",
    )

    // Also count raw `: keepalive` comment lines from the SSE body.
    const rawRes = await fetch(`${rt.url}/v1/runs/${runId}/events?last_seq=-1`, {
      headers: { Authorization: `Bearer ${rt.key}` },
    })
    const rawText = await rawRes.text()
    const keepaliveCount = rawText.split("\n").filter((l) => l.startsWith(": keepalive")).length
    assert.ok(keepaliveCount >= 2, `expected >= 2 keepalives, got ${keepaliveCount}`)

    // Drive a second quiet run through app's followRun with idleMs=250 (< quiet 350ms).
    const runId2 = await postRun(
      rt.connection,
      { session_id: "gots-c13-b", input: [{ role: "user", content: "quiet:350" }] },
      "idem-c13-b",
    )
    const events = []
    await followRun(rt.connection, runId2, (ev) => events.push(ev), undefined, 250)
    assert.equal(events.at(-1).event, "run.completed")
  } finally {
    await rt.cleanup()
  }
})

test("C14: inline image and file parts are refused clearly on /v1/runs", async () => {
  const rt = await createFakeRuntime()
  try {
    const cases = [
      {
        session_id: "gots-c14",
        input: [
          {
            role: "user",
            content: [
              { type: "text", text: "look" },
              { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
            ],
          },
        ],
      },
      {
        session_id: "gots-c14",
        input: [{ role: "user", content: [{ type: "input_file", file_id: "f1" }] }],
      },
    ]

    for (const body of cases) {
      const res = await fetch(`${rt.url}/v1/runs`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rt.key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      })
      assert.equal(res.status, 400)
      const json = await res.json()
      assert.equal(json.error.code, "unsupported_attachments")
    }
  } finally {
    await rt.cleanup()
  }
})

test("capabilities, session metadata, pagination, chat cwd, instructions ignored, isolation, and 24h pruning", async () => {
  let nowMs = 1_700_000_000_000
  const rt = await createFakeRuntime({ clock: { now: () => nowMs } })
  try {
    // Capabilities via the app's helper + raw check.
    assert.equal(await supportsModelOptions(rt.connection), false)
    const caps = await (
      await fetch(`${rt.url}/v1/capabilities`, {
        headers: { Authorization: `Bearer ${rt.key}` },
      })
    ).json()
    assert.equal(caps.features.run_submission, true)
    assert.equal(caps.features.run_events_sse, true)

    // Unknown session returns [] via readPage (404 session_not_found).
    assert.deepEqual(await readPage(rt.connection, "missing-session", 0), [])

    // Start a turn with instructions (must be ignored) and check cwd is under chats/<session>/.
    const run1 = await postRun(
      rt.connection,
      {
        session_id: "gots-meta",
        input: [{ role: "user", content: "First line title here\nSecond line details" }],
        instructions: "HERMES_TODO_HINT",
      },
      "idem-meta-1",
    )
    await followRun(rt.connection, run1, () => {})
    // The body's Hermes hint is dropped; only how to show a file in the app is added.
    assert.doesNotMatch(rt.fake.lastRequest.instructions, /HERMES_TODO_HINT/)
    assert.match(rt.fake.lastRequest.instructions, /MEDIA:/)
    assert.equal(rt.fake.lastRequest.additionalDirectories, undefined)
    assert.ok(rt.fake.lastRequest.cwd.startsWith(path.join(rt.home, "chats") + path.sep))

    const sessionInfo = await (
      await fetch(`${rt.url}/api/sessions/gots-meta`, {
        headers: { Authorization: `Bearer ${rt.key}` },
      })
    ).json()
    assert.equal(sessionInfo.session.title, "First line title here")

    // Multi-page pagination with limit=2 via readTranscript.
    const allRows = await readTranscript(rt.connection, "gots-meta", undefined, false, 2)
    assert.ok(allRows.length >= 4)
    for (let i = 1; i < allRows.length; i++) {
      assert.ok(allRows[i].id > allRows[i - 1].id)
    }

    // Per-profile isolation: Claude key gets 401 with CORS on Codex runs.
    const cross = await fetch(`${rt.url}/p/codex/v1/runs/${run1}`, {
      headers: {
        Origin: "https://app.hermesgots.dev",
        Authorization: `Bearer ${rt.key}`,
      },
    })
    assert.equal(cross.status, 401)
    assert.equal(cross.headers.get("access-control-allow-origin"), "https://app.hermesgots.dev")

    // Advance clock past 24h and run pruning via supervisor.
    const eventsPath = path.join(rt.home, "profiles", "default", "runs", run1, "events.jsonl")
    assert.ok((await readFile(eventsPath, "utf8")).length > 0)
    nowMs += EVENT_RETENTION_MS + 1000
    await rt.server.pruneOldEvents()
    await assert.rejects(() => readFile(eventsPath, "utf8"))

    // CORS headers on SSE stream itself.
    const run2 = await postRun(
      rt.connection,
      { session_id: "gots-cors-sse", input: [{ role: "user", content: "hi" }] },
      "idem-cors-sse",
    )
    const sseRes = await fetch(`${rt.url}/v1/runs/${run2}/events?last_seq=-1`, {
      headers: {
        Origin: "https://app.hermesgots.dev",
        Authorization: `Bearer ${rt.key}`,
      },
    })
    assert.equal(sseRes.headers.get("access-control-allow-origin"), "https://app.hermesgots.dev")
    await sseRes.text()

    assert.ok((await readLiveWork(rt.connection, "gots-cors-sse")) !== undefined)
  } finally {
    await rt.cleanup()
  }
})

async function createCustomAgentRuntime(agent, extra = {}) {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-runs-custom-"))
  await runLink({
    home,
    url: "https://box.example",
    origins: [],
    detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.346" }],
  })
  const store = await HostStore.open(home)
  const keys = (await store.readKeys()).keys
  const server = await startServer({
    store,
    port: 0,
    agents: { claude: agent },
    keepaliveMs: extra.keepaliveMs,
    maxRunningAgents: extra.maxRunningAgents,
    maxClientQueue: extra.maxClientQueue,
  })
  const url = `http://127.0.0.1:${server.port}`
  const connection = { server: `${url}/v1`, key: keys.default }
  return {
    home,
    store,
    server,
    url,
    key: keys.default,
    connection,
    async cleanup() {
      await server.close()
      await rm(home, { recursive: true, force: true })
    },
  }
}

test("concurrent startRun enforces idempotency, session busy, and maxRunningAgents synchronously", async () => {
  let starts = 0
  const agent = {
    kind: "fake",
    startTurn(_req, cb) {
      starts += 1
      const done = (async () => {
        await sleep(80)
        await cb.emit({ type: "delta", text: "ok" })
        await cb.emit({ type: "completed", output: "ok" })
      })()
      return { done, stop: async () => {} }
    },
    async shutdown() {},
  }
  const rt = await createCustomAgentRuntime(agent, { maxRunningAgents: 1 })
  try {
    // Same session + same Idempotency-Key fired concurrently -> same run_id, 1 agent start.
    const sameKey = await Promise.all([
      fetch(`${rt.url}/v1/runs`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rt.key}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "concurrent-key-1",
        },
        body: JSON.stringify({ session_id: "sess-idem", input: [{ role: "user", content: "hi" }] }),
      }),
      fetch(`${rt.url}/v1/runs`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rt.key}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "concurrent-key-1",
        },
        body: JSON.stringify({ session_id: "sess-idem", input: [{ role: "user", content: "hi" }] }),
      }),
    ])
    assert.deepEqual(
      sameKey.map((r) => r.status),
      [200, 200],
    )
    const [b1, b2] = await Promise.all(sameKey.map((r) => r.json()))
    assert.equal(b1.run_id, b2.run_id)
    assert.equal(starts, 1)
    await followRun(rt.connection, b1.run_id, () => {})

    // Same session + different keys fired concurrently -> one 200, one 409 session_busy.
    const sameSess = await Promise.all([
      fetch(`${rt.url}/v1/runs`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rt.key}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "diff-a",
        },
        body: JSON.stringify({ session_id: "sess-busy", input: [{ role: "user", content: "a" }] }),
      }),
      fetch(`${rt.url}/v1/runs`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rt.key}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "diff-b",
        },
        body: JSON.stringify({ session_id: "sess-busy", input: [{ role: "user", content: "b" }] }),
      }),
    ])
    const busyStatuses = sameSess.map((r) => r.status).sort((a, b) => a - b)
    assert.deepEqual(busyStatuses, [200, 409])
    const okRun = await sameSess.find((r) => r.status === 200).json()
    await followRun(rt.connection, okRun.run_id, () => {})

    // Wait briefly for the first run to clear; test maxRunningAgents: 1 across two sessions.
    const twoSess = await Promise.all([
      fetch(`${rt.url}/v1/runs`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rt.key}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "cap-a",
        },
        body: JSON.stringify({ session_id: "sess-c1", input: [{ role: "user", content: "a" }] }),
      }),
      fetch(`${rt.url}/v1/runs`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${rt.key}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "cap-b",
        },
        body: JSON.stringify({ session_id: "sess-c2", input: [{ role: "user", content: "b" }] }),
      }),
    ])
    const capStatuses = twoSess.map((r) => r.status).sort((a, b) => a - b)
    assert.deepEqual(capStatuses, [200, 429])
  } finally {
    await rt.cleanup()
  }
})

test("parallel approvals and parallel clarifies are both surfaced and answered independently", async () => {
  const agent = {
    kind: "fake",
    startTurn(req, cb) {
      const done = (async () => {
        if (req.prompt === "two-approvals") {
          const [c1, c2] = await Promise.all([
            cb.requestApproval({ command: "cmd-one", choices: ["once", "deny"] }),
            cb.requestApproval({ command: "cmd-two", choices: ["once", "deny"] }),
          ])
          const out = `${c1},${c2}`
          await cb.emit({ type: "delta", text: out })
          await cb.emit({ type: "completed", output: out })
          return
        }
        const [a1, a2] = await Promise.all([
          cb.requestClarify({ question: "q-one", choices: ["A", "B"], multiSelect: false }),
          cb.requestClarify({ question: "q-two", choices: ["X", "Y"], multiSelect: false }),
        ])
        const out = `${a1}|${a2}`
        await cb.emit({ type: "delta", text: out })
        await cb.emit({ type: "completed", output: out })
      })()
      return { done, stop: async () => {} }
    },
    async shutdown() {},
  }
  const rt = await createCustomAgentRuntime(agent)
  try {
    const run1 = await postRun(
      rt.connection,
      { session_id: "sess-pa", input: [{ role: "user", content: "two-approvals" }] },
      "idem-pa",
    )
    let snap1
    for (let i = 0; i < 40; i++) {
      snap1 = await readRunState(rt.connection, run1)
      if (snap1.pending_controls.length === 2) break
      await sleep(25)
    }
    assert.equal(snap1.pending_controls.length, 2)
    // Answer out of order (second first, then first).
    const [p1, p2] = snap1.pending_controls
    const r2 = await fetch(`${rt.url}/v1/runs/${run1}/approval`, {
      method: "POST",
      headers: { Authorization: `Bearer ${rt.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        request_id: p2.prompt_id,
        execution_generation: p2.execution_generation,
        choice: "deny",
      }),
    })
    assert.equal(r2.status, 200)
    const mid = await readRunState(rt.connection, run1)
    assert.equal(mid.status, "waiting_for_approval")
    assert.equal(mid.pending_controls.length, 1)
    assert.equal(mid.pending_controls[0].prompt_id, p1.prompt_id)

    const r1 = await fetch(`${rt.url}/v1/runs/${run1}/approval`, {
      method: "POST",
      headers: { Authorization: `Bearer ${rt.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        request_id: p1.prompt_id,
        execution_generation: p1.execution_generation,
        choice: "once",
      }),
    })
    assert.equal(r1.status, 200)
    await followRun(rt.connection, run1, () => {})
    const done1 = await readRunState(rt.connection, run1)
    assert.equal(done1.status, "completed")
    assert.equal(done1.output, "once,deny")

    // Two parallel clarifies.
    const run2 = await postRun(
      rt.connection,
      { session_id: "sess-pc", input: [{ role: "user", content: "two-clarifies" }] },
      "idem-pc",
    )
    let snap2
    for (let i = 0; i < 40; i++) {
      snap2 = await readRunState(rt.connection, run2)
      if (snap2.pending_controls.length === 2) break
      await sleep(25)
    }
    assert.equal(snap2.pending_controls.length, 2)
    const [q1, q2] = snap2.pending_controls
    await fetch(`${rt.url}/v1/runs/${run2}/clarify`, {
      method: "POST",
      headers: { Authorization: `Bearer ${rt.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        request_id: q2.prompt_id,
        execution_generation: q2.execution_generation,
        answer: "Y",
      }),
    })
    await fetch(`${rt.url}/v1/runs/${run2}/clarify`, {
      method: "POST",
      headers: { Authorization: `Bearer ${rt.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        request_id: q1.prompt_id,
        execution_generation: q1.execution_generation,
        answer: "A",
      }),
    })
    await followRun(rt.connection, run2, () => {})
    const done2 = await readRunState(rt.connection, run2)
    assert.equal(done2.status, "completed")
    assert.equal(done2.output, "A|Y")
  } finally {
    await rt.cleanup()
  }
})

test("sync startTurn throw and finishTerminal write failure still release the session", async () => {
  let attempt = 0
  const agent = {
    kind: "fake",
    startTurn(_req, cb) {
      attempt += 1
      if (attempt === 1) {
        throw new Error("Claude Code executable not found")
      }
      const done = (async () => {
        await cb.emit({ type: "delta", text: "recovered" })
        await cb.emit({ type: "completed", output: "recovered" })
      })()
      return { done, stop: async () => {} }
    },
    async shutdown() {},
  }
  const rt = await createCustomAgentRuntime(agent)
  try {
    const run1 = await postRun(
      rt.connection,
      { session_id: "sess-throw", input: [{ role: "user", content: "first" }] },
      "idem-throw-1",
    )
    const state1 = await readRunState(rt.connection, run1)
    assert.equal(state1.status, "failed")
    assert.match(state1.error ?? "", /executable not found/i)

    const run2 = await postRun(
      rt.connection,
      { session_id: "sess-throw", input: [{ role: "user", content: "second" }] },
      "idem-throw-2",
    )
    await followRun(rt.connection, run2, () => {})
    assert.equal((await readRunState(rt.connection, run2)).status, "completed")
  } finally {
    await rt.cleanup()
  }

  // Now verify write failure inside finishTerminal still releases the session.
  const { RunStore } = await import("../src/runs/store.ts")
  const { RunSupervisor } = await import("../src/runs/supervisor.ts")
  const { SYSTEM_CLOCK } = await import("../src/model/runs.ts")
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-finerr-"))
  try {
    await runLink({
      home,
      url: "https://box.example",
      origins: [],
      detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.346" }],
    })
    const hostStore = await HostStore.open(home)
    const runStore = new RunStore(home, SYSTEM_CLOCK)
    let failWrites = false
    const origAppendRow = runStore.appendRow.bind(runStore)
    runStore.appendRow = async (profile, sid, row) => {
      if (failWrites && row.role === "assistant") throw new Error("disk full")
      return origAppendRow(profile, sid, row)
    }
    const sup = new RunSupervisor({
      hostStore,
      runStore,
      agents: {
        claude: {
          kind: "fake",
          startTurn(_req, cb) {
            const done = (async () => {
              await cb.emit({ type: "delta", text: "hi" })
              await cb.emit({ type: "completed", output: "hi" })
            })()
            return { done, stop: async () => {} }
          },
          async shutdown() {},
        },
      },
      clock: SYSTEM_CLOCK,
    })
    failWrites = true
    const r1 = await sup.startRun({
      profile: "default",
      sessionId: "sess-finerr",
      prompt: "first",
    })
    await until(
      () => sup.getLiveRuns("default").sessions["sess-finerr"] === undefined,
      "the failed write releases the session",
    )
    failWrites = false
    const r2 = await sup.startRun({
      profile: "default",
      sessionId: "sess-finerr",
      prompt: "second",
    })
    assert.notEqual(r1.run_id, r2.run_id)
    await until(
      async () => (await sup.getRunState("default", r2.run_id)).status === "completed",
      "the second run completes",
    )
    await sup.shutdown()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("recoverOnStartup tolerates corrupt meta.json, rebuilds partial text without duplicating pre-tool text, and skips reused PIDs", async () => {
  const { mkdir, writeFile } = await import("node:fs/promises")
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-recover-"))
  let server
  try {
    await runLink({
      home,
      url: "https://box.example",
      origins: [],
      detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.346" }],
    })
    const runsDir = path.join(home, "profiles", "default", "runs")
    // 1. Corrupt empty meta.json.
    await mkdir(path.join(runsDir, "run_corrupt"), { recursive: true, mode: 0o700 })
    await writeFile(path.join(runsDir, "run_corrupt", "meta.json"), "", { mode: 0o600 })

    // 2. Plain interrupted run with streamed deltas in events.jsonl, empty meta.output.
    await mkdir(path.join(runsDir, "run_plain"), { recursive: true, mode: 0o700 })
    await writeFile(
      path.join(runsDir, "run_plain", "meta.json"),
      JSON.stringify({
        schema: 1,
        runId: "run_plain",
        profile: "default",
        sessionId: "sess-plain",
        status: "running",
        output: "",
        startedAt: 1000,
        lastSeq: 1,
      }),
      { mode: 0o600 },
    )
    await writeFile(
      path.join(runsDir, "run_plain", "events.jsonl"),
      [
        JSON.stringify({
          event: "message.delta",
          run_id: "run_plain",
          seq: 0,
          timestamp: 1,
          delta: "Half ",
        }),
        JSON.stringify({
          event: "message.delta",
          run_id: "run_plain",
          seq: 1,
          timestamp: 2,
          delta: "reply",
        }),
      ].join("\n") + "\n",
      { mode: 0o600 },
    )

    // 3. Tool-call run with cumulative meta.output and mismatched childPidStart pointing at our own PID.
    await mkdir(path.join(runsDir, "run_tool"), { recursive: true, mode: 0o700 })
    await writeFile(
      path.join(runsDir, "run_tool", "meta.json"),
      JSON.stringify({
        schema: 1,
        runId: "run_tool",
        profile: "default",
        sessionId: "sess-tool",
        status: "waiting_for_approval",
        output: "Before tool. After tool.",
        childPid: process.pid,
        childPidStart: "mismatched-start-id",
        startedAt: 1000,
        lastSeq: 2,
      }),
      { mode: 0o600 },
    )
    await writeFile(
      path.join(runsDir, "run_tool", "events.jsonl"),
      [
        JSON.stringify({
          event: "message.delta",
          run_id: "run_tool",
          seq: 0,
          timestamp: 1,
          delta: "Before tool. ",
        }),
        JSON.stringify({
          event: "tool.started",
          run_id: "run_tool",
          seq: 1,
          timestamp: 2,
          tool: "Bash",
          tool_call_id: "t1",
        }),
        JSON.stringify({
          event: "message.delta",
          run_id: "run_tool",
          seq: 2,
          timestamp: 3,
          delta: "After tool.",
        }),
      ].join("\n") + "\n",
      { mode: 0o600 },
    )

    const store = await HostStore.open(home)
    server = await startServer({ store, port: 0, agents: { claude: new FakeAgent() } })
    const keys = (await store.readKeys()).keys

    const plainMsgs = await (
      await fetch(`http://127.0.0.1:${server.port}/api/sessions/sess-plain/messages`, {
        headers: { Authorization: `Bearer ${keys.default}` },
      })
    ).json()
    assert.equal(plainMsgs.data.at(-1).content, "Half reply")

    const toolMsgs = await (
      await fetch(`http://127.0.0.1:${server.port}/api/sessions/sess-tool/messages`, {
        headers: { Authorization: `Bearer ${keys.default}` },
      })
    ).json()
    assert.equal(toolMsgs.data.at(-1).content, "After tool.")

    const toolRun = await (
      await fetch(`http://127.0.0.1:${server.port}/v1/runs/run_tool`, {
        headers: { Authorization: `Bearer ${keys.default}` },
      })
    ).json()
    assert.equal(toolRun.output, "Before tool. After tool.")
    assert.equal(toolRun.status, "interrupted")
  } finally {
    await server?.close()
    await rm(home, { recursive: true, force: true })
  }
})

test("SSE slow-client backpressure drops stalled consumer without blocking run completion", async () => {
  const { createApp } = await import("../src/api/app.ts")
  const { RunStore } = await import("../src/runs/store.ts")
  const { RunSupervisor } = await import("../src/runs/supervisor.ts")
  const { SYSTEM_CLOCK } = await import("../src/model/runs.ts")
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-slowsse-"))
  try {
    await runLink({
      home,
      url: "https://box.example",
      origins: [],
      detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.346" }],
    })
    const hostStore = await HostStore.open(home)
    const keys = (await hostStore.readKeys()).keys
    const runStore = new RunStore(home, SYSTEM_CLOCK)
    let releaseEmit
    const emitGate = new Promise((r) => {
      releaseEmit = r
    })
    const sup = new RunSupervisor({
      hostStore,
      runStore,
      maxClientQueue: 2,
      agents: {
        claude: {
          kind: "fake",
          startTurn(_req, cb) {
            const done = (async () => {
              await emitGate
              for (let i = 0; i < 15; i++) {
                await cb.emit({ type: "delta", text: `chunk-${i} ` })
              }
              await cb.emit({ type: "completed", output: "done" })
            })()
            return { done, stop: async () => {} }
          },
          async shutdown() {},
        },
      },
      clock: SYSTEM_CLOCK,
    })
    const app = createApp({ store: hostStore, supervisor: sup })
    const { run_id: runId } = await sup.startRun({
      profile: "default",
      sessionId: "sess-slow",
      prompt: "flood",
    })
    const res = await app.fetch(
      new Request(`http://127.0.0.1/v1/runs/${runId}/events?last_seq=-1`, {
        headers: { Host: "127.0.0.1", Authorization: `Bearer ${keys.default}` },
      }),
    )
    assert.equal(res.status, 200)
    // Emit 15 frames + terminal while nobody pulls from res.body.
    releaseEmit()
    let finished
    for (let i = 0; i < 40; i++) {
      finished = await sup.getRunState("default", runId)
      if (finished.status === "completed") break
      await sleep(25)
    }
    assert.equal(finished.status, "completed")
    const received = await res.text()
    assert.ok(!received.includes("chunk-14"), "expected slow client to be dropped before chunk-14")
    await sup.shutdown()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
