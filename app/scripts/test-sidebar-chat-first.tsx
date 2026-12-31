/**
 * The sidebar the chat-first app draws: Pinned and Today with idle and done folded into
 * one row, waits with their time left, no All threads row, a foot with New on the left and Usage
 * and Settings on the right, Search beside Edit places, and the Threads page that the tile opens.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { useState } from "react"

import { BOTS } from "@/components/bots"
import { DeviceProvider } from "@/components/responsive"
import { NewChatButton, PlaceList, Rail, SidebarFoot } from "@/components/sidebar"
import { BotCard } from "@/components/sidebar"
import { SidebarThreads, ThreadSideList } from "@/components/sidebar-threads"
import { ThreadsScreen } from "@/components/threads-screen"
import type { Thread } from "@/components/threads-data"
import { click, find, mount, settle } from "./component-kit"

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
  thread("idle one"),
  ...Array.from({ length: 6 }, (_, i) => thread(`done ${i + 1}`, { archived: true, closedDay: 0 })),
]

const names = () =>
  [...document.querySelectorAll("section[aria-label]")].map((one) => one.getAttribute("aria-label"))
const button = (words: string) =>
  [...document.querySelectorAll("button")].find((one) => one.textContent?.trim() === words) ?? null

/** The list with its fold in the test's hands, as the device setting holds it in the app. */
function Folding(props: Omit<Parameters<typeof ThreadSideList>[0], "unfolded" | "onFold">) {
  const [open, setOpen] = useState(false)
  return <ThreadSideList {...props} unfolded={open} onFold={setOpen} />
}

test("idle and done fold into one row, and Done's sixth row waits behind Show more", async () => {
  await mount(<Folding rows={rows} onOpen={() => undefined} />, async () => {
    assert.deepEqual(names(), ["Pinned", "Needs you", "Working", "Idle and done"])
    const fold = () => find('section[aria-label="Idle and done"]')?.textContent ?? ""
    assert.equal(fold(), "1 idle · 6 done", "folded, it says only what it holds")
    await click(button("1 idle · 6 done"))
    assert.match(fold(), /idle one/)
    assert.match(fold(), /done 5/)
    assert.doesNotMatch(fold(), /done 6/, "the sixth closed row waits behind Show more")
    await click(button("Show more"))
    assert.match(fold(), /done 6/, "Show more reveals the rest")
  })
})

test("the fold wears the news dot only while it hides an unread thread", async () => {
  const dot = 'button[aria-expanded] [aria-label="Unread"]'
  await mount(
    <Folding rows={[thread("news", { unread: true })]} onOpen={() => undefined} />,
    async () => {
      assert.ok(find(dot))
      await click(button("1 idle"))
      assert.equal(find(dot), null, "open, the row's own dot says it")
    },
  )
})

test("a wait says its time left, the soonest first, and one without a limit says none", async () => {
  const waits = (id: string, over: Partial<Thread>) =>
    thread(id, { state: "waiting", reason: "Q", ...over })
  const now = Date.now()
  await mount(
    <Folding
      rows={[
        waits("ran out", { ranOut: "question" }),
        waits("no limit", {}),
        waits("hours", { endsAt: now + 90.5 * 60_000 }),
        waits("minutes", { endsAt: now + 4.5 * 60_000 }),
      ]}
      onOpen={() => undefined}
    />,
    async () => {
      const lines = [...document.querySelectorAll('section[aria-label="Needs you"] button')]
      assert.deepEqual(
        lines.map((one) => one.textContent),
        ["minutesQ4m left", "hoursQ1h left", "no limitQ", "ran outQ"],
      )
    },
  )
})

test("only a command that timed out offers Ask again, and it doesn't open the thread", async () => {
  const did: string[] = []
  await mount(
    <Folding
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

for (const device of ["desktop", "phone"] as const)
  test(`an idle row is marked done in place on ${device}, with an Undo; a waiting one is not`, async () => {
    const did: string[] = []
    await mount(
      <DeviceProvider device={device}>
        <Folding
          rows={rows}
          onOpen={(t) => did.push(`open ${t.id}`)}
          onDone={(t) => {
            did.push(`done ${t.id}`)
            return () => did.push(`undo ${t.id}`)
          }}
        />
      </DeviceProvider>,
      async () => {
        await click(button("1 idle · 6 done"))
        assert.equal(document.querySelectorAll('[aria-label^="Mark "]').length, 1)
        await click(find('[aria-label="Mark idle one done"]'))
        await click(button("Undo"))
        assert.deepEqual(did, ["done idle one", "undo idle one"])
        assert.equal(button("Undo"), null, "the offer goes once taken")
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
      assert.equal(
        start?.className.includes("flex-1"),
        true,
        "and fills the row's left side",
      )
      assert.equal(
        find('button[aria-label="Search"]'),
        null,
        "no search in the foot",
      )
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
  await mount(<ThreadSideList rows={[thread("one")]} onOpen={() => undefined} />, async () => {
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

test("an empty sidebar still names the day", async () => {
  await mount(<ThreadSideList rows={[]} onOpen={() => undefined} />, async () => {
    const heads = [...document.querySelectorAll("h3")].map((one) => one.textContent)
    assert.deepEqual(heads, ["Today"], "Today stands over the empty list")
    assert.match(document.body.textContent ?? "", /Nothing here yet/, "and says it is empty")
  })
})
