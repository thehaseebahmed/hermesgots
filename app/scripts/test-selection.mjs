/**
 * What a selection shares (`lib/selection.ts`): a code session takes Archive, Resolve and Delete, a
 * chat and a room take Archive and Delete, and one verb the whole set does not share is out for the
 * lot — so a selection mixing a chat with a code session offers no Resolve, which is the rule the
 * feature exists for. Pure, so the unit tier runs it as a rule.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  appliesTo,
  kindOf,
  selectableOf,
  selectionNouns,
  selectionWords,
  sharedVerbs,
  VERB_LABEL,
} from "../src/lib/selection.ts"

const chat = { kind: "chat" }
const session = { kind: "session" }
const room = { kind: "room" }

test("a code session takes every verb a selection offers", () => {
  assert.deepEqual(sharedVerbs([session]), ["archive", "resolve", "delete"])
})

test("a chat and a room take Archive and Delete, and never Resolve", () => {
  assert.deepEqual(sharedVerbs([chat]), ["archive", "delete"])
  assert.deepEqual(sharedVerbs([room]), ["archive", "delete"])
})

test("a selection mixing a chat with a code session offers no Resolve", () => {
  assert.deepEqual(sharedVerbs([chat, session]), ["archive", "delete"])
  assert.deepEqual(sharedVerbs([session, chat, room]), ["archive", "delete"])
})

test("one row that cannot take a verb takes it off the whole selection", () => {
  assert.deepEqual(sharedVerbs([session, { ...session, resolved: true }]), ["archive", "delete"])
})

test("a put-away row keeps Delete alone", () => {
  assert.deepEqual(sharedVerbs([{ ...chat, archived: true }]), ["delete"])
  assert.deepEqual(sharedVerbs([{ ...session, archived: true }]), ["delete"])
})

test("an empty selection offers nothing", () => {
  assert.deepEqual(sharedVerbs([]), [])
})

test("every verb applies to a row that has nothing wrong with it", () => {
  assert.equal(appliesTo("delete", chat), true)
  assert.equal(appliesTo("archive", chat), true)
  assert.equal(appliesTo("resolve", chat), false, "a chat is never resolved")
  assert.equal(appliesTo("resolve", session), true)
})

test("a resolved session has nothing left to resolve", () => {
  assert.equal(appliesTo("resolve", { ...session, resolved: true }), false)
  assert.equal(appliesTo("archive", { ...session, resolved: true }), true)
})

test("a conversation's kind is read off its own record", () => {
  assert.equal(kindOf({}), "chat")
  assert.equal(kindOf({ projectId: "p_1" }), "session")
  assert.equal(kindOf({ room: {} }), "room")
  assert.equal(kindOf({ projectId: "p_1", room: {} }), "room", "a room's mark wins")
})

test("a conversation hands the selection what it is and whether it is put away", () => {
  assert.deepEqual(selectableOf({}), { kind: "chat", archived: false, resolved: false })
  assert.deepEqual(selectableOf({ projectId: "p_1", resolvedAt: 1 }), {
    kind: "session",
    archived: false,
    resolved: true,
  })
  assert.deepEqual(selectableOf({ archived: true, resolvedAt: 1 }), {
    kind: "chat",
    archived: true,
    resolved: false,
    // A legacy discard reads as an archive (ADR 0235).
  })
  assert.deepEqual(selectableOf({ discardedAt: 1 }), {
    kind: "chat",
    archived: true,
    resolved: false,
  })
})

test("a verb says what it does and a selection says how many it holds", () => {
  assert.deepEqual(VERB_LABEL, { archive: "Archive", resolve: "Resolve", delete: "Delete" })
  assert.equal(selectionWords(1), "1 selected")
  assert.equal(selectionWords(4), "4 selected")
})

test("a selection's kinds are said in words a question can be asked in", () => {
  assert.equal(selectionNouns([chat]), "1 chat")
  assert.equal(selectionNouns([chat, chat]), "2 chats")
  assert.equal(selectionNouns([session]), "1 session")
  assert.equal(
    selectionNouns([room, chat, session, session, session]),
    "1 room, 1 chat and 3 sessions",
  )
  assert.equal(selectionNouns([]), "")
})
