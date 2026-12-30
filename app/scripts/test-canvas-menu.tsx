/**
 * A canvas's `…`, drawn by every head that carries it (ADR 0130): Export where the host saves one,
 * Pin and Archive over a rule, Delete under it, the question the delete opens, and the sentence its
 * answer leaves (ADR 0234).
 *
 * The menu is mounted alone here — what it asks and what it says are its own, and both of the canvas's
 * screens draw the same component — so a case can answer the question without a canvas's host, and the
 * screen tests read the head this stands in.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { CanvasMenu } from "@/components/canvas-menu"
import type { Canvas, CanvasChanges } from "@/lib/canvases"

import {
  click,
  find,
  findAll,
  findText,
  missing,
  mount,
  until,
  withToasts,
  wordsOf,
} from "./component-kit.tsx"

const CANVAS: Canvas = {
  id: "c1",
  profileId: "bot-1",
  title: "A tip calculator",
  version: 3,
  pinned: false,
  archived: false,
  vault: false,
  at: 5,
  createdAt: 1,
  sessionId: "gots-chat-1",
  chatId: "chat-1",
  canUndo: false,
}

/** A canvas as the reader marked it, so a case can read the way back in the menu's words. */
const marked = (patch: Partial<Canvas>): Canvas => ({ ...CANVAS, ...patch })

/** The menu's rows, in the order they are drawn, a rule between groups drawn as its own mark. */
const drawn = () =>
  [...(find('[data-slot="dropdown-menu-content"]')?.children ?? [])].map((child) =>
    child.getAttribute("data-slot") === "dropdown-menu-separator" ? "—" : wordsOf(child),
  )
const row = (id: string) => find(`[data-bar-menu-item="${id}"]`)

/** What a case's menu was asked to do, so one press can be read twice: the mark and the delete. */
function serves(canvas: Canvas, { failMark = false, exportable = false } = {}) {
  const writes: CanvasChanges[] = []
  const removes: number[] = []
  const menu = (
    <CanvasMenu
      canvas={canvas}
      exportable={exportable}
      onUpdate={async (changes) => {
        writes.push(changes)
        if (failMark) throw new Error("The host said no.")
      }}
      onRemove={async () => void removes.push(1)}
    />
  )
  return { menu, writes, removes }
}

async function open() {
  await until(() => Boolean(find('button[aria-label="Canvas options"]')), "the head's `…`")
  await click(find('button[aria-label="Canvas options"]'))
  await until(() => findAll('[role="menuitem"]').length > 0, "the menu to open")
}

test("a canvas's `…` reads Pin and Archive, then Delete under a rule", async () => {
  const { menu } = serves(CANVAS)
  await mount(menu, async () => {
    await open()
    assert.deepEqual(drawn(), ["Pin", "Archive", "—", "Delete"], "the one order there is")
    for (const id of ["pin", "archive", "delete"])
      assert.ok(row(id)?.classList.contains("min-h-11"), `${id} stands at the app's 44px floor`)
    assert.equal(row("pin")?.getAttribute("data-variant"), "default", "a mark is no ending")
    assert.equal(row("delete")?.getAttribute("data-variant"), "destructive", "and the ending is")
  })
})

test("Export is the menu's first row where the host saves one, and opens its own sheet", async () => {
  const { menu } = serves(CANVAS, { exportable: true })
  await mount(menu, async () => {
    await open()
    assert.deepEqual(
      drawn(),
      ["Export", "—", "Pin", "Archive", "—", "Delete"],
      "the action above the marks, as a project's Edit stands above them",
    )
    assert.equal(row("export")?.getAttribute("data-variant"), "default", "saving is no ending")
    assert.ok(row("export")?.classList.contains("min-h-11"), "and it stands at the app's 44px floor")
    await click(row("export"))
    await until(() => Boolean(find("[data-canvas-export]")), "the export sheet")
  })
})

test("a canvas with no page has nothing to save, and a host without the route offers neither", async () => {
  // The first version is what makes a page at all, so a canvas still being built has no file to write.
  await mount(serves(marked({ version: 0 }), { exportable: true }).menu, async () => {
    await open()
    assert.deepEqual(drawn(), ["Pin", "Archive", "—", "Delete"], "no row to save nothing with")
  })
  await mount(serves(CANVAS, { exportable: false }).menu, async () => {
    await open()
    assert.deepEqual(drawn(), ["Pin", "Archive", "—", "Delete"], "and no row where the host has none")
  })
})

test("a mark the record already holds offers its way back", async () => {
  const { menu } = serves(marked({ pinned: true, archived: true }))
  await mount(menu, async () => {
    await open()
    assert.deepEqual(wordsOf(findAll('[role="menuitem"]')[0]!), "Unpin")
    assert.deepEqual(wordsOf(findAll('[role="menuitem"]')[1]!), "Unarchive")
  })
})

test("Pin writes the mark the record did not hold", async () => {
  const { menu, writes } = serves(CANVAS)
  await mount(menu, async () => {
    await open()
    await click(findAll('[role="menuitem"]').find((one) => wordsOf(one) === "Pin") ?? null)
    await until(() => writes.length === 1, "the mark to be written")
    assert.deepEqual(writes[0], { pinned: true }, "the one field a pin changes")
  })
})

test("a mark the host refuses leaves the record as it was, and says nothing", async () => {
  const { menu, writes } = serves(CANVAS, { failMark: true })
  await withToasts(async (said) => {
    await mount(menu, async () => {
      await open()
      await click(findAll('[role="menuitem"]').find((one) => wordsOf(one) === "Archive") ?? null)
      await until(() => writes.length === 1, "the mark to be written")
      assert.deepEqual(writes[0], { archived: true })
      assert.deepEqual(said, [], "a refused mark is not a sentence the menu says")
    })
  })
})

test("Delete asks once, writes nothing until it is answered, then says what it did", async () => {
  const { menu, removes } = serves(CANVAS)
  await withToasts(async (said) => {
    await mount(menu, async () => {
      await open()
      await click(findAll('[role="menuitem"]').find((one) => wordsOf(one) === "Delete") ?? null)
      await until(
        () => Boolean(findText('[role="alertdialog"]', "Delete A tip calculator?")),
        "the question",
      )
      assert.match(
        wordsOf(find('[role="alertdialog"]')),
        /Its page, data and chat go with it\. This can't be undone\./,
        "the question says what goes",
      )
      assert.equal(removes.length, 0, "a question asked is not a canvas deleted")
      await click(findText('[role="alertdialog"] button', "Delete"))
      await until(() => removes.length === 1, "the delete to run")
      await until(() => said.includes("Canvas deleted."), "the sentence its answer leaves")
      assert.ok(missing('[role="alertdialog"]'), "and the question closed")
    })
  })
})

test("Keep it closes the question and deletes nothing", async () => {
  const { menu, removes } = serves(CANVAS)
  await withToasts(async (said) => {
    await mount(menu, async () => {
      await open()
      await click(findAll('[role="menuitem"]').find((one) => wordsOf(one) === "Delete") ?? null)
      await until(() => Boolean(find('[role="alertdialog"]')), "the question")
      await click(findText('[role="alertdialog"] button', "Keep it"))
      await until(() => !find('[role="alertdialog"]'), "the question to close")
      assert.equal(removes.length, 0, "nothing was deleted")
      assert.deepEqual(said, [], "and nothing was said")
    })
  })
})
