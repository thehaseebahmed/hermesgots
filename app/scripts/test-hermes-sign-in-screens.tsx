import assert from "node:assert/strict"
import test, { afterEach, beforeEach, type TestContext } from "node:test"
import { act } from "react"

import { LinkHostForm } from "@/components/link-host-form"
import { LinkStep } from "@/components/link-step"
import { db } from "@/lib/db"
import { thisTab } from "@/lib/open-link"
import { SIGN_IN_WORDS, startHermesSignIn, takeSignInReturn } from "@/lib/hermes-sign-in"
import { click, find, mount, pressDown, until } from "./component-kit"
import {
  CODE,
  HOST,
  WEBAPP,
  app,
  button,
  clearDevice,
  fakeHost,
  json,
  offerKeySide,
  trades,
  type,
  words,
} from "./hermes-sign-in-kit"

const realFetch = globalThis.fetch
beforeEach(clearDevice)
afterEach(async () => {
  globalThis.fetch = realFetch
  history.replaceState(null, "", "/")
  await clearDevice()
})

const alert = () => find('[role="alert"]')?.textContent ?? ""
/** A message as it is drawn: its commands are set in code type, without their backticks. */
const drawn = (message: string) => message.replaceAll("`", "")

const signInButton = () => button("Sign in with Hermes")

/** Types the host, presses Sign in with Hermes once, and answers the page this tab leaves for. */
async function startSignIn(t: TestContext) {
  const left = t.mock.method(thisTab, "go", () => {})
  await mount(<LinkHostForm />, async () => {
    await type("Host address", "host.example")
    await click(signInButton())
    await until(() => left.mock.callCount() === 1, "this tab leaves for the sign-in page")
    assert.equal(signInButton()?.disabled, true, "busy until the page is gone")
    await act(async () => void window.dispatchEvent(new Event("pageshow")))
    assert.equal(signInButton()?.disabled, true, "a page shown for the first time changes nothing")
    const restored = Object.assign(new Event("pageshow"), { persisted: true })
    await act(async () => void window.dispatchEvent(restored))
    assert.equal(signInButton()?.disabled, false, "and not once the person comes back to it")
  })
  const page = new URL(left.mock.calls[0].arguments[0])
  assert.equal(`${page.origin}${page.pathname}`, `${WEBAPP}/login`)
  const opened = new URL(page.searchParams.get("next")!, page).searchParams
  assert.equal(opened.get("return_to"), `${location.origin}/link/return`)
  assert.equal(opened.get("host"), HOST)
  left.mock.restore()
  return opened.get("state")!
}

/** The browser arriving back from the host's page. */
function comeBack(state: string, url = HOST) {
  const values = new URLSearchParams({ code: CODE, state, url })
  history.replaceState(null, "", `/link/return#${values}`)
}

test("a Hermes sign-in links the host", async (t) => {
  const asked = fakeHost()
  comeBack(await startSignIn(t))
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

test("a sign-in page this device cannot reach is said in the app", async (t) => {
  const left = t.mock.method(thisTab, "go", () => {})
  fakeHost({
    "/login": () => {
      throw new TypeError("refused")
    },
  })
  await mount(<LinkHostForm />, async () => {
    await type("Host address", HOST)
    await click(button("Sign in with Hermes"))
    await until(() => alert() === drawn(SIGN_IN_WORDS.webapp_unreachable), "it is said")
    assert.equal(left.mock.callCount(), 0, "no tab opens for a page that cannot answer")
    assert.equal(button("Sign in with Hermes")?.disabled, false, "and it can be tried again")
  })
})

const field = (label: string) => find(`input[aria-label="${label}"]`) as HTMLInputElement | null
const OTHER_WAY = "Sign in with API key instead"

/** The buttons of the side on screen, and whether it asks for a key. */
const side = () => ({
  buttons: [...document.querySelectorAll("form button")].map((one) => one.textContent?.trim()),
  key: Boolean(field("API key")),
})
const HERMES_SIDE = { buttons: ["Sign in with Hermes"], key: false }
const OFFERED_HERMES_SIDE = { buttons: ["Sign in with Hermes", OTHER_WAY], key: false }
const KEY_SIDE = { buttons: ["Link", "Sign in with Hermes"], key: true }

test("the form keeps the API key side hidden until five taps on the disabled button", async () => {
  await mount(<LinkHostForm />, async () => {
    assert.equal(button(OTHER_WAY), null, "a fresh form draws no API key link")
    assert.deepEqual(side(), HERMES_SIDE)
    assert.equal(signInButton()?.disabled, true, "the Hermes button is disabled with no address")
    const primary = signInButton()
    for (let tap = 0; tap < 4; tap += 1) await pressDown(primary)
    assert.equal(button(OTHER_WAY), null, "four taps keep the API key link hidden")
    await pressDown(primary)
    assert.deepEqual(side(), OFFERED_HERMES_SIDE, "the fifth tap shows the API key link")
    await click(button(OTHER_WAY))
    assert.deepEqual(side(), KEY_SIDE, "the link opens the API key side")
    await click(button("Sign in with Hermes"))
    assert.deepEqual(side(), OFFERED_HERMES_SIDE, "the key side keeps the way back")
  })
})

test("the form counts taps only while its Hermes button is disabled", async () => {
  await mount(<LinkHostForm />, async () => {
    await type("Host address", HOST)
    assert.equal(signInButton()?.disabled, false, "an address enables the Hermes button")
    for (let tap = 0; tap < 5; tap += 1) await pressDown(signInButton())
    assert.equal(button(OTHER_WAY), null, "taps on the enabled button offer no API key side")
  })
})

test("the form shows one way in at a time and keeps the typed address", async () => {
  fakeHost({ "/signin/webapp": () => json({ reason: "no_sign_in" }) })
  await mount(<LinkHostForm />, async () => {
    assert.deepEqual(side(), HERMES_SIDE)
    await offerKeySide()
    assert.deepEqual(side(), OFFERED_HERMES_SIDE)
    await type("Host address", HOST)

    await click(button(OTHER_WAY))
    assert.deepEqual(side(), KEY_SIDE)
    assert.equal(field("Host address")?.value, HOST)

    await click(button("Sign in with Hermes"))
    assert.deepEqual(side(), OFFERED_HERMES_SIDE, "the link under Link only goes back")
    assert.equal(field("Host address")?.value, HOST)

    await click(button("Sign in with Hermes"))
    await until(() => alert() !== "", "this side's button signs in")
    await click(button(OTHER_WAY))
    assert.equal(alert(), "", "one side's refusal does not follow to the other")
  })
})

/** A host whose answer about signing in waits for `release`. */
function slowHost() {
  let release = () => {}
  const gate = new Promise<void>((done) => (release = done))
  fakeHost()
  const answer = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    if (String(input).endsWith("/signin/webapp")) await gate
    return answer(input, init)
  }
  const settled = () => act(() => new Promise<void>((done) => setTimeout(done, 50)))
  return { release: () => (release(), settled()) }
}

test("the address and the way in hold still while the host is asked", async (t) => {
  const left = t.mock.method(thisTab, "go", () => {})
  const { release } = slowHost()
  await mount(<LinkHostForm />, async () => {
    await offerKeySide()
    await type("Host address", HOST)
    assert.equal(field("Host address")?.readOnly, false)
    await click(signInButton())
    assert.equal(field("Host address")?.readOnly, true)
    assert.equal((button(OTHER_WAY) as HTMLButtonElement).disabled, true)
    await release()
    assert.equal(left.mock.callCount(), 1)
  })
})

test("a form closed while the host is asked leaves for nowhere", async (t) => {
  const left = t.mock.method(thisTab, "go", () => {})
  const { release } = slowHost()
  await mount(<LinkHostForm />, async () => {
    await type("Host address", HOST)
    await click(signInButton())
  })
  await release()
  assert.equal(left.mock.callCount(), 0)
})

test("the form never takes a host linked over https down to http", async (t) => {
  const left = t.mock.method(thisTab, "go", () => {})
  const asked: string[] = []
  globalThis.fetch = async (input) => {
    asked.push(String(input))
    throw new TypeError("refused")
  }
  const address = "localhost:8642"
  for (const scheme of ["http", "https"]) {
    asked.length = 0
    await db.profiles.put({
      id: "held",
      name: "Held",
      baseUrl: `${scheme}://${address}/v1`,
      apiKey: "k",
      model: "",
      createdAt: 1,
      updatedAt: 1,
    })
    await mount(<LinkHostForm />, async () => {
      await type("Host address", address)
      await click(signInButton())
      await until(() => alert() !== "", "nothing answers")
    })
    assert.equal(
      asked.some((url) => url.startsWith("http:")),
      scheme === "http",
      scheme,
    )
  }
  assert.equal(left.mock.callCount(), 0)
})

test("a refusal is tied to the address field", async () => {
  fakeHost({ "/signin/webapp": () => json({ reason: "no_sign_in" }) })
  await mount(<LinkHostForm />, async () => {
    await type("Host address", HOST)
    assert.equal(field("Host address")?.getAttribute("aria-describedby"), null)
    await click(signInButton())
    await until(() => alert() !== "", "it is refused")
    const described = field("Host address")?.getAttribute("aria-describedby")
    assert.equal(document.getElementById(described ?? "")?.getAttribute("role"), "alert")
  })
})

test("a pasted host link fills both and shows the API key side", async () => {
  await mount(<LinkHostForm />, async () => {
    await type("Host address", `gots://link?${new URLSearchParams({ url: HOST, key: "secret" })}`)
    assert.deepEqual(side(), KEY_SIDE)
    assert.deepEqual([field("Host address")?.value, field("API key")?.value], [HOST, "secret"])
  })
})

test("the link command is on the API key side, where the key comes from", async () => {
  const command = () => find('button[aria-label="Copy hermes gots link"]')
  await mount(<LinkStep />, async () => {
    assert.equal(command(), null)
    await offerKeySide()
    await click(button(OTHER_WAY))
    assert.ok(command())
    await click(button("Sign in with Hermes"))
    assert.equal(command(), null)
  })
})

test("a browser with no Web Crypto offers no Hermes sign-in", async () => {
  const { subtle } = crypto
  Object.defineProperty(crypto, "subtle", { value: undefined, configurable: true })
  try {
    await mount(<LinkStep />, async () => {
      assert.deepEqual(
        [...document.querySelectorAll("form button:not([aria-label])")].map((one) =>
          one.textContent?.trim(),
        ),
        ["Link"],
      )
      assert.ok(field("API key"))
      assert.ok(find('button[aria-label="Copy hermes gots link"]'))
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

test("leaving a stranger's return keeps the sign-in this device is waiting on", async (t) => {
  fakeHost()
  await startSignIn(t)
  comeBack("s".repeat(43))

  await mount(app("/link/return"), async () => {
    await until(() => Boolean(button("Go to Gots")), "the return is refused")
    await click(button("Go to Gots"))
  })

  assert.ok(localStorage.getItem("gots-next:hermes-sign-in"))
})

test("a different host address asks first", async (t) => {
  const asked = fakeHost()
  comeBack(await startSignIn(t), "https://elsewhere.example")

  await mount(app("/link/return"), async () => {
    await until(() => Boolean(button("Send code")), "it asks")
    assert.ok(words().includes(HOST) && words().includes("https://elsewhere.example"))
    await click(button("Cancel"))
  })
  assert.equal(trades(asked).length, 0, "cancelling sends nothing")
  assert.equal(localStorage.getItem("gots-next:hermes-sign-in"), null)

  comeBack(await startSignIn(t), "https://elsewhere.example")
  await mount(app("/link/return"), async () => {
    await until(() => Boolean(button("Send code")), "it asks again")
    await click(button("Send code"))
    await until(() => words().includes("Open Gots"), "the host links")
  })
  assert.ok(trades(asked)[0].url.startsWith(`${HOST}/`), "the code goes to the typed address")
  assert.ok(asked.every(({ url }) => !url.includes("elsewhere.example")))
})

test("Cancel gives up only the sign-in on its screen", async (t) => {
  fakeHost()
  comeBack(await startSignIn(t), "https://elsewhere.example")

  await mount(app("/link/return"), async () => {
    await until(() => Boolean(button("Send code")), "it asks")
    // Another tab shares this device's storage, and starts a sign-in of its own.
    await startHermesSignIn("second.example", `${location.origin}/link/return`)
    await click(button("Cancel"))
  })

  assert.match(localStorage.getItem("gots-next:hermes-sign-in") ?? "", /second\.example/)
})

test("a host that refuses the link says why and offers a way on", async (t) => {
  fakeHost({ "/info": () => new Response("{}", { status: 401 }) })
  comeBack(await startSignIn(t))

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
      const press = () => click(button("Sign in with Hermes"))
      const free = () => until(() => button("Sign in with Hermes")?.disabled === false, "free")
      await type("Host address", HOST)
      await press()
      await until(() => invoked.length === 1, "the shell opens the page at the one press")
      await free()
      const [command, args] = invoked[0]
      assert.equal(command, "plugin:opener|open_url")
      const page = new URL((args as { url: string }).url)
      const opened = new URL(page.searchParams.get("next")!, page).searchParams
      assert.equal(opened.get("return_to"), "gots://link")
      assert.equal(alert(), "")

      opens = false
      await press()
      await until(() => alert() === SIGN_IN_WORDS.no_browser, "it says why")
      await free()

      opens = true
      await press()
      await until(() => invoked.length === 3, "and it can be tried again")
      assert.equal(alert(), "")
    })
  } finally {
    delete shell.__TAURI_INTERNALS__
  }
})
