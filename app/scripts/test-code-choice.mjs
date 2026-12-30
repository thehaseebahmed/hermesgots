/**
 * The coding choice the account remembers: two record kinds in one `code` document — the last project
 * a session was started in on a bot, and that project's last set of repositories — merged record by
 * record at each record's own clock, so a device that has never started there still opens on it once
 * the account's document lands. The project is named by the bot alone, so one bot's choice is no
 * other bot's, and the repositories by the project, so a path the project has since lost cannot come
 * back. And the pass that carries them: a deployment too old to know the document is noted and left
 * standing beside the account's others.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  localChoices,
  projectRecordKey,
  rememberedProject,
  reposFor,
  reposRecordKey,
} from "../src/lib/code-choice.ts"
import { mergeDocs } from "../src/lib/merge.ts"
import { quietly } from "../src/lib/report.ts"

/** One row of the device's store: the project record, or a project's repositories record. */
const project = (botId, projectId, at) => ({ id: projectRecordKey(botId), at, projectId })
const repos = (botId, projectId, paths, at) => ({ id: reposRecordKey(botId, projectId), at, paths })

test("a choice is two records, keyed by the bot and the project", () => {
  assert.equal(projectRecordKey("bot-a"), "project:bot-a", "the project record names its bot")
  assert.equal(reposRecordKey("bot-a", "p1"), "repos:bot-a/p1", "the repository record names both")
  assert.deepEqual(
    localChoices([project("bot-a", "p1", 5), repos("bot-a", "p1", ["/a", "/b"], 6)]),
    {
      "project:bot-a": { at: 5, value: { projectId: "p1" } },
      "repos:bot-a/p1": { at: 6, value: { paths: ["/a", "/b"] } },
    },
    "and each row is one record of the document, at the row's own clock",
  )
})

test("two devices' records merge at the later clock, record by record", () => {
  const remote = {
    [projectRecordKey("bot-a")]: { at: 10, value: { projectId: "p1" } },
    [reposRecordKey("bot-a", "p1")]: { at: 20, value: { paths: ["/a"] } },
  }
  const local = {
    [projectRecordKey("bot-a")]: { at: 30, value: { projectId: "p2" } },
    [reposRecordKey("bot-a", "p1")]: { at: 20, value: { paths: ["/a", "/b"] } },
  }
  const { merged, pull, changed } = mergeDocs(remote, local)
  assert.equal(
    merged[projectRecordKey("bot-a")].value.projectId,
    "p2",
    "this device's later start is the account's",
  )
  // An equal clock settles on one record, and it is the same record on every device: the greater
  // value wins, so the device holding the other set adopts the winner rather than the two keeping
  // different answers forever.
  const repos = reposRecordKey("bot-a", "p1")
  assert.deepEqual(
    merged[repos].value.paths,
    ["/a"],
    "an equal clock keeps the document's set, because that value sorts above this device's",
  )
  assert.deepEqual(
    pull.map(([id]) => id),
    [repos],
    "and the device holding the losing set pulls the winner",
  )

  const swapped = mergeDocs(
    { [repos]: { at: 20, value: { paths: ["/a", "/b"] } } },
    { [repos]: { at: 20, value: { paths: ["/a"] } } },
  )
  assert.deepEqual(
    swapped.merged[repos].value.paths,
    ["/a"],
    "the two devices settle on the same set whichever side holds it",
  )
  assert.deepEqual(swapped.pull, [], "and the device already holding it pulls nothing")

})

test("one bot's record does not disturb another's", () => {
  const remote = { [projectRecordKey("bot-b")]: { at: 50, value: { projectId: "p9" } } }
  const local = { [projectRecordKey("bot-a")]: { at: 60, value: { projectId: "p1" } } }
  const { merged } = mergeDocs(remote, local)
  assert.equal(
    merged[projectRecordKey("bot-b")].value.projectId,
    "p9",
    "the other bot's start stands",
  )
  assert.equal(merged[projectRecordKey("bot-a")].value.projectId, "p1", "beside this one's")
  assert.equal(
    rememberedProject([project("bot-a", "p1", 60)], "bot-b"),
    undefined,
    "and a bot with no record of its own remembers no project of another's",
  )
})

test("a record this build does not know survives a write", () => {
  const remote = {
    "review:bot-a": { at: 5, value: { mode: "strict" } },
    [projectRecordKey("bot-a")]: { at: 5, value: { projectId: "p1" } },
  }
  const local = { [projectRecordKey("bot-a")]: { at: 9, value: { projectId: "p2" } } }
  const { merged, changed } = mergeDocs(remote, local)
  assert.deepEqual(
    merged["review:bot-a"],
    { at: 5, value: { mode: "strict" } },
    "a coding setting a newer build wrote is a record this one cannot read, and does not drop",
  )
  assert.equal(changed, true, "while this device's own record is the one written back")
})

test("a remembered project the bot no longer has opens on nothing", () => {
  const rows = [project("bot-a", "p1", 5)]
  assert.equal(rememberedProject(rows, "bot-a"), "p1", "the bot's last start, where it can open")
  assert.equal(
    rememberedProject(rows, "bot-a", (id) => id !== "p1"),
    undefined,
    "a project the bot has lost is no opening pick",
  )
  assert.equal(
    rememberedProject(rows, "bot-a", () => false),
    undefined,
    "and neither is one that cannot take a session",
  )
})

test("the repositories open on the remembered set, narrowed to what the project has now", () => {
  const rows = [repos("bot-a", "p1", ["/site", "/app"], 5)]
  assert.deepEqual(
    reposFor(rows, "bot-a", "p1", ["/app", "/site", "/docs"]),
    ["/app", "/site"],
    "in the project's own order, never the remembered one",
  )
  assert.deepEqual(
    reposFor(rows, "bot-a", "p1", ["/app", "/docs"]),
    ["/app"],
    "a path the project no longer has is dropped, not resurrected",
  )
  assert.deepEqual(
    reposFor(rows, "bot-a", "p1", ["/docs", "/lib"]),
    ["/docs", "/lib"],
    "and when none of them is left, the list opens on every one the project has",
  )
  assert.deepEqual(
    reposFor([], "bot-a", "p1", ["/app"]),
    ["/app"],
    "a project never started opens on every repository",
  )
  assert.deepEqual(
    reposFor(rows, "bot-a", "p2", ["/app"]),
    ["/app"],
    "and so does a project of the same bot with no record of its own",
  )
})

test("a deployment that refuses the code document leaves the other documents' pass standing", async () => {
  const noted = []
  const debug = console.debug
  console.debug = (...args) => noted.push(args.join(" "))
  try {
    let carried = false
    await Promise.all([
      Promise.reject(new Error("Unknown document")).catch(quietly("Syncing the coding choices")),
      Promise.resolve().then(() => {
        carried = true
      }),
    ])
    assert.equal(noted.length, 1, "the refusal is noted")
    assert.equal(
      noted[0],
      "[gots] Syncing the coding choices failed: Error: Unknown document",
      "in the deployment's own words, at the pass that met it",
    )
    assert.equal(carried, true, "and the pass beside it still runs, its answer standing")

    noted.length = 0
    await Promise.resolve().catch(quietly("Syncing the coding choices"))
    assert.equal(noted.length, 0, "a deployment that knows the document notes nothing")
  } finally {
    console.debug = debug
  }
})
