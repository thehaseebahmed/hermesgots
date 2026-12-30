/**
 * A changed file's viewer: its edits together in one diff, as a sheet on a phone and embedded in
 * the work pane on a wider screen.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { editDiffOf } from "@/chat-next/steps"
import { changesOf } from "@/lib/session-work"
import { ChangeSheet } from "@/components/change-sheet"
import { DeviceProvider } from "@/components/responsive"
import { find, mount, settle } from "./component-kit"

const patch = (path: string, from: string, to: string, at = 1) => ({
  name: "patch",
  arguments: JSON.stringify({ path, old_string: from, new_string: to }),
  result: JSON.stringify({
    success: true,
    diff: `--- a\n+++ b\n@@ -${at} +${at} @@\n-${from}\n+${to}`,
  }),
})

const turns = [
  {
    parts: [
      {
        kind: "tools",
        calls: [
          patch("src/app/drawer.tsx", "width: 280", "width: 320"),
          {
            name: "write_file",
            arguments: JSON.stringify({ path: "src/app/notes.md", content: "One\nTwo" }),
          },
          patch("src/app/drawer.tsx", "open", "shut", 40),
        ],
      },
    ],
  },
]

function Sheet({ embedded }: { embedded?: boolean }) {
  const changes = changesOf(turns)
  return (
    <DeviceProvider device={embedded ? "desktop" : "phone"}>
      <ChangeSheet
        changes={changes}
        path={changes[0].path}
        onClose={() => undefined}
        embedded={embedded}
      />
    </DeviceProvider>
  )
}

test("a changed file's sheet shows all its edits together", async () => {
  await mount(<Sheet />, async () => {
    await settle()
    const dialog = find('[role="dialog"]')
    assert.ok(dialog, "the phone sheet is drawn")
    const sheet = () => dialog?.textContent ?? document.body.textContent ?? ""
    assert.match(sheet(), /drawer\.tsx/)
    assert.match(sheet(), /src\/app/)
    assert.match(sheet(), /\+2/)
    assert.match(sheet(), /−2/)
    assert.doesNotMatch(sheet(), /\b\d+ edits?\b/, "no edit count line is drawn")
    assert.equal(dialog?.querySelector("footer"), null, "the code block has no footer under it")
    assert.ok(dialog?.querySelector(":scope > header"), "the viewer's header heads the sheet")
    assert.equal(find('[role="tab"]'), null, "no per-edit picker is drawn")
    assert.doesNotMatch(sheet(), /Edit 1|Edit 2/, "the edits are not split into cards")
    assert.equal(
      find('button[aria-label="Previous file"]'),
      null,
      "a changed file does not step to another file",
    )
    assert.equal(find('button[aria-label="Next file"]'), null)
    assert.doesNotMatch(sheet(), /notes\.md/, "the viewer stays on the file that was opened")
    const body = find('[role="group"][aria-label="Changes"]')
    assert.match(body?.textContent ?? "", /width: 320/)
    assert.match(
      body?.textContent ?? "",
      /40.*open.*40.*shut/s,
      "each line carries its own number in the file",
    )
    assert.match(body?.getAttribute("class") ?? "", /\bborder-y\b/)
    assert.doesNotMatch(body?.getAttribute("class") ?? "", /\brounded/, "the code block is square")
    assert.equal(
      body?.parentElement,
      dialog,
      "only the code block is bordered, not a card around all",
    )
  })
})

test("an embedded viewer fills its pane and keeps Close", async () => {
  await mount(<Sheet embedded />, async () => {
    await settle()
    const dialog = find('[role="dialog"]')
    assert.equal(dialog?.tagName, "SECTION", "the embedded frame is a pane section")
    assert.match(dialog?.getAttribute("class") ?? "", /\bw-full\b/)
    assert.ok(dialog?.querySelector(":scope > header"), "the header heads the pane")
    assert.ok(find('button[aria-label="Close"]'), "the wide pane keeps Close")
    assert.equal(find('button[aria-label="Next file"]'), null, "the pane has no file arrows")
  })
})

test("a write that failed shows no diff, since the file never changed", () => {
  const failed = {
    name: "write_file",
    arguments: JSON.stringify({ path: "src/a.ts", content: "one\ntwo" }),
    result: JSON.stringify({ success: false, error: "permission denied" }),
  }
  assert.deepEqual(editDiffOf(failed), [])
  assert.deepEqual(changesOf([{ parts: [{ kind: "tools", calls: [failed] }] }]), [])
})
