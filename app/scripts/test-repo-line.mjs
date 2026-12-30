// A session's line is its repositories and nothing else: the first, and the others counted, with the
// owner they share said once. No bot's name rides it. The sheet the header opens lists every
// repository (`repoNames`). The rule is pure (`src/lib/repo-line.ts`).
import assert from "node:assert/strict"
import test from "node:test"

import { repoLine, repoNames } from "../src/lib/repo-line.ts"

test("an owner every repository shares is said once", () => {
  assert.deepEqual(repoNames(["gots/hermesgots", "gots/gots-app"]), ["hermesgots", "gots-app"])
})

test("repositories under different owners are left whole", () => {
  assert.deepEqual(repoNames(["gots/hermesgots", "nous/hermes"]), ["gots/hermesgots", "nous/hermes"])
})

test("a bare name beside a prefixed one leaves both whole", () => {
  assert.deepEqual(repoNames(["gots/a", "docs"]), ["gots/a", "docs"])
})

test("one prefixed name on its own still loses its owner", () => {
  assert.deepEqual(repoNames(["gots/hermesgots"]), ["hermesgots"])
})

test("a name with a second slash or an empty half keeps every name whole", () => {
  assert.deepEqual(repoNames(["gots/a", "gots/team/thing"]), ["gots/a", "gots/team/thing"])
  assert.deepEqual(repoNames(["gots/a", "gots/"]), ["gots/a", "gots/"])
})

test("empty names are dropped and the rest read without their spaces", () => {
  assert.deepEqual(repoNames(["", "  ", "gots/a", " gots/b "]), ["a", "b"])
  assert.deepEqual(repoNames(["", " "]), [])
})

test("one repository is its name", () => {
  assert.equal(repoLine(["gots/a"]), "a")
})

test("several repositories are the first and a count of the rest", () => {
  assert.equal(repoLine(["gots/a", "gots/b"]), "a +1 more")
  assert.equal(repoLine(["gots/a", "gots/b", "gots/c"]), "a +2 more")
})

test("no repositories is no line", () => {
  assert.equal(repoLine([]), "")
})

test("a session's line is its repositories, and no bot's name rides it", () => {
  // One, several and none, read as the bar hands them over: the repositories are the whole line, so
  // the bot a session works as is never one of its words (G4).
  assert.equal(repoLine(["mock-user/gots"]), "gots")
  assert.equal(
    repoLine(["mock-user/gots", "mock-user/gots-app", "mock-user/docs", "mock-user/website"]),
    "gots +3 more",
  )
  assert.equal(repoLine([]), "")
})
