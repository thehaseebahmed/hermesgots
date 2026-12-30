/**
 * The phone's message: what Firebase is asked to carry for an Android install (G5, G8).
 *
 * A `notification` payload is drawn by Android itself, and Android's own drawing has no room for a
 * button — so the message is data-only and the app's `GotsMessagingService` draws it: the notice's
 * title and body, the badged picture, the category's channel and the same tag a newer notice of the
 * same thing replaces, and the two links an approval carries. Everything a data message carries is
 * a string, so the buttons ride as JSON.
 *
 * The registry's half is driven through its own handler, since it is the one that bounds what a
 * plugin sends: a picture and two links are forwarded, and anything that isn't one is dropped.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import { message } from "../netlify/lib/fcm.ts"
import { handleRegistry, sha256 } from "../netlify/lib/registry.ts"
import { memoryStore } from "./netlify-store.mjs"

const ONCE = "https://bot.example/api/plugins/gots/push/answer/once-1"
const DENY = "https://bot.example/api/plugins/gots/push/answer/deny-1"
const ICON = "https://hermesgots.dev/bots/nova/happy.png"

/** An approval's notice as the plugin relays it: the chat's name, the card's body, the two links. */
const approval = {
  title: "Fix the build",
  body: "Clear the build\n\nrm -rf ./build",
  bot: "nova",
  icon: ICON,
  actions: [
    { label: "Allow once", url: ONCE },
    { label: "Deny", url: DENY },
  ],
}

const NOW = Date.UTC(2026, 10, 17, 9)
const USER_ID = "u1"
/** The id `link.bot_id` mints for a bot — `sha256(hostId:profile)[:16]` — which the charm holds. */
const CHARM = "9f2c41aa0b7d5e63"
const TOKEN = "mh_push_message_test"
const HOST_ID = "3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b"
const KEY_ID = "0123456789abcdef"

/** A sender that keeps what the registry told it, so the detail it was handed is what is read. */
function sender() {
  const sent = []
  return {
    sent,
    async send(token, kind, category, sessionId, detail) {
      sent.push({ token, kind, category, sessionId, detail })
      return "ok"
    },
    async test() {
      return null
    },
  }
}

/** A store holding this site's one linked host, one bot and one registered Android install. */
async function setup() {
  const store = memoryStore()
  const tokenHash = await sha256(TOKEN)
  store.data.set(`host_credentials/${tokenHash}`, { userId: USER_ID, hostId: HOST_ID })
  store.data.set(`users/${USER_ID}/hosts/${HOST_ID}`, { tokenHash, createdAt: NOW })
  store.data.set(`users/${USER_ID}/bots/nova`, {
    hostId: HOST_ID,
    keyId: KEY_ID,
    sealed: { v: 1, epk: "ZXBr", iv: "aXY=", ct: "Y3Q=" },
    enabled: true,
    createdAt: NOW,
    updatedAt: NOW,
  })
  store.data.set(`users/${USER_ID}/devices/d1`, { token: "fcm-token-d1", updatedAt: NOW })
  return store
}

/** One `POST push` from the plugin, answering what the route said and what Firebase was handed. */
async function relay(store, body) {
  const fcm = sender()
  const url = new URL("https://x.test/api")
  url.searchParams.set("route", "push")
  const res = await handleRegistry(
    new Request(url, { method: "POST", body: JSON.stringify(body) }),
    {
      store,
      caller: { kind: "host", token: TOKEN },
      inbox: async () => ({ keyId: KEY_ID, publicKey: "-----BEGIN PUBLIC KEY-----\nnot read here\n" }),
      origins: ["https://hermesgots.dev"],
      fcm,
      now: NOW,
    },
  )
  return { status: res.status, detail: fcm.sent[0]?.detail }
}

test("the message is data-only: nothing is left for Android to draw", () => {
  const sent = message("fcm-token-d1", "approval", "chat_input", "gots-1", approval)
  assert.equal(
    "notification" in sent.message,
    false,
    "a notification payload is Android's to draw, and Android's drawing can carry no button",
  )
  assert.equal(sent.message.token, "fcm-token-d1")
  assert.deepEqual(
    sent.message.android,
    { priority: "HIGH", ttl: "600s" },
    "it is still urgent, and still lets go of stale news after ten minutes",
  )
})

test("the body a plugin sent is what the phone shows, over the table's line", () => {
  const { data } = message("t", "approval", "chat_input", "gots-1", approval).message
  assert.equal(data.title, "Fix the build", "the chat's name")
  assert.equal(data.body, approval.body, "and the card's own body under it")
  assert.equal(data.kind, "approval")
  assert.equal(data.session_id, "gots-1")
  // Firebase takes a data value as a string and nothing else: a number here is a rejected message.
  for (const [key, value] of Object.entries(data)) {
    assert.equal(typeof value, "string", `the data's ${key} is a string`)
  }
})

test("the badged picture and both links ride in the message", () => {
  const { data } = message("t", "approval", "chat_input", "gots-1", approval).message
  assert.equal(data.icon, ICON, "the bot's plain face, which Android badges itself")
  assert.equal(data.bot, "nova", "so a phone that can't fetch it falls back to the badge it ships")
  assert.deepEqual(
    JSON.parse(data.actions),
    [
      { label: "Allow once", url: ONCE },
      { label: "Deny", url: DENY },
    ],
    "both buttons, in the order the notice carries them",
  )
  assert.equal(data.channel, "chat_input", "the channel the app makes for this category")
  assert.equal(data.tag, "chat_input:gots-1", "and the tag a newer one about the same thing replaces")
  assert.equal(data.category, "chat_input")
})

test("a plugin that names no words still says the table's line", () => {
  const { data } = message("t", "run_done", "chat_run_done", "gots-2").message
  assert.equal(data.title, "Gots", "a title nothing named")
  assert.equal(data.body, "You have a new reply", "and the kind's own line")
  assert.equal(data.actions, undefined, "a finished run carries no button")
  assert.equal(data.icon, undefined, "and no picture it wasn't given")
  assert.equal(data.channel, "chat_run_done")
  // The test notification is the one kind with a channel of its own, made on the tap that sends one.
  assert.equal(message("t", "test", "test", "").message.data.channel, "test_notification")
})

test("the registry hands Firebase the notice's words, its picture and its two links", async () => {
  const { status, detail } = await relay(await setup(), {
    kind: "approval",
    category: "chat_input",
    session_id: "gots-1",
    ...approval,
  })
  assert.equal(status, 200)
  assert.deepEqual(
    detail,
    {
      title: "Fix the build",
      body: approval.body,
      bot: "nova",
      icon: ICON,
      actions: [
        { label: "Allow once", url: ONCE },
        { label: "Deny", url: DENY },
      ],
    },
    "the detail carries what a phone draws, and nothing it can't",
  )
})

test("the registry bounds a notice and drops what isn't a picture or a link", async () => {
  const { detail } = await relay(await setup(), {
    kind: "approval",
    category: "chat_input",
    session_id: "gots-1",
    title: `  ${"t".repeat(200)}  `,
    body: "b".repeat(1200),
    bot: "nova",
    icon: "javascript:alert(1)",
    actions: [
      { label: "Allow once", url: ONCE },
      { label: "Open a page", url: "file:///etc/passwd" },
      { label: "Deny", url: DENY },
      { label: "A third", url: "https://bot.example/third" },
      { label: "   ", url: "https://bot.example/blank" },
      "not an action",
    ],
  })
  assert.equal(detail.title.length, 120, "a title is cut at the length a tray shows")
  assert.equal(
    detail.body.length,
    800,
    "and a body is cut at the longest one the plugin sends — an approval's command",
  )
  assert.equal(detail.icon, undefined, "a picture is an http(s) address or it is nothing")
  assert.deepEqual(
    detail.actions,
    [
      { label: "Allow once", url: ONCE },
      { label: "Deny", url: DENY },
    ],
    "at most two, each a label and an http(s) link, in the order they were sent",
  )
})

test("the registry forwards a chat id and drops one that isn't an id", async () => {
  // An approval, which every device takes; every session kind with a chat names it alike.
  const notice = { kind: "approval", category: "chat_input", session_id: "gots-1", title: "Trip" }
  const kept = await relay(await setup(), { ...notice, chat: " 6b0f2c1e-9a4d-4c3b-8e2f-1a2b3c4d5e6f " })
  assert.equal(kept.detail.chat, "6b0f2c1e-9a4d-4c3b-8e2f-1a2b3c4d5e6f", "the chat the phone keys its entry by")
  assert.equal(
    message("t", "run_done", "chat_run_done", "gots-1", kept.detail).message.data.chat,
    "6b0f2c1e-9a4d-4c3b-8e2f-1a2b3c4d5e6f",
    "and it rides the message to the phone",
  )
  for (const chat of ["../../etc", "a b", "x".repeat(257), 42, ""]) {
    const { status, detail } = await relay(await setup(), { ...notice, chat })
    assert.equal(status, 200, "a chat that isn't an id costs the notice nothing")
    assert.equal(detail.chat, undefined, `${JSON.stringify(chat)} is no chat id`)
  }
  assert.equal(
    message("t", "run_done", "chat_run_done", "gots-1").message.data.chat,
    undefined,
    "a notice about no chat names none",
  )
})

test("the registry forwards a reply link and drops one that isn't http(s)", async () => {
  const REPLY = "https://bot.example/api/plugins/gots/push/reply/r-1"
  // The plugin decides which kinds carry one; the registry only bounds it, whatever the kind. An
  // approval is the kind the device in `setup` takes.
  const notice = { kind: "approval", category: "chat_input", session_id: "gots-1", title: "Trip" }
  const kept = await relay(await setup(), { ...notice, chat: "chat-1", reply: ` ${REPLY} ` })
  assert.equal(kept.detail.reply, REPLY, "the link the tray's Reply posts to")
  assert.equal(
    message("t", "run_done", "chat_run_done", "gots-1", kept.detail).message.data.reply,
    REPLY,
    "and it rides the message to the phone",
  )
  for (const reply of ["javascript:alert(1)", "file:///etc/passwd", "bot.example/reply", 42, ""]) {
    const { status, detail } = await relay(await setup(), { ...notice, chat: "chat-1", reply })
    assert.equal(status, 200, "a reply that isn't a link costs the notice nothing")
    assert.equal(detail.reply, undefined, `${JSON.stringify(reply)} is no link`)
  }
  assert.equal(
    message("t", "run_done", "chat_run_done", "gots-1").message.data.reply,
    undefined,
    "a notice with no reply carries none",
  )
})

test("the registry forwards read only as a boolean, with the moment it covers", async () => {
  const AT = 1_763_456_000_000
  const notice = { kind: "approval", category: "chat_input", session_id: "gots-1", title: "Trip" }
  const kept = await relay(await setup(), { ...notice, chat: "chat-1", read: true, at: AT })
  assert.equal(kept.detail.read, true, "Mark as read rides to the phone")
  assert.equal(kept.detail.at, AT, "with the host's moment of the activity it covers")
  const data = message("t", "run_done", "chat_run_done", "gots-1", kept.detail).message.data
  assert.equal(data.read, "true", "a data message carries strings")
  assert.equal(data.at, String(AT))
  for (const read of ["true", 1, "yes", {}, null]) {
    const { status, detail } = await relay(await setup(), { ...notice, chat: "chat-1", read, at: AT })
    assert.equal(status, 200, "a read that isn't a boolean costs the notice nothing")
    assert.equal(detail.read, undefined, `${JSON.stringify(read)} is no boolean`)
  }
  for (const at of ["1763456000000", -1, 0, 1.5, Number.MAX_VALUE, "x"]) {
    const { detail } = await relay(await setup(), { ...notice, chat: "chat-1", read: true, at })
    assert.equal(detail.at, undefined, `${JSON.stringify(at)} is no moment`)
  }
  const none = message("t", "run_done", "chat_run_done", "gots-1").message.data
  assert.equal(none.read, undefined, "a notice with no read carries none")
  assert.equal(none.at, undefined)
})

test("a push carries the bot and its reason", () => {
  const { data } = message("t", "approval", "chat_input", "gots-1", {
    ...approval,
    charm: CHARM,
    charmReason: "approval",
  }).message
  assert.equal(data.charm, CHARM, "the id the charm holds this bot by, which is what it draws with")
  assert.equal(data.charm_reason, "approval", "and one word for why it needs the reader")
})

test("an alert with no reason carries none", () => {
  // Every other kind is news about something that is not a bot's face on the charm.
  const { data } = message("t", "run_failed", "chat_run_failed", "gots-2", { bot: "nova" }).message
  assert.equal(data.bot, "nova", "a picture to wear, and no reason to be up")
  assert.equal(data.charm, undefined, "a notice naming no bot of the charm's names none")
  assert.equal(data.charm_reason, undefined, "and says nothing about a charm")
})

test("the registry bounds the charm's bot and its reason", async () => {
  const notice = { kind: "approval", category: "chat_input", session_id: "gots-1", title: "Trip" }
  const kept = await relay(await setup(), { ...notice, charm: ` ${CHARM} `, charm_reason: "approval" })
  assert.equal(kept.status, 200)
  assert.equal(kept.detail.charm, CHARM, "the bot id the plugin mints (`link.bot_id`)")
  assert.equal(kept.detail.charmReason, "approval", "with the word for the moment")
  const { data } = message("t", "approval", "chat_input", "gots-1", kept.detail).message
  assert.equal(data.charm, CHARM, "and both ride the message to the phone")
  assert.equal(data.charm_reason, "approval")
  for (const reason of ["question", "approval"]) {
    const { detail } = await relay(await setup(), { ...notice, charm: CHARM, charm_reason: reason })
    assert.equal(detail.charmReason, reason, `"${reason}" is a moment the charm draws`)
  }
  // A finished run asks the reader for nothing, so the charm is never told about one.
  {
    const { status, detail } = await relay(await setup(), {
      ...notice,
      charm: CHARM,
      charm_reason: "finished",
    })
    assert.equal(status, 200, "it costs the notice nothing")
    assert.equal(detail.charmReason, undefined, "a finished run names no reason")
  }
  // The shape `link.bot_id` makes and nothing else: 16 lowercase hex characters.
  for (const charm of ["9f2c41aa0b7d5e6", "9f2c41aa0b7d5e633", "9F2C41AA0B7D5E63", "xyz", "  ", 42, ""]) {
    const { status, detail } = await relay(await setup(), {
      ...notice,
      charm,
      charm_reason: "approval",
    })
    assert.equal(status, 200, "an id that isn't one costs the notice nothing")
    assert.equal(detail.charm, undefined, `${JSON.stringify(charm)} is no bot id`)
  }
  for (const charm_reason of ["waiting", "Approval", "finished", "finished run", 1, "", null]) {
    const { status, detail } = await relay(await setup(), { ...notice, charm: CHARM, charm_reason })
    assert.equal(status, 200, "a reason that isn't a moment costs the notice nothing")
    assert.equal(detail.charmReason, undefined, `${JSON.stringify(charm_reason)} is no reason`)
  }
  const absent = await relay(await setup(), notice)
  assert.equal(absent.detail.charm, undefined, "a notice about no charm moment names neither field")
  assert.equal(absent.detail.charmReason, undefined)
})

test("the dev mock answers a tray's button the way the plugin does", () => {
  // AGENTS.md requires the mock to serve what the app calls, and this one route no browser flow can
  // reach: nothing in the mock sends a push, so a press is driven from the source it serves. The
  // words are held to the plugin's own, since a reader shown a different sentence than the host says
  // would be reading a screen this app never shows.
  const mock = readFileSync(new URL("./mock-hermes.mjs", import.meta.url), "utf8")
  const plugin = readFileSync(new URL("../../plugin/__init__.py", import.meta.url), "utf8")
  assert.ok(
    mock.includes(String.raw`/^\/api\/plugins\/gots\/push\/answer\/([^/]+)$/`),
    "the mock matches the link an approval's button posts to, and nothing else",
  )
  for (const said of [
    "That button isn't one this bot sent.",
    "That button has already been answered.",
  ]) {
    assert.ok(plugin.includes(said), `the plugin answers a press with "${said}"`)
    assert.ok(mock.includes(said), `and the mock answers it the same way, not in words of its own`)
  }
  assert.match(
    mock,
    /object: "gots\.push\.answer",\s*\n\s*answered: true,\s*\n\s*choice: held\.choice/,
    "a press that settles answers as the plugin's route does: the choice the row held",
  )
  assert.match(
    mock,
    /const resolve = pendingApprovals\.get\(held\.runId\)/,
    "and it settles the run that minted the token, as `answers.answer_run` settles one through Hermes's queue",
  )
})

test("the dev mock answers a reply the way the plugin does", () => {
  // As with a button, nothing in the mock sends a push, so the route is held to the source it
  // serves: the link it matches, the plugin's own words, and a reply queued as the user sending again.
  const mock = readFileSync(new URL("./mock-hermes.mjs", import.meta.url), "utf8")
  const plugin = readFileSync(new URL("../../plugin/__init__.py", import.meta.url), "utf8")
  assert.ok(
    mock.includes(String.raw`/^\/api\/plugins\/gots\/push\/reply\/([^/]+)$/`),
    "the mock matches the link the tray's Reply posts to",
  )
  for (const said of [
    "A reply needs some words.",
    "That reply isn't one this bot sent.",
    "That reply has already been sent.",
  ]) {
    assert.ok(plugin.includes(said), `the plugin answers a reply with "${said}"`)
    assert.ok(mock.includes(said), `and the mock answers it the same way`)
  }
  assert.match(
    mock,
    /object: "gots\.push\.reply",\s*\n\s*queued: true/,
    "a reply answers as the plugin's route does",
  )
  assert.match(
    mock,
    /queue\.resumedAt = Date\.now\(\)\s*\n\s*queue\.items\.push\(reply\)/,
    "and it is the user sending again, so a paused queue goes",
  )
})
