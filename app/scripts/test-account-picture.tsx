/**
 * The account's picture is kept on the device: an open with no network names the identity and no
 * picture address, and the strip still draws the face it signed in with — filed under the account the
 * sign-in resolves to, so another person's face is never drawn for it.
 *
 * There is no browser here: Identity's answers stand in, its cookie signs the account in, and the
 * avatar is an address the fake host answers.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter } from "react-router"

import { ConversationList } from "@/components/conversation-list"
import { db } from "@/lib/db"
import { startSync } from "@/lib/sync"

import { find, json, missing, mount, seedSettings, settle, until } from "./component-kit.tsx"

const USER = "11111111-2222-4333-8444-555555555555"
/** The account the sign-in resolves to: two provider identities can be one account (ADR 0207). */
const ACCOUNT = "99999999-8888-4777-8666-555555555555"
const NAME = "Tester Person"
const EMAIL = "tester@example.com"
const AVATAR = "https://avatars.example.test/me.png"
const PNG = new Uint8Array([137, 80, 78, 71])

globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost:3000")
  if (url.pathname === "/.netlify/identity/settings")
    return json({ external: { github: true }, autoconfirm: false })
  // The owner a stored token still names: no picture address, as an open that can't reach Identity
  // has nothing but the token's own claims.
  if (url.pathname === "/.netlify/identity/user")
    return json({ id: USER, email: EMAIL, user_metadata: { full_name: NAME }, app_metadata: {} })
  if (url.pathname === "/.netlify/functions/account") return json({ owner: ACCOUNT })
  return json({})
}) as typeof fetch

/** A session Identity would vouch for, as its cookie carries it. */
function signIn() {
  const exp = Math.floor(Date.now() / 1000) + 3_600
  const payload = Buffer.from(JSON.stringify({ sub: USER, email: EMAIL, exp })).toString(
    "base64url",
  )
  document.cookie = `nf_jwt=h.${payload}.s`
}

/** A copy of the face, as an earlier open would have kept it. */
const kept = (key: string) =>
  db.accountPicture.put({
    key,
    url: AVATAR,
    blob: new Blob([PNG], { type: "image/png" }),
  })

const sidebar = () => (
  <MemoryRouter initialEntries={["/"]}>
    <ConversationList />
  </MemoryRouter>
)

test("with no picture address in the account, the strip draws the copy this device kept", async () => {
  signIn()
  await seedSettings({ onboarded: true })
  await kept(ACCOUNT)
  await startSync()
  await settle()
  await mount(sidebar(), async () => {
    const picture = () => find('[data-slot="account-strip"] img')
    await until(async () => Boolean(picture()), "the picture kept for this account")
    assert.ok(
      picture()?.getAttribute("src")?.startsWith("blob:"),
      "drawn from the device, not from an address the account no longer names",
    )
  })
})

test("a copy filed under another identity is not drawn", async () => {
  await db.accountPicture.clear()
  await kept("someone-else")
  await mount(sidebar(), async () => {
    await until(
      async () => Boolean(find('[data-slot="account-strip"] svg.lucide-user')),
      "the plain figure where no face is this person's",
    )
    assert.equal(
      missing('[data-slot="account-strip"] img'),
      true,
      "and no face taken from another identity's copy",
    )
  })
})
