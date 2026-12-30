/**
 * When a `browser_vault` call asks the app to unlock a password manager, and what the host's
 * managers read as.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { asksForUnlock, lockedSources, vaultSources } from "../src/lib/vault-unlock.ts"

const call = (result) => ({ tool: "browser_vault", result: JSON.stringify(result) })

test("a session that cannot prompt for the master password asks for the card", () => {
  assert.equal(
    asksForUnlock(
      call({ success: false, error_type: "unlock_unavailable", error: "Bitwarden is locked" }),
    ),
    true,
  )
  assert.equal(asksForUnlock(call({ success: false, error_type: "unlock_required" })), true)
})

test("a listing that names a locked manager asks for it too", () => {
  const listed = {
    success: true,
    items: [],
    locked: [{ backend: "bitwarden", display_name: "Bitwarden" }],
  }
  assert.equal(asksForUnlock(call(listed)), true)
  assert.equal(asksForUnlock(call({ success: true, items: [], locked: [] })), false)
})

// A listing as Hermes writes it (`browser_vault_list`): `items` first, `locked` after them.
const listing = (count) =>
  JSON.stringify({
    success: true,
    items: Array.from({ length: count }, (_, n) => ({
      handle: `vault:bitwarden:item-${n}`,
      kind: "login",
      title: `Login ${n}`,
      origins: [`https://site-${n}.example.com`],
      identifier: `user${n}@example.com`,
      identifier_type: "email",
    })),
    locked: [{ backend: "bitwarden", display_name: "Bitwarden", reason: "locked" }],
  })

test("a listing cut before its locked list waits for the whole result", () => {
  const whole = listing(6)
  assert.ok(whole.length > 1000)
  assert.equal(asksForUnlock({ tool: "browser_vault", result: whole }), true)
  assert.equal(asksForUnlock({ tool: "browser_vault", result: whole.slice(0, 500) }), false)
})

test("a listing cut inside its locked list is read", () => {
  const whole = listing(1)
  const at = whole.indexOf('"locked"')
  assert.equal(asksForUnlock({ tool: "browser_vault", result: whole.slice(0, at + 20) }), true)
  const empty = JSON.stringify({ success: true, items: [{ title: "x".repeat(600) }], locked: [] })
  assert.equal(asksForUnlock({ tool: "browser_vault", result: empty.slice(0, 500) }), false)
})

test("an error cut short by the stream's preview is still read", () => {
  const whole = JSON.stringify({
    success: false,
    error_type: "unlock_unavailable",
    error: "x".repeat(600),
  })
  assert.equal(asksForUnlock({ tool: "browser_vault", result: whole.slice(0, 500) }), true)
})

test("anything else asks for nothing", () => {
  assert.equal(asksForUnlock(call({ success: true, backend: "bitwarden" })), false)
  assert.equal(asksForUnlock(call({ success: false, error_type: "unlock_cancelled" })), false)
  assert.equal(
    asksForUnlock(
      call({
        success: false,
        error_type: "prompt_unavailable",
        error: "No client answered the one-time-code prompt",
      }),
    ),
    false,
  )
  // Hermes's own sentences for the word, verbatim from tools/browser_vault_tool.py: none of them is
  // an unlock card, however it reads or wherever the preview cuts it.
  for (const error of [
    "This session cannot ask the user for a login (headless/cron/API). Tell them to run `hermes vault add` or use Desktop → Settings → Passwords & Logins for https://example.com.",
    "example.com asks for a one-time code and this session cannot ask the user (headless/cron/API). Save an authenticator key for this login so codes can be generated automatically.",
    "No client answered the unlock prompt (none is attached, it cannot show the card, or nobody responded in time). Tell the user to unlock Bitwarden from an interactive Hermes session or the Desktop app first.",
  ])
    assert.equal(
      asksForUnlock({
        tool: "browser_vault",
        result: JSON.stringify({ success: false, error_type: "prompt_unavailable", error }).slice(
          0,
          500,
        ),
      }),
      false,
    )
  assert.equal(
    asksForUnlock({
      tool: "terminal",
      result: JSON.stringify({ error_type: "unlock_unavailable" }),
    }),
    false,
  )
  assert.equal(asksForUnlock({ tool: "browser_vault" }), false)
  assert.equal(asksForUnlock({ tool: "browser_vault", result: "plain words" }), false)
})

test("the host's managers are read field by field", () => {
  const sources = vaultSources({
    sources: [
      {
        name: "onepassword",
        display_name: "1Password",
        enabled: false,
        installed: false,
        unlocked: false,
      },
      {
        name: "bitwarden",
        display_name: "Bitwarden",
        enabled: true,
        installed: true,
        unlocked: false,
      },
      { display_name: "No name" },
      null,
    ],
  })
  assert.deepEqual(
    sources.map((s) => s.name),
    ["onepassword", "bitwarden"],
  )
  assert.deepEqual(
    lockedSources(sources).map((s) => s.displayName),
    ["Bitwarden"],
  )
  assert.deepEqual(vaultSources({}), [])
  assert.deepEqual(vaultSources(null), [])
})
