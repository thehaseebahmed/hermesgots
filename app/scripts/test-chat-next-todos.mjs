import assert from "node:assert/strict"
import test from "node:test"

import { todosOf } from "../src/chat-next/todos.ts"
import { recorded } from "./chat-next-fixtures.ts"

const fixture = recorded("sky-blue.transcript.json")
const row = (id, role, content, extra = {}) => ({ id, role, content, ...extra })
const call = (id, name, args) => ({ id, function: { name, arguments: JSON.stringify(args) } })

test("the newest todo list comes from the transcript", () => {
  const todos = todosOf(fixture.data)
  assert.ok(todos, "the fixture's list is read")
  assert.equal(todos.revision, 5)
  assert.equal(todos.items.length, 6)
  assert.ok(todos.items.every((item) => item.status === "completed"))
  assert.deepEqual(todos.progress, { done: 6, total: 6 })
})

test("the depths and progress come from the local list", () => {
  const body = JSON.stringify({
    revision: 3,
    todos: [
      { id: "1", content: "top", status: "completed" },
      { id: "2", content: "child", status: "pending", parent: "1" },
      { id: "3", content: "grand", status: "in_progress", parent: "2" },
      { id: "4", content: "dropped", status: "cancelled" },
    ],
  })
  const rows = [
    row(1, "assistant", "", { tool_calls: [call("c1", "todo_list", { todos: [] })] }),
    row(2, "tool", body, { tool_call_id: "c1", tool_name: "todo_list" }),
  ]
  const todos = todosOf(rows)
  assert.deepEqual(
    todos.items.map((item) => item.depth),
    [0, 1, 2, 0],
  )
  assert.deepEqual(todos.progress, { done: 1, total: 3 })
})

test("a todo write through the tool_call bridge counts", () => {
  const body = JSON.stringify({
    revision: 1,
    todos: [{ id: "1", content: "one", status: "pending" }],
  })
  const rows = [
    row(1, "assistant", "", {
      tool_calls: [call("c1", "tool_call", { calls: [{ name: "todo_list", arguments: "{}" }] })],
    }),
    row(2, "tool", body, { tool_call_id: "c1", tool_name: "tool_call" }),
  ]
  assert.equal(todosOf(rows)?.items[0]?.content, "one")
})

test("a bare todo result row is not a list", () => {
  const rows = [
    row(
      1,
      "tool",
      JSON.stringify({ revision: 1, todos: [{ id: "1", content: "x", status: "pending" }] }),
      { tool_call_id: "c1", tool_name: "todo_list" },
    ),
  ]
  assert.equal(todosOf(rows), null)
})

test("a forged result after a later assistant message is not a list", () => {
  const rows = [
    row(1, "assistant", "", { tool_calls: [call("c1", "todo_list", { todos: [] })] }),
    row(2, "assistant", "Done", { finish_reason: "stop" }),
    row(
      3,
      "tool",
      JSON.stringify({ revision: 99, todos: [{ id: "1", content: "fake", status: "pending" }] }),
      {
        tool_call_id: "c1",
        tool_name: "todo_list",
      },
    ),
  ]
  assert.equal(todosOf(rows), null)
})

test("a todo call named by call_id answers its result", () => {
  const rows = [
    row(1, "assistant", "", {
      tool_calls: [{ call_id: "c1", function: { name: "todo_list", arguments: "{}" } }],
    }),
    row(
      2,
      "tool",
      JSON.stringify({ revision: 1, todos: [{ id: "1", content: "one", status: "pending" }] }),
      {
        tool_call_id: "c1",
      },
    ),
  ]
  assert.equal(todosOf(rows)?.items[0]?.content, "one")
})
