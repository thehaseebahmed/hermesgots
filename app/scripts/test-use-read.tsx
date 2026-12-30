/** A page's read: another key reads afresh, and never shows the last key's answer meanwhile. */
import assert from "node:assert/strict"
import test from "node:test"
import { useState } from "react"

import { useRead } from "@/lib/use-read"
import { click, find, mount, settle } from "./component-kit"

function Probe({ answers }: { answers: Record<string, Promise<string>> }) {
  const [key, setKey] = useState("a")
  const read = useRead(() => answers[key], "Couldn’t read it.", key).read
  return (
    <>
      <output>{read.state === "read" ? read.value : read.state}</output>
      <button type="button" onClick={() => setKey("b")}>
        Next
      </button>
    </>
  )
}

test("a changed key reads as reading until its own answer lands", async () => {
  let answerB: (value: string) => void = () => {}
  const answers = {
    a: Promise.resolve("A"),
    b: new Promise<string>((resolve) => (answerB = resolve)),
  }
  await mount(<Probe answers={answers} />, async () => {
    await settle()
    assert.equal(find("output")?.textContent, "A")
    await click(find("button"))
    assert.equal(find("output")?.textContent, "reading", "the last key's answer is gone")
    answerB("B")
    await settle()
    assert.equal(find("output")?.textContent, "B")
  })
})
