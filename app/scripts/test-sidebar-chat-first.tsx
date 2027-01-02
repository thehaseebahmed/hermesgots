/**
 * The sidebar the chat-first app draws: Pinned, then an inbox of waits with their time left and
 * routines' answers until they are read, no All threads row, a foot with New on the left and Usage
 * and Settings on the right, Search beside Edit places, and the Threads page that the tile opens.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { useState } from "react"

import { BOTS } from "@/components/bots"
import { DeviceProvider } from "@/components/responsive"
import { NewChatButton, PlaceList, Rail, SidebarFoot } from "@/components/sidebar"
import { BotCard } from "@/components/sidebar"
import { SidebarThreads } from "@/components/sidebar-threads"
import { ThreadsScreen } from "@/components/threads-screen"
import type { AnswerRow, Thread } from "@/components/threads-data"
import { click, find, mount, settle, until } from "./component-kit"

const thread = (id: string, over: Partial<Thread> = {}): Thread => ({
  id,
  kind: "chat",
  title: id,
  line: "",
  when: "",
  day: 0,
  ...over,
})

const rows: Thread[] = [
  thread("pinned one", { pinned: true }),
  thread("waiting one", { state: "waiting", reason: "2 questions to answer" }),
  thread("working one", { state: "working" }),
  thread("idle one", { unread: true }),
  thread("archived one", { archived: true, closedDay: 0, state: "waiting" }),
]
const answer = (id: string, at: number): AnswerRow => ({
  id,
  name: id,
  line: `${id} said`,
  at,
  when: "7:00",
})

const names = () =>
  [...document.querySelectorAll("section[aria-label]")].map((one) => one.getAttribute("aria-label"))
const inbox = () =>
  [...document.querySelectorAll('section[aria-label="Inbox"] button:not([aria-label])')]
    .filter((one) => !one.closest("[inert]"))
    .map((one) => one.textContent)

test("the sidebar lists what is pinned, then only what wants the reader", async () => {
  await mount(
    <SidebarThreads
      rows={rows}
      answers={[answer("brief", 2), answer("fares", 1)]}
      onOpen={() => undefined}
    />,
    async () => {
      assert.deepEqual(names(), ["Pinned", "Inbox"])
      assert.deepEqual(
        inbox(),
        ["waiting one2 questions to answer", "brief7:00brief said", "fares7:00fares said"],
        "waits first, then answers newest first",
      )
      assert.doesNotMatch(document.body.textContent ?? "", /working one|idle one|archived one/)
    },
  )
})

test("a pinned thread that waits is drawn once, where it is pinned", async () => {
  await mount(
    <SidebarThreads
      rows={[thread("both", { pinned: true, state: "waiting", reason: "Q" })]}
      onOpen={() => undefined}
    />,
    async () => {
      assert.match(find('section[aria-label="Pinned"]')?.textContent ?? "", /bothQ/)
      assert.deepEqual(inbox(), [])
    },
  )
})

test("a wait says its time left, the soonest first, and one without a limit says none", async () => {
  const waits = (id: string, over: Partial<Thread>) =>
    thread(id, { state: "waiting", reason: "Q", ...over })
  const now = Date.now()
  await mount(
    <SidebarThreads
      rows={[
        waits("ran out", { ranOut: "question" }),
        waits("no limit", {}),
        waits("hours", { endsAt: now + 90.5 * 60_000 }),
        waits("minutes", { endsAt: now + 4.5 * 60_000 }),
      ]}
      onOpen={() => undefined}
    />,
    async () => {
      assert.deepEqual(inbox(), ["minutesQ4m left", "hoursQ1h left", "no limitQ", "ran outQ"])
    },
  )
})

test("only a command that timed out offers Ask again, and it doesn't open the thread", async () => {
  const did: string[] = []
  await mount(
    <SidebarThreads
      rows={[
        thread("blocked", { state: "waiting", reason: "Timed out", ranOut: "approval" }),
        thread("chosen", {
          state: "waiting",
          reason: "Went ahead without you",
          ranOut: "question",
        }),
      ]}
      onOpen={(t) => did.push(`open ${t.id}`)}
      onAskAgain={(t) => did.push(`ask ${t.id}`)}
    />,
    async () => {
      assert.equal(document.querySelectorAll('[aria-label^="Ask again"]').length, 1)
      await click(find('[aria-label="Ask again: blocked"]'))
      assert.deepEqual(did, ["ask blocked"])
    },
  )
})

/** The inbox in the test's hands, as the host's answer holds it in the app. */
function Reading({ did }: { did: string[] }) {
  const [answers, setAnswers] = useState([answer("brief", 2), answer("fares", 1)])
  return (
    <SidebarThreads
      rows={[]}
      answers={answers}
      onOpen={() => undefined}
      onAnswer={(a) => did.push(`open ${a.id}`)}
      onRead={(read) => {
        did.push(`read ${read.map((a) => a.id)}`)
        setAnswers((all) => all.filter((a) => !read.includes(a)))
      }}
    />
  )
}

test("an answer is marked read in place without opening it, and the emptied inbox says so", async () => {
  const did: string[] = []
  await mount(
    <DeviceProvider device="desktop">
      <Reading did={did} />
    </DeviceProvider>,
    async () => {
      await click(find('button[aria-label="Mark brief read"]'))
      assert.deepEqual(did, ["read brief"])
      assert.deepEqual(inbox(), ["fares7:00fares said"])
      assert.equal(find('button[aria-label="Mark all read"]'), null, "one left needs no Mark all")
      await click(find('button[aria-label="Mark fares read"]'))
      await until(() => /Nothing new/.test(document.body.textContent ?? ""), "the last one leaves")
    },
  )
})

test("a phone opens an answer to read it, and marks them all at once", async () => {
  const did: string[] = []
  await mount(
    <DeviceProvider device="phone">
      <Reading did={did} />
    </DeviceProvider>,
    async () => {
      assert.equal(find('button[aria-label="Mark brief read"]'), null, "no check without a hover")
      await click(
        [...document.querySelectorAll("button")].find((b) =>
          /brief said/.test(b.textContent ?? ""),
        ) ?? null,
      )
      await click(find('button[aria-label="Mark all read"]'))
      assert.deepEqual(did, ["open brief", "read brief,fares"])
    },
  )
})

test("the rail's Inbox counts what the list holds and opens it beside the rail", async () => {
  const did: string[] = []
  await mount(
    <DeviceProvider device="tablet">
      <Rail
        bot={BOTS[0]}
        threads={{ rows, answers: [answer("brief", 1)], onOpen: (t) => did.push(t.id) }}
      />
    </DeviceProvider>,
    async () => {
      await click(find('button[aria-label="Inbox, 2 new"]'))
      const panel = find('[role="dialog"][aria-label="Pinned and inbox"]')
      assert.match(panel?.textContent ?? "", /pinned one.*waiting one.*brief/)
      await click(
        [...(panel?.querySelectorAll("button") ?? [])].find((b) =>
          /waiting one/.test(b.textContent ?? ""),
        ) ?? null,
      )
      assert.deepEqual(did, ["waiting one"])
      assert.equal(find('[role="dialog"]'), null, "opening a row closes the panel")
    },
  )
})

test("Search sits beside Edit places in the sidebar header", async () => {
  const did: string[] = []
  await mount(
    <PlaceList
      head={<BotCard bot={BOTS[0]} />}
      onSearch={() => did.push("search")}
      onEditPlaces={() => did.push("edit")}
    />,
    async () => {
      const controls = [
        ...(find('button[aria-label="Edit places"]')?.parentElement?.querySelectorAll(
          'button[aria-label="Search"], button[aria-label="Edit places"]',
        ) ?? []),
      ].map((one) => one.getAttribute("aria-label"))
      assert.deepEqual(controls, ["Search", "Edit places"], "Search stands next to Edit places")
      await click(find('button[aria-label="Search"]'))
      assert.deepEqual(did, ["search"])
    },
  )
})

test("the rail stacks Edit places, Search, New, Usage and Settings", async () => {
  await mount(
    <DeviceProvider device="tablet">
      <Rail
        bot={BOTS[0]}
        onSearch={() => undefined}
        onEditPlaces={() => undefined}
        usage={{ onOpen: () => undefined }}
        onSettings={() => undefined}
      />
    </DeviceProvider>,
    async () => {
      const edit = find('button[aria-label="Edit places"]')
      const search = find('button[aria-label="Search"]')
      assert.ok(edit && search, "the rail shows both ghost buttons")
      assert.equal(edit.nextElementSibling, search, "Search sits next to Edit places")
      const foot = find('button[aria-label="Settings"]')?.parentElement
      const labels = [...(foot?.querySelectorAll("button") ?? [])].map((one) =>
        one.getAttribute("aria-label"),
      )
      assert.deepEqual(
        labels,
        ["Edit places", "Search", "New thread or code session", "Usage", "Settings"],
        "Edit places and Search, then New, Usage and Settings",
      )
      const start = find('button[aria-label="New thread or code session"]')
      assert.equal(start?.textContent?.trim(), "", "the rail keeps New as its plus circle")
      assert.ok(start?.querySelector("svg"))
      assert.equal(start?.className.includes("size-11"), true)
    },
  )
})

test("the sidebar lists no All threads row", async () => {
  await mount(<SidebarThreads rows={rows} onOpen={() => undefined} />, async () => {
    assert.equal(find('button[aria-label="All threads"]'), null, "no row opens a separate list")
    assert.doesNotMatch(document.body.textContent ?? "", /All threads/, "and the words are gone")
  })
})

test("the foot is one row: New, then Usage and Settings", async () => {
  const went: string[] = []
  await mount(
    <DeviceProvider device="desktop">
      <SidebarFoot
        usage={{ onOpen: () => went.push("usage") }}
        onNewThread={() => went.push("thread")}
        onNewCode={() => went.push("code")}
        onSettings={() => went.push("settings")}
      />
    </DeviceProvider>,
    async () => {
      const row = find('button[aria-label="Settings"]')?.parentElement
      const labels = [...(row?.querySelectorAll("button") ?? [])].map(
        (one) => one.getAttribute("aria-label") ?? (one.textContent ?? "").trim(),
      )
      assert.deepEqual(
        labels,
        ["New thread or code session", "Usage", "Settings"],
        "New first, then Usage and Settings on the right",
      )
      const start = find('button[aria-label="New thread or code session"]')
      assert.match(start?.textContent ?? "", /New/, "New carries its word")
      assert.ok(start?.querySelector("svg"), "and its plus")
      assert.equal(start?.className.includes("flex-1"), true, "and fills the row's left side")
      assert.equal(find('button[aria-label="Search"]'), null, "no search in the foot")
      assert.equal(find('button[aria-label="Open the sidebar"]'), null, "nothing opens or folds")
      assert.equal(
        find('button[aria-label="Collapse the sidebar"]'),
        null,
        "no collapse in the foot",
      )
      await click(find('button[aria-label="New thread or code session"]'))
      await settle()
      const items = [...document.querySelectorAll('[role="menuitem"]')].map((one) =>
        one.textContent?.trim(),
      )
      assert.deepEqual(items, ["New thread", "New code session"], "the plus drops both starts")
      await click(
        [...document.querySelectorAll('[role="menuitem"]')].find((one) =>
          /New code session/.test(one.textContent ?? ""),
        ) ?? null,
      )
      assert.ok(went.includes("code"), "New code session opens its picker")
    },
  )
})

for (const device of ["phone", "tablet", "desktop"] as const) {
  test(`New uses ${device === "phone" ? "a bottom sheet" : "a dropdown"} on ${device}`, async () => {
    let opened = ""
    await mount(
      <DeviceProvider device={device}>
        <NewChatButton
          onNewThread={() => {
            opened = "thread"
          }}
          onNewCode={() => {
            opened = "code"
          }}
        />
      </DeviceProvider>,
      async () => {
        await click(find('button[aria-label="New thread or code session"]'))
        const role = device === "phone" ? "dialog" : "menu"
        const popup = find(`[role="${role}"][aria-label="New"]`)
        if (!popup) throw new Error(`New has the ${role} surface`)
        assert.equal(
          find(`[role="${device === "phone" ? "menu" : "dialog"}"][aria-label="New"]`),
          null,
        )
        let menu = popup
        if (device === "tablet") {
          assert.ok(
            popup.className.includes("left-[72px]"),
            "the tablet menu opens beside the rail",
          )
          assert.ok(popup.className.includes("bottom-0"), "aligned with the rail's foot")
          assert.ok(popup.className.includes("w-[260px]"), "at the rail menu’s width")
          await click(find('button[aria-label="Close the menu"]') ?? null)
          assert.equal(
            find('[role="menu"][aria-label="New"]'),
            null,
            "the side panel closes on an outside press",
          )
          await click(find('button[aria-label="New thread or code session"]'))
          const reopened = find('[role="menu"][aria-label="New"]')
          if (!reopened) throw new Error("the side panel reopens")
          menu = reopened
        } else if (device === "desktop") {
          assert.equal(
            popup.className.includes("left-[72px]"),
            false,
            "the desktop menu stays anchored",
          )
        }
        assert.match(menu.textContent ?? "", /New thread.*New code session/)
        const code = [...menu.querySelectorAll('button, [role="menuitem"]')].find(
          (one) => one.textContent?.trim() === "New code session",
        )
        await click(code ?? null)
        assert.equal(opened, "code")
      },
    )
  })
}

test("the search row is gone from the top of the sidebar", async () => {
  await mount(<SidebarThreads rows={[thread("one")]} onOpen={() => undefined} />, async () => {
    assert.equal(find('input[aria-label*="Search"]'), null, "no field in the sidebar")
  })
})

test("Threads is a page of its own: a Back bar, a search button, no places row", async () => {
  await mount(
    <DeviceProvider device="phone">
      <ThreadsScreen start="all" />
    </DeviceProvider>,
    async () => {
      assert.equal(find("h1")?.textContent, "Threads", "the page names itself")
      assert.equal(
        find("h1")?.nextElementSibling?.textContent,
        "History & archive",
        "with a subtitle that names no bot",
      )
      assert.ok(find('button[aria-label="Back to Main chat"]'), "with a way back to Main chat")
      assert.ok(find('button[aria-label="Search"]'), "and a search button in the bar")
      assert.equal(
        document.querySelector('input[type="search"]'),
        null,
        "with no search field on the page",
      )
      assert.equal(
        document.querySelector('nav[aria-label="Places"]'),
        null,
        "and no row of places: it is a step off the hub",
      )
      assert.match(document.body.textContent ?? "", /Heat pump quotes/, "the list is drawn")
    },
  )
})

test("an empty sidebar keeps its inbox and says nothing is new", async () => {
  await mount(<SidebarThreads rows={[]} onOpen={() => undefined} />, async () => {
    assert.deepEqual(names(), ["Inbox"])
    assert.match(document.body.textContent ?? "", /Nothing new/)
  })
})
