import assert from "node:assert/strict"
import { lstat, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"

import { FakeAgent } from "../src/agents/fake.ts"
import { startServer } from "../src/api/serve.ts"
import { runLink } from "../src/link/link.ts"
import { HostStore } from "../src/store/host-store.ts"

async function createRuntime() {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-files-"))
  const claudeConfigDir = path.join(home, "claude-config")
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
  const fake = new FakeAgent()
  const server = await startServer({ store, port: 0, claudeConfigDir, agents: { claude: fake } })
  const url = `http://127.0.0.1:${server.port}`
  return {
    home,
    claudeConfigDir,
    url,
    fake,
    key: linked.defaultKey,
    codexKey: (await store.readKeys()).keys.codex,
    async cleanup() {
      await server.close()
      await rm(home, { recursive: true, force: true })
    },
  }
}

async function call(rt, route, body, key = rt.key) {
  const res = await fetch(`${rt.url}/api/plugins/gots${route}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  return { status: res.status, body: await res.json().catch(() => null) }
}

test("a Claude bot's User and Memory tiles are two CLAUDE.md files, and it has no Soul", async () => {
  const rt = await createRuntime()
  try {
    const info = await call(rt, "/info")
    assert.ok(info.body.features.includes("profile_files"))
    const codexInfo = await call(rt, "/p/codex/info", undefined, rt.codexKey)
    assert.equal(codexInfo.body.features.includes("profile_files"), false)
    assert.equal((await call(rt, "/p/codex/profile-files", undefined, rt.codexKey)).status, 501)

    // Nothing written yet: both files read as empty, and there is no soul to read.
    const empty = await call(rt, "/profile-files")
    assert.equal(empty.status, 200)
    assert.deepEqual(
      empty.body.files.map((f) => [f.id, f.text, f.modified]),
      [
        ["user", "", null],
        ["memory", "", null],
      ],
    )

    // User is Claude Code's own user CLAUDE.md; Memory is this bot's, under its profile.
    const wroteUser = await call(rt, "/profile-files", { id: "user", text: "I go by Sam." })
    assert.equal(wroteUser.status, 200)
    assert.equal(await readFile(path.join(rt.claudeConfigDir, "CLAUDE.md"), "utf8"), "I go by Sam.")
    const wroteMemory = await call(rt, "/profile-files", {
      id: "memory",
      text: "Deploys go out on Fridays.",
    })
    const memoryFile = path.join(rt.home, "profiles", "default", "CLAUDE.md")
    assert.equal(await readFile(memoryFile, "utf8"), "Deploys go out on Fridays.")
    assert.equal((await stat(memoryFile)).mode & 0o777, 0o600)
    const memoryRow = wroteMemory.body.files.find((f) => f.id === "memory")
    assert.equal(memoryRow.text, "Deploys go out on Fridays.")
    assert.ok(memoryRow.modified > 0)

    // A soul, an unknown file and an oversized one are refused, and change nothing.
    assert.equal((await call(rt, "/profile-files", { id: "soul", text: "x" })).status, 400)
    assert.equal((await call(rt, "/profile-files", { id: "../keys", text: "x" })).status, 400)
    assert.equal(
      (await call(rt, "/profile-files", { id: "user", text: "x".repeat(300 * 1024) })).status,
      400,
    )
    assert.equal(await readFile(path.join(rt.claudeConfigDir, "CLAUDE.md"), "utf8"), "I go by Sam.")

    // The bot's memory reaches every turn it runs; the user file Claude Code reads for itself.
    await fetch(`${rt.url}/v1/runs`, {
      method: "POST",
      headers: { Authorization: `Bearer ${rt.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: "gots-mem", input: [{ role: "user", content: "hi" }] }),
    })
    await new Promise((resolve) => setTimeout(resolve, 50))
    assert.match(rt.fake.lastRequest.instructions, /Deploys go out on Fridays\./)
    assert.equal(rt.fake.lastRequest.instructions.includes("I go by Sam."), false)

    // Removing a file reads as never written, and a turn then carries no memory.
    const removed = await call(rt, "/profile-files/remove", { id: "memory" })
    assert.equal(removed.status, 200)
    assert.equal(removed.body.files.find((f) => f.id === "memory").modified, null)
    await fetch(`${rt.url}/v1/runs`, {
      method: "POST",
      headers: { Authorization: `Bearer ${rt.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: "gots-mem2", input: [{ role: "user", content: "hi" }] }),
    })
    await new Promise((resolve) => setTimeout(resolve, 50))
    assert.doesNotMatch(rt.fake.lastRequest.instructions ?? "", /Your memory|Fridays/)
  } finally {
    await rt.cleanup()
  }
})

test("a user CLAUDE.md kept as a link is written through it and removing it keeps the target", async () => {
  const rt = await createRuntime()
  try {
    const dotfiles = path.join(rt.home, "dotfiles")
    await mkdir(dotfiles, { recursive: true })
    await mkdir(rt.claudeConfigDir, { recursive: true })
    await writeFile(path.join(dotfiles, "CLAUDE.md"), "old")
    await symlink(path.join(dotfiles, "CLAUDE.md"), path.join(rt.claudeConfigDir, "CLAUDE.md"))

    const read = await call(rt, "/profile-files")
    assert.equal(read.body.files[0].text, "old")
    await call(rt, "/profile-files", { id: "user", text: "new" })
    assert.equal(await readFile(path.join(dotfiles, "CLAUDE.md"), "utf8"), "new")
    assert.ok((await lstat(path.join(rt.claudeConfigDir, "CLAUDE.md"))).isSymbolicLink())

    await call(rt, "/profile-files/remove", { id: "user" })
    assert.equal(await readFile(path.join(dotfiles, "CLAUDE.md"), "utf8"), "new")
    const after = await call(rt, "/profile-files")
    assert.equal(after.body.files[0].modified, null)
  } finally {
    await rt.cleanup()
  }
})

test("a link whose target nobody wrote yet is still a link after a save", async () => {
  const rt = await createRuntime()
  try {
    // A dotfiles CLAUDE.md linked in before the dotfiles copy exists, as a fresh computer has it.
    const dotfiles = path.join(rt.home, "dotfiles")
    await mkdir(dotfiles, { recursive: true })
    await mkdir(rt.claudeConfigDir, { recursive: true })
    await symlink(path.join(dotfiles, "CLAUDE.md"), path.join(rt.claudeConfigDir, "CLAUDE.md"))

    const wrote = await call(rt, "/profile-files", { id: "user", text: "new" })
    assert.equal(wrote.status, 200)
    assert.equal(await readFile(path.join(dotfiles, "CLAUDE.md"), "utf8"), "new")
    assert.ok((await lstat(path.join(rt.claudeConfigDir, "CLAUDE.md"))).isSymbolicLink())
  } finally {
    await rt.cleanup()
  }
})
