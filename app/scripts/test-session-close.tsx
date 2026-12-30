/**
 * Delete and Archive end a session at the tap: the row moves while the host is still closing it, and
 * the close's report is told when it ends (ADR 0080). Both are its bar's `…` (ADR 0196, G7), and the
 * question travels with the item. An archive is Hermes's own flag as well (ADR 0159, ADR 0235), so
 * the same press asks the host for it, and the same menu brings an archived session back.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { ChatPage } from "@/routes/chat"
import { db, type Conversation } from "@/lib/db"
import {
  botProfile,
  click,
  find,
  findAll,
  findText,
  json,
  mount,
  Path,
  path,
  seedSettings,
  settle,
  until,
  wordsOf,
} from "./component-kit.tsx"

// The key the connection gives it: a bot with no server to call asks the host nothing at all.
const bot = botProfile("session-close", { id: "bot-close", name: "Closer" })
const CHAT = "c-close"
const SESSION = "s-close"

const conversation = (overrides: Partial<Conversation> = {}): Conversation =>
  ({
    id: CHAT,
    profileId: bot.id,
    projectId: "p-1",
    title: "A session",
    hermesSessionId: SESSION,
    worktree: {
      branch: "gots/close",
      repos: [{ name: "acme/app", branch: "gots/close" }],
      instructions: "",
    },
    createdAt: 10,
    updatedAt: 11,
    changedAt: 10,
    prs: [],
    ...overrides,
  }) as Conversation

async function seed(overrides: Partial<Conversation> = {}) {
  // A case is a device of its own: the marks a report is told against live here, not on the host.
  localStorage.clear()
  await seedSettings({ developer: true, activeProfileId: bot.id })
  await db.profiles.clear()
  await db.profiles.put(bot)
  await db.messages.clear()
  await db.conversations.clear()
  await db.conversations.put(conversation(overrides))
}

const screen = (
  <MemoryRouter initialEntries={[`/c/${CHAT}`]}>
    <Routes>
      <Route
        path="/c/:id"
        element={
          <>
            <ChatPage slot="route" />
            <Path />
          </>
        }
      />
      <Route path="/code" element={<Path />} />
    </Routes>
  </MemoryRouter>
)

/**
 * The host's answers: its feature list, the archive writes it took, and the close held until the
 * test says so — the ask outliving the dialog.
 */
function host() {
  let release!: (response: Response) => void
  const held = new Promise<Response>((resolve) => (release = resolve))
  const archived: unknown[] = []
  const closes: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/info"))
      return json({
        name: "gots",
        version: "0.103.0",
        features: ["closes", "session_archive"],
      })
    if (url.includes("/archived") && init?.method === "POST") {
      const body = init.body ? JSON.parse(String(init.body)) : {}
      archived.push(body)
      return json({ object: "gots.chat.archived", archived: body.archived === true, host: true })
    }
    if (url.endsWith(`/sessions/${SESSION}/closes`) && init?.method === "POST") {
      closes.push(SESSION)
      return held
    }
    return json({})
  }) as typeof fetch
  return { release, archived, closes }
}

/** The bar's `…`, opened, with the items it offers read by their words. */
async function openMenu() {
  await until(async () => Boolean(find("[data-chat-settings-open]")), "the session's bar")
  // The menu is the bar's, beside the ring: the session's sheet draws no action any more.
  await click(find('button[aria-label="Session options"]'))
  await until(async () => findAll('[role="menuitem"]').length > 0, "the session's menu")
}

/** The `…` item whose word is `label`, clicked. */
async function pick(label: string) {
  await click(findAll('[role="menuitem"]').find((one) => wordsOf(one) === label) ?? null)
}

test("a slow host leaves the archived row where it was, and the archive reached it", async () => {
  await seed()
  const host1 = host()
  await mount(screen, async () => {
    await openMenu()
    await pick("Archive")
    await until(
      async () => Boolean(findText('[role="alertdialog"]', "Archive this session?")),
      "the ask",
    )
    await click(findText('[role="alertdialog"] button', "Archive"))
    await until(
      async () => Boolean((await db.conversations.get(CHAT))?.archived),
      "the session archived",
    )
    await until(async () => host1.archived.length > 0, "the host asked to archive it")
    await until(async () => host1.closes.length > 0, "the close asked beside it")
    await settle()
    assert.equal(path(), `/c/${CHAT}`, "a slow host does not take the row away")
    assert.deepEqual(host1.archived, [{ archived: true }], "Hermes archives the session too")
    assert.deepEqual(host1.closes, [SESSION], "and the session's work is still closed behind it")
  })
})

test("unarchive clears the mark, and tells the host to bring the session back", async () => {
  await seed({ archived: true })
  const host1 = host()
  await mount(screen, async () => {
    await openMenu()
    assert.equal(
      findAll('[role="menuitem"]').some((one) => wordsOf(one) === "Resolve"),
      false,
      "a put-away session has nothing left to resolve",
    )
    await pick("Unarchive")
    await until(
      async () => (await db.conversations.get(CHAT))?.archived === undefined,
      "the session unarchived",
    )
    await until(async () => host1.archived.length > 0, "the host asked to unarchive it")
    await settle()
    assert.deepEqual(host1.archived, [{ archived: false }], "and the host unarchives it too")
  })
})

test("a row a device discarded before the rename comes back the same way", async () => {
  await seed({ discardedAt: 7 })
  const host1 = host()
  await mount(screen, async () => {
    await openMenu()
    await pick("Unarchive")
    await until(
      async () => (await db.conversations.get(CHAT))?.discardedAt === undefined,
      "the old mark cleared",
    )
    await until(async () => host1.archived.length > 0, "the host asked to unarchive it")
    await settle()
    assert.deepEqual(host1.archived, [{ archived: false }])
  })
})
