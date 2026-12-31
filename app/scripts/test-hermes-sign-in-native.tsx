import assert from "node:assert/strict"
import test from "node:test"

// Read as Android before the app's modules load, with the two plugins a sign-in's return goes
// through: the App plugin that hands the app its links, and the Browser plugin's Custom Tab.
;(globalThis as { androidBridge?: Record<string, never> }).androidBridge = {}

const browser: { method: string; url?: string }[] = []
let launchUrl: string | undefined
let noBrowser = false
const listeners: ((event: { url: string }) => void)[] = []
const promise = (name: string) => ({ name, rtype: "promise" })
;(globalThis as { Capacitor?: unknown }).Capacitor = {
  Plugins: {},
  PluginHeaders: [
    {
      name: "App",
      methods: [
        { name: "addListener", rtype: "callback" },
        promise("removeListener"),
        promise("getLaunchUrl"),
      ],
    },
    { name: "Browser", methods: [promise("open"), promise("close")] },
  ],
  nativePromise: async (plugin: string, method: string, options?: { url?: string }) => {
    if (plugin === "App" && method === "getLaunchUrl")
      return launchUrl ? { url: launchUrl } : undefined
    if (plugin === "Browser") browser.push({ method, url: options?.url })
    if (plugin === "Browser" && method === "open" && noBrowser) throw new Error("no browser")
    return {}
  },
  nativeCallback: (
    plugin: string,
    _method: string,
    options: { eventName: string },
    callback: (event: { url: string }) => void,
  ) => {
    if (plugin === "App" && options.eventName === "appUrlOpen") listeners.push(callback)
    return "1"
  },
}

const { act } = await import("react")
const { LinkHostForm } = await import("@/components/link-host-form")
const { db } = await import("@/lib/db")
const { SIGN_IN_WORDS } = await import("@/lib/hermes-sign-in")
const { click, find, mount, until } = await import("./component-kit")
const { CODE, HOST, WEBAPP, app, button, clearDevice, fakeHost, trades, type, words } =
  await import("./hermes-sign-in-kit")

/** Types the host, signs in, opens the page, and answers the state the page was opened with. */
async function startSignIn() {
  let state = ""
  browser.length = 0
  await mount(<LinkHostForm />, async () => {
    await type("Host address", "host.example")
    await click(button("Sign in with Hermes"))
    await until(() => Boolean(button("Open sign-in page")), "the sign-in page can be opened")
    assert.ok(words().includes(WEBAPP), "the address it opens is shown before leaving")
    assert.equal(find("a[href]"), null, "nothing would open it in the app's own webview")
    assert.equal(browser.length, 0, "nothing opens until the press")
    await click(button("Open sign-in page"))
    assert.deepEqual(
      browser.map(({ method }) => method),
      ["open"],
    )
    const page = new URL(browser[0].url!)
    assert.equal(`${page.origin}${page.pathname}`, `${WEBAPP}/login`)
    const opened = new URL(page.searchParams.get("next")!, page).searchParams
    assert.equal(opened.get("return_to"), "gots://link")
    state = opened.get("state")!
  })
  return state
}

/** The link the host's page sends the browser to (`signin.grant` in the plugin). */
const returnLink = (state: string, over: Record<string, string> = {}) =>
  `gots://link?${new URLSearchParams({ code: CODE, state, url: HOST, ...over })}`

const realFetch = globalThis.fetch
test.beforeEach(clearDevice)
test.afterEach(async () => {
  globalThis.fetch = realFetch
  launchUrl = undefined
  await clearDevice()
})

// First, since the app reads the address that started it once.
test("a gots link with a code links the host", async () => {
  const asked = fakeHost()
  launchUrl = returnLink(await startSignIn())

  await mount(app(), async () => {
    await until(() => words().includes("Open Gots"), "a new device goes on to meet its bot")
  })

  assert.equal(trades(asked).length, 1)
  assert.ok(trades(asked)[0].url.startsWith(`${HOST}/api/plugins/gots/`))
  assert.ok(
    browser.some(({ method }) => method === "close"),
    "the Custom Tab is closed",
  )
  const [bot] = await db.profiles.toArray()
  assert.deepEqual([bot.baseUrl, bot.apiKey], [`${HOST}/v1`, "host-key"])
  assert.ok(
    !Object.entries({ ...localStorage, ...sessionStorage }).some(([, value]) =>
      String(value).includes(CODE),
    ),
    "the code is not kept",
  )
})

async function openWhileRunning(url: string) {
  await act(async () => listeners[0]({ url }))
}

const hostBot = async () => (await db.profiles.toArray()).find(({ id }) => id === `host:${HOST}`)

test("a gots link with a code links the host while the app is open", async () => {
  const asked = fakeHost()
  const state = await startSignIn()

  await mount(app(), async () => {
    await until(() => words().includes("Link"), "first run is drawn")
    await openWhileRunning(returnLink(state))
    await until(() => words().includes("Open Gots"), "a new device goes on to meet its bot")
  })

  assert.equal(trades(asked).length, 1)
  assert.equal((await hostBot())?.apiKey, "host-key")
})

/** A device that finished first run with a bot of its own. */
async function setUpDevice() {
  await db.settings.put({ key: "setupDone", value: true })
  await db.profiles.put({
    id: "host:https://first.example",
    name: "First",
    baseUrl: "https://first.example/v1",
    apiKey: "first-key",
    model: "hermes-agent",
    botId: "bubble",
    createdAt: 1,
    updatedAt: 1,
  })
}

test("a gots link with a code links another host once setup is done", async () => {
  await setUpDevice()
  const asked = fakeHost()
  const state = await startSignIn()

  await mount(app(), async () => {
    await openWhileRunning(returnLink(state))
    await until(() => trades(asked).length === 1, "the code is traded")
    await until(() => asked.some(({ url }) => url.endsWith("/info")), "the host is checked")
    for (let i = 0; i < 100 && !(await hostBot()); i += 1)
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
  })

  assert.equal((await hostBot())?.apiKey, "host-key")
})

// Capacitor hands a cold app its launch link twice: as that address, and as an `appUrlOpen`.
test("a return handed over twice trades once and still succeeds", async () => {
  const asked = fakeHost()
  const link = returnLink(await startSignIn())

  await mount(app(), async () => {
    await openWhileRunning(link)
    await until(() => words().includes("Open Gots"), "the host links")
    await openWhileRunning(link)
    await until(() => words().includes("Open Gots"), "and still has")
    assert.equal(find('[role="alert"]'), null)
  })

  assert.equal(trades(asked).length, 1)
})

test("a stranger's link links nothing, and the real return still does", async () => {
  const asked = fakeHost()
  const state = await startSignIn()
  const before = asked.length
  // With a key beside its code, which alone would link whatever it names without a question.
  const strangers = returnLink("s".repeat(43), { url: "https://evil.example", key: "evil-key" })

  await mount(app(), async () => {
    await openWhileRunning(strangers)
    await until(() => words().includes("Start the sign-in again"), "it is refused")
    assert.equal(asked.length, before, "no request is made")
    assert.equal(await db.profiles.count(), 0)

    await openWhileRunning(returnLink(state))
    await until(() => words().includes("Open Gots"), "the sign-in this device started goes on")
  })

  assert.equal((await hostBot())?.apiKey, "host-key")
  assert.ok(asked.every(({ url }) => !url.includes("evil.example")))
})

/** A host that holds each trade until `answer` is called. */
function slowTrade() {
  const asked = fakeHost()
  const host = globalThis.fetch
  let answer = () => {}
  const gate = new Promise<void>((resolve) => (answer = resolve))
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await host(input, init)
    if (String(input).endsWith("/signin/trade")) await gate
    return response
  }) as typeof fetch
  return { asked, answer: () => answer() }
}

const strangersLink = () => returnLink("s".repeat(43), { url: "https://evil.example" })

test("a stranger's link leaves a sign-in that is being traded alone", async () => {
  const { asked, answer } = slowTrade()
  const link = returnLink(await startSignIn())

  await mount(app(), async () => {
    await openWhileRunning(link)
    await until(() => trades(asked).length === 1, "the code is being traded")
    await openWhileRunning(strangersLink())
    assert.equal(find('[role="alert"]'), null, "it does not take the screen")
    answer()
    await until(() => words().includes("Open Gots"), "the host links")
  })

  assert.equal((await hostBot())?.apiKey, "host-key")
})

test("a stranger's link leaves the question on the screen", async () => {
  const asked = fakeHost()
  const state = await startSignIn()

  await mount(app(), async () => {
    await openWhileRunning(returnLink(state, { url: "https://elsewhere.example" }))
    await until(() => Boolean(button("Send code")), "it asks")
    await openWhileRunning(strangersLink())
    await until(() => Boolean(button("Send code")), "it still asks")
    assert.equal(find('[role="alert"]'), null)
    await click(button("Send code"))
    await until(() => words().includes("Open Gots"), "the host links")
  })

  assert.ok(trades(asked)[0].url.startsWith(`${HOST}/`))
})

test("a gots link with only a key still links", async () => {
  fakeHost()
  const link = `gots://link?${new URLSearchParams({ url: HOST, key: "typed-key" })}`

  await mount(app(), async () => {
    await openWhileRunning(link)
    for (let i = 0; i < 100 && !(await hostBot()); i += 1)
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
  })

  assert.equal((await hostBot())?.apiKey, "typed-key")
})

test("another host address asks first in the app too", async () => {
  const asked = fakeHost()
  const state = await startSignIn()

  await mount(app(), async () => {
    await openWhileRunning(returnLink(state, { url: "https://elsewhere.example" }))
    await until(() => Boolean(button("Send code")), "it asks")
    assert.ok(words().includes(HOST) && words().includes("https://elsewhere.example"))
    assert.equal(trades(asked).length, 0)
    await click(button("Send code"))
    await until(() => words().includes("Open Gots"), "the host links")
  })

  assert.ok(trades(asked)[0].url.startsWith(`${HOST}/`), "the code goes to the typed address")
  assert.ok(asked.every(({ url }) => !url.includes("elsewhere.example")))
})

test("a phone with no browser to open says so and stays on the form", async () => {
  fakeHost()
  noBrowser = true
  try {
    await mount(<LinkHostForm />, async () => {
      await type("Host address", HOST)
      await click(button("Sign in with Hermes"))
      await until(() => Boolean(button("Open sign-in page")), "the sign-in page can be opened")
      await click(button("Open sign-in page"))
      assert.equal(find('[role="alert"]')?.textContent, SIGN_IN_WORDS.no_browser)
      assert.ok(button("Open sign-in page"))
    })
  } finally {
    noBrowser = false
  }
})
