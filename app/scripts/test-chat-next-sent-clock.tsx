/**
 * A chat the reader has sent in is in the list from the press, whatever the host does with the turn.
 * A send moves the chat's clock as it goes out — the rule the old screen's sends already keep — so a
 * message the host has not taken yet still leaves a chat the reader can come back to.
 */
import test from "node:test"

import { listingChats } from "@/lib/chat-rows"
import { db } from "@/lib/db"
import { fakeHost } from "./chat-next-host.ts"
import {
  botProfile,
  chatScreen,
  composerField,
  mount,
  seedChats,
  sendFromComposer,
  until,
} from "./component-kit.tsx"

const bot = botProfile("hermes")

test("a send the host has not taken yet leaves a chat the list draws", async () => {
  const host = fakeHost("gots-sent-clock")
  await seedChats([{ id: "c-sent-clock", title: "Sent clock" }], { bots: [bot] })
  // Nothing is taken: no run, and no row for the turn.
  const held = host.holdRuns()
  try {
    await mount(chatScreen("c-sent-clock"), async () => {
      await until(async () => Boolean(composerField()), "the composer is drawn")
      await sendFromComposer("a message the host has not taken")
      await until(
        async () => (await listingChats([(await db.conversations.get("c-sent-clock"))!])).length === 1,
        "the list to draw the chat the reader sent in",
      )
    })
  } finally {
    held.release()
  }
})
