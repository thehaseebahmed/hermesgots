/**
 * A closed ```mermaid fence draws its diagram where the fence stood, in the code block's own frame:
 * the label, the Copy code control and the source it holds while the drawing is on its way. A fence
 * mermaid cannot draw here settles on its source and one quiet line, and the four shapes that are
 * code — an indented one, a list item's, one inside another fence, one whose closer has yet to
 * arrive — stay code.
 *
 * jsdom has no layout and mermaid measures a diagram with `getBBox`, so this tier pins the frame, the
 * source that stands in the drawing's place and the failure it settles on; the drawing itself is the
 * browser's, and the captures show it.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { act } from "react"

import { BotText, MyBubble } from "@/components/chat-parts"
import { DiagramPreview } from "@/components/diagram"
import { Markdown } from "@/components/markdown"
import { absent, click, find, leave, mount, until } from "./component-kit"

const realClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")

afterEach(() => {
  if (realClipboard) Object.defineProperty(navigator, "clipboard", realClipboard)
  else delete (navigator as { clipboard?: unknown }).clipboard
})

function clipboardCapture() {
  const written: string[] = []
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async (text: string) => {
        written.push(text)
      },
    },
  })
  return written
}

const SOURCE = ["graph TD", "  A --> B"].join("\n")
const REPLY = ["Here it is:", "", "```mermaid", SOURCE, "```", "", "And after."].join("\n")

const frame = () => find('[data-slot="diagram"]')
const line = () => find('[data-slot="diagram-line"]')
const codeBlocks = () => document.querySelectorAll('[data-slot="code-block"]')

test("a closed fence draws its frame where the fence stood", async () => {
  await mount(<BotText text={REPLY} />, async () => {
    const drawn = frame()
    if (!drawn) throw new Error("the fence drew no frame")
    assert.equal(drawn.querySelector("span")?.textContent, "mermaid", "labelled by what it holds")
    assert.equal(codeBlocks().length, 0, "and not as a block of code")
    const words = find('[data-slot="markdown"]')?.textContent ?? ""
    assert.ok(words.includes("Here it is:"), "the words above it still draw")
    assert.ok(words.includes("And after."), "and the words below it")
    assert.ok(!words.includes("```"), `and not the fence that held it (${words})`)
  })
})

test("the source waits in the frame, at the measure a code block reads it at", async () => {
  await mount(<BotText text={REPLY} />, async () => {
    const pre = frame()?.querySelector("pre")
    if (!pre) throw new Error("the frame holds no source")
    assert.equal(pre.textContent, SOURCE, "holding the source, whole, so its arrival moves nothing")
    assert.ok(pre.className.includes("font-code"), `in the code face (${pre.className})`)
    assert.ok(pre.className.includes("text-[13px]"), "and at the code block's measure")
  })
})

test("a fence mermaid cannot draw settles on its source and one quiet line", async () => {
  await mount(<BotText text={REPLY} />, async () => {
    await until(() => line() !== null, "the fence to settle on its source")
    const drawn = frame()
    assert.equal(drawn?.querySelector("pre")?.textContent, SOURCE, "the source is what is drawn")
    assert.ok(drawn?.querySelector('[aria-label="Copy code"]'), "with the control it always had")
    const said = line()?.textContent ?? ""
    assert.ok(said.length > 0 && said.length < 80, `one quiet line (${said})`)
    assert.ok(
      !/\bat \S+:\d+:\d+|(?:Type|Reference|Syntax|Range)Error|undefined|\[object/.test(said),
      `and never a stack trace (${said})`,
    )
  })
})

test("the frame's copy control copies the fence's source and nothing else", async () => {
  const written = clipboardCapture()
  await mount(<BotText text={REPLY} />, async () => {
    await click(frame()?.querySelector('[aria-label="Copy code"]') ?? null)
    assert.deepEqual(written, [SOURCE], "the source alone, with no fences around it")
  })
})

const STAYS_CODE = [
  { what: "an info string that is not exactly mermaid", text: "```mermaid extra\ngraph TD\n```" },
  { what: "an indented fence", text: "  ```mermaid\n  graph TD\n  ```" },
  { what: "a fence set inside a list item", text: "- Steps:\n  ```mermaid\n  graph TD\n  ```" },
  { what: "a fence whose closer has yet to arrive", text: "```mermaid\ngraph TD" },
  { what: "a fence inside another fence", text: "````sh\n```mermaid\ngraph TD\n```\n````" },
]

for (const one of STAYS_CODE)
  test(`${one.what} draws a block of code, not a frame`, async () => {
    await mount(<BotText text={one.text} />, async () => {
      assert.equal(codeBlocks().length, 1, "the fence drew as code")
      absent('[data-slot="diagram"]', "and no diagram frame")
      absent('[data-slot="diagram-line"]', "and nothing said about a drawing")
    })
  })

test("a diagram at the end of a reply still being written keeps its caret", async () => {
  await mount(<Markdown text={"```mermaid\ngraph TD\n```"} end="caret" />, async () => {
    assert.ok(frame(), "the diagram is drawn")
    assert.ok(find('[data-slot="reply-end"]'), "and the caret has somewhere of its own to stand")
  })
})

test("the newline after a fence's closer does not take the caret with it", async () => {
  // A reply's text usually ends with a newline, which the split leaves as a text part of its own.
  await mount(<Markdown text={"```mermaid\ngraph TD\n```\n"} end="caret" />, async () => {
    assert.ok(frame(), "the diagram is drawn")
    assert.ok(
      find('[data-slot="reply-end"]'),
      "and the caret is its own element, not a mark on the drawing's frame",
    )
  })
})

test("a reply that stops on a diagram ends on its ellipsis", async () => {
  await mount(<Markdown text={"```mermaid\ngraph TD\n```"} end="stopped" />, async () => {
    assert.ok(find('[data-slot="reply-end"]'), "the end mark stands after the picture")
  })
})

test("your own message draws a diagram too", async () => {
  await mount(<MyBubble text={REPLY} botName="Hermes" />, async () => {
    const bubble = find('[data-tone="bubble"]')
    if (!bubble) throw new Error("the bubble drew no markdown")
    assert.equal(bubble.querySelectorAll('[data-slot="diagram"]').length, 1, "the fence drew a frame")
    assert.ok(bubble.querySelector('[data-slot="diagram"]'), "in the bubble's own renderer")
  })
})

const DRAWN = '<svg id="mermaid-abc" viewBox="0 0 200 100"><g><text>A</text></g></svg>'

test("a drawing opens larger in the app's Previewer", async () => {
  let closed = 0
  await mount(<DiagramPreview svg={DRAWN} id="mermaid-abc" onClose={() => (closed += 1)} />, async () => {
    const panel = document.querySelector('[role="dialog"][aria-label="Diagram"]')
    if (!panel) throw new Error("the Previewer was not drawn")
    const drawing = panel.querySelector('[role="group"][aria-label="The drawing"] svg')
    if (!drawing) throw new Error("the Previewer holds no drawing")
    assert.equal(drawing.getAttribute("id"), "mermaid-abc-preview", "under an id of its own")
    const head = panel.querySelector("header")?.textContent ?? ""
    assert.ok(head.includes("Diagram"), `the head names it (${head})`)
    assert.ok(head.includes("mermaid"), `and says what it is (${head})`)
    assert.equal(panel.querySelector("ul"), null, "and lists no files beside it")
    assert.equal(closed, 0, "and nothing closed it")
  })
})

test("Escape closes the diagram's Previewer", async () => {
  let closed = 0
  await mount(<DiagramPreview svg={DRAWN} id="mermaid-abc" onClose={() => (closed += 1)} />, async () => {
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    await leave()
    assert.ok(closed > 0, "Escape asks the Previewer to close")
  })
})

test("a larger diagram zooms in the box a picture is drawn in", async () => {
  await mount(<DiagramPreview svg={DRAWN} id="mermaid-abc" onClose={() => undefined} />, async () => {
    const box = document.querySelector('[role="group"][aria-label="The drawing"]') as HTMLElement
    if (!box) throw new Error("the drawing has no box")
    // The size a browser would lay out, since this tier has no layout of its own.
    Object.defineProperty(box, "clientWidth", { value: 400, configurable: true })
    Object.defineProperty(box, "clientHeight", { value: 300, configurable: true })
    box.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300 }) as DOMRect
    const moved = box.firstElementChild as HTMLElement
    assert.equal(moved.style.transform, "translate(0px, 0px) scale(1)", "whole to begin with")
    await act(async () => {
      box.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: 200, clientY: 150 }))
    })
    assert.match(
      moved.style.transform,
      /scale\(2\.5\)/,
      `a double tap zooms in, as it does on a picture (${moved.style.transform})`,
    )
  })
})

/** A canvas that answers like a browser's: a colour it cannot read leaves the one it had. */
const HEX = /^#[0-9a-f]{6}$/i

function fakeCanvas() {
  let fill = ""
  let pixels = [0, 0, 0, 255]
  const read = () => {
    const value = HEX.test(fill) ? fill : undefined
    pixels = value
      ? [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16)).concat(255)
      : pixels
    return pixels
  }
  const context = {
    get fillStyle() {
      return fill
    },
    set fillStyle(value: string) {
      // As a browser does: a value it cannot parse is ignored, and the old one stands.
      if (HEX.test(value)) fill = value.toLowerCase()
    },
    clearRect: () => undefined,
    fillRect: () => read(),
    getImageData: () => ({ data: read() }),
  }
  // The prototype the page's own canvas has, whatever the tier calls the class.
  const proto = Object.getPrototypeOf(document.createElement("canvas")) as {
    getContext: unknown
  }
  const real = proto.getContext
  proto.getContext = () => context
  return () => {
    proto.getContext = real
  }
}

test("a token the canvas cannot read is answered as it came, not as the one before it", async () => {
  const restore = fakeCanvas()
  try {
    const { toHex } = await import("@/lib/theme")
    assert.equal(toHex("#EFF1F5"), "#eff1f5", "a colour it reads, in hex")
    assert.equal(
      toHex("oklch(0.4 0.03 280)"),
      "oklch(0.4 0.03 280)",
      "a value it cannot read keeps its own words, not the colour before it",
    )
  } finally {
    restore()
  }
})
