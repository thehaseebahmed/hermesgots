import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import test, { beforeEach } from "node:test"

import {
  LINK_RETURN_URL,
  readSignInReturn,
  startHermesSignIn,
  tradeSignIn,
} from "../src/lib/hermes-sign-in.ts"

const HOST = "https://host.example"
const WEBAPP = "https://hermes.example/webapp"
const RETURN_TO = "https://app.hermesgots.dev/link/return"
const CODE = "c".repeat(43)

const items = new Map()
Object.defineProperty(globalThis, "localStorage", {
  value: {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: (key) => items.delete(key),
  },
  configurable: true,
})
beforeEach(() => items.clear())

/** A host that answers each `METHOD url` with a status and a body, and keeps what it was sent. */
function fakeHost(answers) {
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    const request = `${init.method ?? "GET"} ${url}`
    const { redirect } = init
    calls.push({ request, headers: new Headers(init.headers), body: init.body, redirect })
    const answer = answers[request]
    if (answer instanceof Error) throw answer
    if (!answer) throw new TypeError(`no answer to ${request}`)
    const [status, body] = answer
    return new Response(JSON.stringify(body), { status })
  }
  return calls
}

const asked = `GET ${HOST}/api/plugins/gots/signin/webapp`
const traded = `POST ${HOST}/api/plugins/gots/signin/trade`
const login = `GET ${WEBAPP}/login`
const offers = {
  [asked]: [200, { url: WEBAPP }],
  [login]: [200, {}],
  [traded]: [200, { key: "host-key" }],
}

/** What the sign-in page is opened with, as Hermes' login page hands it on. */
function opened(page) {
  const url = new URL(page)
  const next = new URL(url.searchParams.get("next"), url)
  return { at: `${url.origin}${url.pathname}`, path: next.pathname, values: next.searchParams }
}

const returned = (state, url = HOST) => new URLSearchParams({ code: CODE, state, url }).toString()

test("a Hermes sign-in links the host", async () => {
  const calls = fakeHost(offers)

  const started = await startHermesSignIn(" host.example/ ", RETURN_TO)

  const page = opened(started)
  assert.equal(page.values.get("host"), HOST, "the page is told the address that was typed")
  assert.equal(page.at, `${WEBAPP}/login`)
  assert.equal(page.path, "/dashboard-plugins/gots/signin.html")
  assert.equal(page.values.get("return_to"), RETURN_TO)
  const state = page.values.get("state")
  assert.match(state, /^[A-Za-z0-9_-]{16,128}$/)

  const back = readSignInReturn(returned(state))
  assert.equal(back.kind, "ready")
  assert.deepEqual(await tradeSignIn(back.claim), { url: HOST, key: "host-key" })

  const sent = JSON.parse(calls.at(-1).body)
  assert.equal(sent.code, CODE)
  assert.match(sent.secret, /^[A-Za-z0-9_-]{43}$/)
  assert.equal(
    page.values.get("challenge"),
    createHash("sha256").update(sent.secret, "ascii").digest("base64url"),
  )
  assert.deepEqual(
    calls.map(({ request }) => request),
    [asked, login, traded],
    "the host is asked, its sign-in page is tried, and only then is the code traded",
  )
  assert.ok(
    calls.every(({ headers }) => !headers.has("Authorization")),
    "no request carries a key",
  )
  assert.equal(items.size, 0, "the pending sign-in is removed once used")
  assert.equal(calls.at(-1).redirect, "error", "the secret follows no redirect")
})

test("each reason has its own message", async () => {
  const timeout = new DOMException("timed out", "TimeoutError")
  const health = `GET ${HOST}/health`
  const healthy = { [health]: [200, { status: "ok" }] }
  const tooOld = "Signing in needs Hermes 1.0 or newer. Use the QR code or API key."
  const unsupported = "This host cannot sign in with Hermes. Use the QR code or API key."
  const refused = "The host couldn’t sign you in. Try again."
  const cases = [
    [{ [asked]: [200, { reason: "hermes_too_old" }] }, tooOld],
    [
      { [asked]: [200, { reason: "no_sign_in" }] },
      "This host has no Hermes sign-in. Run `hermes gots link` on it.",
    ],
    [
      { [asked]: [200, { reason: "webapp_off" }] },
      "Hermes' web interface is off or private. Run `hermes gots link` on the host.",
    ],
    [
      { [asked]: [200, { reason: "webapp_unreachable" }] },
      "Couldn’t open the sign-in page. Check your connection and try again.",
    ],
    [{ [asked]: [404, {}] }, unsupported],
    // Hermes' API server sends no CORS headers on its 404, so a browser only sees a failed request.
    [healthy, unsupported],
    [{ [asked]: [200, { reason: "a reason from a newer plugin" }] }, unsupported],
    [{}, "Couldn’t reach the host. Check the address, and that Gots is installed on it."],
    [
      { [asked]: timeout, ...healthy },
      "Couldn’t reach the host. Check the address, and that Gots is installed on it.",
    ],
    [{ [asked]: [500, { error: { message: "/root/.hermes" } }] }, refused],
    // An address this app would not call is neither shown nor opened.
    ...[
      "javascript:alert(1)",
      "https://someone@evil.example",
      "https://",
      "https://evil.example/?a=1",
      "https://evil.example/#a",
    ].map((url) => [{ [asked]: [200, { url }] }, refused]),
  ]
  for (const [answers, message] of cases) {
    fakeHost(answers)
    await assert.rejects(startHermesSignIn(HOST, RETURN_TO), { message }, message)
    assert.equal(items.size, 0, "nothing is kept for a host that offers no sign-in")
  }
})

/** Starts a sign-in and answers the state its page was opened with. */
async function startedState(address = HOST) {
  const page = await startHermesSignIn(address, RETURN_TO)
  return opened(page).values.get("state")
}

test("the Webapp address is opened as this app writes it", async () => {
  fakeHost({ [asked]: [200, { url: "HTTPS://Hermes.Example:443/webapp/#" }], [login]: [200, {}] })

  const page = await startHermesSignIn(HOST, RETURN_TO)

  assert.equal(opened(page).at, `${WEBAPP}/login`)
})

test("a sign-in page this device cannot reach is said in the app", async () => {
  for (const failed of [new TypeError("refused"), new DOMException("timed out", "TimeoutError")]) {
    const calls = fakeHost({ [asked]: [200, { url: WEBAPP }], [login]: failed })
    await assert.rejects(startHermesSignIn(HOST, RETURN_TO), {
      code: "webapp_unreachable",
      message: "Couldn’t open the sign-in page. Check your connection and try again.",
    })
    assert.ok(calls.some(({ request }) => request === login), "the page is asked before a tab opens")
    assert.equal(items.size, 0, "nothing is kept for a page that cannot be reached")
  }
})

test("a sign-in this device can't keep is never offered", async (t) => {
  const refusals = [
    () => {
      throw new DOMException("full", "QuotaExceededError")
    },
    () => undefined,
  ]
  for (const setItem of refusals) {
    fakeHost(offers)
    const refusing = t.mock.method(localStorage, "setItem", setItem)
    await assert.rejects(startHermesSignIn(HOST, RETURN_TO), {
      code: "not_kept",
      message: "This device couldn’t keep the sign-in. Use the QR code or API key.",
    })
    refusing.mock.restore()
  }
})

test("a return the app did not start links nothing", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 })
  const calls = fakeHost(offers)

  assert.deepEqual(readSignInReturn(returned("s".repeat(43))), { kind: "refused" })
  assert.equal(calls.length, 0, "a device that started nothing asks nobody")

  const state = await startedState()
  const sent = calls.length
  for (const params of [
    "",
    returned("s".repeat(43)),
    new URLSearchParams({ state, url: HOST }).toString(),
    new URLSearchParams({ code: CODE, state }).toString(),
  ])
    assert.deepEqual(readSignInReturn(params), { kind: "refused" }, params)
  const back = readSignInReturn(returned(state))
  assert.equal(back.kind, "ready", "a stranger's return leaves the sign-in waiting")

  t.mock.timers.tick(15 * 60_000 - 1000)
  assert.equal(readSignInReturn(returned(state)).kind, "ready", "it waits for 15 minutes")
  t.mock.timers.tick(1000)
  assert.deepEqual(readSignInReturn(returned(state)), { kind: "refused" })
  await assert.rejects(tradeSignIn(back.claim), { code: "start_again" })
  assert.equal(items.size, 0)
  assert.equal(calls.length, sent, "nothing was sent for any of them")

  const ahead = await startedState()
  t.mock.timers.setTime(Date.now() - 60_000)
  assert.deepEqual(readSignInReturn(returned(ahead)), { kind: "refused" }, "started in the future")
})

test("a sign-in trades once, and a refused trade says what to do", async () => {
  const calls = fakeHost(offers)
  const back = readSignInReturn(returned(await startedState()))
  const trades = () => calls.filter(({ request }) => request === traded).length

  await tradeSignIn(back.claim)
  await assert.rejects(tradeSignIn(back.claim), { code: "start_again" })
  assert.equal(trades(), 1)

  for (const [answer, code] of [
    [[403, { error: { code: "code_refused" } }], "start_again"],
    [[429, { error: { code: "too_many_attempts" } }], "too_many_attempts"],
    [[503, { error: { code: "no_key" } }], "no_key"],
    [[403, { error: { code: "forbidden", message: "/root" } }], "refused"],
    [[200, {}], "refused"],
    [new TypeError("offline"), "unreachable"],
  ]) {
    fakeHost({ ...offers, [traded]: answer })
    const again = readSignInReturn(returned(await startedState()))
    await assert.rejects(tradeSignIn(again.claim), { code }, code)
    assert.equal(items.size, 0, "the pending sign-in is spent either way")
  }
})

test("a different host address asks first", async () => {
  const calls = fakeHost(offers)
  const state = await startedState()

  for (const same of ["https://HOST.example/", `${HOST}/v1`, "https://host.example:443"])
    assert.equal(readSignInReturn(returned(state, same)).kind, "ready", same)

  const sent = calls.length
  const back = readSignInReturn(returned(state, "http://other.example:8642/"))
  assert.equal(back.kind, "ask")
  assert.equal(back.named, "http://other.example:8642")
  assert.equal(back.claim.address, HOST)
  assert.equal(calls.length, sent, "asking sends nothing")

  assert.deepEqual(await tradeSignIn(back.claim), { url: HOST, key: "host-key" })
  assert.equal(calls.at(-1).request, traded, "the trade goes to the typed address alone")
})

/** A host on `address` that answers over http alone, as one without a certificate does. */
function httpOnly(address) {
  const plain = `http://${address}`
  return fakeHost({
    [`GET ${plain}/health`]: [200, { status: "ok" }],
    [`GET ${plain}/api/plugins/gots/signin/webapp`]: [200, { url: WEBAPP }],
    [login]: [200, {}],
  })
}

const hostOf = (page) => opened(page).values.get("host")

/** Runs `body` as a page served over `protocol` would. */
async function onPage(protocol, body) {
  Object.defineProperty(globalThis, "location", { value: { protocol }, configurable: true })
  try {
    await body()
  } finally {
    delete globalThis.location
  }
}

test("a local address with no scheme that https does not answer is tried over http", async () => {
  for (const address of [
    "localhost:8642",
    "127.0.0.1:8642",
    "[::1]:8642",
    "10.0.0.5:8642",
    "172.16.4.1:8642",
    "172.31.255.1:8642",
    "192.168.1.5:8642",
    "100.64.0.2:8642",
    "100.127.255.254:8642",
    "box.tail1234.ts.net:8642",
    "homelab:8642",
    "homelab.local:8642",
    "[fd7a:115c:a1e0::1]:8642",
    "[fe80::1]:8642",
  ]) {
    httpOnly(address)
    assert.equal(hostOf(await startHermesSignIn(address, LINK_RETURN_URL)), `http://${address}`)
  }
})

test("a public address, and a scheme someone typed, are never changed", async () => {
  for (const typed of [
    "host.example:8642",
    "8.8.8.8:8642",
    "100.63.0.1:8642",
    "100.128.0.1:8642",
    "172.32.0.1:8642",
    "https://192.168.1.5:8642",
    "ts.net.evil.example",
    "homelab.dev",
    "com.",
    "[2001:db8::1]:8642",
    "[fd::1]:8642",
    "[fe8::1]:8642",
  ]) {
    const calls = httpOnly(typed.replace("https://", ""))
    await assert.rejects(startHermesSignIn(typed, LINK_RETURN_URL), { code: "unreachable" }, typed)
    assert.deepEqual(
      calls.filter(({ request }) => request.includes(" http:")),
      [],
      `${typed} is not tried over http`,
    )
  }
})

test("a web page on https calls http only on this device", async () => {
  await onPage("https:", async () => {
    const calls = httpOnly("192.168.1.5:8642")
    await assert.rejects(startHermesSignIn("192.168.1.5:8642", RETURN_TO), { code: "unreachable" })
    assert.ok(calls.every(({ request }) => !request.includes(" http:")))

    httpOnly("127.0.0.1:8642")
    const page = await startHermesSignIn("127.0.0.1:8642", RETURN_TO)
    assert.equal(hostOf(page), "http://127.0.0.1:8642")
  })
})

test("an address that answers over https stays on https", async () => {
  fakeHost({
    "GET https://192.168.1.5/health": [200, {}],
    "GET https://192.168.1.5/api/plugins/gots/signin/webapp": [200, { url: WEBAPP }],
    [login]: [200, {}],
  })
  assert.equal(
    hostOf(await startHermesSignIn("192.168.1.5", LINK_RETURN_URL)),
    "https://192.168.1.5",
  )
})

test("a host linked over https is never asked over http", async () => {
  for (const linked of ["https://192.168.1.5:8642/v1", "https://192.168.1.5:8642/p/alpha/v1"]) {
    const calls = httpOnly("192.168.1.5:8642")
    await assert.rejects(startHermesSignIn("192.168.1.5:8642", LINK_RETURN_URL, [linked]), {
      code: "unreachable",
    })
    assert.ok(calls.every(({ request }) => !request.includes(" http:")))
  }
  httpOnly("192.168.1.5:8642")
  const others = ["https://192.168.1.5:8643/v1", "http://192.168.1.5:8642/v1"]
  const page = await startHermesSignIn("192.168.1.5:8642", LINK_RETURN_URL, others)
  assert.equal(hostOf(page), "http://192.168.1.5:8642")
})

test("a mistyped scheme is not taken for a host's name", async () => {
  for (const typed of ["http//box:8642", "https/box", "http:/box", "HTTPS:box"]) {
    const calls = fakeHost({})
    await assert.rejects(startHermesSignIn(typed, LINK_RETURN_URL), { code: "invalid_address" })
    assert.equal(calls.length, 0, typed)
  }
})

test("another port on the same machine is another host", async () => {
  fakeHost(offers)
  const back = readSignInReturn(returned(await startedState(), `${HOST}:8643`))
  assert.equal(back.kind, "ask")
  assert.equal(back.named, `${HOST}:8643`)
})

test("a Nous Portal host is refused before anything is sent", async () => {
  for (const typed of ["abc.agents.nousresearch.com", "HTTPS://A.B.Agents.NousResearch.com./x"]) {
    const calls = fakeHost(offers)
    await assert.rejects(startHermesSignIn(typed, RETURN_TO), {
      message: "Hosts on Nous Portal can’t be linked yet.",
    })
    assert.equal(calls.length, 0)
    assert.equal(items.size, 0)
  }
  fakeHost({})
  await assert.rejects(startHermesSignIn("abc.agents.nousresearch.com.example", RETURN_TO), {
    code: "unreachable",
  })
})
