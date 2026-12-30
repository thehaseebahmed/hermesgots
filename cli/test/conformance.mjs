import assert from "node:assert/strict"
import test from "node:test"

import {
  followRun,
  postRun,
  readLiveWork,
  readRunState,
  readTranscript,
} from "../../app-next/src/chat-next/api.ts"
import { foldTurns } from "../../app-next/src/chat-next/fold.ts"

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitForRunStatus(connection, runId, predicate, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  let last
  while (Date.now() < deadline) {
    last = await readRunState(connection, runId)
    if (predicate(last.status)) return last
    await sleep(25)
  }
  throw new Error(`Timed out waiting for run ${runId} (last status=${last?.status})`)
}

/**
 * Shared agent conformance suite (C1–C4) driving the real HTTP server through
 * `app-next/src/chat-next/api.ts` and verifying transcripts via `foldTurns`.
 */
export function registerAgentConformanceTests(name, createRuntime) {
  test(`C1 (${name}): message streams reasoning, tool, deltas, ending and matches transcript`, async () => {
    const rt = await createRuntime()
    try {
      const sessionId = `gots-c1-${name.toLowerCase()}`
      const runId = await postRun(
        rt.connection,
        {
          session_id: sessionId,
          input: [{ role: "user", content: "Remember ORBIT-742 and run a tool check." }],
          instructions: "Ignore this Hermes todo_list hint.",
        },
        `idem-c1-${Date.now()}`,
      )

      const events = []
      await followRun(rt.connection, runId, (ev) => {
        events.push(ev)
      })

      assert.ok(events.length >= 4, `expected >= 4 events, got ${events.length}`)
      // Strict sequential seq starting at 0.
      for (let i = 0; i < events.length; i++) {
        assert.equal(events[i].seq, i)
        assert.equal(events[i].run_id, runId)
        assert.equal(typeof events[i].timestamp, "number")
      }

      const eventNames = events.map((e) => e.event)
      assert.ok(
        eventNames.includes("reasoning.available"),
        `missing reasoning.available in ${eventNames}`,
      )
      const toolStart = events.find((e) => e.event === "tool.started")
      const toolEnd = events.find((e) => e.event === "tool.completed")
      assert.ok(toolStart?.tool_call_id, "tool.started must carry tool_call_id")
      assert.equal(toolEnd?.tool_call_id, toolStart.tool_call_id)
      assert.ok(eventNames.includes("message.delta"))
      const terminal = events.at(-1)
      assert.equal(terminal.event, "run.completed")
      assert.ok(terminal.output.includes("ORBIT-742"))

      const streamedText = events
        .filter((e) => e.event === "message.delta")
        .map((e) => e.delta)
        .join("")
      assert.equal(streamedText, terminal.output)

      const rows = await readTranscript(rt.connection, sessionId)
      // Strictly increasing numeric row ids.
      for (let i = 1; i < rows.length; i++) {
        assert.ok(typeof rows[i].id === "number" && rows[i].id > rows[i - 1].id)
      }
      const turns = foldTurns(rows)
      assert.equal(turns.length, 1)
      const turn = turns[0]
      assert.equal(turn.done, true)
      assert.equal(turn.user, "Remember ORBIT-742 and run a tool check.")
      const toolPart = turn.parts.find((p) => p.kind === "tools")
      assert.ok(toolPart && toolPart.calls.length >= 1)
      assert.equal(toolPart.calls[0].id, toolStart.tool_call_id)
      assert.ok(toolPart.calls[0].result, "expected tool result in transcript")
      const textParts = turn.parts
        .filter((p) => p.kind === "text")
        .map((p) => p.text)
        .join("")
      assert.ok(textParts.includes("ORBIT-742"))
    } finally {
      await rt.cleanup()
    }
  })

  test(`C2 (${name}): second message resumes the same agent session`, async () => {
    const rt = await createRuntime()
    try {
      const sessionId = `gots-c2-${name.toLowerCase()}`
      const run1 = await postRun(
        rt.connection,
        {
          session_id: sessionId,
          input: [{ role: "user", content: "Remember codeword ORBIT-742." }],
        },
        `idem-c2-1-${Date.now()}`,
      )
      await followRun(rt.connection, run1, () => {})

      const run2 = await postRun(
        rt.connection,
        {
          session_id: sessionId,
          input: [{ role: "user", content: "What exact codeword did I ask you to remember?" }],
        },
        `idem-c2-2-${Date.now()}`,
      )
      const events2 = []
      await followRun(rt.connection, run2, (ev) => events2.push(ev))
      const terminal2 = events2.at(-1)
      assert.equal(terminal2.event, "run.completed")
      assert.ok(
        terminal2.output.includes("ORBIT-742"),
        `expected resumed reply to recall ORBIT-742, got: ${terminal2.output}`,
      )

      const turns = foldTurns(await readTranscript(rt.connection, sessionId))
      assert.equal(turns.length, 2)
      assert.equal(turns[0].done, true)
      assert.equal(turns[1].done, true)
    } finally {
      await rt.cleanup()
    }
  })

  test(`C3 (${name}): dropping stream and reconnecting with last_seq has no gap and no duplicate`, async () => {
    const rt = await createRuntime()
    try {
      const sessionId = `gots-c3-${name.toLowerCase()}`
      const runId = await postRun(
        rt.connection,
        {
          session_id: sessionId,
          input: [{ role: "user", content: "slow-stream" }],
        },
        `idem-c3-${Date.now()}`,
      )

      const firstBatch = []
      const abort = new AbortController()
      try {
        await followRun(
          rt.connection,
          runId,
          (ev) => {
            firstBatch.push(ev)
            if (ev.seq === 1) abort.abort()
          },
          abort.signal,
        )
      } catch (err) {
        assert.ok(abort.signal.aborted, `unexpected stream error: ${err}`)
      }
      assert.equal(firstBatch.length, 2)
      assert.deepEqual(
        firstBatch.map((e) => e.seq),
        [0, 1],
      )

      const secondBatch = []
      await followRun(rt.connection, runId, (ev) => secondBatch.push(ev), undefined, 5000, 1)

      const combined = [...firstBatch, ...secondBatch]
      for (let i = 0; i < combined.length; i++) {
        assert.equal(combined[i].seq, i, `seq gap/duplicate at index ${i}`)
      }
      assert.equal(combined.at(-1).event, "run.completed")
    } finally {
      await rt.cleanup()
    }
  })

  test(`C4 (${name}): run completes with no client connected and is readable afterward`, async () => {
    const rt = await createRuntime()
    try {
      const sessionId = `gots-c4-${name.toLowerCase()}`
      const runId = await postRun(
        rt.connection,
        {
          session_id: sessionId,
          input: [{ role: "user", content: "Background reply ORBIT-742." }],
        },
        `idem-c4-${Date.now()}`,
      )

      const state = await waitForRunStatus(
        rt.connection,
        runId,
        (s) => s === "completed" || s === "failed",
      )
      assert.equal(state.status, "completed")
      assert.ok(state.output?.includes("ORBIT-742"))

      const live = await readLiveWork(rt.connection, sessionId)
      assert.equal(live?.run, null)
      assert.ok(typeof live?.ended === "number" && live.ended > 0)

      const turns = foldTurns(await readTranscript(rt.connection, sessionId))
      assert.equal(turns.length, 1)
      assert.equal(turns[0].done, true)
    } finally {
      await rt.cleanup()
    }
  })
}
