/**
 * A bot's reply is drawn as the Markdown it was written in: its emphasis, lists, code and tables are
 * shown, never their marks, and raw HTML in it is never drawn.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { BotText, MyBubble } from "@/components/chat-parts"
import { mount, find } from "./component-kit"

const REPLY = [
  "## Why the sky is blue",
  "",
  "Sunlight is **scattered** by air, and `blue` light the most.",
  "",
  "- short waves",
  "- [x] checked",
  "",
  "```sh",
  "echo hi",
  "```",
  "",
  "| colour | wave |",
  "| --- | --- |",
  "| blue | short |",
  "",
  'See [the source](https://example.com). <img src="x" onerror="alert(1)"> <b>raw</b>',
].join("\n")

test("a reply shows its formatting, not its marks", async () => {
  await mount(<BotText text={REPLY} />, async () => {
    const text = document.body.textContent ?? ""
    assert.ok(!text.includes("**"), "no bold marks")
    assert.ok(!text.includes("##"), "no heading marks")
    assert.ok(!text.includes("| --- |"), "no table marks")
    assert.equal(document.querySelector("h3")?.textContent, "Why the sky is blue")
    assert.equal(document.querySelector("strong")?.textContent, "scattered")
    assert.equal(document.querySelector("pre code")?.textContent?.trim(), "echo hi")
    assert.equal(document.querySelectorAll("td").length, 2)
    assert.ok(document.querySelector("input[type=checkbox]:checked"))
    const link = document.querySelector("a")
    assert.equal(link?.getAttribute("target"), "_blank")
    assert.equal(link?.getAttribute("rel"), "noopener noreferrer")
  })
})

test("raw HTML in a reply is never drawn", async () => {
  await mount(<BotText text={REPLY} />, async () => {
    assert.equal(document.querySelector("img"), null)
    assert.equal(document.querySelector("b"), null)
  })
})

const MINE = ["**Fixed** the leak, and here is what I ran:", "", "- `pnpm test`", "- the logs"].join(
  "\n",
)

/** Your own message's bubble, as the reader sees it. */
const bubble = () => find('[data-slot="my-bubble"]') as HTMLElement | null

test("your own words are drawn as the markdown you typed", async () => {
  await mount(<MyBubble text={MINE} botName="Hermes" />, async () => {
    const drawn = bubble()
    if (!drawn) throw new Error("the bubble was not drawn")
    const text = drawn.textContent ?? ""
    assert.ok(!text.includes("**"), `no bold marks (${text})`)
    assert.equal(drawn.querySelector("strong")?.textContent, "Fixed")
    assert.equal(drawn.querySelectorAll("li").length, 2, "the list is a list")
    assert.equal(drawn.querySelector("li code")?.textContent, "pnpm test")
  })
})

test("a line you typed is a line, in your own words", async () => {
  await mount(<MyBubble text={"one\ntwo"} botName="Hermes" />, async () => {
    const drawn = bubble()
    assert.ok(drawn?.querySelector("br"), "the typed break is drawn")
    assert.ok(
      !(drawn?.className ?? "").includes("whitespace-pre-wrap"),
      "and not drawn twice by the bubble's own white space",
    )
  })
})

test("your bubble wears the bot's soft wash, not the muted plate", async () => {
  await mount(<MyBubble text="one" botName="Hermes" />, async () => {
    const drawn = bubble()
    assert.ok(drawn?.classList.contains("bg-(--hub-soft)"), "the bubble wears the bot's wash")
    assert.equal(drawn?.classList.contains("bg-muted"), false, "not the muted plate")
  })
})

test("a bot's reply keeps its own white space", async () => {
  await mount(<BotText text={"one\ntwo"} />, async () => {
    const reply = find('[data-slot="markdown"]')
    assert.ok(reply?.querySelector("p")?.className.includes("whitespace-pre-wrap"))
  })
})
