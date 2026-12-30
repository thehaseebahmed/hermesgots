/**
 * A message a reader has sent is out of the field for good. The field's text is kept in the drafts
 * table as it is typed and read back when it is drawn, and on a slow device that read lands after the
 * press: the words just sent must not be put back in the field (or kept in the table for the next
 * open), which is what a reader saw as a sent message reappearing in the composer.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { db } from "@/lib/db"
import { draftKey, loadDraft } from "@/lib/drafts"
import { fakeHost } from "./chat-next-host.ts"
import {
  botProfile,
  chatScreen,
  composerField,
  mount,
  seedChats,
  sendFromComposer,
  settle,
  until,
} from "./component-kit.tsx"

const bot = botProfile("hermes")

/**
 * Holds every read of the drafts table until `release`: the field's own read, landing after the press
 * as it does on a device slow enough to type and send before IndexedDB answered.
 */
function holdDraftReads() {
  const drafts = db.drafts as unknown as { get: (key: string) => Promise<unknown> }
  const real = drafts.get.bind(drafts)
  let release = () => {}
  const wait = new Promise<void>((done) => (release = done))
  drafts.get = (key: string) => wait.then(() => real(key))
  return {
    release,
    restore: () => {
      delete (drafts as { get?: unknown }).get
    },
  }
}

test("a message sent before the field's draft is read is not put back in the field", async () => {
  // The chat opens on chat-next, which needs a host to call: it answers as this process's fetch.
  fakeHost("gots-sent-draft")
  const words = "a message sent before its draft was read"
  await seedChats([{ id: "c-sent-draft", title: "Sent draft" }], { bots: [bot] })
  await db.drafts.put({ id: draftKey("c-sent-draft"), text: words, at: 1 })

  const held = holdDraftReads()
  try {
    await mount(chatScreen("c-sent-draft"), async () => {
      await until(async () => Boolean(composerField()), "the composer is drawn")
      await sendFromComposer(words)
      await settle()
      // The read the field made as it was drawn answers now, with the text it was sent.
      held.release()
      await settle()
      await settle()
      assert.equal(composerField()?.value, "", "the sent words stay out of the field")
      assert.equal(
        await loadDraft(draftKey("c-sent-draft")),
        "",
        "and the draft the field kept is retired, so the next open draws an empty field",
      )
    })
  } finally {
    held.restore()
  }
})
