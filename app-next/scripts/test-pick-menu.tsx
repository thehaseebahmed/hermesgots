/**
 * The `/` and `@` menu's frame: it hangs directly on the composer box, in front of anything on the
 * box's edge, and its scrolling lives inside the rounded card so the scrollbar cannot cross a corner.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MessageSquareIcon, ScaleIcon } from "lucide-react"

import { BOTS } from "@/components/bots"
import { Composer, EdgeNote } from "@/components/composer"
import { HubScope } from "@/components/hub-scope"
import { PickMenu } from "@/components/pick-menu"
import { StartBox, type StartChoice } from "@/components/start-box"
import { find, mount } from "./component-kit"

const ITEMS = Array.from({ length: 10 }, (_, index) => ({
  key: `bot:${index}`,
  name: `Bot ${index}`,
  sub: "Bot",
  icon: MessageSquareIcon,
}))

const CHOICES: StartChoice[] = [
  { id: "learn", label: "Learn", icon: MessageSquareIcon },
  { id: "compare", label: "Compare", icon: ScaleIcon },
]

const menu = <PickMenu label="Mentions" items={ITEMS} onPick={() => {}} />

function layerOf(list: Element | null) {
  return (list?.closest('[data-slot="composer-menu"]') ??
    list?.closest(".absolute")) as HTMLElement | null
}

test("the pick menu scrolls inside its rounded card", async () => {
  await mount(menu, async () => {
    const list = find('[role="listbox"]') as HTMLElement
    assert.ok(list.classList.contains("overflow-hidden"), "the listbox clips to its corners")
    assert.ok(list.classList.contains("rounded-3xl"), "and keeps the rounded card")
    assert.equal(
      list.classList.contains("overflow-y-auto"),
      false,
      "the listbox itself is not the scroller",
    )
    const scroller = list.querySelector('[data-slot="pick-menu-scroll"]') as HTMLElement | null
    assert.ok(scroller, "a scroller lives inside the rounded frame")
    assert.ok(scroller.classList.contains("overflow-y-auto"), "and scrolls the rows")
    assert.ok(scroller.classList.contains("max-h-64"), "to the same cap")
    assert.equal(scroller.parentElement, list, "the scroller is the listbox's own child")
    assert.equal(
      scroller.querySelectorAll('[role="option"]').length,
      ITEMS.length,
      "every row sits inside the scroller",
    )
  })
})

test("the chat composer's menu hangs on the box, over its edge note", async () => {
  await mount(
    <HubScope bot={BOTS[0]}>
      <Composer
        botName="Hermes"
        value=""
        edge={<EdgeNote>Hermes is offline</EdgeNote>}
        menu={menu}
      />
    </HubScope>,
    async () => {
      const box = find('[data-slot="composer-box"]') as HTMLElement
      const edge = [...document.querySelectorAll("p")].find(
        (one) => one.textContent === "Hermes is offline",
      )
      assert.ok(edge, "the edge note is drawn")
      const layer = layerOf(find('[role="listbox"]'))
      assert.ok(layer, "the menu layer is drawn")
      assert.equal(layer.parentElement, box, "the menu hangs from the box itself")
      assert.ok(box.classList.contains("relative"), "and the box anchors it")
      assert.equal(box.contains(edge), false, "the edge note is not inside the menu's anchor")
      assert.equal(box.previousElementSibling, edge, "the edge note stays above the box")
      assert.ok(layer.classList.contains("bottom-full"), "the menu sits immediately above the box")
      assert.ok(layer.classList.contains("mb-2"), "with the box gap")
      assert.ok(layer.classList.contains("inset-x-0"), "and spans the box's width")
      assert.ok(layer.classList.contains("z-20"), "above the edge note")
    },
  )
})

test("the start box's menu hangs on the box, over its row, note and edge", async () => {
  await mount(
    <HubScope bot={BOTS[0]}>
      <StartBox
        choices={CHOICES}
        value="learn"
        note={<span id="start-note">A note</span>}
        edge={<EdgeNote>Host is offline</EdgeNote>}
        text=""
        placeholder="Start"
        menu={menu}
      />
    </HubScope>,
    async () => {
      const box = find('[data-slot="composer-box"]') as HTMLElement
      const layer = layerOf(find('[role="listbox"]'))
      assert.ok(layer, "the menu layer is drawn")
      assert.equal(layer.parentElement, box, "the menu hangs from the box itself")
      assert.ok(box.classList.contains("relative"), "and the box anchors it")
      assert.equal(box.contains(find("#start-note")), false)
      assert.equal(box.contains(find('[role="radiogroup"]')), false)
      assert.equal(
        box.contains(
          [...document.querySelectorAll("p")].find((one) => one.textContent === "Host is offline") ??
            null,
        ),
        false,
        "the edge note is not inside the menu's anchor",
      )
      assert.ok(layer.classList.contains("bottom-full"), "the menu sits immediately above the box")
      assert.ok(layer.classList.contains("inset-x-0"), "and spans the box's width")
      assert.ok(layer.classList.contains("z-20"), "above the row, note and edge")
    },
  )
})
