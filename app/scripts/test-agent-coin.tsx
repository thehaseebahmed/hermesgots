/**
 * A Claude or Codex bot's coin: its agent's own outline, drawn by `BotCoin` with its eyes on that
 * outline's eye line and, for Claude's terminal, a title bar of three dots. The face maker for such
 * a bot has no Shape row, and what it saves never carries the outline.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { BotCoin } from "@/components/bot-coin"
import { AGENT_OUTLINES, TERMINAL_BAR, TERMINAL_DOTS } from "@/components/coin"
import { FaceMaker } from "@/components/face-maker"
import { faceOf, type Face } from "@/lib/face"
import { click, mount } from "./component-kit"

const plain: Face = { hue: 50, tone: "solid", lobes: 9, turn: 0.2, eyes: "pill", finish: "clay" }
const claude = faceOf(plain, "claude-bot", "claude")
const codex = faceOf(plain, "codex-bot", "codex")

/** The paths a coin draws, by their `d`. */
const paths = (svg: Element | null) =>
  [...(svg?.querySelectorAll("path") ?? [])].map((p) => p.getAttribute("d"))

/** The middle of each eye, from the rects in the coin's eye group. */
const eyeLines = (svg: Element | null) =>
  [...(svg?.querySelectorAll(".bc-lid rect") ?? [])].map((rect) => {
    const y = Number(rect.getAttribute("y"))
    const h = Number(rect.getAttribute("height"))
    return Math.round((y + h / 2) * 10) / 10
  })

test("a Claude coin is a terminal with a dotted title bar, its eyes under the bar", async () => {
  await mount(<BotCoin face={claude} label="Claude" still />, async () => {
    const svg = document.querySelector("svg.bc")
    assert.ok(paths(svg).includes(AGENT_OUTLINES.terminal.d), "the body is the terminal outline")
    assert.ok(paths(svg).includes(TERMINAL_BAR), "the title bar is drawn")
    const dots = [...(svg?.querySelectorAll("circle") ?? [])].map((c) =>
      Number(c.getAttribute("cx")),
    )
    assert.deepEqual(dots, TERMINAL_DOTS, "three dots sit in the bar")
    assert.deepEqual(eyeLines(svg), [AGENT_OUTLINES.terminal.eyeY, AGENT_OUTLINES.terminal.eyeY])
  })
})

test("a Codex coin is a dewdrop with no title bar, its eyes on the drop's own line", async () => {
  await mount(<BotCoin face={codex} label="Codex" still />, async () => {
    const svg = document.querySelector("svg.bc")
    assert.ok(paths(svg).includes(AGENT_OUTLINES.dewdrop.d), "the body is the dewdrop outline")
    assert.equal(paths(svg).includes(TERMINAL_BAR), false)
    assert.deepEqual(eyeLines(svg), [AGENT_OUTLINES.dewdrop.eyeY, AGENT_OUTLINES.dewdrop.eyeY])
  })
})

test("a Hermes coin keeps its lobed disc and its usual eye line", async () => {
  await mount(<BotCoin face={plain} label="Hermes" still />, async () => {
    const svg = document.querySelector("svg.bc")
    assert.equal(paths(svg).includes(AGENT_OUTLINES.terminal.d), false)
    assert.equal(paths(svg).includes(TERMINAL_BAR), false)
    assert.deepEqual(eyeLines(svg), [22.4, 22.4])
  })
})

test("an agent bot's face maker has no Shape row and saves no outline", async () => {
  const saved: Face[] = []
  await mount(
    <FaceMaker
      name="Codex"
      face={codex}
      others={[]}
      onSave={(face) => saved.push(face)}
      onCancel={() => undefined}
    />,
    async () => {
      assert.equal(document.querySelector('[role="radiogroup"][aria-label="Shape"]'), null)
      assert.ok(document.querySelector('[role="radiogroup"][aria-label="Eyes"]'))
      assert.ok(document.querySelector('[role="radiogroup"][aria-label="Finish"]'))
      await click(document.querySelector('[role="radio"][aria-label="Glass"]'))
      await click([...document.querySelectorAll("button")].find((b) => b.textContent === "Save")!)
    },
  )
  assert.equal(saved.length, 1)
  assert.equal(saved[0].finish, "glass", "the finish is the owner's to change")
  assert.equal("shape" in saved[0], false, "the outline is never saved")
})

test("a Hermes bot's face maker still offers its shapes", async () => {
  await mount(
    <FaceMaker
      name="Hermes"
      face={plain}
      others={[]}
      onSave={() => undefined}
      onCancel={() => undefined}
    />,
    async () => {
      assert.ok(document.querySelector('[role="radiogroup"][aria-label="Shape"]'))
    },
  )
})
