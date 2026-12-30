/**
 * A sandboxed frame never navigates (`components/document-frame.tsx`): a frame whose `srcdoc`
 * changes after it loaded adds an entry to the tab's history, so Back stepped the canvas's frame
 * back instead of leaving the canvas and every page change after it hung. A new document is a new
 * frame, which takes its document before it loads and adds nothing.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useEffect, useState } from "react"

import { mount, settle } from "./component-kit"

const { DocumentFrame } = await import("../src/components/document-frame")

let show: (doc: string | undefined) => void = () => {}

function Host() {
  const [doc, setDoc] = useState<string | undefined>(undefined)
  useEffect(() => {
    show = setDoc
  }, [])
  return <DocumentFrame title="Page" sandbox="allow-scripts" doc={doc} className="frame" />
}

const frame = () => document.querySelector("iframe")

test("a new document is a new frame, and no document draws no frame", async () => {
  await mount(<Host />, async () => {
    assert.equal(frame(), null, "nothing to draw yet draws no frame")
    assert.ok(document.querySelector("div.frame"), "its box stands in for it")

    await act(async () => show("<p>one</p>"))
    await settle()
    const first = frame()
    assert.equal(first?.getAttribute("srcdoc"), "<p>one</p>")

    await act(async () => show("<p>two</p>"))
    await settle()
    const second = frame()
    assert.notEqual(second, first, "the frame is replaced, never navigated")
    assert.equal(second?.getAttribute("srcdoc"), "<p>two</p>")

    await act(async () => show("<p>two</p>"))
    await settle()
    assert.equal(frame(), second, "the same document keeps its frame")
  })
})
