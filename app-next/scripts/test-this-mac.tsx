/**
 * This Mac as a host, in the Mac app (ADR 0345): first run offers "Use this Mac" beside linking a
 * host, the setup asks the shell to install and link the CLI on Tailscale when it can, and the Hosts
 * page runs the CLI it set up. The shell is a stand-in answering `local_host_*` as
 * `src-tauri/src/local_host.rs` does.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter } from "react-router"

import App from "@/App"
import { ThisMacSetup } from "@/components/this-mac"
import { db } from "@/lib/db"
import { SettingsPage } from "@/screens/settings-place"
import { click, mount, until } from "./component-kit"

type Migration = {
  status: "running" | "failed" | "awaiting_link" | "done"
  done: string[]
  step: string | null
  error: string | null
  linked: { url: string; key: string } | null
}

type State = {
  setUp: boolean
  url: string | null
  running: boolean
  version: string | null
  claude: boolean
  tailscale: { address: string; port: "free" | "ours" | "other" } | null
  migration: Migration | null
}

const fresh: State = {
  setUp: false,
  url: null,
  running: false,
  version: "v0.1.0 · abc1234",
  claude: true,
  tailscale: { address: "https://mac.tail1234.ts.net:8443", port: "free" },
  migration: null,
}

function withShell(state: State, options: { holdMigrate?: Promise<void> } = {}) {
  const calls: [string, unknown][] = []
  let current = state
  let dialogOpenAtMigrate: boolean | undefined
  const before = (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
  ;(globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
    invoke: async (command: string, args?: unknown) => {
      calls.push([command, args])
      if (command === "local_host_state") return current
      if (command === "local_host_setup")
        return { url: "https://mac.tail1234.ts.net:8443", key: "secret" }
      if (command === "local_host_migrate") {
        dialogOpenAtMigrate = [...document.querySelectorAll("button")].some(
          (button) => button.textContent?.trim() === "Migrate",
        )
        if (options.holdMigrate) await options.holdMigrate
        const linked = { url: "https://mac.tail1234.ts.net:8443", key: "secret" }
        current = {
          ...current,
          migration: {
            status: "awaiting_link",
            done: ["node", "cli", "link", "service", "uninstall", "path"],
            step: null,
            error: null,
            linked,
          },
        }
        return linked
      }
      if (command === "local_host_migration_done") {
        current = {
          ...current,
          setUp: true,
          url: "https://mac.tail1234.ts.net:8443",
          running: true,
          migration: null,
        }
        return null
      }
      return null
    },
  }
  return {
    calls,
    get dialogOpenAtMigrate() {
      return dialogOpenAtMigrate
    },
    restore: () => {
      ;(globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = before
    },
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })

function fakeHost(options: { failRequests?: number } = {}) {
  const docs = new Map<string, { etag: string; data: unknown }>()
  let etag = 0
  let failures = options.failRequests ?? 0
  const asked: string[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    asked.push(url)
    if (failures > 0) {
      failures -= 1
      return new Response("", { status: 503 })
    }
    const method = init?.method ?? "GET"
    if (url.endsWith("/info"))
      return json({
        profile: "default",
        display_name: "Claude",
        runtime: "claude",
        features: ["sync_host"],
      })
    if (url.endsWith("/sync/group")) return json({ hostId: "host-1", group: "group-1" })
    const match = /\/sync\/docs\/([^?]+)/.exec(url)
    if (match) {
      const doc = decodeURIComponent(match[1])
      if (method === "GET") {
        const held = docs.get(doc)
        return held ? json(held) : new Response(null, { status: 404 })
      }
      const next = `e${++etag}`
      const body = init?.body ? JSON.parse(String(init.body)) : { data: {} }
      docs.set(doc, { etag: next, data: body.data })
      return json({ etag: next })
    }
    return new Response("{}", { status: 404 })
  }) as typeof fetch
  return {
    asked,
    restore: () => {
      globalThis.fetch = realFetch
    },
  }
}

const buttons = () => [...document.querySelectorAll("button")]
const button = (words: string) => buttons().find((b) => b.textContent?.trim() === words) ?? null
const text = () => document.body.textContent ?? ""

async function clearDevice() {
  localStorage.clear()
  await db.profiles.clear()
  await db.settings.clear()
}

test("first run in the Mac app offers this Mac beside linking a host", async () => {
  await clearDevice()
  const shell = withShell(fresh)
  try {
    await mount(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
      async () => {
        await until(() => text().includes("All your bots"), "welcome draws first")
        assert.ok(button("Link a host"), "linking a host stays the main button")
        await click(button("Use this Mac"))
        await until(
          () => Boolean(document.querySelector('[role="switch"], input[type="checkbox"]')),
          "the this-Mac step draws its Tailscale switch",
        )
        assert.match(text(), /mac\.tail1234\.ts\.net:8443/, "the address a phone would reach")
        assert.ok(document.querySelector('button[aria-label="Back"]'), "it goes back to welcome")
      },
    )
  } finally {
    shell.restore()
    await clearDevice()
  }
})

test("a browser's first run has no this-Mac step", async () => {
  await clearDevice()
  await mount(
    <MemoryRouter initialEntries={["/"]}>
      <App />
    </MemoryRouter>,
    async () => {
      await until(() => text().includes("All your bots"), "welcome draws first")
      assert.equal(button("Use this Mac"), null)
    },
  )
  await clearDevice()
})

test("setting up asks for Tailscale when it is free, then links what the shell answered", async () => {
  await clearDevice()
  const shell = withShell(fresh)
  const asked: string[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    asked.push(String(input))
    throw new TypeError("Load failed")
  }) as typeof fetch
  try {
    await mount(<ThisMacSetup />, async () => {
      await until(() => Boolean(button("Use this Mac")), "the setup draws once the shell answers")
      await click(button("Use this Mac"))
      await until(
        () => Boolean(document.querySelector('[role="alert"]')),
        "a link that can't reach the host says so",
      )
      assert.deepEqual(
        shell.calls.find(([command]) => command === "local_host_setup"),
        ["local_host_setup", { tailscale: true }],
      )
      assert.ok(
        asked.some((url) => url.startsWith("https://mac.tail1234.ts.net:8443/")),
        "the page links the address the shell answered",
      )
    })
  } finally {
    globalThis.fetch = realFetch
    shell.restore()
    await clearDevice()
  }
})

test("without Claude Code the setup asks for it instead of starting", async () => {
  const shell = withShell({ ...fresh, claude: false, tailscale: null })
  try {
    await mount(<ThisMacSetup />, async () => {
      await until(() => Boolean(button("Check again")), "it offers to check again")
      assert.equal(button("Use this Mac"), null)
      assert.match(text(), /Install Claude Code/)
      assert.match(text(), /Needs Tailscale on this Mac/)
    })
    assert.equal(
      shell.calls.some(([command]) => command === "local_host_setup"),
      false,
    )
  } finally {
    shell.restore()
  }
})

test("a manually installed CLI migrates from the single row through the dialog", async () => {
  await clearDevice()
  const shell = withShell({ ...fresh, running: true })
  const host = fakeHost()
  try {
    await mount(
      <SettingsPage section="hosts" onOpen={() => undefined} onBack={() => undefined} />,
      async () => {
        await until(() => text().includes("This Mac"), "the This Mac group draws")
        assert.match(text(), /Gots CLI/)
        assert.match(text(), /Manually installed · Click to migrate/)
        assert.equal(text().includes("Take over with Gots"), false)
        assert.equal(text().includes("Running outside the app"), false)
        await click(buttons().find((b) => b.textContent?.includes("Manually installed · Click to migrate")) ?? null)
        await until(() => Boolean(button("Migrate")), "the dialog asks before any change")
        assert.equal(
          shell.calls.some(([command]) => command === "local_host_migrate"),
          false,
          "opening the dialog changes nothing",
        )
        await click(button("Migrate"))
        await until(
          () => shell.calls.some(([command]) => command === "local_host_migration_done"),
          "the migration links and marks itself done",
        )
        assert.equal(shell.dialogOpenAtMigrate, false, "the dialog closes before the shell runs")
        const order = shell.calls.map(([command]) => command)
        assert.ok(order.indexOf("local_host_migrate") < order.indexOf("local_host_migration_done"))
        assert.ok(
          host.asked.some((url) => url.startsWith("https://mac.tail1234.ts.net:8443/")),
          "the page links the address and key the shell answered",
        )
        await until(() => text().includes("Running · v0.1.0 · abc1234"), "the row is a host")
      },
    )
  } finally {
    host.restore()
    shell.restore()
    await clearDevice()
  }
})

test("a running migration shows its live step on the row", async () => {
  await clearDevice()
  const shell = withShell({
    ...fresh,
    running: true,
    migration: {
      status: "running",
      done: ["node", "cli"],
      step: "uninstall",
      error: null,
      linked: null,
    },
  })
  try {
    await mount(
      <SettingsPage section="hosts" onOpen={() => undefined} onBack={() => undefined} />,
      async () => {
        await until(() => text().includes("This Mac"), "the This Mac group draws")
        assert.match(text(), /Gots CLI/)
        assert.match(text(), /Removing old gots CLI…/)
        assert.equal(text().includes("Manually installed"), false)
      },
    )
  } finally {
    shell.restore()
    await clearDevice()
  }
})

test("a failed migration keeps its error and lets the user retry", async () => {
  await clearDevice()
  const shell = withShell({
    ...fresh,
    running: true,
    migration: {
      status: "failed",
      done: ["node", "cli", "link", "service"],
      step: "uninstall",
      error: "npm isn’t on your PATH, so the old gots CLI couldn’t be removed.",
      linked: null,
    },
  })
  const host = fakeHost()
  try {
    await mount(
      <SettingsPage section="hosts" onOpen={() => undefined} onBack={() => undefined} />,
      async () => {
        await until(
          () => text().includes("npm isn’t on your PATH"),
          "the error stays on the row",
        )
        assert.equal(text().includes("Manually installed"), false)
        await click(buttons().find((b) => b.textContent?.includes("Gots CLI")) ?? null)
        await until(() => Boolean(button("Migrate")), "the dialog offers a retry")
        await click(button("Migrate"))
        await until(
          () => shell.calls.some(([command]) => command === "local_host_migrate"),
          "the retry asks the shell again",
        )
      },
    )
  } finally {
    host.restore()
    shell.restore()
    await clearDevice()
  }
})

test("starting a migration shows progress on the row before the shell answers", async () => {
  await clearDevice()
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const shell = withShell({ ...fresh, running: true }, { holdMigrate: gate })
  const host = fakeHost()
  try {
    await mount(
      <SettingsPage section="hosts" onOpen={() => undefined} onBack={() => undefined} />,
      async () => {
        await until(() => text().includes("Manually installed · Click to migrate"), "the row draws")
        await click(buttons().find((b) => b.textContent?.includes("Manually installed · Click to migrate")) ?? null)
        await until(() => Boolean(button("Migrate")), "the dialog opens")
        await click(button("Migrate"))
        await until(
          () => shell.calls.some(([command]) => command === "local_host_migrate"),
          "the shell starts",
        )
        await until(() => text().includes("Setting up…"), "the row shows progress at once")
        assert.equal(text().includes("Manually installed · Click to migrate"), false)
        assert.equal(text().includes("Manually installed"), false)
        assert.equal(button("Migrate"), null, "the dialog is closed")
        release()
        await until(
          () => shell.calls.some(([command]) => command === "local_host_migration_done"),
          "the migration finishes",
        )
      },
    )
  } finally {
    release?.()
    host.restore()
    shell.restore()
    await clearDevice()
  }
})

test("a failed boot link retries until the migration completes", async () => {
  await clearDevice()
  const shell = withShell({
    ...fresh,
    running: true,
    migration: {
      status: "awaiting_link",
      done: ["node", "cli", "link", "service", "uninstall", "path"],
      step: null,
      error: null,
      linked: { url: "https://mac.tail1234.ts.net:8443", key: "secret" },
    },
  })
  const host = fakeHost({ failRequests: 1 })
  try {
    await mount(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
      async () => {
        await until(
          () => shell.calls.some(([command]) => command === "local_host_migration_done"),
          "a later retry links the migration and marks it done",
        )
        assert.ok(
          host.asked.some((url) => url.startsWith("https://mac.tail1234.ts.net:8443/")),
          "the retry reached the host",
        )
      },
    )
  } finally {
    host.restore()
    shell.restore()
    await clearDevice()
  }
})

test("an awaiting-link row retries linking when pressed after a failure", async () => {
  await clearDevice()
  const shell = withShell({
    ...fresh,
    running: true,
    migration: {
      status: "awaiting_link",
      done: ["node", "cli", "link", "service", "uninstall", "path"],
      step: null,
      error: null,
      linked: { url: "https://mac.tail1234.ts.net:8443", key: "secret" },
    },
  })
  const host = fakeHost({ failRequests: 1 })
  try {
    await mount(
      <SettingsPage section="hosts" onOpen={() => undefined} onBack={() => undefined} />,
      async () => {
        await until(() => text().includes("Linking…"), "the row awaits its link")
        await click(buttons().find((b) => b.textContent?.includes("Linking…")) ?? null)
        await until(
          () => text().includes("Couldn’t link — click to retry"),
          "a refused link stays visible and retryable",
        )
        await click(
          buttons().find((b) => b.textContent?.includes("Couldn’t link — click to retry")) ?? null,
        )
        await until(
          () => shell.calls.some(([command]) => command === "local_host_migration_done"),
          "the second press links and marks the migration done",
        )
      },
    )
  } finally {
    host.restore()
    shell.restore()
    await clearDevice()
  }
})

test("a launch resumes an interrupted migration from its last done step", async () => {
  await clearDevice()
  const shell = withShell({
    ...fresh,
    running: true,
    migration: {
      status: "awaiting_link",
      done: ["node", "cli", "link", "service", "uninstall", "path"],
      step: null,
      error: null,
      linked: { url: "https://mac.tail1234.ts.net:8443", key: "secret" },
    },
  })
  const host = fakeHost()
  try {
    await mount(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
      async () => {
        await until(
          () => shell.calls.some(([command]) => command === "local_host_migration_done"),
          "the launch links the finished migration and marks it done",
        )
        assert.ok(
          host.asked.some((url) => url.startsWith("https://mac.tail1234.ts.net:8443/")),
          "the page links the address and key the shell left",
        )
        assert.equal(
          shell.calls.some(([command]) => command === "local_host_migrate"),
          false,
          "a finished shell run is not repeated",
        )
      },
    )
  } finally {
    host.restore()
    shell.restore()
    await clearDevice()
  }
})

test("the first-run step shows the external CLI as running", async () => {
  await clearDevice()
  const shell = withShell({ ...fresh, running: true })
  const realFetch = globalThis.fetch
  globalThis.fetch = (async () => {
    throw new TypeError("Load failed")
  }) as typeof fetch
  try {
    await mount(<ThisMacSetup />, async () => {
      await until(
        () => Boolean(button("Take over with Gots")),
        "the step names the take-over action",
      )
      assert.match(text(), /Running outside the app/)
      await click(button("Take over with Gots"))
      await until(
        () => shell.calls.some(([command]) => command === "local_host_setup"),
        "the take-over runs the existing setup",
      )
    })
  } finally {
    globalThis.fetch = realFetch
    shell.restore()
    await clearDevice()
  }
})

test("the Hosts page runs the CLI this Mac set up", async () => {
  await clearDevice()
  const shell = withShell({
    ...fresh,
    setUp: true,
    running: true,
    url: "https://mac.tail1234.ts.net:8443",
  })
  try {
    await mount(
      <SettingsPage section="hosts" onOpen={() => undefined} onBack={() => undefined} />,
      async () => {
        await until(() => text().includes("Running · v0.1.0 · abc1234"), "its status and build")
        assert.match(text(), /This Mac/)
        await click(buttons().find((b) => b.textContent?.trim().startsWith("Stop")) ?? null)
        await until(
          () => shell.calls.some(([command]) => command === "local_host_service"),
          "Stop asks the shell",
        )
        assert.deepEqual(
          shell.calls.find(([command]) => command === "local_host_service"),
          ["local_host_service", { action: "stop" }],
        )
      },
    )
  } finally {
    shell.restore()
    await clearDevice()
  }
})
