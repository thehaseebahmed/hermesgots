/**
 * A reply is cut at its diagrams: the stretches it shows as they are, and the closed ```mermaid
 * fences it holds, so the renderer can draw each fence's source where the fence stood. Only a fence
 * opening in the first column with an info string of exactly `mermaid`, and closing again, is a
 * diagram; anything else is the code it is.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { mermaidParts } from "../src/lib/mermaid-fences.ts"

const SOURCE = ["graph TD", "  A --> B"].join("\n")

const kinds = (parts) => parts.map((part) => part.kind)
const drawn = (text) => mermaidParts(text).filter((part) => part.kind === "mermaid")
const textOf = (text) =>
  mermaidParts(text)
    .filter((part) => part.kind === "text")
    .map((part) => part.text)
    .join("")

test("a closed fence is a diagram at the offset it opens at, with its source", () => {
  const text = ["Here it is:", "", "```mermaid", SOURCE, "```", "", "And after."].join("\n")
  const parts = mermaidParts(text)
  assert.deepEqual(kinds(parts), ["text", "mermaid", "text"])
  const diagram = parts[1]
  assert.equal(diagram.at, text.indexOf("```mermaid"), "the fence's own line")
  assert.equal(diagram.source, SOURCE, "the body, whole, without its fences")
  assert.equal(parts[0].text, "Here it is:\n\n", "the words above it")
  assert.equal(parts[2].text, "\n\nAnd after.", "and the words below it")
})

test("the parts tile the text, so nothing is lost or said twice", () => {
  const text = ["a", "", "```mermaid", SOURCE, "```", "", "b"].join("\n")
  const parts = mermaidParts(text)
  const rebuilt = parts
    .map((part) => (part.kind === "mermaid" ? `\`\`\`mermaid\n${part.source}\n\`\`\`` : part.text))
    .join("")
  assert.equal(rebuilt.replace(/\r/g, ""), text)
})

test("a text holding no marker is answered whole, without a line split", () => {
  const text = "Just words.\n\nWith a ```sh fence\nand more."
  const parts = mermaidParts(text)
  assert.deepEqual(kinds(parts), ["text"])
  assert.equal(parts[0].text, text)
})

test("an empty text has no parts", () => {
  assert.deepEqual(mermaidParts(""), [])
})

test("a fence whose closer has yet to arrive leaves its tail as text", () => {
  const text = ["```mermaid", "graph TD"].join("\n")
  assert.deepEqual(kinds(mermaidParts(text)), ["text"])
  assert.equal(drawn(text).length, 0, "a streaming fence draws nothing")
  assert.equal(textOf(text), text, "and is drawn as the code it is")
})

test("two closed fences make two diagrams, in order", () => {
  const text = ["```mermaid", "graph A", "```", "between", "```mermaid", "graph B", "```"].join("\n")
  assert.deepEqual(kinds(mermaidParts(text)), ["mermaid", "text", "mermaid"])
  assert.deepEqual(
    drawn(text).map((part) => part.source),
    ["graph A", "graph B"],
  )
})

test("a closer may be indented up to three spaces, as markdown allows", () => {
  const text = ["```mermaid", SOURCE, "   ```"].join("\n")
  assert.equal(drawn(text).length, 1)
})

test("a fence longer than its closer needs, closed by at least as many", () => {
  const text = ["````mermaid", SOURCE, "````"].join("\n")
  assert.equal(drawn(text).length, 1)
  assert.equal(drawn(["```mermaid", SOURCE, "``"].join("\n")).length, 0, "a shorter closer is no closer")
})

test("a tilde fence is a fence too", () => {
  assert.equal(drawn(["~~~mermaid", SOURCE, "~~~"].join("\n")).length, 1)
})

test("a CRLF text draws the same diagram, in unix lines", () => {
  const text = ["```mermaid", "graph TD", "  A --> B", "```"].join("\r\n")
  const parts = mermaidParts(text)
  assert.equal(parts[0].kind, "mermaid")
  assert.equal(parts[0].source, SOURCE)
})

const STAYS_CODE = [
  { what: "an info string that is not exactly mermaid", text: "```mermaid extra\ngraph TD\n```" },
  { what: "an info string in another case", text: "```Mermaid\ngraph TD\n```" },
  { what: "an indented fence", text: "  ```mermaid\n  graph TD\n  ```" },
  { what: "a fence set inside a list item", text: "- Steps:\n  ```mermaid\n  graph TD\n  ```" },
  { what: "a fence inside another fence", text: "````sh\n```mermaid\ngraph TD\n```\n````" },
  { what: "a four-space indent", text: "    ```mermaid\n    graph TD\n    ```" },
]

for (const one of STAYS_CODE)
  test(`${one.what} is text, not a diagram`, () => {
    assert.equal(drawn(one.text).length, 0)
    assert.equal(textOf(one.text), one.text, "drawn as it stands")
  })
