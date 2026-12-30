// The visual gate reads a diff, a flow script and a capture directory, and answers with text a
// person acts on. These tests pin the three readings that can silently lie: a state the flow does
// not capture, a flow a changed route reaches, and a capture filed under the wrong flow.
import assert from "node:assert/strict"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

import {
  addressOf,
  candidates,
  flowNameOf,
  indexShots,
  missingFlows,
  owedStates,
  statesOf,
} from "../../.agents/skills/verify-gots/verify-visual.mjs"

test("a flow's states are the labels its own shots carry", () => {
  const source = `
    await shot("empty")
    await shot('error')
    await shot(\`\${look}-before\`)
    await shot("empty")
    await expectLater()
  `
  assert.deepEqual(statesOf(source), ["empty", "error", "before"])
})

test("rest is shown by every capture, so it is never owed; the rest are owed until captured", () => {
  assert.deepEqual(owedStates(["empty", "error", "limit"]), [
    "loading",
    "warning",
    "long",
    "dark",
    "phone",
    "tablet",
  ])
  // A look suffix names the theme and the width the capture was taken at.
  assert.deepEqual(owedStates(["dark", "phone", "tablet", "loading", "warning", "long"]), [
    "empty",
    "error",
    "limit",
  ])
})

test("a route stands for its fixed leading segment, and for no address at all when it has none", () => {
  assert.equal(addressOf("code"), "/code")
  assert.equal(addressOf("code/:profileId/:projectId"), "/code")
  assert.equal(addressOf("settings/:section?/:botId?/:tab?"), "/settings")
  assert.equal(addressOf("*"), null)
  assert.equal(addressOf(""), null)
})

test("only a registered flow's own script names that flow", () => {
  assert.equal(flowNameOf("app/scripts/e2e/chat.mjs"), "chat")
  assert.equal(flowNameOf("app/scripts/e2e/chat-message.mjs"), "chat-message")
  // A script the registry does not hold, and a script that is not a flow.
  assert.equal(flowNameOf("app/scripts/e2e/lanes.mjs"), null)
  assert.equal(flowNameOf("app/scripts/mock-hermes.mjs"), null)
  assert.equal(flowNameOf("app/src/routes/chat.tsx"), null)
})

const routes = [
  { path: "code", component: "CodePage", module: "@/routes/code" },
  { path: "chat", component: "ChatsPage", module: "@/routes/chats" },
]

const read = (sources) => (path) => {
  const name = path.split("/").pop().replace(/\.mjs$/, "")
  return sources[name] ?? null
}

test("a changed flow script names its flow, and a changed route names the flows that drive it", () => {
  const { flows } = candidates(["app/scripts/e2e/chat.mjs", "app/src/routes/code.tsx"], {
    read: read({
      chat: 'await page.goto(`${app}/code`)',
      "code-list": 'await page.goto(`${app}/code`)',
      panes: 'await page.goto(`${app}/chat`)',
    }),
    routes,
  })
  const named = Object.fromEntries(flows.map((flow) => [flow.flow, flow.named.join(" | ")]))

  assert.match(named.chat, /the flow's own script/)
  assert.match(named["code-list"], /mounted at \/code/)
  // `panes` drives /chat, which the diff does not change.
  assert.equal(named.panes, undefined)
})

test("a hyphenated component a flow mentions is a candidate to read, not a verdict", () => {
  const { flows, unmatched } = candidates(
    ["app/src/components/chat/chat-row.tsx", "app/src/components/item-list.tsx"],
    { read: read({ chat: "const row = page.locator('.chat-row')" }), routes },
  )
  assert.deepEqual(
    flows.map((flow) => ({ flow: flow.flow, mentioned: flow.mentioned })),
    [{ flow: "chat", mentioned: ['app/src/components/chat/chat-row.tsx → "chat-row"'] }],
  )
  // Nothing mentions item-list: a screen this change draws and no flow covers yet.
  assert.deepEqual(unmatched, ["app/src/components/item-list.tsx"])
})

test("a one-word file outside routes names no flow, so it is neither a candidate nor a gap", () => {
  const { flows, unmatched } = candidates(["app/src/lib/db.ts"], {
    read: read({ chat: "db" }),
    routes,
  })
  assert.deepEqual(flows, [])
  assert.deepEqual(unmatched, [])
})

test("a capture is filed under the longest flow it starts with, and a failure shot is not a capture", () => {
  const dir = mkdtempSync(join(tmpdir(), "visual-"))
  for (const name of [
    "chat-message-empty.png",
    "chat-empty.png",
    "chat-phone-dark-before.png",
    "chat-failed.png",
    "notes.txt",
  ])
    writeFileSync(join(dir, name), "")

  const { captures, failed } = indexShots(dir)
  assert.deepEqual(
    captures.map((capture) => `${capture.flow}/${capture.state}`).sort(),
    ["chat-message/empty", "chat/empty", "chat/phone-dark-before"],
  )
  assert.deepEqual(
    failed.map((file) => file.split("/").pop()),
    ["chat-failed.png"],
  )
})

test("a flow that captures a failed state of its own keeps it as a capture, not a crash", () => {
  const dir = mkdtempSync(join(tmpdir(), "visual-"))
  for (const name of ["failed-send-laptop-failed.png", "failed-send-phone-dark-resent.png"])
    writeFileSync(join(dir, name), "")

  // `failed-send` captures a state it calls `failed`; the harness's crash shot is what it is not.
  const labelsOf = (flow) => (flow === "failed-send" ? ["failed", "resent"] : [])
  const { captures, failed } = indexShots(dir, { labelsOf })
  assert.deepEqual(
    captures.map((capture) => `${capture.flow}/${capture.state}`).sort(),
    ["failed-send/laptop-failed", "failed-send/phone-dark-resent"],
  )
  assert.deepEqual(failed, [])
})

test("a flow asked for that wrote nothing is missing, even when others wrote plenty", () => {
  const captures = [{ flow: "chat", state: "empty", file: "chat-empty.png" }]
  assert.deepEqual(missingFlows(["chat", "panes"], captures), ["panes"])
  assert.deepEqual(missingFlows(["chat"], captures), [])
})
