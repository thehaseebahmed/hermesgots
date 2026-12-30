import assert from "node:assert/strict"
import test from "node:test"
import { CompactComposerLauncher } from "@/components/compact-composer-launcher"
import { click, find, mount } from "./component-kit"

const slot = () => find('[data-compact-launcher] [data-slot="composer-controls"] button')

test("one compact launcher chooses review, Stop, positively ready Talk or disabled Send in that order", async () => {
  const calls: string[] = []
  const actions = {
    placeholder: "Message Hermes",
    fieldLabel: "Open composer",
    plus: { label: "Add", onClick: () => calls.push("plus") },
    onOpen: () => calls.push("open"),
    onTalk: () => calls.push("talk"),
    stop: { label: "Stop Hermes", onClick: () => calls.push("stop") },
  }
  await mount(<CompactComposerLauncher {...actions} text="Held draft" files={1} />, async () => {
    assert.equal(slot()?.getAttribute("aria-label"), "Review and send")
    assert.ok(find('[aria-label="1 file attached"]'))
    assert.equal(find('[data-compact-launcher] [aria-label="Stop Hermes"]'), null)
    assert.equal(find('[data-compact-launcher] [aria-label="Talk"]'), null)
    await click(slot())
    assert.deepEqual(calls, ["open"], "the arrow only opens review")
    await click(find('button[aria-label="Add"]'))
    assert.deepEqual(calls, ["open", "plus"])
  })
  await mount(<CompactComposerLauncher {...actions} text="" />, async () => {
    assert.equal(slot()?.getAttribute("aria-label"), "Stop Hermes")
    await click(slot())
    assert.deepEqual(calls, ["open", "plus", "stop"])
  })
  await mount(<CompactComposerLauncher {...actions} stop={undefined} text="" />, async () => {
    assert.equal(slot()?.getAttribute("aria-label"), "Talk")
    await click(slot())
    assert.deepEqual(calls, ["open", "plus", "stop", "talk"])
  })
  await mount(
    <CompactComposerLauncher {...actions} stop={undefined} onTalk={undefined} text="" />,
    async () => {
      assert.equal(slot()?.getAttribute("aria-label"), "Send")
      assert.equal(slot()?.hasAttribute("disabled"), true)
      await click(slot())
      assert.deepEqual(
        calls,
        ["open", "plus", "stop", "talk"],
        "no action while the route is unready",
      )
    },
  )
  await mount(<CompactComposerLauncher {...actions} text="" files={true} />, async () => {
    assert.equal(
      slot()?.getAttribute("aria-label"),
      "Review and send",
      "a file-only draft must review the writer",
    )
    assert.ok(find('[aria-label="Files attached"]'))
    await click(slot())
    assert.deepEqual(calls, ["open", "plus", "stop", "talk", "open"])
  })
})
