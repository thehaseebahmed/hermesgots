/**
 * The name on the board can be the login this account's GitHub sign-in proved, and back again.
 *
 * Google names nobody publicly, so a Google sign-in is given a handle Gots mints; the person's GitHub
 * login is theirs too, and the board may show it — with the picture and the profile link a login
 * carries — once a GitHub sign-in has reached the account and proved it (ADR 0208). Settings >
 * Community offers that as a row of its own, and the row goes once the login is the name shown.
 *
 * There is no browser here, so the community function's answers are stood in for, and Identity's
 * cookie is what signs the account in.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { MemoryRouter } from "react-router"

import { CommunitySettings } from "@/components/community-settings"
import { click, findText, json, mount, seedSettings, settle, until } from "./component-kit.tsx"

const USER = "11111111-2222-4333-8444-555555555555"
/** The account as the board holds it: a minted name, and the GitHub login a sign-in proved. */
const MINTED = {
  joined: true,
  login: "gots-4f3a1b",
  via: "google" as const,
  github: "octocat",
  minted: true,
  totals: { today: 0, week: 0, month: 0 },
}
let standing: typeof MINTED = MINTED
/** Whether the board is refusing the next name it is asked for. */
let refusing = false
/** Every name the screen asked the board to show. */
const asked: string[] = []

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
  if (url.pathname === "/.netlify/functions/account") return json({ owner: USER })
  if (url.pathname === "/.netlify/functions/community") {
    const route = url.searchParams.get("route")
    if (route === "me") return json(standing)
    if (route === "name" && method === "POST") {
      const { login } = JSON.parse(String(init?.body ?? "{}")) as { login: string }
      asked.push(login)
      if (refusing) return json({ error: "That name is taken." }, 409)
      standing = { ...standing, login, via: login === standing.github ? "github" : "google" }
      return json(standing)
    }
  }
  return json({ error: "Unauthorized" }, 401)
}) as typeof fetch

/** A session Identity would vouch for, as its cookie carries it. */
function signIn() {
  const exp = Math.floor(Date.now() / 1000) + 3_600
  const payload = Buffer.from(JSON.stringify({ sub: USER, exp })).toString("base64url")
  document.cookie = `nf_jwt=h.${payload}.s`
}

test("the name switches to the GitHub login a sign-in proved, and the row goes with it", async () => {
  signIn()
  await seedSettings({ onboarded: true })
  await settle()
  await mount(
    <MemoryRouter initialEntries={["/settings/community"]}>
      <CommunitySettings />
    </MemoryRouter>,
    async () => {
      await until(async () => Boolean(findText("button", "Name on the board")), "the name row")
      // The board knows which login is this account's, so it offers it beside the name Gots minted.
      const switchRow = findText("button", "Show your GitHub name instead")
      assert.ok(switchRow, "the row offering the GitHub login")
      assert.match(switchRow.textContent ?? "", /octocat/, "and the login it would show")

      await click(switchRow)
      await until(async () => asked.length === 1, "the name to be asked for")
      assert.deepEqual(asked, ["octocat"])

      // Now the login is the name shown, so there is nothing left to switch to — and the name row is
      // still there, which is how the person puts it back.
      await until(
        async () => !findText("button", "Show your GitHub name instead"),
        "the GitHub row to go",
      )
      assert.ok(findText("button", "Name on the board"), "the name row stays")
    },
  )
})

test("a board that refuses the switch says so at the row, and the name stays", async () => {
  signIn()
  refusing = true
  standing = MINTED
  await seedSettings({ onboarded: true })
  await settle()
  await mount(
    <MemoryRouter initialEntries={["/settings/community"]}>
      <CommunitySettings />
    </MemoryRouter>,
    async () => {
      await until(async () => Boolean(findText("button", "Show your GitHub name instead")), "the row")
      const before = asked.length
      await click(findText("button", "Show your GitHub name instead"))
      // The board's own words stand under the row that asked, not in a toast that slides away.
      await until(() => Boolean(findText('[role="alert"]', "That name is taken.")), "the refusal")
      assert.equal(asked.length, before + 1, "one ask")
      // And the name it had is still the name it shows, with the row still offering the login.
      assert.ok(findText("button", "Show your GitHub name instead"), "the row stays")
      assert.ok(findText("button", "Name on the board"), "and so does the name row")
    },
  )
  refusing = false
})
