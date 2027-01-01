/**
 * The Mac app's one behaviour in the page: an address another app owns leaves through the shell's
 * opener plugin, because a Tauri webview draws no window a `window.open` or a `target="_blank"`
 * asks for. Every path here is the web's when the shell is not there — the browser tab and the
 * Android app keep what they had.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  checkForUpdate,
  externalFrom,
  isDesktop,
  onDesktopLink,
  openInBrowser,
  openLinksOutside,
  setUpdateChannel,
  setUpdateDeveloper,
  updateChannel,
} from "../src/lib/desktop.ts"

/** A shell that records what it was asked, and answers the way the plugin does. */
function fakeShell(behaviour = () => Promise.resolve()) {
  const calls = []
  return {
    calls,
    invoke(command, args) {
      calls.push({ command, args })
      return behaviour()
    },
  }
}

function withShell(shell, run) {
  const before = globalThis.__TAURI_INTERNALS__
  if (shell) globalThis.__TAURI_INTERNALS__ = shell
  else delete globalThis.__TAURI_INTERNALS__
  try {
    return run()
  } finally {
    if (before === undefined) delete globalThis.__TAURI_INTERNALS__
    else globalThis.__TAURI_INTERNALS__ = before
  }
}

test("a browser tab or the Android app is not the desktop", () => {
  withShell(null, () => assert.equal(isDesktop(), false))
  // The Android app's runtime, which carries no `invoke`.
  withShell({ Capacitor: {} }, () => assert.equal(isDesktop(), false))
  withShell(fakeShell(), () => assert.equal(isDesktop(), true))
})

test("a link is opened by the shell's opener plugin, named as its own API names it", async () => {
  const shell = fakeShell()
  const taken = await withShell(shell, () =>
    openInBrowser("https://github.com/thehaseebahmed/hermesgots/pull/1", shell),
  )
  assert.equal(taken, true)
  assert.deepEqual(shell.calls, [
    {
      command: "plugin:opener|open_url",
      args: { url: "https://github.com/thehaseebahmed/hermesgots/pull/1" },
    },
  ])
})

test("a shell that refused the link answers so, without throwing into the press", async () => {
  const shell = fakeShell(() => Promise.reject(new Error("not allowed")))
  const taken = await withShell(shell, () => openInBrowser("https://example.com", shell))
  assert.equal(taken, false)
})

test("no shell at all is a no-op rather than an error", async () => {
  assert.equal(await withShell(null, () => openInBrowser("https://example.com")), false)
})

test("only a new-tab web link is another app's address", () => {
  assert.equal(externalFrom(null), undefined)
  assert.equal(
    externalFrom({ href: "https://example.com/a", target: "_blank" }),
    "https://example.com/a",
  )
  assert.equal(
    externalFrom({ href: "http://192.168.1.4:8642/x", target: "_blank" }),
    "http://192.168.1.4:8642/x",
  )
  // The opener's default permission grants these two as well, so a reply's mail address and phone
  // number are links that work rather than presses that do nothing.
  assert.equal(externalFrom({ href: "mailto:hi@gots.dev", target: "_blank" }), "mailto:hi@gots.dev")
  assert.equal(externalFrom({ href: "tel:+15551234567", target: "_blank" }), "tel:+15551234567")
  // A route the page draws itself stays the page's, and a scheme the opener refuses is nobody's.
  assert.equal(externalFrom({ href: "https://app.hermesgots.dev/chats", target: "" }), undefined)
  assert.equal(externalFrom({ href: "blob:tauri://localhost/abc", target: "_blank" }), undefined)
  assert.equal(externalFrom({ href: "javascript:alert(1)", target: "_blank" }), undefined)
})

test("a press on a drawn link leaves through the browser, and nothing else is taken", () => {
  const shell = fakeShell()
  const listeners = []
  const doc = {
    addEventListener: (type, listener, capture) => listeners.push({ type, listener, capture }),
    removeEventListener: (type, listener) => {
      const at = listeners.findIndex((one) => one.type === type && one.listener === listener)
      if (at >= 0) listeners.splice(at, 1)
    },
  }
  const anchor = (href, target) => ({ href, target })
  let anchorOf
  withShell(shell, () => {
    const stop = openLinksOutside(doc)
    assert.equal(listeners.length, 1)
    assert.equal(listeners[0].type, "click")
    assert.equal(listeners[0].capture, true, "capture phase, so the page's own handler runs after")

    // A markdown link: another app's address, taken before the page draws a tab it cannot draw.
    anchorOf = anchor("https://github.com/thehaseebahmed/hermesgots", "_blank")
    let prevented = 0
    let stopped = 0
    const preventDefault = () => (prevented += 1)
    const stopPropagation = () => (stopped += 1)
    listeners[0].listener({ target: { closest: () => anchorOf }, preventDefault, stopPropagation })
    assert.equal(prevented, 1)
    // A code row's own handler opens the same address through `openLink`; the press stops here or it
    // opens twice.
    assert.equal(stopped, 1)
    assert.deepEqual(
      shell.calls.map((call) => call.args.url),
      ["https://github.com/thehaseebahmed/hermesgots"],
    )

    // A route the page pushes itself, and a press on nothing: neither is the shell's.
    anchorOf = anchor("https://app.hermesgots.dev/chats", "")
    listeners[0].listener({ target: { closest: () => anchorOf }, preventDefault, stopPropagation })
    listeners[0].listener({ target: null, preventDefault, stopPropagation })
    assert.equal(prevented, 1)
    assert.equal(stopped, 1)
    assert.equal(shell.calls.length, 1)

    stop()
    assert.equal(listeners.length, 0)
  })
})

test("the update channel is the shell's, and nothing outside it", async () => {
  assert.equal(await updateChannel(undefined), undefined, "a browser has no channel")
  const none = fakeShell(() => Promise.resolve(null))
  assert.equal(await updateChannel(none), undefined, "a build without the updater's key has none")
  const latest = fakeShell(() => Promise.resolve("latest"))
  assert.equal(await updateChannel(latest), "latest")
  assert.deepEqual(latest.calls, [{ command: "update_channel", args: undefined }])
  const refused = fakeShell(() => Promise.reject(new Error("no such command")))
  assert.equal(
    await updateChannel(refused),
    undefined,
    "an older shell without the command has none",
  )
})

test("a picked channel goes to the shell by the command's own argument name", async () => {
  const shell = fakeShell()
  await setUpdateChannel("latest", shell)
  assert.deepEqual(shell.calls, [{ command: "set_update_channel", args: { channel: "latest" } }])
  await assert.rejects(setUpdateChannel("stable", undefined))
})

test("Developer settings mirrors the updater flag to the shell by the command's own argument name", async () => {
  const shell = fakeShell()
  await setUpdateDeveloper(true, shell)
  await setUpdateDeveloper(false, shell)
  assert.deepEqual(shell.calls, [
    { command: "set_update_developer", args: { on: true } },
    { command: "set_update_developer", args: { on: false } },
  ])
  assert.equal(await setUpdateDeveloper(true, undefined), undefined, "a browser has no updater")
})

test("a check answers the version it installed, or nothing when this is the channel's build", async () => {
  const installed = fakeShell(() => Promise.resolve("0.2.0"))
  assert.equal(await checkForUpdate(installed), "0.2.0")
  assert.deepEqual(installed.calls, [{ command: "check_for_update", args: undefined }])
  assert.equal(await checkForUpdate(fakeShell(() => Promise.resolve(null))), undefined)
  await assert.rejects(checkForUpdate(fakeShell(() => Promise.reject(new Error("offline")))))
  await assert.rejects(checkForUpdate(undefined), "a browser has nothing to check")
})

test("a gots:// link is taken once: at launch, while it runs, and not again on a reload", async () => {
  const kept = new Map()
  const before = globalThis.sessionStorage
  globalThis.sessionStorage = {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => kept.set(key, value),
  }
  const first = "gots://mcp?url=one"
  const window = globalThis.window
  try {
    /** One load of the page: the shell answers the launch link, and hands over what arrives. */
    const load = async () => {
      let arrive
      const shell = {
        transformCallback: (callback) => {
          arrive = callback
          return 1
        },
        invoke: async (command) => (command === "plugin:deep-link|get_current" ? [first] : 1),
      }
      globalThis.window = { __TAURI_INTERNALS__: shell }
      const taken = []
      await onDesktopLink((url) => taken.push(url), shell)
      return { taken, arrive: (url) => arrive({ payload: [url] }) }
    }
    const page = await load()
    assert.deepEqual(page.taken, [first])
    page.arrive("gots://mcp?url=two")
    assert.deepEqual(page.taken, [first, "gots://mcp?url=two"])
    kept.set("gots-launch-link", first)
    assert.deepEqual((await load()).taken, [], "a reload")
  } finally {
    globalThis.sessionStorage = before
    globalThis.window = window
  }
})

test("a reload is known by a link without its code, which is never kept", async () => {
  const kept = new Map()
  const before = globalThis.sessionStorage
  globalThis.sessionStorage = {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => kept.set(key, value),
  }
  const code = "c".repeat(43)
  const [first, second] = ["one", "two"].map(
    (state) => `gots://link?code=${code}&state=${state}&url=https%3A%2F%2Fhost.example`,
  )
  const window = globalThis.window
  try {
    const load = async () => {
      let arrive
      const shell = {
        transformCallback: (callback) => {
          arrive = callback
          return 1
        },
        invoke: async (command) => (command === "plugin:deep-link|get_current" ? [first] : 1),
      }
      globalThis.window = { __TAURI_INTERNALS__: shell }
      const taken = []
      await onDesktopLink((url) => taken.push(url), shell)
      return { taken, arrive: (url) => arrive({ payload: [url] }) }
    }
    const page = await load()
    assert.deepEqual(page.taken, [first], "the page is handed the whole link")
    assert.ok(![...kept.values()].some((value) => value.includes(code)))
    assert.deepEqual((await load()).taken, [], "a reload")
    page.arrive(second)
    assert.deepEqual(page.taken, [first, second])
    assert.ok(![...kept.values()].some((value) => value.includes(code)))
  } finally {
    globalThis.sessionStorage = before
    globalThis.window = window
  }
})
