import assert from "node:assert/strict"
import test from "node:test"

import { closedAs, emptyLine, keeps } from "../src/lib/code-filter.ts"

const row = (c, key = "k1") => ({ c, key })
const open = row({})
const afk = row({ afk: true })
const resolved = row({ resolvedAt: 5, afk: true })
const archived = row({ archived: true })
// The mark a session was put away with before the archive had its name (ADR 0235): read as archived.
const legacy = row({ discardedAt: 5 })
const both = row({ resolvedAt: 4, archived: true })
const legacyBoth = row({ resolvedAt: 4, discardedAt: 5 })
const archivedResolved = row({ archived: true, resolvedAt: 5 })

test("an open session shows under All, AFK and its project; a put-away one under none of them", () => {
  for (const filter of ["all", "afk", { project: "k1" }])
    for (const closed of [resolved, archived, legacy, both])
      assert.equal(keeps(filter, closed), false, `${JSON.stringify(filter)} hides a closed session`)
})

test("the Resolved pill keeps resolved sessions alone: an archive wins, as the state does", () => {
  assert.equal(closedAs(both.c), "archived")
  assert.equal(closedAs(legacyBoth.c), "archived", "a legacy discard reads as archived")
  assert.equal(keeps("resolved", resolved), true)
  assert.equal(keeps("resolved", archived), false)
  assert.equal(keeps("resolved", legacy), false)
  assert.equal(keeps("resolved", both), false)
})

test("an archived session is kept by no pill at all — its project's tab is the only way to it", () => {
  for (const filter of ["all", "afk", "resolved", { project: "k1" }]) {
    assert.equal(
      keeps(filter, archived),
      false,
      `${JSON.stringify(filter)} hides an archived session`,
    )
    assert.equal(
      keeps(filter, archivedResolved),
      false,
      `${JSON.stringify(filter)} hides an archived resolved session`,
    )
  }
})

test("the open pills keep open sessions by their own fact", () => {
  assert.equal(keeps("all", open), true)
  assert.equal(keeps("afk", open), false)
  assert.equal(keeps("afk", afk), true)
  assert.equal(keeps({ project: "k1" }, open), true)
  assert.equal(keeps({ project: "k2" }, open), false)
})

test("an empty pill says which one", () => {
  assert.match(emptyLine("afk"), /AFK/)
  assert.match(emptyLine("resolved"), /resolved/)
  assert.equal(emptyLine("all"), "No open sessions.")
  assert.equal(emptyLine({ project: "k1" }), "No sessions match.")
})
