/**
 * The rule behind Developer Settings' **Hide Chat, Projects and Code** switch: the three list
 * screens' addresses, whether a device hides them, and where a visit to one lands. Read here as the
 * rule alone — no database, no DOM, no host — because what a screen asks is the rule's answer and not
 * its conditions.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  CHATS_PATH,
  CODE_PATH,
  HOME_PATH,
  hidesListScreens,
  isListScreen,
  landingOf,
  NEW_CHAT_PATH,
  NEW_ROOM_PATH,
  PROJECTS_PATH,
} from "../src/lib/list-screens.ts"

test("the three list screens answer at the addresses the app already links to", () => {
  // A stored pill, a sidebar row and a chat's way back all name these strings, so a move has to be a
  // failure here rather than every kept pill silently left behind.
  assert.equal(CHATS_PATH, "/chat", "Chat's list")
  assert.equal(PROJECTS_PATH, "/projects", "Projects' list")
  assert.equal(CODE_PATH, "/code", "Code's list")
  assert.equal(HOME_PATH, "/", "and Home, where a hidden one lands")
})

test("the two start screens answer at the addresses the app already links to", () => {
  assert.equal(NEW_CHAT_PATH, "/new", "New chat")
  assert.equal(NEW_ROOM_PATH, "/new-room", "New room")
})

test("the switch is on until a device turns it off", () => {
  // The default is the smaller app: a device that never wrote the field — a fresh install, a row
  // from before the switch — hides the three lists, and only an explicit false draws them.
  assert.equal(hidesListScreens(undefined), true, "no settings read at all")
  assert.equal(hidesListScreens(null), true, "no row at all")
  assert.equal(hidesListScreens({}), true, "a row that never wrote it")
  assert.equal(hidesListScreens({ hideListScreens: true }), true, "a device that turned it on")
  assert.equal(hidesListScreens({ hideListScreens: false }), false, "a device that turned it off")
})

test("a list screen is one of the three addresses, exactly", () => {
  for (const path of [CHATS_PATH, PROJECTS_PATH, CODE_PATH])
    assert.equal(isListScreen(path), true, `${path} is a list screen`)
  for (const path of ["/projects/bot-1/p1", "/c/chat-1", "/code/new", "/", "/chats", undefined])
    assert.equal(isListScreen(path), false, `${String(path)} is a screen of its own, not a list's`)
})

test("a visit to a hidden list screen lands Home, and every other screen is untouched", () => {
  for (const path of [CHATS_PATH, PROJECTS_PATH, CODE_PATH])
    assert.equal(landingOf(path, true), HOME_PATH, `${path} lands Home while hidden`)
  assert.equal(landingOf("/projects/bot-1/p1", true), "/projects/bot-1/p1", "a project's screen stays")
  assert.equal(landingOf("/c/chat-1", true), "/c/chat-1", "a chat stays")
  assert.equal(landingOf(CHATS_PATH, false), CHATS_PATH, "and Chat answers while the switch is off")
  assert.equal(landingOf(CHATS_PATH, undefined), CHATS_PATH, "as it does before the device answers")
  assert.equal(landingOf(undefined, true), undefined, "nothing to name still names nothing")
})
