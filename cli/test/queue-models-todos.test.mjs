import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"

import {
  actOnQueued,
  followRun,
  postRun,
  queueMessage,
  readModels,
  readQueue,
  readTranscript,
  steerQueued,
  stopRun,
} from "../../app-next/src/chat-next/api.ts"
import { foldTurns } from "../../app-next/src/chat-next/fold.ts"
import { todosOf } from "../../app-next/src/chat-next/todos.ts"

import { ClaudeAgent } from "../src/agents/claude.ts"
import { FakeAgent } from "../src/agents/fake.ts"
import { startServer } from "../src/api/serve.ts"
import { runLink } from "../src/link/link.ts"
import { HostStore } from "../src/store/host-store.ts"
import { createFakeClaudeQuery } from "./fake-claude-query.ts"

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(fn, label, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  let last
  while (Date.now() < deadline) {
    last = await fn()
    if (last) return last
    await sleep(30)
  }
  throw new Error(`Timed out waiting for: ${label}`)
}

async function createRuntime(kind = "fake", extra = {}) {
  const home = await mkdtemp(path.join(os.tmpdir(), `gots-cli-t6-${kind}-`))
  const linked = await runLink({
    home,
    url: "https://box.example",
    origins: [],
    detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.346" }],
  })
  const store = await HostStore.open(home)
  let fakeClaude
  let agent
  if (kind === "claude") {
    fakeClaude = createFakeClaudeQuery({ slowDelayMs: extra.slowDelayMs ?? 100 })
    agent = new ClaudeAgent({
      queryFn: fakeClaude.queryFn,
      executablePath: "/usr/bin/claude",
    })
  } else {
    agent = new FakeAgent()
  }
  const server = await startServer({
    store,
    port: 0,
    agents: { claude: agent },
    clock: extra.clock,
    ...(extra.maxRunningAgents !== undefined ? { maxRunningAgents: extra.maxRunningAgents } : {}),
  })
  const url = `http://127.0.0.1:${server.port}`
  const connection = { server: `${url}/v1`, key: linked.defaultKey }
  return {
    home,
    store,
    server,
    url,
    key: linked.defaultKey,
    connection,
    fakeClaude,
    agent,
    async cleanup() {
      await server.close()
      await rm(home, { recursive: true, force: true })
    },
  }
}

for (const kind of ["fake", "claude"]) {
  test(`C12 (${kind}): queue two messages, remove one, remaining auto-dispatches after run finishes`, async () => {
    const rt = await createRuntime(kind, { slowDelayMs: 80 })
    try {
      const sessionId = `gots-c12-auto-${kind}`
      const run1 = await postRun(
        rt.connection,
        { session_id: sessionId, input: [{ role: "user", content: "slow-stream" }] },
        `idem-c12-1-${kind}`,
      )

      const item1 = await queueMessage(rt.connection, sessionId, "First queued", {
        session_id: sessionId,
        input: [{ role: "user", content: "First queued" }],
      })
      const item2 = await queueMessage(rt.connection, sessionId, "Second queued", {
        session_id: sessionId,
        input: [{ role: "user", content: "Second queued" }],
      })

      const qBefore = await readQueue(rt.connection, sessionId)
      assert.equal(qBefore.paused, false)
      assert.deepEqual(
        qBefore.items.map((i) => i.text),
        ["First queued", "Second queued"],
      )

      await actOnQueued(rt.connection, sessionId, item2.id, "remove")
      const qAfterRemove = await readQueue(rt.connection, sessionId)
      assert.deepEqual(
        qAfterRemove.items.map((i) => i.id),
        [item1.id],
      )

      await followRun(rt.connection, run1, () => {})

      // Wait for queued turn to auto-dispatch and finish without any client call.
      await waitFor(async () => {
        const turns = foldTurns(await readTranscript(rt.connection, sessionId))
        return turns.length === 2 && turns[0].done && turns[1].done
      }, `auto-dispatched turn for ${kind}`)

      const turns = foldTurns(await readTranscript(rt.connection, sessionId))
      assert.equal(turns[1].user, "First queued")
      assert.equal(turns[1].done, true)
      const qDone = await readQueue(rt.connection, sessionId)
      assert.equal(qDone.items.length, 0)
    } finally {
      await rt.cleanup()
    }
  })

  test(`C12 (${kind}): steer delivers to running turn and updates transcript`, async () => {
    const rt = await createRuntime(kind, { slowDelayMs: 120 })
    try {
      const sessionId = `gots-c12-steer-${kind}`
      const run1 = await postRun(
        rt.connection,
        { session_id: sessionId, input: [{ role: "user", content: "slow-stream" }] },
        `idem-c12-steer-${kind}`,
      )
      await sleep(30)

      const item = await queueMessage(rt.connection, sessionId, "Focus on tests", {
        session_id: sessionId,
        input: [{ role: "user", content: "Focus on tests" }],
      })
      await steerQueued(rt.connection, sessionId, item.id)

      const events = []
      await followRun(rt.connection, run1, (ev) => events.push(ev))
      assert.equal(events.at(-1).event, "run.completed")
      assert.ok(
        events.at(-1).output.includes("Focus on tests"),
        `expected steered reply to reflect steer, got: ${events.at(-1).output}`,
      )

      const qAfter = await readQueue(rt.connection, sessionId)
      assert.equal(qAfter.items.length, 0)
      const rows = await readTranscript(rt.connection, sessionId)
      assert.ok(rows.some((r) => r.role === "user" && String(r.content).includes("Focus on tests")))
    } finally {
      await rt.cleanup()
    }
  })
}

test("C12 (fake): stop pauses the queue and send now promotes and unpauses", async () => {
  const rt = await createRuntime("fake")
  try {
    const sessionId = "gots-c12-pause"
    const run1 = await postRun(
      rt.connection,
      { session_id: sessionId, input: [{ role: "user", content: "slow-stream" }] },
      "idem-c12-pause-1",
    )
    const itemA = await queueMessage(rt.connection, sessionId, "Queued A", {
      session_id: sessionId,
      input: [{ role: "user", content: "Queued A" }],
    })
    const itemB = await queueMessage(rt.connection, sessionId, "Queued B", {
      session_id: sessionId,
      input: [{ role: "user", content: "Queued B" }],
    })

    await stopRun(rt.connection, run1)
    await sleep(150)

    const qPaused = await readQueue(rt.connection, sessionId)
    assert.equal(qPaused.paused, true)
    assert.deepEqual(
      qPaused.items.map((i) => i.id),
      [itemA.id, itemB.id],
    )

    // Promote B ("send now"): unpauses and runs B before A.
    await actOnQueued(rt.connection, sessionId, itemB.id, "send")
    await waitFor(async () => {
      const turns = foldTurns(await readTranscript(rt.connection, sessionId))
      return turns.length === 3 && turns.every((t) => t.done)
    }, "promoted B then A completing")

    const turns = foldTurns(await readTranscript(rt.connection, sessionId))
    assert.equal(turns[1].user, "Queued B")
    assert.equal(turns[2].user, "Queued A")
  } finally {
    await rt.cleanup()
  }
})

test("C12 (fake): steering with no active run returns 409; unread steer is requeued at front", async () => {
  const rt = await createRuntime("fake")
  try {
    const idleSession = "gots-c12-idle-steer"
    const idleItem = await queueMessage(rt.connection, idleSession, "No active run", {
      session_id: idleSession,
      input: [{ role: "user", content: "No active run" }],
    })
    const idleRes = await fetch(
      `${rt.url}/api/plugins/gots/sessions/${idleSession}/queue/${idleItem.id}/steer`,
      { method: "POST", headers: { Authorization: `Bearer ${rt.key}` } },
    )
    assert.equal(idleRes.status, 409)

    // Unread steer: agent's steer() returns false -> item returns to front of queue.
    const sessionId = "gots-c12-unread-steer"
    const run1 = await postRun(
      rt.connection,
      { session_id: sessionId, input: [{ role: "user", content: "slow-no-steer" }] },
      "idem-c12-unread",
    )
    await queueMessage(rt.connection, sessionId, "Behind steer", {
      session_id: sessionId,
      input: [{ role: "user", content: "Behind steer" }],
    })
    const steerItem = await queueMessage(rt.connection, sessionId, "Unread steer text", {
      session_id: sessionId,
      input: [{ role: "user", content: "Unread steer text" }],
    })
    await steerQueued(rt.connection, sessionId, steerItem.id)
    await followRun(rt.connection, run1, () => {})

    await waitFor(async () => {
      const turns = foldTurns(await readTranscript(rt.connection, sessionId))
      return turns.length === 3 && turns.every((t) => t.done)
    }, "unread steer requeued at front and executed before later item")

    const turns = foldTurns(await readTranscript(rt.connection, sessionId))
    assert.equal(turns[1].user, "Unread steer text")
    assert.equal(turns[2].user, "Behind steer")
  } finally {
    await rt.cleanup()
  }
})

test("models, capabilities, session title, and TodoWrite -> todo_list rows", async () => {
  const rt = await createRuntime("claude")
  try {
    // Capabilities advertise run_steer: true and keep model_options: false.
    const caps = await (
      await fetch(`${rt.url}/v1/capabilities`, {
        headers: { Authorization: `Bearer ${rt.key}` },
      })
    ).json()
    assert.equal(caps.features.run_steer, true)
    assert.equal(caps.features.model_options, false)

    // Models fallback before any warm session exists.
    const modelsBefore = await readModels(rt.connection)
    assert.equal(modelsBefore.provider, "claude")
    assert.ok(modelsBefore.providers.length >= 1)
    assert.equal(modelsBefore.providers[0].slug, "claude")
    assert.ok(modelsBefore.providers[0].models.includes("default"))

    // Run todo-check to produce a TodoWrite tool call and warm up the session.
    const sessionId = "gots-todos-claude"
    const runId = await postRun(
      rt.connection,
      {
        session_id: sessionId,
        input: [{ role: "user", content: "todo-check\nDetailed second line" }],
      },
      "idem-todos-1",
    )
    const events = []
    await followRun(rt.connection, runId, (ev) => events.push(ev))
    assert.equal(events.at(-1).event, "run.completed")

    // Session title is first non-empty line of opening message.
    const sessionInfo = await (
      await fetch(`${rt.url}/api/sessions/${sessionId}`, {
        headers: { Authorization: `Bearer ${rt.key}` },
      })
    ).json()
    assert.equal(sessionInfo.session.title, "todo-check")

    // Models now include values from warm session's supportedModels().
    const modelsWarm = await readModels(rt.connection)
    assert.ok(modelsWarm.providers[0].models.includes("opus"))

    // Transcript parses through app-next todosOf().
    const rows = await readTranscript(rt.connection, sessionId)
    const parsedTodos = todosOf(rows)
    assert.ok(parsedTodos, "expected todosOf() to parse translated todo_list row")
    assert.equal(parsedTodos.revision, 1)
    assert.equal(parsedTodos.items.length, 3)
    assert.deepEqual(parsedTodos.progress, { done: 1, total: 3 })

    // Plugin todos route returns matching payload.
    const routeTodos = await (
      await fetch(`${rt.url}/api/plugins/gots/sessions/${sessionId}/todos`, {
        headers: { Authorization: `Bearer ${rt.key}` },
      })
    ).json()
    assert.equal(routeTodos.revision, 1)
    assert.equal(routeTodos.todos.length, 3)
    assert.deepEqual(routeTodos.progress, { done: 1, total: 3 })
  } finally {
    await rt.cleanup()
  }
})

test("PR #552 review 1a: maxRunningAgents cap sweeps waiting queue on another session", async () => {
  const rt = await createRuntime("fake", { maxRunningAgents: 1 })
  try {
    const runA = await postRun(
      rt.connection,
      { session_id: "gots-552-cap-a", input: [{ role: "user", content: "slow-stream" }] },
      "idem-552-cap-a",
    )
    await queueMessage(rt.connection, "gots-552-cap-b", "Queued for B", {
      session_id: "gots-552-cap-b",
      input: [{ role: "user", content: "Queued for B" }],
    })
    await followRun(rt.connection, runA, () => {})

    await waitFor(async () => {
      const turns = foldTurns(await readTranscript(rt.connection, "gots-552-cap-b"))
      return turns.length === 1 && turns[0].done
    }, "session B queued message auto-dispatching after session A completes")

    const turnsB = foldTurns(await readTranscript(rt.connection, "gots-552-cap-b"))
    assert.equal(turnsB[0].user, "Queued for B")
    const qB = await readQueue(rt.connection, "gots-552-cap-b")
    assert.equal(qB.items.length, 0)
  } finally {
    await rt.cleanup()
  }
})

test("PR #552 review 1b: startup recovery pauses interrupted session and sweeps idle waiting session", async () => {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-cli-t6-recover-"))
  let server
  try {
    const linked = await runLink({
      home,
      url: "https://box.example",
      origins: [],
      detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.346" }],
    })
    const profileDir = path.join(home, "profiles", "default")
    await mkdir(path.join(profileDir, "runs", "run_interrupted"), { recursive: true })
    await writeFile(
      path.join(profileDir, "runs", "run_interrupted", "meta.json"),
      JSON.stringify({
        schema: 1,
        runId: "run_interrupted",
        profile: "default",
        sessionId: "gots-552-rec-a",
        status: "running",
        output: "",
        startedAt: Date.now() - 1000,
        lastSeq: -1,
      }),
    )
    const now = Date.now()
    await writeFile(
      path.join(profileDir, "queue.json"),
      JSON.stringify({
        schema: 1,
        sessions: {
          "gots-552-rec-a": {
            paused: false,
            items: [
              {
                id: "q_rec_a",
                session_id: "gots-552-rec-a",
                position: 1,
                text: "Wait for user after crash",
                attachments: [],
                body: {
                  session_id: "gots-552-rec-a",
                  input: [{ role: "user", content: "Wait for user after crash" }],
                },
                created_at: now,
                run_id: null,
                sent_at: null,
                error: null,
              },
            ],
          },
          "gots-552-rec-b": {
            paused: false,
            items: [
              {
                id: "q_rec_b",
                session_id: "gots-552-rec-b",
                position: 1,
                text: "Run after restart",
                attachments: [],
                body: {
                  session_id: "gots-552-rec-b",
                  input: [{ role: "user", content: "Run after restart" }],
                },
                created_at: now,
                run_id: null,
                sent_at: null,
                error: null,
              },
            ],
          },
        },
      }),
    )

    const store = await HostStore.open(home)
    server = await startServer({ store, port: 0, agents: { claude: new FakeAgent() } })
    const connection = { server: `http://127.0.0.1:${server.port}/v1`, key: linked.defaultKey }

    const qA = await readQueue(connection, "gots-552-rec-a")
    assert.equal(qA.paused, true)
    assert.equal(qA.items.length, 1)

    await waitFor(async () => {
      const turns = foldTurns(await readTranscript(connection, "gots-552-rec-b"))
      return turns.length === 1 && turns[0].done
    }, "idle waiting session B auto-dispatching after restart recovery")

    const turnsB = foldTurns(await readTranscript(connection, "gots-552-rec-b"))
    assert.equal(turnsB[0].user, "Run after restart")
  } finally {
    if (server) await server.close()
    await rm(home, { recursive: true, force: true })
  }
})

test("PR #552 review 2: two unread steers are both preserved in FIFO order ahead of normal queued items", async () => {
  const rt = await createRuntime("fake")
  try {
    const sessionId = "gots-552-two-steers"
    const run1 = await postRun(
      rt.connection,
      { session_id: sessionId, input: [{ role: "user", content: "slow-no-steer" }] },
      "idem-552-steers",
    )
    await queueMessage(rt.connection, sessionId, "Normal queued", {
      session_id: sessionId,
      input: [{ role: "user", content: "Normal queued" }],
    })
    const steer1 = await queueMessage(rt.connection, sessionId, "First steer", {
      session_id: sessionId,
      input: [{ role: "user", content: "First steer" }],
    })
    const steer2 = await queueMessage(rt.connection, sessionId, "Second steer", {
      session_id: sessionId,
      input: [{ role: "user", content: "Second steer" }],
    })

    const res1 = await (
      await fetch(`${rt.url}/api/plugins/gots/sessions/${sessionId}/queue/${steer1.id}/steer`, {
        method: "POST",
        headers: { Authorization: `Bearer ${rt.key}` },
      })
    ).json()
    const res2 = await (
      await fetch(`${rt.url}/api/plugins/gots/sessions/${sessionId}/queue/${steer2.id}/steer`, {
        method: "POST",
        headers: { Authorization: `Bearer ${rt.key}` },
      })
    ).json()
    assert.equal(res1.requeued, true)
    assert.equal(res2.requeued, true)

    await followRun(rt.connection, run1, () => {})
    await waitFor(async () => {
      const turns = foldTurns(await readTranscript(rt.connection, sessionId))
      return turns.length === 4 && turns.every((t) => t.done)
    }, "both unread steers and normal queued item completing")

    const turns = foldTurns(await readTranscript(rt.connection, sessionId))
    assert.deepEqual(
      turns.slice(1).map((t) => t.user),
      ["First steer", "Second steer", "Normal queued"],
    )
  } finally {
    await rt.cleanup()
  }
})

test("PR #552 review 3: late steer keeps run open while queued_turn_count > 0", async () => {
  const rt = await createRuntime("claude")
  try {
    const sessionId = "gots-552-late-steer"
    const run1 = await postRun(
      rt.connection,
      { session_id: sessionId, input: [{ role: "user", content: "late-steer-queued-turn" }] },
      "idem-552-late",
    )
    await queueMessage(rt.connection, sessionId, "Next queued", {
      session_id: sessionId,
      input: [{ role: "user", content: "Next queued" }],
    })
    const events = []
    await followRun(rt.connection, run1, (ev) => events.push(ev))
    assert.equal(events.at(-1).event, "run.completed")
    assert.equal(events.at(-1).output, "First half. Steered half.")
    assert.deepEqual(events.at(-1).usage, {
      input_tokens: 15,
      output_tokens: 9,
      total_tokens: 24,
    })

    await waitFor(async () => {
      const turns = foldTurns(await readTranscript(rt.connection, sessionId))
      return turns.length === 2 && turns.every((t) => t.done)
    }, "next queued turn finishing after late steer")

    const turns = foldTurns(await readTranscript(rt.connection, sessionId))
    assert.equal(turns[1].user, "Next queued")
    assert.ok(turns[1].parts.length > 0, "expected next queued turn to have its own reply")
    assert.ok(!JSON.stringify(turns[1].parts).includes("Steered half."))
  } finally {
    await rt.cleanup()
  }
})

test("PR #552 review 4: ClaudeAgent sets todo env vars and handles TaskCreate/TaskUpdate", async () => {
  const rt = await createRuntime("claude")
  try {
    const sessionId = "gots-552-task-tools"
    const runId = await postRun(
      rt.connection,
      { session_id: sessionId, input: [{ role: "user", content: "task-tools-check" }] },
      "idem-552-tasks",
    )
    const events = []
    await followRun(rt.connection, runId, (ev) => events.push(ev))
    assert.equal(events.at(-1).event, "run.completed")

    const env = rt.fakeClaude.calls[0]?.env
    assert.ok(env, "expected queryOptions.env to be passed")
    assert.equal(env.CLAUDE_CODE_ENABLE_TODO_TOOLS, "1")
    assert.equal(env.CLAUDE_CODE_ENABLE_TASKS, "0")
    if (process.env.PATH) assert.equal(env.PATH, process.env.PATH)

    const rows = await readTranscript(rt.connection, sessionId)
    const parsedTodos = todosOf(rows)
    assert.ok(parsedTodos, "expected todosOf() to parse TaskCreate/TaskUpdate rows")
    assert.equal(parsedTodos.items.length, 2)
    assert.deepEqual(parsedTodos.progress, { done: 1, total: 2 })

    const routeTodos = await (
      await fetch(`${rt.url}/api/plugins/gots/sessions/${sessionId}/todos`, {
        headers: { Authorization: `Bearer ${rt.key}` },
      })
    ).json()
    assert.equal(routeTodos.todos.length, 2)
    assert.deepEqual(routeTodos.progress, { done: 1, total: 2 })
  } finally {
    await rt.cleanup()
  }
})

test("PR #552 review 5: parallel TodoWrite and Bash stay in one assistant row", async () => {
  const rt = await createRuntime("claude")
  try {
    const sessionId = "gots-552-parallel-todo"
    const runId = await postRun(
      rt.connection,
      { session_id: sessionId, input: [{ role: "user", content: "parallel-todo-and-bash" }] },
      "idem-552-parallel",
    )
    const events = []
    await followRun(rt.connection, runId, (ev) => events.push(ev))
    assert.equal(events.at(-1).event, "run.completed")

    const rows = await readTranscript(rt.connection, sessionId)
    const toolRows = rows.filter((r) => r.role === "assistant" && r.tool_calls?.length)
    assert.equal(toolRows.length, 1, "expected parallel tool calls in a single assistant row")
    assert.equal(toolRows[0].tool_calls.length, 2)

    const parsedTodos = todosOf(rows)
    assert.ok(parsedTodos, "expected app-next todosOf() to preserve parallel TodoWrite")
    assert.equal(parsedTodos.items.length, 2)
    assert.deepEqual(parsedTodos.progress, { done: 1, total: 2 })

    const routeTodos = await (
      await fetch(`${rt.url}/api/plugins/gots/sessions/${sessionId}/todos`, {
        headers: { Authorization: `Bearer ${rt.key}` },
      })
    ).json()
    assert.equal(routeTodos.todos.length, 2)
    assert.deepEqual(routeTodos.progress, { done: 1, total: 2 })
  } finally {
    await rt.cleanup()
  }
})

test("PR #552 review 6 & minor: sending again clears queue pause and oversized queue text returns 400", async () => {
  const rt = await createRuntime("fake")
  try {
    const sessionId = "gots-552-unpause"
    const run1 = await postRun(
      rt.connection,
      { session_id: sessionId, input: [{ role: "user", content: "slow-stream" }] },
      "idem-552-unpause-1",
    )
    await queueMessage(rt.connection, sessionId, "After manual resend", {
      session_id: sessionId,
      input: [{ role: "user", content: "After manual resend" }],
    })
    await stopRun(rt.connection, run1)
    await sleep(150)

    const pausedState = await readQueue(rt.connection, sessionId)
    assert.equal(pausedState.paused, true)

    const run2 = await postRun(
      rt.connection,
      { session_id: sessionId, input: [{ role: "user", content: "Manual resend" }] },
      "idem-552-unpause-2",
    )
    await followRun(rt.connection, run2, () => {})

    await waitFor(async () => {
      const turns = foldTurns(await readTranscript(rt.connection, sessionId))
      return turns.length === 3 && turns.every((t) => t.done)
    }, "queued item dispatching after new manual turn unpaused the queue")

    const unpausedState = await readQueue(rt.connection, sessionId)
    assert.equal(unpausedState.paused, false)
    const turns = foldTurns(await readTranscript(rt.connection, sessionId))
    assert.equal(turns[2].user, "After manual resend")

    const bigRes = await fetch(`${rt.url}/api/plugins/gots/sessions/${sessionId}/queue`, {
      method: "POST",
      headers: { Authorization: `Bearer ${rt.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "x".repeat(100_001),
        body: { session_id: sessionId, input: [{ role: "user", content: "hi" }] },
      }),
    })
    assert.equal(bigRes.status, 400)
  } finally {
    await rt.cleanup()
  }
})
