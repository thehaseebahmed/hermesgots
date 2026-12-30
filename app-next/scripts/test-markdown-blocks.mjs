import assert from "node:assert/strict"
import test from "node:test"

import { markdownBlocks } from "../src/lib/markdown-blocks.ts"

test("markdownBlocks splits top-level paragraphs on blank lines", () => {
  const text = "First paragraph.\n\nSecond paragraph.\n\nThird paragraph."
  assert.deepEqual(markdownBlocks(text), [
    "First paragraph.\n\n",
    "Second paragraph.\n\n",
    "Third paragraph.",
  ])
})

test("markdownBlocks keeps fenced code blocks intact across blank lines", () => {
  const text = "Before.\n\n```ts\nconst a = 1\n\nconst b = 2\n```\n\nAfter."
  assert.deepEqual(markdownBlocks(text), [
    "Before.\n\n",
    "```ts\nconst a = 1\n\nconst b = 2\n```\n\n",
    "After.",
  ])
})

test("markdownBlocks keeps loose list items and definitions whole", () => {
  const looseList = "- item one\n\n- item two"
  assert.deepEqual(markdownBlocks(looseList), [looseList])

  const withDef = "See [link][ref].\n\n[ref]: https://example.com"
  assert.deepEqual(markdownBlocks(withDef), [withDef])

  const withDetails = "<details><summary>More</summary>\n\nBody\n</details>"
  assert.deepEqual(markdownBlocks(withDetails), [withDetails])
})
