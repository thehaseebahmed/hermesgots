/**
 * What docks in the composer's place while the bot waits: a question's Skip and the choice Hermes
 * recommends, and the approval answers offered when the host names none.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { PromptDock, type PromptAnswer } from "@/components/prompt-dock"
import type { Waiting } from "@/chat-next/state"
import { click, find, mount } from "./component-kit"

const base = { run: "r1", promptId: "p1", generation: 0 }
const button = (text: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.includes(text)) ?? null
const ONE_LINE = /(^|\s)(whitespace-nowrap|text-nowrap|truncate)(\s|$)/
const FIXED_HEIGHT = /(^|\s)h-(\d|\[)/

test("a question shows Hermes's recommended choice and can be skipped", async () => {
  const answers: PromptAnswer[] = []
  const waiting: Waiting = {
    kind: "question",
    ...base,
    question: "Which colour?",
    choices: ["Red", "Blue"],
    recommended: "Red",
    multiSelect: false,
  }
  await mount(
    <PromptDock
      botName="Scout"
      waiting={waiting}
      onAnswer={(answer) => answers.push(answer)}
      onOwnWords={() => undefined}
    />,
    async () => {
      assert.equal(button("Red")?.textContent, "RedRecommended")
      assert.equal(button("Blue")?.textContent, "Blue")
      await click(button("Skip"))
      assert.deepEqual(answers, [{ value: "", text: "You skipped this one" }])
    },
  )
})

test("a long choice wraps inside a growing row", async () => {
  const long =
    "Open the saved shelf item from last week and read out its summary first so I can pick the right one"
  const waiting: Waiting = {
    kind: "question",
    ...base,
    question: "Which file should I open?",
    choices: ["Open the newest match", long],
    multiSelect: false,
  }
  await mount(
    <PromptDock
      botName="Scout"
      waiting={waiting}
      onAnswer={() => undefined}
      onOwnWords={() => undefined}
    />,
    async () => {
      const row = button(long)
      if (!row) throw new Error("the choice is a control")
      assert.ok(!FIXED_HEIGHT.test(row.className), "the choice row can grow with its words")
      const words = [...row.querySelectorAll("span")].find((el) => el.textContent === long)
      if (!words) throw new Error("the choice draws its words")
      for (let at: Element | null = words; at && at !== row.parentElement; at = at.parentElement)
        assert.ok(!ONE_LINE.test(at.getAttribute("class") ?? ""), "the choice words may wrap")
    },
  )
})

test("an approval whose host names no answers offers Allow once and Don't allow", async () => {
  const waiting: Waiting = { kind: "approval", ...base, command: "rm -rf build", choices: [] }
  await mount(
    <PromptDock
      botName="Scout"
      waiting={waiting}
      onAnswer={() => undefined}
      onOwnWords={() => undefined}
    />,
    async () => {
      assert.ok(button("Allow once"))
      assert.ok(button("Don’t allow"))
      assert.equal(button("Allow in this chat"), null)
      assert.equal(button("Always allow"), null)
      assert.equal(find("code")?.textContent, "rm -rf build", "the command is always in sight")
      assert.ok(find("section"))
    },
  )
})

test("the host's new approval context reaches the docked card", async () => {
  const why = "Asked because approvals are set to Manual and no saved approval covers this."
  const waiting: Waiting = {
    kind: "approval",
    ...base,
    command: "rm -rf node_modules && pnpm install",
    description: "Delete the app’s packages and download them again",
    choices: ["once", "deny"],
    why,
    runsOn: "device",
    boundary: {
      host: "device",
      availability: "verified",
      mounts: { scope: "device" },
      network: { policy: "unrestricted" },
    },
    effect: {
      action: "send",
      recipients: ["alice@example.com"],
      account: "work@example.com",
      reversible: false,
    },
  }
  await mount(
    <PromptDock
      botName="Scout"
      waiting={waiting}
      onAnswer={() => undefined}
      onOwnWords={() => undefined}
    />,
    async () => {
      assert.equal(
        find("code")?.textContent,
        "rm -rf node_modules && pnpm install",
        "the command is always shown, with no toggle",
      )
      assert.equal(button("Show the command"), null)
      assert.equal(button("Hide the command"), null)
      assert.equal(
        find('[data-slot="approval-effect"]')?.textContent,
        "Sends to alice@example.com as work@example.com · can’t be undone",
        "the effect stays on the card",
      )
      assert.equal(find('[data-slot="approval-why"]'), null, "why waits behind one tap")
      const trigger = button("Why this?")
      assert.ok(trigger)
      await click(trigger)
      const sheet = find('[role="dialog"]')
      if (!sheet) throw new Error("the sheet opens on Why this?")
      assert.match(sheet.textContent ?? "", new RegExp(why))
      const rows = [...document.querySelectorAll('[data-slot="approval-fact"]')].map(
        (row) => row.textContent,
      )
      assert.deepEqual(rows, [
        "Runs onYour computer",
        "FilesYour computer’s files",
        "NetworkUnrestricted",
      ])
      assert.ok(button("Allow once"))
      assert.ok(button("Don’t allow"))
      assert.equal(
        button("Always allow"),
        null,
        "Always is not offered when the host does not offer it",
      )
      assert.equal(button("Allow in this chat"), null)
    },
  )
})

test("an unavailable machine warns on the card and still has Details", async () => {
  const waiting: Waiting = {
    kind: "approval",
    ...base,
    command: "rm -rf /var/log/app",
    choices: ["once", "deny"],
    runsOn: "device",
    boundary: {
      host: "device",
      availability: "unavailable",
      mounts: { scope: "device" },
      network: { policy: "unrestricted" },
    },
  }
  await mount(
    <PromptDock
      botName="Scout"
      waiting={waiting}
      onAnswer={() => undefined}
      onOwnWords={() => undefined}
    />,
    async () => {
      assert.equal(
        find('[data-slot="approval-unavailable"]')?.textContent,
        "That machine is unavailable right now",
      )
      const trigger = button("Details")
      assert.ok(trigger, "a host with facts but no why still offers the sheet")
      await click(trigger)
      const sheet = find('[role="dialog"]')
      if (!sheet) throw new Error("the sheet opens on Details")
      assert.match(sheet.textContent ?? "", /Runs onYour computer/)
    },
  )
})

test("an approval from an older host draws the card it always did", async () => {
  const waiting: Waiting = {
    kind: "approval",
    ...base,
    command: "rm -rf build",
    description: "Delete the old build",
    choices: ["once", "session", "always", "deny"],
  }
  await mount(
    <PromptDock
      botName="Scout"
      waiting={waiting}
      onAnswer={() => undefined}
      onOwnWords={() => undefined}
    />,
    async () => {
      assert.equal(find('[data-slot="approval-context"]'), null)
      assert.equal(find('[data-slot="approval-why"]'), null)
      assert.equal(find('[data-slot="approval-effect"]'), null)
      assert.equal(find('[data-slot="approval-unavailable"]'), null)
      assert.equal(button("Why this?"), null)
      assert.equal(button("Details"), null)
      assert.equal(find("code")?.textContent, "rm -rf build", "the command shows without a tap")
      assert.ok(button("Allow once"))
      assert.ok(button("Allow in this chat"))
      assert.ok(button("Always allow"))
      assert.ok(button("Don’t allow"))
    },
  )
})
