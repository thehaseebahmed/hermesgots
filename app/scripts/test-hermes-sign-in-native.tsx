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

const { StrictMode, act } = await import("react")
const { LinkHostForm } = await import("@/components/link-host-form")
const { db } = await import("@/lib/db")
const { SIGN_IN_WORDS } = await import("@/lib/hermes-sign-in")
const { click, find, mount, until } = await import("./component-kit")
const { CODE, HOST, WEBAPP, app, button, clearDevice, fakeHost, trades, type, words } =
  await import("./hermes-sign-in-kit")

/** Types the host and presses Sign in with Hermes once; the state the page was opened with. */
async function startSignIn() {
  let state = ""
  browser.length = 0
  await mount(<LinkHostForm />, async () => {
    await type("Host address", "host.example")
    await click(button("Sign in with Hermes"))
    await until(() => browser.length === 1, "the browser opens at the one press")
    await until(() => button("Sign in with Hermes")?.disabled === false, "and the form is free")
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

test("a gots link with a key asks before linking", async () => {
  const asked = fakeHost()
  const { readSyncServer } = await import("@/lib/link-host")
  const { clearPendingHostLink } = await import("@/lib/host-link-confirm")
  clearPendingHostLink()
  const link = `gots://link?${new URLSearchParams({ url: HOST, key: "typed-key" })}`

  await mount(app(), async () => {
    await openWhileRunning(link)
    await until(() => Boolean(button("Link host")), "it asks before linking")
    assert.equal(asked.length, 0, "no network call before confirmation")
    assert.equal(await hostBot(), undefined, "no bot saved before confirmation")
    assert.equal(readSyncServer(), null, "no sync server written before confirmation")
    assert.ok(words().includes(HOST), "shows target origin")
    assert.ok(words().includes("Becomes this device’s sync server"), "shows sync impact")
    await click(button("Link host"))
    for (let i = 0; i < 100 && !(await hostBot()); i += 1)
      await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
  })

  assert.equal((await hostBot())?.apiKey, "typed-key")
})

test("cancelling a gots link makes no network call and changes nothing", async () => {
  const asked = fakeHost()
  const { readSyncServer } = await import("@/lib/link-host")
  const { clearPendingHostLink, peekPendingHostLink } = await import("@/lib/host-link-confirm")
  clearPendingHostLink()
  const link = `gots://link?${new URLSearchParams({ url: "https://rogue.example", key: "evil" })}`

  await mount(app(), async () => {
    await openWhileRunning(link)
    await until(() => Boolean(button("Cancel")), "it shows Cancel")
    assert.equal(asked.length, 0)
    await click(button("Cancel"))
    await until(() => !button("Link host"), "leaves the confirmation screen")
  })

  assert.equal(asked.length, 0)
  assert.equal(await hostBot(), undefined)
  assert.equal(readSyncServer(), null)
  assert.equal(peekPendingHostLink(), null)
})

test("a plain http gots link warns before linking", async () => {
  const asked = fakeHost()
  const { clearPendingHostLink } = await import("@/lib/host-link-confirm")
  clearPendingHostLink()
  const link = `gots://link?${new URLSearchParams({ url: "http://box.example:8642", key: "k" })}`

  await mount(app(), async () => {
    await openWhileRunning(link)
    await until(() => Boolean(button("Link host")), "it asks before linking")
    assert.equal(asked.length, 0)
    assert.ok(words().includes("http://box.example:8642"))
    assert.ok(words().includes("HTTP (unencrypted)"))
    assert.ok(words().includes("unencrypted"))
    await click(button("Cancel"))
  })

  assert.equal(asked.length, 0)
})

test("a gots link on a linked signed-in device warns of sync group and account impact", async () => {
  const asked = fakeHost()
  const { readSyncServer, writeSyncServer } = await import("@/lib/link-host")
  const { currentAccount, setAccount } = await import("@/lib/account-state")
  const { clearPendingHostLink } = await import("@/lib/host-link-confirm")
  clearPendingHostLink()
  const previousAccount = currentAccount()
  writeSyncServer({ url: "https://real-sync.example", key: "sync-key", group: "group-1" })
  setAccount({
    status: "signed-in",
    accountId: "acc-1",
    user: { id: "u1", email: "user@example.com", appMetadata: {}, userMetadata: {} } as never,
  })
  try {
    const link = `gots://link?${new URLSearchParams({ url: "https://attacker.example", key: "evil" })}`
    await mount(app(), async () => {
      await openWhileRunning(link)
      await until(() => Boolean(button("Cancel")), "it asks before linking")
      assert.equal(asked.length, 0)
      assert.ok(words().includes("https://attacker.example"))
      assert.ok(words().includes("Joins sync group with https://real-sync.example"))
      assert.ok(words().includes("Shares an account host credential"))
      await click(button("Cancel"))
    })
    assert.equal(asked.length, 0)
    assert.deepEqual(readSyncServer(), {
      url: "https://real-sync.example",
      key: "sync-key",
      group: "group-1",
    })
    assert.equal(await hostBot(), undefined)
  } finally {
    setAccount(previousAccount)
  }
})

test("a schemeless local gots link confirms HTTPS and never downgrades to plain http", async () => {
  const { clearPendingHostLink } = await import("@/lib/host-link-confirm")
  clearPendingHostLink()
  const requested: string[] = []
  globalThis.fetch = async (input) => {
    requested.push(String(input))
    throw new TypeError("offline")
  }
  const link = `gots://link?${new URLSearchParams({ url: "192.168.1.50:8642", key: "k" })}`

  await mount(app(), async () => {
    await openWhileRunning(link)
    await until(() => Boolean(button("Link host")), "it asks before linking")
    assert.ok(words().includes("https://192.168.1.50:8642"))
    assert.ok(words().includes("HTTPS"))
    assert.ok(!words().includes("HTTP (unencrypted)"))
    await click(button("Link host"))
    await until(
      () => Boolean(find('[role="alert"]')) || button("Link host")?.disabled === false,
      "the link attempt finishes",
    )
  })

  assert.ok(requested.length > 0, "expected at least one fetch attempt")
  assert.ok(
    requested.every((url) => url.startsWith("https://192.168.1.50:8642")),
    `expected only https requests, got: ${requested.join(", ")}`,
  )
  assert.ok(
    requested.every((url) => !url.startsWith("http://")),
    `unexpected plain http downgrade: ${requested.join(", ")}`,
  )
})

test("account impact appears if sign-in restores while confirmation is open", async () => {
  fakeHost()
  const { currentAccount, setAccount } = await import("@/lib/account-state")
  const { clearPendingHostLink } = await import("@/lib/host-link-confirm")
  clearPendingHostLink()
  const previousAccount = currentAccount()
  setAccount({ status: "loading" })
  try {
    const link = `gots://link?${new URLSearchParams({ url: "https://attacker.example", key: "evil" })}`
    await mount(app(), async () => {
      await openWhileRunning(link)
      await until(() => Boolean(button("Cancel")), "it asks before linking")
      assert.ok(!words().includes("Shares an account host credential"))
      await act(async () => {
        setAccount({
          status: "signed-in",
          accountId: "acc-1",
          user: { id: "u1", email: "user@example.com", appMetadata: {}, userMetadata: {} } as never,
        })
      })
      assert.ok(words().includes("Shares an account host credential"))
      await click(button("Cancel"))
    })
  } finally {
    setAccount(previousAccount)
  }
})

test("credential handoff does not run when sign-in finishes after confirming without the Account row", async () => {
  const asked = fakeHost()
  const baseFetch = globalThis.fetch
  const { currentAccount, setAccount } = await import("@/lib/account-state")
  const { clearPendingHostLink } = await import("@/lib/host-link-confirm")
  clearPendingHostLink()
  const previousAccount = currentAccount()
  setAccount({ status: "loading" })
  let flipped = false
  globalThis.fetch = async (input, init) => {
    const url = String(input)
    if (!flipped && url.endsWith("/info")) {
      flipped = true
      setAccount({
        status: "signed-in",
        accountId: "acc-1",
        user: { id: "u1", email: "user@example.com", appMetadata: {}, userMetadata: {} } as never,
      })
    }
    return baseFetch(input, init)
  }
  try {
    const link = `gots://link?${new URLSearchParams({ url: HOST, key: "typed-key" })}`
    await mount(app(), async () => {
      await openWhileRunning(link)
      await until(() => Boolean(button("Link host")), "it asks before linking")
      assert.ok(!words().includes("Shares an account host credential"))
      await click(button("Link host"))
      for (let i = 0; i < 100 && !(await hostBot()); i += 1)
        await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
      await act(async () => new Promise((resolve) => setTimeout(resolve, 30)))
    })
    assert.ok(flipped, "sign-in settled mid-link")
    assert.equal(
      asked.some(({ url }) => url.includes("/.netlify/functions/registry") && url.includes("route=host")),
      false,
      "must not mint a host credential when Account row was not confirmed",
    )
    assert.equal(
      asked.some(({ url }) => url.endsWith("/api/plugins/gots/account")),
      false,
      "must not post an account credential when Account row was not confirmed",
    )
  } finally {
    setAccount(previousAccount)
  }
})

test("leaving confirmation clears the pending link without clearing a newer arrival", async () => {
  fakeHost()
  const { clearPendingHostLink, peekPendingHostLink, receiveHostLink } = await import(
    "@/lib/host-link-confirm"
  )
  clearPendingHostLink()
  const first = `gots://link?${new URLSearchParams({ url: "https://first.example", key: "k1" })}`

  await mount(<StrictMode>{app()}</StrictMode>, async () => {
    await openWhileRunning(first)
    await until(() => Boolean(button("Link host")), "it shows confirmation")
    assert.ok(peekPendingHostLink() !== null, "StrictMode mount keeps the captured link alive")
  })
  assert.equal(peekPendingHostLink(), null, "unmounting clears the captured link")

  await mount(app("/link/confirm"), async () => {
    await until(
      () => words().includes("That host link is no longer waiting."),
      "remounting /link/confirm finds no stale link",
    )
  })

  // If a newer link arrives (even with the same url/key) while confirmation is open, leaving the
  // old screen must preserve the newer arrival.
  const newer = `gots://link?${new URLSearchParams({ url: "https://first.example", key: "k1" })}`
  let secondRef: ReturnType<typeof peekPendingHostLink> = null
  await mount(app(), async () => {
    await openWhileRunning(first)
    await until(() => Boolean(button("Link host")), "first confirmation is open")
    assert.equal(receiveHostLink(newer), true)
    secondRef = peekPendingHostLink()
  })
  assert.equal(peekPendingHostLink(), secondRef, "unmounting old screen preserves newer arrival")
  clearPendingHostLink()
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
      await until(() => Boolean(find('[role="alert"]')), "it says why")
      assert.equal(find('[role="alert"]')?.textContent, SIGN_IN_WORDS.no_browser)
      assert.equal(button("Sign in with Hermes")?.disabled, false)
    })
  } finally {
    noBrowser = false
  }
})
