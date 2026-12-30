/**
 * A session's address, as both of its callers need it: a push that names only a session
 * (`push-kinds.ts`) and a card that names the session its tap made (`routes/charm.tsx`). The id is
 * encoded, and the session route decodes it, so a tap and a card open the same chat.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { pushedSession } from "../src/lib/push-kinds.ts"
import { sessionPath } from "../src/lib/session-path.ts"

test("a session's address is its id, encoded as one segment", () => {
  assert.equal(sessionPath("hermes-1"), "/s/hermes-1")
  assert.equal(sessionPath("a b"), "/s/a%20b")
})

test("the session route reads back what the address wrote", () => {
  assert.equal(pushedSession(sessionPath("a/b")), "a/b")
})
