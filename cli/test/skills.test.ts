import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"
import {
  claudeConfigDir,
  listSkills,
  MAX_SKILL_BYTES,
  readFrontmatter,
  SkillError,
  viewSkill,
} from "../src/skills/catalog.ts"

async function tempDir(prefix: string): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), prefix))
}

async function writeSkill(dir: string, text: string): Promise<void> {
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, "SKILL.md"), text)
}

const skillMd = (name: string, description: string, body = "Do the thing.") =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\n${body}\n`

/** A Claude config with two of the user's own skills and one enabled, one disabled plugin. */
async function configWithPlugins(): Promise<{ config: string; cleanup(): Promise<void> }> {
  const root = await tempDir("gots-skills-")
  const config = path.join(root, "claude")
  await writeSkill(
    path.join(config, "skills", "release-notes"),
    skillMd("release-notes", "Write notes"),
  )
  await writeSkill(path.join(config, "skills", "tidy"), skillMd("tidy", "Tidy the tree"))

  const reviewer = path.join(root, "plugins", "reviewer")
  await mkdir(path.join(reviewer, ".claude-plugin"), { recursive: true })
  await writeFile(
    path.join(reviewer, ".claude-plugin", "plugin.json"),
    JSON.stringify({ name: "reviewer", skills: ["./extra", "../../escape"] }),
  )
  await writeSkill(path.join(reviewer, "skills", "review"), skillMd("review", "Review a diff"))
  await writeSkill(path.join(reviewer, "extra", "lint"), skillMd("lint", "Lint a diff"))
  await writeSkill(path.join(root, "escape", "outside"), skillMd("outside", "Must not list"))

  const off = path.join(root, "plugins", "off")
  await writeSkill(path.join(off, "skills", "hidden"), skillMd("hidden", "Plugin is off"))

  const scoped = path.join(root, "plugins", "scoped")
  await writeSkill(path.join(scoped, "skills", "local"), skillMd("local", "Project scope only"))

  await mkdir(path.join(config, "plugins"), { recursive: true })
  await writeFile(
    path.join(config, "plugins", "installed_plugins.json"),
    JSON.stringify({
      version: 2,
      plugins: {
        "reviewer@market": [{ scope: "user", installPath: reviewer }],
        "off@market": [{ scope: "user", installPath: off }],
        "scoped@market": [{ scope: "project", installPath: scoped, projectPath: "/work" }],
      },
    }),
  )
  await writeFile(
    path.join(config, "settings.json"),
    JSON.stringify({
      enabledPlugins: { "reviewer@market": true, "off@market": false, "scoped@market": true },
    }),
  )
  return { config, cleanup: () => rm(root, { recursive: true, force: true }) }
}

test("claudeConfigDir prefers CLAUDE_CONFIG_DIR, else ~/.claude", () => {
  assert.equal(claudeConfigDir({}, "/home/me"), path.join("/home/me", ".claude"))
  assert.equal(claudeConfigDir({ CLAUDE_CONFIG_DIR: "  " }, "/home/me"), "/home/me/.claude")
  assert.equal(claudeConfigDir({ CLAUDE_CONFIG_DIR: "/etc/claude" }, "/home/me"), "/etc/claude")
})

test("readFrontmatter reads plain, quoted and block scalars", () => {
  assert.deepEqual(readFrontmatter(skillMd("a", "Plain words # not a comment?")), {
    name: "a",
    description: "Plain words",
  })
  assert.deepEqual(readFrontmatter("---\nname: \"b\"\ndescription: 'It''s quoted'\n---\n"), {
    name: "b",
    description: "It's quoted",
  })
  assert.deepEqual(
    readFrontmatter("---\nname: c\ndescription: >\n  Folded onto\n  one line.\nother: x\n---\n"),
    { name: "c", description: "Folded onto one line." },
  )
  assert.deepEqual(readFrontmatter("---\ndescription: |\n  Line one\n  Line two\n---\nbody"), {
    description: "Line one\nLine two",
  })
  assert.deepEqual(readFrontmatter("# No frontmatter\nname: nope\n"), {})
  assert.deepEqual(readFrontmatter("---\nname: unterminated\n"), {})
})

test("listSkills answers the user's own skills and enabled user-scope plugins' skills", async () => {
  const { config, cleanup } = await configWithPlugins()
  try {
    const rows = await listSkills(config)
    assert.deepEqual(
      rows.map((row) => row.name),
      ["release-notes", "reviewer:lint", "reviewer:review", "tidy"],
    )
    const review = rows.find((row) => row.name === "reviewer:review")
    assert.deepEqual(review, {
      name: "reviewer:review",
      description: "Review a diff",
      category: "reviewer",
      origin: "plugin",
      enabled: true,
      loadError: null,
      switchable: false,
    })
    const tidy = rows.find((row) => row.name === "tidy")
    assert.equal(tidy?.category, null)
    assert.equal(tidy?.origin, "yours")
  } finally {
    await cleanup()
  }
})

test("listSkills answers nothing for a missing config, and accepts the older plugin shape", async () => {
  const root = await tempDir("gots-skills-")
  try {
    assert.deepEqual(await listSkills(path.join(root, "nowhere")), [])
    const plugin = path.join(root, "p")
    await writeSkill(path.join(plugin, "skills", "one"), skillMd("one", "First"))
    await mkdir(path.join(root, "plugins"), { recursive: true })
    await writeFile(
      path.join(root, "plugins", "installed_plugins.json"),
      JSON.stringify({ version: 1, plugins: { "p@m": { installPath: plugin } } }),
    )
    await writeFile(
      path.join(root, "settings.json"),
      JSON.stringify({ enabledPlugins: { "p@m": true } }),
    )
    assert.deepEqual(
      (await listSkills(root)).map((row) => row.name),
      ["p:one"],
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a skill that can't be read stays in the list and says why", async () => {
  const root = await tempDir("gots-skills-")
  try {
    await mkdir(path.join(root, "skills", "empty"), { recursive: true })
    await writeSkill(path.join(root, "skills", "huge"), "x".repeat(MAX_SKILL_BYTES + 1))
    await writeSkill(path.join(root, "skills", "renamed"), skillMd("Not A Valid Name", "Bad name"))
    await mkdir(path.join(root, "skills", ".hidden"), { recursive: true })
    const rows = await listSkills(root)
    assert.deepEqual(
      rows.map((row) => [row.name, row.loadError]),
      [
        ["empty", "Skill 'empty' has no SKILL.md."],
        ["huge", "Skill 'huge' is too large to open here."],
        ["renamed", null],
      ],
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a linked skill folder is followed, and a frontmatter name names the skill", async () => {
  const root = await tempDir("gots-skills-")
  try {
    const elsewhere = path.join(root, "shared", "folder-name")
    await writeSkill(elsewhere, skillMd("linked-skill", "Lives elsewhere"))
    await mkdir(path.join(root, "claude", "skills"), { recursive: true })
    await symlink(elsewhere, path.join(root, "claude", "skills", "link"))
    const rows = await listSkills(path.join(root, "claude"))
    assert.deepEqual(
      rows.map((row) => row.name),
      ["linked-skill"],
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("viewSkill answers the row with its SKILL.md, found only by its listed name", async () => {
  const { config, cleanup } = await configWithPlugins()
  try {
    const sheet = await viewSkill(config, "reviewer:review")
    assert.equal(sheet.name, "reviewer:review")
    assert.equal(sheet.description, "Review a diff")
    assert.equal(sheet.content, skillMd("review", "Review a diff"))

    for (const name of ["nope", "../skills/tidy", "reviewer:hidden", "outside"]) {
      await assert.rejects(viewSkill(config, name), (err: unknown) => {
        assert.ok(err instanceof SkillError)
        assert.equal(err.status, 404)
        assert.equal(err.message, `Skill '${name}' isn't on this bot.`)
        return true
      })
    }
  } finally {
    await cleanup()
  }
})

test("viewSkill refuses a skill whose SKILL.md can't be read, in the row's words", async () => {
  const root = await tempDir("gots-skills-")
  try {
    await mkdir(path.join(root, "skills", "empty"), { recursive: true })
    await writeSkill(path.join(root, "skills", "huge"), "x".repeat(MAX_SKILL_BYTES + 1))
    await assert.rejects(viewSkill(root, "empty"), {
      status: 404,
      message: "Skill 'empty' has no SKILL.md.",
    })
    await assert.rejects(viewSkill(root, "huge"), {
      status: 413,
      message: "Skill 'huge' is too large to open here.",
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
