/**
 * The phone dock holds four shortcuts and More; a place with unread finished runs wears its blue
 * dot and line, and the waits and unread counts sit on the Menu button instead. The face carries a
 * slot under it for the live pill a simple chat wears while the bot works.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { BOTS } from "@/components/bots"
import { coinPath } from "@/components/coin"
import { Hub } from "@/components/hub"
import { NO_LINES } from "@/components/menu-data"
import { DeviceProvider } from "@/components/responsive"
import { DEFAULT_PLACE_ORDER } from "@/lib/place-order"
import { moveNavigationPlace } from "@/lib/places-navigation"
import { find, mount } from "./component-kit"

const hermes = BOTS[0]

const drawn = async (element: React.ReactNode, body: () => Promise<void>) =>
  mount(<DeviceProvider device="phone">{element}</DeviceProvider>, body)

test("the dock holds four shortcuts and More, and counts nothing", async () => {
  await drawn(
    <Hub bot={hermes} place="chat" waiting={2} lines={NO_LINES} onGo={() => undefined} />,
    async () => {
      const row = find('nav[aria-label="Places"]')
      assert.ok(row, "the row of places is there")
      const names = [...row.querySelectorAll("button")].map((one) => one.getAttribute("aria-label"))
      assert.deepEqual(names, ["Chat", "Canvas", "Research", "Meetings", "More"])
      assert.deepEqual(
        [...row.querySelectorAll("button")].map((b) => b.textContent),
        ["", "", "", "", ""],
      )
      assert.equal(
        row.querySelector('[aria-label*="need"]'),
        null,
        "no place in the row carries the wait count",
      )
      assert.doesNotMatch(row.textContent ?? "", /\d/, "no digit is drawn in the row")
    },
  )
})

test("Chat uses each bot's own static monochrome coin geometry", async () => {
  for (const bot of BOTS.slice(0, 2)) {
    await drawn(
      <Hub bot={bot} place="chat" lines={NO_LINES} onGo={() => undefined} />,
      async () => {
        const mark = find('[data-quick-place="chat"] svg[data-static-bot-mark]')!
        assert.ok(mark, "Chat uses a monochrome bot mark")
        assert.equal(
          mark.querySelector("path")?.getAttribute("d"),
          coinPath(bot.face.lobes, bot.face.turn, bot.face.lobes ? 0.075 : 0),
        )
        assert.equal(mark.querySelectorAll("rect").length, bot.face.eyes === "visor" ? 1 : 2)
        assert.ok(mark.querySelector("path")?.classList.contains("fill-black"))
        assert.ok(mark.querySelector("path")?.classList.contains("dark:fill-white"))
        assert.equal(
          mark.querySelector("[class*=animate], .bc-body, .bc-ring"),
          null,
          "no presence motion",
        )
      },
    )
  }
})

test("the menu button carries this bot's wait count, and says it", async () => {
  await drawn(
    <Hub bot={hermes} place="chat" waiting={2} lines={NO_LINES} onGo={() => undefined} />,
    async () => {
      const menu = find('button[aria-label="Menu, 2 threads need you"]')
      assert.ok(menu, "the menu button names the waits")
      assert.equal(menu.parentElement?.textContent, "2", "and wears the count on its corner")
    },
  )
})

test("one wait reads as one thread, and none leaves the count off", async () => {
  await drawn(<Hub bot={hermes} place="chat" waiting={1} onGo={() => undefined} />, async () => {
    assert.ok(find('button[aria-label="Menu, 1 thread needs you"]'), "one thread needs you")
  })
  await drawn(<Hub bot={hermes} place="chat" onGo={() => undefined} />, async () => {
    const menu = find('button[aria-label="Menu"]')
    assert.ok(menu, "no count, no words about one")
    assert.equal(menu.parentElement?.textContent, "", "and nothing on its corner")
  })
})

test("the menu button counts unread finished runs too, and names them", async () => {
  await drawn(<Hub bot={hermes} place="chat" unread={2} onGo={() => undefined} />, async () => {
    const menu = find('button[aria-label="Menu, 2 unread"]')
    assert.ok(menu, "unread runs are counted on the menu button")
    assert.equal(menu.parentElement?.textContent, "2", "and wear the count on its corner")
  })
  await drawn(
    <Hub bot={hermes} place="chat" waiting={1} unread={2} onGo={() => undefined} />,
    async () => {
      const menu = find('button[aria-label="Menu, 3 new"]')
      assert.ok(menu, "waits and unread runs count together")
      assert.equal(menu.parentElement?.textContent, "3")
    },
  )
})

test("a pinned shortcut with an unread line wears a blue dot and names the line", async () => {
  const order = moveNavigationPlace(DEFAULT_PLACE_ORDER, "threads", 0)
  await drawn(
    <Hub
      bot={hermes}
      place="chat"
      order={order}
      lines={{ threads: { line: "2 unread", tone: "info" } }}
      onGo={() => undefined}
    />,
    async () => {
      const tile = find('nav[aria-label="Places"] button[aria-label="Threads: 2 unread"]')
      assert.ok(tile, "the tile carries its unread line in its name")
      assert.ok(
        tile.querySelector("span.bg-info"),
        "and the dot that matches every other unread mark",
      )
    },
  )
})

test("the face carries the live pill under it", async () => {
  await drawn(
    <Hub
      bot={hermes}
      place="chat"
      onGo={() => undefined}
      activity={<span data-live-pill>Checking calendar…</span>}
    />,
    async () => {
      const pill = find("[data-live-pill]")
      assert.ok(pill, "the pill is drawn")
      assert.ok(pill.closest(".status-pill-away"), "the pill is wrapped so it can fold away")
      assert.ok(
        pill.closest(".status-pill-away")?.parentElement?.querySelector("[data-bot-face]"),
        "in the column under the bot’s face, not elsewhere in the header",
      )
    },
  )
})
