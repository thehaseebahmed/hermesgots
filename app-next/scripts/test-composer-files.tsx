/**
 * What a message carries, in the box that sends it: the staged and quoted files stand inside the
 * composer, above the words, so one surface holds what will be sent — not a row on the box's edge.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { Composer } from "@/components/composer"
import { BOTS } from "@/components/bots"
import { HubScope } from "@/components/hub-scope"
import { useState } from "react"
import { click, find, mount, paste } from "./component-kit.tsx"

const chip = (name: string) => document.querySelector(`button[aria-label="Take ${name} out"]`)

const files = (taken: string[] = []) => (
  <ul aria-label="Files in your message">
    {["notes.md", "chart.png"].map((name) => (
      <li key={name}>
        <span>{name}</span>
        <button type="button" aria-label={`Take ${name} out`} onClick={() => taken.push(name)}>
          x
        </button>
      </li>
    ))}
  </ul>
)

test("a staged file stands inside the box, above the words", async () => {
  await mount(<Composer botName="Hermes" value="" files={files()} />, async () => {
    const box = find("[data-slot='composer-box']")
    assert.ok(box, "the box the words are typed in")
    const chipButton = chip("notes.md")
    assert.ok(chipButton, "the file's own chip")
    assert.ok(box?.contains(chipButton), "the chip stands inside the box, not above it")
    assert.ok(
      box?.querySelector("[data-slot='composer-files']"),
      "and the row it sits in is the box's own top edge",
    )
  })
})

test("taking a file out of the box is still its own press", async () => {
  const taken: string[] = []
  await mount(<Composer botName="Hermes" value="" files={files(taken)} />, async () => {
    await click(chip("chart.png"))
    assert.deepEqual(taken, ["chart.png"], "the press is the caller's, once")
  })
})

test("the box is always two rows: the files on top, then the words, then the controls", async () => {
  await mount(<Composer botName="Hermes" value="" files={files()} />, async () => {
    const box = find("[data-slot='composer-box']")
    assert.ok(box, "the box")
    const field = find("[data-slot='composer-field']")
    const controls = find("[data-slot='composer-controls']")
    assert.ok(field && controls, "the words' row and the controls' row, before the field is used")
    assert.ok(box.contains(chip("chart.png")), "the files ride inside the box")
    const order = [chip("chart.png"), field, controls].map((node) =>
      [...box.querySelectorAll("*")].indexOf(node as Element),
    )
    assert.deepEqual([...order].sort((x, y) => x - y), order, "files, then words, then controls")
  })
})

function Talking() {
  const [on, setOn] = useState(false)
  return (
    <>
      <button type="button" aria-label="Toggle voice" onClick={() => setOn((was) => !was)} />
      <Composer
        botName="Hermes"
        value=""
        files={files()}
        voice={on ? <div data-slot="voice-bar">listening</div> : undefined}
      />
    </>
  )
}

test("the box stays the same box while the voice bar stands in it", async () => {
  await mount(<Talking />, async () => {
    const box = find("[data-slot='composer-box']")
    assert.ok(box, "the box")
    await click(find('button[aria-label="Toggle voice"]'))
    assert.equal(find("[data-slot='composer-box']"), box, "the box is not drawn afresh")
    assert.ok(box.contains(find("[data-slot='voice-bar']")), "the voice bar stands inside it")
    assert.ok(box.contains(chip("chart.png")), "and the files stay in it")
    await click(find('button[aria-label="Toggle voice"]'))
    assert.equal(find("[data-slot='composer-box']"), box, "back to the words in the same box")
    assert.ok(find("[data-slot='composer-field'] textarea"), "with the words' field")
  })
})

function PasteBox({ taken }: { taken: File[] }) {
  return (
    <HubScope bot={BOTS[0]} className="flex w-[390px] flex-col gap-4">
      <Composer botName="Hermes" value="" onPasteFiles={(files) => taken.push(...files)} />
    </HubScope>
  )
}

test("a pasted file calls the composer's handler and sends nothing", async () => {
  const taken: File[] = []
  const file = new File(["png"], "cat.png", { type: "image/png", lastModified: 4 })
  await mount(<PasteBox taken={taken} />, async () => {
    const field = find("form textarea")
    const event = await paste(field, [file])
    assert.equal(event.defaultPrevented, true, "the file paste is the composer's")
    assert.deepEqual(taken, [file], "the composer takes the pasted photo once")
    assert.equal((field as HTMLTextAreaElement).value, "", "the words are untouched")
  })
})

test("a text paste stays the field's own", async () => {
  const taken: File[] = []
  await mount(<PasteBox taken={taken} />, async () => {
    const event = await paste(find("form textarea"), [])
    assert.equal(event.defaultPrevented, false, "the field keeps its own text paste")
    assert.deepEqual(taken, [], "no file handler runs")
  })
})

