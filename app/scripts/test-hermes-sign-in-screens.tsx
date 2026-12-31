import assert from "node:assert/strict"
import test, { afterEach, beforeEach } from "node:test"
import { StrictMode, act } from "react"
import { MemoryRouter } from "react-router"

import App from "@/App"
import { LinkHostForm } from "@/components/link-host-form"
import { db } from "@/lib/db"
import { SIGN_IN_WORDS, takeSignInReturn } from "@/lib/hermes-sign-in"
import { click, find, mount, until } from "./component-kit"

const HOST = "https://host.example"
const WEBAPP = "https://hermes.example"
const CODE = "c".repeat(43)

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

/** A Hermes host that offers a sign-in, and links as one with a typed key does. */
function fakeHost(over: Record<string, () => Response> = {}) {
  const asked: { url: string; body?: string; hash: string; key: string | null }[] = []
  let etag = 0
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    asked.push({
      url,
      body: init?.body ? String(init.body) : undefined,
      hash: location.hash,
      key: new Headers(init?.headers).get("authorization"),
    })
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

const realFetch = globalThis.fetch
async function clearDevice() {
  localStorage.clear()
  await db.profiles.clear()
  await db.settings.clear()
}
beforeEach(clearDevice)
afterEach(async () => {
  globalThis.fetch = realFetch
  history.replaceState(null, "", "/")
  await clearDevice()
})

const words = () => document.body.textContent ?? ""
const button = (name: string) =>
  [...document.querySelectorAll("button")].find((one) => one.textContent?.trim() === name) ?? null
const alert = () => find('[role="alert"]')?.textContent ?? ""
/** A message as it is drawn: its commands are set in code type, without their backticks. */
const drawn = (message: string) => message.replaceAll("`", "")

async function type(label: string, value: string) {
  const field = find(`input[aria-label="${label}"]`) as HTMLInputElement
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value)
    field.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

const app = (path: string) => (
  <StrictMode>
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>
  </StrictMode>
)

/** Types the host, presses Sign in with Hermes, and answers the state the page is opened with. */
async function startSignIn() {
  let state = ""
  await mount(<LinkHostForm />, async () => {
    await type("Host address", "host.example")
    await click(button("Sign in with Hermes"))
    await until(() => Boolean(find("a[href]")), "the sign-in page can be opened")
    assert.ok(words().includes(WEBAPP), "the address it opens is shown")
    const page = new URL(find("a[href]")!.getAttribute("href")!)
    assert.equal(`${page.origin}${page.pathname}`, `${WEBAPP}/login`)
    const opened = new URL(page.searchParams.get("next")!, page).searchParams
    assert.equal(opened.get("return_to"), `${location.origin}/link/return`)
    state = opened.get("state")!
  })
  return state
}

/** The browser arriving back from the host's page. */
function comeBack(state: string, url = HOST) {
  const values = new URLSearchParams({ code: CODE, state, url })
  history.replaceState(null, "", `/link/return#${values}`)
}

const trades = (asked: { url: string }[]) =>
  asked.filter(({ url }) => url.endsWith("/signin/trade"))

test("a Hermes sign-in links the host", async () => {
  const asked = fakeHost()
  comeBack(await startSignIn())
  takeSignInReturn()
  assert.equal(location.hash, "", "the code leaves the address bar before the app draws")

  await mount(app("/link/return"), async () => {
    await until(() => words().includes("Open Gots"), "a new device goes on to meet its bot")
  })

  assert.equal(trades(asked).length, 1, "a double render trades once")
  assert.ok(trades(asked)[0].url.startsWith(`${HOST}/api/plugins/gots/`))
  assert.ok(
    asked.every(({ hash }) => !hash),
    "no request goes out with the code in the address bar",
  )
  const [bot] = await db.profiles.toArray()
  assert.deepEqual([bot.baseUrl, bot.apiKey], [`${HOST}/v1`, "host-key"])
  assert.equal(localStorage.getItem("gots-next:hermes-sign-in"), null)
  assert.ok(
    !Object.entries({ ...localStorage }).some(([, value]) => String(value).includes(CODE)),
    "the code is not kept",
  )
})

test("each reason has its own message", async () => {
  for (const reason of ["no_sign_in", "webapp_off"] as const) {
    fakeHost({ "/signin/webapp": () => json({ reason }) })
    await mount(<LinkHostForm />, async () => {
      await type("Host address", HOST)
      await click(button("Sign in with Hermes"))
      await until(() => alert() === drawn(SIGN_IN_WORDS[reason]), `${reason} is said`)
      assert.equal(find("a[href]"), null, "there is nothing to open")
      assert.equal(button("Sign in with Hermes")?.disabled, false, "and it can be tried again")

      await type("Host address", "other.example")
      assert.equal(alert(), "", "a new address clears it")
    })
  }
})

test("a browser with no Web Crypto offers no Hermes sign-in", async () => {
  const { subtle } = crypto
  Object.defineProperty(crypto, "subtle", { value: undefined, configurable: true })
  try {
    await mount(<LinkHostForm />, async () => {
      assert.ok(button("Link"))
      assert.equal(button("Sign in with Hermes"), null)
    })
  } finally {
    Object.defineProperty(crypto, "subtle", { value: subtle, configurable: true })
  }
})

test("a return the app did not start links nothing", async () => {
  const asked = fakeHost()
  comeBack("s".repeat(43))

  await mount(app("/link/return"), async () => {
    await until(() => alert() === SIGN_IN_WORDS.start_again, "the person is told to start again")
    assert.ok(button("Go to Gots"))
  })

  assert.equal(location.hash, "")
  assert.equal(asked.length, 0, "no request is made")
  assert.equal(await db.profiles.count(), 0)
})

test("leaving a stranger's return keeps the sign-in this device is waiting on", async () => {
  fakeHost()
  await startSignIn()
  comeBack("s".repeat(43))

  await mount(app("/link/return"), async () => {
    await until(() => Boolean(button("Go to Gots")), "the return is refused")
    await click(button("Go to Gots"))
  })

  assert.ok(localStorage.getItem("gots-next:hermes-sign-in"))
})

test("a different host address asks first", async () => {
  const asked = fakeHost()
  comeBack(await startSignIn(), "https://elsewhere.example")

  await mount(app("/link/return"), async () => {
    await until(() => Boolean(button("Send code")), "it asks")
    assert.ok(words().includes(HOST) && words().includes("https://elsewhere.example"))
    await click(button("Cancel"))
  })
  assert.equal(trades(asked).length, 0, "cancelling sends nothing")
  assert.equal(localStorage.getItem("gots-next:hermes-sign-in"), null)

  comeBack(await startSignIn(), "https://elsewhere.example")
  await mount(app("/link/return"), async () => {
    await until(() => Boolean(button("Send code")), "it asks again")
    await click(button("Send code"))
    await until(() => words().includes("Open Gots"), "the host links")
  })
  assert.ok(trades(asked)[0].url.startsWith(`${HOST}/`), "the code goes to the typed address")
  assert.ok(asked.every(({ url }) => !url.includes("elsewhere.example")))
})

test("a host that refuses the link says why and offers a way on", async () => {
  fakeHost({ "/info": () => new Response("{}", { status: 401 }) })
  comeBack(await startSignIn())

  await mount(app("/link/return"), async () => {
    await until(() => Boolean(button("Go to Gots")) && alert() !== "", "the refusal is shown")
  })
  assert.equal(await db.profiles.count(), 0)
})

test("the desktop app opens the sign-in page with the shell, and says when it can't", async () => {
  fakeHost()
  const invoked: [string, unknown][] = []
  let opens = true
  const shell = globalThis as { __TAURI_INTERNALS__?: unknown }
  shell.__TAURI_INTERNALS__ = {
    invoke: async (command: string, args: unknown) => {
      invoked.push([command, args])
      if (!opens) throw new Error("no browser")
    },
  }
  try {
    await mount(<LinkHostForm />, async () => {
      await type("Host address", HOST)
      await click(button("Sign in with Hermes"))
      await until(() => Boolean(button("Open sign-in page")), "the sign-in page can be opened")
      assert.equal(find("a[href]"), null, "nothing would open it in the app's own window")

      await click(button("Open sign-in page"))
      const [command, args] = invoked[0]
      assert.equal(command, "plugin:opener|open_url")
      const page = new URL((args as { url: string }).url)
      const opened = new URL(page.searchParams.get("next")!, page).searchParams
      assert.equal(opened.get("return_to"), "gots://link")
      assert.equal(alert(), "")

      opens = false
      await click(button("Open sign-in page"))
      assert.equal(alert(), SIGN_IN_WORDS.no_browser)
      assert.ok(button("Open sign-in page"), "and it can be tried again")

      opens = true
      await click(button("Open sign-in page"))
      assert.equal(alert(), "")
    })
  } finally {
    delete shell.__TAURI_INTERNALS__
  }
})
