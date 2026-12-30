/**
 * The remembered code start choice: per-bot project and per-project repositories, read back only
 * while usable, with removed paths dropped, every repository chosen where remembered paths all
 * went, and a set left with every repository switched off kept off.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  chosenProject,
  chosenRepos,
  readCodeStart,
  saveCodeStart,
  toggleRepo,
} from "../src/lib/code-start-choice.ts"

const memory = new Map()
globalThis.localStorage = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => void memory.set(key, String(value)),
  removeItem: (key) => void memory.delete(key),
  clear: () => memory.clear(),
  key: () => null,
  length: 0,
}

test("an empty, bad or partial record opens with no remembered project and every repository", () => {
  memory.clear()
  assert.deepEqual(readCodeStart("bot-a"), { repos: {} }, "no record")
  memory.set("gots-next:code-start:bot-a", "not json")
  assert.deepEqual(readCodeStart("bot-a"), { repos: {} }, "a mangled record")
  memory.set(
    "gots-next:code-start:bot-a",
    JSON.stringify({ projectId: 4, repos: { p1: ["/a", 8], p2: "/b" } }),
  )
  assert.deepEqual(readCodeStart("bot-a"), { repos: {} }, "a record of the wrong shape")
})

test("a choice is remembered per bot and its repositories per project", () => {
  memory.clear()
  saveCodeStart("bot-a", { projectId: "p1", repos: { p1: ["/a", "/b"] } })
  saveCodeStart("bot-b", { projectId: "p2", repos: { p2: ["/c"] } })
  assert.deepEqual(readCodeStart("bot-a"), { projectId: "p1", repos: { p1: ["/a", "/b"] } })
  assert.deepEqual(readCodeStart("bot-b"), { projectId: "p2", repos: { p2: ["/c"] } })
  saveCodeStart("bot-a", {
    projectId: "p2",
    repos: { p1: ["/a"], p2: ["/d"] },
  })
  assert.deepEqual(
    readCodeStart("bot-a"),
    { projectId: "p2", repos: { p1: ["/a"], p2: ["/d"] } },
    "a second project keeps the first project's set beside its own",
  )
})

test("a remembered project opens only while it can start, else the first ready project", () => {
  const choice = { projectId: "p2", repos: {} }
  assert.equal(chosenProject(choice, [{ id: "p1" }, { id: "p2" }]), "p2", "the remembered project")
  assert.equal(chosenProject(choice, [{ id: "p1" }]), "p1", "a project the bot no longer has")
  assert.equal(chosenProject({ repos: {} }, [{ id: "p1" }, { id: "p2" }]), "p1", "a first visit")
  assert.equal(chosenProject(choice, []), undefined, "no ready project")
})

test("remembered repositories keep the project's order and drop removed paths", () => {
  const choice = { repos: { p1: ["/c", "/a", "/gone"] } }
  assert.deepEqual(
    chosenRepos(choice, "p1", ["/a", "/b", "/c"]),
    ["/a", "/c"],
    "the project's order, without the removed path",
  )
  assert.deepEqual(
    chosenRepos({ repos: { p1: [] } }, "p1", ["/a", "/b"]),
    [],
    "every repository switched off is remembered switched off",
  )
  assert.deepEqual(
    chosenRepos({ repos: { p1: ["/gone"] } }, "p1", ["/a", "/b"]),
    ["/a", "/b"],
    "a set whose repositories all went opens every repository",
  )
  assert.deepEqual(
    chosenRepos(choice, "p2", ["/x"]),
    ["/x"],
    "a project with no record opens every repository",
  )
})

test("toggling a repository keeps the project's order, including an empty set", () => {
  assert.deepEqual(toggleRepo(["/a", "/b", "/c"], ["/a", "/c"], "/b"), ["/a", "/b", "/c"])
  assert.deepEqual(toggleRepo(["/a", "/b"], ["/a", "/b"], "/a"), ["/b"])
  assert.deepEqual(toggleRepo(["/a"], ["/a"], "/a"), [], "every repository can be switched off")
})
