/**
 * Settings account: a linked host signs a new device in without Identity; signing out one device
 * keeps the host credential while another device remains, and a last-device sign-out clears hosts.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { act } from "react"

import { AccountSettings } from "@/components/account-settings"
import { SettingsList, SettingsPage } from "@/screens/settings-place"
import { currentAccount } from "@/lib/account-state"
import { refreshAccount, startAccountSession } from "@/lib/account-session"
import { db, type Profile } from "@/lib/db"
import { saveSettings } from "@/lib/device-settings"
import { click, find, mount, settle, until } from "./component-kit"

const realFetch = globalThis.fetch

interface Call {
  url: string
  method: string
  body: unknown
  authorization: string | null
}

interface Server {
  calls: Call[]
  remaining: number
  disconnected: boolean
}

const profile = (id: string, name: string, host: string): Profile => ({
  id,
  name,
  baseUrl: `https://${host}/v1`,
  apiKey: "host-key",
  model: "hermes-agent",
  botId: id,
  hermesProfile: "default",
  createdAt: 1,
  updatedAt: 1,
})

function install(state: Server) {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = (init?.method ?? "GET").toUpperCase()
    const headers = (init?.headers ?? {}) as Record<string, string>
    let body: unknown
    if (typeof init?.body === "string") {
      try {
        body = JSON.parse(init.body)
      } catch {
        body = init.body
      }
    }
    state.calls.push({
      url,
      method,
      body,
      authorization: headers.Authorization ?? headers.authorization ?? null,
    })
    if (url.includes("/.netlify/identity/settings"))
      return json({ external: { github: true, google: true } })
    if (url.includes("/.netlify/identity/user")) return json({ error: "Not signed in" }, 401)
    if (url.includes("/.netlify/functions/registry") && url.includes("route=signed-in-device%2Fsignout"))
      return json({
        remaining: state.remaining,
        disconnected: state.disconnected,
        revoked: state.disconnected ? 2 : 0,
      })
    if (url.includes("/api/plugins/gots/account/device"))
      return json({
        object: "gots.account",
        linked: true,
        site: "http://localhost:3000",
        hostId: "3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b",
        token: `md_${"d".repeat(48)}`,
        deviceId: (body as { deviceId?: string })?.deviceId,
        accountId: "acc-1",
        profile: {
          name: "Ada Lovelace",
          email: "ada@example.com",
          pictureUrl: "https://pictures.example/ada.png",
          provider: "github",
          accountId: "acc-1",
        },
      })
    if (url.includes("/api/plugins/gots/account")) {
      if (method === "DELETE") return json({ object: "gots.account", linked: false })
      return json({ object: "gots.account", linked: false })
    }
    return json({})
  }) as typeof fetch
  return state
}

async function clearDevice() {
  localStorage.clear()
  document.cookie = "nf_jwt=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT"
  await db.profiles.clear()
  await db.conversations.clear()
  await db.settings.clear()
}

afterEach(async () => {
  globalThis.fetch = realFetch
  await clearDevice()
})

async function inherit() {
  startAccountSession()
  await act(async () => {
    await refreshAccount()
  })
  await settle()
}

const buttonIncluding = (words: string) =>
  [...document.querySelectorAll("button")].find((one) => one.textContent?.includes(words)) ?? null

test("a linked device inherits the signed-in host without Identity", async () => {
  await clearDevice()
  await db.profiles.put(profile("p1", "Hermes", "host.example"))
  const state = install({ calls: [], remaining: 1, disconnected: false })
  await inherit()

  await mount(<SettingsList onOpen={() => undefined} />, async () => {
    await until(() => Boolean(buttonIncluding("Community")), "Settings shows Community while signed in")
    const account = buttonIncluding("Account")
    assert.match(account?.textContent ?? "", /ada@example\.com/)
  })

  await mount(<AccountSettings />, async () => {
    await until(() => (document.body.textContent ?? "").includes("Ada Lovelace"), "the profile draws")
    assert.match(document.body.textContent ?? "", /ada@example\.com/)
    assert.ok(buttonIncluding("Sign out"), "the inherited session can sign out")
  })

  assert.equal(document.cookie.includes("nf_jwt="), false, "Identity was never signed in")
  const enrolled = state.calls.filter((one) => one.url.includes("/api/plugins/gots/account/device"))
  assert.equal(enrolled.length, 1, "the linked host enrols this device once")
  assert.equal(enrolled[0].method, "POST")
  assert.equal(enrolled[0].authorization, "Bearer host-key")
  assert.match(
    String((enrolled[0].body as { deviceId?: unknown })?.deviceId ?? ""),
    /^[A-Za-z0-9_-]{1,64}$/,
  )
})

test("signing out one device keeps the host credential while another remains", async () => {
  await clearDevice()
  await db.profiles.put(profile("p1", "Hermes", "host.example"))
  await saveSettings({ fcm: { device: "push-device-1", on: false } })
  const state = install({ calls: [], remaining: 1, disconnected: false })
  await inherit()
  assert.equal(currentAccount().status, "signed-in")

  await mount(
    <SettingsPage section="account" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(() => Boolean(buttonIncluding("Sign out")), "the signed-in profile draws")
      await click(buttonIncluding("Sign out"))
      await until(() => Boolean(buttonIncluding("Sign in with GitHub")), "the device signs out locally")
    },
  )

  const signOut = state.calls.find((one) => one.method === "POST" && one.url.includes("signout"))
  assert.ok(signOut, "the device signs out through the site")
  assert.equal(signOut.authorization, `Bearer md_${"d".repeat(48)}`, "the device token authenticates it")
  const body = signOut.body as { deviceId?: unknown; pushDevice?: unknown }
  assert.match(String(body.deviceId ?? ""), /^[A-Za-z0-9_-]{1,64}$/)
  assert.equal(body.pushDevice, "push-device-1")
  assert.equal(
    state.calls.some((one) => one.method === "DELETE" && one.url.includes("/api/plugins/gots/account")),
    false,
    "the linked host keeps its credential while another device is signed in",
  )
  assert.equal(localStorage.getItem("gots-next:account-host-opt-out"), "1")
  const before = state.calls.filter((one) => one.url.includes("/api/plugins/gots/account/device")).length
  await act(async () => {
    await refreshAccount()
  })
  await settle()
  assert.equal(
    state.calls.filter((one) => one.url.includes("/api/plugins/gots/account/device")).length,
    before,
    "an explicitly signed-out device does not immediately re-inherit the host",
  )
  assert.equal(currentAccount().status, "signed-out")
})

test("the last device signing out clears the linked host credentials", async () => {
  await clearDevice()
  await db.profiles.put(profile("p1", "Hermes", "host.example"))
  const state = install({ calls: [], remaining: 0, disconnected: true })
  await inherit()
  assert.equal(currentAccount().status, "signed-in")
  assert.equal(
    state.calls.some((one) => one.method === "DELETE" && one.url.includes("/api/plugins/gots/account")),
    false,
    "inherited sign-in leaves the host credential in place",
  )

  await mount(
    <SettingsPage section="account" onOpen={() => undefined} onBack={() => undefined} />,
    async () => {
      await until(() => Boolean(buttonIncluding("Sign out")), "the signed-in profile draws")
      await click(buttonIncluding("Sign out"))
      await until(() => Boolean(buttonIncluding("Sign in with GitHub")), "the page returns to sign-in")
    },
  )

  assert.ok(
    state.calls.some((one) => one.method === "DELETE" && one.url.includes("/api/plugins/gots/account")),
    "the last device clears the linked host's stored credential",
  )
  assert.equal(find('button[aria-label="Sign out"]'), null)
})
