/**
 * A chat with no record yet (ADR 0110): the address has no id and the active bot can be called, so
 * chat-next draws its blank surface — the bot's face, an empty thread and the app's own composer.
 * Nothing is written on mount, and the first send makes the chat and hands the message to the
 * thread, which sends it as its first turn.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from "react-router"

import { SETUP_COPY } from "@/components/chat/empty-states"
import { db, saveSettings } from "@/lib/db"
import { draftKey, flushDrafts } from "@/lib/drafts"
import { ChatPage } from "@/routes/chat"

import { anySession } from "./chat-next-host.ts"
import {
  botProfile,
  click,
  composerField,
  find,
  findAll,
  json,
  missing,
  paste,
  mount,
  requests,
  seedChats,
  settle,
  type,
} from "./component-kit.tsx"

const bot = botProfile("hermes")

/** Waits on the screen as a person would: the real screen polls at its real pace, so up to 6s. */
async function until(check: () => boolean | Promise<boolean>, what: string) {
  const by = Date.now() + 6_000
  while (!(await check()) && Date.now() < by) {
    await settle()
    await act(async () => new Promise((resolve) => setTimeout(resolve, 25)))
  }
  assert.ok(await check(), what)
}

/** Where the screen is, and how it got there: a chat's first send replaces the new chat's address. */
const Nav = () => {
  const { pathname, state } = useLocation()
  const quiet = Boolean((state as { quiet?: boolean } | null)?.quiet)
  return <p data-nav>{`${useNavigationType()}:${pathname}:${quiet}`}</p>
}
const nav = () => find("[data-nav]")?.textContent ?? ""

/** A new chat is drawn here: no id in the address, and the bot's own blank pane. */
const blankScreen = (
  <MemoryRouter initialEntries={["/"]}>
    <Nav />
    <Routes>
      <Route path="/" element={<ChatPage slot="route" />} />
      <Route path="/c/:id" element={<ChatPage slot="route" />} />
    </Routes>
  </MemoryRouter>
)

test("a new chat opens on chat-next's blank surface and writes no record", async () => {
  // A new chat belongs to the bot whose list started it, so the surface draws no picker of bots over
  // its composer: the bot is the one the address was opened from (ADR 0161).
  await seedChats([], { bots: [bot] })
  anySession()
  await mount(blankScreen, async () => {
    await until(() => Boolean(find("[data-blank]")), "chat-next's blank surface")
    assert.ok(find('[data-blank] [role="img"]'), "the bot's face")
    assert.ok(composerField(), "the app's own composer")
    assert.equal(findAll('[data-slot="message"]').length, 0, "an empty thread")
    assert.equal(await db.conversations.count(), 0, "no record is written on mount")
    assert.ok(nav().startsWith("POP:/"), "and the address stays the new chat's")
  })
})

test("a draft typed on the blank surface is the app's own, so it outlives the surface", async () => {
  await seedChats([], { bots: [bot] })
  anySession()
  await mount(blankScreen, async () => {
    await until(() => Boolean(composerField()), "the composer")
    await type(composerField(), "half a thought")
    await flushDrafts()
    assert.equal(
      (await db.drafts.get(draftKey(undefined, bot.id)))?.text,
      "half a thought",
      "the bot's new-chat draft, which is what survives the address changing",
    )
  })
  // The surface is a screen the reader can leave and come back to: the words are still there.
  await mount(blankScreen, async () => {
    await until(() => composerField()?.value === "half a thought", "the draft it kept")
  })
})

test("the blank surface's first send makes the chat and the thread sends it as its first turn", async () => {
  await seedChats([], { bots: [bot] })
  const host = anySession()
  await mount(blankScreen, async () => {
    await until(() => Boolean(find("[data-blank]")), "the blank surface")
    assert.equal(await db.conversations.count(), 0, "nothing is written before the send")
    await type(composerField(), "Why is the sky blue?")
    await click(find('button[aria-label="Send"]'))
    await until(async () => (await db.conversations.count()) === 1, "the chat the send made")
    const [chat] = await db.conversations.toArray()
    await until(
      () => nav() === `REPLACE:/c/${chat.id}:true`,
      "the address replaced by the chat's own, quietly",
    )
    const session = host.hostFor(chat.hermesSessionId)
    await until(() => session.asked.runs === 1, "the thread sent the message as a turn")
    assert.deepEqual(
      session.latest.body?.input,
      [{ role: "user", content: "Why is the sky blue?" }],
      "the message the reader typed",
    )
    assert.equal(session.latest.body?.session_id, chat.hermesSessionId, "on the chat's own session")
    await until(() => requests().length > 0, "the thread's first turn drawn")
    assert.deepEqual(requests(), ["Why is the sky blue?"], "as the thread's first turn")
    // The send retired the draft the surface held, so nothing of the new chat's field is left over.
    await act(async () => void (await flushDrafts()))
    assert.equal(
      (await db.drafts.get(draftKey(undefined, bot.id)))?.text ?? "",
      "",
      "the draft the send retired",
    )
    assert.equal(composerField()?.value, "", "and the thread's composer starts empty")
  })
})

test("a new chat's first message draws its photo as the thread sends it", async () => {
  await seedChats([], { bots: [bot] })
  const host = anySession({ plugin: true, uploads: true })
  await mount(blankScreen, async () => {
    await until(() => Boolean(find("[data-blank]")), "the blank surface")
    await paste([new File([new Uint8Array(24)], "photo.png", { type: "image/png" })])
    await type(composerField(), "what is in this photo?")
    await click(find('button[aria-label="Send"]'))
    await until(
      () =>
        Boolean(find('[data-chat-next] [data-slot="message"] button[aria-label="Open photo.png"]')),
      "the photo's cell, on the message the thread drew",
    )
    const [chat] = await db.conversations.toArray()
    assert.equal(host.hostFor(chat.hermesSessionId).saved.length, 1, "from the file the host saved")
    assert.equal(
      await db.messages.count(),
      0,
      "and the surface wrote no message of its own: the thread that opens is the one that sends it",
    )
  })
})

test("a blank chat's first send makes a chat of the bot's", async () => {
  await seedChats([], { bots: [bot] })
  const host = anySession()
  await mount(blankScreen, async () => {
    await until(() => Boolean(find("[data-blank]")), "the blank surface")
    assert.equal(await db.conversations.count(), 0, "nothing is written before the send")
    await type(composerField(), "Where do I start?")
    await click(find('button[aria-label="Send"]'))
    await until(async () => (await db.conversations.count()) === 1, "the chat the send made")
    const [chat] = await db.conversations.toArray()
    await until(() => nav() === `REPLACE:/c/${chat.id}:true`, "the address replaced by the chat's")
    assert.ok(!chat.main, "a plain chat: nothing makes a Main any more (G1)")
    const session = host.hostFor(chat.hermesSessionId)
    await until(() => session.asked.runs === 1, "the chat sent the message as a turn")
    assert.deepEqual(
      session.latest.body?.input,
      [{ role: "user", content: "Where do I start?" }],
      "the message the reader typed",
    )
    assert.equal(session.latest.body?.session_id, chat.hermesSessionId, "on the chat's own session")
    await until(() => requests().length > 0, "the chat's turn drawn")
    assert.deepEqual(requests(), ["Where do I start?"], "as its first message")
  })
})

test("a keyless bot keeps the current screen and writes nothing", async () => {
  await seedChats([], { bots: [{ ...bot, baseUrl: "", apiKey: undefined }] })
  globalThis.fetch = async () => json({})
  await mount(blankScreen, async () => {
    await until(
      () => (document.body.textContent ?? "").includes(SETUP_COPY),
      "the current screen's setup copy",
    )
    assert.ok(missing("[data-blank]"), "and no blank surface")
    assert.ok(missing("[data-chat-next]"), "nothing of chat-next is drawn")
    assert.equal(await db.conversations.count(), 0, "no record for a bot that cannot be called")
  })
})

test("a bot with an address and no key keeps setup, not a dead composer", async () => {
  await seedChats([], {
    bots: [{ ...bot, baseUrl: "http://keyless.test/v1", apiKey: undefined }],
  })
  globalThis.fetch = async () => json({})
  await mount(blankScreen, async () => {
    await until(
      () => (document.body.textContent ?? "").includes(SETUP_COPY),
      "the setup copy for a bot with no key",
    )
    assert.ok(missing("[data-blank]"), "no blank surface")
    const send = find('button[aria-label="Send"]') as HTMLButtonElement | null
    assert.ok(send, "the composer is drawn")
    assert.equal(send.disabled, true, "and it cannot send without a key")
  })
})

test("a model picked on the blank surface is the one the chat is made with", async () => {
  const sonnet = { provider: "anthropic", model: "claude-sonnet-4.5" }
  // An address of its own: the model read is remembered per connection.
  const modelBot = { ...botProfile("model-pick"), modelChoice: sonnet }
  // The pill is behind its Developer switch: this case picks through it, so it turns it on.
  await seedChats([], { bots: [modelBot], settings: { composerModelPicker: true } })
  anySession()
  const appFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    if (url.pathname.endsWith("/api/model/options"))
      return json({
        provider: "anthropic",
        model: "claude-sonnet-4.5",
        providers: [
          {
            slug: "anthropic",
            name: "Anthropic",
            is_current: true,
            authenticated: true,
            models: ["claude-sonnet-4.5", "claude-opus-5"],
          },
        ],
      })
    return appFetch(input, init)
  }) as typeof fetch
  await mount(blankScreen, async () => {
    await until(() => Boolean(find('button[aria-label^="Model:"]')), "the model pill")
    await click(find('button[aria-label^="Model:"]'))
    const picked = findAll("button").find((one) =>
      (one.textContent ?? "").includes("claude-opus-5"),
    )
    assert.ok(picked, "the model list with the other model on it")
    await click(picked)
    await type(composerField(), "Pick this one")
    await click(find('button[aria-label="Send"]'))
    await until(async () => (await db.conversations.count()) === 1, "the chat the send made")
    const [chat] = await db.conversations.toArray()
    assert.deepEqual(
      chat.modelChoice,
      { provider: "anthropic", model: "claude-opus-5" },
      "the pick rides into the record the first send makes",
    )
  })
})

test("a pick held while the switch goes off is not written onto the new chat", async () => {
  // The pill is held by the surface, not the row: a switch turned off under it must stop the pick
  // reaching the chat the send makes, exactly as it already stops a send naming one.
  const modelBot = { ...botProfile("switch-off") }
  await seedChats([], { bots: [modelBot], settings: { composerModelPicker: true } })
  anySession()
  const appFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    if (url.pathname.endsWith("/api/model/options"))
      return json({
        provider: "anthropic",
        model: "claude-sonnet-4.5",
        providers: [
          {
            slug: "anthropic",
            name: "Anthropic",
            is_current: true,
            authenticated: true,
            models: ["claude-sonnet-4.5", "claude-opus-5"],
          },
        ],
      })
    return appFetch(input, init)
  }) as typeof fetch
  await mount(blankScreen, async () => {
    await until(() => Boolean(find('button[aria-label^="Model:"]')), "the model pill")
    await click(find('button[aria-label^="Model:"]'))
    const picked = findAll("button").find((one) =>
      (one.textContent ?? "").includes("claude-opus-5"),
    )
    assert.ok(picked, "the model list with the other model on it")
    await click(picked)

    await saveSettings({ composerModelPicker: false })
    await until(() => !find('button[aria-label^="Model:"]'), "the pill the switch takes away")
    await type(composerField(), "Pick this one")
    await click(find('button[aria-label="Send"]'))
    await until(async () => (await db.conversations.count()) === 1, "the chat the send made")
    const [chat] = await db.conversations.toArray()
    assert.equal(
      chat.modelChoice,
      undefined,
      "the switch's off state writes no pick onto the chat's row",
    )
  })
})
