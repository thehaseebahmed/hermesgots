import assert from "node:assert/strict"
import test from "node:test"

import {
  basePrompt,
  planPrompt,
  sessionPrompt,
  turnInstructions,
  workspacePrompt,
} from "../src/prompts/gots.ts"

const workspace = {
  branch: "gots/calm-otter-1234",
  repos: [{ name: "acme/app", path: "/work/app", branch: "gots/calm-otter-1234" }],
  filesDir: "/home/me/.gots/profiles/default/files/gots-p1",
}

test("the base prompt speaks to Claude Code, in its own tools", () => {
  const text = basePrompt()
  assert.ok(text.startsWith("# You are Gots!"))
  assert.match(text, /running on Claude Code through the Gots CLI/)
  assert.match(text, /`TodoWrite`/)
  assert.match(text, /`gh pr create --draft`/)
  assert.match(text, /MEDIA:\/Users\/me\/app\/shots\/home\.png/)
  // No Hermes tool or identity leaks into the Claude host's prompt.
  assert.doesNotMatch(text, /Hermes Agent|library_add|todo_list|`pull_request`/)
  // Fixed text: no session facts live above Current Session.
  assert.doesNotMatch(text, /## Current Session|calm-otter/)
})

test("plan mode's shape is told with ExitPlanMode and AskUserQuestion", () => {
  const plan = planPrompt()
  assert.ok(plan.startsWith("## Plan mode"))
  assert.match(plan, /AskUserQuestion/)
  assert.match(plan, /ExitPlanMode/)
  assert.match(plan, /# Plan: <short title>/)
  assert.match(plan, /## Risks and assumptions/)

  // Fixed text in the base prompt: the same instructions in every mode, so a mode change never
  // restarts Claude Code's warm session.
  assert.ok(basePrompt().includes(plan))
  const auto = workspacePrompt(workspace)
  assert.ok(auto.includes("## Plan mode"))
  assert.ok(auto.indexOf("## Plan mode") < auto.indexOf("## Current Session"))
})

test("session facts name the worktree and files folder last", () => {
  const facts = sessionPrompt(workspace)
  assert.ok(facts.startsWith("## Current Session"))
  assert.match(
    facts,
    /You are working in a git worktree of acme\/app at \/work\/app \(branch gots\/calm-otter-1234\)\. Keep all work inside it\./,
  )
  assert.match(facts, /\/home\/me\/\.gots\/profiles\/default\/files\/gots-p1/)
  assert.match(facts, /`MEDIA:`/)

  const many = sessionPrompt({
    ...workspace,
    repos: [
      { name: "acme/app", path: "/work/app", branch: "gots/calm-otter-1234" },
      { name: "acme/lib", path: "/work/lib", branch: "gots/calm-otter-1234" },
    ],
  })
  assert.match(many, /branch gots\/calm-otter-1234/)
  assert.match(many, /- acme\/app at \/work\/app \(your current directory\)/)
  assert.match(many, /- acme\/lib at \/work\/lib/)
})

test("a turn's append is the base prompt, then memory, then session facts", () => {
  const memory = "# Your memory\n\nDeploys go out on Fridays."
  const text = turnInstructions(workspace, memory)
  assert.ok(text.startsWith(basePrompt()))
  const at = text.indexOf(memory)
  assert.ok(at > basePrompt().length)
  assert.ok(at < text.indexOf("## Current Session"))
  assert.ok(text.endsWith(sessionPrompt(workspace)))
})
