import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { promisify } from "node:util"

import { followRun, postRun, readTranscript } from "../../app-next/src/chat-next/api.ts"
import { closeIn, workspaceIn } from "../../app-next/src/lib/session-work.ts"

import { ClaudeAgent } from "../src/agents/claude.ts"
import { startServer } from "../src/api/serve.ts"
import { runLink } from "../src/link/link.ts"
import { addProject } from "../src/projects/store.ts"
import { HostStore } from "../src/store/host-store.ts"
import { createFakeClaudeQuery, JOB_FOLLOW_UP } from "./fake-claude-query.ts"

const execFileAsync = promisify(execFile)

async function git(cwd, args) {
  const { stdout } = await execFileAsync("git", args, { cwd })
  return stdout.trim()
}

async function initRepoWithBareOrigin(parent, name) {
  const bare = path.join(parent, `${name}.git`)
  const dir = path.join(parent, name)
  await execFileAsync("mkdir", ["-p", bare, dir])
  await git(bare, ["init", "--bare", "-b", "main"])
  await git(dir, ["init", "-b", "main"])
  await git(dir, ["config", "user.name", "Test User"])
  await git(dir, ["config", "user.email", "test@example.com"])
  await writeFile(path.join(dir, "README.md"), `# ${name}\n`, "utf8")
  await git(dir, ["add", "README.md"])
  await git(dir, ["commit", "-m", "initial commit"])
  await git(dir, ["remote", "add", "origin", bare])
  await git(dir, ["push", "-u", "origin", "main"])
  return { repo: await realpath(dir), bare: await realpath(bare) }
}

async function createRuntime(fakeOptions) {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-t7b-home-"))
  const reposDir = await mkdtemp(path.join(os.tmpdir(), "gots-cli-t7b-repos-"))
  const linked = await runLink({
    home,
    url: "https://box.example",
    origins: [],
    detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.346" }],
  })
  const store = await HostStore.open(home)
  const fakeClaude = createFakeClaudeQuery(fakeOptions)
  const agent = new ClaudeAgent({
    queryFn: fakeClaude.queryFn,
    executablePath: "/usr/bin/claude",
    idleMs: 1000,
  })
  const server = await startServer({
    store,
    port: 0,
    agents: { claude: agent },
  })
  const url = `http://127.0.0.1:${server.port}`
  const key = linked.defaultKey
  const connection = { server: `${url}/v1`, key }
  return {
    home,
    reposDir,
    server,
    url,
    key,
    connection,
    fakeClaude,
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

async function waitForCloseDone(rt, sessionId) {
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    const res = await apiJson(rt, `/api/plugins/gots/sessions/${sessionId}/closes`)
    assert.equal(res.status, 200)
    const parsed = closeIn(res.body)
    if (parsed.state !== "closing") return { parsed, raw: res.body }
    await new Promise((r) => setTimeout(r, 25))
  }
  throw new Error(`Timed out waiting for close of ${sessionId}`)
}

test("W3: mode route validation, SDK permissionMode mapping, and plan mode write guard", async () => {
  const rt = await createRuntime()
  try {
    const { repo } = await initRepoWithBareOrigin(rt.reposDir, "modes")
    const proj = await addProject(rt.home, { paths: [repo], name: "Modes" })

    // No workspace yet -> 404.
    const missing = await apiJson(rt, "/api/plugins/gots/sessions/gots-w3/mode", {
      method: "POST",
      body: JSON.stringify({ mode: "plan" }),
    })
    assert.equal(missing.status, 404)

    const wsRes = await apiJson(rt, "/api/plugins/gots/sessions/gots-w3/workspace", {
      method: "POST",
      body: JSON.stringify({ project_id: proj.id, mode: "plan" }),
    })
    assert.equal(wsRes.status, 200)
    const ws = workspaceIn(wsRes.body, "gots-w3")
    const wtPath = wsRes.body.workspace.path
    assert.equal(ws.mode, "plan")

    // Invalid modes (including bypassPermissions) are refused with 400.
    const bad = await apiJson(rt, "/api/plugins/gots/sessions/gots-w3/mode", {
      method: "POST",
      body: JSON.stringify({ mode: "bypassPermissions" }),
    })
    assert.equal(bad.status, 400)

    // In plan mode, Write and mutating Bash are denied immediately without prompting or writing files.
    const events = []
    const planRun = await postRun(
      rt.connection,
      { session_id: "gots-w3", input: [{ role: "user", content: "plan-write-attempt" }] },
      "idem-w3-plan",
    )
    await followRun(rt.connection, planRun, (ev) => events.push(ev))
    assert.equal(rt.fakeClaude.calls[0].permissionMode, "plan")
    assert.equal(existsSync(path.join(wtPath, "blocked.txt")), false)
    assert.equal(
      events.some((e) => e.event === "approval.request"),
      false,
      "plan mode must deny writes without asking for approval",
    )
    const writeDecision = rt.fakeClaude.permissionResults.find((r) => r.toolName === "Write")
    assert.equal(writeDecision?.result?.behavior, "deny")
    const mutatingBash = rt.fakeClaude.permissionResults.find((r) => r.toolName === "Bash")
    assert.equal(mutatingBash?.result?.behavior, "deny")

    // Switch to accept_edits -> permissionMode acceptEdits.
    const acceptRes = await apiJson(rt, "/api/plugins/gots/sessions/gots-w3/mode", {
      method: "POST",
      body: JSON.stringify({ mode: "accept_edits" }),
    })
    assert.equal(acceptRes.status, 200)
    assert.equal(workspaceIn(acceptRes.body, "gots-w3").mode, "accept_edits")
    const acceptRun = await postRun(
      rt.connection,
      { session_id: "gots-w3", input: [{ role: "user", content: "Hello in accept edits" }] },
      "idem-w3-accept",
    )
    await followRun(rt.connection, acceptRun, () => {})
    assert.equal(rt.fakeClaude.calls.at(-1).permissionMode, "acceptEdits")

    // Switch to auto -> permissionMode auto (never bypassPermissions).
    const autoRes = await apiJson(rt, "/api/plugins/gots/sessions/gots-w3/mode", {
      method: "POST",
      body: JSON.stringify({ mode: "auto" }),
    })
    assert.equal(autoRes.status, 200)
    assert.equal(workspaceIn(autoRes.body, "gots-w3").mode, "auto")
    const autoRun = await postRun(
      rt.connection,
      { session_id: "gots-w3", input: [{ role: "user", content: "Hello in auto" }] },
      "idem-w3-auto",
    )
    await followRun(rt.connection, autoRun, () => {})
    assert.equal(rt.fakeClaude.calls.at(-1).permissionMode, "auto")
    assert.ok(rt.fakeClaude.calls.every((c) => c.permissionMode !== "bypassPermissions"))
  } finally {
    await rt.cleanup()
  }
})

/** A worktree chat whose first turn left a background job running, and how to use it further. */
async function chatWithJob(rt, session, mode, job = "job-text") {
  const { repo } = await initRepoWithBareOrigin(rt.reposDir, session)
  const project = await addProject(rt.home, { paths: [repo], name: session })
  await apiJson(rt, `/api/plugins/gots/sessions/${session}/workspace`, {
    method: "POST",
    body: JSON.stringify({ project_id: project.id, mode }),
  })
  let sent = 0
  const say = async (content, model) => {
    const run = await postRun(
      rt.connection,
      { session_id: session, input: [{ role: "user", content }], ...(model ? { model } : {}) },
      `idem-${session}-${sent++}`,
    )
    const events = []
    await followRun(rt.connection, run, (ev) => events.push(ev))
    return events.at(-1)
  }
  const setMode = (next) =>
    apiJson(rt, `/api/plugins/gots/sessions/${session}/mode`, {
      method: "POST",
      body: JSON.stringify({ mode: next }),
    })
  const followedUp = async () => {
    const deadline = Date.now() + 2000
    while (Date.now() < deadline) {
      const rows = await readTranscript(rt.connection, session)
      if (rows.some((row) => row.content === JOB_FOLLOW_UP)) return true
      await new Promise((r) => setTimeout(r, 20))
    }
    return false
  }
  await say(job)
  return { say, setMode, followedUp }
}

test("Background jobs: a job outlives a mode and a model change, and plan mode still guards", async () => {
  const rt = await createRuntime({ jobMs: 700 })
  try {
    const chat = await chatWithJob(rt, "gots-switch", "accept_edits")
    await chat.setMode("plan")
    assert.equal((await chat.say("plan-write-attempt")).event, "run.completed")
    assert.equal(rt.fakeClaude.calls.at(-1).permissionMode, "plan")
    assert.deepEqual(
      rt.fakeClaude.permissionResults.map((one) => one.result.behavior),
      ["deny", "deny"],
    )
    await chat.setMode("accept_edits")
    assert.equal((await chat.say("hello", "sonnet")).event, "run.completed")
    assert.equal(rt.fakeClaude.calls.at(-1).permissionMode, "acceptEdits")
    assert.equal(rt.fakeClaude.calls.at(-1).model, "sonnet")
    assert.equal(await chat.followedUp(), true, "the job was lost with the session it ran in")
    assert.equal(rt.fakeClaude.calls.length, 1)
  } finally {
    await rt.cleanup()
  }
})

test("Background jobs: a follow-up keeps to plan mode picked while the job ran", async () => {
  const rt = await createRuntime({ jobMs: 300 })
  try {
    const chat = await chatWithJob(rt, "gots-plan-late", "accept_edits", "job-tool")
    await chat.setMode("plan")
    const deadline = Date.now() + 2000
    while (rt.fakeClaude.permissionResults.length === 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 20))
    }
    // Refused at once: nobody is asked to approve an edit in plan mode.
    assert.equal(rt.fakeClaude.permissionResults[0]?.result.behavior, "deny")
    assert.equal(await chat.followedUp(), true)
  } finally {
    await rt.cleanup()
  }
})

test("Background jobs: closing the coding session ends the jobs it left running", async () => {
  const rt = await createRuntime({ jobMs: 60_000 })
  try {
    await chatWithJob(rt, "gots-close-job", "accept_edits")
    assert.equal(rt.fakeClaude.activeSessions, 1)
    const closed = await apiJson(rt, "/api/plugins/gots/sessions/gots-close-job/closes", {
      method: "POST",
      body: "{}",
    })
    assert.equal(closed.status, 202)
    await waitForCloseDone(rt, "gots-close-job")
    assert.equal(rt.fakeClaude.activeSessions, 0, "the job still runs in a folder that is gone")
    const live = await apiJson(rt, "/api/plugins/gots/runs/live")
    assert.equal(live.body.jobs["gots-close-job"], undefined)
    // The user ended it, so nothing was lost.
    const rows = await readTranscript(rt.connection, "gots-close-job")
    assert.equal(rows.filter((row) => row.display_metadata?.lost_jobs).length, 0)
  } finally {
    await rt.cleanup()
  }
})

test("Background jobs: a refused mode or model fails the turn and keeps the job", async () => {
  const rt = await createRuntime({ jobMs: 700, autoModeRefusal: "downgrade", refuseModel: "nope" })
  try {
    const chat = await chatWithJob(rt, "gots-refused", "plan")
    await chat.setMode("auto")
    const auto = await chat.say("hello")
    assert.equal(auto.event, "run.failed")
    assert.match(auto.error, /Auto mode is not available/)
    await chat.setMode("plan")
    assert.equal((await chat.say("hello", "nope")).event, "run.failed")
    // The mode Claude Code answered with was never taken on: the session is back in plan mode.
    assert.equal((await chat.say("plan-write-attempt")).event, "run.completed")
    assert.equal(rt.fakeClaude.calls.at(-1).permissionMode, "plan")
    assert.equal(rt.fakeClaude.permissionResults.at(-1).result.behavior, "deny")
    assert.equal(await chat.followedUp(), true, "the job was lost with the session it ran in")
  } finally {
    await rt.cleanup()
  }
})

test("W5: safe close removes clean worktrees, keeps dirty and unpushed ones, and never returns 404", async () => {
  const rt = await createRuntime()
  try {
    const info = await apiJson(rt, "/api/plugins/gots/info")
    assert.ok(info.body.features.includes("closes"))

    const neverClosed = await apiJson(rt, "/api/plugins/gots/sessions/never-closed/closes")
    assert.equal(neverClosed.status, 200)
    assert.equal(closeIn(neverClosed.body).state, "none")

    const { repo } = await initRepoWithBareOrigin(rt.reposDir, "closer")
    const proj = await addProject(rt.home, { paths: [repo], name: "Closer" })

    // 1. Clean worktree -> removed on close, workspace cleared.
    const cleanWs = await apiJson(rt, "/api/plugins/gots/sessions/gots-clean/workspace", {
      method: "POST",
      body: JSON.stringify({ project_id: proj.id }),
    })
    const cleanPath = cleanWs.body.workspace.path
    assert.equal(existsSync(cleanPath), true)
    const startClean = await apiJson(rt, "/api/plugins/gots/sessions/gots-clean/closes", {
      method: "POST",
      body: JSON.stringify({}),
    })
    assert.equal(startClean.status, 202)
    assert.equal(startClean.body.object, "gots.closing")
    const cleanDone = await waitForCloseDone(rt, "gots-clean")
    assert.equal(cleanDone.parsed.state, "done")
    assert.equal(cleanDone.parsed.kept, 0)
    assert.equal(cleanDone.raw.removed, true)
    assert.equal(existsSync(cleanPath), false)
    const cleanAfterWs = await apiJson(rt, "/api/plugins/gots/sessions/gots-clean/workspace")
    assert.equal(cleanAfterWs.body.workspace, null)

    // 2. Dirty worktree -> kept on close, uncommitted file stays intact.
    const dirtyWs = await apiJson(rt, "/api/plugins/gots/sessions/gots-dirty/workspace", {
      method: "POST",
      body: JSON.stringify({ project_id: proj.id }),
    })
    const dirtyPath = dirtyWs.body.workspace.path
    await writeFile(path.join(dirtyPath, "wip.txt"), "keep me\n", "utf8")
    const startDirty = await apiJson(rt, "/api/plugins/gots/sessions/gots-dirty/closes", {
      method: "POST",
      body: JSON.stringify({}),
    })
    assert.equal(startDirty.status, 202)
    const dirtyDone = await waitForCloseDone(rt, "gots-dirty")
    assert.equal(dirtyDone.parsed.state, "done")
    assert.equal(dirtyDone.parsed.kept, 1)
    assert.equal(dirtyDone.raw.removed, false)
    assert.equal(existsSync(path.join(dirtyPath, "wip.txt")), true)
    const dirtyAfterWs = await apiJson(rt, "/api/plugins/gots/sessions/gots-dirty/workspace")
    assert.ok(dirtyAfterWs.body.workspace)

    // 3. Unpushed commit -> kept on close.
    const unpushedWs = await apiJson(rt, "/api/plugins/gots/sessions/gots-unpushed/workspace", {
      method: "POST",
      body: JSON.stringify({ project_id: proj.id }),
    })
    const unpushedPath = unpushedWs.body.workspace.path
    await writeFile(path.join(unpushedPath, "committed.txt"), "ahead\n", "utf8")
    await git(unpushedPath, ["add", "committed.txt"])
    await git(unpushedPath, ["commit", "-m", "local unpushed work"])
    const startUnpushed = await apiJson(rt, "/api/plugins/gots/sessions/gots-unpushed/closes", {
      method: "POST",
      body: JSON.stringify({}),
    })
    assert.equal(startUnpushed.status, 202)
    const unpushedDone = await waitForCloseDone(rt, "gots-unpushed")
    assert.equal(unpushedDone.parsed.state, "done")
    assert.equal(unpushedDone.parsed.kept, 1)
    assert.equal(existsSync(path.join(unpushedPath, "committed.txt")), true)

    // Recent closes list contains all three finished closes.
    const recent = await apiJson(rt, "/api/plugins/gots/closes")
    assert.equal(recent.status, 200)
    assert.equal(recent.body.object, "gots.closes")
    const ids = recent.body.closes.map((c) => c.session_id)
    assert.ok(ids.includes("gots-clean"))
    assert.ok(ids.includes("gots-dirty"))
    assert.ok(ids.includes("gots-unpushed"))
  } finally {
    await rt.cleanup()
  }
})
