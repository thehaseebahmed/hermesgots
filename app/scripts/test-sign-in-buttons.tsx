/**
 * Signing in is a button per provider the deploy has, and none for one it hasn't.
 *
 * A provider is enabled in Netlify's dashboard, not in this repository, so the app has to ask
 * Identity which ones exist and draw exactly those: a deploy with Google off shows GitHub alone, and
 * one with neither shows no sign-in surface at all (the app runs without an account).
 *
 * There is no browser here, so Identity's settings answer stands in for the dashboard, and the
 * session is nobody's: no `nf_jwt`, so Identity's own user read answers 401.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { AccountSettings } from "@/components/account-settings"
import { loadAccount } from "@/lib/account"
import { signOut, startSync } from "@/lib/sync"
import { findText, json, mount, seedSettings, settle, until } from "./component-kit.tsx"

/** Which providers this deploy has enabled, as the dashboard would set them. */
let external: Record<string, boolean> = { github: true, google: true }
/** Who the account function says this sign-in belongs to, as the store would answer it. */
let owner = "gh-1"
/** Whether Identity has a session here, which every case but the sign-in buttons' needs. */
let session = false
const USER = "11111111-2222-4333-8444-555555555555"

globalThis.fetch = (async (input: RequestInfo | URL) => {
  const raw = input instanceof Request ? input.url : String(input)
  const url = new URL(raw, "http://localhost:3000")
  if (url.pathname === "/.netlify/identity/settings")
    return json({ external, autoconfirm: false, disable_signup: false })
  if (url.pathname === "/.netlify/functions/account") return json({ owner })
  if (url.pathname === "/.netlify/identity/user") {
    return session
      ? json({
          id: USER,
          email: "tester@example.com",
          user_metadata: {},
          app_metadata: { provider: "github" },
        })
      : json({ error: "Unauthorized" }, 401)
  }
  // Nobody is signed in, and no function answers an account that isn't.
  return json({ error: "Unauthorized" }, 401)
}) as typeof fetch

/** A session Identity would vouch for, as its cookie carries it. */
function signIn() {
  session = true
  const exp = Math.floor(Date.now() / 1000) + 3_600
  const payload = Buffer.from(JSON.stringify({ sub: USER, exp })).toString("base64url")
  document.cookie = `nf_jwt=h.${payload}.s`
}

test.after(async () => {
  await signOut()
})

test("a deploy with both providers draws a button each", async () => {
  await seedSettings({ onboarded: true })
  await startSync()
  await settle()
  await mount(<AccountSettings />, async () => {
    await until(async () => Boolean(findText("button", "Sign in with GitHub")), "the GitHub button")
    assert.ok(findText("button", "Sign in with Google"), "and the Google button beside it")
  })
})

test("each button wears its provider's own mark", async () => {
  // Nobody is signed in, so the card is the sign-in rather than the account.
  session = false
  document.cookie = "nf_jwt=; max-age=0"
  external = { github: true, google: true }
  await seedSettings({ onboarded: true })
  await startSync()
  await settle()
  await mount(<AccountSettings />, async () => {
    await until(async () => Boolean(findText("button", "Sign in with Google")), "the Google button")
    const google = findText("button", "Sign in with Google") as HTMLElement
    const github = findText("button", "Sign in with GitHub") as HTMLElement
    // Google's guidelines require its standard-colour G, unaltered, on the button's own fill.
    assert.equal(
      google.querySelector("img")?.getAttribute("src"),
      "/brand/google-g.png",
      "Google's own G",
    )
    // GitHub's toolkit allows its Invertocat, in the button's ink, and nothing else.
    assert.ok(github.querySelector("svg"), "GitHub's own mark")
    assert.equal(github.querySelector("img"), null, "and not Google's")
  })
})

test("a deploy with only Google draws only Google's", async () => {
  external = { google: true }
  assert.deepEqual(await loadAccount(), { status: "signed-out", providers: ["google"] })
})

test("a deploy with neither offers no sign-in at all", async () => {
  external = {}
  assert.deepEqual(await loadAccount(), { status: "unavailable" })
})

test("the account is asked again on every load, so a merge settles where the server says", async () => {
  external = { github: true, google: true }
  signIn()
  owner = "gh-1"
  const first = await loadAccount()
  assert.equal(first.status === "signed-in" ? first.accountId : null, "gh-1")
  // The address settles on the other identity while this device was away — a Google sign-in that
  // turned on sync first, and an older account that already kept documents took it back (ADR 0207).
  owner = "go-2"
  const second = await loadAccount()
  assert.equal(second.status === "signed-in" ? second.accountId : null, "go-2")
})
