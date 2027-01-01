/**
 * What the two Hermes sign-in screen tests share. It imports the app, so a test that sets up a
 * platform first imports it dynamically, after.
 */
import assert from "node:assert/strict"
import { StrictMode, act } from "react"
import { MemoryRouter } from "react-router"

import App from "@/App"
import { db } from "@/lib/db"
import { find, pressDown } from "./component-kit"

export const HOST = "https://host.example"
export const WEBAPP = "https://hermes.example"
export const CODE = "c".repeat(43)

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

/** A Hermes host that offers a sign-in, and links as one with a typed key does. */
export function fakeHost(over: Record<string, () => Response> = {}) {
  const asked: { url: string; hash: string }[] = []
  let etag = 0
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    asked.push({ url, hash: location.hash })
    const [, own] = Object.entries(over).find(([end]) => url.endsWith(end)) ?? []
    if (own) return own()
    if (url.endsWith("/signin/webapp")) return json({ url: WEBAPP })
    if (url.endsWith("/signin/trade")) return json({ key: "host-key" })
    if (url.endsWith("/info"))
      return json({ profile: "default", display_name: "Hermes", features: ["sync_host"] })
    if (url.endsWith("/sync/group")) return json({ hostId: "host-1", group: "group-1" })
    if (url.includes("/sync/docs/"))
      return init?.method && init.method !== "GET"
        ? json({ etag: `e${++etag}` })
        : new Response(null, { status: 404 })
    return new Response("{}", { status: 404 })
  }) as typeof fetch
  return asked
}

export const trades = (asked: { url: string }[]) =>
  asked.filter(({ url }) => url.endsWith("/signin/trade"))

export async function clearDevice() {
  localStorage.clear()
  await db.profiles.clear()
  await db.settings.clear()
}

export const words = () => document.body.textContent ?? ""
export const button = (name: string) =>
  [...document.querySelectorAll("button")].find((one) => one.textContent?.trim() === name) ?? null

/** Taps the disabled Sign in with Hermes button the five times that offer the API key side. */
export async function offerKeySide() {
  const primary = button("Sign in with Hermes") as HTMLButtonElement | null
  assert.ok(primary, "the Hermes button is on screen")
  assert.equal(primary.disabled, true, "the Hermes button is disabled while the address is empty")
  for (let tap = 0; tap < 5; tap += 1) await pressDown(primary)
}

export async function type(label: string, value: string) {
  const field = find(`input[aria-label="${label}"]`) as HTMLInputElement
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value)
    field.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

export const app = (path = "/") => (
  <StrictMode>
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>
  </StrictMode>
)
