// Which share site a link is built on: production's, or the deploy's own staging page when its
// `share` function answers that it isn't published. The address the app is served at decides
// nothing, so a candidate reached at its deploy's own permalink still links its staging page, and
// no address comes from the code: a build that was given none names none.
import assert from "node:assert/strict"
import test from "node:test"

import { shareSite, shareSiteFor } from "../src/lib/share-site.ts"

const live = "https://share.example"
const stage = "https://candidate--share.example"

test("a published deploy links production's share site, and an unpublished one its staging page", () => {
  assert.equal(shareSiteFor(true, live, stage), live)
  assert.equal(shareSiteFor(false, live, stage), stage)
})

test("a trailing slash is dropped", () => {
  assert.equal(shareSiteFor(true, `${live}/`), live)
  assert.equal(shareSiteFor(false, live, `${stage}//`), stage)
})

test("a build given no address names no site, and staging never falls back to production's", () => {
  assert.equal(shareSite(undefined), "")
  assert.equal(shareSite("  "), "")
  assert.equal(shareSiteFor(true), "")
  assert.equal(shareSiteFor(false, live), "")
})
