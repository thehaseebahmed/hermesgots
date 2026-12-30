/**
 * What the chat's markdown draws and refuses, the rules a screenshot audit found broken: a footnote
 * written after a fence still lands, a footnote's number scrolls instead of opening a tab, two
 * messages never share a footnote id, a table's column alignment is kept, a task list's boxes are
 * drawn by the app, and raw HTML is drawn only from a short list. Layout is the sweep's.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { Markdown } from "@/components/chat/markdown"
import { find, findAll, mountMarkdown } from "./component-kit.tsx"

const NOTE = "A claim.[^a]\n\n```js\nx()\n```\n\nAfter the fence.\n\n[^a]: The note, defined last."

test("a footnote written after a fence is still a footnote", async () => {
  await mountMarkdown(<Markdown>{NOTE}</Markdown>, () => {
    const root = find("[data-slot=markdown]")
    assert.ok(root?.querySelector("sup a"), "the mark is drawn")
    assert.ok(root?.querySelector("[data-footnotes]"), "and the note under it")
    assert.ok(!(root?.textContent ?? "").includes("[^a]"), "not the characters typed")
  })
})

test("a footnote's number is an anchor inside the message, not a new tab", async () => {
  await mountMarkdown(
    <Markdown>{"A claim.[^a] See [the docs](https://example.com).\n\n[^a]: Note."}</Markdown>,
    () => {
      const mark = find("[data-slot=markdown] sup a")
      assert.ok(mark?.getAttribute("href")?.startsWith("#"), "it points inside the page")
      assert.equal(mark?.getAttribute("target"), null, "and opens nothing")
      const outside = findAll("[data-slot=markdown] a").find((a) => a.textContent === "the docs")
      assert.equal(outside?.getAttribute("target"), "_blank", "an outside link still does")
    },
  )
})

test("two messages with a footnote never share its id", async () => {
  await mountMarkdown(
    <>
      <Markdown>{"One.[^a]\n\n[^a]: First."}</Markdown>
      <Markdown>{"Two.[^a]\n\n[^a]: Second."}</Markdown>
    </>,
    () => {
      const ids = findAll("[data-footnotes] li").map((li) => li.id)
      assert.equal(ids.length, 2)
      assert.notEqual(ids[0], ids[1], "each message's note has an id of its own")
      assert.ok(ids.every(Boolean))
      const marks = findAll("sup a").map((a) => a.getAttribute("href"))
      assert.equal(new Set(marks).size, 2, "and each mark points at its own")
    },
  )
})

test("a table keeps its columns' alignment", async () => {
  await mountMarkdown(
    <Markdown>{"| a | b | c |\n| :-- | :-: | --: |\n| 1 | 2 | 3 |"}</Markdown>,
    () => {
      const align = findAll("th").map((th) => (th as HTMLElement).style.textAlign)
      assert.deepEqual(align, ["left", "center", "right"])
      assert.equal((findAll("td")[2] as HTMLElement).style.textAlign, "right")
    },
  )
})

test("a task list's boxes are the app's own, ticked or not", async () => {
  await mountMarkdown(<Markdown>{"- [x] done\n- [ ] open"}</Markdown>, () => {
    const boxes = findAll("[role=checkbox]")
    assert.deepEqual(
      boxes.map((box) => box.getAttribute("aria-checked")),
      ["true", "false"],
    )
    assert.equal(findAll("input").length, 0, "no native input is left to read as greyed out")
  })
})

test("raw HTML draws a short list of tags and drops the rest", async () => {
  await mountMarkdown(
    <Markdown>
      {
        'Press <kbd>K</kbd> for <mark>this</mark>, H<sub>2</sub>O.\n\n<script>window.x = 1</script>\n\n<img src="x" onerror="window.y = 1">\n\n<a href="javascript:alert(1)">bad</a>\n\n<iframe src="https://example.com"></iframe>\n\n<div style="position:fixed">kept as text</div>'
      }
    </Markdown>,
    () => {
      const root = find("[data-slot=markdown]")
      assert.ok(root?.querySelector("kbd"), "a key")
      assert.ok(root?.querySelector("mark"), "a highlight")
      assert.ok(root?.querySelector("sub"), "a subscript")
      assert.equal(root?.querySelector("script"), null, "no script")
      assert.equal(root?.querySelector("iframe"), null, "no frame")
      assert.equal(root?.querySelector("[onerror]"), null, "no event handler")
      assert.equal(root?.querySelector("[style]"), null, "no inline style")
      const bad = findAll("a").find((a) => a.textContent === "bad")
      assert.ok(!bad?.getAttribute("href")?.startsWith("javascript:"), "no script link")
    },
  )
})

test("a tag that only looks like HTML stays the words typed", async () => {
  await mountMarkdown(
    <Markdown>
      {"Returns `Promise<void>` and Promise<void> here, the <main> element, a <T> type."}
    </Markdown>,
    () => {
      const words = find("[data-slot=markdown]")?.textContent ?? ""
      assert.match(words, /Promise<void> here, the <main> element, a <T> type\./)
    },
  )
})

test("an id a message writes itself is dropped, and its notes keep theirs", async () => {
  await mountMarkdown(
    <Markdown>{'<div id="mine" name="x">words</div>\n\nA claim.[^a]\n\n[^a]: Note.'}</Markdown>,
    () => {
      const root = find("[data-slot=markdown]")
      assert.equal(root?.querySelector("#mine"), null, "no id of its own")
      assert.equal(root?.querySelector("[name]"), null, "no name either")
      assert.ok(root?.querySelector("[data-footnotes] li[id]"), "the footnote keeps its id")
    },
  )
})

test("a link into the message that cannot be decoded does not throw", async () => {
  await mountMarkdown(<Markdown>{'<a href="#100%">odd</a>'}</Markdown>, () => {
    const link = findAll("a").find((a) => a.textContent === "odd") as HTMLElement | undefined
    assert.ok(link, "the link is drawn")
    link.click()
  })
})

test("a details fold keeps its paragraphs inside", async () => {
  await mountMarkdown(
    <Markdown>
      {"<details>\n<summary>More</summary>\n\nInside one.\n\nInside two.\n\n</details>"}
    </Markdown>,
    () => {
      const root = find("[data-slot=markdown]")
      assert.equal(root?.querySelectorAll("details p").length, 2, "both paragraphs are in the fold")
    },
  )
})

test("an autolink is not routed through the HTML parser", async () => {
  const { holdsHtml } = await import("../src/lib/markdown-html")
  assert.equal(holdsHtml("See <https://example.com> now"), false)
  assert.equal(holdsHtml("a <kbd>K</kbd> key"), true)
})

test("the splitter keeps a details fold whole", async () => {
  const { markdownBlocks } = await import("../src/lib/markdown-blocks")
  const text = "<details>\n<summary>More</summary>\n\nOne.\n\nTwo.\n\n</details>"
  assert.deepEqual(markdownBlocks(text), [text])
})
