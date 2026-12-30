/**
 * Documents an address left behind are said where sync lives, and forgotten from there.
 *
 * Two sign-ins with one proved email are one account (ADR 0207), and one of the two identities keeps
 * the id the documents are sealed under. The other may already keep documents of its own, sealed with
 * a key no server holds: nothing merges them, so the app says so beside sync and offers the one action
 * there is — forget them — behind the app's own confirmation (ADR 0209).
 *
 * There is no browser here: Identity's answers and the account function's stand in, and Identity's
 * cookie is what signs the account in.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { AccountSettings } from "@/components/account-settings"
import { startSync } from "@/lib/sync"
import { click, findText, json, mount, seedSettings, settle, until } from "./component-kit.tsx"

const USER = "11111111-2222-4333-8444-555555555555"
const AT = Date.UTC(2026, 11, 5, 9)
/** What the server says was left behind, until the app forgets it. */
let orphan: { at: number; count: number } | null = { at: AT, count: 1 }
/** How many times the app asked for those documents to be forgotten. */
let forgottens = 0

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const raw = input instanceof Request ? input.url : String(input)
  const url = new URL(raw, "http://localhost:3000")
  const method = init?.method ?? (input instanceof Request ? input.method : "GET")
  if (url.pathname === "/.netlify/identity/settings")
    return json({ external: { github: true, google: true }, autoconfirm: false })
  if (url.pathname === "/.netlify/identity/user")
    return json({
      id: USER,
      email: "tester@example.com",
      user_metadata: {},
      app_metadata: { provider: "github" },
    })
  if (url.pathname === "/.netlify/functions/account") {
    const route = url.searchParams.get("route")
    if (route === "forget" && method === "POST") {
      forgottens += 1
      orphan = null
      return json({ owner: USER, forgotten: 1 })
    }
    if (route === "owner") return json({ owner: USER, ...(orphan ? { orphan } : {}) })
  }
  // This device has no vault: the Sync card is the sign-in and the offer, which is all this covers.
  return json({ error: "Not found" }, 404)
}) as typeof fetch

/** A session Identity would vouch for, as its cookie carries it. */
function signIn() {
  const exp = Math.floor(Date.now() / 1000) + 3_600
  const payload = Buffer.from(JSON.stringify({ sub: USER, exp })).toString("base64url")
  document.cookie = `nf_jwt=h.${payload}.s`
}

test("what another sign-in left is said beside sync, and forgotten only once asked", async () => {
  signIn()
  await seedSettings({ onboarded: true })
  await startSync()
  await settle()
  await mount(<AccountSettings />, async () => {
    await until(
      async () => Boolean(findText("p", "Documents from another sign-in")),
      "the card",
    )
    // It says what can't be opened, and why: the key, not the data, is what is elsewhere.
    assert.match(findText("p", "can't be opened here")?.textContent ?? "", /key/)

    await click(findText("button", "Forget them"))
    // The app's one confirmation, and nothing deleted before it is answered.
    await until(
      async () => Boolean(findText('[role="alertdialog"]', "Forget those documents?")),
      "the question",
    )
    assert.equal(forgottens, 0, "nothing is forgotten yet")

    await click(findText('[role="alertdialog"] button', "Forget"))
    await until(async () => forgottens === 1, "the documents to be forgotten")
    // And the card goes: there is nothing left to offer.
    await until(
      async () => !findText("p", "Documents from another sign-in"),
      "the card to go",
    )
  })
})
