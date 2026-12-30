/**
 * The pick menu's two variations, as Storybook draws them (`pick-menu.stories.tsx`): the same surface
 * and the same pick rows, opening above the pill a screen's foot holds or below one at its top.
 *
 * A story is where a designer reads the menu, so the shape it draws is proved here rather than left
 * to the build: the side the surface was asked for is the side the menu opens on, and what it opens
 * is the app's pick list — a radiogroup of rows with the chosen one ticked.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { useRef, useState } from "react"

import { PickList, PickSurface } from "@/components/pick-surface"
import type { MenuSide } from "@/components/popup"
import { Button } from "@/components/ui/button"

import { click, find, findAll, laptop, mount, until, wordsOf } from "./component-kit.tsx"

const OPTIONS = [
  { id: "chat", label: "Chat" },
  { id: "maze", label: "Maze" },
]

/** A pill on a page that opens the pick surface, the way a screen holds it: shut until it is pressed,
 * since the form is decided as it opens and a width set after that would never be read. */
function Menu({ side }: { side?: MenuSide }) {
  const pill = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [pick, setPick] = useState("chat")
  return (
    <div className="flex h-dvh flex-col justify-between p-4">
      <Button
        ref={pill}
        type="button"
        variant="secondary"
        className="h-11 self-start"
        onClick={() => setOpen(true)}
      >
        Start with
      </Button>
      <PickSurface
        open={open}
        onOpenChange={setOpen}
        anchor={pill}
        side={side}
        title="Start with"
      >
        <PickList
          label="Choices"
          options={OPTIONS}
          selected={pick}
          onPick={(id) => {
            setPick(id)
            setOpen(false)
          }}
        />
      </PickSurface>
    </div>
  )
}

/** The side Base UI placed the menu on, which is the surface it was asked for. */
const openedOn = () =>
  find("[data-popup-form]")?.parentElement?.getAttribute("data-side") ??
  find("[data-popup-form]")?.getAttribute("data-side")

test("a menu opens above the pill unless the surface asks for below", async () => {
  await mount(
    <Menu />,
    laptop(async () => {
      await click(find("button"))
      await until(async () => Boolean(find("[data-popup-form]")), "the menu")
      assert.equal(find("[data-popup-form]")?.getAttribute("data-popup-form"), "menu", "a menu")
      assert.equal(openedOn(), "top", "above the pill, which is where a foot-of-screen pill opens")
      assert.deepEqual(
        findAll("[data-popup-form] [role='radio']").map((one) => wordsOf(one)),
        ["Chat", "Maze"],
        "and it opens the app's pick list",
      )
    }),
  )
})

test("a menu asked to open below its button does, with the same rows inside", async () => {
  await mount(
    <Menu side="bottom" />,
    laptop(async () => {
      await click(find("button") as Element)
      await until(async () => Boolean(find("[data-popup-form]")), "the menu")
      assert.equal(openedOn(), "bottom", "below the button that opened it")
      assert.deepEqual(
        findAll("[data-popup-form] [role='radio']").map((one) => wordsOf(one)),
        ["Chat", "Maze"],
        "with the same pick rows inside it",
      )
      // A press still picks and puts the menu away.
      await click(findAll("[data-popup-form] [role='radio']")[1] ?? null)
      await until(async () => !find("[data-popup-form]"), "the menu shut on the pick")
    }),
  )
})
