// The handoff a browser with none of the app's data makes: the site's return page hands the address
// the provider ended on to `gots://mcp`, and the app finishes the flow from this device's own record
// of it — the bot from the record, the server from the address.
//
// The two rules are pure, so they are here rather than in a browser flow: an address is a flow's
// return page or it isn't, and the link carries that address whole. They sit in `mcp-access.ts` with
// the rest of the access rules, which is import-free so the unit tier can read it; `native-mcp.ts` is
// the listener that acts on what they answer, and it holds a WebView, a browser and this device's
// database, so it cannot be driven from here.
import assert from "node:assert/strict"
import test from "node:test"

import { handedOver, handoffFor, returnOf } from "../src/lib/mcp-access.ts"

const SITE = "https://gots.example"

test("a return address resolves its server and the flow's state", () => {
  assert.deepEqual(returnOf(`${SITE}/mcp/callback/notion?code=abc&state=st-1`), {
    name: "notion",
    state: "st-1",
  })
  // A provider appends what it appends beside them — the code, its issuer — and the two values the
  // handoff needs are read out of the same address.
  assert.deepEqual(
    returnOf(`${SITE}/mcp/callback/notion?code=abc&state=st-1&iss=https%3A%2F%2Fnotion.example`),
    { name: "notion", state: "st-1" },
  )
})

test("the page a host minted is read wherever that host serves the app", () => {
  // The browser that finishes a flow keeps the record the app started, and the app may be served from
  // another build than the one this code was built for — or under a path. Neither is this page's to
  // judge: the host is what says whether the address is the running flow's own redirect, and it does.
  for (const page of [
    "https://second-build.example/mcp/callback/notion?state=st-1",
    "https://gots.example/gots/mcp/callback/notion?state=st-1",
    "http://localhost:8888/mcp/callback/notion?state=st-1",
  ]) {
    assert.deepEqual(returnOf(page), { name: "notion", state: "st-1" }, page)
  }
})

test("an address that is not a flow's return page resolves nothing", () => {
  // Another scheme, or nothing that names an address.
  assert.equal(returnOf(`ftp://gots.example/mcp/callback/notion?state=st-1`), undefined)
  assert.equal(returnOf("not a url"), undefined)
  assert.equal(returnOf(undefined), undefined)
  assert.equal(returnOf(null), undefined)
  // A path that isn't the page a flow comes back to.
  assert.equal(returnOf(`${SITE}/mcp/callback?state=st-1`), undefined)
  assert.equal(returnOf(`${SITE}/mcp/notion/access/callback?state=st-1`), undefined)
  assert.equal(returnOf(`${SITE}/mcp/callback/notion/extra?state=st-1`), undefined)
  assert.equal(returnOf(`${SITE}/?state=st-1`), undefined)
  // The page, and no state: nothing names the flow the address belongs to.
  assert.equal(returnOf(`${SITE}/mcp/callback/notion?code=abc`), undefined)
  assert.equal(returnOf(`${SITE}/mcp/callback/notion?state=`), undefined)
  // A name that isn't a value, and one that isn't a segment.
  assert.equal(returnOf(`${SITE}/mcp/callback/%E0%A4%A?state=st-1`), undefined)
  assert.equal(returnOf(`${SITE}/mcp/callback/notion%2Fextra?state=st-1`)?.name, "notion/extra")
})

test("the handoff address carries the ended-on address whole", () => {
  const ended = `${SITE}/mcp/callback/notion?code=abcd1234&state=st%2F1&iss=notion`
  const link = handoffFor(ended)
  assert.equal(link, `gots://mcp?url=${encodeURIComponent(ended)}`)
  // The code, the state and the issuer come back as they went, and the address still resolves.
  const back = handedOver(link)
  assert.equal(back, ended)
  assert.deepEqual(returnOf(back), { name: "notion", state: "st/1" })
})

test("a link that isn't the handoff hands nothing over", () => {
  // The app answers for two schemes; each listener takes only its own.
  assert.equal(handedOver("gots://auth#access_token=1&refresh_token=2"), undefined)
  assert.equal(handedOver("gots://mcp"), undefined)
  assert.equal(handedOver("gots://mcp?url="), undefined)
  // A page's own address is not a handoff, whatever its query says.
  assert.equal(handedOver(`${SITE}/mcp/callback/notion?state=st-1`), undefined)
  assert.equal(handedOver(undefined), undefined)
})
