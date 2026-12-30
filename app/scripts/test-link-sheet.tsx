/**
 * The *Link a host* sheet: the commands, and one row a host this device links (ADR 0251).
 *
 * A link belongs to the host (ADR 0246), so the list under the commands answers for hosts: a row a
 * host, named as Settings' hosts group names it, saying how many of its bots this device holds and
 * whether the host answers. A bot's own name is no row here; a host's page is where a reader opens
 * one.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { LinkBots, LinkSheet } from "@/components/link-bots"
import { db } from "@/lib/db"

import {
  botProfile,
  findAll,
  json,
  mount,
  seedSettings,
  text,
  until,
  wordsOf,
} from "./component-kit.tsx"

/**
 * Three bots this device linked, on two hosts, and a fetch that answers `/health` for the hosts in
 * `answering` alone. Everything else answers an empty body: the sheet's registry reads are not what
 * these cases are about.
 */
async function seed(answering: string[] = ["one.test", "two.test"]) {
  await seedSettings({ activeProfileId: "bot-1" })
  await db.profiles.clear()
  await db.profiles.bulkPut([
    botProfile("one", {
      id: "bot-1",
      botId: "crumb",
      name: "Alpha",
      hostId: "h-one",
      createdAt: 1,
    }),
    botProfile("one", {
      id: "bot-2",
      botId: "bubble",
      name: "Beta",
      hostId: "h-one",
      createdAt: 2,
    }),
    botProfile("two", { id: "bot-3", botId: "dot", name: "Gamma", hostId: "h-two", createdAt: 3 }),
  ])
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/health"))
      return answering.includes(url.host) ? json({ status: "ok" }) : json({}, 503)
    return json({})
  }) as typeof fetch
}

const rows = () => findAll("ul > li")

test("the sheet lists the hosts, one row each", async () => {
  await seed()
  await mount(<LinkSheet open onOpenChange={() => {}} />, async () => {
    await until(async () => rows().length === 2, "a row a host")
    assert.deepEqual(
      rows().map(wordsOf),
      ["one.test2 bots · Ready", "two.test1 bot · Ready"],
      "each host by its name, over how many of its bots stand here and whether it answers",
    )
    assert.ok(
      !["Alpha", "Beta", "Gamma"].some((name) => text().includes(name)),
      "no bot's own name is a row of this list",
    )
  })
})

test("a host's row answers for its bots, and one answering bot opens the gate", async () => {
  await seed(["one.test"])
  const seen: boolean[] = []
  await mount(<LinkBots onReachable={(ok) => seen.push(ok)} />, async () => {
    await until(
      async () => rows().some((row) => wordsOf(row).includes("Can't reach")),
      "the host that does not answer",
    )
    assert.deepEqual(
      rows().map(wordsOf),
      ["one.test2 bots · Ready", "two.test1 bot · Can't reach it from this device"],
      "the host with one bot answering reads Ready, the other says it cannot be reached",
    )
    assert.ok(rows()[0].querySelector('[class*="bg-success"]'), "the answering host's dot is green")
    assert.ok(rows()[1].querySelector('[class*="bg-warning"]'), "the away host's dot warns")
    await until(async () => seen.at(-1) === true, "one answering bot is enough")
  })
})

test("a host whose every bot is switched off says how many are on, and no verdict", async () => {
  await seed()
  await db.profiles.update("bot-1", { disabled: true })
  await db.profiles.update("bot-2", { disabled: true })
  await mount(<LinkSheet open onOpenChange={() => {}} />, async () => {
    await until(async () => rows().length === 2, "a row a host")
    assert.deepEqual(
      rows().map(wordsOf),
      ["one.test0 of 2 bots on", "two.test1 bot · Ready"],
      "nothing to ask of a host whose bots are all off, so it says only how many are on",
    )
    assert.equal(
      rows()[0].querySelector('[class*="bg-success"], [class*="bg-warning"]'),
      null,
      "and its dot says neither ready nor away",
    )
  })
})

test("with nothing linked, the sheet waits for a host", async () => {
  await seed()
  await db.profiles.clear()
  await mount(<LinkSheet open onOpenChange={() => {}} />, async () => {
    await until(async () => text().includes("Waiting for a host to link…"), "the wait")
    assert.deepEqual(
      rows().map(wordsOf),
      ["Waiting for a host to link…", "Sync is locked on this device."],
      "the wait, and why nothing arrives on a device whose sync is locked",
    )
  })
})
