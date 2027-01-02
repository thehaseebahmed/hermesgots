/**
 * Settings › Account: sign-in hands linked bots their host credentials, the signed-in profile and
 * its orphaned-documents prompt draw, an Identity session revokes every account host and clears
 * each linked bot's stored credential, sign-out removes only this device while the last device
 * disconnects the account's hosts, and a refused answer leaves the account signed in.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { act } from "react"

import { AccountSettings } from "@/components/account-settings"
import { SettingsList, SettingsPage } from "@/screens/settings-place"
import { db, type Profile } from "@/lib/db"
import { getSettings, saveSettings } from "@/lib/device-settings"
import { currentAccount, refreshAccount, startAccountSession } from "@/lib/account-session"
import { click, find, mount, settle, until } from "./component-kit"

const realFetch = globalThis.fetch

interface Call {
  url: string
  method: string
  body: unknown
}

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url")

function token(user: { name: string; email: string; picture?: string }) {
  const now = Math.floor(Date.now() / 1000)
  return [
    b64({ alg: "HS256" }),
    b64({
      sub: "u1",
      email: user.email,
      exp: now + 3600,
      user_metadata: {
        full_name: user.name,
        ...(user.picture ? { avatar_url: user.picture } : {}),
      },
      app_metadata: { provider: "github" },
    }),
    "sig",
  ].join(".")
}

const USER = { name: "Ada Lovelace", email: "ada@example.com", picture: "https://pictures.example/ada.png" }

function clearCookie() {
  document.cookie = "nf_jwt=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT"
  document.cookie = "nf_refresh=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT"
}

function signedInCookie(user = USER) {
  document.cookie = `nf_jwt=${encodeURIComponent(token(user))}; path=/`
}

/** The saved session `@netlify/identity` keeps in localStorage after a browser sign-in. */
function savedSession(user = USER) {
  const access = token(user)
  return JSON.stringify({
    url: "http://localhost:3000/.netlify/identity",
    token: {
      access_token: access,
      expires_at: Date.now() + 3600_000,
      expires_in: 3600,
      refresh_token: "r1",
      token_type: "bearer",
    },
    audience: "",
    id: "u1",
    email: user.email,
    user_metadata: { full_name: user.name, avatar_url: user.picture },
    app_metadata: { provider: "github" },
  })
}

const profile = (id: string, name: string, host: string): Profile => ({
  id,
  name,
  baseUrl: `https://${host}/v1`,
  apiKey: `key-${id}`,
  model: "hermes-agent",
  botId: id,
  hermesProfile: "default",
  createdAt: 1,
  updatedAt: 1,
})

interface Server {
  calls: Call[]
  orphan: boolean
  refuseRevoke: boolean
  inherited: boolean
  owner?: string
}

function server(state: Omit<Server, "calls" | "orphan" | "refuseRevoke" | "inherited">): Server {
  return { calls: [], orphan: false, refuseRevoke: false, inherited: false, ...state }
}

function install(state: Server) {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = (init?.method ?? "GET").toUpperCase()
    let body: unknown
    if (typeof init?.body === "string") {
      try {
        body = JSON.parse(init.body)
      } catch {
        body = init.body
      }
    }
    state.calls.push({ url, method, body })
    if (url.includes("/.netlify/identity/settings"))
      return json({ external: { github: true, google: true } })
    if (url.includes("/.netlify/identity/user"))
      return json({
        id: "u1",
        email: USER.email,
        user_metadata: { full_name: USER.name, avatar_url: USER.picture },
        app_metadata: { provider: "github" },
      })
    if (url.includes("/.netlify/functions/account") && new URL(url, "http://localhost").searchParams.get("route") === "owner") {
      return json(
        state.orphan
          ? { owner: state.owner ?? "acc-1", orphan: { at: Date.UTC(2026, 9, 1) } }
          : { owner: state.owner ?? "acc-1" },
      )
    }
    if (url.includes("/.netlify/functions/account") && new URL(url, "http://localhost").searchParams.get("route") === "forget")
      return json({ forgotten: 1 })
    if (url.includes("/.netlify/functions/registry") && new URL(url, "http://localhost").searchParams.get("route") === "host") {
      return json({
        hostId: "3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b",
        token: `mh_${"a".repeat(48)}`,
      })
    }
    if (url.includes("/.netlify/functions/registry") && new URL(url, "http://localhost").searchParams.get("route") === "signed-in-devices") {
      return json({
        token: `md_${"d".repeat(48)}`,
        deviceId: (body as { deviceId?: string })?.deviceId,
        accountId: "acc-1",
        devices: 1,
      })
    }
    if (url.includes("/.netlify/functions/registry") && url.includes("route=signed-in-device%2Fsignout")) {
      return state.refuseRevoke
        ? json({ error: "Site is busy" }, 500)
        : json({ remaining: 0, disconnected: true, revoked: 2 })
    }
    if (url.includes("/.netlify/functions/registry") && url.includes("route=hosts%2Frevoke")) {
      return state.refuseRevoke
        ? json({ error: "Site is busy" }, 500)
        : json({ revoked: 2 })
    }
    if (url.includes("/.netlify/functions/registry") && new URL(url, "http://localhost").searchParams.get("route") === "devices")
      return new Response(null, { status: 204 })
    if (url.includes("/api/plugins/gots/account/device"))
      return state.inherited
        ? json({
            object: "gots.account",
            linked: true,
            token: `md_${"d".repeat(48)}`,
            site: "http://localhost:3000",
            deviceId: "device-1",
            accountId: "acc-1",
            profile: {
              accountId: "acc-1",
              name: USER.name,
              email: USER.email,
              pictureUrl: USER.picture,
              provider: "github",
            },
          })
        : json({ object: "gots.account", linked: false })
    if (url.includes("/api/plugins/gots/account")) {
      if (method === "DELETE") return json({ object: "gots.account", linked: false })
      if (method === "POST")
        return json({
          object: "gots.account",
          linked: true,
          hostId: (body as { hostId?: string })?.hostId,
        })
      return json({ object: "gots.account", linked: false, hostId: null, site: null })
    }
    return json({})
  }) as typeof fetch
}

async function clearDevice() {
  localStorage.clear()
  clearCookie()
  await db.profiles.clear()
  await db.conversations.clear()
  await db.settings.clear()
}

afterEach(async () => {
  globalThis.fetch = realFetch
  await clearDevice()
})

/** Puts the account session on the state the test's server means, through a real read. */
async function settleAccount() {
  startAccountSession()
  await act(async () => {
    await refreshAccount()
  })
  await settle()
}

test("Settings signs in and gives each linked host a credential", async () => {
  await clearDevice()
  await db.profiles.bulkPut([profile("p1", "Hermes", "one.example"), profile("p2", "Scout", "two.example")])
  const state = server({})
  install(state)

  const opened: string[] = []
  await mount(<SettingsList onOpen={(id) => opened.push(id)} />, async () => {
    await until(
      () => Boolean([...document.querySelectorAll("button")].find((one) => one.textContent?.includes("Sign in with GitHub"))),
      "Settings offers sign-in inline",
    )
    const buttons = [...document.querySelectorAll("button")].map((one) => one.textContent?.trim())
    assert.ok(buttons.includes("Sign in with Google"), "one button per enabled provider")
    assert.ok(buttons.includes("Sign in with GitHub"), "the enabled provider has its own button")
    await click(
      [...document.querySelectorAll("button")].find((one) => one.textContent?.includes("Sign in with GitHub")) ?? null,
    )
    assert.ok(localStorage.getItem("gots-next:account-sign-in"), "sign-in marks the returned session")
    assert.deepEqual(opened, [], "signing in starts in the Settings card, not a separate Account page")

    signedInCookie()
    await settleAccount()
    await until(
      () =>
        Boolean(
          [...document.querySelectorAll("button")].find(
            (one) => one.textContent?.includes("Account") && one.textContent?.includes("ada@example.com"),
          ),
        ),
      "Settings shows the signed-in Account row",
    )
    assert.equal(
      [...document.querySelectorAll("button")].some((one) => one.textContent?.includes("Sign in with GitHub")),
      false,
      "the Sign in card gives way to the Account group",
    )
  })

  const accounts = state.calls.filter(
    (one) => one.url.includes("/api/plugins/gots/account") && !one.url.includes("/account/device"),
  )
  assert.equal(
    accounts.filter((one) => one.method === "GET").length,
    2,
    "each linked host is read for a credential first",
  )
  const mints = state.calls.filter((one) => one.url.includes("route=host"))
  assert.equal(mints.length, 2, "each linked bot profile mints its own credential")
  assert.ok(mints.every((one) => one.method === "POST" && typeof one.body === "object"))
  const stored = accounts.filter((one) => one.method === "POST")
  assert.equal(stored.length, 2)
  for (const one of stored) {
    const body = one.body as { site?: unknown; hostId?: unknown; token?: unknown; profile?: unknown }
    assert.equal(body.site, "http://localhost:3000")
    assert.equal(body.hostId, "3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b")
    assert.equal(body.token, `mh_${"a".repeat(48)}`)
    assert.deepEqual(body.profile, {
      accountId: "acc-1",
      name: USER.name,
      email: USER.email,
      pictureUrl: USER.picture,
      provider: "github",
    })
  }
  assert.ok(
    state.calls.some((one) => one.url.includes("route=signed-in-devices") && one.method === "POST"),
    "this signed-in device is enrolled for counting",
  )
})

test("a plain signed-in open mints no host credential", async () => {
  await clearDevice()
  await db.profiles.put(profile("p1", "Hermes", "one.example"))
  signedInCookie()
  const state = server({})
  install(state)
  await settleAccount()
  assert.equal(
    state.calls.some((one) => one.url.includes("/api/plugins/gots/account") || one.url.includes("route=host")),
    false,
    "an existing session opening the app leaves hosts as they were",
  )
})

test("a returning browser user stays signed in", async () => {
  await clearDevice()
  // A closed browser drops its session cookies but keeps the library's saved session in localStorage.
  localStorage.setItem("gotrue.user", savedSession())
  const state = server({})
  install(state)
  await settleAccount()
  assert.equal(currentAccount().status, "signed-in", "the saved browser session still names the user")

  await mount(<SettingsList onOpen={() => undefined} />, async () => {
    await until(
      () =>
        Boolean(
          [...document.querySelectorAll("button")].find(
            (one) => one.textContent?.includes("Account") && one.textContent?.includes("ada@example.com"),
          ),
        ),
      "Settings shows the signed-in Account row",
    )
    assert.equal(
      [...document.querySelectorAll("button")].some((one) => one.textContent?.includes("Sign in with GitHub")),
      false,
      "a returning browser user does not see the Sign in card again",
    )
  })
})

test("signed out, the Account route falls back to Settings with the Sign in card", async () => {
  await clearDevice()
  const state = server({})
  install(state)
  await settleAccount()

  await mount(
    <SettingsPage section="account" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(
        () =>
          document.querySelector("h1")?.textContent === "Settings" &&
          [...document.querySelectorAll("button")].some((one) => one.textContent?.includes("Sign in with GitHub")),
        "the signed-out Account route opens Settings with the inline Sign in card",
      )
      assert.match(document.body.textContent ?? "", /Why should I sign in\?/)
    },
  )
})

test("the Account page shows the signed-in profile and the Forget them prompt", async () => {
  await clearDevice()
  signedInCookie()
  const state = server({})
  state.orphan = true
  install(state)
  await settleAccount()

  await mount(
    <SettingsPage section="account" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(() => (document.body.textContent ?? "").includes("Ada Lovelace"), "the profile draws")
      assert.match(document.body.textContent ?? "", /ada@example\.com/)
      assert.equal(
        find('img[src="https://pictures.example/ada.png"]') !== null,
        true,
        "the profile picture draws",
      )
      assert.match(document.body.textContent ?? "", /Documents from another sign-in/)
      const forget = [...document.querySelectorAll("button")].find(
        (one) => one.textContent?.trim() === "Forget them",
      )
      assert.ok(forget, "the orphaned-documents prompt offers Forget them")
      await click(forget ?? null)
      await until(
        () => Boolean(find('[role="alertdialog"]')),
        "the prompt asks once",
      )
      assert.match(document.body.textContent ?? "", /Forget those documents\?/)
      await click(
        [...document.querySelectorAll("button")].find((one) => one.textContent?.trim() === "Forget") ?? null,
      )
      await until(
        () => !(document.body.textContent ?? "").includes("Documents from another sign-in"),
        "the prompt goes once the documents are forgotten",
      )
      assert.ok(
        state.calls.some((one) => one.method === "POST" && one.url.includes("account?route=forget")),
        "forgetting asks the site",
      )
    },
  )
})

test("signing out revokes host credentials and deletes them from linked hosts", async () => {
  await clearDevice()
  await db.profiles.bulkPut([profile("p1", "Hermes", "one.example"), profile("p2", "Scout", "two.example")])
  await saveSettings({ fcm: { device: "device-1", on: true }, pushTransport: "firebase" })
  localStorage.setItem("gots-next:community", JSON.stringify({ joined: true }))
  signedInCookie()
  const state = server({})
  install(state)
  await settleAccount()

  await mount(
    <SettingsPage section="account" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(
        () => Boolean([...document.querySelectorAll("button")].find((one) => one.textContent?.includes("Sign out"))),
        "the signed-in profile draws",
      )
      await click(
        [...document.querySelectorAll("button")].find((one) => one.textContent?.includes("Sign out")) ?? null,
      )
      await until(
        () => Boolean([...document.querySelectorAll("button")].find((one) => one.textContent?.includes("Sign in with GitHub"))),
        "the page returns to sign-in",
      )
    },
  )

  const signOut = state.calls.findIndex(
    (one) => one.method === "POST" && one.url.includes("route=signed-in-device%2Fsignout"),
  )
  assert.ok(signOut >= 0, "this device signs out through the site")
  assert.equal(
    (state.calls[signOut].body as { pushDevice?: unknown })?.pushDevice,
    "device-1",
    "the sign-out call removes this device's push record on the site",
  )
  const deletions = state.calls
    .map((one, index) => ({ one, index }))
    .filter(({ one }) => one.method === "DELETE" && one.url.includes("/api/plugins/gots/account"))
  assert.equal(deletions.length, 2, "each linked host has its stored credential deleted on the last sign-out")
  assert.ok(
    deletions.every(({ index }) => index > signOut),
    "the last device signs out before the hosts are cleared",
  )
  assert.equal(localStorage.getItem("gots-next:community"), null, "the Community cache is cleared")
  assert.equal(document.cookie.includes("nf_jwt="), false, "Identity is logged out")
  const rest = await getSettings()
  assert.equal(rest.fcm?.on, false, "Firebase notifications are turned off for this device")
  assert.equal(rest.pushTransport, "ntfy", "the delivery choice resets to ntfy on sign-out")
})

test("a refused sign-out leaves the account signed in", async () => {
  await clearDevice()
  await db.profiles.put(profile("p1", "Hermes", "one.example"))
  signedInCookie()
  const state = server({})
  state.refuseRevoke = true
  install(state)
  await settleAccount()

  await mount(<AccountSettings />, async () => {
    await until(
      () => Boolean([...document.querySelectorAll("button")].find((one) => one.textContent?.includes("Sign out"))),
      "the signed-in profile draws",
    )
    await click(
      [...document.querySelectorAll("button")].find((one) => one.textContent?.includes("Sign out")) ?? null,
    )
    await until(() => find('[role="alert"]')?.textContent === "Site is busy", "the site's refusal shows")
    assert.ok(
      [...document.querySelectorAll("button")].some((one) => one.textContent?.includes("Sign out")),
      "the account stays signed in",
    )
  })
  assert.equal(
    state.calls.some((one) => one.method === "DELETE" && one.url.includes("/api/plugins/gots/account")),
    false,
    "no host is cleared while the account stays signed in",
  )
  assert.ok(document.cookie.includes("nf_jwt="), "the Identity session is untouched")
})

test("the Account page revokes the account's hosts", async () => {
  await clearDevice()
  await db.profiles.bulkPut([
    profile("p1", "Hermes", "one.example"),
    profile("p2", "Scout", "two.example"),
  ])
  signedInCookie()
  const state = server({})
  install(state)
  await settleAccount()

  const button = (label: string) =>
    [...document.querySelectorAll("button")].find((one) => one.textContent?.trim() === label) ?? null

  await mount(
    <SettingsPage section="account" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(() => button("Revoke hosts") !== null, "the Revoke hosts row draws")
      await click(button("Revoke hosts"))
      await until(() => Boolean(find('[role="alertdialog"]')), "revoking hosts asks once")
      assert.equal(
        document.querySelectorAll('[role="alertdialog"]').length,
        1,
        "one confirmation asks once",
      )
      assert.match(document.body.textContent ?? "", /Revoke all hosts\?/)
      await click(button("Revoke"))
      await until(() => !find('[role="alertdialog"]'), "the prompt closes after revoking")
      await until(
        () =>
          state.calls.some(
            (one) => one.method === "POST" && one.url.includes("route=hosts%2Frevoke"),
          ),
        "revoking calls the registry",
      )
      await until(
        () =>
          state.calls.filter(
            (one) => one.method === "DELETE" && one.url.includes("/api/plugins/gots/account"),
          ).length === 2,
        "both linked hosts clear their stored credential",
      )
      const again = button("Revoke hosts")
      assert.ok(again, "the Revoke hosts row stays on the page")
      assert.equal(
        (again as HTMLButtonElement).disabled,
        false,
        "the row stays usable after revoking",
      )
      await click(again)
      await until(() => Boolean(find('[role="alertdialog"]')), "the row is usable for another press")
      await click(button("Cancel"))
      await until(() => !find('[role="alertdialog"]'), "Cancel closes the prompt")
    },
  )

  const revokes = state.calls.filter(
    (one) => one.method === "POST" && one.url.includes("route=hosts%2Frevoke"),
  )
  assert.equal(revokes.length, 1, "one confirmation sends one revocation")
  assert.deepEqual(revokes[0].body, {}, "the registry is asked to revoke every account host")
  const cleared = state.calls.filter(
    (one) => one.method === "DELETE" && one.url.includes("/api/plugins/gots/account"),
  )
  assert.equal(cleared.length, 2, "both linked bots have their stored credential cleared")
})

test("a host-inherited device session does not draw the Revoke hosts row", async () => {
  await clearDevice()
  await db.profiles.put(profile("p1", "Hermes", "one.example"))
  const state = server({ inherited: true })
  install(state)
  await settleAccount()

  await mount(
    <SettingsPage section="account" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(
        () =>
          Boolean(
            [...document.querySelectorAll("button")].find((one) =>
              one.textContent?.includes("Sign out"),
            ),
          ),
        "the inherited account page draws",
      )
      assert.equal(
        [...document.querySelectorAll("button")].some((one) =>
          one.textContent?.includes("Revoke hosts"),
        ),
        false,
        "a host-inherited device session cannot revoke hosts",
      )
    },
  )
  assert.ok(
    state.calls.some((one) => one.url.includes("/api/plugins/gots/account/device")),
    "the device inherited the account from its host",
  )
})
