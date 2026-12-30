/**
 * The selection bar (`components/selection-bar.tsx`): the verbs a pick offers follow the rows it
 * really holds — a mix of a chat and a code session greys Resolve out and keeps Archive and Delete —
 * and each verb writes the mark its own row's `…` already makes, the whole pick at once. Delete asks
 * once, for the lot, in the words the kinds it holds earn. A press lets the batch go: the selection is
 * put away at once and the rows are written behind it, side by side, so no host holds the screen.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { SelectionBar } from "@/components/selection-bar"
import { botProfile, click, find, findText, json, mount, until } from "./component-kit.tsx"
import { db, type Conversation, type Profile } from "@/lib/db"

const bot = botProfile("alpha", { id: "bot-1", botId: "crumb" })

const row = (id: string, patch: Partial<Conversation> = {}): Conversation => ({
  id,
  profileId: bot.id,
  title: id,
  titleEdited: true,
  hermesSessionId: `gots-${id}`,
  createdAt: 1,
  updatedAt: 2,
  changedAt: 1,
  ...patch,
})

async function seed(
  rows: Conversation[],
  answer: (url: string) => Response = () => json({}),
  written: Profile = bot,
) {
  await db.profiles.clear()
  await db.profiles.put(written)
  await db.conversations.clear()
  await db.messages.clear()
  await db.settings.clear()
  await db.conversations.bulkPut(rows)
  // A host that answers nothing about its features: an archive and a session's close then write
  // nothing on it, which is the app's own behaviour towards a plugin from before those routes.
  globalThis.fetch = (async (input: RequestInfo | URL) =>
    answer(input instanceof Request ? input.url : String(input))) as unknown as typeof fetch
}

const slot = (verb: string) => `[data-slot="select-${verb}"]`

const off = (verb: string) => {
  const button = find(slot(verb))
  assert.ok(button, `the bar draws ${verb}`)
  return button.hasAttribute("disabled") || button.getAttribute("aria-disabled") === "true"
}

/** One bar over the ids a case picked, with the way out counted. */
async function bar(ids: string[], body: (cleared: number[]) => Promise<void>) {
  const cleared: number[] = []
  await mount(
    <SelectionBar ids={ids} onClear={() => cleared.push(cleared.length + 1)} />,
    async () => {
      await until(async () => (await db.conversations.count()) > 0, "the device")
      await body(cleared)
    },
  )
}

const left = (cleared: number[]) =>
  assert.deepEqual(cleared, [1], "the way out was taken once, at the press")

test("a pick mixing a chat with a code session greys Resolve out and keeps the rest", async () => {
  await seed([row("a-chat"), row("a-session", { projectId: "p_1" })])
  await bar(["a-chat", "a-session"], async () => {
    assert.equal(
      (find('[data-slot="selection-count"]')?.textContent ?? "").trim(),
      "2 selected",
      "the bar counts the pick",
    )
    assert.equal(off("resolve"), true, "Resolve is greyed: a chat is never resolved")
    assert.equal(off("archive"), false, "Archive stands for both")
    assert.equal(off("delete"), false, "and so does Delete")
  })
})

test("a code session alone offers Resolve, and a put-away row leaves Delete alone", async () => {
  await seed([row("a-session", { projectId: "p_1" })])
  await bar(["a-session"], async () => {
    assert.equal(off("resolve"), false, "a code session is resolved")
    assert.equal(off("archive"), false)
  })
  await seed([row("a-chat", { archived: true })])
  await bar(["a-chat"], async () => {
    assert.equal(off("archive"), true, "an archived row has no archive left to make")
    assert.equal(off("resolve"), true)
    assert.equal(off("delete"), false, "and is still taken away")
  })
})

test("Archive writes the mark on every picked row", async () => {
  await seed([row("a-chat"), row("a-session", { projectId: "p_1" })])
  await bar(["a-chat", "a-session"], async (cleared) => {
    await click(find(slot("archive")))
    await until(
      async () =>
        Boolean((await db.conversations.get("a-chat"))?.archived) &&
        Boolean((await db.conversations.get("a-session"))?.archived),
      "both rows put away",
    )
    left(cleared)
  })
})

test("Resolve flips the mark on the picked session alone", async () => {
  await seed([row("a-session", { projectId: "p_1" }), row("b-session", { projectId: "p_1" })])
  await bar(["a-session"], async (cleared) => {
    await click(find(slot("resolve")))
    await until(
      async () => Boolean((await db.conversations.get("a-session"))?.resolvedAt),
      "the session resolved",
    )
    assert.equal(
      (await db.conversations.get("b-session"))?.resolvedAt,
      undefined,
      "and the one not picked untouched",
    )
    left(cleared)
  })
})

test("Delete asks once for the whole pick, in the kinds it holds, and takes the rows away", async () => {
  await seed([row("a-chat"), row("a-session", { projectId: "p_1" })])
  await bar(["a-chat", "a-session"], async (cleared) => {
    await click(find(slot("delete")))
    await until(
      async () => Boolean(findText("[role=alertdialog]", "Delete 1 chat and 1 session?")),
      "the ask",
    )
    await click(findText("[role=alertdialog] button", "Delete"))
    await until(async () => (await db.conversations.count()) === 0, "the whole pick taken away")
    left(cleared)
  })
})

const count = () => (find('[data-slot="selection-count"]')?.textContent ?? "").trim()

test("the count follows the rows really held, so an id that has gone is not counted", async () => {
  // A row can leave from under a standing selection — taken on another device, archived where it is
  // drawn — and the ids are then the intent, not the pick. Counting them would put a number in the
  // bar that the verbs beside it disagree with.
  await seed([row("a-chat")])
  await bar(["a-chat", "a-ghost"], async () => {
    await until(() => !off("delete"), "the verbs to settle on the one row still here")
    assert.equal(count(), "1 selected", "the bar counts what it can act on")
  })
})

test("Archive closes a code session's work on its host, as its own `…` does", async () => {
  // A session's own Archive stops its run and closes what it left on the host before the row moves.
  // A batch that only flipped the flag would put a session away while its work kept running.
  const asked: string[] = []
  await seed(
    [row("a-session", { projectId: "p_1" })],
    (url) => {
      asked.push(url)
      return url.endsWith("/closes")
        ? json({ session_id: "gots-a-session", state: "done", results: [] })
        : json({ version: "1.0.0", features: ["closes"] })
    },
    botProfile("alpha-closes", { id: "bot-1", botId: "crumb" }),
  )
  await bar(["a-session"], async () => {
    await click(find(slot("archive")))
    // The row's own Archive does not wait on its host, so neither does the batch: the ask goes out and
    // the row moves behind it. Waiting on the ask is what this case can prove, not the order.
    await until(
      async () => asked.some((url) => url.endsWith("/closes")),
      "the host asked to close the session's work",
    )
    assert.ok(
      Boolean((await db.conversations.get("a-session"))?.archived),
      "and the row is put away",
    )
  })
})

test("a press puts the selection away at once, while a host that has not answered is still asked", async () => {
  // The bar used to hold its buttons and the selection until every host had answered, one row
  // after another, so a slow host froze the screen for as long as the whole pick took.
  const held: Array<() => void> = []
  const asked: string[] = []
  await seed(
    [row("a-session", { projectId: "p_1" }), row("b-session", { projectId: "p_1" })],
    (url) => {
      asked.push(url)
      return url.endsWith("/closes")
        ? json({ session_id: "gots", state: "done", results: [] })
        : json({ version: "1.0.0", features: ["closes", "session_archive"] })
    },
    botProfile("alpha-slow", { id: "bot-1", botId: "crumb" }),
  )
  const slow = globalThis.fetch
  // Every archive ask hangs until the case lets it go; everything else answers at once.
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url.includes("/archive")) {
      asked.push(url)
      await new Promise<void>((done) => held.push(done))
      return json({ ok: true })
    }
    return slow(input, init)
  }) as unknown as typeof fetch
  await bar(["a-session", "b-session"], async (cleared) => {
    await click(find(slot("archive")))
    left(cleared)
    await until(
      async () =>
        Boolean((await db.conversations.get("a-session"))?.archived) &&
        Boolean((await db.conversations.get("b-session"))?.archived),
      "both rows put away while their host has not answered",
    )
    await until(async () => held.length === 2, "both rows asked of the host side by side")
    for (const done of held) done()
  })
})

test("a refused row is told once, as a count, after the selection has gone", async () => {
  const told: string[] = []
  const { tell } = await import("@/lib/tell")
  const error = tell.error
  tell.error = (text: string) => void told.push(text)
  try {
    await seed([row("a-chat"), row("a-room", { room: { members: [] } as never })], () =>
      json({}, 500),
    )
    await bar(["a-chat", "a-room"], async (cleared) => {
      await click(find(slot("delete")))
      await until(async () => Boolean(findText("[role=alertdialog] button", "Delete")), "the ask")
      await click(findText("[role=alertdialog] button", "Delete"))
      left(cleared)
      await until(async () => told.length > 0, "the refusal told")
      assert.deepEqual(told, ["Couldn't finish 1 of the 2."])
      assert.equal(await db.conversations.get("a-chat"), undefined, "the chat still went")
    })
  } finally {
    tell.error = error
  }
})

/** A host whose plugin takes a batch, reading it back as `running` until the case finishes it. */
function batchHost(
  log: { url: string; body?: unknown }[],
  finished: () => boolean,
  { takes = true, lost = false }: { takes?: boolean; lost?: boolean } = {},
) {
  const total: Record<string, number> = {}
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined
    log.push({ url, body })
    if (url.endsWith("/batch") && init?.method === "POST") {
      if (!takes) return json({ error: { message: "away" } }, 503)
      total[body.id] = body.rows.length
      return json(
        { id: body.id, state: "running", total: body.rows.length, done: 0, refused: [] },
        202,
      )
    }
    const read = /\/batch\/([^/]+)$/.exec(url)
    if (read) {
      const id = decodeURIComponent(read[1])
      if (lost) return json({ id, state: "none" })
      const n = total[id] ?? 0
      return json(
        finished()
          ? { id, state: "done", total: n, done: n, refused: [] }
          : { id, state: "running", total: n, done: 0, refused: [] },
      )
    }
    if (url.endsWith("/archived")) return json({ archived: true, host: true })
    return json({ version: "1.0.0", features: ["batch", "closes", "session_archive", "rooms"] })
  }
}

test("a host that takes a batch is handed the whole pick in one request", async () => {
  // Asked one row at a time from the app, closing the app mid-batch left the rest undone on the host.
  const log: { url: string; body?: unknown }[] = []
  await seed(
    [row("a-chat"), row("a-session", { projectId: "p_1" })],
    () => json({}),
    botProfile("alpha-batch", { id: "bot-1", botId: "crumb" }),
  )
  globalThis.fetch = batchHost(log, () => true) as unknown as typeof fetch
  await bar(["a-chat", "a-session"], async (cleared) => {
    await click(find(slot("archive")))
    left(cleared)
    await until(
      async () =>
        Boolean((await db.conversations.get("a-chat"))?.archived) &&
        Boolean((await db.conversations.get("a-session"))?.archived),
      "both rows put away on this device at once",
    )
    await until(async () => log.some((ask) => ask.url.endsWith("/batch")), "the batch handed over")
    const handed = log.filter((ask) => ask.url.endsWith("/batch"))
    assert.equal(handed.length, 1, "one request for the whole pick")
    assert.deepEqual((handed[0].body as { verb: string; rows: unknown }).verb, "archive")
    assert.deepEqual((handed[0].body as { rows: unknown }).rows, [
      { id: "a-chat", kind: "chat" },
      { id: "a-session", kind: "session", session: "gots-a-session" },
    ])
    assert.equal(
      log.filter((ask) => ask.url.includes("/archived") || ask.url.endsWith("/closes")).length,
      0,
      "and no row is asked of the host one by one",
    )
  })
})

test("a room handed over for Delete leaves this device once its host has disbanded it", async () => {
  const log: { url: string; body?: unknown }[] = []
  let disbanded = false
  await seed(
    [
      row("a-chat"),
      row("a-room", {
        room: { id: "a-room", members: [{ memberId: "m1", profile: "default", handle: "hermes" }] },
      } as Partial<Conversation>),
    ],
    () => json({}),
    botProfile("alpha-batch", { id: "bot-1", botId: "crumb", hermesProfile: "default" }),
  )
  globalThis.fetch = batchHost(log, () => disbanded) as unknown as typeof fetch
  await bar(["a-chat", "a-room"], async (cleared) => {
    await click(find(slot("delete")))
    await until(async () => Boolean(findText("[role=alertdialog] button", "Delete")), "the ask")
    await click(findText("[role=alertdialog] button", "Delete"))
    left(cleared)
    await until(async () => !(await db.conversations.get("a-chat")), "the chat gone at once")
    await until(async () => log.some((ask) => ask.url.endsWith("/batch")), "the batch handed over")
    assert.ok(await db.conversations.get("a-room"), "the room stands while its host disbands it")
    disbanded = true
    await until(async () => !(await db.conversations.get("a-room")), "the room gone once disbanded")
  })
})

/** Counts the device writes a row took, so a write made twice is seen. */
async function countWrites(id: string, body: () => Promise<void>) {
  let writes = 0
  const hook = (changes: unknown, key: unknown) => {
    if (key === id && changes) writes += 1
  }
  db.conversations.hook("updating", hook)
  try {
    await body()
  } finally {
    db.conversations.hook("updating").unsubscribe(hook)
  }
  return writes
}

for (const { name, options } of [
  { name: "a host that will not take the batch", options: { takes: false } },
  { name: "a host that lost the batch it took", options: { lost: true } },
]) {
  test(`${name} is asked the host half row by row, and the device half is written once`, async () => {
    // The fallback once re-ran every row's whole write: the device's mark a second time, and for a
    // room a second disband the host answered 404, counted as a refusal of a row that went.
    const log: { url: string; body?: unknown }[] = []
    await seed(
      [row("a-chat")],
      () => json({}),
      botProfile("alpha-batch", { id: "bot-1", botId: "crumb" }),
    )
    globalThis.fetch = batchHost(log, () => true, options) as unknown as typeof fetch
    const writes = await countWrites("a-chat", async () => {
      await bar(["a-chat"], async () => {
        await click(find(slot("archive")))
        await until(
          async () => log.some((ask) => ask.url.endsWith("/chats/a-chat/archived")),
          "Hermes's flag asked for the row",
        )
      })
    })
    assert.equal(writes, 1, "the device's mark written once")
    assert.ok((await db.conversations.get("a-chat"))?.archived, "and it stands")
    if (options.takes === false) {
      const posts = log.filter((ask) => ask.url.endsWith("/batch"))
      assert.equal(posts.length, 2, "asked twice before giving up")
      assert.equal(
        (posts[0].body as { id: string }).id,
        (posts[1].body as { id: string }).id,
        "under one id, so a lost answer reads back the batch it started",
      )
    }
  })
}
