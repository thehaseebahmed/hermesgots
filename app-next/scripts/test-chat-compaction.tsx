/**
 * A chat Hermes compacted shows the messages the compaction archived. app-next reads the live
 * transcript on open, which leaves only the summary and the rows written after it. The archived rows
 * are read once the top of the log is in view; the host answers that read with
 * `include_compacted=true`.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { ChatDriver } from "@/chat-next/driver"
import type { Turn } from "@/chat-next/fold"
import { db } from "@/lib/db"
import { BotHubScreen } from "@/screens/bot-hub"
import { click, find, mount, until } from "./component-kit"
import { recorded } from "./chat-next-fixtures"

const HOST = "https://h.invalid"
const SESSION = "fixture-compaction"

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })

const wait = () => new Promise((resolve) => setTimeout(resolve, 30))

/** A host holding the recorded compacted session: live rows by default, the display read when asked. */
function host(
  rows = recorded("compaction.live.json").data,
  archive = recorded("compaction.archive.json").data,
) {
  const asked: { offset: number; limit: number; archive: boolean }[] = []
  let mode: "rows" | "empty" | "fail" = "rows"
  let compactions: { at: number; row?: number }[] | undefined
  let hold: Promise<void> | undefined
  let release: (() => void) | undefined
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/health")) return json({ status: "ok" })
    if (url.pathname.includes("/plugins/gots/info")) return json({})
    if (url.pathname.endsWith("/runs/live")) return json({ run_ids: {} })
    if (url.pathname.endsWith("/agents")) return json({ agents: [] })
    if (url.pathname.endsWith("/queue")) return json({})
    if (url.pathname.endsWith("/failure")) return json({})
    if (url.pathname.endsWith(`/sessions/${SESSION}/context`))
      return compactions === undefined ? json({}, 404) : json({ compactions })
    if (url.pathname.endsWith(`/sessions/${SESSION}/messages`)) {
      const archiveRead = url.searchParams.get("include_compacted") === "true"
      const offset = Number(url.searchParams.get("offset") ?? 0)
      const limit = Number(url.searchParams.get("limit") ?? 50)
      asked.push({ offset, limit, archive: archiveRead })
      if (archiveRead) {
        if (hold) await hold
        if (mode === "fail") return json({ error: { message: "no archive" } }, 500)
      }
      const all = archiveRead ? (mode === "empty" ? [] : archive) : rows
      const end = Math.max(0, all.length - offset)
      return json({ data: all.slice(Math.max(0, end - limit), end) })
    }
    return json({}, 404)
  }) as typeof fetch
  return {
    asked,
    archive: (next: "rows" | "empty" | "fail") => {
      mode = next
    },
    serve: (nextRows: unknown[], nextArchive: unknown[]) => {
      rows = nextRows
      archive = nextArchive
    },
    setCompactions: (list: { at: number; row?: number }[]) => {
      compactions = list
    },
    holdArchive: () => {
      hold = new Promise<void>((done) => {
        release = done
      })
    },
    releaseArchive: () => {
      release?.()
      release = undefined
      hold = undefined
    },
  }
}

/** A chat this device has read whole, and the same chat once the host compacted it. */
const spoke = (id: number, role: string, content: string, timestamp = id) => ({
  id,
  role,
  content,
  timestamp,
  ...(role === "assistant" ? { finish_reason: "stop" } : {}),
})
const BEFORE = [
  spoke(1, "user", "Question one"),
  spoke(2, "assistant", "Answer one"),
  spoke(3, "user", "Question two"),
  spoke(4, "assistant", "Answer two"),
]
// A turn this device never read.
const MISSED = [
  spoke(5, "user", "Question missed", 2.5),
  spoke(6, "assistant", "Answer missed", 2.6),
]
const AFTER = [
  { ...spoke(10, "user", ""), display_kind: "hidden" },
  // The newest turn this device had, written again: the request keeps its time.
  spoke(11, "user", "Question two", 3),
  spoke(12, "assistant", "Answer two"),
  spoke(13, "user", "Question three"),
  spoke(14, "assistant", "Answer three"),
]

/** Opens a chat read before its compaction, then the same chat after it. */
async function compact(fake: ReturnType<typeof host>) {
  const first = await open()
  first.close()
  await wait()
  fake.serve(AFTER, [...BEFORE.slice(0, 2), ...MISSED, ...AFTER])
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" })
  await driver.open()
  await wait()
  return driver
}

const transcriptText = (driver: ChatDriver) =>
  driver
    .get()
    .turns.flatMap((turn) => [
      turn.user,
      ...turn.parts.flatMap((part) => (part.kind === "text" ? [part.text] : [])),
    ])
    .join("\n")

async function seed() {
  await db.profiles.clear()
  await db.conversations.clear()
  await db.sessionRows.clear()
  await db.sessionStates.clear()
  await db.profiles.put({
    id: "p1",
    name: "Hermes",
    baseUrl: `${HOST}/v1`,
    apiKey: "k",
    model: "",
    botId: "p1",
    createdAt: 1,
    updatedAt: 1,
  })
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    hermesSessionId: SESSION,
    title: "Main",
    main: true,
    createdAt: 1,
    updatedAt: 1,
    changedAt: 1,
  })
}

async function open() {
  await seed()
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" })
  await driver.open()
  await wait()
  return driver
}

test("a compacted chat offers its archived rows and loads them on request", async () => {
  const fake = host()
  const driver = await open()
  try {
    assert.ok(driver.get().earlier, "the screen offers the archived rows")
    assert.equal(
      fake.asked.every((one) => !one.archive),
      true,
      "opening reads the live rows only",
    )
    await driver.loadEarlier()
    await wait()
    assert.ok(
      fake.asked.some((one) => one.archive),
      "the control reads the display order with include_compacted=true",
    )
    assert.equal(
      fake.asked.filter((one) => one.archive).every((one) => one.limit === 500),
      true,
      "the archive read asks the host's full page",
    )
    const text = transcriptText(driver)
    assert.match(
      text,
      /First request, before the context was compacted\./,
      "the archived turn is back in the thread",
    )
    assert.equal(driver.get().earlier, undefined, "the control goes once the archive is loaded")
  } finally {
    driver.close()
  }
})

test("a failed archive read leaves the control to try again", async () => {
  const fake = host()
  fake.archive("fail")
  const driver = await open()
  try {
    await driver.loadEarlier()
    await wait()
    assert.equal(driver.get().earlier, "failed", "the failed read keeps the control")
    fake.archive("rows")
    await driver.loadEarlier()
    await wait()
    assert.match(
      transcriptText(driver),
      /First request, before the context was compacted\./,
      "the second press loads the archive",
    )
    assert.equal(driver.get().earlier, undefined, "and the control goes")
  } finally {
    driver.close()
  }
})

test("an archive the host answers empty marks the control spent", async () => {
  const fake = host()
  fake.archive("empty")
  const driver = await open()
  try {
    await driver.loadEarlier()
    await wait()
    assert.equal(driver.get().earlier, undefined, "an empty archive offers nothing more")
    assert.doesNotMatch(transcriptText(driver), /First request, before the context was compacted\./)
    const asked = fake.asked.filter((one) => one.archive).length
    await driver.loadEarlier()
    assert.equal(
      fake.asked.filter((one) => one.archive).length,
      asked,
      "a spent control does not ask again",
    )
  } finally {
    driver.close()
  }
})

/** A browser where whatever the log watches is in view at once, as a short chat's top is. */
function inView() {
  const was = globalThis.IntersectionObserver
  globalThis.IntersectionObserver = class {
    private readonly seen: IntersectionObserverCallback
    constructor(seen: IntersectionObserverCallback) {
      this.seen = seen
    }
    observe(target: Element) {
      queueMicrotask(() =>
        this.seen(
          [{ isIntersecting: true, target } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver,
        ),
      )
    }
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return []
    }
  } as unknown as typeof IntersectionObserver
  return () => {
    globalThis.IntersectionObserver = was
  }
}

const hub = () => (
  <MemoryRouter initialEntries={["/bot/p1/chat"]}>
    <Routes>
      <Route path="/bot/:botId/*" element={<BotHubScreen />} />
    </Routes>
  </MemoryRouter>
)

test("a compacted chat loads its archived rows by itself once the top is in view", async () => {
  const fake = host()
  await seed()
  const restore = inView()
  try {
    await mount(hub(), async () => {
      const log = () => find('[role="log"]')?.textContent ?? ""
      await until(
        () => /First request, before the context was compacted\./.test(log()),
        "the archived turn is back in the thread with nothing pressed",
      )
      assert.equal(
        log().split("First request, before the context was compacted.").length - 1,
        1,
        "the archived turn draws once",
      )
      assert.equal(
        document.querySelectorAll('[data-slot="compaction"]').length,
        0,
        "a bot's Main is one long chat: it draws no Compaction divider",
      )
      assert.ok(!find("[data-earlier]"), "no control is offered")
      assert.equal(
        fake.asked.filter((one) => one.archive && one.offset === 0).length,
        1,
        "the host was asked for the display order once",
      )
    })
  } finally {
    restore()
  }
})

test("the archive read shows a spinner, and only a failed one offers a retry", async () => {
  const fake = host()
  fake.holdArchive()
  fake.archive("fail")
  await seed()
  const restore = inView()
  try {
    await mount(hub(), async () => {
      await until(() => fake.asked.some((one) => one.archive), "the archive read is under way")
      assert.ok(find('[aria-label="Loading earlier messages"]'), "a spinner while it reads")
      assert.ok(!find("[data-earlier]"), "and no control")
      fake.releaseArchive()
      await until(() => Boolean(find("[data-earlier]")), "the retry after the failed read")
      fake.archive("rows")
      await click(find("[data-earlier]"))
      const log = () => find('[role="log"]')?.textContent ?? ""
      await until(
        () => /First request, before the context was compacted\./.test(log()),
        "the retry brings the archived turn back",
      )
      assert.ok(!find("[data-earlier]"), "the retry goes once the archive is loaded")
    })
  } finally {
    restore()
  }
})

test("reopening after a close during the archive read offers the control again", async () => {
  const fake = host()
  fake.holdArchive()
  const driver = await open()
  try {
    assert.ok(driver.get().earlier, "the compacted chat offers its archive")
    const loading = driver.loadEarlier()
    await wait()
    assert.equal(driver.get().earlier, "reading", "the control is disabled while it reads")
    driver.close()
    fake.releaseArchive()
    await loading
    await driver.open()
    await wait()
    assert.equal(driver.get().earlier, "idle", "a reopened chat offers the control again")
  } finally {
    driver.close()
  }
})

test("a chat the plugin says compacted offers its archive with no seam in the live rows", async () => {
  const before = [
    { id: 1, role: "user", content: "Before compaction", timestamp: 1 },
    { id: 2, role: "assistant", content: "Archived answer", finish_reason: "stop", timestamp: 2 },
  ]
  const after = [
    { id: 10, role: "user", content: "After compaction", timestamp: 10 },
    { id: 11, role: "assistant", content: "Live answer", finish_reason: "stop", timestamp: 11 },
  ]
  const fake = host(after, [...before, ...after])
  fake.setCompactions([{ at: 5 }])
  const driver = await open()
  try {
    assert.ok(driver.get().earlier, "the compactions list offers the archive")
    await driver.loadEarlier()
    await wait()
    const text = transcriptText(driver)
    assert.match(text, /Before compaction/, "the archived turn is back in the thread")
    assert.match(text, /Archived answer/)
    assert.match(text, /After compaction/, "the live turn stays")
    assert.equal(driver.get().earlier, undefined, "the control goes once the archive is loaded")
  } finally {
    driver.close()
  }
})

test("the plugin's summary row draws the compaction divider", async () => {
  const recording = recorded("compaction-reply-row.live.json") as {
    data: unknown[]
    compactions: { at: number; row?: number }[]
  }
  const fake = host(recording.data, recording.data)
  fake.setCompactions(recording.compactions)
  const driver = await open()
  try {
    const seams = driver
      .get()
      .turns.reduce(
        (count: number, turn: Turn) =>
          count + turn.parts.filter((part) => part.kind === "compaction").length,
        0,
      )
    assert.equal(seams, 1, "the named summary row marks the boundary")
  } finally {
    driver.close()
  }
})

test("a chat the host never compacted offers no Earlier messages control", async () => {
  const fake = host([
    { id: 1, role: "user", content: "Hello", timestamp: 1 },
    { id: 2, role: "assistant", content: "Hi", finish_reason: "stop", timestamp: 2 },
  ])
  fake.setCompactions([])
  const driver = await open()
  try {
    assert.equal(driver.get().earlier, undefined, "nothing was archived")
    await driver.loadEarlier()
    assert.equal(
      fake.asked.every((one) => !one.archive),
      true,
      "and nothing asks for the archive",
    )
  } finally {
    driver.close()
  }
})

test("what the device drew before a compaction stays up, and the host's archive replaces it unasked", async () => {
  const fake = host(BEFORE, BEFORE)
  fake.holdArchive()
  const driver = await compact(fake)
  try {
    const said = () => transcriptText(driver).split("\n").filter(Boolean)
    const newest = ["Question two", "Answer two", "Question three", "Answer three"]
    assert.deepEqual(said(), ["Question one", "Answer one", ...newest], "up before any archive")
    assert.equal(driver.get().earlier, undefined, "with no spinner over messages already there")
    assert.equal(fake.asked.filter((one) => one.archive).length, 1, "the host is asked behind them")
    fake.releaseArchive()
    await wait()
    assert.deepEqual(
      said(),
      ["Question one", "Answer one", "Question missed", "Answer missed", ...newest],
      "the turn this device never read is in its place",
    )
    assert.equal(driver.get().earlier, undefined)
  } finally {
    driver.close()
  }
})

test("a failed read behind the device's own messages leaves them up, with a retry", async () => {
  const fake = host(BEFORE, BEFORE)
  fake.archive("fail")
  const driver = await compact(fake)
  try {
    assert.match(transcriptText(driver), /Answer one/)
    assert.equal(driver.get().earlier, "failed")
    fake.archive("rows")
    await driver.loadEarlier()
    assert.match(transcriptText(driver), /Answer missed/)
  } finally {
    driver.close()
  }
})

test("a loaded archive is read again once a second compaction lands", async () => {
  const fake = host(BEFORE, BEFORE)
  const first = await compact(fake)
  first.close()
  await wait()
  const again = [
    { ...spoke(20, "user", ""), display_kind: "hidden" },
    spoke(21, "user", "Question four"),
    spoke(22, "assistant", "Answer four"),
  ]
  fake.serve(again, [...BEFORE.slice(0, 2), ...MISSED, ...AFTER, ...again])
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" })
  await driver.open()
  await wait()
  try {
    assert.deepEqual(
      transcriptText(driver).split("\n").filter(Boolean),
      [...BEFORE.slice(0, 2), ...MISSED, ...AFTER, ...again]
        .map((row) => row.content)
        .filter(Boolean),
    )
    const reads = fake.asked.filter((one) => one.archive).length
    assert.equal(reads, 2, "once for each compaction")
    driver.close()
    await driver.open()
    await wait()
    assert.equal(fake.asked.filter((one) => one.archive).length, reads, "and not on a later visit")
  } finally {
    driver.close()
  }
})

test("a stand-in kept on the device is still replaced by the host's archive on a later visit", async () => {
  const fake = host(BEFORE, BEFORE)
  fake.archive("fail")
  const first = await compact(fake)
  first.close()
  await wait()
  fake.archive("rows")
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" })
  await driver.open()
  await wait()
  try {
    assert.match(transcriptText(driver), /Answer missed/)
  } finally {
    driver.close()
  }
})

test("where an undo can't be ruled out, the host's archive is read at once with nothing stood in", async () => {
  const fake = host(BEFORE, BEFORE)
  const first = await open()
  first.close()
  await wait()
  fake.holdArchive()
  const live = [AFTER[0], ...AFTER.slice(3)]
  fake.serve(live, [...BEFORE.slice(0, 2), ...live])
  const driver = new ChatDriver("p1", { server: `${HOST}/v1`, key: "k" })
  await driver.open()
  await wait()
  try {
    assert.doesNotMatch(transcriptText(driver), /two/, "the turn that may be undone is not drawn")
    assert.equal(driver.get().earlier, "reading", "and the read has started with nothing scrolled")
    fake.releaseArchive()
    await wait()
    assert.match(transcriptText(driver), /Answer one/)
    assert.doesNotMatch(transcriptText(driver), /two/)
  } finally {
    driver.close()
  }
})

for (const [read, where, added] of [
  // The carried turn: the host wrote its request again under a new row.
  ["Answer two", "above", 200],
  ["Answer one", "below", 0],
] as const)
  test(`the message being read stays put when the archive adds a turn ${where} it`, async () => {
    const fake = host(BEFORE, BEFORE)
    ;(await open()).close()
    await wait()
    fake.holdArchive()
    fake.serve(AFTER, [...BEFORE.slice(0, 2), ...MISSED, ...AFTER])
    const seen = HTMLElement.prototype.getBoundingClientRect
    // The layout this DOM lacks: every row 100px tall, in order, moved by the scroller.
    let top = 0
    const boxes = () => [...document.querySelectorAll("[data-row]")]
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      const at = boxes().findIndex((box) => box.firstElementChild === this)
      const y = at >= 0 ? at * 100 - top : this.getAttribute("role") === "log" ? -top : 0
      const tall = at >= 0 ? 100 : this.getAttribute("role") === "log" ? boxes().length * 100 : 200
      return { top: y, bottom: y + tall, height: tall } as DOMRect
    }
    try {
      await mount(hub(), async () => {
        const log = () => find('[role="log"]')?.textContent ?? ""
        await until(() => /Answer one/.test(log()) && /Answer three/.test(log()), "the kept rows")
        const main = find('[role="log"]')!.closest("main")!
        Object.defineProperty(main, "scrollTop", {
          configurable: true,
          get: () => top,
          set: (to: number) => {
            top = to
          },
        })
        Object.defineProperty(main, "scrollHeight", {
          configurable: true,
          get: () => boxes().length * 100,
        })
        Object.defineProperty(main, "clientHeight", { configurable: true, get: () => 200 })
        const place = (words: string) =>
          boxes()
            .find((box) => box.textContent?.includes(words))!
            .firstElementChild!.getBoundingClientRect().top
        top += place(read)
        await act(async () => void main.dispatchEvent(new Event("scroll")))
        const was = top
        fake.releaseArchive()
        await until(() => /Answer missed/.test(log()), "the host's archive")
        assert.equal(place(read), 0, "the reader's row did not move")
        assert.equal(top, was + added, "the page moved by what was put in above it, and no more")
      })
    } finally {
      HTMLElement.prototype.getBoundingClientRect = seen
    }
  })
