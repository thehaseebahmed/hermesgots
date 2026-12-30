/**
 * The Charm at `/charm`: one day's takes as a timeline, oldest above newest, each a row of its clock,
 * the bot's gist, what the bot did and the one thing it is waiting for. The stepper walks a day at a
 * time and never past today, and a host whose plugin can't take takes draws one refusal rather than
 * an empty day.
 *
 * The host is faked at the HTTP boundary, as every screen test's is: the plugin's `info` names the
 * feature, and `takes?day=` answers the day the Charm asked for. This file's first imports stand the
 * phone in for the charm and link one (`./android-bridge.ts`, `./linked-charm.ts`), since the
 * sidebar's Charm row is drawn on the app with Developer Settings' Charm switch on.
 */
import "./android-bridge.ts"
import "./linked-charm.ts"

import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { ConversationList } from "@/components/conversation-list"
import { forgetCharm } from "@/lib/charm"
import { db } from "@/lib/db"
import { shiftDay, todayKey } from "@/lib/takes"
import { CharmPage } from "@/routes/charm"
import {
  Nav,
  Path,
  botProfile,
  click,
  find,
  findAll,
  json,
  missing,
  mount,
  nav,
  path,
  seedSettings,
  settle,
  text,
  until,
  wordsOf,
} from "./component-kit.tsx"

const at = (iso) => Math.floor(Date.parse(iso) / 1000)

/** One take as the host's row holds it: its clock, its offset, its words and its reading. */
function entry(id: string, iso: string, reading: unknown, state = "read") {
  const instant = at(iso)
  return {
    id,
    at: instant,
    offset: 0,
    ms: 600,
    stamped: false,
    state,
    transcript: "the words as the host heard them",
    reading,
    error: null,
    created_at: instant * 1000,
    updated_at: instant * 1000,
  }
}

/** What the bot made of one take: a title, a gist and the acts it took or proposed. */
const reading = (title: string, gist: string, acts: unknown[] = []) => ({ title, gist, acts })

/**
 * A bot's host, as these cases read it: the plugin's `info`, the day's own route, and the header the
 * note asks for. A connection's answer is remembered for the page, so each case names its own rather
 * than sharing one.
 */
function serve({
  name,
  features = ["takes"],
  days = {} as Record<string, unknown[]>,
  header = null as string | null,
}) {
  const asked: string[] = []
  const reads: string[] = []
  const taps: { id: string; do: string }[] = []
  const headers: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/api/plugins/gots/info")) {
      reads.push(url.pathname)
      return json({ version: "0.114.0", features })
    }
    if (url.pathname === "/api/plugins/gots/takes/header" && init?.method === "POST") {
      // The day's header, asked for: the host holds two sentences over the day, or none at all.
      const day = url.searchParams.get("day") ?? ""
      headers.push(day)
      return json({ object: "gots.takes.header", day, header })
    }
    if (url.pathname.endsWith("/act") && (init?.method ?? "GET") === "POST") {
      // The one tap a waiting card takes: recorded, and the day's own rows changed as the host's
      // would be, so the card that is drawn after the re-read is the host's answer.
      const id = url.pathname.split("/").at(-2) ?? ""
      const doing = url.searchParams.get("do") ?? "start"
      taps.push({ id, do: doing })
      for (const rows of Object.values(days) as { id: string; reading?: { acts: any[] } }[]) {
        for (const row of rows) {
          if (row.id !== id) continue
          for (const act of row.reading?.acts ?? []) {
            // Either kind a reading holds as a proposal: a mission spends into research, a bot
            // to-do into a session of its own, whose fresh run the host reads as `working`.
            if (!act.waiting) continue
            act.waiting = false
            if (doing === "dismiss") act.dismissed = true
            else if (act.kind === "mission") act.mission = "m_1"
            else {
              act.session = `take-${id}-0`
              act.state = "working"
            }
          }
        }
      }
      return json({ object: "gots.takes", entry: null })
    }
    if (url.pathname === "/api/plugins/gots/takes") {
      const day = url.searchParams.get("day") ?? ""
      asked.push(day)
      return json({ object: "gots.takes.day", day, entries: days[day] ?? [] })
    }
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch
  return { name, asked, reads, taps, headers }
}

/** The seeded device: the bot already synced, so the note has one bot to read. */
async function seedHost(name: string) {
  await seedSettings({ activeProfileId: "bot-1" })
  await db.profiles.put(botProfile(name))
}

const screen = (address = "/charm") => (
  <MemoryRouter initialEntries={[address]}>
    <Nav />
    <Routes>
      <Route path="/charm" element={<CharmPage />} />
      {/* The door a bot to-do's card opens: the app's own address for one session. */}
      <Route path="/s/:sessionId" element={<Path />} />
    </Routes>
  </MemoryRouter>
)

test.beforeEach(async () => {
  await db.delete()
  await db.open()
})

test("the timeline is the day the reader scrubbed to, with the reading each entry got", async () => {
  const host = serve({
    name: "day-scrub",
    days: {
      "2026-11-27": [
        entry(
          "r1",
          "2026-11-27T09:12:00Z",
          reading("Beans", "You are almost out of coffee.", [
            { kind: "todo", text: "Buy coffee beans" },
            { kind: "note", title: "Coffee order", text: "Order the Ethiopian" },
          ]),
        ),
        entry(
          "r2",
          "2026-11-27T21:40:00Z",
          reading("A weekend away", "You want a weekend in Lisbon in March.", [
            { kind: "draft", chat: "c1", text: "Does the first week of March work?" },
          ]),
        ),
      ],
      "2026-11-26": [entry("r0", "2026-11-26T08:00:00Z", reading("Yesterday", "Not this day."))],
    },
  })
  await seedHost(host.name)
  await mount(screen("/charm?day=2026-11-27"), async () => {
    await until(async () => text().includes("You are almost out of coffee."), "the day the reader asked for")

    assert.deepEqual(host.asked, ["2026-11-27"], "one read, for the day on screen")
    assert.ok(text().includes("You are almost out of coffee."), "the gist the bot wrote")
    assert.ok(text().includes("Buy coffee beans"), "the todo it took")
    assert.ok(text().includes("Coffee order"), "the note it filed, by its heading")
    assert.ok(text().includes("Does the first week of March work?"), "the message it drafted")
    assert.ok(!text().includes("Not this day."), "and no other day's entries")
    // The reading's title is the host's own label for the entry; the row leads with the clock and
    // says what the bot made of it, so a title would be a second heading over the same words.
    assert.ok(!text().includes("A weekend away"), "no title over the gist")

    const rows = findAll("[data-day-entry]")
    assert.deepEqual(
      rows.map((row) => row.getAttribute("data-day-entry")),
      ["r1", "r2"],
      "oldest above newest",
    )
    assert.ok(rows[0].textContent?.includes("09:12"), "each row its own clock")
    assert.ok(rows[1].textContent?.includes("21:40"), "in its own offset")
    assert.equal(
      find("[data-day-timeline]")?.getAttribute("aria-label"),
      "Takes on 2026-11-27",
      "and the timeline names its rows the way the app now calls them",
    )
  })
})

test("a day with nothing says so", async () => {
  const host = serve({ name: "day-empty", days: {} })
  await seedHost(host.name)
  await mount(screen("/charm?day=2026-11-25"), async () => {
    await until(async () => text().includes("Nothing was said this day."), "the day's one sentence")
    assert.equal(findAll("[data-day-entry]").length, 0, "nothing drawn as an entry")
    assert.equal(
      (text().match(/Nothing was said this day\./g) ?? []).length,
      1,
      "one sentence, not a paragraph about why",
    )
  })
})

test("a day being read keeps the timeline's shape while it waits", async () => {
  // The day's answer is held at the host so the wait itself is what this case draws: the wait keeps
  // the shape of the timeline it is about to fill, rather than one line over an empty page.
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith("/api/plugins/gots/info")) {
      return json({ version: "0.114.0", features: ["takes"] })
    }
    if (url.pathname === "/api/plugins/gots/takes") {
      await gate
      return json({ object: "gots.takes.day", day: "2026-11-25", entries: [] })
    }
    return json({ error: { message: "no route" } }, 404)
  }) as unknown as typeof fetch
  await seedHost("day-loading")
  await mount(screen("/charm?day=2026-11-25"), async () => {
    await until(
      async () => findAll("[data-day-loading] [data-slot='skeleton']").length >= 2,
      "the day's shape while it waits",
    )
    assert.equal(
      findAll("[data-day-entry]").length,
      0,
      "a skeleton row is not an entry the host answered",
    )
    release()
    await until(async () => text().includes("Nothing was said this day."), "the day's answer")
    assert.equal(findAll("[data-day-loading]").length, 0, "the shape goes once the day lands")
  })
})

test("the stepper will not go past today", async () => {
  const today = todayKey()
  const yesterday = shiftDay(today, -1)
  const host = serve({ name: "day-step", days: {} })
  await seedHost(host.name)
  await mount(screen("/charm"), async () => {
    await until(async () => text().includes("Nothing was said this day."), "today's note to open")
    assert.deepEqual(host.asked, [today], "no day named opens on today")
    const next = () => find('[aria-label="Next day"]') as HTMLButtonElement | null
    assert.equal(next()?.disabled, true, "today is the end of the note")

    await click(find('[aria-label="Previous day"]'))
    assert.ok(nav().includes(`?day=${yesterday}`), "a step back names yesterday in the address")
    assert.equal(next()?.disabled, false, "and tomorrow may be walked back to")

    await click(findTextButton("Today"))
    assert.equal(nav(), "REPLACE:/charm", "Today takes the day off the address, opening today")
  })
})

test("a day whose newest entry is older than today opens on today, not on that day", async () => {
  // The host holds only an older day: the note still opens on today, and says so with one sentence,
  // rather than opening on the newest day it happens to find.
  const today = todayKey()
  const older = shiftDay(today, -4)
  const host = serve({
    name: "day-older",
    days: {
      [older]: [entry("r9", "2026-11-01T10:00:00Z", reading("Then", "An older day's words."))],
    },
  })
  await seedHost(host.name)
  await mount(screen("/charm"), async () => {
    await until(async () => text().includes("Nothing was said this day."), "today's note to open")
    assert.deepEqual(host.asked, [today], "the note asked for today")
    assert.ok(!text().includes("An older day's words."), "and not the newest day it could find")
  })
})

test("a waiting entry offers one tap and the tap starts the mission it asked for", async () => {
  const host = serve({
    name: "day-waiting",
    days: {
      "2026-11-27": [
        entry(
          "r1",
          "2026-11-27T09:12:00Z",
          reading("Two plans", "You are torn between the two Firebase testing plans.", [
            { kind: "mission", text: "Compare the two Firebase testing plans", waiting: true },
          ]),
        ),
      ],
    },
  })
  await seedHost(host.name)
  await mount(screen("/charm?day=2026-11-27"), async () => {
    await until(async () => text().includes("Compare the two Firebase"), "the proposal")
    const card = findAll("[data-waiting]")
    assert.equal(card.length, 1, "the proposal is the one card waiting")
    assert.ok(card[0].textContent?.includes("Research mission"), "and says what it is")
    assert.equal(
      findAll("[data-waiting] button").length,
      2,
      "a tick to do it and a cross to put it down",
    )

    await click(find('[aria-label="Start the research"]') as HTMLButtonElement)
    await until(async () => text().includes("Research started"), "the card's own answer")
    assert.deepEqual(host.taps, [{ id: "r1", do: "start" }], "one tap, on this entry")
  })
})

test("a bot to-do offers one tick and the tick starts it", async () => {
  const host = serve({
    name: "day-bot-todo",
    days: {
      "2026-11-27": [
        entry(
          "r1",
          "2026-11-27T09:12:00Z",
          reading("Tonight", "You want a cafe open late tonight.", [
            { kind: "bot_todo", text: "Find a good cafe open tonight", waiting: true },
          ]),
        ),
      ],
    },
  })
  await seedHost(host.name)
  await mount(screen("/charm?day=2026-11-27"), async () => {
    await until(async () => text().includes("Find a good cafe"), "the proposal")
    const card = findAll("[data-waiting]")
    assert.equal(card.length, 1, "the waiting bot to-do is the one card waiting")
    assert.ok(card[0].textContent?.includes("Bot to-do"), "and says what it is")
    assert.equal(
      findAll("[data-waiting] button").length,
      2,
      "a tick to do it and a cross to put it down",
    )

    await click(find('[aria-label="Start it"]') as HTMLButtonElement)
    await until(async () => text().includes("Working"), "the card follows the session it started")
    assert.deepEqual(host.taps, [{ id: "r1", do: "start" }], "one tap, on this entry")
  })
})

test("a bot to-do's card says working, waiting, done or stopped", async () => {
  // Four tapped bot to-dos, each with the word the host derived from its session on this read, and
  // one whose host could not answer at all: a card draws the word in place of the temporary
  // `Started`, and falls back to it only where the host said nothing.
  const words = [
    { text: "Find a good cafe open tonight", state: "working", said: "Working" },
    { text: "Book a table somewhere quiet", state: "waiting", said: "Waiting on you" },
    { text: "Order the Ethiopian beans", state: "done", said: "Done" },
    { text: "Find a plumber for the radiator", state: "stopped", said: "Stopped" },
  ]
  const host = serve({
    name: "day-bot-todo-state",
    days: {
      "2026-11-27": [
        entry(
          "r1",
          "2026-11-27T07:10:00Z",
          reading(
            "Bot to-dos",
            "Four things the bot is doing, each in a different place.",
            words.map((one, index) => ({
              kind: "bot_todo",
              text: one.text,
              session: `take-r${index + 1}-0`,
              state: one.state,
            })),
          ),
        ),
        entry(
          "r2",
          "2026-11-27T18:30:00Z",
          reading("Later", "One the host could not answer for.", [
            { kind: "bot_todo", text: "Find the spare keys", session: "take-r2-0" },
          ]),
        ),
      ],
    },
  })
  await seedHost(host.name)
  await mount(screen("/charm?day=2026-11-27"), async () => {
    await until(async () => text().includes("Find the spare keys"), "the day's cards")
    const cards = findAll("[data-take-card='bot_todo']")
    assert.equal(cards.length, 5, "one card per bot to-do")
    for (const [index, one] of words.entries()) {
      const card = cards[index].textContent ?? ""
      assert.ok(card.includes(one.text), `card ${index + 1} is its own act`)
      assert.ok(card.includes(one.said), `and says ${one.said}`)
      assert.ok(!card.includes("Started"), "never step 4's temporary word")
    }
    assert.ok(
      (cards[4].textContent ?? "").includes("Started"),
      "a host that answered nothing leaves the one word that is true",
    )
    assert.equal(
      findAll("[data-take-card='bot_todo'] button").length,
      0,
      "a spent card keeps neither the tick nor the cross",
    )
  })
})

test("a bot to-do card links to its session", async () => {
  // A bot to-do's tap makes a session, and the card keeps its door: the app's own address for one
  // session, so the reader can open the work the bot did. A card still waiting has no session yet,
  // and its tick and cross sit beside the door rather than inside it.
  const host = serve({
    name: "day-bot-todo-link",
    days: {
      "2026-11-27": [
        entry(
          "r1",
          "2026-11-27T09:12:00Z",
          reading("Tonight", "One thing the bot is on, and one it could take.", [
            {
              kind: "bot_todo",
              text: "Find a good cafe open late tonight",
              session: "take-r1-0",
              state: "working",
            },
            { kind: "bot_todo", text: "Book a table somewhere quiet", waiting: true },
          ]),
        ),
      ],
    },
  })
  await seedHost(host.name)
  await mount(screen("/charm?day=2026-11-27"), async () => {
    await until(async () => text().includes("Book a table somewhere quiet"), "the day's cards")
    const cards = findAll("[data-take-card='bot_todo']")
    assert.equal(cards.length, 2, "one card per bot to-do")

    const door = cards[0].querySelector("a")
    assert.equal(door?.getAttribute("href"), "/s/take-r1-0", "the card opens the session it made")
    assert.ok((door?.textContent ?? "").includes("Working"), "and its words are the card's state")
    assert.equal(door?.querySelector("button"), null, "the door holds no control of its own")
    assert.equal(cards[1].querySelector("a"), null, "a card still waiting has nowhere to go yet")
    assert.equal(
      cards[1].querySelectorAll("button").length,
      2,
      "and keeps its own tick and cross",
    )
    assert.equal(
      findAll("[data-take-card='bot_todo'] a button").length,
      0,
      "no control is ever nested in a door",
    )

    await click(door)
    assert.equal(path(), "/s/take-r1-0", "a tap opens that session")
  })
})

test("the cross puts the proposal down and the card says so", async () => {
  const host = serve({
    name: "day-dismiss",
    days: {
      "2026-11-27": [
        entry(
          "r1",
          "2026-11-27T09:12:00Z",
          reading("Two plans", "You are torn between the two Firebase testing plans.", [
            { kind: "mission", text: "Compare the two Firebase testing plans", waiting: true },
          ]),
        ),
      ],
    },
  })
  await seedHost(host.name)
  await mount(screen("/charm?day=2026-11-27"), async () => {
    await until(async () => text().includes("Waiting for approval"), "the waiting card")
    await click(find('[aria-label="Dismiss it"]') as HTMLButtonElement)
    await until(async () => text().includes("Dismissed"), "the card's own answer")
    assert.deepEqual(host.taps, [{ id: "r1", do: "dismiss" }], "the cross is its own answer")
  })
})

test("every act is a card, and the bot's own say they were made for you", async () => {
  const host = serve({
    name: "day-cards",
    days: {
      "2026-11-27": [
        entry(
          "r1",
          "2026-11-27T09:12:00Z",
          reading("Beans", "You are almost out of coffee.", [
            { kind: "todo", text: "Buy coffee beans" },
            { kind: "note", title: "Coffee order", text: "Order the Ethiopian" },
            { kind: "mission", text: "Which roaster ships fastest?", waiting: true },
          ]),
        ),
      ],
    },
  })
  await seedHost(host.name)
  await mount(screen("/charm?day=2026-11-27"), async () => {
    await until(async () => text().includes("Buy coffee beans"), "the day's cards")
    const cards = findAll("[data-take-card]")
    assert.deepEqual(
      cards.map((card) => card.getAttribute("data-take-card")),
      ["todo", "note", "mission"],
      "one card per act the bot took or proposed",
    )
    assert.ok(cards[0].textContent?.includes("To-do"), "a card says what it is")
    assert.ok(cards[1].textContent?.includes("Note"), "and so does the next")
    assert.ok(
      cards[2].textContent?.includes("Research mission"),
      "a proposal says what it would spend",
    )
    assert.ok(
      !cards[0].textContent?.includes("Made for you"),
      "a to-do written before the split was never made for you",
    )
    assert.ok(
      cards[1].textContent?.includes("Made for you"),
      "and so does a note it filed itself",
    )
    assert.ok(
      !cards[2].textContent?.includes("Made for you"),
      "a proposal was not made: it waits for the reader",
    )
  })
})

test("the Charm draws a user to-do and a bot to-do as proposed", async () => {
  const host = serve({
    name: "day-new-kinds",
    days: {
      "2026-11-27": [
        entry(
          "r1",
          "2026-11-27T09:12:00Z",
          reading("Errands", "One errand is yours and one is the bot's.", [
            { kind: "user_todo", text: "Take the deposit to the bank" },
            { kind: "bot_todo", text: "Find a good cafe open tonight", waiting: true },
          ]),
        ),
      ],
    },
  })
  await seedHost(host.name)
  await mount(screen("/charm?day=2026-11-27"), async () => {
    await until(async () => text().includes("Take the deposit to the bank"), "the day's cards")
    const cards = findAll("[data-take-card]")
    assert.deepEqual(
      cards.map((card) => card.getAttribute("data-take-card")),
      ["user_todo", "bot_todo"],
      "one card per kind the reading named",
    )
    assert.ok(cards[0].textContent?.includes("User to-do"), "a user to-do says what it is")
    assert.ok(
      cards[0].textContent?.includes("Not added yet"),
      "and says truthfully that nothing added it",
    )
    assert.ok(cards[1].textContent?.includes("Bot to-do"), "a bot to-do says what it is")
    assert.ok(
      cards[1].textContent?.includes("Not started"),
      "and says truthfully that no session is running",
    )
    assert.equal(
      findAll("[data-take-card] button").length,
      2,
      "a bot to-do's one tap is there, and a user to-do has no control",
    )
    assert.equal(findAll("[data-waiting]").length, 1, "only the bot to-do is tappable")
    assert.ok(!cards[0].textContent?.includes("Made for you"), "a user to-do is not added yet")
    assert.ok(!cards[1].textContent?.includes("Made for you"), "a bot to-do is not started yet")
  })
})

test("the Charm draws where a to-do went", async () => {
  const host = serve({
    name: "day-user-todo-answer",
    days: {
      "2026-11-27": [
        entry(
          "r3",
          "2026-11-27T09:12:00Z",
          reading("Errands", "Two errands, one of them already in your list.", [
            {
              kind: "user_todo",
              text: "Take the deposit to the bank",
              state: "added",
              where: "Things",
              title: "Deposit the cheques",
              description: "The branch on Mill Lane, before four.",
              id: "t-1",
              url: "https://things.example/t-1",
            },
            { kind: "user_todo", text: "Water the plants", state: "adding" },
          ]),
        ),
        entry(
          "r4",
          "2026-11-27T18:30:00Z",
          reading("Later", "One errand failed, and one is a to-do from before.", [
            {
              kind: "user_todo",
              text: "Pick up the parcel",
              state: "failed",
              error: "No to-do app on this host.",
            },
            { kind: "todo", text: "Buy coffee beans" },
          ]),
        ),
      ],
    },
  })
  await seedHost(host.name)
  await mount(screen("/charm?day=2026-11-27"), async () => {
    await until(async () => text().includes("Deposit the cheques"), "the day's cards")
    const cards = findAll("[data-take-card]")
    assert.deepEqual(
      cards.map((card) => card.getAttribute("data-take-card")),
      ["user_todo", "user_todo", "user_todo", "todo"],
      "one card per act, each of its own kind",
    )

    // The item that went into the reader's app: its title above, its description below, and the
    // app it went into on the status line, in that order.
    const added = cards[0].textContent ?? ""
    assert.ok(added.includes("Deposit the cheques"), "the item's own title")
    assert.ok(added.includes("The branch on Mill Lane, before four."), "and its description below it")
    assert.ok(added.includes("Things"), "the status line says where it went")
    assert.ok(
      added.indexOf("Deposit the cheques") < added.indexOf("The branch on Mill Lane"),
      "the title above the description",
    )
    assert.ok(
      added.indexOf("The branch on Mill Lane") < added.indexOf("Things"),
      "and the status line under the item",
    )
    assert.equal(
      cards[0].querySelector("a")?.getAttribute("href"),
      "https://things.example/t-1",
      "a card the host gave an address for opens the item in its app",
    )

    assert.ok(cards[1].textContent?.includes("Adding…"), "a to-do the run is still adding says so")
    assert.ok(
      cards[2].textContent?.includes("No to-do app on this host."),
      "a failure draws its one line",
    )
    assert.equal(cards[2].querySelector("a"), null, "a card that went nowhere has no door")
    // A reading stored before this change names a plain `todo` and keeps no answer: the true line
    // is that nothing added it, never the one the old card drew.
    assert.ok(cards[3].textContent?.includes("Not added to your list"))
    assert.ok(!text().includes("Added to your list"), "and never the line that was never so")
  })
})

test("a user to-do's card draws the item, never the take's words", async () => {
  // The item the to-do app holds is what the reader will open, so its title and description are the
  // card's two lines: the act's own words are what the bot said, not what was added. A to-do with
  // no description draws no second line rather than falling back to those words.
  const host = serve({
    name: "day-user-todo-item",
    days: {
      "2026-11-27": [
        entry(
          "r5",
          "2026-11-27T09:12:00Z",
          reading("Errands", "Two errands, both already in your list.", [
            {
              kind: "user_todo",
              text: "Take the deposit to the bank",
              state: "added",
              where: "Things",
              title: "Deposit the cheques",
              id: "t-1",
            },
            {
              kind: "user_todo",
              text: "Sort the shed",
              state: "added",
              where: "Things",
              title: "Clear the shed",
              description: "The one by the gate.",
              id: "t-2",
            },
          ]),
        ),
      ],
    },
  })
  await seedHost(host.name)
  await mount(screen("/charm?day=2026-11-27"), async () => {
    await until(async () => text().includes("Deposit the cheques"), "the item's title")
    const cards = findAll("[data-take-card='user_todo']")
    assert.equal(cards.length, 2)
    const first = cards[0].textContent ?? ""
    assert.ok(first.includes("Deposit the cheques"), "the item's own title")
    assert.ok(!first.includes("Take the deposit to the bank"), "never the take's words")
    const second = cards[1].textContent ?? ""
    assert.ok(second.includes("Clear the shed"), "the item's title")
    assert.ok(second.includes("The one by the gate."), "and its description when it has one")
    assert.ok(!second.includes("Sort the shed"), "and never the take's words")
  })
})

test("the header is drawn above the timeline only when it was asked for", async () => {
  const said = "A day of coffee and a plan for Lisbon in March."
  const host = serve({
    name: "day-header",
    header: said,
    days: {
      "2026-11-27": [
        entry("r1", "2026-11-27T09:12:00Z", reading("Beans", "You are almost out of coffee.")),
        entry(
          "r2",
          "2026-11-27T21:40:00Z",
          reading("Lisbon", "You want a weekend in Lisbon in March."),
        ),
      ],
    },
  })
  await seedHost(host.name)
  await mount(screen("/charm?day=2026-11-27"), async () => {
    await until(async () => text().includes("You are almost out of coffee."), "the day on screen")
    assert.ok(missing("[data-day-header]"), "a day opens with no header of its own")
    assert.deepEqual(host.headers, [], "and the bot is asked for nothing until it is asked")

    await click(find("[data-day-header-ask]"))
    await until(async () => text().includes(said), "the header the bot wrote")
    assert.deepEqual(host.headers, ["2026-11-27"], "one ask, for the day on screen")

    const drawn = findAll("[data-day-header], [data-day-entry]")
    assert.ok(drawn[0].hasAttribute("data-day-header"), "the header stands above the first entry")
    assert.deepEqual(
      drawn.slice(1).map((row) => row.getAttribute("data-day-entry")),
      ["r1", "r2"],
      "with the timeline under it, in its own order",
    )

    // The header belongs to the day it was written for, not to the timeline around it: a step away
    // and back draws the same sentences again without asking the bot a second time.
    await click(find('[aria-label="Previous day"]'))
    await until(async () => text().includes("Nothing was said this day."), "the day before")
    await click(find('[aria-label="Next day"]'))
    await until(async () => text().includes(said), "the header back with its day")
    assert.deepEqual(host.headers, ["2026-11-27"], "one ask, however often the day is drawn")
  })
})

test("a day with nothing says what would fill it and offers the ask", async () => {
  const host = serve({ name: "day-header-empty", header: "Nothing to head up" })
  await seedHost(host.name)
  await mount(screen("/charm?day=2026-11-25"), async () => {
    await until(async () => text().includes("Nothing was said this day."), "the day's one sentence")
    assert.ok(text().includes("Speak a take"), "it says what would fill the day")
    assert.ok(find("[data-day-header-ask]"), "and offers the ask")
    assert.deepEqual(host.headers, [], "and nothing is asked of the bot until it is")
    await click(find("[data-day-header-ask]"))
    await until(async () => text().includes("Nothing to head up"), "the header the bot wrote")
    assert.deepEqual(host.headers, ["2026-11-25"], "the ask names the day on screen")
  })
})

test("the screen is the Charm, and a bot that cannot take still says why", async () => {
  // A charm is linked and its bot's host answers no `takes`: the row is drawn, and the screen keeps
  // its own refusal rather than drawing a Charm that would be empty for a reason no one said.
  const host = serve({
    name: "charm-refused",
    features: [],
    days: {
      "2026-11-27": [entry("r1", "2026-11-27T09:12:00Z", reading("Beans", "Not this day."))],
    },
  })
  await seedHost(host.name)
  await mount(screen("/charm?day=2026-11-27"), async () => {
    const said = "This bot's Gots plugin can't take takes yet."
    await until(async () => text().includes(said), "the host's refusal")
    assert.equal(
      find('[data-slot="header-title"]')?.textContent,
      "Charm",
      "the screen's title is the screen's name",
    )
    assert.equal(
      (text().match(new RegExp(said.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) ?? []).length,
      1,
      "one sentence, not a paragraph about why",
    )
    assert.equal(findAll("[data-day-entry]").length, 0, "no empty day drawn under it")
    assert.deepEqual(host.asked, [], "and no day read from a host that can't take one")
  })
})

test("the Charm row is drawn for a linked charm and not otherwise", async () => {
  const sidebar = (
    <MemoryRouter>
      <ConversationList />
    </MemoryRouter>
  )
  // This file links a charm (`./linked-charm.ts`) and this case turns Developer Settings' Charm
  // switch on: one row under the app's other places, named as the screen is and filed under the id a
  // saved arrangement carries.
  await seedSettings({ charm: true })
  await mount(sidebar, async () => {
    await until(async () => Boolean(find('a[href="/charm"]')), "the Charm row")
    assert.equal(wordsOf(find('a[href="/charm"]')), "Charm", "named as the screen is")
    assert.equal(
      find('a[href="/charm"]')?.getAttribute("data-sidebar-row"),
      "charm",
      "filed under the id a saved arrangement is keyed by",
    )
  })

  // A phone with no charm has no timeline to open: the row goes with the pairing, not a host's
  // answer.
  forgetCharm()
  await mount(sidebar, async () => {
    await settle()
    assert.ok(missing('a[href="/charm"]'), "no Charm row where no charm is linked")
  })
})

function findTextButton(label: string) {
  return findAll("button").find((one) => (one.textContent ?? "").trim() === label) ?? null
}
