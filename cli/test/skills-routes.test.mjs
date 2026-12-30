import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"

import { readSkills } from "../../app-next/src/chat-next/api.ts"

import { startServer } from "../src/api/serve.ts"
import { runLink } from "../src/link/link.ts"
import { HostStore } from "../src/store/host-store.ts"

async function writeSkill(dir, name, description) {
  await mkdir(dir, { recursive: true })
  await writeFile(
    path.join(dir, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${description}\n---\n\nBody of ${name}.\n`,
  )
}

async function createRuntime() {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-skills-"))
  const claudeConfigDir = path.join(home, "claude-config")
  await writeSkill(path.join(claudeConfigDir, "skills", "tidy"), "tidy", "Tidy the tree")
  await mkdir(path.join(claudeConfigDir, "skills", "broken"), { recursive: true })
  const plugin = path.join(home, "plugin")
  await writeSkill(path.join(plugin, "skills", "review"), "review", "Review a diff")
  await mkdir(path.join(claudeConfigDir, "plugins"), { recursive: true })
  await writeFile(
    path.join(claudeConfigDir, "plugins", "installed_plugins.json"),
    JSON.stringify({
      version: 2,
      plugins: { "reviewer@m": [{ scope: "user", installPath: plugin }] },
    }),
  )
  await writeFile(
    path.join(claudeConfigDir, "settings.json"),
    JSON.stringify({ enabledPlugins: { "reviewer@m": true } }),
  )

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
  const server = await startServer({ store, port: 0, claudeConfigDir })
  const url = `http://127.0.0.1:${server.port}`
  const codexKey = (await store.readKeys()).keys.codex
  return {
    url,
    key: linked.defaultKey,
    codexKey,
    connection: { server: `${url}/v1`, key: linked.defaultKey },
    async cleanup() {
      await server.close()
      await rm(home, { recursive: true, force: true })
    },
  }
}

const get = (url, key) =>
  fetch(url, key ? { headers: { Authorization: `Bearer ${key}` } } : undefined)

test("a Claude profile advertises skill reading, a Codex profile doesn't", async () => {
  const rt = await createRuntime()
  try {
    const info = await (await get(`${rt.url}/api/plugins/gots/info`, rt.key)).json()
    assert.ok(info.features.includes("skills"))
    assert.ok(info.features.includes("skills_view"))
    assert.equal(info.features.includes("skills_write"), false)
    assert.equal(info.features.includes("skills_remove"), false)

    const codex = await (await get(`${rt.url}/api/plugins/gots/p/codex/info`, rt.codexKey)).json()
    assert.equal(codex.features.includes("skills"), false)
    const refused = await get(`${rt.url}/api/plugins/gots/p/codex/skills`, rt.codexKey)
    assert.equal(refused.status, 501)
  } finally {
    await rt.cleanup()
  }
})

test("the composer's / menu reads the skills that load, through app-next's own parser", async () => {
  const rt = await createRuntime()
  try {
    assert.deepEqual(await readSkills(rt.connection), [
      { name: "reviewer:review", description: "Review a diff" },
      { name: "tidy", description: "Tidy the tree" },
    ])

    const list = await (await get(`${rt.url}/api/plugins/gots/skills`, rt.key)).json()
    assert.equal(list.object, "list")
    const broken = list.data.find((row) => row.name === "broken")
    assert.equal(broken.loadError, "Skill 'broken' has no SKILL.md.")
    assert.equal(broken.switchable, false)
  } finally {
    await rt.cleanup()
  }
})

test("the skills sheet reads one skill's SKILL.md by its name", async () => {
  const rt = await createRuntime()
  try {
    const res = await get(
      `${rt.url}/api/plugins/gots/skills/${encodeURIComponent("reviewer:review")}`,
      rt.key,
    )
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.object, "skill")
    assert.equal(body.data.name, "reviewer:review")
    assert.equal(body.data.category, "reviewer")
    assert.equal(
      body.data.content,
      "---\nname: review\ndescription: Review a diff\n---\n\nBody of review.\n",
    )

    const missing = await get(`${rt.url}/api/plugins/gots/skills/nope`, rt.key)
    assert.equal(missing.status, 404)
    assert.equal((await missing.json()).error.message, "Skill 'nope' isn't on this bot.")

    const escape = await get(
      `${rt.url}/api/plugins/gots/skills/${encodeURIComponent("../skills/tidy")}`,
      rt.key,
    )
    assert.equal(escape.status, 404)

    assert.equal((await get(`${rt.url}/api/plugins/gots/skills`)).status, 401)
    assert.equal((await get(`${rt.url}/api/plugins/gots/skills/tidy`)).status, 401)
  } finally {
    await rt.cleanup()
  }
})
