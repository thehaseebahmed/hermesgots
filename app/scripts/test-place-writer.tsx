import assert from "node:assert/strict"
import test from "node:test"
import { useState } from "react"
import { BookOpenTextIcon } from "lucide-react"
import { usePlaceWriter } from "@/components/place-writer"
import { StartBox, StartButton, StartSend } from "@/components/start-box"
import { click, find, mount, until } from "./component-kit"

test("place row keeps the full box's controls, opens the start page without sending, and returns with the draft", async () => {
  let sent = 0
  const width = window.innerWidth
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 })
  function Place() {
    const [text, setText] = useState("A saved draft")
    const [kind, setKind] = useState("learn")
    const writer = usePlaceWriter({ enabled: true, scope: "p1", title: "Canvas" })
    const shown = writer.present(
      <StartBox
        choices={[
          { id: "learn", label: "Learn", icon: BookOpenTextIcon },
          { id: "compare", label: "Compare", icon: BookOpenTextIcon },
        ]}
        value={kind}
        onChoice={setKind}
        text={text}
        onText={setText}
        placeholder="Make something…"
        onSend={() => {
          sent++
        }}
        after={(typed) => <StartSend label="Start research" typed={typed} />}
        launcher={writer.launcher}
      />,
      null,
    )
    return (
      <>
        {shown.dock}
        {shown.over}
      </>
    )
  }
  try {
    await mount(<Place />, async () => {
      assert.ok(find("[data-place-launcher]"))
      assert.equal(find("[data-start-row]"), null)
      // The row offers what the full box does: its own end button, and no + it doesn't have.
      assert.equal(find('[data-place-launcher] button[aria-label*="Add"]'), null)
      await click(find('[data-place-launcher] button[aria-label="Start research"]'))
      await until(
        () => Boolean(find('[role="dialog"][aria-label="Canvas composer"]')),
        "writer opens",
      )
      assert.ok(find("[data-start-row]"))
      assert.equal((find("textarea") as HTMLTextAreaElement).value, "A saved draft")
      assert.equal(sent, 0)
      await click(find('button[aria-label="Back to Canvas"]'))
      await until(() => Boolean(find("[data-place-launcher]")), "compact writer restored")
      assert.match(find("[data-place-launcher]")?.textContent ?? "", /A saved draft/)
      assert.equal(sent, 0)
    })
  } finally {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width })
  }
})

test("the row holds only + and the end control, and each press carries into the full box", async () => {
  const width = window.innerWidth
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 })
  const pressed: string[] = []
  function Place() {
    const writer = usePlaceWriter({ enabled: true, scope: "p2", title: "Meetings" })
    const shown = writer.present(
      <StartBox
        text=""
        placeholder="Record a meeting"
        before={
          <>
            <button type="button" aria-label="Add files" onClick={() => pressed.push("plus")} />
            <button type="button" aria-label="Thinking" onClick={() => pressed.push("thinking")} />
          </>
        }
        after={() => (
          <>
            <button type="button" aria-label="Form" onClick={() => pressed.push("form")} />
            <button
              type="button"
              aria-label="Start recording"
              onClick={() => pressed.push("record")}
            />
          </>
        )}
        launcher={writer.launcher}
      />,
      null,
    )
    return (
      <>
        {shown.dock}
        {shown.over}
      </>
    )
  }
  const inRow = (label: string) =>
    find(`[data-place-launcher] button[aria-label="${label}"]`) as HTMLButtonElement | null
  const back = async () => {
    await click(find('button[aria-label="Back to Meetings"]'))
    await until(() => Boolean(find("[data-place-launcher]")), "the row is back")
  }
  try {
    await mount(<Place />, async () => {
      // Whatever stands between, the row keeps the + and the end control alone.
      assert.equal(inRow("Add files")?.hidden, false)
      assert.equal(inRow("Thinking")?.hidden, true)
      assert.equal(inRow("Form")?.hidden, true)
      assert.equal(inRow("Start recording")?.hidden, false)
      // A press in the row does nothing there: the full box does it once it has opened.
      await click(inRow("Add files"))
      await until(() => pressed.includes("plus"), "the full box's + is pressed")
      assert.ok(find('[role="dialog"][aria-label="Meetings composer"]'))
      assert.deepEqual(pressed, ["plus"])
      await back()
      await click(inRow("Start recording"))
      await until(() => pressed.includes("record"), "the full box's Record is pressed")
      assert.deepEqual(pressed, ["plus", "record"])
      await back()
      await click(find('[data-place-launcher] [data-slot="composer-field"]'))
      await until(
        () => document.activeElement === find('[role="dialog"] textarea'),
        "the words field takes focus",
      )
      assert.deepEqual(pressed, ["plus", "record"], "the field presses nothing")
    })
  } finally {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width })
  }
})

test("a submit in the row opens the full box with its words field, never sending", async () => {
  const width = window.innerWidth
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 })
  let sent = 0
  function Place() {
    const [text, setText] = useState("Rust or Go?")
    const writer = usePlaceWriter({ enabled: true, scope: "p3", title: "Research" })
    const shown = writer.present(
      <StartBox
        text={text}
        onText={setText}
        placeholder="What should it look into?"
        onSend={() => sent++}
        after={(typed) => <StartSend label="Start research" typed={typed} />}
        launcher={writer.launcher}
      />,
      null,
    )
    return (
      <>
        {shown.dock}
        {shown.over}
      </>
    )
  }
  try {
    await mount(<Place />, async () => {
      await click(find('[data-place-launcher] button[aria-label="Start research"]'))
      await until(
        () => document.activeElement === find('[role="dialog"] textarea'),
        "the words field takes focus with the draft",
      )
      assert.equal((find('[role="dialog"] textarea') as HTMLTextAreaElement).value, "Rust or Go?")
      assert.equal(sent, 0)
    })
  } finally {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width })
  }
})

test("a ready mic is the row's end control while Send is muted, and talks in the full box", async () => {
  const width = window.innerWidth
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 })
  let talks = 0
  function Place({ micOff }: { micOff?: boolean }) {
    const writer = usePlaceWriter({ enabled: true, scope: "p4", title: "Threads" })
    const shown = writer.present(
      <StartBox
        text=""
        placeholder="Start a new thread"
        onTalk={() => talks++}
        micOff={micOff}
        after={(typed) => <StartSend label="Send" typed={typed} />}
        launcher={writer.launcher}
      />,
      null,
    )
    return (
      <>
        {shown.dock}
        {shown.over}
      </>
    )
  }
  const inRow = (label: string) =>
    find(`[data-place-launcher] button[aria-label="${label}"]`) as HTMLButtonElement | null
  try {
    await mount(<Place micOff />, async () => {
      // A mic the host can't use yet is not the end: the muted Send stands there.
      assert.equal(inRow("Talk, not available yet")?.hidden, true)
      assert.equal(inRow("Send")?.hidden, false)
    })
    await mount(<Place />, async () => {
      assert.equal(inRow("Talk")?.hidden, false)
      assert.equal(inRow("Send")?.hidden, true)
      await click(inRow("Talk"))
      await until(() => talks === 1, "the full box's mic talks")
      assert.ok(find('[role="dialog"][aria-label="Threads composer"]'))
    })
  } finally {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width })
  }
})

test("a control marked now acts on the row's own tap, and the page opens behind it", async () => {
  const width = window.innerWidth
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 })
  let picks = 0
  function Place() {
    const writer = usePlaceWriter({ enabled: true, scope: "p5", title: "Shelf" })
    const shown = writer.present(
      <StartBox
        text=""
        placeholder="Save something"
        after={() => (
          <StartButton tone="foreground" now onClick={() => picks++}>
            Choose
          </StartButton>
        )}
        launcher={writer.launcher}
      />,
      null,
    )
    return (
      <>
        {shown.dock}
        {shown.over}
      </>
    )
  }
  try {
    await mount(<Place />, async () => {
      const choose = [...document.querySelectorAll("[data-place-launcher] button")].find(
        (b) => b.textContent === "Choose",
      )
      await click(choose ?? null)
      assert.equal(picks, 1, "the picker opens inside the tap")
      await until(
        () => Boolean(find('[role="dialog"][aria-label="Shelf composer"]')),
        "the page opens",
      )
      await new Promise((done) => setTimeout(done, 50))
      assert.equal(picks, 1, "the full box doesn't press it again")
      assert.notEqual(document.activeElement, find('[role="dialog"] textarea'))
    })
  } finally {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width })
  }
})
