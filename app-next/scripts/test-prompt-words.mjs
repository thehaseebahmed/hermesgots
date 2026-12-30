// The words a prompt's answer is sent and remembered by.
import assert from "node:assert/strict"
import test from "node:test"

import { APPROVAL_SAID, HOST, listed, pickedLine } from "../src/chat-next/prompt-words.ts"

test("the card's answers go to Hermes by its own names", () => {
  assert.deepEqual(HOST, { no: "deny", once: "once", chat: "session", always: "always" })
  assert.equal(APPROVAL_SAID.chat, "You allowed it for this chat")
})

test("picks read as a sentence", () => {
  assert.equal(listed(["Lint"]), "Lint")
  assert.equal(listed(["Lint", "Tests", "Build"]), "Lint, Tests and Build")
  assert.equal(pickedLine(["Yes, as a draft"]), "You picked Yes, as a draft")
  assert.equal(pickedLine([]), "You skipped this one")
})
