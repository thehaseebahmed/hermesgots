/**
 * A chat's `…`, beside its context ring: the one menu a bar trails, drawn in the one order there is
 * (ADR 0196, G7).
 *
 * The order, the rules between the groups and the destructive ink belong to `BarMenu`, so the first
 * cases mount it alone with three groups of known names; the rest read the chat's own menu, where the
 * items are only the ones the screen offers — Pin and Archive over a rule, Delete under it, an
 * archived chat's Pin gone, a chat nothing was said in offering no Archive, and Main drawing none at
 * all. Delete asks before it writes, and the question travels with the item (G8).
 *
 * A code session's bar trails the same `…` after the same ring, holding its own set in the one order:
 * Pin, Resolve and Archive over the rule, then Delete alone — an archived session offering Unarchive
 * in their place, and no Resolve.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { ArchiveIcon, PinIcon, Trash2Icon } from "lucide-react"
import { MemoryRouter, Route, Routes } from "react-router"

import { ChatPage } from "@/routes/chat"
import { BarMenu, type BarMenuItem } from "@/components/chat/bar-menu"
import { db, type Conversation } from "@/lib/db"
import {
  botProfile,
  click,
  find,
  findAll,
  findText,
  json,
  missing,
  mount,
  Path,
  path,
  seedSettings,
  until,
  wordsOf,
} from "./component-kit.tsx"

const bot = botProfile("bar-menu", { id: "bot-menu", name: "Menus" })
const CHAT = "c-menu"

const chatRow = (patch: Partial<Conversation> = {}): Conversation =>
  ({
    id: CHAT,
    profileId: bot.id,
    title: "A chat with a menu",
    hermesSessionId: "s-menu",
    createdAt: 10,
    updatedAt: 11,
    changedAt: 11,
    ...patch,
  }) as Conversation

async function seed(patch: Partial<Conversation> = {}) {
  localStorage.clear()
  await seedSettings({ developer: true, activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.messages.clear()
  await db.conversations.clear()
  await db.conversations.put(chatRow(patch))
}

/** The same device, holding one project session: a chat that sits under Code and works in a repo. */
async function seedSession(patch: Partial<Conversation> = {}) {
  await seed({
    projectId: "p-1",
    title: "A session with a menu",
    updatedAt: 12,
    worktree: {
      branch: "gots/x",
      repos: [{ name: "gots/app", branch: "gots/x" }],
      instructions: "",
    },
    ...patch,
  })
}

const screen = (id = CHAT) => (
  <MemoryRouter initialEntries={[`/c/${id}`]}>
    <Path />
    <Routes>
      <Route path="/c/:id" element={<ChatPage slot="route" />} />
      <Route path="/" element={<Path />} />
    </Routes>
  </MemoryRouter>
)

/** The bar's `…`, then what it opened. */
const trigger = (label = "Chat options") => find(`button[aria-label="${label}"]`)
const rows = () => findAll('[role="menuitem"]').map((row) => wordsOf(row))
/** The menu's children in the order they are drawn, a rule between groups drawn as its own mark. */
const drawn = () =>
  [...(find('[data-slot="dropdown-menu-content"]')?.children ?? [])].map((child) =>
    child.getAttribute("data-slot") === "dropdown-menu-separator" ? "—" : wordsOf(child),
  )
const rules = () => findAll('[data-slot="dropdown-menu-separator"]').length
const row = (id: string) => find(`[data-bar-menu-item="${id}"]`)

async function openMenu(label = "Chat options") {
  await until(async () => Boolean(trigger(label)), `the bar's \`…\` (${label})`)
  await click(trigger(label))
  await until(async () => findAll('[role="menuitem"]').length > 0, "the menu to open")
}

/** One row of a menu mounted on its own: a name, a mark and a press nothing asked for. */
const item = (id: string, label: string, icon = PinIcon): BarMenuItem => ({
  id,
  label,
  icon,
  onSelect: () => undefined,
})

test("the one order is the component's: above, then the marks, then the group that ends things", async () => {
  await mount(
    <BarMenu
      label="Some options"
      above={[item("edit", "Edit"), item("afk", "AFK")]}
      marks={[item("pin", "Pin")]}
      danger={[item("archive", "Archive"), item("delete", "Delete", Trash2Icon)]}
    />,
    async () => {
      await click(find('button[aria-label="Some options"]'))
      await until(async () => findAll('[role="menuitem"]').length === 5, "the menu open")
      assert.deepEqual(
        drawn(),
        ["Edit", "AFK", "—", "Pin", "—", "Archive", "Delete"],
        "the groups in their one order, a rule where each meets the next",
      )
    },
  )
})

test("a group holding nothing draws neither itself nor its separator", async () => {
  await mount(
    <BarMenu label="Some options" danger={[item("delete", "Delete", Trash2Icon)]} />,
    async () => {
      await click(find('button[aria-label="Some options"]'))
      await until(async () => findAll('[role="menuitem"]').length === 1, "the menu open")
      assert.deepEqual(drawn(), ["Delete"], "one group is one row, with no rule above it")
      assert.equal(rules(), 0, "not a separator for a group that holds nothing")
    },
  )
  // A middle group alone keeps its one rule: the group above it is what is absent, not the rule.
  await mount(
    <BarMenu
      label="Some options"
      marks={[item("pin", "Pin"), item("archive", "Archive", ArchiveIcon)]}
    />,
    async () => {
      await click(find('button[aria-label="Some options"]'))
      await until(async () => findAll('[role="menuitem"]').length === 2, "the menu open")
      assert.deepEqual(drawn(), ["Pin", "Archive"])
      assert.equal(rules(), 0)
    },
  )
})

test("every row is the app's 44px, and the group that ends things wears the destructive ink", async () => {
  await mount(
    <BarMenu
      label="Some options"
      marks={[item("pin", "Pin")]}
      danger={[item("archive", "Archive", ArchiveIcon), item("delete", "Delete", Trash2Icon)]}
    />,
    async () => {
      await click(find('button[aria-label="Some options"]'))
      await until(async () => findAll('[role="menuitem"]').length === 3, "the menu open")
      for (const id of ["pin", "archive", "delete"])
        assert.ok(row(id)?.classList.contains("min-h-11"), `${id} stands at the app's 44px floor`)
      assert.equal(row("pin")?.getAttribute("data-variant"), "default", "a mark is no ending")
      assert.equal(
        row("archive")?.getAttribute("data-variant"),
        "destructive",
        "the group's lightest row is still an ending",
      )
      assert.equal(row("delete")?.getAttribute("data-variant"), "destructive")
    },
  )
})

test("a menu whose row is still working spins its glyph and takes no press", async () => {
  await mount(
    <BarMenu label="Some options" busy danger={[item("delete", "Delete", Trash2Icon)]} />,
    async () => {
      const trigger = find('button[aria-label="Some options"]')
      assert.ok(trigger?.hasAttribute("disabled"), "a press nothing could answer yet")
      assert.equal(trigger?.getAttribute("aria-busy"), "true", "and it says it is working")
      assert.ok(trigger?.querySelector('[data-slot="spinner"]'), "the glyph is the one spinner")
      assert.deepEqual(rows(), [], "and no menu opens over a row that is still out")
    },
  )
})

test("a chat's bar trails a menu whose items read Pin, Archive, then Delete", async () => {
  await seed()
  globalThis.fetch = async () => json({})
  await mount(screen(), async () => {
    await until(async () => Boolean(find("[data-chat-settings-open]")), "the chat's bar")
    const actions = findAll('[data-slot="header-actions"] > *')
    assert.equal(actions.length, 2, "two controls in the bar's trailing corner")
    assert.ok(
      actions[0]?.getAttribute("aria-label")?.startsWith("Context"),
      "the context ring first, where it has always stood",
    )
    assert.equal(actions[1]?.getAttribute("aria-label"), "Chat options", "and the `…` after it")
    await openMenu()
    assert.deepEqual(drawn(), ["Pin", "Archive", "—", "Delete"], "the one order there is")
  })
})

test("a pinned chat's menu offers Unpin, and an archived one offers Unarchive and no Pin", async () => {
  await seed({ pinned: true, pinnedAt: 7 })
  globalThis.fetch = async () => json({})
  await mount(screen(), async () => {
    await until(async () => Boolean(find("[data-chat-settings-open]")), "the chat's bar")
    await openMenu()
    assert.deepEqual(rows(), ["Unpin", "Archive", "Delete"], "a pin offers the way off")
  })
  await seed({ archived: true })
  await mount(screen(), async () => {
    await until(async () => Boolean(find("[data-chat-settings-open]")), "the archived chat's bar")
    await openMenu()
    assert.deepEqual(
      rows(),
      ["Unarchive", "Delete"],
      "no Pin on a row no list would draw it in, and the way back is Unarchive",
    )
    assert.equal(rules(), 1, "the mark and the ending still stand apart")
  })
})

test("a chat nothing was said in is offered no Archive", async () => {
  await seed({ updatedAt: 10, changedAt: 10 })
  globalThis.fetch = async () => json({})
  await mount(screen(), async () => {
    await until(async () => Boolean(find("[data-chat-settings-open]")), "the chat's bar")
    const saved = await db.conversations.get(CHAT)
    assert.equal(saved?.updatedAt, saved?.createdAt, "the record a New chat press mints")
    await openMenu()
    assert.deepEqual(rows(), ["Pin", "Delete"], "no Archive on a chat nothing was said in")
  })
})

test("Main draws no menu", async () => {
  await seed({ id: "main-1", title: "Bot Chat", main: true, hermesSessionId: "s-main" })
  globalThis.fetch = async () => json({})
  await mount(screen("main-1"), async () => {
    await until(async () => Boolean(find("[data-slot=header-title]")), "Main's bar")
    assert.equal(
      missing('[aria-label="Chat options"]'),
      true,
      "no `…`: nothing on Main is the reader's to mark or end",
    )
  })
})

test("a session's bar offers Pin, Resolve and Archive, then Delete alone", async () => {
  await seedSession()
  globalThis.fetch = async () => json({})
  await mount(screen(), async () => {
    await until(async () => Boolean(find("[data-chat-settings-open]")), "the session's bar")
    const actions = findAll('[data-slot="header-actions"] > *')
    assert.equal(actions.length, 2, "the ring and the `…`, and nothing else")
    assert.ok(
      actions[0]?.getAttribute("aria-label")?.startsWith("Context"),
      "its context ring first, where a chat's stands",
    )
    assert.equal(actions[1]?.getAttribute("aria-label"), "Session options", "and the `…` after it")
    await openMenu("Session options")
    assert.deepEqual(
      drawn(),
      ["Pin", "Resolve", "Archive", "—", "Delete"],
      "the session's set in the one order there is",
    )
    for (const id of ["pin", "resolve", "archive", "delete"])
      assert.ok(row(id)?.classList.contains("min-h-11"), `${id} stands at the app's 44px floor`)
  })
  // A session already put away has nothing left to resolve and nothing left to archive, so its menu
  // is Unarchive over the delete — the marks group still holding one row, and still standing apart.
  await seedSession({ archived: true })
  await mount(screen(), async () => {
    await until(
      async () => Boolean(find("[data-chat-settings-open]")),
      "the archived session's bar",
    )
    await openMenu("Session options")
    assert.deepEqual(
      drawn(),
      ["Unarchive", "—", "Delete"],
      "no Resolve, no Archive and no Pin on a session that is already archived",
    )
  })
})

test("Delete in the menu asks first, and takes the chat away only when answered", async () => {
  await seed()
  globalThis.fetch = async () => json({})
  await mount(screen(), async () => {
    await until(async () => Boolean(find("[data-chat-settings-open]")), "the chat's bar")
    await openMenu()
    await click(findAll('[role="menuitem"]').find((one) => wordsOf(one) === "Delete") ?? null)
    await until(async () => Boolean(findText("[role=alertdialog]", "Delete this chat?")), "the ask")
    assert.ok(await db.conversations.get(CHAT), "a confirmation asked is not a chat deleted")
    await click(findText("[role=alertdialog] button", "Delete"))
    await until(async () => path() === "/", "the way out once it is gone")
    assert.equal(await db.conversations.get(CHAT), undefined, "and the chat with it")
  })
})
