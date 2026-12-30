import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { promisify } from "node:util"

import { followRun, postRun } from "../../app/src/chat-next/api.ts"
import { projectsIn } from "../../app/src/lib/project-board.ts"
import { startsCode, workspaceIn } from "../../app/src/lib/session-work.ts"

import { FakeAgent } from "../src/agents/fake.ts"
import { startServer } from "../src/api/serve.ts"
import { runLink } from "../src/link/link.ts"
import { addProject, removeProject } from "../src/projects/store.ts"
import { HostStore } from "../src/store/host-store.ts"

import { WORKTREE_BRANCH_RE } from "./worktree-branch.mjs"

const execFileAsync = promisify(execFile)

async function git(cwd, args) {
  const { stdout } = await execFileAsync("git", args, { cwd })
  return stdout.trim()
}

async function initRepo(parent, name, originUrl) {
  const dir = path.join(parent, name)
  await execFileAsync("mkdir", ["-p", dir])
  await git(dir, ["init", "-b", "main"])
  await git(dir, ["config", "user.name", "Test User"])
  await git(dir, ["config", "user.email", "test@example.com"])
  await writeFile(path.join(dir, "README.md"), `# ${name}\n`, "utf8")
  await git(dir, ["add", "README.md"])
  await git(dir, ["commit", "-m", "initial commit"])
  if (originUrl) {
    await git(dir, ["remote", "add", "origin", originUrl])
  }
  return realpath(dir)
}

async function createRuntime(options = {}) {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-t7a-home-"))
  const reposDir = await mkdtemp(path.join(os.tmpdir(), "gots-cli-t7a-repos-"))
  const linked = await runLink({
    home,
    url: "https://box.example",
    origins: [],
    detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.346" }],
  })
  const store = await HostStore.open(home)
  const fake = new FakeAgent()
  const server = await startServer({
    store,
    port: 0,
    agents: { claude: fake },
    ...options,
  })
  const url = `http://127.0.0.1:${server.port}`
  const key = linked.defaultKey
  const connection = { server: `${url}/v1`, key }
  return {
    home,
    reposDir,
    store,
    server,
    url,
    key,
    connection,
    fake,
    async cleanup() {
      await server.close()
      await rm(home, { recursive: true, force: true })
      await rm(reposDir, { recursive: true, force: true })
    },
  }
}

async function apiJson(rt, route, init = {}) {
  const res = await fetch(`${rt.url}${route}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${rt.key}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers ?? {}),
    },
  })
  const body = await res.json().catch(() => null)
  return { status: res.status, body }
}

test("W1: local project lists through projectsIn, first turn creates worktree, main checkout stays untouched", async () => {
  const rt = await createRuntime()
  try {
    const repo = await initRepo(rt.reposDir, "alpha", "https://github.com/acme/alpha.git")
    const mainHead = await git(repo, ["rev-parse", "HEAD"])

    const created = await addProject(rt.home, {
      paths: [repo],
      name: "Alpha Project",
    })

    const info = await apiJson(rt, "/api/plugins/gots/info")
    assert.ok(info.body.features.includes("projects"))
    assert.ok(startsCode(info.body.features), "the app's Code offers to start a session here")

    const listRes = await apiJson(rt, "/api/plugins/gots/projects")
    assert.equal(listRes.status, 200)
    const projects = projectsIn(listRes.body)
    assert.equal(projects.length, 1)
    assert.equal(projects[0].id, created.id)
    assert.equal(projects[0].name, "Alpha Project")
    assert.equal(projects[0].status, "ready")
    assert.equal(projects[0].folders[0].git, true)
    assert.equal(projects[0].folders[0].repo, "acme/alpha")
    assert.equal(projects[0].folders[0].branch, "main")
    assert.ok(projects[0].createdAt > 1_000_000_000_000, "createdAt must be ms after projectsIn")

    const wsRes = await apiJson(rt, "/api/plugins/gots/sessions/gots-w1/workspace", {
      method: "POST",
      body: JSON.stringify({
        project_id: created.id,
        mode: "accept_edits",
      }),
    })
    assert.equal(wsRes.status, 200)
    const ws = workspaceIn(wsRes.body, "gots-w1")
    assert.ok(ws)
    assert.equal(ws.projectId, created.id)
    assert.match(ws.branch, WORKTREE_BRANCH_RE)
    assert.equal(ws.mode, "accept_edits")
    assert.equal(ws.repos.length, 1)
    assert.equal(ws.repos[0].name, "acme/alpha")

    // Start a turn — agent must run inside the created worktree.
    const runId = await postRun(
      rt.connection,
      { session_id: "gots-w1", input: [{ role: "user", content: "Inspect README" }] },
      "idem-w1",
    )
    await followRun(rt.connection, runId, () => {})

    assert.ok(
      rt.fake.lastRequest.cwd.startsWith(path.join(rt.home, "worktrees") + path.sep),
      `expected cwd under worktrees/, got ${rt.fake.lastRequest.cwd}`,
    )
    assert.equal(rt.fake.lastRequest.mode, "accept_edits")
    assert.ok(rt.fake.lastRequest.instructions.startsWith("# You are Gots!"))
    assert.ok(
      rt.fake.lastRequest.instructions.includes(`(branch ${ws.branch})`),
      "the session facts name the worktree branch",
    )
    const filesDir = path.join(rt.home, "profiles", "default", "files", "gots-w1")
    assert.ok(
      rt.fake.lastRequest.instructions.includes(filesDir),
      "the session facts name its files folder",
    )
    assert.equal((await stat(filesDir)).isDirectory(), true)
    assert.equal(await git(rt.fake.lastRequest.cwd, ["branch", "--show-current"]), ws.branch)

    // Main checkout HEAD and status remain untouched.
    assert.equal(await git(repo, ["rev-parse", "HEAD"]), mainHead)
    assert.equal(await git(repo, ["branch", "--show-current"]), "main")
    assert.equal(await git(repo, ["status", "--porcelain"]), "")
  } finally {
    await rt.cleanup()
  }
})

test("W2: two-repo project creates two worktrees and supports repos subset filter", async () => {
  const rt = await createRuntime()
  try {
    const repoA = await initRepo(rt.reposDir, "repo-a", "https://github.com/acme/repo-a.git")
    const repoB = await initRepo(rt.reposDir, "repo-b", "https://github.com/acme/repo-b.git")
    const proj = await addProject(rt.home, {
      paths: [repoA, repoB],
      name: "Dual Repo",
    })

    const wsRes = await apiJson(rt, "/api/plugins/gots/sessions/gots-w2-both/workspace", {
      method: "POST",
      body: JSON.stringify({ project_id: proj.id, mode: "plan" }),
    })
    assert.equal(wsRes.status, 200)
    const ws = workspaceIn(wsRes.body, "gots-w2-both")
    assert.equal(ws.repos.length, 2)

    const runId = await postRun(
      rt.connection,
      { session_id: "gots-w2-both", input: [{ role: "user", content: "Check both" }] },
      "idem-w2",
    )
    await followRun(rt.connection, runId, () => {})
    assert.ok(rt.fake.lastRequest.cwd.endsWith(path.sep + "repo-a"))
    assert.equal(rt.fake.lastRequest.additionalDirectories?.length, 1)
    assert.ok(rt.fake.lastRequest.additionalDirectories[0].endsWith(path.sep + "repo-b"))

    // Subset filter: only repo-a
    const subRes = await apiJson(rt, "/api/plugins/gots/sessions/gots-w2-sub/workspace", {
      method: "POST",
      body: JSON.stringify({
        project_id: proj.id,
        repos: [repoA],
      }),
    })
    assert.equal(subRes.status, 200)
    const subWs = workspaceIn(subRes.body, "gots-w2-sub")
    assert.equal(subWs.repos.length, 1)
    assert.equal(subWs.repos[0].name, "acme/repo-a")
  } finally {
    await rt.cleanup()
  }
})

test("W4: archived project, removed project, and missing folder refuse with 409 without deleting files", async () => {
  const rt = await createRuntime()
  try {
    const repo = await initRepo(rt.reposDir, "gamma", "https://github.com/acme/gamma.git")
    const proj = await addProject(rt.home, {
      paths: [repo],
      name: "Gamma",
    })

    // Create a workspace before archiving/removing.
    const wsOk = await apiJson(rt, "/api/plugins/gots/sessions/gots-w4/workspace", {
      method: "POST",
      body: JSON.stringify({ project_id: proj.id }),
    })
    assert.equal(wsOk.status, 200)

    // Archive refuses new workspace creation with 409.
    const archiveRes = await apiJson(rt, `/api/plugins/gots/projects/${proj.id}`, {
      method: "POST",
      body: JSON.stringify({ archived: true }),
    })
    assert.equal(archiveRes.status, 200)
    const archivedWs = await apiJson(rt, "/api/plugins/gots/sessions/gots-w4-new/workspace", {
      method: "POST",
      body: JSON.stringify({ project_id: proj.id }),
    })
    assert.equal(archivedWs.status, 409)

    // Unarchive, then remove project — repo folder stays on disk, workspace & runs return 409.
    await apiJson(rt, `/api/plugins/gots/projects/${proj.id}`, {
      method: "POST",
      body: JSON.stringify({ archived: false }),
    })
    await removeProject(rt.home, proj.id)
    assert.equal(await git(repo, ["branch", "--show-current"]), "main")

    const afterRemoveWs = await apiJson(rt, "/api/plugins/gots/sessions/gots-w4-gone/workspace", {
      method: "POST",
      body: JSON.stringify({ project_id: proj.id }),
    })
    assert.equal(afterRemoveWs.status, 409)

    const runRes = await fetch(`${rt.url}/v1/runs`, {
      method: "POST",
      headers: { Authorization: `Bearer ${rt.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        session_id: "gots-w4",
        input: [{ role: "user", content: "Should refuse" }],
      }),
    })
    assert.equal(runRes.status, 409)

    // Missing repo folder on disk returns 409.
    const tempRepo = await initRepo(rt.reposDir, "ephemeral")
    const proj2 = await addProject(rt.home, {
      paths: [tempRepo],
      name: "Ephemeral",
    })
    await rm(tempRepo, { recursive: true, force: true })
    const missingWs = await apiJson(rt, "/api/plugins/gots/sessions/gots-w4-missing/workspace", {
      method: "POST",
      body: JSON.stringify({ project_id: proj2.id }),
    })
    assert.equal(missingWs.status, 409)
  } finally {
    await rt.cleanup()
  }
})

test("W6: a taken branch name gets a numeric suffix without resetting existing branch", async () => {
  const rt = await createRuntime({ branchName: () => "lucky-puffin-3780" })
  try {
    const repo = await initRepo(rt.reposDir, "delta")
    const origSha = await git(repo, ["rev-parse", "HEAD"])
    const base = "lucky-puffin-3780"
    await git(repo, ["branch", `gots/${base}`, origSha])
    const proj = await addProject(rt.home, { paths: [repo], name: "Delta" })

    const wsRes = await apiJson(rt, "/api/plugins/gots/sessions/gots-w6/workspace", {
      method: "POST",
      body: JSON.stringify({ project_id: proj.id }),
    })
    assert.equal(wsRes.status, 200)
    assert.equal(wsRes.body.workspace.branch, `gots/${base}-2`)
    assert.equal(wsRes.body.workspace.path.split(path.sep).slice(-2)[0], `${base}-2`)
    assert.equal(await git(repo, ["rev-parse", `gots/${base}`]), origSha)
  } finally {
    await rt.cleanup()
  }
})

test("project rename/description/pin, GIT_* stripping, and unknown workspace returns 200 null", async () => {
  const rt = await createRuntime()
  const prevGitDir = process.env.GIT_DIR
  try {
    const unknown = await apiJson(rt, "/api/plugins/gots/sessions/never-seen/workspace")
    assert.equal(unknown.status, 200)
    assert.equal(unknown.body.workspace, null)

    const repo = await initRepo(rt.reposDir, "epsilon")
    const proj = await addProject(rt.home, { paths: [repo], name: "Old Name" })

    const patchRes = await apiJson(rt, `/api/plugins/gots/projects/${proj.id}`, {
      method: "POST",
      body: JSON.stringify({ name: "New Name", description: "Updated desc", pinned: true }),
    })
    assert.equal(patchRes.status, 200)

    // Poison GIT_DIR only after the test repo fixture exists.
    process.env.GIT_DIR = "/nonexistent-git-dir"

    const projects = projectsIn((await apiJson(rt, "/api/plugins/gots/projects")).body)
    assert.equal(projects[0].name, "New Name")
    assert.equal(projects[0].description, "Updated desc")
    assert.ok(typeof projects[0].pinnedAt === "number" && projects[0].pinnedAt > 1_000_000_000_000)

    // Worktree creation still succeeds despite poisoned GIT_DIR env.
    const wsRes = await apiJson(rt, "/api/plugins/gots/sessions/gots-env-ok/workspace", {
      method: "POST",
      body: JSON.stringify({ project_id: proj.id }),
    })
    assert.equal(wsRes.status, 200)
    assert.match(workspaceIn(wsRes.body, "gots-env-ok").branch, WORKTREE_BRANCH_RE)
  } finally {
    if (prevGitDir === undefined) delete process.env.GIT_DIR
    else process.env.GIT_DIR = prevGitDir
    await rt.cleanup()
  }
})
