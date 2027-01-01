/**
 * What the Previewer shows of a file: how it draws it, the line under its name, how far an edit moved
 * and where the arrows step. Pure rules, so they run without a screen.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  changedLines,
  changedWords,
  previewSub,
  previewView,
  readsText,
  shapeOf,
  stepTo,
  viewOf,
} from "../src/lib/preview-file.ts"

test("a file draws as what it is, and what a browser can't draw is a download", () => {
  assert.equal(previewView("image/png", "harbor.png"), "image")
  assert.equal(previewView(undefined, "plan.md"), "note")
  assert.equal(previewView("text/html", "site.html"), "page")
  assert.equal(previewView("application/xhtml+xml", "page.xhtml"), "page")
  assert.equal(previewView("image/svg+xml; charset=utf-8", "pic.svg"), "image")
  assert.equal(previewView("audio/mpeg", "call.mp3"), "audio")
  assert.equal(previewView("video/mp4", "clip.mp4"), "video")
  assert.equal(previewView("image/heic", "phone.heic"), "file")
  assert.equal(previewView("video/quicktime", "clip.mov"), "file")
  assert.equal(previewView("application/zip", "site.zip"), "file")
})

test("only a note and a page need their words read", () => {
  assert.ok(readsText("note"))
  assert.ok(readsText("page"))
  assert.ok(!readsText("image"))
  assert.ok(!readsText("file"))
  assert.ok(!readsText("diagram"), "a diagram arrives drawn, so nothing is read")
})

test("a diagram is drawn as one, since a name cannot say so", () => {
  assert.equal(viewOf({ view: "diagram", name: "Diagram" }), "diagram")
  assert.equal(viewOf({ name: "Diagram" }), "file", "a file with no kind of its own is a download")
  assert.equal(viewOf({ type: "image/png", name: "harbor.png" }), "image", "a file still reads as what it is")
})

test("the line under a name says where, its shape and its size", () => {
  assert.equal(
    previewSub({ where: "site/assets", width: 2048, height: 1365, size: 1_887_437, from: "Hermes" }),
    "site/assets - 2048 × 1365 - 1.8 MB",
  )
  assert.equal(previewSub({ where: "notes", size: 412 }), "notes - 412 B")
  assert.equal(previewSub({ width: 300, height: 200 }), "300 × 200")
  assert.equal(previewSub({ size: 512 }), "512 B")
  assert.equal(previewSub({}), "")
  assert.equal(
    previewSub({ where: "library-tab", size: 900 }, "512 × 288"),
    "library-tab - 512 × 288 - 900 B",
    "a shape measured from the picture fills in where the place knew none",
  )
  assert.equal(
    previewSub({ where: "notes", size: 412, line: "Edited today" }),
    "Edited today",
    "a place's own line still wins",
  )
})

test("an edit counts the lines it changed", () => {
  const before = "# Plan\n\nOne\nTwo\nThree"
  assert.equal(changedLines(before, before), 0)
  assert.equal(changedLines(before, "# Plan\n\nOne\n2\nThree"), 1)
  assert.equal(changedLines(before, "# Plan\n\nOne\nTwo\nThree\nFour\nFive"), 2)
  assert.equal(changedLines(before, "# Plan\n\nThree"), 2)
  assert.equal(changedLines("a", "b"), 1)
  assert.equal(changedWords(1), "1 line changed")
  assert.equal(changedWords(2), "2 lines changed")
})

test("a picture's shape, and the arrows stop at either end", () => {
  assert.equal(shapeOf(2048, 1365), "2048 × 1365")
  assert.equal(stepTo(0, 3, -1), undefined)
  assert.equal(stepTo(0, 3, 1), 1)
  assert.equal(stepTo(2, 3, 1), undefined)
})

test("two lines changed far apart count as two, not the stretch between them", () => {
  const before = Array.from({ length: 13 }, (_, i) => `line ${i}`).join("\n")
  const after = before.replace("line 2", "line two").replace("line 11", "line eleven")
  assert.equal(changedLines(before, after), 2)
})
