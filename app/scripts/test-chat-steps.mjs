// What each step of a reply's work shows when its block is open: a command's input and output, an
// edit's diff, and what is left when Hermes trimmed a result or the stream cut it short.
import assert from "node:assert/strict"
import test from "node:test"

import {
  callStep,
  itemOf,
  lineDiff,
  MAX_SKILL_CHARS,
  thoughtStep,
  unifiedLines,
} from "../src/chat-next/steps.ts"

const tool = (fields) => ({
  toolCallId: "1",
  status: "completed",
  startedAt: 0,
  label: "",
  ...fields,
})

test("a command shows what ran, the end of what it printed, and its exit code", () => {
  const lines = Array.from({ length: 500 }, (_, i) => `line ${i}`).join("\n")
  const step = callStep(
    {
      id: "1",
      name: "terminal",
      arguments: '{"command":"make"}',
      result: JSON.stringify({ output: lines, exit_code: 2 }),
    },
    tool({ tool: "terminal", label: "make", status: "failed" }),
    "Ran a command",
  )
  assert.equal(step.kind, "command")
  assert.equal(step.input, "make")
  assert.equal(step.exit, 2)
  assert.equal(step.failed, true)
  assert.equal(step.output.length, 400)
  assert.equal(step.output.at(-1), "line 499")
})

test("a command keeps the working directory it was given, for the whole call to show", () => {
  const step = callStep(
    {
      id: "1",
      name: "terminal",
      arguments: '{"command":"ls","workdir":"/opt/data/projects/gots","timeout":60}',
      result: JSON.stringify({ output: "app", exit_code: 0 }),
    },
    tool({ tool: "terminal", label: "ls" }),
    "Ran a command",
  )
  assert.equal(step.dir, "/opt/data/projects/gots")
  const bare = callStep(
    { id: "1", name: "terminal", arguments: '{"command":"ls","workdir":""}' },
    tool({ tool: "terminal", label: "ls" }),
    "Ran a command",
  )
  assert.equal(bare.dir, undefined)
})

test("a running command shows only what it runs; the host sends its output at the end", () => {
  const step = callStep(
    { id: "1", name: "terminal", label: "sleep 9" },
    tool({ tool: "terminal", label: "sleep 9", status: "running" }),
    "Running a command",
  )
  assert.deepEqual(step, {
    kind: "command",
    t: "Running a command",
    running: true,
    input: "sleep 9",
  })
})

test("an output Hermes cleared says so rather than showing the notice", () => {
  const step = callStep(
    {
      id: "1",
      name: "terminal",
      arguments: '{"command":"du -sh"}',
      result: "[terminal] ran du -sh (2,204 chars result)",
    },
    tool({ tool: "terminal", label: "du -sh" }),
    "Ran a command",
  )
  assert.equal(step.trimmed, true)
  assert.equal(step.output, undefined)
})

test("a live result cut at 500 characters keeps what came and is marked partial", () => {
  const cut =
    JSON.stringify({ success: true, diff: "@@ -1 +1 @@\n-a\n+b\n+c" }).slice(0, 40) + "..."
  const step = callStep(
    {
      id: "1",
      name: "patch",
      arguments: '{"path":"/x/a.ts","old_string":"a","new_string":"b\\nc"}',
      result: cut,
    },
    tool({ tool: "patch", label: "/x/a.ts" }),
    "Edited a.ts",
  )
  assert.equal(step.partial, true)
  assert.deepEqual(step.diff, [{ k: "del", t: "a", n: 1 }])
})

test("an edit with no diff in its result is worked out from the strings it swapped", () => {
  assert.deepEqual(lineDiff("one\ntwo\nthree", "one\n2\nthree"), [
    { k: "ctx", t: "one" },
    { k: "del", t: "two" },
    { k: "add", t: "2" },
    { k: "ctx", t: "three" },
  ])
})

test("a new file's text is all added lines, and the counts come with it", () => {
  const step = callStep(
    {
      id: "1",
      name: "write_file",
      arguments: JSON.stringify({ path: "/x/n.md", content: "# Hi\nthere\n" }),
    },
    tool({ tool: "write_file", label: "/x/n.md", added: 2, removed: 0 }),
    "Created n.md",
  )
  assert.equal(step.kind, "edit")
  assert.equal(step.input, "/x/n.md")
  assert.deepEqual(step.diff, [
    { k: "add", t: "# Hi", n: 1 },
    { k: "add", t: "there", n: 2 },
  ])
  assert.equal(step.added, 2)
})

test("a failed edit shows no diff, since nothing changed", () => {
  const step = callStep(
    {
      id: "1",
      name: "patch",
      arguments: '{"path":"/x/a.ts","old_string":"a","new_string":"b"}',
      result: '{"success":false,"error":"no match"}',
    },
    tool({ tool: "patch", label: "/x/a.ts", status: "failed", error: "no match" }),
    "Edited a.ts",
  )
  assert.equal(step.diff, undefined)
  assert.equal(step.error, "no match")
})

test("a unified diff drops its headers, numbers its lines and marks the gap between hunks", () => {
  assert.deepEqual(
    unifiedLines(
      "--- a/f\n+++ b/f\n@@ -1 +1 @@\n-a\n+b\n@@ -9,3 +10,4 @@\n c\n-d\n+e\n+f\n g\n\\ No newline at end of file\n",
    ),
    [
      { k: "del", t: "a", n: 1 },
      { k: "add", t: "b", n: 1 },
      { k: "gap", t: "" },
      { k: "ctx", t: "c", n: 10 },
      { k: "del", t: "d", n: 10 },
      { k: "add", t: "e", n: 11 },
      { k: "add", t: "f", n: 12 },
      { k: "ctx", t: "g", n: 13 },
    ],
  )
})

test("a diff with no hunk head leaves its lines unnumbered", () => {
  assert.deepEqual(unifiedLines("-a\n+b\n"), [
    { k: "del", t: "a" },
    { k: "add", t: "b" },
  ])
})

test("a thought keeps its own words, and a folded read names the file", () => {
  assert.deepEqual(thoughtStep("  Hmm.\n"), { kind: "thought", t: "Hmm." })
  assert.equal(itemOf({ kind: "read", t: "Read a.ts", input: "/src/a.ts" }), "a.ts")
  assert.equal(itemOf({ kind: "search", t: "Searched code", input: "setCookie" }), "“setCookie”")
})

test("a V4A patch shows every file it touched, a gap between each", () => {
  const diff = [
    "--- a/src/a.ts",
    "+++ b/src/a.ts",
    "@@ -1,1 +1,1 @@",
    "-old",
    "+new",
    "--- /dev/null",
    "+++ b/src/b.ts",
    "+made",
  ].join("\n")
  const step = callStep(
    {
      id: "1",
      name: "patch",
      arguments: JSON.stringify({ mode: "patch", patch: "*** Begin Patch\n*** End Patch" }),
      result: JSON.stringify({ success: true, diff, files_modified: ["src/a.ts"] }),
    },
    tool({ tool: "patch", label: "src/a.ts" }),
    "Edited 2 files",
  )
  assert.deepEqual(
    step.diff.map((line) => line.k),
    ["del", "add", "gap", "add"],
  )
})

test("a V4A patch that failed part way still shows the files it changed", () => {
  const step = callStep(
    {
      id: "1",
      name: "patch",
      arguments: JSON.stringify({ mode: "patch", patch: "*** Begin Patch\n*** End Patch" }),
      result: JSON.stringify({
        success: false,
        diff: "--- a/x.ts\n+++ b/x.ts\n@@ -3,1 +3,1 @@\n-a\n+b",
        error: "Could not find context in y.ts",
      }),
    },
    tool({
      tool: "patch",
      label: "x.ts",
      status: "failed",
      error: "Could not find context in y.ts",
    }),
    "Edited x.ts",
  )
  assert.equal(step.diff.length, 2)
  assert.equal(step.error, "Could not find context in y.ts")
})

test("a batch of skill edits shows each edit's diff, as Hermes's skill tool gives none", () => {
  const step = callStep(
    {
      id: "1",
      name: "skill_manage",
      arguments: JSON.stringify({
        operations: [
          {
            action: "patch",
            name: "litellm-proxy-maintenance",
            file_path: "references/latency-benchmarking.md",
            old_string: "## Reading the result",
            new_string: "## What makes it better\n\nWorkers.\n\n## Reading the result",
          },
          {
            action: "write_file",
            name: "litellm-proxy-maintenance",
            file_path: "scripts/a.sh",
            file_content: "echo hi",
          },
        ],
      }),
      result: JSON.stringify({ success: true, message: "Applied 2 operations" }),
    },
    tool({ tool: "skill_manage", label: "" }),
    "Updated a skill",
  )
  assert.equal(step.kind, "edit")
  assert.equal(
    step.input,
    "litellm-proxy-maintenance/references/latency-benchmarking.md and 1 more",
  )
  assert.deepEqual(
    step.diff.map((line) => line.k),
    ["add", "add", "add", "add", "ctx", "gap", "add"],
  )
  assert.equal(step.added, 5)
  assert.equal(step.removed, 0)
})

test("one skill patch, not in a batch, shows its diff too", () => {
  const step = callStep(
    {
      id: "1",
      name: "skill_manage",
      arguments: JSON.stringify({
        action: "patch",
        name: "notes",
        old_string: "a",
        new_string: "b",
      }),
      result: JSON.stringify({ success: true, message: "Patched" }),
    },
    tool({ tool: "skill_manage", label: "notes" }),
    "Updated a skill",
  )
  assert.equal(step.input, "notes/SKILL.md")
  assert.deepEqual(step.diff, [
    { k: "del", t: "a" },
    { k: "add", t: "b" },
  ])
})

test("deleting a skill changes no lines, so it stays a plain step", () => {
  const step = callStep(
    {
      id: "1",
      name: "skill_manage",
      arguments: JSON.stringify({ action: "delete", name: "notes" }),
      result: JSON.stringify({ success: true, message: "Deleted" }),
    },
    tool({ tool: "skill_manage", label: "notes" }),
    "Updated a skill",
  )
  assert.equal(step.kind, "other")
  assert.equal(step.diff, undefined)
})

const viewed = (result, fields = {}) =>
  callStep(
    { id: "1", name: "skill_view", arguments: '{"name":"canvas-craft"}', result },
    tool({ tool: "skill_view", label: "canvas-craft", ...fields }),
    "Read a skill",
  )

test("a skill read keeps its name and its text, without the SKILL.md frontmatter", () => {
  const content =
    "---\nname: canvas-craft\ndescription: how to build a page\n---\n# Canvas craft\n\nBody."
  const step = viewed(JSON.stringify({ success: true, name: "canvas-craft", content }))
  assert.deepEqual(step.skill, { name: "canvas-craft", text: "# Canvas craft\n\nBody." })
  assert.equal(step.partial, undefined)
  assert.deepEqual(viewed("# Plain\n\nText").skill, {
    name: "canvas-craft",
    text: "# Plain\n\nText",
  })
})

test("a skill read with no text yet, or a trimmed one, keeps only its name", () => {
  assert.deepEqual(viewed(undefined, { status: "running" }).skill, { name: "canvas-craft" })
  assert.deepEqual(viewed("[Old tool output cleared to save context]").skill, {
    name: "canvas-craft",
  })
})

test("a cut skill read is marked partial, and a failed one never shows its error as the skill", () => {
  const whole = JSON.stringify({
    success: true,
    content: "# Canvas craft\n\n" + "Words. ".repeat(80),
  })
  const cut = viewed(`${whole.slice(0, 480)}...`)
  assert.equal(cut.partial, true)
  assert.ok(cut.skill.text.startsWith("# Canvas craft"))
  const failed = viewed("Error: Skill 'canvas-craft' not found", { status: "failed" })
  assert.deepEqual(failed.skill, { name: "canvas-craft" })
})

test("a long skill keeps only its start, marked as going on", () => {
  const step = viewed(JSON.stringify({ content: "x".repeat(MAX_SKILL_CHARS + 10) }))
  assert.equal(step.skill.text.length, MAX_SKILL_CHARS)
  assert.equal(step.skill.cut, true)
})
