// The thinking orb's look at the end of chat, from the state the chat snapshot holds.
import assert from "node:assert/strict"
import test from "node:test"

import { loaderLook } from "../src/chat-next/loader.ts"

const turn = (fields = {}) => ({ user: "", parts: [], done: false, delivered: [], ...fields })
const call = (name, fields = {}) => ({ id: `c-${name}`, name, ...fields })
const tools = (...calls) => ({ kind: "tools", calls })
const running = (name, fields) => tools(call(name, fields))
const agent = (status = "running") => ({ id: "a", goal: "g", started_at: 1, status })
const look = (input) => loaderLook({ working: true, busy: true, turns: [], ...input })

test("nothing working is the base orb", () => {
  assert.deepEqual(loaderLook({ working: false, busy: false, turns: [] }), { state: "base" })
})

test("a retry turn starts on retrying, and a retry after a retry surges", () => {
  assert.deepEqual(look({ turns: [turn({ retry: true })] }), { state: "retrying" })
  assert.deepEqual(look({ turns: [turn({ retry: true, done: false }), turn({ retry: true })] }), {
    state: "retrying",
    variant: "surge",
  })
})

test("a running terminal or other tool call is working gyro", () => {
  for (const name of ["terminal", "execute_code", "patch", "write_file", "skill_manage"])
    assert.deepEqual(look({ turns: [turn({ parts: [running(name, { label: name })] })] }), {
      state: "working",
      variant: "gyro",
    })
})

test("a local lookup or skill read searches with the lens", () => {
  for (const name of ["read_file", "search_files", "skill_view"])
    assert.deepEqual(look({ turns: [turn({ parts: [running(name, { label: name })] })] }), {
      state: "searching",
    })
})

test("a web or browser lookup searches with the lighthouse", () => {
  for (const name of ["web_search", "web_extract", "browser_exec"])
    assert.deepEqual(look({ turns: [turn({ parts: [running(name, { label: name })] })] }), {
      state: "searching",
      variant: "lighthouse",
    })
})

test("a delegate call is background, spiralling when it asks several children", () => {
  assert.deepEqual(
    look({ turns: [turn({ parts: [running("delegate_task", { label: "1 task: a" })] })] }),
    { state: "background" },
  )
  assert.deepEqual(
    look({
      turns: [turn({ parts: [running("delegate_task", { label: "2 tasks: a | b" })] })],
    }),
    { state: "background", variant: "spiral" },
  )
})

test("a completed call stops counting as running", () => {
  assert.deepEqual(
    look({
      turns: [
        turn({
          parts: [running("terminal", { label: "pnpm test", result: "ok" })],
        }),
      ],
    }),
    { state: "working" },
  )
})

test("thinking is reasoning, with twins when several helpers work beside it", () => {
  assert.deepEqual(look({ turns: [turn({ pendingThought: "Weighing it" })] }), {
    state: "reasoning",
  })
  assert.deepEqual(
    look({ turns: [turn({ pendingThought: "Weighing it" })], agents: [agent(), agent("running")] }),
    { state: "reasoning", variant: "twins" },
  )
})

test("a running call wins over thinking and words", () => {
  assert.deepEqual(
    look({
      turns: [
        turn({
          pendingThought: "Weighing it",
          parts: [tools(call("terminal", { label: "pnpm test" })), { kind: "text", text: "Yes" }],
        }),
      ],
    }),
    { state: "working", variant: "gyro" },
  )
})

test("words stream on working, and a trailing compaction draws compacting", () => {
  assert.deepEqual(look({ turns: [turn({ parts: [{ kind: "text", text: "Yes" }] })] }), {
    state: "working",
  })
  assert.deepEqual(
    look({ turns: [turn({ parts: [{ kind: "text", text: "Yes" }, { kind: "compaction" }] })] }),
    { state: "compacting" },
  )
})

test("a live turn with no activity yet is working; helpers alone are background", () => {
  assert.deepEqual(look({ turns: [turn()] }), { state: "working" })
  assert.deepEqual(look({ turns: [turn()], agents: [agent()] }), { state: "background" })
  assert.deepEqual(look({ turns: [turn()], agents: [agent(), agent()] }), {
    state: "background",
    variant: "spiral",
  })
})

test("with no live turn, helpers are background; busy is working; host-only work waits", () => {
  const done = turn({ done: true })
  assert.deepEqual(look({ turns: [done], agents: [agent()] }), { state: "background" })
  assert.deepEqual(look({ turns: [done], agents: [agent(), agent()] }), {
    state: "background",
    variant: "spiral",
  })
  assert.deepEqual(look({ turns: [done], busy: true }), { state: "working" })
  assert.deepEqual(look({ turns: [done], busy: false }), { state: "waiting" })
})

test("an unfinished transcript turn is stale until this page follows a run", () => {
  const open = turn({ done: false })
  assert.deepEqual(look({ turns: [open], busy: false }), { state: "waiting" })
  assert.deepEqual(look({ turns: [open], busy: false, agents: [agent()] }), {
    state: "background",
  })
})
