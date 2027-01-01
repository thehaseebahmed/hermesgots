/**
 * What a provider account's row and sign-in session read as, as a rule: the reader through which
 * the host's accounts block and session answers are drawn, the row's value word, and the address
 * its row opens. A token is never one of the fields read.
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  accountIdOf,
  accountRows,
  accountTarget,
  accountValue,
  NOT_CONNECTED,
  phaseOf,
  readAccountLogin,
  readLlmAccounts,
  readSession,
} from "../src/lib/llm-accounts.ts"

test("the reader drops rows the host did not send whole", () => {
  assert.equal(readLlmAccounts(null), undefined, "no block is no rows")
  assert.equal(readLlmAccounts({ accounts: "nope" }), undefined, "a list is what the block holds")
  const rows = readLlmAccounts({
    accounts: [
      null,
      "nous",
      { name: "No id" },
      { id: "", name: "Empty id" },
      { id: "nous", name: "Nous Portal", status: "odd" },
      { id: "openai-codex", status: { logged_in: true, account_tier: "plus", free_tier: false } },
    ],
  })
  assert.deepEqual(
    rows?.map((row) => row.id),
    ["nous", "openai-codex"],
    "a row without a usable id is no row",
  )
  assert.deepEqual(
    rows?.[0],
    {
      id: "nous",
      name: "Nous Portal",
      status: { logged_in: false, account_tier: null, free_tier: false },
      hint: null,
    },
    "a malformed status reads as not signed in",
  )
  assert.equal(rows?.[1]?.name, "openai-codex", "a row with no name keeps its id as the title")
  assert.equal(rows?.[1]?.status.account_tier, "plus")
})

test("account rows carry the host name and the signed-in word", () => {
  const rows = accountRows([
    {
      id: "openai-codex",
      name: "ChatGPT or Codex Subscription",
      status: { logged_in: false, account_tier: null, free_tier: false },
      hint: "Signed in through the default profile.",
    },
    {
      id: "nous",
      name: "Nous Portal",
      status: { logged_in: true, account_tier: "pro", free_tier: false },
      hint: null,
    },
    {
      id: "minimax-oauth",
      name: "MiniMax (OAuth)",
      status: { logged_in: true, account_tier: null, free_tier: false },
      hint: null,
    },
    {
      id: "xai-oauth",
      name: "xAI Grok OAuth",
      status: { logged_in: true, account_tier: null, free_tier: true },
      hint: null,
    },
  ])
  assert.deepEqual(
    rows.map((row) => row.title),
    ["ChatGPT or Codex Subscription", "MiniMax (OAuth)", "Nous Portal", "xAI Grok OAuth"],
    "rows read in name order",
  )
  assert.equal(rows.find((row) => row.id === "nous")?.value, "pro", "the host's tier word")
  assert.equal(rows.find((row) => row.id === "minimax-oauth")?.value, "Signed in")
  assert.equal(rows.find((row) => row.id === "xai-oauth")?.value, "Free tier")
  assert.equal(
    rows.find((row) => row.id === "openai-codex")?.hint,
    "Signed in through the default profile.",
  )
})

test("a signed-out account row holds no value", () => {
  const account = {
    id: "nous",
    name: "Nous Portal",
    status: { logged_in: false, account_tier: "pro", free_tier: false },
    hint: null,
  }
  assert.equal(accountValue(account), "", "a stale tier word is not a sign-in")
  const row = accountRows([account])[0]
  assert.equal(row?.value, "")
  assert.equal(NOT_CONNECTED, "Not connected")
})

test("an account target keeps its own namespace", () => {
  assert.equal(accountTarget("nous"), "account:nous")
  assert.equal(accountIdOf("account:nous"), "nous")
  assert.equal(accountIdOf("custom:home-box"), "", "a custom endpoint is not an account")
  assert.equal(accountIdOf("nous"), "", "a provider slug is not an account")
  assert.equal(accountIdOf(accountTarget("openai-codex")), "openai-codex")
})

test("a session state comes from the host status word", () => {
  assert.equal(phaseOf("pending"), "pending")
  assert.equal(phaseOf("approved"), "approved")
  assert.equal(phaseOf("cancelled"), "cancelled")
  assert.equal(phaseOf("error"), "error")
  assert.equal(phaseOf("denied"), "error", "a word this build does not know is a failed sign-in")

  assert.equal(readSession(null), undefined)
  const status = readSession({
    session_id: "sid-1",
    status: "approved",
    account_email: "a@example.com",
    token_preview: "…abcdef",
  })
  assert.deepEqual(status, {
    session_id: "sid-1",
    status: "approved",
    phase: "approved",
    reason: null,
    error_message: null,
    account_email: "a@example.com",
    retryable: null,
    retry_after: null,
    expires_at: null,
  })
  assert.equal("token_preview" in (status ?? {}), false, "a token preview is not read")

  const started = readAccountLogin({
    session_id: "sid-1",
    user_code: "ABCD-1234",
    verification_url: "https://portal.nousresearch.com/device",
    expires_in: 600,
    poll_interval: 5,
  })
  assert.equal(started?.user_code, "ABCD-1234")
  assert.equal(readAccountLogin({ user_code: "no session id" }), undefined)
})
