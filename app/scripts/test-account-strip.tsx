/**
 * The sidebar's foot is the account strip: the picture at the size of the row icons above it, the
 * person's name over their email, and a chevron into Settings.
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

import {
  carries,
  find,
  findText,
  json,
  mount,
  seedSettings,
  settle,
  until,
} from "./component-kit.tsx"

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
  if (url.pathname === "/.netlify/identity/user")
    return json({
      id: USER,
      email: EMAIL,
      user_metadata: { full_name: NAME, avatar_url: AVATAR },
      app_metadata: { provider: "github" },
    })
  if (url.pathname === "/.netlify/functions/account") return json({ owner: ACCOUNT })
  if (url.href === AVATAR) return new Response(PNG, { headers: { "content-type": "image/png" } })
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

const strip = () => find('[data-slot="account-strip"]')

test("the sidebar's foot is the account strip: the picture at the icons' size, the name over the email, a chevron", async () => {
  signIn()
  await seedSettings({ onboarded: true })
  await startSync()
  await settle()
  await mount(
    <MemoryRouter initialEntries={["/"]}>
      <ConversationList />
    </MemoryRouter>,
    async () => {
      await until(async () => Boolean(strip()), "the account strip")
      assert.equal(strip()?.getAttribute("href"), "/settings", "one press into Settings")
      assert.ok(
        findText('[data-slot="account-strip"] [data-slot="account-title"]', NAME),
        "the name as its title",
      )
      assert.ok(
        findText('[data-slot="account-strip"] [data-slot="account-subtitle"]', EMAIL),
        "the email as its subtitle",
      )
      assert.ok(
        find('[data-slot="account-strip"] svg.lucide-chevron-right'),
        "a chevron at its right",
      )
      // The picture is the size of the row icons above it, and wears the border the foot's face
      // always had.
      const icon = find('nav[aria-label="Main"] a svg')
      const picture = () => find('[data-slot="account-strip"] img')
      await until(async () => Boolean(picture()), "the picture")
      assert.ok(carries(icon, "size-5"), "the rows above are drawn at 20px")
      assert.ok(
        carries(picture(), "size-11"),
        "and so is the face — the icon's whole hover box, not the glyph inside it",
      )
      assert.ok(carries(picture(), "ring-1"), "inside the border it wears")
    },
  )
})

test("the picture the strip draws is kept on the device", async () => {
  signIn()
  await seedSettings({ onboarded: true })
  await startSync()
  await settle()
  const src = () => find('[data-slot="account-strip"] img')?.getAttribute("src") ?? ""
  await mount(
    <MemoryRouter initialEntries={["/"]}>
      <ConversationList />
    </MemoryRouter>,
    async () => {
      await until(
        async () => src().startsWith("blob:"),
        "the picture drawn from the copy this device keeps",
      )
      const held = await db.accountPicture.get(ACCOUNT)
      assert.ok(held?.blob, "the bytes filed under the account that signed in")
      assert.ok((held?.blob.size ?? 0) > 0, "with the picture's own bytes")
    },
  )
})
