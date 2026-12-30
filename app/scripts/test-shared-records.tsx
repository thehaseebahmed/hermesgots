/**
 * The bots and chats every screen reads are read once. A screen that opens beside another has its
 * rows in its first draw, and a write to one record leaves every other the object it was, so rows
 * remembered by their record are not drawn again.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { useState } from "react"

import { db, type Conversation } from "@/lib/db"
import { useAllChats } from "@/lib/shared-records"
import { click, find, mount, until } from "./component-kit"

const chat = (id: string, title = id): Conversation => ({
  id,
  profileId: "p1",
  title,
  createdAt: 1,
  updatedAt: 1,
  changedAt: 1,
})

let seen: (Conversation[] | undefined)[] = []
function Reader({ log = false }: { log?: boolean }) {
  const chats = useAllChats()
  if (log) seen.push(chats)
  return <p>{chats?.map((one) => one.title).join()}</p>
}
function Two() {
  const [second, setSecond] = useState(false)
  return (
    <>
      <Reader />
      <button onClick={() => setSecond(true)} />
      {second && <Reader log />}
    </>
  )
}
const says = (words: string) => () => document.body.textContent!.includes(words)

test("a second screen opens on the rows held, and a write changes only its own record", async () => {
  await db.conversations.bulkPut([chat("a"), chat("b")])
  seen = []
  await mount(<Two />, async () => {
    await until(says("a,b"), "the first screen reads the chats")
    await click(find("button"))
    assert.equal(seen[0]?.length, 2, "the second has them in its first draw")
    const [a, b] = seen.at(-1)!
    await db.conversations.update("b", { title: "renamed" })
    await until(says("a,renamed"), "a write reaches both")
    assert.equal(seen.at(-1)![0], a, "the chat nobody wrote is the same object")
    assert.notEqual(seen.at(-1)![1], b)
  })
})

test("a screen that opens after everyone left reads the device, not what was held", async () => {
  await db.conversations.clear()
  await db.conversations.put(chat("c"))
  await mount(<Reader />, () => until(says("c"), "the chat written since is read"))
})
