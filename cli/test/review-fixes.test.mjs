import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { promisify } from "node:util"

import { isReadOnlyShellCommand } from "../src/agents/claude.ts"
import { startServer } from "../src/api/serve.ts"
import { runLink } from "../src/link/link.ts"
import { SYSTEM_CLOCK } from "../src/model/runs.ts"
import { addProject, ProjectStore } from "../src/projects/store.ts"
import { RunStore } from "../src/runs/store.ts"
import { RunSupervisor } from "../src/runs/supervisor.ts"
import { withFileLock } from "../src/store/fs.ts"
import { HostStore } from "../src/store/host-store.ts"
import { legacyProjectsPath } from "../src/store/paths.ts"

import { WORKTREE_BRANCH_RE } from "./worktree-branch.mjs"

const execFileAsync = promisify(execFile)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function git(cwd, args) {
  const { stdout } = await execFileAsync("git", args, { cwd })
  return stdout.trim()
}

async function initRepo(parent, name, { commit = true } = {}) {
  const dir = path.join(parent, name)
  await mkdir(dir, { recursive: true })
  await git(dir, ["init", "-b", "main"])
  await git(dir, ["config", "user.name", "Test User"])
  await git(dir, ["config", "user.email", "test@example.com"])
  if (commit) {
    await writeFile(path.join(dir, "README.md"), `# ${name}\n`, "utf8")
    await git(dir, ["add", "README.md"])
    await git(dir, ["commit", "-m", "initial commit"])
  }
  return realpath(dir)
}

/** A clone of a bare origin, so pushes and fetches stay on this machine. */
async function initClonedRepo(parent, name) {
  const seed = await initRepo(parent, `${name}-seed`)
  const bare = path.join(parent, `${name}.git`)
  await git(parent, ["clone", "--bare", seed, bare])
  await git(parent, ["clone", bare, name])
  const dir = await realpath(path.join(parent, name))
  await git(dir, ["config", "user.name", "Test User"])
  await git(dir, ["config", "user.email", "test@example.com"])
  return { dir, bare, seed }
}

/** An agent whose turns run `script(request, callbacks)`, or finish at once. */
function scriptedAgent(script) {
  return {
    kind: "fake",
    requests: [],
    startTurn(request, callbacks) {
      this.requests.push(request)
      let release
      const stopped = new Promise((resolve) => {
        release = resolve
      })
      const done = (async () => {
        await callbacks.emit({ type: "session_id", sessionId: `s-${request.sessionId}` })
        const output = script ? await script(request, callbacks, stopped) : "ok"
        if (callbacks.isStopping()) {
          await callbacks.emit({ type: "cancelled", output: "" })
          return
        }
        await callbacks.emit({ type: "completed", output: output ?? "ok" })
      })()
      return {
        done,
        async stop() {
          release()
        },
      }
    },
    async shutdown() {},
  }
}

async function createRuntime(agent) {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-fixes-home-"))
  const reposDir = await mkdtemp(path.join(os.tmpdir(), "gots-cli-fixes-repos-"))
  const linked = await runLink({
    home,
    url: "https://box.example",
    origins: [],
    detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.358" }],
  })
  const store = await HostStore.open(home)
  const server = await startServer({ store, port: 0, agents: { claude: agent } })
  const url = `http://127.0.0.1:${server.port}`
  return {
    home,
    reposDir,
    url,
    key: linked.defaultKey,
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
    },
  })
  return { status: res.status, body: await res.json().catch(() => null) }
}

const post = (rt, route, body) => apiJson(rt, route, { method: "POST", body: JSON.stringify(body) })

async function startRun(rt, sessionId, content) {
  const res = await post(rt, "/v1/runs", {
    session_id: sessionId,
    input: [{ role: "user", content }],
  })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  return res.body.run_id
}

async function waitFor(predicate, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = await predicate()
    if (value) return value
    if (Date.now() > deadline) throw new Error("timed out waiting")
    await sleep(20)
  }
}

const runStatus = async (rt, runId) => (await apiJson(rt, `/v1/runs/${runId}`)).body?.status

test("an unknown mode is refused and a missing one starts on auto", async () => {
  const rt = await createRuntime(scriptedAgent())
  try {
    const repo = await initRepo(rt.reposDir, "modes")
    const proj = await addProject(rt.home, { paths: [repo], name: "Modes" })
    const bad = await post(rt, "/api/plugins/gots/sessions/gots-mode-bad/workspace", {
      project_id: proj.id,
      mode: "default",
    })
    assert.equal(bad.status, 400)
    assert.equal(bad.body.error?.code ?? bad.body.code, "invalid_request")
    assert.equal(await git(repo, ["branch", "--list", "gots/*"]), "")

    const ok = await post(rt, "/api/plugins/gots/sessions/gots-mode-ok/workspace", {
      project_id: proj.id,
    })
    assert.equal(ok.status, 200)
    assert.equal(ok.body.workspace.mode, "auto")
  } finally {
    await rt.cleanup()
  }
})

test("a new worktree starts from the remote's latest commit after a fetch", async () => {
  const rt = await createRuntime(scriptedAgent())
  try {
    const { dir, bare } = await initClonedRepo(rt.reposDir, "fresh")
    // Someone else pushes to origin; the local main stays a commit behind.
    const other = path.join(rt.reposDir, "other")
    await git(rt.reposDir, ["clone", bare, other])
    await git(other, ["config", "user.name", "Other"])
    await git(other, ["config", "user.email", "other@example.com"])
    await writeFile(path.join(other, "NEW.md"), "new\n", "utf8")
    await git(other, ["add", "NEW.md"])
    await git(other, ["commit", "-m", "newer work"])
    await git(other, ["push", "origin", "main"])
    const remoteTip = await git(other, ["rev-parse", "HEAD"])
    assert.notEqual(await git(dir, ["rev-parse", "HEAD"]), remoteTip)

    const proj = await addProject(rt.home, { paths: [dir], name: "Fresh" })
    const res = await post(rt, "/api/plugins/gots/sessions/gots-fresh/workspace", {
      project_id: proj.id,
    })
    assert.equal(res.status, 200)
    assert.equal(await git(res.body.workspace.path, ["rev-parse", "HEAD"]), remoteTip)
    // The session branch tracks nothing, so closing compares it with its base.
    await assert.rejects(git(res.body.workspace.path, ["rev-parse", "--abbrev-ref", "@{u}"]))
  } finally {
    await rt.cleanup()
  }
})

test("a multi-repo workspace that fails part way leaves nothing behind and says why", async () => {
  const rt = await createRuntime(scriptedAgent())
  try {
    const good = await initRepo(rt.reposDir, "good")
    const empty = await initRepo(rt.reposDir, "empty", { commit: false })
    const proj = await addProject(rt.home, { paths: [good, empty], name: "Multi" })
    const res = await post(rt, "/api/plugins/gots/sessions/gots-multi/workspace", {
      project_id: proj.id,
    })
    assert.equal(res.status, 409)
    const message = res.body.error?.message ?? res.body.message ?? JSON.stringify(res.body)
    assert.match(message, /empty/)
    assert.doesNotMatch(message, /Command failed|worktree add/)
    assert.equal(await git(good, ["branch", "--list", "gots/*"]), "")
    assert.equal((await git(good, ["worktree", "list"])).split("\n").length, 1)
  } finally {
    await rt.cleanup()
  }
})

test("two workspace requests for one session at once get the same workspace", async () => {
  const rt = await createRuntime(scriptedAgent())
  try {
    const repo = await initRepo(rt.reposDir, "race")
    const proj = await addProject(rt.home, { paths: [repo], name: "Race" })
    const route = "/api/plugins/gots/sessions/gots-race/workspace"
    const [a, b] = await Promise.all([
      post(rt, route, { project_id: proj.id }),
      post(rt, route, { project_id: proj.id }),
    ])
    assert.equal(a.status, 200)
    assert.equal(b.status, 200)
    assert.equal(a.body.workspace.path, b.body.workspace.path)
    const branch = a.body.workspace.branch
    assert.match(branch, WORKTREE_BRANCH_RE)
    assert.equal(
      await git(repo, ["branch", "--list", "--format=%(refname:short)", "gots/*"]),
      branch,
    )
  } finally {
    await rt.cleanup()
  }
})

test("POST /projects adds local folders and refuses repository names", async () => {
  const rt = await createRuntime(scriptedAgent())
  try {
    const repo = await initRepo(rt.reposDir, "made")
    const created = await post(rt, "/api/plugins/gots/projects", {
      name: "Made here",
      repos: [repo],
    })
    assert.equal(created.status, 201)
    assert.equal(created.body.name, "Made here")
    assert.equal(created.body.folders[0].path, repo)
    const listed = await apiJson(rt, "/api/plugins/gots/projects")
    assert.ok(listed.body.projects.some((p) => p.id === created.body.id))

    const refused = await post(rt, "/api/plugins/gots/projects", {
      name: "Clone me",
      repos: ["acme/widgets"],
    })
    assert.equal(refused.status, 400)
  } finally {
    await rt.cleanup()
  }
})

test("projects are one list every profile reads, gathered from older per-profile copies", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-fixes-shared-"))
  const repos = await mkdtemp(path.join(os.tmpdir(), "gots-cli-fixes-shared-repos-"))
  try {
    const repo = await initRepo(repos, "shared")
    const legacy = {
      schema: 1,
      projects: [
        {
          id: "proj_legacy",
          slug: "legacy",
          name: "Legacy",
          description: null,
          created_at: 1,
          archived: false,
          pinned_at: null,
          folders: [{ path: repo, label: "shared", is_primary: true }],
        },
      ],
    }
    await mkdir(path.dirname(legacyProjectsPath(home, "default")), { recursive: true })
    await writeFile(legacyProjectsPath(home, "default"), JSON.stringify(legacy), "utf8")
    const ps = new ProjectStore(home, SYSTEM_CLOCK)
    // A profile linked later sees the project too.
    const later = await ps.listProjects("linked-later")
    assert.deepEqual(
      later.projects.map((p) => p.id),
      ["proj_legacy"],
    )
    const added = await addProject(home, { paths: [repo], name: "Legacy" })
    assert.equal(added.slug, "legacy-2")
    const all = await ps.listProjects("default")
    assert.deepEqual(all.projects.map((p) => p.id).sort(), [added.id, "proj_legacy"].sort())
  } finally {
    await rm(home, { recursive: true, force: true })
    await rm(repos, { recursive: true, force: true })
  }
})

test("the project lock serializes writers and breaks a lock its owner left behind", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "gots-cli-fixes-lock-"))
  try {
    const lock = path.join(dir, "projects.lock")
    const order = []
    await Promise.all(
      [1, 2, 3].map((n) =>
        withFileLock(lock, async () => {
          order.push(`start ${n}`)
          await sleep(15)
          order.push(`end ${n}`)
        }),
      ),
    )
    for (let i = 0; i < order.length; i += 2) {
      assert.equal(order[i].replace("start", "end"), order[i + 1])
    }
    assert.equal(existsSync(lock), false)

    // A lock held by a process that no longer exists is taken over.
    await writeFile(lock, "999999999:deadbeef", "utf8")
    let ran = false
    await withFileLock(lock, async () => {
      ran = true
    })
    assert.equal(ran, true)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("closing a session waits for its running turn, and a partial close keeps the kept work reachable", async () => {
  const agent = scriptedAgent(async (request, _callbacks, stopped) => {
    if (request.prompt === "hold") await stopped
    return "done"
  })
  const rt = await createRuntime(agent)
  try {
    const a = await initClonedRepo(rt.reposDir, "keepme")
    const b = await initClonedRepo(rt.reposDir, "dropme")
    const proj = await addProject(rt.home, { paths: [a.dir, b.dir], name: "Pair" })
    const ws = await post(rt, "/api/plugins/gots/sessions/gots-pair/workspace", {
      project_id: proj.id,
    })
    assert.equal(ws.status, 200)
    const [keptRepo, droppedRepo] = ws.body.workspace.repos

    const runId = await startRun(rt, "gots-pair", "hold")
    const busy = await post(rt, "/api/plugins/gots/sessions/gots-pair/closes", {})
    assert.equal(busy.status, 409)
    assert.equal(existsSync(keptRepo.path), true)
    await post(rt, `/v1/runs/${runId}/stop`, {})
    await waitFor(async () => (await runStatus(rt, runId)) !== "running")

    // One repository has work to keep; the other is clean.
    await writeFile(path.join(keptRepo.path, "draft.txt"), "keep me\n", "utf8")
    const closing = await post(rt, "/api/plugins/gots/sessions/gots-pair/closes", {})
    assert.equal(closing.status, 202)
    const done = await waitFor(async () => {
      const row = await apiJson(rt, "/api/plugins/gots/sessions/gots-pair/closes")
      return row.body.state === "done" ? row.body : null
    })
    assert.equal(done.removed, false)
    assert.equal(existsSync(droppedRepo.path), false)
    // The clean repository's branch is gone too: its base already has everything on it.
    assert.equal(await git(b.dir, ["branch", "--list", droppedRepo.branch]), "")

    const after = await apiJson(rt, "/api/plugins/gots/sessions/gots-pair/workspace")
    assert.deepEqual(
      after.body.workspace.repos.map((r) => r.path),
      [keptRepo.path],
    )
    assert.equal(after.body.blocked, null)
    const next = await startRun(rt, "gots-pair", "carry on")
    await waitFor(async () => (await runStatus(rt, next)) === "completed")
    assert.equal(agent.requests.at(-1).cwd, keptRepo.path)
  } finally {
    await rt.cleanup()
  }
})

test("an ignored file such as .env keeps a worktree, an ignored folder does not", async () => {
  const rt = await createRuntime(scriptedAgent())
  try {
    const { dir } = await initClonedRepo(rt.reposDir, "ignored")
    await writeFile(path.join(dir, ".gitignore"), ".env\nnode_modules/\n", "utf8")
    await git(dir, ["add", ".gitignore"])
    await git(dir, ["commit", "-m", "ignore files"])
    await git(dir, ["push", "origin", "main"])
    const proj = await addProject(rt.home, { paths: [dir], name: "Ignored" })

    const open = async (sid) =>
      (await post(rt, `/api/plugins/gots/sessions/${sid}/workspace`, { project_id: proj.id })).body
        .workspace
    const close = async (sid) => {
      await post(rt, `/api/plugins/gots/sessions/${sid}/closes`, {})
      return waitFor(async () => {
        const row = await apiJson(rt, `/api/plugins/gots/sessions/${sid}/closes`)
        return row.body.state === "done" ? row.body : null
      })
    }

    const withEnv = await open("gots-env")
    await writeFile(path.join(withEnv.path, ".env"), "SECRET=1\n", "utf8")
    const kept = await close("gots-env")
    assert.equal(kept.removed, false)
    assert.match(kept.kept[0].reason, /\.env/)
    assert.equal(existsSync(path.join(withEnv.path, ".env")), true)

    const withDeps = await open("gots-deps")
    await mkdir(path.join(withDeps.path, "node_modules", "pkg"), { recursive: true })
    await writeFile(path.join(withDeps.path, "node_modules", "pkg", "index.js"), "1\n", "utf8")
    const removed = await close("gots-deps")
    assert.equal(removed.removed, true)
  } finally {
    await rt.cleanup()
  }
})

test("a plan from plan mode is filed in the worktree and waits for the user after the turn", async () => {
  const agent = scriptedAgent(async (request, callbacks) => {
    if (request.mode === "plan") {
      const filed = await callbacks.savePlan?.("## Plan\n\n1. Do the thing")
      return `Filed ${filed}`
    }
    return "working"
  })
  const rt = await createRuntime(agent)
  try {
    const repo = await initRepo(rt.reposDir, "planner")
    const proj = await addProject(rt.home, { paths: [repo], name: "Planner" })
    const ws = await post(rt, "/api/plugins/gots/sessions/gots-plan/workspace", {
      project_id: proj.id,
      mode: "plan",
    })
    const runId = await startRun(rt, "gots-plan", "make a plan")
    await waitFor(async () => (await runStatus(rt, runId)) === "completed")
    // The base prompt and the session's facts reach the agent; the body's Hermes hints do not.
    assert.ok(agent.requests[0].instructions.startsWith("# You are Gots!"))
    assert.ok(agent.requests[0].instructions.includes("## Plan mode"))
    assert.match(agent.requests[0].instructions, /ExitPlanMode/)
    assert.ok(agent.requests[0].instructions.includes(`(branch ${ws.body.workspace.branch})`))
    assert.equal(agent.requests[0].prompt, "make a plan")

    // The run reads as completed a moment before its last writes, the waiting plan among them.
    const after = await waitFor(async () => {
      const body = (await apiJson(rt, "/api/plugins/gots/sessions/gots-plan/workspace")).body
      return body.workspace.plan_pending ? body : null
    })
    assert.equal(after.workspace.plan_pending, true)
    const slug = ws.body.workspace.branch.split("/")[1]
    assert.match(after.workspace.plan_file, new RegExp(`^plans/${slug}-\\d{8}-\\d{6}\\.md$`))
    const planText = await readFile(
      path.join(ws.body.workspace.path, after.workspace.plan_file),
      "utf8",
    )
    assert.match(planText, /1\. Do the thing/)
    // The plans folder stays out of git.
    assert.equal(await git(ws.body.workspace.path, ["status", "--porcelain"]), "")

    // Starting on the plan switches the mode, which clears the waiting plan.
    const started = await post(rt, "/api/plugins/gots/sessions/gots-plan/mode", { mode: "auto" })
    assert.equal(started.body.workspace.plan_pending, false)
    const next = await startRun(rt, "gots-plan", "Go ahead with the plan")
    await waitFor(async () => (await runStatus(rt, next)) === "completed")
    assert.equal(agent.requests.at(-1).mode, "auto")
  } finally {
    await rt.cleanup()
  }
})

test("plan mode's shell check refuses commands that write, delete or run other programs", () => {
  for (const command of [
    "git status",
    "git log --oneline -5",
    "git branch",
    "git branch -a",
    "git branch --list 'gots/*'",
    "git tag -l v1*",
    "git diff HEAD~1",
    "find . -name '*.ts'",
    "rg TODO src",
  ]) {
    assert.equal(isReadOnlyShellCommand(command), true, command)
  }
  for (const command of [
    "git branch -D main",
    "git branch feature",
    "git tag -d v1",
    "git tag v2",
    "git tag -a v3 -m note",
    "git diff --output=patch.txt",
    "git log --output=log.txt",
    "git diff --ext-diff",
    "git grep -Ovim TODO",
    "git grep --open-files-in-pager=vim TODO",
    "find . -fprint out.txt",
    "find . -ok rm {} ;",
    "find . -execdir rm {} +",
    "rg --pre ./script TODO",
    "rg --pre=./script TODO",
  ]) {
    assert.equal(isReadOnlyShellCommand(command), false, command)
  }
})

async function supervisorWith(agent) {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-fixes-sup-"))
  await runLink({
    home,
    url: "https://box.example",
    origins: [],
    detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.358" }],
  })
  const hostStore = await HostStore.open(home)
  const supervisor = new RunSupervisor({
    hostStore,
    runStore: new RunStore(home, SYSTEM_CLOCK),
    agents: { claude: agent },
    clock: SYSTEM_CLOCK,
  })
  return {
    supervisor,
    async cleanup() {
      await supervisor.shutdown()
      await rm(home, { recursive: true, force: true })
    },
  }
}

test("each waiting approval times out on its own, and a question times out too", async () => {
  const answers = {}
  const agent = scriptedAgent(async (request, callbacks) => {
    if (request.prompt === "question") {
      answers.question = await callbacks.requestClarify({
        question: "Which branch?",
        choices: [],
        multiSelect: false,
      })
      return "asked"
    }
    const first = callbacks
      .requestApproval({ command: "first", choices: ["once", "deny"] })
      .then((choice) => (answers.first = choice))
    await sleep(400)
    const second = callbacks
      .requestApproval({ command: "second", choices: ["once", "deny"] })
      .then((choice) => (answers.second = choice))
    await Promise.all([first, second])
    return "approved"
  })
  const { supervisor, cleanup } = await supervisorWith(agent)
  try {
    const { run_id } = await supervisor.startRun({
      profile: "default",
      sessionId: "gots-two-approvals",
      prompt: "two approvals",
      promptTimeoutMs: 600,
    })
    // The first is denied once its timeout passes and its note is written, which a busy machine
    // can take a while over, so wait for that rather than a fixed time. The second was asked 400ms
    // after it and still has that long to run.
    await waitFor(() => answers.first === "deny")
    const state = await supervisor.getRunState("default", run_id)
    assert.equal(state.pending_controls.length, 1)
    assert.equal(state.pending_controls[0].command, "second")
    await supervisor.answerApproval("default", run_id, {
      request_id: state.pending_controls[0].prompt_id,
      execution_generation: state.pending_controls[0].execution_generation,
      choice: "once",
    })
    const outcome = await supervisor.waitForRun("default", run_id)
    assert.equal(answers.second, "once")
    assert.equal(outcome.status, "completed")
    assert.equal(outcome.approvalTimedOut, true)

    const asked = await supervisor.startRun({
      profile: "default",
      sessionId: "gots-question",
      prompt: "question",
      promptTimeoutMs: 80,
    })
    const askedOutcome = await supervisor.waitForRun("default", asked.run_id)
    assert.equal(answers.question, null)
    assert.equal(askedOutcome.approvalTimedOut, true)
  } finally {
    await cleanup()
  }
})
