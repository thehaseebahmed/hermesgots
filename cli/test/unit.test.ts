import assert from "node:assert/strict"
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import { resolveLinkUrl } from "../src/link/link.ts"
import {
  InvalidIdError,
  safeChildPath,
  safePathSegment,
  validateSessionId,
} from "../src/model/ids.ts"
import {
  InvalidChatsError,
  InvalidReadsError,
  mergeChats,
  mergeReads,
  type ChatDoc,
} from "../src/model/merge.ts"
import { displayNameTooLong } from "../src/model/names.ts"
import { allowedOrigins, deepLink, httpWarning, normalizeExactAddress } from "../src/model/url.ts"
import {
  acquireServiceLock,
  ensurePrivateDir,
  readProcessStartId,
  readSchemaJson,
  repairTrailingJsonl,
  StorageCorruptionError,
  writeJsonAtomic,
  WriteQueue,
} from "../src/store/fs.ts"

test("session id validation accepts safe ids and rejects traversal or invalid characters", () => {
  assert.equal(validateSessionId("gots-123_abc.def:1"), "gots-123_abc.def:1")
  assert.equal(validateSessionId("a".repeat(128)), "a".repeat(128))

  for (const bad of [
    "",
    ".",
    "..",
    "../etc/passwd",
    "a/b",
    "a\\b",
    "a\0b",
    "has space",
    "a".repeat(129),
  ]) {
    assert.throws(
      () => validateSessionId(bad),
      InvalidIdError,
      `expected reject for ${JSON.stringify(bad)}`,
    )
  }
})

test("safePathSegment and safeChildPath keep encoded ids inside baseDir", () => {
  const base = path.join(os.tmpdir(), "gots-id-check")
  const seg = safePathSegment("session:abc.1_2-3")
  assert.ok(!seg.includes("/"))
  assert.ok(!seg.includes("\\"))
  assert.ok(!seg.includes(".."))
  assert.notEqual(safePathSegment("a:b"), safePathSegment("a_b"))

  const resolved = safeChildPath(base, "session:abc")
  assert.ok(resolved.startsWith(path.resolve(base) + path.sep))
  assert.throws(() => safeChildPath(base, ".."), InvalidIdError)
  assert.throws(() => safeChildPath(base, "../secret"), InvalidIdError)
})

test("URL normalization, deep link, origins, and HTTP warning", () => {
  assert.equal(normalizeExactAddress("https://box.example/"), "https://box.example")
  assert.equal(normalizeExactAddress("http://127.0.0.1:8765/sub/"), "http://127.0.0.1:8765/sub")
  assert.equal(normalizeExactAddress("ftp://box.example"), undefined)
  assert.equal(normalizeExactAddress("https://user:pass@box.example"), undefined)
  assert.equal(normalizeExactAddress("https://box.example?x=1"), undefined)
  assert.equal(normalizeExactAddress("https://box.example#frag"), undefined)
  assert.equal(normalizeExactAddress("box.example"), undefined)

  const link = deepLink("https://box.example", "abc123")
  assert.equal(link, "gots://link?url=https%3A%2F%2Fbox.example&key=abc123")

  assert.equal(httpWarning("https://box.example"), undefined)
  assert.equal(httpWarning("http://127.0.0.1:8765"), undefined)
  assert.equal(httpWarning("http://localhost:8765"), undefined)
  assert.equal(httpWarning("http://[::1]:8765"), undefined)
  assert.ok(httpWarning("http://192.168.1.5:8765"))

  const origins = allowedOrigins(["https://custom.example/", "https://app.hermesgots.dev"])
  assert.deepEqual(origins, [
    "https://app.hermesgots.dev",
    "https://localhost",
    "tauri://localhost",
    "https://custom.example",
  ])
})

test("a bot's name is measured in characters, not in the units a string counts", () => {
  assert.equal(displayNameTooLong("a".repeat(60)), false, "the full width is a name")
  assert.equal(displayNameTooLong("a".repeat(61)), true)
  assert.equal(displayNameTooLong("😀".repeat(60)), false, "60 emoji is 60 characters, not 120")
  assert.equal(displayNameTooLong("😀".repeat(61)), true)
  assert.equal(
    displayNameTooLong(""),
    false,
    "an empty name is the route's refusal, not this rule's",
  )
})

test("mergeChats applies newest-at-wins, deletion tie-break, draft rule, and validation", () => {
  const existing: ChatDoc = {
    a: { at: 100, value: { title: "Old" } },
    b: { at: 200, value: { title: "Keep" } },
    c: { at: 300, value: { title: "Tie" } },
  }
  const merged = mergeChats(existing, {
    a: { at: 150, value: { title: "New", draftText: "unsent live text" } },
    b: { at: 150, value: { title: "Stale" } },
    c: { at: 300, deleted: true },
    d: { at: 10, value: { title: "Saved draft", draftAt: 10, draftText: "kept" } },
  })

  assert.deepEqual(merged.a, { at: 150, value: { title: "New" } })
  assert.deepEqual(merged.b, { at: 200, value: { title: "Keep" } })
  assert.deepEqual(merged.c, { at: 300, deleted: true })
  assert.deepEqual(merged.d, {
    at: 10,
    value: { title: "Saved draft", draftAt: 10, draftText: "kept" },
  })

  assert.throws(() => mergeChats({}, null), InvalidChatsError)
  assert.throws(() => mergeChats({}, { bad: { at: -1, value: {} } }), InvalidChatsError)
  assert.throws(() => mergeChats({}, { bad: { at: true, value: {} } }), InvalidChatsError)
  assert.throws(() => mergeChats({}, { bad: { at: 1, value: "nope" } }), InvalidChatsError)
  assert.throws(
    () => mergeChats({}, { big: { at: 1, value: { pad: "x".repeat(65 * 1024) } } }),
    InvalidChatsError,
  )
})

test("mergeReads only moves forward and validates positive integers", () => {
  const merged = mergeReads({ a: 200, b: 100 }, { a: 150, b: 250, c: 1 })
  assert.deepEqual(merged, { a: 200, b: 250, c: 1 })

  assert.throws(() => mergeReads({}, []), InvalidReadsError)
  assert.throws(() => mergeReads({}, { a: 0 }), InvalidReadsError)
  assert.throws(() => mergeReads({}, { a: 1.5 }), InvalidReadsError)
  assert.throws(() => mergeReads({}, { a: true }), InvalidReadsError)
})

test("storage enforces private modes, serialized atomic writes, schema checks, JSONL repair, and locking", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "gots-store-test-"))
  try {
    const dir = path.join(tmp, "private")
    await ensurePrivateDir(dir)
    const dirMode = (await stat(dir)).mode & 0o777
    assert.equal(dirMode, 0o700)

    const file = path.join(dir, "state.json")
    const queue = new WriteQueue()
    await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        queue.run(file, () => writeJsonAtomic(file, { schema: 1, value: idx })),
      ),
    )
    const fileMode = (await stat(file)).mode & 0o777
    assert.equal(fileMode, 0o600)
    const loaded = await readSchemaJson<{ schema: number; value: number }>(file, 1)
    assert.equal(loaded?.schema, 1)
    assert.equal(loaded?.value, 9)

    await assert.rejects(() => readSchemaJson(file, 2), StorageCorruptionError)
    await writeFile(file, "{bad json", { mode: 0o600 })
    await assert.rejects(() => readSchemaJson(file, 1), StorageCorruptionError)

    const jsonl = path.join(dir, "events.jsonl")
    await writeFile(jsonl, '{"seq":0}\n{"seq":1}\n{"seq":2', { mode: 0o600 })
    await repairTrailingJsonl(jsonl)
    const repaired = await readFile(jsonl, "utf8")
    assert.equal(repaired, '{"seq":0}\n{"seq":1}\n')

    await writeFile(jsonl, '{"seq":0}\n{broken}\n{"seq":2}\n', { mode: 0o600 })
    await assert.rejects(() => repairTrailingJsonl(jsonl), StorageCorruptionError)

    const lockPath = path.join(dir, "service.lock")
    const release = await acquireServiceLock(lockPath)
    await assert.rejects(() => acquireServiceLock(lockPath), /already running/i)
    await release()

    // Stale dead PID lock should be recovered cleanly.
    await writeFile(lockPath, JSON.stringify({ pid: 999_999_999, startedAt: 1 }), { mode: 0o600 })
    const release2 = await acquireServiceLock(lockPath)
    await release2()
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
})

test("resolveLinkUrl requires --url non-interactively and has no hostname fallback", async () => {
  assert.equal(
    await resolveLinkUrl({
      explicitUrl: "https://my-box.ts.net",
      assumeYes: false,
      isTTY: false,
      prompt: async () => "https://unused.example",
    }),
    "https://my-box.ts.net",
  )

  await assert.rejects(
    () =>
      resolveLinkUrl({
        assumeYes: true,
        isTTY: true,
        prompt: async () => "https://unused.example",
      }),
    /--url is required/i,
  )

  await assert.rejects(
    () =>
      resolveLinkUrl({
        assumeYes: false,
        isTTY: false,
        prompt: async () => "https://unused.example",
      }),
    /--url is required/i,
  )

  let askedPrompt = ""
  await assert.rejects(
    () =>
      resolveLinkUrl({
        assumeYes: false,
        isTTY: true,
        prompt: async (q) => {
          askedPrompt = q
          return "   "
        },
      }),
    /URL is required/i,
  )
  assert.match(askedPrompt, /127\.0\.0\.1:8765/)
  assert.match(askedPrompt, /reverse proxy|tunnel/i)

  assert.equal(
    await resolveLinkUrl({
      assumeYes: false,
      isTTY: true,
      prompt: async () => "  https://prompted.ts.net  ",
    }),
    "https://prompted.ts.net",
  )
})

test("acquireServiceLock handles concurrent contenders and PID reuse safely", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "gots-lock-test-"))
  try {
    const lockPath = path.join(tmp, "service.lock")
    // Concurrent acquire lets exactly one contender win.
    const results = await Promise.allSettled([
      acquireServiceLock(lockPath),
      acquireServiceLock(lockPath),
    ])
    const fulfilled = results.filter((r) => r.status === "fulfilled")
    const rejected = results.filter((r) => r.status === "rejected")
    assert.equal(fulfilled.length, 1)
    assert.equal(rejected.length, 1)
    await (fulfilled[0] as PromiseFulfilledResult<() => Promise<void>>).value()

    // Live PID with matching procStart blocks acquisition.
    const myStart = await readProcessStartId(process.pid)
    assert.ok(myStart, "expected procStart for current process")
    await writeFile(
      lockPath,
      JSON.stringify({ pid: process.pid, startedAt: Date.now(), procStart: myStart }),
      { mode: 0o600 },
    )
    await assert.rejects(() => acquireServiceLock(lockPath), /already running/i)

    // Live PID with mismatched procStart (PID reused after crash/reboot) is recovered.
    await writeFile(
      lockPath,
      JSON.stringify({ pid: process.pid, startedAt: Date.now(), procStart: "stale-start-id" }),
      { mode: 0o600 },
    )
    const release = await acquireServiceLock(lockPath)
    await release()
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
})
