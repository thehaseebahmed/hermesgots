/**
 * The … menu is one shape: a sheet from the bottom edge below a desktop, a tablet's included, and a
 * menu dropped from its button on a desktop. And a sort, picked again, turns round.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useRef, useState } from "react"
import { PencilIcon, Trash2Icon } from "lucide-react"

import { ModelChooser } from "@/components/model-picker"
import { OptionsMenu } from "@/components/options-menu"
import { DeviceProvider, type Device } from "@/components/responsive"
import { SheetFrame, SheetRow } from "@/components/sheets"
import { click, find, mount } from "./component-kit"

function Board({ device, picked }: { device: Device; picked: string[] }) {
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(true)
  return (
    <DeviceProvider device={device}>
      <button ref={button} type="button" aria-label="Thing options" onClick={() => setOpen(!open)}>
        …
      </button>
      <button type="button">Elsewhere</button>
      {open && (
        <OptionsMenu
          label="Thing options"
          title="The thing"
          anchor={button}
          onClose={() => setOpen(false)}
        >
          <SheetRow icon={PencilIcon} title="Rename" onClick={() => picked.push("rename")} />
          <SheetRow icon={Trash2Icon} title="Delete" danger onClick={() => picked.push("delete")} />
        </OptionsMenu>
      )}
    </DeviceProvider>
  )
}

const menu = () => find('[role="menu"][aria-label="Thing options"]')
const items = () => [...document.querySelectorAll('[role="menuitem"]')] as HTMLElement[]

for (const device of ["phone", "tablet"] as const)
  test(`on a ${device} the … menu rises from the bottom edge as a sheet`, async () => {
    await mount(<Board device={device} picked={[]} />, async () => {
      const sheet = find('[role="dialog"][aria-label="Thing options"]')
      assert.ok(sheet, "a sheet holds the menu")
      assert.ok(sheet?.classList.contains("m-sheet"), "it rises from the edge, not a centred card")
      assert.ok(!sheet?.classList.contains("m-card"))
      assert.ok(sheet?.contains(menu()), "its rows are a menu")
      assert.match(sheet?.textContent ?? "", /The thing/, "it names what it acts on")
      assert.equal(items().length, 2, "every row is a menu item")
      assert.equal(
        find('[aria-label="Thing options"]')?.getAttribute("aria-expanded"),
        "true",
        "its button says the menu is open",
      )
    })
  })

test("on a desktop the … menu drops from its button, and leaves on Escape or a press outside", async () => {
  const picked: string[] = []
  await mount(<Board device="desktop" picked={picked} />, async () => {
    assert.equal(find('[role="dialog"]'), null, "no sheet on a desktop")
    const positioner = menu()?.parentElement
    assert.match(
      positioner?.getAttribute("style") ?? "",
      /position: fixed/,
      "a menu that stands by its button",
    )
    assert.equal(positioner?.getAttribute("data-side"), "bottom", "it drops below its button")
    assert.equal(positioner?.getAttribute("data-align"), "end", "aligned with its right edge")
    assert.ok(!(menu()?.textContent ?? "").includes("The thing"), "the page names the thing")
    assert.equal(document.activeElement, menu(), "focus starts in the menu")
    assert.equal(
      find('[aria-label="Thing options"]')?.getAttribute("aria-expanded"),
      "true",
      "its button says the menu is open",
    )
    const highlighted = () => items().find((item) => item.hasAttribute("data-highlighted"))
    await act(async () => {
      menu()!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
    })
    assert.equal(highlighted(), items()[0], "down reaches the first row")
    await act(async () => {
      menu()!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
    })
    assert.equal(highlighted(), items()[1], "down moves to the next row")
    await act(async () => {
      menu()!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
    })
    assert.equal(highlighted(), items()[0], "and wraps round")
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    assert.equal(menu(), null, "Escape closes it")
    assert.equal(document.activeElement, find('[aria-label="Thing options"]'), "focus goes back")
    assert.equal(
      find('[aria-label="Thing options"]')?.getAttribute("aria-expanded"),
      null,
      "its button says the menu is closed",
    )

    await click(find('button[aria-label="Thing options"]'))
    assert.ok(menu(), "its button opens it again")
    assert.equal(
      find('[aria-label="Thing options"]')?.getAttribute("aria-expanded"),
      "true",
      "its button says the menu is open again",
    )
    await act(async () => {
      find('[aria-label="Thing options"]')!.dispatchEvent(
        new window.PointerEvent("pointerdown", { bubbles: true }),
      )
    })
    assert.ok(menu(), "a press on its own button is left to the button")
    const elsewhere = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === "Elsewhere",
    )
    await act(async () => {
      elsewhere!.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true }))
    })
    assert.equal(menu(), null, "a press outside closes it")

    await click(find('button[aria-label="Thing options"]'))
    await click(items()[1])
    assert.deepEqual(picked, ["delete"])
  })
})

test("a menu expands from its edge, a wide card fades", async () => {
  await mount(<Board device="desktop" picked={[]} />, async () => {
    const dropdown = menu()
    assert.ok(dropdown?.classList.contains("m-menu"), "the dropdown is an anchored menu")
    assert.ok(!dropdown?.classList.contains("m-card"), "not a centred card")
    assert.equal(dropdown?.getAttribute("data-side"), "down", "it opens down from its button")
  })
  await mount(
    <DeviceProvider device="desktop">
      <SheetFrame label="Wide card">
        <p>Card body</p>
      </SheetFrame>
    </DeviceProvider>,
    async () => {
      const card = find('[role="dialog"][aria-label="Wide card"]')
      assert.ok(card?.classList.contains("m-card"), "a wide centred card fades")
      assert.ok(!card?.classList.contains("m-menu"), "not an anchored menu")
    },
  )
})

const order = () =>
  [...document.querySelectorAll("button[aria-label]")]
    .map((b) => b.getAttribute("aria-label") ?? "")
    .filter((l) => l.endsWith("not ranked by LLMBenchmark Index"))
    .map((l) => l.split(",")[0])

const sortButton = () => find('button[aria-label^="Sort by"]')

const sortRow = (name: string) =>
  [...document.querySelectorAll('[role="menuitemradio"]')].find((b) =>
    b.getAttribute("aria-label")?.startsWith(`${name},`),
  ) ?? null

const pickSort = async (name: string) => {
  await click(sortButton())
  await click(sortRow(name))
}

test("the model picker's sort turns round when it is picked again, and shows which way", async () => {
  await mount(
    <ModelChooser
      botName="Hermes"
      menu={{ providers: [{ slug: "acme", name: "Acme", models: ["beta", "alpha", "gamma"] }] }}
      recent={[]}
      onPick={() => undefined}
      onRefresh={() => undefined}
      onClose={() => undefined}
    />,
    async () => {
      const acme = [...document.querySelectorAll("button")].find((b) =>
        /Acme.*3 models/.test(b.textContent ?? ""),
      )
      await click(acme ?? null)
      assert.deepEqual(order(), ["alpha", "beta", "gamma"], "names start A to Z")
      assert.equal(sortButton()?.getAttribute("aria-label"), "Sort by Name, a to z first")
      await pickSort("Name")
      assert.deepEqual(order(), ["gamma", "beta", "alpha"], "Name again turns it round")
      assert.equal(sortButton()?.getAttribute("aria-label"), "Sort by Name, z to a first")
      await click(sortButton())
      const scoreRow = sortRow("LLMBenchmark Index")
      assert.equal(
        scoreRow?.querySelector("span")?.textContent,
        "Score",
        "the score row reads as the short name the button uses",
      )
      await click(scoreRow)
      assert.equal(
        sortButton()?.getAttribute("aria-label"),
        "Sort by LLMBenchmark Index, highest first",
        "another sort starts its own way",
      )
      assert.equal(sortButton()?.textContent, "Score", "the sort button keeps its short label")
      await pickSort("LLMBenchmark Index")
      assert.equal(
        sortButton()?.getAttribute("aria-label"),
        "Sort by LLMBenchmark Index, lowest first",
      )
    },
  )
})
