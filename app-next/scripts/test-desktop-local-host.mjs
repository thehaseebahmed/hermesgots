/**
 * This Mac as a host (ADR 0345), the page's side: each `local_host_*` command is named and given its
 * arguments as the shell's commands take them (`src-tauri/src/local_host.rs`), and a setup links the
 * address and key the shell answers through the page's own link flow, after the CLI is installed.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  addLocalProject,
  completeLocalHostMigration,
  linkThisMac,
  localHostMigrate,
  localHostMigrationDone,
  localHostService,
  localHostState,
  migrateThisMac,
  setUpLocalHost,
  shownAddress,
  stepLabel,
  tailscaleReady,
} from "../src/lib/desktop-local-host.ts"

function recorder(answers = {}) {
  const calls = []
  const invoke = async (command, args) => {
    calls.push(args === undefined ? [command] : [command, args])
    const answer = answers[command]
    if (answer instanceof Error) throw answer
    return answer
  }
  return { calls, invoke }
}

test("each command is the shell's, with its arguments named as the shell names them", async () => {
  const { calls, invoke } = recorder({
    local_host_state: { setUp: false },
    local_host_setup: { url: "http://127.0.0.1:8765", key: "k" },
    local_host_add_project: null,
  })
  await localHostState(invoke)
  await setUpLocalHost(true, invoke)
  await localHostService("restart", invoke)
  assert.equal(await addLocalProject(invoke), null)
  assert.deepEqual(calls, [
    ["local_host_state"],
    ["local_host_setup", { tailscale: true }],
    ["local_host_service", { action: "restart" }],
    ["local_host_add_project"],
  ])
})

test("a setup installs the CLI first, then links what it answered", async () => {
  const order = []
  const { invoke } = recorder({
    local_host_setup: { url: "https://mac.tail1234.ts.net:8443", key: "secret" },
  })
  const linked = await linkThisMac(
    false,
    async (url, key) => {
      order.push(["link", url, key])
    },
    async (command, args) => {
      order.push([command, args])
      return invoke(command, args)
    },
  )
  assert.deepEqual(order, [
    ["local_host_setup", { tailscale: false }],
    ["link", "https://mac.tail1234.ts.net:8443", "secret"],
  ])
  assert.equal(linked.url, "https://mac.tail1234.ts.net:8443")
})

test("a refused setup links nothing, and a refused link says its own words", async () => {
  let linked = false
  const refused = recorder({ local_host_setup: new Error("Claude Code isn’t installed.") })
  await assert.rejects(
    linkThisMac(true, async () => (linked = true), refused.invoke),
    /Claude Code isn’t installed/,
  )
  assert.equal(linked, false)
  const ok = recorder({ local_host_setup: { url: "http://127.0.0.1:8765", key: "k" } })
  await assert.rejects(
    linkThisMac(
      false,
      async () => {
        throw new Error("This host belongs to another sync group.")
      },
      ok.invoke,
    ),
    /another sync group/,
  )
})

test("Tailscale is offered only while connected with its port free or already the CLI's", () => {
  assert.equal(tailscaleReady(undefined), false)
  assert.equal(tailscaleReady({ tailscale: null }), false)
  for (const [port, ready] of [
    ["free", true],
    ["ours", true],
    ["other", false],
  ]) {
    assert.equal(tailscaleReady({ tailscale: { address: "https://m:8443", port } }), ready, port)
  }
})

test("each step has its words, and an address is shown without its scheme", () => {
  for (const step of [
    "node",
    "cli",
    "tailscale",
    "link",
    "service",
    "uninstall",
    "path",
    undefined,
  ])
    assert.match(stepLabel(step), /…$/)
  assert.equal(shownAddress("https://mac.tail1234.ts.net:8443"), "mac.tail1234.ts.net:8443")
  assert.equal(shownAddress("http://127.0.0.1:8765"), "127.0.0.1:8765")
})

test("migration commands are the shell's, and a migration links then marks it done", async () => {
  const { calls, invoke } = recorder({
    local_host_migrate: { url: "http://127.0.0.1:8765", key: "secret" },
    local_host_migration_done: null,
  })
  await localHostMigrate(invoke)
  await localHostMigrationDone(invoke)
  assert.deepEqual(calls, [["local_host_migrate"], ["local_host_migration_done"]])

  const order = []
  const linked = await migrateThisMac(async (url, key) => {
    order.push(["link", url, key])
  }, invoke)
  assert.deepEqual(order, [["link", "http://127.0.0.1:8765", "secret"]])
  assert.equal(linked.url, "http://127.0.0.1:8765")
})

test("a refused migration or migration link does not mark it done", async () => {
  const refused = recorder({ local_host_migrate: new Error("npm wasn’t found.") })
  let linked = false
  await assert.rejects(
    migrateThisMac(async () => (linked = true), refused.invoke),
    /npm wasn’t found/,
  )
  assert.equal(linked, false)
  const { calls, invoke } = recorder({ local_host_migration_done: null })
  await assert.rejects(
    completeLocalHostMigration(
      { url: "https://mac.tail1234.ts.net:8443", key: "secret" },
      async () => {
        throw new Error("This host belongs to another sync group.")
      },
      invoke,
    ),
    /another sync group/,
  )
  assert.deepEqual(calls, [], "the shell is not told it finished")
})

test("a pending migration is linked and marked done after a restart", async () => {
  const { calls, invoke } = recorder({ local_host_migration_done: null })
  const heard = []
  await completeLocalHostMigration(
    { url: "https://mac.tail1234.ts.net:8443", key: "secret" },
    async (url, key) => void heard.push([url, key]),
    invoke,
  )
  assert.deepEqual(heard, [["https://mac.tail1234.ts.net:8443", "secret"]])
  assert.deepEqual(calls, [["local_host_migration_done"]])
})
