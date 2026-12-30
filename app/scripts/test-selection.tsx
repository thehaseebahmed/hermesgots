/**
 * A list's selection: a hold picks a row without opening it, a tap then toggles rows, back leaves the
 * selection, and a batch takes its rows off the list at the press and brings back the refused ones.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useState } from "react"

import { SelectionBar, SelectionScope, usePick, useSelection } from "@/components/selection"
import { closeTopOverlay } from "@/lib/overlay-back"
import { click, find, mount, settle, until } from "./component-kit"

function Row({ id, onOpen }: { id: string; onOpen: (id: string) => void }) {
  const pick = usePick(id, () => onOpen(id))
  return (
    <button type="button" data-row={id} {...pick.props}>
      {id}
    </button>
  )
}

/** What the list's selection holds, read off the page. */
const picked = () => find("[data-picked]")?.getAttribute("data-picked")?.split(",").filter(Boolean)

function List({
  ids: start,
  onOpen,
  task,
}: {
  ids: string[]
  onOpen: (id: string) => void
  task: (keys: string[]) => Promise<string[]>
}) {
  const [ids, setIds] = useState(start)
  const sel = useSelection(ids)
  const rows = ids.filter((id) => !sel.gone.has(id))
  return (
    <SelectionScope value={sel}>
      <output data-picked={sel.picked.join(",")} />
      <button type="button" data-host-drop onClick={() => setIds((was) => was.slice(1))} />
      <button type="button" data-host-back onClick={() => setIds(start)} />
      {rows.map((id) => (
        <Row key={id} id={id} onOpen={onOpen} />
      ))}
      {sel.selecting && (
        <SelectionBar count={sel.picked.length} onDone={sel.clear}>
          <button
            type="button"
            data-delete
            onClick={() => sel.run(sel.picked, task, { hide: true, failed: () => "refused" })}
          >
            Delete
          </button>
        </SelectionBar>
      )}
    </SelectionScope>
  )
}

const hold = async (el: Element | null) => {
  assert.ok(el)
  await act(async () => {
    el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
  })
  await settle()
}

test("a hold picks a row, a tap then toggles rows instead of opening them, and back leaves", async () => {
  const opened: string[] = []
  await mount(
    <List ids={["a", "b", "c"]} onOpen={(id) => opened.push(id)} task={async () => []} />,
    async () => {
      await hold(find('[data-row="a"]'))
      assert.deepEqual(picked(), ["a"])
      assert.equal(find('[data-row="a"]')?.getAttribute("aria-pressed"), "true")
      await click(find('[data-row="b"]'))
      assert.deepEqual(picked(), ["a", "b"])
      await click(find('[data-row="a"]'))
      assert.deepEqual(picked(), ["b"])
      assert.ok(find('[role="toolbar"][aria-label="1 selected"]'))
      assert.deepEqual(opened, [])
      await act(async () => void closeTopOverlay())
      await settle()
      assert.deepEqual(picked(), [])
      await click(find('[data-row="c"]'))
      assert.deepEqual(opened, ["c"])
    },
  )
})

test("a batch hides its rows at the press and brings back only the ones refused", async () => {
  let finish: (refused: string[]) => void = () => {}
  const task = () => new Promise<string[]>((resolve) => (finish = resolve))
  await mount(<List ids={["a", "b", "c"]} onOpen={() => {}} task={task} />, async () => {
    await hold(find('[data-row="a"]'))
    await click(find('[data-row="b"]'))
    await click(find("[data-delete]"))
    assert.deepEqual(picked(), [], "the selection goes at the press")
    assert.equal(find('[data-row="a"]'), null)
    assert.equal(find('[data-row="b"]'), null)
    assert.ok(find('[data-row="c"]'))
    await act(async () => finish(["b"]))
    await until(() => find('[data-row="b"]') !== null, "the refused row comes back")
    assert.equal(find('[data-row="a"]'), null)
  })
})

test("a row a batch hid is forgotten once its list drops it, so it draws when it comes back", async () => {
  await mount(<List ids={["a", "b"]} onOpen={() => {}} task={async () => []} />, async () => {
    await hold(find('[data-row="a"]'))
    await click(find("[data-delete]"))
    assert.equal(find('[data-row="a"]'), null, "hidden at the press")
    await click(find("[data-host-drop]"))
    await click(find("[data-host-back]"))
    assert.ok(find('[data-row="a"]'), "the row the host listed again draws")
  })
})
