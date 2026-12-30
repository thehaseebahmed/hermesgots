/** Tests exercise persisted Places on the live bot route. */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useState } from "react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router"

import { setLayout } from "@/lib/layout-choice"
import { db, type Profile } from "@/lib/db"
import { getSettings, saveSettings } from "@/lib/device-settings"
import { DEFAULT_PLACE_ORDER, canvasPlaceId, type HubPlaceId } from "@/lib/place-order"
import { notePlaceCanvases } from "@/lib/place-canvases"
import { moveNavigationPlace, QUICK_PLACES } from "@/lib/places-navigation"
import { BotHubScreen } from "@/screens/bot-hub"
import { usePlacesChrome } from "@/components/use-places-chrome"
import { DesktopPlaceRow } from "@/components/places-navigation"
import { usePlacesEditor } from "@/components/use-places-editor"
import { GONE_MS, REST_MS } from "@/lib/use-mouse-rest"
import { usePlaceOrder } from "@/lib/use-place-order"
import { click, find, mount, until } from "./component-kit"

// One bot at a time is what these screens show; Lineup, the default, has tests of its own.
setLayout("spotlight")

const namesIn = (selector: string) =>
  [...(find(selector)?.querySelectorAll("button") ?? [])].map((b) => b.getAttribute("aria-label"))

const profile = (id: string, name: string, createdAt: number): Profile => ({
  id,
  name,
  baseUrl: `https://${id}.invalid/v1`,
  apiKey: "own",
  model: "",
  botId: id,
  createdAt,
  updatedAt: createdAt,
})

const realFetch = globalThis.fetch

const withHub = async (body: () => Promise<void>, botId = "p1") => {
  await mount(
    <MemoryRouter initialEntries={[`/bot/${botId}/chat`]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    body,
  )
}

async function waitForOrder(wanted: readonly HubPlaceId[]) {
  let stored: unknown
  for (let i = 0; i < 80; i += 1) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
    stored = (await getSettings()).botPlaceOrders?.p1
    if (JSON.stringify(stored) === JSON.stringify(wanted)) return
  }
  assert.deepEqual(stored, wanted, "the device settings keep the new order")
}

test("live Places seeds the old order, edits per bot, and survives a reload", async () => {
  globalThis.fetch = (() => new Promise(() => undefined)) as typeof fetch
  const legacy = moveNavigationPlace(DEFAULT_PLACE_ORDER, "threads", 1)
  await saveSettings({ placeOrder: legacy })
  await db.profiles.bulkPut([profile("p1", "Hermes", 1), profile("p2", "Scout", 2)])
  const row = () => namesIn('nav[aria-label="Places"]')
  const more = () => find('nav[aria-label="Places"] button[data-more-toggle]')
  try {
    await withHub(async () => {
      await until(() => row()[1] === "Threads", "legacy custom order seeds each bot")
      await click(more())
      await click(find('button[aria-label="Edit places"]'))
      await click(find('[data-edit-place="code"]'))
      assert.deepEqual(row(), ["Unpin Chat", "Unpin Threads", "Unpin Canvas", "Unpin Code", "Done"])
      const code = find('[data-edit-place="code"]')
      await act(async () => {
        code?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }))
      })
      await click(
        [...document.querySelectorAll("button")].find((b) => b.textContent === "Done") ?? null,
      )
      await waitForOrder(moveNavigationPlace(moveNavigationPlace(legacy, "code", 3), "code", 2))
    })
    await withHub(async () => {
      await until(() => row()[2] === "Code", "the new order survives remount")
      await click(find('button[aria-label^="Menu"]'))
      await click(find('button[aria-label$="Switch bots"]'))
      await click(find('[data-bot-id="p2"]'))
      await until(
        () => row()[1] === "Threads" && row()[2] === "Canvas",
        "Scout still has the legacy order",
      )
      await click(more())
      await click(find('button[aria-label="Edit places"]'))
      await click(find('[aria-label="Reset places to default"]'))
      await until(() => row()[1] === "Unpin Canvas", "reset affects Scout only")
      const settings = await getSettings()
      assert.equal(settings.botPlaceOrders?.p1?.[2], "code")
      assert.deepEqual(settings.placeOrder, legacy, "the old order is not rewritten")
    })
  } finally {
    globalThis.fetch = realFetch
    await db.settings.clear()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("each bot can keep only two or three pins and the count survives reload", async () => {
  globalThis.fetch = (() => new Promise(() => undefined)) as typeof fetch
  await db.profiles.bulkPut([profile("p1", "Hermes", 1), profile("p2", "Scout", 2)])
  const more = () => find('nav[aria-label="Places"] button[data-more-toggle]')
  const pins = () =>
    [...document.querySelectorAll("[data-quick-place]")].map((b) =>
      b.getAttribute("data-quick-place"),
    )
  const done = () =>
    [...document.querySelectorAll("button")].find((b) => b.textContent === "Done") ?? null
  try {
    await withHub(async () => {
      await click(more())
      await click(find('button[aria-label="Edit places"]'))
      await click(find('button[aria-label="Unpin Canvas"]'))
      assert.deepEqual(pins(), ["chat", "research", "meetings"])
      await click(find('button[aria-label="Unpin Research"]'))
      assert.deepEqual(pins(), ["chat", "meetings"])
      assert.equal(
        document.querySelectorAll("[data-edit-slot]").length,
        2,
        "editing fills the pinned row to all five slots",
      )
      const fifth = "basis-[calc((100%_-_8px)/5)]"
      assert.ok(more()?.classList.contains(fifth), "a dock tile keeps one fifth of the row")
      assert.ok(find("[data-edit-slot]")?.classList.contains(fifth), "so does an empty slot")
      assert.ok(
        find('nav[aria-label="Places"]')?.classList.contains("justify-start"),
        "the editing row starts at its left edge",
      )
      await click(find('button[aria-label="Unpin Chat"]'))
      assert.deepEqual(pins(), ["chat", "meetings"], "minimum two stays intact")
      await click(done())
      assert.equal((await getSettings()).botPlacePinCounts?.p1, 2)
      assert.ok(
        find('nav[aria-label="Places"]')?.classList.contains("justify-center"),
        "a row of fewer than five is centred",
      )
    })
    await withHub(async () => {
      await until(() => pins().length === 2, "two pins survive remount")
      await click(find('button[aria-label^="Menu"]'))
      await click(find('button[aria-label$="Switch bots"]'))
      await click(find('[data-bot-id="p2"]'))
      await until(() => pins().length === 4, "another bot defaults to four")
      assert.equal((await getSettings()).botPlacePinCounts?.p1, 2)
    })
    await withHub(async () => {
      await until(() => pins().length === 2, "first bot still has two")
      await click(more())
      await click(find('button[aria-label="Edit places"]'))
      await click(find('button[aria-label="Pin Code"]'))
      assert.deepEqual(pins(), ["chat", "meetings", "code"])
      await click(find('[aria-label="Reset places to default"]'))
      assert.deepEqual(pins(), ["chat", "canvas", "research", "meetings"])
      await click(done())
      assert.equal((await getSettings()).botPlacePinCounts?.p1, 4)
    })
  } finally {
    globalThis.fetch = realFetch
    await db.settings.clear()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a canvas added to Places draws with its title, opens its page, and hides once gone", async () => {
  globalThis.fetch = (() => new Promise(() => undefined)) as typeof fetch
  await db.profiles.bulkPut([profile("p1", "Hermes", 1), profile("p2", "Scout", 2)])
  const budget = canvasPlaceId("p1", "budget")
  await saveSettings({
    botPlaceOrders: {
      p1: [
        "chat",
        "canvas",
        canvasPlaceId("p1", "gone"),
        budget,
        canvasPlaceId("p2", "theirs"),
        ...DEFAULT_PLACE_ORDER.slice(2),
        canvasPlaceId("p1", "unseen"),
      ],
    },
    botPlacePinCounts: { p1: 4 },
  })
  // Seen once, then gone from a later read: deleted. "unseen" was pinned elsewhere since.
  notePlaceCanvases("p1", [
    { id: "budget", title: "Budget", mark: "wallet" },
    { id: "gone", title: "Gone" },
  ])
  notePlaceCanvases("p1", [{ id: "budget", title: "Budget", mark: "wallet" }])
  let at = ""
  function Where() {
    at = useLocation().pathname
    return null
  }
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/chat"]}>
        <Where />
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        const dock = () => namesIn('nav[aria-label="Places"]')
        await until(() => dock().includes("Budget"), "the canvas draws under its title")
        assert.deepEqual(
          dock().slice(0, 4),
          ["Chat", "Canvas", "Budget", "Research"],
          "a gone canvas and another bot's give their slots to the next places",
        )
        await click(find('nav[aria-label="Places"] button[data-more-toggle]'))
        assert.ok(
          find('#places-expanded-dock [data-more-place="canvas:p1/unseen"]'),
          "one this device hasn't seen yet stays, drawn as a canvas until its bot is read",
        )
        await click(find('nav[aria-label="Places"] button[data-more-toggle]'))
        await click(find('nav[aria-label="Places"] button[aria-label="Budget"]'))
        await until(() => at === "/bot/p1/canvas/budget", "the canvas's page opens")
      },
    )
  } finally {
    globalThis.fetch = realFetch
    notePlaceCanvases("p1", [])
    await db.settings.clear()
    await db.profiles.clear()
  }
})

test("the phone highlights the icon-only pinned shortcut and an outside tap only closes More", async () => {
  globalThis.fetch = (() => new Promise(() => undefined)) as typeof fetch
  await db.profiles.put(profile("p1", "Hermes", 1))
  try {
    await withHub(async () => {
      const current = () => find('nav[aria-label="Places"] button[aria-current="page"]')
      const more = () => find('nav[aria-label="Places"] button[data-more-toggle]')
      const panel = () => find("#places-expanded-dock")
      await until(() => Boolean(current()), "the dock draws")
      const chat = current()!
      assert.equal(chat.textContent, "", "pinned shortcut is icon-only")
      assert.equal(chat.getAttribute("aria-label"), "Chat", "the accessible name stays")
      assert.ok(chat.querySelector("svg"), "the icon is inside the highlighted button")
      assert.ok(chat.classList.contains("bg-(--hub-soft)"), "the full button still highlights")

      await click(more())
      assert.ok(
        panel()?.closest('[data-places-tray="open"]'),
        "More is beneath the whole phone page",
      )
      assert.equal(panel()?.getAttribute("role"), "group", "the overflow row is not a dialog")
      assert.equal(panel()?.querySelectorAll("[data-more-place]").length, 7)
      assert.ok(
        panel()?.firstElementChild?.classList.contains("justify-start"),
        "short overflow rows align to the leftmost grid slots",
      )
      assert.equal(panel()?.querySelector("h1,h2,h3"), null, "no separate panel header")
      assert.equal(more()?.textContent, "", "phone collapse has no label")
      assert.equal(more()?.getAttribute("aria-label"), "Less")
      assert.ok(find("[data-places-page]")?.contains(more()), "the dock moves with the page")
      const originalPanel = panel()
      const originalChat = current()
      await click(find('button[aria-label="Edit places"]'))
      assert.equal(panel(), originalPanel, "editing keeps the original revealed row")
      assert.equal(current(), originalChat, "pinned shortcut stays mounted")
      assert.equal(document.querySelectorAll("[data-edit-place]").length, 11)
      assert.ok(
        current()?.querySelector("[data-place-wiggle]")?.className.includes("wiggle"),
        "the inner pinned plate wiggles in place",
      )
      assert.ok(
        current()?.classList.contains("overflow-clip"),
        "the fixed hit target contains the animated plate",
      )
      assert.ok(
        !current()?.className.includes("animate-[wiggle"),
        "the outer hit target does not rotate",
      )
      assert.ok(
        find('[data-edit-place="canvas"] [data-place-wiggle]')?.classList.contains(
          "bg-(--hub-soft)",
        ),
        "all pinned tiles get an edit tint",
      )
      assert.ok(
        find('[data-edit-place="code"] [data-place-wiggle]')?.classList.contains("bg-foreground/5"),
        "all unpinned tiles get an edit background",
      )
      assert.equal(panel()?.querySelector("span.h-px"), null, "no divider in edit")
      assert.ok(
        panel()?.firstElementChild?.classList.contains("[scrollbar-width:none]"),
        "phone edit rows scroll with no visible scrollbar",
      )
      assert.ok(
        panel()?.firstElementChild?.classList.contains("overflow-x-hidden"),
        "wiggling tiles cannot introduce a horizontal scrollbar",
      )
      assert.equal(panel()?.getAttribute("aria-label"), "Edit places", "inside taps stay in More")
      const menu = find('button[aria-label^="Menu"]')!
      let pressed = false
      menu.addEventListener(
        "pointerdown",
        () => {
          pressed = true
        },
        { once: true },
      )
      await act(async () => {
        const press = Object.assign(
          new MouseEvent("pointerdown", { bubbles: true, cancelable: true }),
          { pointerType: "touch" },
        )
        menu.dispatchEvent(press)
        assert.ok(press.defaultPrevented, "the outside press is consumed before a hold starts")
      })
      assert.equal(pressed, false, "the covered control receives no pointerdown")
      const context = new MouseEvent("contextmenu", { bubbles: true, cancelable: true })
      await act(async () => {
        menu.dispatchEvent(context)
      })
      assert.ok(context.defaultPrevented, "a held finger cannot open another menu")

      await click(menu)
      assert.equal(panel(), null, "an outside tap closes the editor")
      assert.equal(find('aside[aria-label="Menu"]'), null, "the tap does not open the drawer")
      await until(() => document.activeElement === more(), "focus returns to More")

      await click(more())
      await click(find("main"))
      assert.equal(panel(), null, "tapping the page itself closes the destination list")
      await click(more())
      await click(more())
      assert.equal(panel(), null, "the More trigger still toggles")
    })
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
  }
})

test("live Places expands above Less on rail and desktop without moving the page", async () => {
  const rect = HTMLElement.prototype.getBoundingClientRect
  globalThis.fetch = (() => new Promise(() => undefined)) as typeof fetch
  await db.profiles.put(profile("p1", "Hermes", 1))
  try {
    for (const width of [1024, 1280]) {
      await saveSettings({ widePlacesMoreOpen: false })
      HTMLElement.prototype.getBoundingClientRect = () =>
        ({
          width,
          height: 900,
          x: 0,
          y: 0,
          top: 0,
          left: 0,
          right: width,
          bottom: 900,
        }) as DOMRect
      await withHub(async () => {
        await until(
          () => Boolean(find('nav[aria-label="Places"] button[data-more-toggle]')),
          "wide Places draws",
        )
        const more = find('nav[aria-label="Places"] button[data-more-toggle]')!
        await click(more)
        if (width === 1024) {
          const chat = find('nav[aria-label="Places"] button[aria-label="Chat"]')!
          assert.equal(chat.textContent, "", "pinned rail shortcut is icon-only")
          assert.ok(
            chat.classList.contains("h-14"),
            "expansion keeps the original rail tile height",
          )
          assert.ok(more.classList.contains("h-14"), "Less keeps the same height as More")
          assert.ok(
            find("[data-places-scroll]")?.classList.contains("[scrollbar-width:none]"),
            "rail scrolls without displaying a scrollbar",
          )
          assert.ok(
            find("[data-places-scroll]")?.classList.contains("gap-0.5"),
            "rail row spacing remains fixed",
          )
        }
        const panel = find('[aria-label="More destinations"]')!
        assert.ok(panel)
        assert.equal(panel.querySelectorAll("[data-more-place]").length, 7)
        assert.equal(!!panel.closest('aside[aria-label="Sidebar"]'), width >= 1280)
        assert.equal(find("[data-places-page]"), null, "wide layout stays in place")
        assert.equal(more.textContent, width === 1024 ? "" : "Less")
        assert.equal(more.getAttribute("aria-label"), "Less")
        assert.ok(
          panel.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING,
          "the overflow items appear above Less",
        )
        if (width >= 1280) {
          const settings = find('aside[aria-label="Sidebar"] button[aria-label="Settings"]')!
          settings.focus()
          await act(async () => {
            settings.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
          })
          await act(async () => {
            settings.dispatchEvent(
              new MouseEvent("pointerdown", { bubbles: true, cancelable: true }),
            )
          })
          assert.equal(more.getAttribute("aria-expanded"), "true", "only Less closes it")
          await click(settings)
          await until(
            () => find("h1")?.textContent === "Settings",
            "the outside sidebar control still navigates",
          )
          assert.ok(find('[aria-label="More destinations"]'), "going elsewhere leaves More open")
          await click(
            find('nav[aria-label="Places"] button[aria-current="page"]') ??
              [...document.querySelectorAll('nav[aria-label="Places"] button')].find(
                (b) => b.textContent === "Chat",
              ) ??
              null,
          )
          await until(
            () => Boolean(find('nav[aria-label="Places"] button[data-more-toggle]')),
            "back in chat",
          )
        } else {
          await act(async () => {
            const outside = find("main")!
            for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
              outside.dispatchEvent(
                Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true }), {
                  pointerType: "mouse",
                }),
              )
            }
          })
          await until(
            () => !find('[aria-label="More destinations"]'),
            "tablet inline section closes outside",
          )
          await click(find('nav[aria-label="Places"] button[data-more-toggle]'))
        }
        await click(find('button[aria-label="Edit places"]'))
        assert.equal(document.querySelectorAll("[data-edit-place]").length, 11)
        const editTile = (id: string) => {
          const tile = find(`[data-edit-place="${id}"]`)!
          return width >= 1280 ? tile.parentElement : tile
        }
        assert.equal(
          editTile("canvas")?.classList.contains("bg-(--hub-soft)"),
          width < 1280,
          "only phone and rail tint pinned edit items",
        )
        assert.equal(
          editTile("code")?.classList.contains("bg-foreground/5"),
          width < 1280,
          "only phone and rail shade unpinned edit items",
        )
        if (width === 1024) {
          const scroll = find("[data-places-scroll]")!
          assert.ok(
            scroll.contains(find('[aria-label="Reset places to default"]')),
            "reset scrolls with the rail",
          )
          assert.ok(scroll.contains(find('[aria-label="Done"]')), "Done scrolls with the rail")
          assert.equal(
            find('[aria-label="Reset places to default"]')?.hasAttribute("aria-expanded"),
            false,
          )
        }
        assert.equal(
          document.querySelectorAll("[data-edit-place] [data-place-status]").length,
          0,
          "editing hides all live indicators",
        )
        assert.ok(
          find('[aria-label="More destinations"]'),
          "the expanded places remain in the sidebar",
        )
        if (width >= 1280) {
          assert.equal(
            document.querySelectorAll('button[aria-label^="Pin "]').length,
            0,
            "at capacity the desktop only shows the four unpin controls",
          )
          await click(find('button[aria-label="Unpin Canvas"]'))
          assert.equal(
            document.querySelectorAll('button[aria-label^="Pin "]').length,
            8,
            "opening a slot reveals pin controls for all overflow destinations",
          )
        }
        await click(find('button[aria-label="Pin Projects"]'))
        assert.equal(
          find('button[aria-label="Unpin Projects"]')?.getAttribute("aria-pressed"),
          "true",
        )
        if (width >= 1280)
          assert.equal(document.querySelectorAll('button[aria-label^="Pin "]').length, 0)
        await click(find('button[aria-label="Reset places to default"]'))
        await click(
          [...document.querySelectorAll("button")].find((b) => b.textContent === "Done") ?? null,
        )
        if (width >= 1280) {
          await until(
            () => document.activeElement?.getAttribute("aria-label") === "Edit places",
            "desktop Done restores focus",
          )
          await click(find('button[aria-label="Edit places"]'))
          await act(async () => {
            find('[data-edit-place="projects"]')?.dispatchEvent(
              new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
            )
          })
          await until(() => !find("[data-edit-place]"), "Escape dismisses the inline editor")
        }
      })
    }
  } finally {
    HTMLElement.prototype.getBoundingClientRect = rect
    globalThis.fetch = realFetch
    await db.settings.clear()
    await db.profiles.clear()
  }
})

test("a pin-only edit preserves the saved overflow order after an unread promotion clears", async () => {
  function Fixture({ initialUnread }: { initialUnread: boolean }) {
    const [unread, setUnread] = useState(initialUnread)
    const [order, save, count] = usePlaceOrder("p1")
    const chrome = usePlacesChrome({
      current: "chat",
      scope: "p1",
      order,
      pinCount: count,
      onOrder: save,
      lines: unread ? { code: { dot: true, ring: true, tone: "info" } } : {},
    })
    return (
      <>
        {chrome.dock}
        {chrome.pushPanel}
        <button onClick={() => setUnread(false)}>Clear unread</button>
      </>
    )
  }
  const overflow = () =>
    [...document.querySelectorAll("[data-more-place]")].map((b) =>
      b.getAttribute("data-more-place"),
    )
  try {
    await mount(<Fixture initialUnread />, async () => {
      await click(find("[data-more-toggle]"))
      assert.equal(overflow()[0], "code")
      assert.equal(
        find('[data-more-place="code"]')?.querySelectorAll("[data-place-status]").length,
        2,
      )
      await click(find('[aria-label="Edit places"]'))
      assert.equal(overflow()[0], "code", "entering edit does not move the promoted tile")
      assert.equal(
        (find('[aria-label="Reset places to default"]') as HTMLButtonElement).disabled,
        true,
        "attention promotion alone is not a customization",
      )
      assert.equal(
        find('[data-edit-place="code"]')?.querySelectorAll("[data-place-status]").length,
        0,
      )
      await act(async () => {
        find('[data-edit-place="canvas"]')?.dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
        )
      })
      await click(find('[aria-label="Done"]'))
      await waitForOrder(moveNavigationPlace(DEFAULT_PLACE_ORDER, "canvas", 0))
      await click(
        [...document.querySelectorAll("button")].find((b) => b.textContent === "Clear unread") ??
          null,
      )
      await click(find("[data-more-toggle]"))
      assert.deepEqual(overflow(), DEFAULT_PLACE_ORDER.slice(4))
    })
    await mount(<Fixture initialUnread={false} />, async () => {
      await until(
        () => find('[data-quick-place="canvas"]') === find("[data-quick-place]"),
        "pinned reorder survives reload",
      )
      await click(find("[data-more-toggle]"))
      assert.deepEqual(overflow(), DEFAULT_PLACE_ORDER.slice(4))
    })
    await db.settings.clear()
    await mount(<Fixture initialUnread />, async () => {
      await click(find("[data-more-toggle]"))
      await click(find('[aria-label="Edit places"]'))
      await click(find('[data-edit-place="shelf"]'))
      await waitForOrder([
        "chat",
        "canvas",
        "research",
        "shelf",
        "meetings",
        "threads",
        "projects",
        "code",
        "routines",
        "rooms",
        "market",
      ])
      await click(find('[data-edit-place="canvas"]'))
      await waitForOrder([
        "chat",
        "research",
        "shelf",
        "canvas",
        "meetings",
        "threads",
        "projects",
        "code",
        "routines",
        "rooms",
        "market",
      ])
      await click(find('[aria-label="Done"]'))
      await click(
        [...document.querySelectorAll("button")].find((b) => b.textContent === "Clear unread") ??
          null,
      )
      await click(find("[data-more-toggle]"))
      assert.deepEqual(overflow(), [
        "canvas",
        "meetings",
        "threads",
        "projects",
        "code",
        "routines",
        "rooms",
        "market",
      ])
    })
  } finally {
    await db.settings.clear()
  }
})

test("desktop rows hide live status only in edit mode and show pin actions only when available", async () => {
  function Fixture() {
    const [editing, setEditing] = useState(false)
    const editor = usePlacesEditor(editing, DEFAULT_PLACE_ORDER, 4, () => undefined)
    return (
      <>
        <DesktopPlaceRow
          id="research"
          line={{ line: "Reading", dot: true, ring: true, tone: "info" }}
          editor={editor}
        />
        <DesktopPlaceRow
          id="code"
          line={{ line: "3 need you", dot: true, tone: "info" }}
          editor={editor}
        />
        <button onClick={() => setEditing(!editing)}>Toggle editing</button>
      </>
    )
  }
  const toggle = () =>
    [...document.querySelectorAll("button")].find((b) => b.textContent === "Toggle editing") ?? null
  await mount(<Fixture />, async () => {
    assert.ok(find('[aria-label="Research: Reading"]'))
    assert.ok(find('[aria-label="Code: 3 need you"]'))
    await click(toggle())
    assert.equal(find('[data-edit-place="research"]')?.textContent, "Research")
    assert.equal(find('[data-edit-place="code"]')?.textContent, "Code")
    assert.equal(find('[data-edit-place="research"] .animate-spin'), null)
    assert.ok(find('[aria-label="Unpin Research"]'))
    assert.equal(find('[aria-label="Pin Code"]'), null)
    await click(toggle())
    assert.ok(find('[aria-label="Research: Reading"]'), "live status returns on Done")
  })
})

test("quick tablet edit swipes scroll without changing the saved place order", async () => {
  let saves = 0
  function Fixture() {
    const editor = usePlacesEditor(true, DEFAULT_PLACE_ORDER, 4, () => {
      saves++
    })!
    return (
      <div data-places-scroll>
        <button
          data-edit-place="canvas"
          onPointerDown={(e) => editor.begin("canvas", e)}
          onClick={() => editor.toggle("canvas")}
        >
          Canvas
        </button>
      </div>
    )
  }
  await mount(<Fixture />, async () => {
    const tile = find('[data-edit-place="canvas"]')!
    const rail = find("[data-places-scroll]")!
    await act(async () => {
      const touch = (type: string, y: number) =>
        new window.PointerEvent(type, {
          pointerId: 1,
          pointerType: "touch",
          isPrimary: true,
          clientX: 40,
          clientY: y,
          bubbles: true,
          cancelable: true,
        })
      tile.dispatchEvent(touch("pointerdown", 150))
      tile.dispatchEvent(touch("pointermove", 100))
      tile.dispatchEvent(touch("pointermove", 70))
      tile.dispatchEvent(touch("pointerup", 70))
    })
    assert.equal(rail.scrollTop, 80, "the swipe scrolls the rail by the finger's travel")
    await click(tile)
    assert.equal(saves, 0, "the swipe's trailing click cannot pin or unpin")
  })
})

test("wide More remembers the device's open and closed choices across reloads, bots and layouts", async () => {
  const rect = HTMLElement.prototype.getBoundingClientRect
  globalThis.fetch = (() => new Promise(() => undefined)) as typeof fetch
  await db.profiles.bulkPut([profile("p1", "Hermes", 1), profile("p2", "Scout", 2)])
  const setWidth = (width: number) => {
    HTMLElement.prototype.getBoundingClientRect = () =>
      ({
        width,
        height: 900,
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        right: width,
        bottom: 900,
      }) as DOMRect
  }
  const more = () => find('nav[aria-label="Places"] button[data-more-toggle]')
  const isOpen = () => more()?.getAttribute("aria-expanded") === "true"
  try {
    setWidth(1536)
    await withHub(async () => {
      await until(() => Boolean(more()), "desktop Places draws")
      assert.equal(isOpen(), false)
      await click(more())
      await until(isOpen, "More opens")
      assert.equal((await getSettings()).widePlacesMoreOpen, true)
      await click(find('button[aria-label="Edit places"]'))
      await click(
        [...document.querySelectorAll("button")].find((b) => b.textContent === "Done") ?? null,
      )
      assert.equal(isOpen(), true, "Done restores the open browsing state")
    })
    setWidth(1024)
    await withHub(async () => {
      await until(isOpen, "same device preference survives reload on tablet and another bot")
    }, "p2")
    setWidth(390)
    await withHub(async () => {
      await until(() => Boolean(more()), "phone draws")
      assert.equal(isOpen(), false, "phone is always collapsed on reload")
      await click(more())
      await click(more())
      assert.equal(
        (await getSettings()).widePlacesMoreOpen,
        true,
        "phone does not overwrite wide preference",
      )
    })
    setWidth(1280)
    await withHub(async () => {
      await until(isOpen, "desktop reload remembers More")
      await click(more())
      assert.equal((await getSettings()).widePlacesMoreOpen, false)
      await click(find('button[aria-label="Edit places"]'))
      assert.equal(isOpen(), true, "edit temporarily opens More")
      await click(
        [...document.querySelectorAll("button")].find((b) => b.textContent === "Done") ?? null,
      )
      assert.equal(isOpen(), false, "Done restores the closed browsing state")
    })
    setWidth(1024)
    await withHub(async () => {
      await until(() => Boolean(more()), "rail reload draws")
      assert.equal(isOpen(), false, "closed state also survives reload")
    })
  } finally {
    HTMLElement.prototype.getBoundingClientRect = rect
    globalThis.fetch = realFetch
    await db.settings.clear()
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a mouse resting on the desktop's More shows the other places, and a press keeps them", async () => {
  const rect = HTMLElement.prototype.getBoundingClientRect
  globalThis.fetch = (() => new Promise(() => undefined)) as typeof fetch
  await db.profiles.put(profile("p1", "Hermes", 1))
  await saveSettings({ widePlacesMoreOpen: false })
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({ width: 1280, height: 900, x: 0, y: 0, top: 0, left: 0, right: 1280, bottom: 900 }) as DOMRect
  const more = () => find('nav[aria-label="Places"] button[data-more-toggle]')!
  const floating = () => find('[aria-label="Other places"]')
  const stands = () => Boolean(floating()) && !floating()!.closest("[data-closing]")
  const mouse = (type: string, to: Element, from: Element | null = null, pointerType = "mouse") =>
    act(async () => {
      to.dispatchEvent(
        Object.assign(new MouseEvent(type, { bubbles: true, relatedTarget: from }), {
          pointerType,
        }),
      )
    })
  const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)))
  try {
    await withHub(async () => {
      await until(() => Boolean(find("[data-more-toggle]")), "desktop Places draws")
      await mouse("pointermove", more(), null, "touch")
      await wait(REST_MS + 50)
      assert.equal(floating(), null, "a finger is no hover")
      await mouse("pointermove", more())
      await mouse("pointerout", more(), document.body)
      await wait(REST_MS + 50)
      assert.equal(floating(), null, "a mouse passing by opens nothing")

      await mouse("pointermove", more())
      await until(stands, "a mouse at rest opens it")
      assert.equal(
        floating()!.querySelectorAll("[data-more-place]").length,
        DEFAULT_PLACE_ORDER.length - QUICK_PLACES,
      )
      assert.equal(more().getAttribute("aria-expanded"), "false", "More itself stays closed")
      await mouse("pointerout", more(), document.body)
      await wait(GONE_MS / 2)
      await mouse("pointermove", floating()!)
      await wait(GONE_MS + 50)
      assert.ok(stands(), "straying off for a moment closes nothing")
      await mouse("pointerout", floating()!, document.body)
      await until(() => !floating(), "leaving closes it")

      await mouse("pointermove", more())
      await until(stands, "it opens again")
      await click(more())
      await until(() => !floating(), "the press puts the floating one away")
      assert.equal(more().getAttribute("aria-expanded"), "true", "and opens More to stay")
      assert.equal((await getSettings()).widePlacesMoreOpen, true)
      await click(more())
      await mouse("pointermove", more())
      await wait(REST_MS + 50)
      assert.equal(floating(), null, "Less stays shut under the mouse that pressed it")
    })
  } finally {
    HTMLElement.prototype.getBoundingClientRect = rect
    globalThis.fetch = realFetch
    await db.settings.clear()
    await db.profiles.clear()
  }
})

test("the active overflow destination stays above collapsed More only on wide layouts", async () => {
  const rect = HTMLElement.prototype.getBoundingClientRect
  globalThis.fetch = (() => new Promise(() => undefined)) as typeof fetch
  await db.profiles.put(profile("p1", "Hermes", 1))
  const more = () => find('nav[aria-label="Places"] button[data-more-toggle]')
  const visibleOverflow = () => [
    ...document.querySelectorAll('nav[aria-label="Places"] [data-more-place]'),
  ]
  try {
    for (const width of [1024, 1280]) {
      await saveSettings({ widePlacesMoreOpen: false })
      HTMLElement.prototype.getBoundingClientRect = () =>
        ({
          width,
          height: 900,
          x: 0,
          y: 0,
          top: 0,
          left: 0,
          right: width,
          bottom: 900,
        }) as DOMRect
      await withHub(async () => {
        await until(() => Boolean(more()), "wide nav mounts")
        assert.equal(visibleOverflow().length, 0)
        await click(more())
        assert.equal(visibleOverflow().length, 7)
        await click(find('nav[aria-label="Places"] [data-more-place="shelf"]'))
        await until(
          () => find('[data-more-place="shelf"]')?.getAttribute("aria-current") === "page",
          "Shelf is current",
        )
        // Opening a destination may collapse the section; ensure the collapsed state.
        if (more()?.getAttribute("aria-expanded") === "true") await click(more())
        assert.equal(more()?.getAttribute("aria-expanded"), "false")
        const active = find('[data-more-place="shelf"]')!
        assert.equal(active.getAttribute("aria-current"), "page")
        assert.deepEqual(
          visibleOverflow().map((el) => el.getAttribute("data-more-place")),
          ["shelf"],
        )
        assert.ok(active.compareDocumentPosition(more()!) & Node.DOCUMENT_POSITION_FOLLOWING)
        await click(more())
        assert.equal(visibleOverflow().length, 7)
        assert.equal(document.querySelectorAll('[data-more-place="shelf"]').length, 1)
        await click(more())
        await click(find('nav[aria-label="Places"] button[aria-label="Chat"]'))
        assert.equal(
          document.querySelectorAll('nav[aria-label="Places"] button[aria-current="page"]').length,
          1,
          "the leaving overflow row is no longer current",
        )
        await until(
          () => !find('[data-more-place="shelf"]'),
          "unpinned place leaves when another opens",
        )
      })
    }
    const width = 390
    HTMLElement.prototype.getBoundingClientRect = () =>
      ({
        width,
        height: 844,
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        right: width,
        bottom: 844,
      }) as DOMRect
    await withHub(async () => {
      await click(more())
      await click(find('[data-more-place="shelf"]'))
      assert.equal(more()?.getAttribute("aria-expanded"), "false")
      await until(() => !find('[data-more-place="shelf"]'), "phone retains fixed pinned grid")
    })
  } finally {
    HTMLElement.prototype.getBoundingClientRect = rect
    globalThis.fetch = realFetch
    await db.settings.clear()
    await db.profiles.clear()
    await db.conversations.clear()
  }
})

test("desktop edit handles enter once inside fully inset drag and target indicators", async () => {
  function Fixture() {
    const editor = usePlacesEditor(true, DEFAULT_PLACE_ORDER, 4, () => undefined)!
    return (
      <>
        <DesktopPlaceRow id="research" editor={{ ...editor, dragging: "research" }} />
        <DesktopPlaceRow id="code" editor={{ ...editor, target: "code" }} overflow />
      </>
    )
  }
  await mount(<Fixture />, async () => {
    for (const id of ["research", "code"]) {
      const row = find(`[data-edit-place="${id}"]`)!
      const grip = row.querySelector("[data-place-grip]")!
      assert.ok(grip)
      assert.ok(grip.hasAttribute("data-grip-enter"), "first mount receives the entrance")
      assert.equal(grip, row.firstElementChild, "grip appears left of icon and title")
      assert.match(
        grip.getAttribute("class") ?? "",
        /motion-safe:data-\[grip-enter\]:animate-\[place-grip-enter/,
      )
      assert.doesNotMatch(
        grip.getAttribute("class") ?? "",
        /infinite|wiggle/,
        "handles stay still after entering edit",
      )
      assert.ok(
        row.parentElement?.classList.contains("ring-inset"),
        "all edges remain inside the row",
      )
      assert.ok(row.parentElement?.classList.contains("ring-2"))
      assert.equal(row.querySelectorAll("[data-place-status]").length, 0)
    }
  })
})

test("crossing the pinned boundary does not replay a desktop grip entrance until the next edit", async () => {
  const rect = HTMLElement.prototype.getBoundingClientRect
  globalThis.fetch = (() => new Promise(() => undefined)) as typeof fetch
  await db.profiles.put(profile("p1", "Hermes", 1))
  await saveSettings({
    botPlaceOrders: { p1: [...DEFAULT_PLACE_ORDER] },
    botPlacePinCounts: { p1: 3 },
  })
  HTMLElement.prototype.getBoundingClientRect = () =>
    ({
      width: 1536,
      height: 900,
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 1536,
      bottom: 900,
    }) as DOMRect
  const grip = () => find('[data-edit-place="code"] [data-place-grip]')!
  try {
    await withHub(async () => {
      const edit = () => find('[aria-label="Edit places"]')
      await until(() => Boolean(edit()), "places ready")
      await click(edit())
      const before = grip()
      assert.ok(before.hasAttribute("data-grip-enter"))
      await click(find('[aria-label="Pin Code"]'))
      const pinned = grip()
      assert.notEqual(pinned, before, "the grip moved into the quick list")
      assert.equal(pinned.hasAttribute("data-grip-enter"), false)
      await click(find('[aria-label="Unpin Code"]'))
      const unpinned = grip()
      assert.notEqual(unpinned, pinned, "the grip moved back into More")
      assert.equal(unpinned.hasAttribute("data-grip-enter"), false)
      await click(
        [...document.querySelectorAll("button")].find((b) => b.textContent === "Done") ?? null,
      )
      await click(edit())
      assert.ok(grip().hasAttribute("data-grip-enter"), "a new edit session animates once again")
    })
  } finally {
    HTMLElement.prototype.getBoundingClientRect = rect
    globalThis.fetch = realFetch
    await db.settings.clear()
    await db.profiles.clear()
    await db.conversations.clear()
  }
})
