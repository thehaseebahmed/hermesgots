import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { getEventListeners } from "node:events"
import { existsSync } from "node:fs"
import { mkdtemp, readFile, rm, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { promisify } from "node:util"

import { FakeAgent } from "../src/agents/fake.ts"
import { AccessLog } from "../src/api/access-log.ts"
import { startServer } from "../src/api/serve.ts"
import { followAccess, formatAccessEntry, readRecentAccess } from "../src/diagnostics/logs.ts"
import { runLink } from "../src/link/link.ts"
import { HostStore } from "../src/store/host-store.ts"
import { accessLogPath } from "../src/store/paths.ts"

const execFileAsync = promisify(execFile)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const entry = (n, extra = {}) => ({
  at: new Date(Date.UTC(2026, 11, 26, 9, 0, n)).toISOString(),
  method: "GET",
  path: `/v1/runs/run_${n}`,
  status: 200,
  ms: n,
  ...extra,
})

test("the service logs each request's method, path, status and time, never its key or query", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-logs-"))
  try {
    const linked = await runLink({
      home,
      url: "https://box.example",
      origins: [],
      detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.358" }],
    })
    const store = await HostStore.open(home)
    const server = await startServer({ store, port: 0, agents: { claude: new FakeAgent() } })
    const url = `http://127.0.0.1:${server.port}`
    try {
      const ok = await fetch(`${url}/api/plugins/gots/info?token=should-not-appear`, {
        headers: { Authorization: `Bearer ${linked.defaultKey}` },
      })
      assert.equal(ok.status, 200)
      const refused = await fetch(`${url}/api/plugins/gots/projects`)
      assert.equal(refused.status, 401)
    } finally {
      await server.close()
    }

    const file = accessLogPath(home)
    const text = await readFile(file, "utf8")
    assert.equal(text.includes(linked.defaultKey), false)
    assert.equal(text.includes("should-not-appear"), false)
    const entries = await readRecentAccess(file, 10)
    assert.deepEqual(
      entries.map((e) => [e.method, e.path, e.status]),
      [
        ["GET", "/api/plugins/gots/info", 200],
        ["GET", "/api/plugins/gots/projects", 401],
      ],
    )
    assert.ok(entries.every((e) => Number.isInteger(e.ms) && e.ms >= 0))
    assert.equal((await stat(file)).mode & 0o777, 0o600)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("the log rolls over to access.log.1 instead of growing without bound", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "gots-cli-logs-roll-"))
  try {
    const file = path.join(dir, "logs", "access.log")
    const log = new AccessLog(file, { maxBytes: 300 })
    for (let n = 0; n < 10; n++) log.record(entry(n))
    await log.flush()
    assert.ok((await stat(file)).size <= 300)
    assert.ok(existsSync(`${file}.1`))
    const recent = await readRecentAccess(file, 100)
    assert.equal(recent.at(-1).path, "/v1/runs/run_9")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("reading shows the last requests, and following shows only new ones, through a rotation", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "gots-cli-logs-follow-"))
  try {
    const file = path.join(dir, "access.log")
    assert.deepEqual(await readRecentAccess(file, 5), [])
    const log = new AccessLog(file, { maxBytes: 400 })
    for (let n = 0; n < 3; n++) log.record(entry(n))
    await log.flush()
    assert.deepEqual(
      (await readRecentAccess(file, 2)).map((e) => e.path),
      ["/v1/runs/run_1", "/v1/runs/run_2"],
    )

    const seen = []
    const stop = new AbortController()
    const following = followAccess(file, (e) => seen.push(e.path), {
      signal: stop.signal,
      intervalMs: 10,
    })
    await sleep(30)
    // Enough lines to roll the file over while it is followed.
    for (let n = 3; n < 9; n++) {
      log.record(entry(n))
      await log.flush()
      await sleep(25)
    }
    stop.abort()
    await following
    assert.equal(seen.includes("/v1/runs/run_2"), false)
    assert.deepEqual(
      seen,
      [3, 4, 5, 6, 7, 8].map((n) => `/v1/runs/run_${n}`),
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("the last requests still come back just after a rollover", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "gots-cli-logs-recent-"))
  try {
    const file = path.join(dir, "access.log")
    const log = new AccessLog(file, { maxBytes: 500 })
    for (let n = 0; n < 50; n++) log.record(entry(n))
    await log.flush()
    const recent = await readRecentAccess(file, 8)
    assert.deepEqual(
      recent.map((e) => e.path),
      [42, 43, 44, 45, 46, 47, 48, 49].map((n) => `/v1/runs/run_${n}`),
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("following keeps one abort listener however long it runs", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "gots-cli-logs-listeners-"))
  try {
    const stop = new AbortController()
    const following = followAccess(path.join(dir, "access.log"), () => {}, {
      signal: stop.signal,
      intervalMs: 5,
    })
    await sleep(100)
    assert.equal(getEventListeners(stop.signal, "abort").length, 1)
    stop.abort()
    await following
    assert.equal(getEventListeners(stop.signal, "abort").length, 0)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("a line reads as time, method, status, duration and path", () => {
  const line = formatAccessEntry(entry(7, { method: "POST", path: "/v1/runs", status: 429 }))
  assert.match(line, /^\d\d:\d\d:07 {2}POST {4}429 {6}7ms {2}\/v1\/runs$/)
})

test("gots logs --no-follow prints the recent requests and exits", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-logs-cmd-"))
  try {
    const log = new AccessLog(accessLogPath(home))
    log.record(entry(1))
    log.record(entry(2, { status: 404 }))
    await log.flush()
    const main = path.join(import.meta.dirname, "..", "src", "main.ts")
    const { stdout } = await execFileAsync(
      process.execPath,
      ["--experimental-strip-types", "--no-warnings", main, "logs", "--no-follow", "--lines", "1"],
      { env: { ...process.env, GOTS_HOME: home } },
    )
    const lines = stdout.trim().split("\n")
    assert.equal(lines.length, 1)
    assert.match(lines[0], /GET +404 .*\/v1\/runs\/run_2$/)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
