/**
 * The composer on a keyboard: the `/` menu is walked with the arrows and picked with Tab or Enter
 * from the words field, Escape closes it, two Escapes clear the words, and a caret put back at the
 * end of a picked skill opens the menu again with every skill and that one lit.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useState } from "react"

import { Composer } from "@/components/composer"
import { DeviceProvider } from "@/components/responsive"
import { useThreadStart } from "@/components/thread-start"
import { find, mount, until } from "./component-kit"

const SKILLS = ["plan", "review", "deploy"]

function Starter() {
  const starter = useThreadStart({
    botName: "Hermes",
    botId: "keys",
    connection: { server: "http://keys.test", key: "k" },
    onNew: () => undefined,
    tell: () => undefined,
  })
  return starter.dock
}

async function withSkills(body: () => Promise<void>) {
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input)
    const body = url.endsWith("/skills")
      ? { data: SKILLS.map((name) => ({ name, description: `${name} it`, enabled: true })) }
      : {}
    return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } })
  }) as typeof fetch
  try {
    await mount(
      <DeviceProvider device="laptop">
        <Starter />
      </DeviceProvider>,
      body,
    )
  } finally {
    globalThis.fetch = realFetch
  }
}

const field = () => find("textarea") as HTMLTextAreaElement

/** Types the words as an edit leaves them, with the caret at `caret` (the end by default). */
async function type(words: string, caret = words.length) {
  await act(async () => {
    const node = field()
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(node, words)
    node.setSelectionRange(caret, caret)
    node.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

async function press(key: string) {
  let taken = false
  await act(async () => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
    field().dispatchEvent(event)
    taken = event.defaultPrevented
  })
  return taken
}

const rows = () => [...document.querySelectorAll('[role="option"]')] as HTMLElement[]
const lit = () => rows().find((row) => row.getAttribute("aria-selected") === "true")
const litName = () => lit()?.querySelector(".font-medium")?.textContent
/** An open menu: one on its way out stays drawn while it fades, and takes no presses. */
const menuOpen = () =>
  Boolean(find('[data-slot="composer-menu"]:not([data-closing]) [role="listbox"]'))

test("the arrows walk the / menu and Enter or Tab puts the lit skill in the words", async () => {
  await withSkills(async () => {
    await type("/")
    await until(() => rows().length === SKILLS.length, "the bot's skills in the menu")
    assert.equal(litName(), "plan", "the first row is lit as the menu opens")
    assert.equal(field().getAttribute("aria-activedescendant"), lit()?.id)
    assert.equal(await press("ArrowDown"), true, "the arrow is the menu's, not the caret's")
    assert.equal(litName(), "review")
    await press("ArrowUp")
    await press("ArrowUp")
    assert.equal(litName(), "deploy", "Up from the first row wraps to the last")
    assert.equal(await press("Enter"), true, "Enter picks rather than sends")
    assert.equal(field().value, "/deploy ")
    await until(() => !menuOpen(), "the menu closes on the pick")

    await type("/deploy /re")
    await until(() => litName() === "review", "the menu narrowed to the query")
    await press("Tab")
    assert.equal(field().value, "/deploy /review ")
  })
})

test("Escape closes the menu until the next edit", async () => {
  await withSkills(async () => {
    await type("/")
    await until(menuOpen, "the menu")
    assert.equal(await press("Escape"), true)
    await until(() => !menuOpen(), "Escape closes the menu")
    assert.equal(field().value, "/", "the words stay")
    await type("/p")
    await until(menuOpen, "the next edit opens it again")
  })
})

test("two Escapes clear the words, and one alone leaves them", async () => {
  await withSkills(async () => {
    await type("a draft to throw away")
    await press("Escape")
    assert.equal(field().value, "a draft to throw away", "one Escape keeps the words")
    await press("Escape")
    assert.equal(field().value, "", "the second clears them")
  })
})

test("Backspace back into a picked skill opens the menu with every skill, that one lit", async () => {
  await withSkills(async () => {
    await type("/")
    await until(() => rows().length === SKILLS.length, "the skills")
    await press("ArrowDown")
    await press("Enter")
    await type("/review then tell me")
    await until(() => !menuOpen(), "no menu while typing past the skill")
    await act(async () => field().setSelectionRange("/review ".length, "/review ".length))
    assert.equal(await press("Backspace"), true, "Backspace past the skill's space is taken")
    assert.equal(field().value, "/review then tell me", "and glues nothing together")
    await until(menuOpen, "the menu opens again")
    assert.equal(rows().length, SKILLS.length, "every skill is offered")
    assert.equal(litName(), "review", "the picked one first and lit")
    await press("ArrowDown")
    await press("Enter")
    assert.equal(field().value, "/plan then tell me", "the pick replaces the whole word")
    assert.equal(field().selectionStart, "/plan ".length, "and the caret lands after it")
  })
})

/** Puts the caret at `at` without an edit, as an arrow key or a click would. */
async function caretTo(at: number) {
  await act(async () => {
    field().focus()
    field().setSelectionRange(at, at)
    field().dispatchEvent(new KeyboardEvent("keyup", { key: "ArrowLeft", bubbles: true }))
    document.dispatchEvent(new Event("selectionchange"))
  })
}

test("the menu follows the caret: inside the word it stays, onto an earlier skill it opens", async () => {
  await withSkills(async () => {
    await type("/pla")
    await until(menuOpen, "the menu")
    await caretTo(3)
    await until(() => litName() === "plan", "still open, read up to the caret")
    assert.equal(menuOpen(), true)
    await type("/plan the trip ")
    await until(() => !menuOpen(), "no menu past the space")
    await caretTo(2)
    await until(menuOpen, "a caret put back into the skill opens it")
    await press("Escape")
    await until(() => !menuOpen(), "Escape closes it")
    await caretTo(3)
    assert.equal(menuOpen(), false, "and a caret move does not open it again before an edit")
  })
})

test("a caret moved off the word by itself closes the menu", async () => {
  await withSkills(async () => {
    await type("ask /")
    await until(menuOpen, "the menu")
    await act(async () => {
      field().focus()
      field().setSelectionRange(1, 1)
      field().dispatchEvent(new KeyboardEvent("keyup", { key: "ArrowLeft", bubbles: true }))
      document.dispatchEvent(new Event("selectionchange"))
    })
    await until(() => !menuOpen(), "the menu closes")
  })
})

test("Escape stops a working bot only from an empty box", async () => {
  let stops = 0
  function Busy() {
    const [words, setWords] = useState("half a thought")
    return (
      <Composer botName="Hermes" busy value={words} onChange={setWords} onStop={() => stops++} />
    )
  }
  await mount(<Busy />, async () => {
    await press("Escape")
    assert.equal(stops, 0, "words in the box: Escape arms the clear and stops nothing")
    await press("Escape")
    assert.equal(field().value, "", "the second Escape clears the words")
    assert.equal(stops, 0, "still running")
    await press("Escape")
    assert.equal(stops, 1, "an empty box's Escape stops the bot")
  })
})
