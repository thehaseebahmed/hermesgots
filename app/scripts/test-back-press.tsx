/**
 * Android's back press, as the screen on show answers it: the rules a screen registers, and the
 * order they are asked in — the frontmost pop-up first, then the screen, then the app's own exit.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useEffect } from "react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router"

import { AppShell } from "@/components/app-shell"
import { useOpenDrawer } from "@/components/drawer-context"
import { db } from "@/lib/db"
import { useNav } from "@/lib/nav"
import { answerBackPress, pressBack, setBackGuard } from "@/lib/native"
import { NewStartScreen } from "@/components/new-start-screen"
import { ChatPage } from "@/routes/chat"
import { SettingsPage } from "@/routes/settings"

import {
  Path,
  absent,
  atDepth,
  atWidth,
  botProfile,
  click,
  find,
  findAll,
  findText,
  GENERAL,
  json,
  mediaHost,
  mount,
  path,
  seedChat,
  seedSettings,
  until,
} from "./component-kit.tsx"

/** The state the address on screen carries, as the chat's way back and the guard both read it. */
const State = () => <p data-state>{JSON.stringify(useLocation().state ?? null)}</p>

/** The address on screen, for a press whose whole point is where it lands. */
const Where = () => <p data-where>{useLocation().pathname}</p>

function Stepping() {
  const { back } = useNav()
  useEffect(() => setBackGuard(back()), [back])
  return null
}

test("a screen a list pushed steps up to the list behind it", async () => {
  const history = atDepth(1)
  try {
    await mount(
      <MemoryRouter initialEntries={["/canvas/c1"]}>
        <Stepping />
      </MemoryRouter>,
      async () => {
        assert.equal(pressBack(), "screen", "the screen takes the press")
        assert.deepEqual(history.backs, [1], "and steps back to what opened it")
      },
    )
  } finally {
    history.restore()
  }
})

test("a screen at the app's first entry has no step to take", async () => {
  const history = atDepth(0)
  try {
    await mount(
      <MemoryRouter initialEntries={["/canvas/c1"]}>
        <Stepping />
      </MemoryRouter>,
      async () => {
        assert.equal(pressBack(), "app", "the press is the app's to answer")
        assert.deepEqual(history.backs, [], "nothing goes up")
      },
    )
  } finally {
    history.restore()
  }
})

test(
  "a Settings screen a chat opened steps back to the chat",
  atWidth(390, async () => {
    await seedSettings()
    await db.profiles.clear()
    await db.profiles.put(botProfile("settings"))
    mediaHost({ features: ["general_page"], general: GENERAL })
    const history = atDepth(1)
    try {
      await mount(
        <MemoryRouter initialEntries={["/settings"]}>
          <Routes>
            <Route path="/settings/:section?/:botId?/:tab?/:sub?" element={<SettingsPage />} />
          </Routes>
        </MemoryRouter>,
        async () => {
          await until(
            () => Boolean(document.querySelector('a[href="/settings/appearance"]')),
            "the menu",
          )
          assert.equal(pressBack(), "screen", "the menu takes the press")
          assert.deepEqual(history.backs, [1], "and steps back to the chat behind it")
        },
      )
    } finally {
      history.restore()
    }
  }),
)

test(
  "a bot's settings answers the press on a laptop, where its list takes the menu's pane",
  atWidth(1024, async () => {
    await seedSettings()
    await db.profiles.clear()
    await db.profiles.put(botProfile("settings"))
    mediaHost({ features: ["general_page", "afk_picks"], general: GENERAL })
    const history = atDepth(1)
    try {
      await mount(
        <MemoryRouter initialEntries={["/settings/bots/bot-1/coding"]}>
          <Routes>
            <Route path="/settings/:section?/:botId?/:tab?/:sub?" element={<SettingsPage />} />
          </Routes>
        </MemoryRouter>,
        async () => {
          await until(() => Boolean(document.querySelector('[aria-label="Back"]')), "the page")
          assert.ok(
            document.querySelector("[data-bot-coding]"),
            "the page the list opened, not the list with the segment dropped",
          )
          assert.equal(pressBack(), "screen", "the screen takes the press")
          assert.deepEqual(history.backs, [1], "and steps back to the screen behind it")
        },
      )
    } finally {
      history.restore()
    }
  }),
)

test("an open pop-up takes the press before any screen", async () => {
  const popup = document.createElement("div")
  popup.setAttribute("role", "dialog")
  popup.setAttribute("data-open", "")
  document.body.append(popup)
  try {
    assert.equal(pressBack(), "popup", "the pop-up is closed first")
  } finally {
    popup.remove()
  }
})

function disarm() {
  for (let press = 0; press < 2; press += 1) if (answerBackPress() === "leave") return
}

test("an armed press leaves with a sheet open", async () => {
  assert.equal(answerBackPress(), "armed", "the first press arms the exit")
  const sheet = document.createElement("div")
  sheet.setAttribute("role", "dialog")
  sheet.setAttribute("data-open", "")
  let escaped = 0
  sheet.addEventListener("keydown", () => void (escaped += 1))
  document.body.append(sheet)
  try {
    assert.equal(answerBackPress(), "leave", "the press the toast promised leaves anyway")
    assert.equal(escaped, 0, "and the sheet standing in front is never the press's to close")
    assert.equal(document.body.contains(sheet), true, "so it is still standing after it")
  } finally {
    sheet.remove()
    disarm()
  }
})

test("a change of address clears the arm", async () => {
  const before = window.location.pathname
  try {
    assert.equal(answerBackPress(), "armed", "the press arms the exit at this address")
    window.history.pushState({}, "", "/c/somewhere-else")
    assert.equal(
      answerBackPress(),
      "armed",
      "a press at another address arms afresh rather than leaving",
    )
    assert.equal(answerBackPress(), "leave", "and the arm it made is the one that leaves")
  } finally {
    window.history.replaceState(window.history.state, "", before)
    disarm()
  }
})

test("a press at another entry of the same address is not the armed press", async () => {
  const href = window.location.href
  try {
    assert.equal(answerBackPress(), "armed", "the press arms the exit at this entry")
    // The same address one entry deeper: a round trip back to it is a different place, so the press
    // there is not the one the toast promised to answer.
    window.history.pushState({ idx: 1 }, "", href)
    assert.equal(
      answerBackPress(),
      "armed",
      "a press at another entry of that address arms afresh rather than leaving",
    )
  } finally {
    disarm()
    window.history.replaceState({}, "", href)
  }
})

/**
 * The bot every list case seeds: its chats are what a conversation is opened above, so its address is
 * the entry the guard steps onto and the one the app's press is answered on.
 */
const BOT = "bot-1"

const DRAWER_DIALOG = '[role="dialog"][data-open] [data-slot="sheet-title"]'

/** A screen's own way into the drawer, which is the only press that opens it now (ADR 0260). */
function MenuDoor() {
  const openDrawer = useOpenDrawer()
  return (
    <button type="button" data-menu-door onClick={openDrawer}>
      Open conversations
    </button>
  )
}

/** The app's shell at an address: the tree, and a place the press can come back from. */
const shellAt = (address: string) => (
  <MemoryRouter initialEntries={[address]}>
    <Path />
    <Routes>
      <Route element={<AppShell />}>
        <Route
          index
          element={
            <>
              <p data-home />
              <MenuDoor />
            </>
          }
        />
        <Route path="settings" element={<p data-settings />} />
      </Route>
    </Routes>
  </MemoryRouter>
)

test(
  "a press at a screen returns Home, and the press at Home arms the exit with no menu",
  atWidth(390, async () => {
    await seedSettings()
    const history = atDepth(0)
    try {
      await mount(shellAt("/settings"), async () => {
        await until(async () => Boolean(find("[data-settings]")), "the screen")
        assert.equal(answerBackPress(), "home", "the press goes Home rather than leaving the app")
        await until(async () => path() === "/", "the tree in the screen's place")
        assert.ok(find("[data-home]"), "the tree, drawn")
        absent(DRAWER_DIALOG, "with no menu opened by the press")
        // The drawer is a screen's own control now: it opens from that press, and the press that
        // meets it closes it rather than returning anywhere.
        await click(find("[data-menu-door]"))
        await until(async () => find(DRAWER_DIALOG) !== null, "the drawer over the tree")
        assert.equal(answerBackPress(), "popup", "the press closes the drawer it meets")
        await until(async () => find(DRAWER_DIALOG) === null, "the drawer shut")
        assert.equal(path(), "/", "with the tree still the address")
        assert.equal(answerBackPress(), "armed", "and the press at the tree arms the exit")
        absent(DRAWER_DIALOG, "with no menu offered for it either")
        assert.equal(answerBackPress(), "leave", "the press the toast promised leaves")
      })
    } finally {
      disarm()
      history.restore()
    }
  }),
)

const chatAt = (id: string) => (
  <MemoryRouter initialEntries={[`/c/${id}`]}>
    <Path />
    <State />
    <Routes>
      <Route path="c/:id" element={<ChatPage slot="route" />} />
      {/* A chat's way back is the app's one Chat list. */}
      <Route path="chat" element={<p data-chat-list />} />
    </Routes>
  </MemoryRouter>
)

/** One chat of a bot this device holds, drawn by the screen every bot's chat opens on. */
async function seedChatOfBot(id = "back-chat") {
  const profile = botProfile("back-list", { id: BOT, name: "Mainly" })
  await seedChat({
    id,
    profile,
    settings: { developer: true, activeProfileId: profile.id },
    messages: [
      {
        id: "back-chat-1",
        conversationId: "back-chat",
        role: "user",
        content: "The first thing said",
        status: "done",
        createdAt: 2,
      },
    ],
  })
  globalThis.fetch = async () => json({})
}

test(
  "a phone's chat leads with its way back, and no drawer stands beside it",
  atWidth(390, async () => {
    await seedChatOfBot()
    const history = atDepth(0)
    try {
      await mount(chatAt("back-chat"), async () => {
        await until(
          async () => Boolean(document.querySelector('[data-slot="header-title"]')),
          "the chat",
        )
        assert.equal(
          findAll('[data-slot="header-leading"] button[aria-label="Back to Chat"]').length,
          1,
          "the bar leads with the way back to the Chat list",
        )
        assert.equal(
          findAll('[data-slot="header-leading"] button[aria-label="Open conversations"]').length,
          0,
          "and the drawer stands nowhere on a bar that leads back",
        )
        assert.equal(
          findAll('[data-slot="header-actions"] button[aria-label="Back to Chat"]').length,
          0,
          "the corner is the actions' alone",
        )
      })
    } finally {
      history.restore()
    }
  }),
)

test(
  "a chat steps onto the Chat list, rather than leaving the app",
  atWidth(390, async () => {
    await seedChatOfBot()
    const history = atDepth(0)
    try {
      await mount(chatAt("back-chat"), async () => {
        await until(
          async () => Boolean(document.querySelector('[data-slot="header-title"]')),
          "the chat",
        )
        assert.equal(
          pressBack(),
          "screen",
          "the screen takes the press rather than the app leaving",
        )
        assert.deepEqual(history.backs, [], "with no step to take: the list takes the chat's entry")
        await until(async () => path() === "/chat", "the Chat list in the chat's place")
        assert.ok(find("[data-chat-list]"), "the list the conversation stands one rung above")
      })
    } finally {
      history.restore()
    }
  }),
)

test(
  "the browser's back closes the drawer, and the tree is still the address",
  atWidth(390, async () => {
    await seedSettings()
    const before = window.history.state
    try {
      await mount(shellAt("/"), async () => {
        await until(async () => Boolean(find("[data-menu-door]")), "the tree")
        await click(find("[data-menu-door]"))
        await until(async () => find(DRAWER_DIALOG) !== null, "the drawer")
        assert.equal(
          (window.history.state as { gotsDrawer?: boolean } | null)?.gotsDrawer,
          true,
          "the drawer took an entry of its own",
        )
        window.history.back()
        await until(async () => find(DRAWER_DIALOG) === null, "the drawer shut by the back")
        assert.equal(path(), "/", "with the tree still the address")
        assert.equal(
          (window.history.state as { gotsDrawer?: boolean } | null)?.gotsDrawer,
          undefined,
          "and the entry gone with it",
        )
      })
    } finally {
      window.history.replaceState(before, "")
    }
  }),
)

test(
  "the drawer's own way out steps off the entry it took",
  atWidth(390, async () => {
    await seedSettings()
    const before = window.history.state
    try {
      await mount(shellAt("/"), async () => {
        await until(async () => Boolean(find("[data-menu-door]")), "the tree")
        await click(find("[data-menu-door]"))
        await until(async () => find(DRAWER_DIALOG) !== null, "the drawer")
        assert.equal(answerBackPress(), "popup", "the press closes the drawer it meets")
        await until(async () => find(DRAWER_DIALOG) === null, "the drawer shut")
        await until(
          async () =>
            (window.history.state as { gotsDrawer?: boolean } | null)?.gotsDrawer === undefined,
          "the entry the drawer took, gone",
        )
        assert.equal(path(), "/", "and the tree still the address")
      })
    } finally {
      disarm()
      window.history.replaceState(before, "")
    }
  }),
)

test(
  "a start opened from Code answers the press with Code's list, never the app's leave",
  async () => {
    await seedSettings()
    await db.profiles.clear()
    await db.profiles.put(botProfile("code-start"))
    const history = atDepth(0)
    try {
      await mount(
        <MemoryRouter initialEntries={[{ pathname: "/new", state: { from: "/code" } }]}>
          <Where />
          <Routes>
            <Route path="/new" element={<NewStartScreen slot="route" />} />
            <Route path="/code" element={<Where />} />
          </Routes>
        </MemoryRouter>,
        async () => {
          await until(() => Boolean(find("[data-new-start]")), "the screen")
          assert.equal(pressBack(), "screen", "the screen takes the press, so the app does not leave")
          await until(
            () => Boolean(findText("[data-where]", "/code")),
            "Code's list",
          )
        },
      )
    } finally {
      history.restore()
    }
  },
)

test(
  "a start opened from Chat answers the press with the Chat list, never the app's leave",
  async () => {
    await seedSettings()
    await db.profiles.clear()
    await db.profiles.put(botProfile("chat-start"))
    const history = atDepth(0)
    try {
      await mount(
        <MemoryRouter initialEntries={[{ pathname: "/new", state: { from: "/chat" } }]}>
          <Where />
          <Routes>
            <Route path="/new" element={<NewStartScreen slot="route" />} />
            <Route path="/chat" element={<Where />} />
          </Routes>
        </MemoryRouter>,
        async () => {
          await until(() => Boolean(find("[data-new-start]")), "the screen")
          assert.equal(pressBack(), "screen", "the screen takes the press, so the app does not leave")
          await until(() => Boolean(findText("[data-where]", "/chat")), "the Chat list")
        },
      )
    } finally {
      history.restore()
    }
  },
)
