import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"

import { cardsOf } from "../../app/src/chat-next/agents.ts"
import { editDiffOf } from "../../app/src/chat-next/steps.ts"
import { describeCall } from "../../app/src/lib/tool-calls.ts"
import { kindOf } from "../../app/src/lib/tools.ts"
import {
  followRun,
  postRun,
  readAgents,
  readLiveRun,
  readRun,
  readRunState,
  readTranscript,
  respond,
  stopRun,
} from "../../app/src/chat-next/api.ts"
import { foldTurns } from "../../app/src/chat-next/fold.ts"
import { promptFrom } from "../../app/src/lib/run-prompt.ts"

import { ClaudeAgent, mapPermissionMode } from "../src/agents/claude.ts"
import { startServer } from "../src/api/serve.ts"
import { runLink } from "../src/link/link.ts"
import { HostStore } from "../src/store/host-store.ts"
import { registerAgentConformanceTests } from "./conformance.mjs"
import {
  createFakeClaudeQuery,
  JOB_FOLLOW_UP,
  JOB_STARTED,
  THREE_QUESTIONS,
} from "./fake-claude-query.ts"

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitForPrompt(connection, runId, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const prompt = await readRun(connection, runId)
    if (prompt) return prompt
    await sleep(20)
  }
  throw new Error(`Timed out waiting for prompt on run ${runId}`)
}

async function createClaudeRuntime(extra = {}) {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-claude-"))
  const linked = await runLink({
    home,
    url: "https://box.example",
    origins: [],
    detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.346" }],
  })
  const store = await HostStore.open(home)
  const fake = createFakeClaudeQuery(extra.fakeOptions)
  const agent = new ClaudeAgent({
    queryFn: fake.queryFn,
    executablePath: "/usr/bin/claude",
    idleMs: extra.idleMs,
    maxLineBytes: extra.maxLineBytes,
    defaultMode: extra.defaultMode,
  })
  const server = await startServer({
    store,
    port: 0,
    agents: { claude: agent },
  })
  const url = `http://127.0.0.1:${server.port}`
  const connection = { server: `${url}/v1`, key: linked.defaultKey }
  const rt = {
    home,
    store,
    server,
    url,
    key: linked.defaultKey,
    connection,
    fake,
    agent,
    /** The service stops and starts again over the same home, with a new Claude Code. */
    async restart() {
      await rt.server.close()
      rt.fake = createFakeClaudeQuery(extra.fakeOptions)
      rt.server = await startServer({
        store: await HostStore.open(home),
        port: 0,
        agents: { claude: new ClaudeAgent({ queryFn: rt.fake.queryFn }) },
      })
      rt.url = `http://127.0.0.1:${rt.server.port}`
      rt.connection = { server: `${rt.url}/v1`, key: linked.defaultKey }
    },
    async cleanup() {
      await rt.server.close()
      await rm(home, { recursive: true, force: true })
    },
  }
  return rt
}

registerAgentConformanceTests("claude", () => createClaudeRuntime())

test("C5 (claude): once, session (rewriting localSettings), deny, and no-suggestions approval", async () => {
  const rt = await createClaudeRuntime()
  try {
    // 1) Approve once
    const runOnce = await postRun(
      rt.connection,
      { session_id: "gots-c5-once", input: [{ role: "user", content: "approve-bash" }] },
      "idem-c5-once",
    )
    const promptOnce = await waitForPrompt(rt.connection, runOnce)
    assert.equal(promptOnce.kind, "approval")
    assert.deepEqual(promptOnce.choices, ["once", "session", "deny"])
    assert.equal(promptOnce.choices.includes("always"), false)
    await respond(rt.connection, promptOnce, "once")
    const eventsOnce = []
    await followRun(rt.connection, runOnce, (ev) => eventsOnce.push(ev))
    assert.equal(eventsOnce.at(-1).event, "run.completed")
    assert.equal(rt.fake.permissionResults[0].result.behavior, "allow")
    assert.equal(rt.fake.permissionResults[0].result.updatedPermissions, undefined)

    // 2) Approve for session — localSettings suggestions MUST be rewritten to session
    const runSession = await postRun(
      rt.connection,
      { session_id: "gots-c5-session", input: [{ role: "user", content: "approve-bash" }] },
      "idem-c5-session",
    )
    const promptSession = await waitForPrompt(rt.connection, runSession)
    assert.deepEqual(promptSession.choices, ["once", "session", "deny"])
    await respond(rt.connection, promptSession, "session")
    const eventsSession = []
    await followRun(rt.connection, runSession, (ev) => eventsSession.push(ev))
    assert.equal(eventsSession.at(-1).event, "run.completed")
    const sessResult = rt.fake.permissionResults[1].result
    assert.equal(sessResult.behavior, "allow")
    assert.ok(
      Array.isArray(sessResult.updatedPermissions) && sessResult.updatedPermissions.length === 2,
    )
    for (const perm of sessResult.updatedPermissions) {
      assert.equal(
        perm.destination,
        "session",
        `expected session destination, got ${perm.destination}`,
      )
    }

    // 3) Deny
    const runDeny = await postRun(
      rt.connection,
      { session_id: "gots-c5-deny", input: [{ role: "user", content: "approve-bash" }] },
      "idem-c5-deny",
    )
    const promptDeny = await waitForPrompt(rt.connection, runDeny)
    await respond(rt.connection, promptDeny, "deny")
    const eventsDeny = []
    await followRun(rt.connection, runDeny, (ev) => eventsDeny.push(ev))
    assert.equal(eventsDeny.at(-1).event, "run.completed")
    assert.equal(rt.fake.permissionResults[2].result.behavior, "deny")

    // 4) Tool without suggestions offers only once and deny
    const runNoSug = await postRun(
      rt.connection,
      { session_id: "gots-c5-nosug", input: [{ role: "user", content: "approve-no-suggestions" }] },
      "idem-c5-nosug",
    )
    const promptNoSug = await waitForPrompt(rt.connection, runNoSug)
    assert.deepEqual(promptNoSug.choices, ["once", "deny"])
    await respond(rt.connection, promptNoSug, "once")
    await followRun(rt.connection, runNoSug, () => {})
  } finally {
    await rt.cleanup()
  }
})

test("C6 (claude): 3-question AskUserQuestion asked sequentially, supports skip and multi-select", async () => {
  const rt = await createClaudeRuntime()
  try {
    const sessionId = "gots-c6"
    const runId = await postRun(
      rt.connection,
      { session_id: sessionId, input: [{ role: "user", content: "ask-three" }] },
      "idem-c6",
    )

    // Q1: verify runs/live count: 3 and promptFrom shape
    const q1 = await waitForPrompt(rt.connection, runId)
    assert.equal(q1.kind, "question")
    assert.equal(q1.question, THREE_QUESTIONS[0].question)
    assert.deepEqual(q1.choices, ["Red", "Blue"])
    assert.equal(q1.multiSelect, false)

    const live = await (
      await fetch(`${rt.url}/api/plugins/gots/runs/live`, {
        headers: { Authorization: `Bearer ${rt.key}` },
      })
    ).json()
    assert.deepEqual(live.waiting[sessionId], { kind: "question", count: 3 })

    // Verify raw promptFrom matches directly too
    const state1 = await readRunState(rt.connection, runId)
    const parsed1 = promptFrom(state1.clarify, runId)
    assert.equal(parsed1?.question, THREE_QUESTIONS[0].question)

    await respond(rt.connection, q1, "Red")

    // Q2: skip using empty string (the app's respond sends SKIPPED = "\u0000skipped")
    const deadline2 = Date.now() + 5000
    let q2
    while (Date.now() < deadline2) {
      const candidate = await readRun(rt.connection, runId)
      if (candidate?.promptId && candidate.promptId !== q1.promptId) {
        q2 = candidate
        break
      }
      await sleep(20)
    }
    assert.ok(q2, "timed out waiting for Q2")
    assert.equal(q2.question, THREE_QUESTIONS[1].question)
    await respond(rt.connection, q2, "")

    // Q3: multi-select answered as JSON array string
    const deadline3 = Date.now() + 5000
    let q3
    while (Date.now() < deadline3) {
      const candidate = await readRun(rt.connection, runId)
      if (candidate?.promptId && candidate.promptId !== q2.promptId) {
        q3 = candidate
        break
      }
      await sleep(20)
    }
    assert.ok(q3, "timed out waiting for Q3")
    assert.equal(q3.question, THREE_QUESTIONS[2].question)
    assert.equal(q3.multiSelect, true)
    await respond(rt.connection, q3, JSON.stringify(["Fast", "Small"]))

    const events = []
    await followRun(rt.connection, runId, (ev) => events.push(ev))
    assert.equal(events.at(-1).event, "run.completed")

    // canUseTool resolved exactly once with updatedInput.answers keyed by exact question text
    assert.equal(rt.fake.permissionResults.length, 1)
    const result = rt.fake.permissionResults[0].result
    assert.equal(result.behavior, "allow")
    assert.deepEqual(result.updatedInput.answers, {
      [THREE_QUESTIONS[0].question]: "Red",
      [THREE_QUESTIONS[2].question]: "Fast, Small",
    })
    assert.equal(THREE_QUESTIONS[1].question in result.updatedInput.answers, false)

    // Transcript contains ONE clarify tool call with Hermes { responses, outcome } result
    const turns = foldTurns(await readTranscript(rt.connection, sessionId))
    assert.equal(turns.length, 1)
    const toolCalls = turns[0].parts.filter((p) => p.kind === "tools").flatMap((p) => p.calls)
    assert.equal(toolCalls.length, 1, `expected single clarify tool call, got ${toolCalls.length}`)
    assert.equal(toolCalls[0].name, "clarify")
    const parsedResult = JSON.parse(toolCalls[0].result)
    assert.equal(parsedResult.outcome, "submitted")
    assert.equal(parsedResult.responses.length, 3)
    assert.equal(parsedResult.responses[0].status, "answered")
    assert.equal(parsedResult.responses[0].user_response, "Red")
    assert.equal(parsedResult.responses[1].status, "skipped")
    assert.equal(parsedResult.responses[1].user_response, null)
    assert.equal(parsedResult.responses[2].status, "answered")
    assert.deepEqual(parsedResult.responses[2].user_response, ["Fast", "Small"])
  } finally {
    await rt.cleanup()
  }
})

test("C7 (claude): stale generation, wrong request_id, and duplicate answer return 409", async () => {
  const rt = await createClaudeRuntime()
  try {
    const runId = await postRun(
      rt.connection,
      { session_id: "gots-c7", input: [{ role: "user", content: "approve-hold" }] },
      "idem-c7",
    )
    const prompt = await waitForPrompt(rt.connection, runId)

    const staleGen = await fetch(`${rt.url}/v1/runs/${runId}/approval`, {
      method: "POST",
      headers: { Authorization: `Bearer ${rt.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        request_id: prompt.promptId,
        execution_generation: prompt.generation + 99,
        choice: "once",
      }),
    })
    assert.equal(staleGen.status, 409)

    const wrongId = await fetch(`${rt.url}/v1/runs/${runId}/approval`, {
      method: "POST",
      headers: { Authorization: `Bearer ${rt.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        request_id: "wrong-id",
        execution_generation: prompt.generation,
        choice: "once",
      }),
    })
    assert.equal(wrongId.status, 409)

    const valid = await fetch(`${rt.url}/v1/runs/${runId}/approval`, {
      method: "POST",
      headers: { Authorization: `Bearer ${rt.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        request_id: prompt.promptId,
        execution_generation: prompt.generation,
        choice: "once",
      }),
    })
    assert.equal(valid.status, 200)

    const duplicate = await fetch(`${rt.url}/v1/runs/${runId}/approval`, {
      method: "POST",
      headers: { Authorization: `Bearer ${rt.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        request_id: prompt.promptId,
        execution_generation: prompt.generation,
        choice: "deny",
      }),
    })
    assert.equal(duplicate.status, 409)

    await followRun(rt.connection, runId, () => {})
    assert.equal(rt.fake.permissionResults.length, 1)
    assert.equal(rt.fake.permissionResults[0].result.behavior, "allow")
  } finally {
    await rt.cleanup()
  }
})

test("C10 (claude): missing binary, signed-out, crash, malformed, and oversized fail cleanly and unlock session", async () => {
  const cases = [
    ["err-enoent", /not found|install/i],
    ["err-signed-out", /sign in|log in|login/i],
    ["err-crash", /exited|crash/i],
    ["err-malformed", /unexpected|malformed/i],
    ["err-oversized", /size|exceeded|large/i],
  ]

  for (const [promptText, pattern] of cases) {
    const rt = await createClaudeRuntime({
      maxLineBytes: 512,
      fakeOptions: { oversizedBytes: 1024 },
    })
    try {
      const sessionId = `gots-c10-${promptText}`
      const runId = await postRun(
        rt.connection,
        { session_id: sessionId, input: [{ role: "user", content: promptText }] },
        `idem-${promptText}`,
      )
      const events = []
      await followRun(rt.connection, runId, (ev) => events.push(ev))
      const terminal = events.at(-1)
      assert.equal(terminal.event, "run.failed", `${promptText} expected run.failed`)
      assert.match(String(terminal.error ?? ""), pattern, `${promptText}: ${terminal.error}`)

      const turns = foldTurns(await readTranscript(rt.connection, sessionId))
      assert.equal(turns.length, 1)
      assert.equal(turns[0].done, true)
      assert.ok(turns[0].failed, `${promptText} expected failed_turn row`)

      // Session must be unlocked so a subsequent normal turn succeeds.
      const runNext = await postRun(
        rt.connection,
        { session_id: sessionId, input: [{ role: "user", content: "Recover after error." }] },
        `idem-${promptText}-ok`,
      )
      const eventsNext = []
      await followRun(rt.connection, runNext, (ev) => eventsNext.push(ev))
      assert.equal(eventsNext.at(-1).event, "run.completed")
    } finally {
      await rt.cleanup()
    }
  }
})

test("Task 1 regressions: tool preview, summed cache tokens, suppressed [ede_diagnostic], mode mapping, and warm pool", async () => {
  // Mode mapping never emits bypassPermissions or manual.
  assert.equal(mapPermissionMode("default"), "default")
  assert.equal(mapPermissionMode("plan"), "plan")
  assert.equal(mapPermissionMode("accept_edits"), "acceptEdits")
  assert.equal(mapPermissionMode("auto"), "auto")

  const rt = await createClaudeRuntime({ idleMs: 1000 })
  try {
    // 1) Real tool preview (not "{}") + summed input tokens + warm session reuse
    const sessionId = "gots-reg-1"
    const run1 = await postRun(
      rt.connection,
      { session_id: sessionId, input: [{ role: "user", content: "Remember ORBIT-742." }] },
      "idem-reg-1",
    )
    const events1 = []
    await followRun(rt.connection, run1, (ev) => events1.push(ev))
    const toolStarted = events1.find((e) => e.event === "tool.started")
    assert.equal(toolStarted.preview, "echo ok")
    assert.equal(events1.at(-1).usage.input_tokens, 4 + 12437 + 30120)
    assert.equal(events1.at(-1).usage.output_tokens, 19)

    // 2) Rapid second turn reuses warm query channel (calls.length stays 1)
    const run2 = await postRun(
      rt.connection,
      { session_id: sessionId, input: [{ role: "user", content: "What exact codeword?" }] },
      "idem-reg-2",
    )
    const events2 = []
    await followRun(rt.connection, run2, (ev) => events2.push(ev))
    assert.equal(events2.at(-1).output, "ORBIT-742")
    assert.equal(rt.fake.calls.length, 1)

    // 3) Wait past idleMs; third turn spawns a new query with resume set and still recalls ORBIT-742
    await sleep(1200)
    const run3 = await postRun(
      rt.connection,
      { session_id: sessionId, input: [{ role: "user", content: "What exact codeword again?" }] },
      "idem-reg-3",
    )
    const events3 = []
    await followRun(rt.connection, run3, (ev) => events3.push(ev))
    assert.equal(events3.at(-1).output, "ORBIT-742")
    assert.equal(rt.fake.calls.length, 2)
    assert.ok(rt.fake.calls[1].resume, "expected cold turn after idleMs to pass resume")

    // 4) Stop suppresses [ede_diagnostic] and emits run.cancelled with no error
    const runStop = await postRun(
      rt.connection,
      { session_id: "gots-reg-stop", input: [{ role: "user", content: "wait-interrupt" }] },
      "idem-reg-stop",
    )
    await sleep(40)
    await stopRun(rt.connection, runStop)
    const stopEvents = []
    await followRun(rt.connection, runStop, (ev) => stopEvents.push(ev))
    const stopEnd = stopEvents.at(-1)
    assert.equal(stopEnd.event, "run.cancelled")
    assert.equal(stopEnd.error, undefined)
  } finally {
    await rt.cleanup()
  }

  // 5) Account refusing auto mode fails clearly instead of silently switching to default
  const rtAuto = await createClaudeRuntime({
    defaultMode: "auto",
    fakeOptions: { autoModeRefusal: "downgrade" },
  })
  try {
    const runAuto = await postRun(
      rtAuto.connection,
      { session_id: "gots-reg-auto", input: [{ role: "user", content: "hi" }] },
      "idem-reg-auto",
    )
    const eventsAuto = []
    await followRun(rtAuto.connection, runAuto, (ev) => eventsAuto.push(ev))
    const endAuto = eventsAuto.at(-1)
    assert.equal(endAuto.event, "run.failed")
    assert.match(String(endAuto.error ?? ""), /auto mode/i)
  } finally {
    await rtAuto.cleanup()
  }
})

test("PR #551 review fixes: is_error success result, parallel approvals, message_start dedup, child_pid, sync query throw, and oversized tool_result", async () => {
  // 1) SDKResultSuccess with is_error: true carrying message in result (no errors array).
  const rt1 = await createClaudeRuntime()
  try {
    const runId = await postRun(
      rt1.connection,
      { session_id: "gots-551-err", input: [{ role: "user", content: "err-signed-out-success" }] },
      "idem-551-err",
    )
    const events = []
    await followRun(rt1.connection, runId, (ev) => events.push(ev))
    assert.equal(events.at(-1).event, "run.failed")
    assert.match(String(events.at(-1).error ?? ""), /not signed in/i)
  } finally {
    await rt1.cleanup()
  }

  // 2) Parallel tool approvals both appear in pending_controls and complete when both answered.
  const rt2 = await createClaudeRuntime()
  try {
    const runId = await postRun(
      rt2.connection,
      { session_id: "gots-551-pa", input: [{ role: "user", content: "two-approvals" }] },
      "idem-551-pa",
    )
    let snap
    for (let i = 0; i < 40; i++) {
      snap = await readRunState(rt2.connection, runId)
      if (snap.pending_controls.length === 2) break
      await sleep(25)
    }
    assert.equal(snap.pending_controls.length, 2)
    for (const ctrl of snap.pending_controls) {
      const res = await fetch(`${rt2.url}/v1/runs/${runId}/approval`, {
        method: "POST",
        headers: { Authorization: `Bearer ${rt2.key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          request_id: ctrl.prompt_id,
          execution_generation: ctrl.execution_generation,
          choice: "once",
        }),
      })
      assert.equal(res.status, 200)
    }
    const events = []
    await followRun(rt2.connection, runId, (ev) => events.push(ev))
    assert.equal(events.at(-1).event, "run.completed")
    assert.equal(events.at(-1).output, "allow,allow")
  } finally {
    await rt2.cleanup()
  }

  // 3) Duplicate-text dedup uses stream_event message_start.message.id without api_message_id.
  const rt3 = await createClaudeRuntime()
  try {
    const runId = await postRun(
      rt3.connection,
      {
        session_id: "gots-551-dedup",
        input: [{ role: "user", content: "stream-message-start-dedup" }],
      },
      "idem-551-dedup",
    )
    const events = []
    await followRun(rt3.connection, runId, (ev) => events.push(ev))
    assert.equal(events.at(-1).event, "run.completed")
    assert.equal(events.at(-1).output, "Hello")
  } finally {
    await rt3.cleanup()
  }

  // 4) Oversized tool_result enforces maxLineBytes and does not persist the oversized row.
  const rt4 = await createClaudeRuntime({
    maxLineBytes: 512,
    fakeOptions: { oversizedBytes: 1024 },
  })
  try {
    const runId = await postRun(
      rt4.connection,
      {
        session_id: "gots-551-toolbig",
        input: [{ role: "user", content: "err-oversized-tool-result" }],
      },
      "idem-551-toolbig",
    )
    const events = []
    await followRun(rt4.connection, runId, (ev) => events.push(ev))
    assert.equal(events.at(-1).event, "run.failed")
    assert.match(String(events.at(-1).error ?? ""), /maximum allowed size/i)
    const rows = await readTranscript(rt4.connection, "gots-551-toolbig")
    assert.ok(!rows.some((r) => r.role === "tool" && String(r.content).length >= 1024))
  } finally {
    await rt4.cleanup()
  }

  // 5) spawnClaudeCodeProcess emits real child_pid so RunMeta records childPid & childPidStart.
  const rt5 = await createClaudeRuntime()
  try {
    const runId = await postRun(
      rt5.connection,
      { session_id: "gots-551-pid", input: [{ role: "user", content: "spawn-child" }] },
      "idem-551-pid",
    )
    let sawPid = false
    const { readFile } = await import("node:fs/promises")
    for (let i = 0; i < 30; i++) {
      try {
        const meta = JSON.parse(
          await readFile(
            path.join(rt5.home, "profiles", "default", "runs", runId, "meta.json"),
            "utf8",
          ),
        )
        if (meta.childPid && meta.childPidStart) {
          sawPid = true
          break
        }
      } catch {
        // Retry until meta exists.
      }
      await sleep(15)
    }
    await followRun(rt5.connection, runId, () => {})
    assert.equal(sawPid, true, "expected ClaudeAgent to emit child_pid and record childPidStart")
  } finally {
    await rt5.cleanup()
  }

  // 6) Sync query() throw is returned via handle.done as classified failed event, not thrown.
  const { ClaudeAgent } = await import("../src/agents/claude.ts")
  const throwingAgent = new ClaudeAgent({
    queryFn: () => {
      throw new Error("Claude Code executable not found")
    },
  })
  const emitted = []
  const handle = throwingAgent.startTurn(
    { profile: "default", sessionId: "s-sync", runId: "r-sync", cwd: os.tmpdir(), prompt: "hi" },
    {
      emit: async (ev) => {
        emitted.push(ev)
      },
      requestApproval: async () => "deny",
      requestClarify: async () => null,
      isStopping: () => false,
    },
  )
  await handle.done
  assert.equal(emitted.at(-1)?.type, "failed")
  assert.match(String(emitted.at(-1)?.error ?? ""), /executable not found/i)
})

test("Claude Code tools map to the app's Hermes rows", async () => {
  const rt = await createClaudeRuntime()
  try {
    const sessionId = "gots-tool-vocabulary"
    const runId = await postRun(
      rt.connection,
      { session_id: sessionId, input: [{ role: "user", content: "tool-vocabulary" }] },
      "idem-tool-vocabulary",
    )
    const events = []
    await followRun(rt.connection, runId, (ev) => events.push(ev))
    assert.equal(events.at(-1).event, "run.completed")

    const rows = await readTranscript(rt.connection, sessionId)
    const calls = rows.flatMap((row) => row.tool_calls ?? [])
    const names = calls.map((call) => call.function.name)
    assert.deepEqual(names, [
      "terminal",
      "terminal",
      "read_file",
      "write_file",
      "patch",
      "search_files",
      "search_files",
      "web_search",
      "web_extract",
      "skill_view",
      "cronjob_manage",
      "cronjob_manage",
      "cronjob_manage",
    ])

    const args = calls.map((call) => JSON.parse(call.function.arguments))
    assert.equal(args[2].path, "/repo/a.ts")
    assert.equal(args[2].file_path, undefined)
    assert.equal(args[3].path, "/repo/b.ts")
    assert.equal(args[3].content, "b\n")
    assert.equal(args[4].path, "/repo/c.ts")
    assert.equal(args[4].old_string, "a")
    assert.equal(args[4].new_string, "b")
    assert.equal(args[5].pattern, "needle")
    assert.equal(args[6].pattern, "**/*.ts")
    assert.deepEqual(args[8].urls, ["https://example.com"])
    assert.equal(args[9].name, "code-review")
    assert.deepEqual(
      args.slice(10).map((entry) => entry.action),
      ["create", "remove", "list"],
    )

    const described = calls.map((call, i) => describeCall(call.function.name, args[i]))
    assert.deepEqual(
      described.map((call) => call.label),
      [
        "echo hi",
        "Get-ChildItem",
        "/repo/a.ts",
        "/repo/b.ts",
        "/repo/c.ts",
        "needle",
        "**/*.ts",
        "gots app",
        "https://example.com",
        "code-review",
        "create",
        "remove",
        "list",
      ],
    )
    assert.deepEqual(
      described.map((call) => kindOf({ tool: call.name, label: call.label }).id),
      [
        "ran",
        "ran",
        "read",
        "created",
        "edited",
        "code",
        "code",
        "web",
        "web",
        "learned",
        "cron",
        "cron",
        "cron",
      ],
    )

    const started = events.filter((ev) => ev.event === "tool.started")
    assert.deepEqual(
      started.map((ev) => ev.tool),
      names,
    )
    assert.deepEqual(
      started.map((ev) => ev.preview),
      described.map((call) => call.label),
    )
    assert.deepEqual(
      editDiffOf({
        name: calls[4].function.name,
        arguments: calls[4].function.arguments,
        result: "The file /repo/c.ts has been updated.",
      }),
      [
        { k: "del", t: "a" },
        { k: "add", t: "b" },
      ],
    )
  } finally {
    await rt.cleanup()
  }
})

test("Helper tool rows use the app's vocabulary (claude)", async () => {
  const rt = await createClaudeRuntime()
  try {
    const sessionId = "gots-helper-todo"
    const runId = await postRun(
      rt.connection,
      { session_id: sessionId, input: [{ role: "user", content: "helper-todo" }] },
      "idem-helper-todo",
    )
    await followRun(rt.connection, runId, () => {})

    const agents = await readAgents(rt.connection, sessionId)
    assert.equal(agents.length, 1)
    const child = await readTranscript(rt.connection, agents[0].id)
    const calls = child.flatMap((row) => row.tool_calls ?? [])
    assert.deepEqual(
      calls.map((call) => call.function.name),
      ["todo_list", "todo_list"],
    )
    const args = calls.map((call) => JSON.parse(call.function.arguments))
    assert.deepEqual(
      args[0].todos.map((todo) => [todo.id, todo.content, todo.status]),
      [
        ["1", "Read code", "completed"],
        ["2", "Write tests", "in_progress"],
      ],
    )
    assert.deepEqual(
      args[1].todos.map((todo) => [todo.id, todo.content, todo.status]),
      [["1", "Build feature", "pending"]],
    )
    const toolRows = child.filter((row) => row.role === "tool")
    assert.ok(toolRows[0].content.includes('"revision":1'))
    assert.ok(toolRows[1].content.includes('"revision":2'))

    const described = calls.map((call, i) => describeCall(call.function.name, args[i]))
    assert.deepEqual(
      described.map((call) => call.label),
      ["2 tasks", "1 task"],
    )
    assert.deepEqual(
      described.map((call) => kindOf({ tool: call.name, label: call.label }).id),
      ["plan", "plan"],
    )
  } finally {
    await rt.cleanup()
  }
})

test("Bash maps to terminal (claude): the transcript names the command row", async () => {
  const rt = await createClaudeRuntime()
  try {
    const sessionId = "gots-bash-row"
    const runId = await postRun(
      rt.connection,
      { session_id: sessionId, input: [{ role: "user", content: "parallel-todo-and-bash" }] },
      "idem-bash-row",
    )
    const events = []
    await followRun(rt.connection, runId, (ev) => events.push(ev))
    assert.equal(events.at(-1).event, "run.completed")

    const rows = await readTranscript(rt.connection, sessionId)
    const calls = rows.flatMap((row) => row.tool_calls ?? [])
    const bash = calls.find((call) => call.function.name !== "todo_list")
    assert.equal(bash?.function.name, "terminal")
    assert.equal(JSON.parse(bash.function.arguments).command, "echo hi")
    assert.equal(kindOf({ tool: bash.function.name }).id, "ran")

    const started = events.find((ev) => ev.event === "tool.started" && ev.tool_call_id === bash.id)
    assert.equal(started?.tool, "terminal")
  } finally {
    await rt.cleanup()
  }
})

test("Helper cards (claude): a subagent is a delegate_task card with its own transcript, never the chat's", async () => {
  const rt = await createClaudeRuntime()
  try {
    const runId = await postRun(
      rt.connection,
      { session_id: "gots-helpers", input: [{ role: "user", content: "helper-agent" }] },
      "idem-helpers",
    )
    await followRun(rt.connection, runId, () => {})

    // The chat's transcript holds the delegate_task call and its answer, none of the helper's own work.
    const rows = await readTranscript(rt.connection, "gots-helpers")
    const calls = rows.flatMap((row) => row.tool_calls ?? [])
    assert.deepEqual(
      calls.map((call) => call.function.name),
      ["delegate_task"],
    )
    assert.equal(JSON.parse(calls[0].function.arguments).goal, "Find the config loader")
    assert.equal(JSON.stringify(rows).includes("loadConfig"), false)
    assert.equal(JSON.stringify(rows).includes("LEAK"), false)
    assert.equal(rows.at(-1).content, "The config loads in src/config.ts.")

    // The plugin's route lists the helper, and the app's own matching finds its card.
    const agents = await readAgents(rt.connection, "gots-helpers")
    assert.equal(agents.length, 1)
    assert.equal(agents[0].goal, "Find the config loader")
    assert.equal(agents[0].status, "completed")
    assert.equal(agents[0].tool_calls, 1)
    assert.ok(agents[0].ended_at >= agents[0].started_at)
    const cards = cardsOf(foldTurns(rows), agents).flat()
    assert.equal(cards.length, 1)
    assert.equal(cards[0].status, "done")
    assert.equal(cards[0].agent.id, agents[0].id)

    // The card opens the helper's own session: what it was asked, its call, and what it said.
    const child = await readTranscript(rt.connection, agents[0].id)
    assert.equal(child[0].role, "user")
    assert.match(child[0].content, /Find where the config is loaded/)
    assert.equal(child.find((row) => row.tool_calls)?.tool_calls[0].function.name, "search_files")
    assert.equal(child.find((row) => row.role === "tool")?.content, "src/config.ts:4")
    assert.equal(child.at(-1).content, "It's loaded in src/config.ts.")

    // A chat with no helpers answers an empty list, never a 404.
    assert.deepEqual(await readAgents(rt.connection, "gots-none"), [])
  } finally {
    await rt.cleanup()
  }
})

test("Helper cards (claude): a background helper keeps running after its turn and ends on Claude Code's word", async () => {
  const rt = await createClaudeRuntime({ fakeOptions: { helperMs: 1000 } })
  try {
    const runId = await postRun(
      rt.connection,
      { session_id: "gots-helper-bg", input: [{ role: "user", content: "helper-background" }] },
      "idem-helper-bg",
    )
    await followRun(rt.connection, runId, () => {})
    let agents = await readAgents(rt.connection, "gots-helper-bg")
    assert.equal(agents[0].status, "running")
    const live = await fetch(`${rt.url}/api/plugins/gots/runs/live`, {
      headers: { Authorization: `Bearer ${rt.key}` },
    }).then((res) => res.json())
    assert.equal(live.subagents["gots-helper-bg"], 1)

    const deadline = Date.now() + 5000
    while (agents[0].status === "running" && Date.now() < deadline) {
      await sleep(20)
      agents = await readAgents(rt.connection, "gots-helper-bg")
    }
    assert.equal(agents[0].status, "failed")
    assert.equal(agents[0].tool_calls, 3)
    const after = await fetch(`${rt.url}/api/plugins/gots/runs/live`, {
      headers: { Authorization: `Bearer ${rt.key}` },
    }).then((res) => res.json())
    assert.equal(after.subagents["gots-helper-bg"], undefined)
  } finally {
    await rt.cleanup()
  }
})

test("Helper cards (claude): stopping a turn ends its helpers at once, as stopped", async () => {
  const rt = await createClaudeRuntime()
  try {
    const runId = await postRun(
      rt.connection,
      { session_id: "gots-helper-stop", input: [{ role: "user", content: "helper-stop" }] },
      "idem-helper-stop",
    )
    const deadline = Date.now() + 5000
    let agents = []
    while (Date.now() < deadline && agents[0]?.status !== "running") {
      agents = (await readAgents(rt.connection, "gots-helper-stop")) ?? []
      await sleep(20)
    }
    assert.equal(agents[0]?.status, "running")
    let live = await fetch(`${rt.url}/api/plugins/gots/runs/live`, {
      headers: { Authorization: `Bearer ${rt.key}` },
    }).then((res) => res.json())
    assert.equal(live.subagents["gots-helper-stop"], 1)

    await stopRun(rt.connection, runId)
    agents = await readAgents(rt.connection, "gots-helper-stop")
    // Stopped, not failed, though the interrupt left the helper's call with an error.
    assert.equal(agents[0].status, "stopped")
    assert.ok(agents[0].ended_at)
    live = await fetch(`${rt.url}/api/plugins/gots/runs/live`, {
      headers: { Authorization: `Bearer ${rt.key}` },
    }).then((res) => res.json())
    assert.equal(live.subagents["gots-helper-stop"], undefined)
  } finally {
    await rt.cleanup()
  }
})

/** The chat's run that isn't `not`, once the host has opened one, found the way the app finds it. */
async function waitForNextRun(connection, session, not, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const run = await readLiveRun(connection, session)
    if (run && run !== not) return run
    await sleep(5)
  }
  return undefined
}

/** The chat's turns as the app folds them, once one of them says `text`. */
async function waitForWords(connection, session, text, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs
  let rows = []
  while (Date.now() < deadline) {
    rows = await readTranscript(connection, session)
    if (rows.some((row) => row.role === "assistant" && String(row.content).includes(text))) break
    await sleep(10)
  }
  return rows
}

const startJob = async (rt, session, prompt) => {
  const runId = await postRun(
    rt.connection,
    { session_id: session, input: [{ role: "user", content: prompt }] },
    `idem-${session}`,
  )
  const events = []
  await followRun(rt.connection, runId, (ev) => events.push(ev))
  assert.equal(events.at(-1).event, "run.completed")
  assert.equal(events.at(-1).output, JOB_STARTED)
  return runId
}

test("Background jobs (claude): a background job's end starts the chat again", async () => {
  const rt = await createClaudeRuntime({ fakeOptions: { jobMs: 80, followUpMs: 80 } })
  try {
    const first = await startJob(rt, "gots-job", "job-text")
    const next = await waitForNextRun(rt.connection, "gots-job", first)
    assert.ok(next, "the job's end opened no run")
    const events = []
    await followRun(rt.connection, next, (ev) => events.push(ev))
    assert.equal(events.at(-1).event, "run.completed")
    assert.equal(events.at(-1).output, JOB_FOLLOW_UP)

    const rows = await waitForWords(rt.connection, "gots-job", JOB_FOLLOW_UP)
    const turns = foldTurns(rows)
    // The notice is never drawn as the user's words: the follow-up carries the reply above it on.
    assert.deepEqual(
      turns.map((turn) => turn.user),
      ["job-text"],
    )
    assert.deepEqual(
      turns[0].parts.filter((part) => part.kind === "text").map((part) => part.text),
      [JOB_STARTED, JOB_FOLLOW_UP],
    )
  } finally {
    await rt.cleanup()
  }
})

test("Background jobs (claude): a follow-up can ask for approval", async () => {
  const rt = await createClaudeRuntime({ fakeOptions: { jobMs: 80 } })
  try {
    const first = await startJob(rt, "gots-job-tool", "job-tool")
    const next = await waitForNextRun(rt.connection, "gots-job-tool", first)
    assert.ok(
      next,
      `no run to approve; Claude was told ${JSON.stringify(rt.fake.permissionResults)}`,
    )
    const prompt = await waitForPrompt(rt.connection, next)
    assert.equal(prompt.kind, "approval")
    await respond(rt.connection, prompt, "once")
    const events = []
    await followRun(rt.connection, next, (ev) => events.push(ev))
    assert.equal(events.at(-1).event, "run.completed")
    assert.equal(rt.fake.permissionResults.at(-1).result.behavior, "allow")
  } finally {
    await rt.cleanup()
  }
})

test("Background jobs (claude): a message sent during a follow-up gets its own answer", async () => {
  const rt = await createClaudeRuntime({ fakeOptions: { jobMs: 60, followUpQuietMs: 300 } })
  try {
    await startJob(rt, "gots-job-race", "job-text")
    await rt.fake.followUpStarted
    // The follow-up has said nothing yet, so the chat still takes the message as a new turn.
    const second = await postRun(
      rt.connection,
      { session_id: "gots-job-race", input: [{ role: "user", content: "second message" }] },
      "idem-job-race-2",
    )
    const events = []
    await followRun(rt.connection, second, (ev) => events.push(ev))
    assert.match(events.at(-1).output, /Echo: second message/)
    const rows = await waitForWords(rt.connection, "gots-job-race", "Echo: second message")
    assert.ok(rows.some((row) => String(row.content).includes(JOB_FOLLOW_UP)))
  } finally {
    await rt.cleanup()
  }
})

test("Background jobs (claude): a long background job keeps its session", async () => {
  const rt = await createClaudeRuntime({ idleMs: 40, fakeOptions: { jobMs: 300 } })
  try {
    await startJob(rt, "gots-job-long", "job-text")
    await sleep(150)
    assert.equal(rt.fake.activeSessions, 1, "the session closed under its running job")
    await waitForWords(rt.connection, "gots-job-long", JOB_FOLLOW_UP)
    const deadline = Date.now() + 2000
    while (rt.fake.activeSessions > 0 && Date.now() < deadline) await sleep(10)
    assert.equal(rt.fake.activeSessions, 0, "the session outlived its last job's idle time")
  } finally {
    await rt.cleanup()
  }
})

const liveRuns = (rt) =>
  fetch(`${rt.url}/api/plugins/gots/runs/live`, {
    headers: { Authorization: `Bearer ${rt.key}` },
  }).then((res) => res.json())

const lostRows = async (rt, session) =>
  (await readTranscript(rt.connection, session)).filter((row) => row.display_metadata?.lost_jobs)

test("Background jobs (claude): a running job is listed until it ends, and the chat stays at rest", async () => {
  const rt = await createClaudeRuntime({ fakeOptions: { jobMs: 200 } })
  try {
    await startJob(rt, "gots-job-list", "job-text")
    const live = await liveRuns(rt)
    assert.deepEqual(
      live.jobs["gots-job-list"].map((job) => job.description),
      ["Long job"],
    )
    assert.ok(live.jobs["gots-job-list"][0].started_at > 0)
    assert.equal(live.sessions["gots-job-list"], undefined)
    await waitForWords(rt.connection, "gots-job-list", JOB_FOLLOW_UP)
    assert.equal((await liveRuns(rt)).jobs["gots-job-list"], undefined)
    assert.deepEqual(await lostRows(rt, "gots-job-list"), [])
  } finally {
    await rt.cleanup()
  }
})

test("Background jobs (claude): a running job's output is read through the host route", async () => {
  const rt = await createClaudeRuntime({ fakeOptions: { jobMs: 60_000 } })
  try {
    await startJob(rt, "gots-job-output", "job-text")
    const live = await liveRuns(rt)
    const job = live.jobs["gots-job-output"]?.[0]
    assert.ok(job, "the job is listed while it runs")
    const res = await fetch(`${rt.url}/api/plugins/gots/sessions/gots-job-output/jobs/${job.id}`, {
      headers: { Authorization: `Bearer ${rt.key}` },
    })
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.deepEqual(
      {
        object: body.object,
        session_id: body.session_id,
        id: body.id,
        description: body.description,
        status: body.status,
        output: body.output,
        truncated: body.truncated,
      },
      {
        object: "gots.job",
        session_id: "gots-job-output",
        id: job.id,
        description: "Long job",
        status: "running",
        output: "server ready on :3000\n",
        truncated: false,
      },
    )
    assert.equal(body.total_bytes, Buffer.byteLength(body.output))

    const missing = await fetch(
      `${rt.url}/api/plugins/gots/sessions/gots-job-output/jobs/bmissing`,
      { headers: { Authorization: `Bearer ${rt.key}` } },
    )
    assert.equal(missing.status, 404)
    assert.equal((await missing.json()).error.code, "job_not_found")
  } finally {
    await rt.cleanup()
  }
})

test("Background jobs (claude): a restart names the jobs it lost, once", async () => {
  const rt = await createClaudeRuntime({ fakeOptions: { jobMs: 60_000 } })
  try {
    await startJob(rt, "gots-job-lost", "job-text")
    await rt.restart()
    const lost = await lostRows(rt, "gots-job-lost")
    assert.equal(lost.length, 1)
    assert.equal(lost[0].role, "assistant")
    assert.ok(lost[0].content.includes("Long job"))
    const live = await liveRuns(rt)
    assert.equal(live.jobs["gots-job-lost"], undefined)
    // The app reads a chat again when its last end moves.
    assert.ok(live.ended["gots-job-lost"] > 0)
    await rt.restart()
    assert.equal((await lostRows(rt, "gots-job-lost")).length, 1)
  } finally {
    await rt.cleanup()
  }
})

test("Background jobs (claude): Claude Code dying names its jobs, and the user's Stop doesn't", async () => {
  const rt = await createClaudeRuntime({ fakeOptions: { jobMs: 60_000 } })
  const say = async (session, content) => {
    const run = await postRun(
      rt.connection,
      { session_id: session, input: [{ role: "user", content }] },
      `idem-${session}-${content}`,
    )
    return run
  }
  try {
    await startJob(rt, "gots-job-crash", "job-text")
    await followRun(rt.connection, await say("gots-job-crash", "err-crash"), () => {})
    const deadline = Date.now() + 2000
    while (!(await lostRows(rt, "gots-job-crash")).length && Date.now() < deadline) await sleep(10)
    assert.equal((await lostRows(rt, "gots-job-crash")).length, 1)

    await startJob(rt, "gots-job-stop", "job-text")
    const run = await say("gots-job-stop", "wait-interrupt")
    await sleep(40)
    await stopRun(rt.connection, run)
    assert.equal((await liveRuns(rt)).jobs["gots-job-stop"], undefined)
    assert.deepEqual(await lostRows(rt, "gots-job-stop"), [])
  } finally {
    await rt.cleanup()
  }
})
