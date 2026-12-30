/**
 * The dropdown menu primitive: an open panel's rows, groups, labels, separators, checkbox and radio
 * items, destructive styling, and what a press on a row does.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { useState } from "react"
import { FolderIcon, Trash2Icon } from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { click, find, mount, settle } from "./component-kit"

const trigger = <DropdownMenuTrigger>Options</DropdownMenuTrigger>

const rowWithText = (words: string) =>
  [...document.querySelectorAll('[role^="menuitem"]')].find(
    (row) => row.textContent?.trim() === words,
  ) as HTMLElement | undefined

test("an open menu draws its label, grouped rows and separator in the redesign surface", async () => {
  await mount(
    <DropdownMenu defaultOpen>
      {trigger}
      <DropdownMenuContent>
        <DropdownMenuGroup>
          <DropdownMenuLabel>Thread</DropdownMenuLabel>
          <DropdownMenuItem>
            <FolderIcon />
            Pin
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive">
            <Trash2Icon />
            Delete
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
      </DropdownMenuContent>
    </DropdownMenu>,
    async () => {
      const menu = find('[role="menu"]')
      assert.ok(menu, "the panel opens")
      const content = find('[data-slot="dropdown-menu-content"]')
      assert.match(content?.className ?? "", /rounded-2xl/, "a menu has 16px corners")
      assert.match(content?.className ?? "", /bg-popover/, "on the popover surface")
      assert.ok(find('[data-slot="dropdown-menu-label"]')?.textContent?.includes("Thread"))
      const rows = [...document.querySelectorAll('[role="menuitem"]')]
      assert.deepEqual(
        rows.map((row) => row.textContent?.trim()),
        ["Pin", "Delete"],
      )
      assert.ok(
        find('[data-slot="dropdown-menu-separator"]'),
        "the separator stands between groups",
      )
      const del = rowWithText("Delete")
      assert.equal(del?.getAttribute("data-variant"), "destructive")
      assert.match(
        del?.className ?? "",
        /text-destructive-ink/,
        "destructive rows wear the ink token",
      )
      assert.match(rows[0]?.className ?? "", /min-h-11/, "every row keeps the 44px press target")
    },
  )
})

test("a row press picks its item and closes the menu", async () => {
  const picked: string[] = []
  await mount(
    <DropdownMenu defaultOpen>
      {trigger}
      <DropdownMenuContent>
        <DropdownMenuItem onClick={() => picked.push("pin")}>Pin</DropdownMenuItem>
        <DropdownMenuItem onClick={() => picked.push("rename")}>Rename</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>,
    async () => {
      await click(rowWithText("Rename") ?? null)
      await settle()
      assert.deepEqual(picked, ["rename"])
      assert.equal(find('[role="menu"]'), null, "the menu closes after a pick")
      assert.equal(
        find('[data-slot="dropdown-menu-trigger"]')?.getAttribute("aria-expanded"),
        "false",
      )
    },
  )
})

test("checkbox and radio rows show their checked state and a press changes it", async () => {
  function Demo() {
    const [archived, setArchived] = useState(true)
    const [sort, setSort] = useState("updated")
    return (
      <DropdownMenu defaultOpen>
        {trigger}
        <DropdownMenuContent>
          <DropdownMenuCheckboxItem checked={archived} onCheckedChange={setArchived}>
            Show archived
          </DropdownMenuCheckboxItem>
          <DropdownMenuRadioGroup value={sort} onValueChange={setSort}>
            <DropdownMenuRadioItem value="updated">Updated</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="name">Name</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }
  await mount(<Demo />, async () => {
    const check = rowWithText("Show archived")
    assert.equal(check?.getAttribute("role"), "menuitemcheckbox")
    assert.equal(check?.getAttribute("aria-checked"), "true")
    assert.ok(
      check?.querySelector('[data-slot="dropdown-menu-checkbox-item-indicator"] svg'),
      "the checked row wears its tick",
    )
    const updated = rowWithText("Updated")
    assert.equal(updated?.getAttribute("role"), "menuitemradio")
    assert.equal(updated?.getAttribute("aria-checked"), "true")
    assert.equal(rowWithText("Name")?.getAttribute("aria-checked"), "false")

    await click(rowWithText("Name") ?? null)
    await settle()
    assert.equal(rowWithText("Name")?.getAttribute("aria-checked"), "true", "the radio moves")
    assert.equal(rowWithText("Updated")?.getAttribute("aria-checked"), "false")

    await click(rowWithText("Show archived") ?? null)
    await settle()
    assert.equal(
      rowWithText("Show archived")?.getAttribute("aria-checked"),
      "false",
      "the checkbox toggles",
    )
  })
})

test("a disabled row takes no press", async () => {
  let pressed = 0
  await mount(
    <DropdownMenu defaultOpen>
      {trigger}
      <DropdownMenuContent>
        <DropdownMenuItem disabled onClick={() => pressed++}>
          Resolve
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>,
    async () => {
      const row = rowWithText("Resolve")
      assert.equal(row?.getAttribute("aria-disabled"), "true")
      await click(row ?? null)
      assert.equal(pressed, 0)
    },
  )
})
