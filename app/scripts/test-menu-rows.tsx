/**
 * The app's 44px floor on a menu row, in the primitive rather than at each caller (AGENTS.md's
 * "keep touch targets at 44px or larger").
 *
 * A menu is offered by six screens and each of them was restating the row's height — a bar's `…`, a
 * sort list, a browser's zoom rows — and one that forgot (`bot-profile`'s two rows) stood a thumb's
 * press short. The height belongs to `DropdownMenu`'s own items, so the cases here mount one menu with
 * an item of every kind and read the height off the rows: an ordinary item, a radio item, a checkbox
 * item and a submenu's trigger.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { findAll, mount, until } from "./component-kit.tsx"

const row = (slot: string) => document.querySelector(`[data-slot="${slot}"]`)

test("every kind of menu row stands at the app's 44px floor", async () => {
  await mount(
    <div className="h-72">
      <DropdownMenu defaultOpen>
        <DropdownMenuTrigger render={<Button variant="secondary">Options</Button>} />
        <DropdownMenuContent align="start">
          <DropdownMenuItem>Rename</DropdownMenuItem>
          <DropdownMenuCheckboxItem checked>Pinned</DropdownMenuCheckboxItem>
          <DropdownMenuRadioGroup value="a">
            <DropdownMenuRadioItem value="a">First</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="b">Second</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>More</DropdownMenuSubTrigger>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>,
    async () => {
      await until(
        async () => findAll('[data-slot="dropdown-menu-item"]').length === 1,
        "the menu's rows",
      )
      for (const slot of [
        "dropdown-menu-item",
        "dropdown-menu-checkbox-item",
        "dropdown-menu-radio-item",
        "dropdown-menu-sub-trigger",
      ]) {
        assert.ok(row(slot), `${slot} is drawn`)
        assert.ok(
          row(slot)!.classList.contains("min-h-11"),
          `${slot} stands at the app's 44px floor without its caller saying so`,
        )
      }
      assert.equal(
        findAll('[data-slot="dropdown-menu-radio-item"]').length,
        2,
        "and every radio row is one of them",
      )
    },
  )
})
