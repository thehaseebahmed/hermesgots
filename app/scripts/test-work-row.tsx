/**
 * A reply's work: a command's card keeps a set height, its first line and its last lines of output,
 * however long either runs; one tap opens it whole beside the chat, or in place where nothing holds
 * that panel.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, type ReactNode } from "react"
import { createRoot } from "react-dom/client"

import type { Step } from "@/chat-next/rows"
import { useCallPanel } from "@/components/call-panel"
import { WorkRow } from "@/components/work-row"
import { click, leave, settle } from "./component-kit"

/** The title and the subtitle a work row's header draws. */
async function header(steps: Step[], done?: boolean) {
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () => root.render(<WorkRow title="Work" steps={steps} done={done} />))
    await settle()
    const spans = [...container.querySelectorAll("button[aria-expanded] span.min-w-0 > span")].map(
      (span) => span.textContent,
    )
    return { title: spans[0], subtitle: spans[1] }
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
}

test("the subtitle names the call still at work in continuous wording, not a later call that finished", async () => {
  const atWork = await header([
    { kind: "command", t: "Running a command", input: "pnpm test", running: true },
    { kind: "read", t: "Read app.log", input: "/tmp/app.log" },
  ])
  assert.equal(atWork.subtitle, "Running a command")
})

test("with no call running, the subtitle keeps the last step's wording rather than Thinking…", async () => {
  const waiting = await header([
    { kind: "command", t: "Ran a command", input: "pnpm test", output: ["ok"], exit: 0 },
  ])
  assert.equal(waiting.subtitle, "Ran a command")
})

const command: Step = {
  kind: "command",
  t: "Ran a command",
  dir: "/opt/data/projects/gots",
  input: "cd app\npnpm install\npnpm test",
  output: Array.from({ length: 30 }, (_, i) => `line ${i}`),
  exit: 1,
}

function Host({ step = command }: { step?: Step }) {
  const calls = useCallPanel()
  return (
    <>
      {calls.wrap(<WorkRow title="Work" steps={[step]} done defaultOpen />)}
      {calls.node}
    </>
  )
}

async function drawn(node: ReactNode, check: (container: HTMLElement) => Promise<void>) {
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () => root.render(node))
    await settle()
    await check(container)
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
}

const card = (container: HTMLElement) =>
  container.querySelector('button[aria-label="Show the whole command"]') as HTMLButtonElement

test("a command's card shows its first line and its last five lines of output", async () => {
  await drawn(<WorkRow title="Work" steps={[command]} done defaultOpen />, async (container) => {
    const text = card(container).textContent ?? ""
    assert.match(text, /cd app/)
    assert.doesNotMatch(text, /pnpm install/, "the rest of the command waits for a tap")
    assert.match(text, /\+2 lines/)
    assert.match(text, /25 earlier lines/)
    assert.match(text, /line 25/)
    assert.match(text, /line 29/)
    assert.doesNotMatch(text, /line 24(?!\d)/)
    assert.match(text, /Exit 1/)
    assert.equal(card(container).querySelector("pre"), null, "nothing scrolls inside the card")
  })
})

test("with no panel to open, a tap opens the card in place", async () => {
  await drawn(<WorkRow title="Work" steps={[command]} done defaultOpen />, async (container) => {
    await act(async () => card(container).click())
    const text = card(container).textContent ?? ""
    assert.match(text, /pnpm install/)
    assert.match(text, /line 0(?!\d)/)
    assert.equal(card(container).getAttribute("aria-expanded"), "true")
  })
})

test("a tap opens the whole command beside the chat, its folder under the title", async () => {
  await drawn(<Host />, async (container) => {
    await act(async () => card(container).click())
    await settle()
    const panel = container.querySelector('[role="dialog"][aria-label="Terminal"]')
    assert.ok(panel, "the panel opens")
    const parts = [...panel.querySelectorAll("h3 > span:first-child")].map((h) => h.textContent)
    assert.deepEqual(parts, ["Command · 3 lines", "Output · 30 lines"])
    const sub = panel.querySelector("header p[title]")
    assert.equal(
      sub?.getAttribute("title"),
      "/opt/data/projects/gots",
      "the folder sits under the title",
    )
    assert.doesNotMatch(panel.textContent ?? "", /Ran a command/)
    assert.match(panel.textContent ?? "", /Exit 1/)
    const out = [...panel.querySelectorAll('[aria-label="Output"] > span')]
    assert.equal(out.length, 30)
    assert.equal(out[0].lastElementChild?.textContent, "line 0")
    assert.equal(out[0].firstElementChild?.textContent, "1")
  })
})

test("output kept only in its last 400 lines says so and isn't numbered", async () => {
  const long: Step = {
    ...command,
    output: Array.from({ length: 400 }, (_, i) => `line ${i + 600}`),
    exit: 0,
  }
  await drawn(<Host step={long} />, async (container) => {
    await act(async () => card(container).click())
    await settle()
    const panel = container.querySelector('[role="dialog"][aria-label="Terminal"]')
    assert.ok(panel, "the panel opens")
    const parts = [...panel.querySelectorAll("h3 > span:first-child")].map((h) => h.textContent)
    assert.deepEqual(parts, ["Command · 3 lines", "Output · last 400 lines"])
    assert.doesNotMatch(panel.textContent ?? "", /Exit/)
    const first = panel.querySelector('[aria-label="Output"] > span')
    assert.equal(first?.childElementCount, 1, "no line number")
  })
})

test("a command with no text shows no Command part", async () => {
  await drawn(<Host step={{ ...command, input: "\n" }} />, async (container) => {
    await act(async () => card(container).click())
    await settle()
    const panel = container.querySelector('[role="dialog"][aria-label="Terminal"]')
    const parts = [...(panel?.querySelectorAll("h3 > span:first-child") ?? [])].map(
      (h) => h.textContent,
    )
    assert.deepEqual(parts, ["Output · 30 lines"])
  })
})

test("a running step shows only its pulsing mark, with no loader inside its card", async () => {
  const running: Step[] = [
    { kind: "command", t: "Running a command", input: "pnpm test", running: true },
    {
      kind: "edit",
      t: "Edited app.ts",
      input: "/repo/app.ts",
      added: 2,
      removed: 1,
      running: true,
      diff: [],
    },
  ]
  await drawn(<WorkRow title="Work" steps={running} />, async (container) => {
    const steps = container.querySelector('[data-slot="work-fold"]') as HTMLElement
    assert.ok(steps, "the running row draws its steps")
    assert.equal(
      steps.querySelector('[data-slot="spinner"]'),
      null,
      "no loader sits inside the steps beside the pulsing mark",
    )
    assert.equal(
      steps.querySelectorAll("li span.animate-pulse").length,
      2,
      "each running step's own mark pulses",
    )
  })
})

const thought: Step = { kind: "thought", t: "Reading the log." }

test("a work row folding for the reply's words keeps its steps until the panel collapses", async () => {
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () => root.render(<WorkRow title="Thinking…" steps={[thought]} />))
    await settle()
    const panel = () => container.querySelector('[data-slot="work-fold"]') as HTMLElement | null
    assert.match(container.textContent ?? "", /Reading the log\./)
    assert.equal(
      container.querySelector("button[aria-expanded]")?.getAttribute("aria-expanded"),
      "true",
    )
    await act(async () =>
      root.render(<WorkRow title="Worked for 2s" sub="1 step" steps={[thought]} done />),
    )
    assert.match(
      container.textContent ?? "",
      /Reading the log\./,
      "the steps stay while the panel collapses",
    )
    assert.equal(panel()?.getAttribute("data-open"), "false", "the panel closes")
    assert.ok(panel()?.hasAttribute("inert"), "the closing steps take no press")
    await leave()
    assert.doesNotMatch(
      container.textContent ?? "",
      /Reading the log\./,
      "the steps go once it has closed",
    )
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})

test("a tap opens a folded work row and folds it shut", async () => {
  await drawn(
    <WorkRow title="Worked for 2s" sub="1 step" steps={[thought]} done />,
    async (container) => {
      const button = container.querySelector("button[aria-expanded]") as HTMLButtonElement
      const panel = () => container.querySelector('[data-slot="work-fold"]') as HTMLElement | null
      assert.equal(button.getAttribute("aria-expanded"), "false")
      assert.doesNotMatch(container.textContent ?? "", /Reading the log\./)
      await click(button)
      assert.match(container.textContent ?? "", /Reading the log\./)
      assert.equal(button.getAttribute("aria-expanded"), "true")
      await click(button)
      assert.match(
        container.textContent ?? "",
        /Reading the log\./,
        "the steps stay while it folds",
      )
      assert.equal(button.getAttribute("aria-expanded"), "false")
      assert.equal(panel()?.getAttribute("data-open"), "false")
      assert.ok(panel()?.hasAttribute("inert"), "the folded steps take no press")
      await leave()
      assert.doesNotMatch(container.textContent ?? "", /Reading the log\./)
      await click(button)
      assert.match(container.textContent ?? "", /Reading the log\./)
      assert.equal(button.getAttribute("aria-expanded"), "true")
      assert.equal(panel()?.getAttribute("data-open"), "true")
      assert.equal(panel()?.hasAttribute("inert"), false)
    },
  )
})

test("reduced motion removes a folding work row's steps at once", async () => {
  const wasReduced = (globalThis as { __reducedMotion?: boolean }).__reducedMotion
  ;(globalThis as { __reducedMotion?: boolean }).__reducedMotion = true
  try {
    await drawn(
      <WorkRow title="Worked for 2s" sub="1 step" steps={[thought]} done />,
      async (container) => {
        const button = container.querySelector("button[aria-expanded]") as HTMLButtonElement
        await click(button)
        assert.match(container.textContent ?? "", /Reading the log\./)
        await click(button)
        assert.doesNotMatch(container.textContent ?? "", /Reading the log\./)
      },
    )
  } finally {
    if (wasReduced === undefined)
      delete (globalThis as { __reducedMotion?: boolean }).__reducedMotion
    else (globalThis as { __reducedMotion?: boolean }).__reducedMotion = wasReduced
  }
})

const six: Step[] = Array.from({ length: 6 }, (_, i) => ({
  kind: "thought",
  t: `Thought number ${i + 1}.`,
}))

test("a long working row keeps its earlier steps hidden while it folds", async () => {
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () => root.render(<WorkRow title="Thinking…" steps={six} />))
    await settle()
    assert.match(container.textContent ?? "", /Show 2 earlier steps/)
    assert.doesNotMatch(container.textContent ?? "", /Thought number 1\./)
    await act(async () =>
      root.render(<WorkRow title="Worked for 2s" sub="6 steps" steps={six} done />),
    )
    assert.match(
      container.textContent ?? "",
      /Show 2 earlier steps/,
      "the hidden steps stay hidden while the panel folds",
    )
    assert.doesNotMatch(container.textContent ?? "", /Thought number 1\./)
    await leave()
    assert.doesNotMatch(container.textContent ?? "", /Thought number 5\./)
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})

const partialCommand: Step = {
  kind: "command",
  t: "Ran a command",
  input: "pnpm test",
  output: ["line 1", "line 2"],
  partial: true,
}

test("a cut result says so only in the whole command's panel, never in the timeline's closed steps", async () => {
  await drawn(<Host step={partialCommand} />, async (container) => {
    assert.doesNotMatch(
      container.textContent ?? "",
      /The rest shows when the reply ends\./,
      "the closed step in the timeline draws no partial note",
    )
    await act(async () => card(container).click())
    await settle()
    const panel = container.querySelector('[role="dialog"][aria-label="Terminal"]')
    if (!panel) throw new Error("the panel opens")
    assert.match(
      panel.textContent ?? "",
      /The rest shows when the reply ends\./,
      "the expanded view says the rest shows when the reply ends",
    )
  })
})

test("closed steps of any tool kind in the timeline draw no partial note", async () => {
  const steps: Step[] = [
    partialCommand,
    {
      kind: "edit",
      t: "Edited app.ts",
      input: "/repo/app.ts",
      diff: [{ k: "add", t: "x", n: 1 }],
      partial: true,
    },
    { kind: "read", t: "Read app.log", input: "app.log", partial: true },
    { kind: "other", t: "Read skill paper", skill: { name: "paper" }, partial: true },
  ]
  await drawn(<WorkRow title="Work" steps={steps} done defaultOpen />, async (container) => {
    assert.doesNotMatch(
      container.textContent ?? "",
      /The rest shows when the reply ends\./,
      "the timeline's closed steps draw no partial note",
    )
  })
})

test("with no panel to open, a cut command expanded in place says the rest shows when the reply ends", async () => {
  await drawn(
    <WorkRow title="Work" steps={[partialCommand]} done defaultOpen />,
    async (container) => {
      assert.doesNotMatch(container.textContent ?? "", /The rest shows when the reply ends\./)
      await act(async () => card(container).click())
      assert.match(container.textContent ?? "", /The rest shows when the reply ends\./)
    },
  )
})

test("a done row closing keeps all its steps until the fold ends", async () => {
  await drawn(
    <WorkRow title="Worked for 9s" sub="6 steps" steps={six} done defaultOpen />,
    async (container) => {
      const button = container.querySelector("button[aria-expanded]") as HTMLButtonElement
      assert.match(container.textContent ?? "", /Thought number 1\./)
      assert.doesNotMatch(container.textContent ?? "", /Show .* earlier steps/)
      await click(button)
      assert.match(
        container.textContent ?? "",
        /Thought number 1\./,
        "the steps stay while the panel folds",
      )
      assert.doesNotMatch(
        container.textContent ?? "",
        /Show .* earlier steps/,
        "no earlier-steps control joins the fold",
      )
      await leave()
      assert.doesNotMatch(container.textContent ?? "", /Thought number 1\./)
    },
  )
})

test("a row a chat's opening read finds over takes its place without folding on screen", async () => {
  const steps: Step[] = [
    { kind: "command", t: "Running a command", input: "pnpm test", running: true },
  ]
  const over: Step[] = [{ kind: "command", t: "Ran a command", input: "pnpm test", exit: 0 }]
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  const fold = () => container.querySelector('[data-slot="work-fold"]')
  try {
    await act(async () => root.render(<WorkRow title="Work" steps={steps} still />))
    assert.equal(fold()?.getAttribute("data-open"), "true", "work under way draws open")
    assert.ok(fold()?.hasAttribute("data-still"), "the fold is told to snap")
    await act(async () => root.render(<WorkRow title="Work" steps={over} done still />))
    assert.equal(fold()?.getAttribute("data-open"), "false", "the finished row is folded")
    assert.equal(
      container.querySelectorAll("ol li").length,
      0,
      "its steps are gone at once rather than kept for a fold",
    )
    await act(async () => root.render(<WorkRow title="Work" steps={over} done still />))
    await act(async () => {
      container
        .querySelector("button[aria-expanded]")!
        .dispatchEvent(new MouseEvent("click", { bubbles: true }))
    })
    assert.equal(fold()?.getAttribute("data-open"), "true", "a tap opens it while the read is out")
    assert.equal(fold()?.hasAttribute("data-still"), false, "and the reader's own tap animates")
    await act(async () => {
      container
        .querySelector("button[aria-expanded]")!
        .dispatchEvent(new MouseEvent("click", { bubbles: true }))
    })
    assert.ok(
      container.querySelectorAll("ol li").length > 0,
      "a tap that closes it folds on screen, steps kept through the fold",
    )
    await act(async () => root.render(<WorkRow key="settled" title="Work" steps={steps} />))
    await act(async () => root.render(<WorkRow key="settled" title="Work" steps={over} done />))
    assert.ok(
      container.querySelectorAll("ol li").length > 0,
      "once the chat is settled, the steps stay through the fold",
    )
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})
