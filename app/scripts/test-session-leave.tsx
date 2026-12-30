/**
 * A project session before it is sent in, on chat-next (ADR 0110) and on the current screen alike:
 * the bot and the repos it will work in said in its place, a way back to Code, and a session left
 * with nothing sent in not kept — deleted, or kept as a draft when something was typed.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { db } from "@/lib/db"
import { draftKey, saveDraft } from "@/lib/drafts"
import { ChatPage } from "@/routes/chat"
import { fakeHost } from "./chat-next-host.ts"
import {
  botProfile,
  click,
  find,
  laptop,
  missing,
  mount,
  Path,
  path,
  seedChats,
  settle,
} from "./component-kit.tsx"

async function until(check: () => boolean, what: string) {
  const by = Date.now() + 6_000
  while (!check() && Date.now() < by) {
    await settle()
    await act(async () => new Promise((resolve) => setTimeout(resolve, 25)))
  }
  assert.ok(check(), what)
}

const screen = (id: string) => (
  <MemoryRouter initialEntries={[`/c/${id}`]}>
    <Path />
    <Routes>
      <Route path="/c/:id" element={<ChatPage slot="route" />} />
      <Route path="/code" element={<p data-code>Code</p>} />
    </Routes>
  </MemoryRouter>
)

/** A session of a project on chat-next; `sent` says whether anything was sent in it, and `next`
 * whether its bot can be called — a keyless bot is the one way the current screen still draws one. */
async function seedSession(
  name: string,
  { sent = false, next = true }: { sent?: boolean; next?: boolean } = {},
) {
  const bot = botProfile(name, {
    baseUrl: `http://${name}.test/v1`,
    ...(next ? {} : { apiKey: "" }),
  })
  const id = `${name}-s1`
  await seedChats([{ id, title: "Draft session", at: 5 }], { bots: [bot] })
  await db.conversations.update(id, {
    projectId: "p1",
    worktree: {
      branch: "hermes/x",
      repos: [{ name: "me/repo", branch: "main" }],
      instructions: "",
    },
    ...(sent ? { updatedAt: 9 } : {}),
  })
  await db.drafts.clear()
  fakeHost(`gots-${id}`, { plugin: true })
  return id
}

const backToCode = () => find('[aria-label="Back to Code"]')

/** Both screens treat a project session the same, so each test runs on both: a callable bot opens
 * chat-next, and a keyless one is the only bot the current screen still draws it for. */
const screens = [
  ["chat-next", true],
  ["the current screen", false],
] as const

for (const [which, next] of screens) {
  test(`a session not started says its repos in its place, with no title on ${which}`, async () => {
    const id = await seedSession(`session-blank-${which}`, { next })
    await mount(screen(id), async () => {
      await until(
        () => Boolean(find("[data-chat-next]")) === next,
        next ? "on chat-next" : "on the current screen",
      )
      await until(
        () => /me\/repo/.test(find('[data-slot="chat-pane"]')?.textContent ?? ""),
        "the repos it will work in",
      )
      assert.equal(find('[data-slot="header-title"]')?.textContent?.trim() ?? "", "")
      assert.ok(backToCode(), "and a way back to Code")
    })
  })

  test(`leaving a session nothing was sent in deletes it on ${which}`, async () => {
    const id = await seedSession(`session-delete-${which}`, { next })
    await mount(screen(id), async () => {
      await until(() => Boolean(backToCode()), "the way back is drawn")
      await click(backToCode())
      await until(() => Boolean(find("[data-code]")), "back at Code")
      assert.equal(await db.conversations.get(id), undefined)
    })
  })

  test(`leaving it with something typed asks, and Save draft keeps it on ${which}`, async () => {
    const id = await seedSession(`session-draft-${which}`, { next })
    await mount(screen(id), async () => {
      await until(() => Boolean(backToCode()), "the way back is drawn")
      saveDraft(draftKey(id), "Fix the build")
      await click(backToCode())
      await until(() => /Save your draft\?/.test(document.body.textContent ?? ""), "it asks")
      assert.ok(await db.conversations.get(id), "and nothing is deleted while it does")
      const save = [...document.querySelectorAll("button")].find(
        (b) => b.textContent === "Save draft",
      )
      await click(save)
      await until(() => Boolean(find("[data-code]")), "back at Code")
      const kept = await db.conversations.get(id)
      assert.ok(kept?.draftAt, "kept as a draft")
      assert.equal(kept?.draftText, "Fix the build", "with the text written down beside the mark")
    })
  })

  test(`a saved draft whose text was cleared keeps its session and drops the text on ${which}`, async () => {
    const id = await seedSession(`session-cleared-${which}`, { next })
    await db.conversations.update(id, { draftAt: 4, draftText: "Fix the build" })
    await mount(screen(id), async () => {
      await until(() => Boolean(backToCode()), "the way back is drawn")
      await click(backToCode())
      await until(() => Boolean(find("[data-code]")), "back at Code")
      const kept = await db.conversations.get(id)
      assert.ok(kept?.draftAt, "the session is still the user's draft")
      assert.equal(kept?.draftText, undefined, "and no text is left for another device to adopt")
    })
  })

  test(`a session already sent in leads back to Code and is kept on ${which}`, async () => {
    const id = await seedSession(`session-sent-${which}`, { sent: true, next })
    await mount(screen(id), async () => {
      await until(() => Boolean(backToCode()), "the way back is drawn")
      await click(backToCode())
      await until(() => path() === "/code" || Boolean(find("[data-code]")), "back at Code")
      assert.ok(await db.conversations.get(id), "kept")
    })
  })
}

/**
 * Developer's **Hide Chat, Projects and Code**: a session's way out is the tree, and the draft
 * dialog's own answers take it — not the `/code` address the route would only bounce Home.
 */
const withHome = (id: string) => (
  <MemoryRouter initialEntries={[`/c/${id}`]}>
    <Path />
    <Routes>
      <Route path="/c/:id" element={<ChatPage slot="route" />} />
      <Route path="/code" element={<p data-code>Code</p>} />
      <Route path="/" element={<p data-home>Home</p>} />
    </Routes>
  </MemoryRouter>
)

/**
 * A session the Projects list's project opened stands in the pane beside that list, so its bar offers
 * no way back to Code: the control would leave the list the reader came from, and in a session nothing
 * was sent in it would drop the session with it. Code's own list and Home's tree are the same shape
 * (ADR 0236).
 */
test(
  "a session the Projects list opened has no way back to Code, the list standing beside it",
  laptop(async () => {
    const id = await seedSession("session-projects-lane")
    await mount(
      <MemoryRouter initialEntries={[{ pathname: `/c/${id}`, state: { projects: true } }]}>
        <Path />
        <Routes>
          <Route path="/c/:id" element={<ChatPage slot="route" />} />
          <Route path="/code" element={<p data-code>Code</p>} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(() => Boolean(find('[data-slot="chat-pane"]')), "the session's own pane")
        assert.equal(
          missing('[aria-label="Back to Code"]'),
          true,
          "no way back to Code is drawn",
        )
      },
    )
  }),
)

test("a session's draft dialog lands Home while Code is hidden", async () => {
  const hidden = async () => {
    const stored = await db.settings.get("settings")
    await db.settings.put({ ...stored!, hideListScreens: true })
  }
  const answer = (label: string) =>
    [...document.querySelectorAll("button")].find((b) => b.textContent === label)

  // Delete, then Save draft: each answer leaves the screen, and each leaves it for the tree.
  for (const label of ["Delete", "Save draft"]) {
    const id = await seedSession(`session-hidden-${label.replace(" ", "-")}`, { next: true })
    await hidden()
    await mount(withHome(id), async () => {
      await until(() => Boolean(find('[aria-label="Back to Home"]')), "the way back is the tree")
      saveDraft(draftKey(id), "Fix the build")
      await click(find('[aria-label="Back to Home"]'))
      await until(() => /Save your draft\?/.test(document.body.textContent ?? ""), "it asks")
      await click(answer(label))
      await until(() => Boolean(find("[data-home]")), "Home")
      assert.equal(path(), "/", `${label} lands the tree, never the hidden Code list`)
    })
  }
})
