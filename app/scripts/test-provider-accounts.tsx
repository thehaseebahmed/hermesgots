/**
 * Provider accounts on the Providers page: the Accounts section lists the host's device-code
 * providers, the account sheet runs the host's device-code sign-in (its code, its portal link and
 * the long poll), and Sign out goes through the host's disconnect answer. The profile's Providers
 * list shows the accounts that are signed in.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { BotHubScreen } from "@/screens/bot-hub"
import { db, deleteProfile } from "@/lib/db"
import { setLayout } from "@/lib/layout-choice"
import { forgetPluginInfo } from "@/lib/plugin-info"
import { click, find, leave, mount, settle, until } from "./component-kit"

setLayout("spotlight")

const host = { baseUrl: "https://provider-accounts.invalid/v1", apiKey: "test-host-key" }
const botId = "provider-accounts-test"
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
const button = (text: string, context: ParentNode = document) =>
  [...context.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) ?? null
const matching = (text: string, context: ParentNode = document) =>
  [...context.querySelectorAll("button")].find((b) => b.textContent?.includes(text)) ?? null
const dialog = () => find('[role="dialog"][aria-label="Nous Portal"]')
const code = () => find("[data-account-code]")?.textContent?.trim() ?? ""
const rowsText = () => document.body.textContent ?? ""
const heading = (text: string) =>
  [...document.querySelectorAll("h3")].some((h) => h.textContent?.trim() === text)

const CODEX_HINT = "Signed in through the default profile; disconnect it there."

const accountsOf = (overrides: Record<string, Partial<Record<string, unknown>>> = {}) => [
  {
    id: "nous",
    name: "Nous Portal",
    status: { logged_in: false, account_tier: null, free_tier: false },
    hint: null,
    ...(overrides.nous ?? {}),
  },
  {
    id: "openai-codex",
    name: "ChatGPT or Codex Subscription",
    status: { logged_in: false, account_tier: null, free_tier: false },
    hint: CODEX_HINT,
    ...(overrides["openai-codex"] ?? {}),
  },
]

/** The host's answers for the provider accounts, with the poll the case hands in. */
function fakeHost({
  features = ["llm_providers", "llm_accounts"],
  accounts = accountsOf(),
  poll = () => ({ status: "error", error_message: "This Portal refused the code." }),
  startDelay,
}: {
  features?: string[]
  accounts?: Record<string, unknown>[]
  poll?: (call: number) => Record<string, unknown>
  startDelay?: Promise<void>
} = {}) {
  const calls = {
    reads: 0,
    starts: [] as string[],
    polls: [] as { url: string; wait: string | null }[],
    cancels: [] as string[],
    disconnects: [] as string[],
    opened: [] as string[],
  }
  let pollCalls = 0
  const state = { accounts }
  const before = globalThis.fetch
  const beforeOpen = window.open
  window.open = ((url?: string | URL) => {
    calls.opened.push(String(url))
    return null
  }) as typeof window.open
  globalThis.fetch = (async (input, init) => {
    const url = String(input)
    if (!url.startsWith("https://provider-accounts.invalid/")) return new Promise(() => undefined)
    const method = (init?.method ?? "GET").toUpperCase()
    if (url.endsWith("/info"))
      return json({ features, dictation: { ready: false, provider: { name: "none" } } })
    if (url.endsWith("/llm-providers"))
      return json({
        object: "gots.llm_providers",
        llm: {
          providers: [
            {
              slug: "openai",
              label: "OpenAI",
              description: "GPT models, straight from OpenAI.",
              env: "OPENAI_API_KEY",
              base_url_env: "",
              base_url: "",
              masked: null,
            },
          ],
          endpoints: [],
        },
      })
    if (url.endsWith("/llm-providers/accounts") && method === "GET") {
      calls.reads += 1
      return json({ object: "gots.llm_accounts", accounts: state.accounts })
    }
    if (url.endsWith("/llm-providers/accounts/nous/start") && method === "POST") {
      calls.starts.push(url)
      if (startDelay) await startDelay
      return json({
        object: "gots.llm_accounts.session",
        session: {
          session_id: "sid-1",
          user_code: "ABCD-1234",
          verification_url: "https://portal.nousresearch.com/device?code=ABCD-1234",
          expires_in: 600,
          poll_interval: 5,
        },
      })
    }
    if (url.includes("/llm-providers/accounts/nous/poll/sid-1")) {
      const wait = new URL(url).searchParams.get("wait")
      calls.polls.push({ url, wait })
      pollCalls += 1
      const answer = poll(pollCalls)
      // A pending poll answers after a beat, as a long poll held across a request would: a test
      // that closes or cancels during the wait lets its next assertion run.
      return new Promise<Response>((resolve) => {
        setTimeout(
          () =>
            resolve(
              json({
                object: "gots.llm_accounts.session",
                session: {
                  session_id: "sid-1",
                  reason: null,
                  account_email: null,
                  retryable: null,
                  retry_after: null,
                  expires_at: 1900000000,
                  ...answer,
                },
              }),
            ),
          15,
        )
      })
    }
    if (url.endsWith("/llm-providers/accounts/sessions/sid-1") && method === "DELETE") {
      calls.cancels.push(url)
      return json({ object: "gots.llm_accounts.session", ok: true })
    }
    if (url.endsWith("/llm-providers/accounts/nous") && method === "DELETE") {
      calls.disconnects.push(url)
      state.accounts = state.accounts.map((one) =>
        one.id === "nous"
          ? { ...one, status: { logged_in: false, account_tier: null, free_tier: false } }
          : one,
      )
      return json({ object: "gots.llm_accounts", accounts: state.accounts })
    }
    // The profile and Providers page read the speech block and the model menu beside the keys.
    if (url.endsWith("/stt/providers")) return json({ providers: [] })
    if (url.endsWith("/speech")) return json({ speech: { providers: [] } })
    if (url.endsWith("/config/stt")) return json({ values: {} })
    if (url.endsWith("/model/menu")) return json({ menu: [] })
    if (url.endsWith("/llm-providers/key")) return json({ object: "gots.llm_providers", llm: { providers: [], endpoints: [] } })
    return json({})
  }) as typeof fetch
  return {
    calls,
    restore: () => {
      globalThis.fetch = before
      window.open = beforeOpen
    },
  }
}

async function withBot(
  run: (mock: ReturnType<typeof fakeHost>) => Promise<void>,
  {
    open = true,
    ...hostOptions
  }: {
    open?: boolean
    features?: string[]
    accounts?: Record<string, unknown>[]
    poll?: (call: number) => Record<string, unknown>
    startDelay?: Promise<void>
  } = {},
) {
  forgetPluginInfo()
  await db.profiles.put({
    id: botId,
    botId,
    name: "Hermes",
    ...host,
    model: "",
    createdAt: 1,
    updatedAt: 1,
  })
  const mock = fakeHost(hostOptions)
  try {
    await mount(
      <MemoryRouter initialEntries={[`/bot/${botId}/profile`]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(
          () => !!find('[data-setup-anchor="host-stt-add-provider"]'),
          "the profile's provider rows",
        )
        if (open) {
          await click(find('[data-setup-anchor="host-stt-add-provider"]'))
          await until(() => !!matching("OpenAI"), "the Providers page")
        }
        await run(mock)
      },
    )
  } finally {
    mock.restore()
    await deleteProfile(botId)
    setLayout("spotlight")
  }
}

async function openNous() {
  await click(matching("Nous Portal"))
  await until(() => !!dialog(), "the account sheet")
}

const closeSheet = () =>
  find('[role="dialog"][aria-label="Nous Portal"] button[aria-label="Close"]')

test("the Accounts section lists the host device-code providers", async () => {
  await withBot(
    async () => {
      assert.ok(heading("Accounts"), "the Accounts caption is on the page")
      assert.ok(matching("Nous Portal"), "Nous Portal stands as a row")
      assert.ok(
        matching("ChatGPT or Codex Subscription"),
        "every device-code provider the host sent is a row",
      )
      assert.match(rowsText(), /Not connected/, "a signed-out account says so")
      assert.ok(matching("OpenAI"), "the API-key Providers section still stands")
    },
    { accounts: accountsOf() },
  )
})

test("the Accounts section stays hidden without the feature", async () => {
  await withBot(
    async () => {
      assert.equal(heading("Accounts"), false, "no Accounts caption without the feature")
      assert.equal(matching("Nous Portal"), null, "no account row without the feature")
      assert.ok(matching("OpenAI"), "the API-key rows still draw")
    },
    { features: ["llm_providers"] },
  )
})

test("Sign in shows the host code and opens the portal", async () => {
  await withBot(
    async (mock) => {
      await openNous()
      await until(() => code() === "ABCD-1234", "the host code on screen")
      assert.equal(mock.calls.starts.length, 1, "the tap started the sign-in")
      assert.equal(
        mock.calls.opened[0],
        "https://portal.nousresearch.com/device?code=ABCD-1234",
        "the portal link opens",
      )
      assert.equal(button("Sign in"), null, "no second Sign in press is asked")
      assert.equal(button("Cancel"), null, "the sheet's close mark is its one way out")
      assert.equal(
        dialog()?.textContent?.match(/Waiting for approval/g)?.length,
        1,
        "Waiting for approval stands once, as the sheet's subtitle",
      )
      assert.match(
        find("[data-account-url]")?.textContent ?? "",
        /Click here to go to the Nous Portal webpage to sign in/,
        "the button says where it goes and what for",
      )
      assert.ok(
        find('[role="dialog"][aria-label="Nous Portal"] button[aria-label="Copy code"]'),
        "the copy control is an icon button",
      )
      const beforeClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")
      let releaseCopy: () => void = () => undefined
      const copyGate = new Promise<void>((resolve) => {
        releaseCopy = resolve
      })
      const writes: string[] = []
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            writes.push(text)
            await copyGate
          },
        },
      })
      try {
        await click(find("[data-account-url]"))
        await until(() => writes.length === 1, "the button copies the code first")
        assert.deepEqual(writes, ["ABCD-1234"], "the code is what it copies")
        assert.equal(mock.calls.opened.length, 1, "the portal waits for the copy")
        releaseCopy()
        await until(() => mock.calls.opened.length === 2, "the URL opens the portal again")
      } finally {
        if (beforeClipboard) Object.defineProperty(navigator, "clipboard", beforeClipboard)
        else Reflect.deleteProperty(navigator, "clipboard")
      }
      assert.equal(mock.calls.polls[0]?.wait, "25", "the poll is the host's long poll")
      await click(closeSheet())
      await until(() => !dialog(), "the sheet closes")
      await until(() => mock.calls.cancels.length >= 1, "the pending host session is cancelled")
      await settle()
      assert.equal(mock.calls.cancels.length, 1, "the host is asked to cancel the session once")
    },
    { poll: () => ({ status: "pending" }) },
  )
})

test("an approved sign-in marks the account signed in", async () => {
  const accounts = accountsOf()
  await withBot(
    async (mock) => {
      // The answer approves on the first poll, so the sheet can come and go before a frame is
      // observed; the row it leaves behind is the proof the sign-in ran.
      await click(matching("Nous Portal"))
      await until(
        () => (matching("Nous Portal")?.textContent ?? "").includes("pro"),
        "the row reads the tier the host now holds",
      )
      await until(() => !dialog(), "the sheet closes after approval")
      assert.equal(mock.calls.polls.length >= 1, true)
    },
    {
      accounts,
      poll: () => {
        // The fake host flips the account when the approved poll answers, as the host saves it
        // before its poll answer leaves.
        accounts[0] = {
          ...accounts[0],
          status: { logged_in: true, account_tier: "pro", free_tier: false },
        }
        return { status: "approved", account_email: "a@example.com" }
      },
    },
  )
})

test("closing the sheet cancels the host session", async () => {
  await withBot(
    async (mock) => {
      await openNous()
      await until(() => code() === "ABCD-1234", "the host code on screen")
      await click(closeSheet())
      await leave()
      await until(() => !dialog(), "the sheet closes")
      await until(() => mock.calls.cancels.length >= 1, "the host session is cancelled on close")
      await settle()
      assert.equal(mock.calls.cancels.length, 1, "one close asks the host to cancel once")
    },
    { poll: () => ({ status: "pending" }) },
  )
})

test("closing while the host starts cancels the session it was handed", async () => {
  let release: () => void = () => undefined
  const started = new Promise<void>((resolve) => {
    release = resolve
  })
  await withBot(
    async (mock) => {
      await openNous()
      await until(() => mock.calls.starts.length === 1, "the start request left")
      assert.match(dialog()?.textContent ?? "", /Signing in…/, "the sheet says it is starting")
      assert.equal(button("Cancel"), null, "no bottom Cancel to press")
      await click(closeSheet())
      await leave()
      await until(() => !dialog(), "the sheet closes before the host answers")
      release()
      await until(() => mock.calls.cancels.length >= 1, "the late session is cancelled")
      await settle()
      assert.equal(mock.calls.cancels.length, 1, "the session the host handed back is cancelled once")
      assert.equal(mock.calls.opened.length, 0, "no portal opens after the sheet closed")
    },
    { startDelay: started, poll: () => ({ status: "pending" }) },
  )
})

test("a refused sign-in shows the host message", async () => {
  await withBot(
    async (mock) => {
      await openNous()
      await until(() => !!button("Try again"), "the retry control")
      const alert = find('[role="dialog"][aria-label="Nous Portal"] [role="alert"]')
      assert.match(
        alert?.textContent ?? "",
        /This Portal refused the code\./,
        "the host's own refusal is the message",
      )
      await click(button("Try again"))
      await until(() => mock.calls.starts.length === 2, "a second sign-in starts")
      await until(() => code() === "ABCD-1234", "the sign-in restarts at its code")
      await click(closeSheet())
      await leave()
      await until(() => !dialog(), "the sheet closes")
    },
    { poll: () => ({ status: "error", error_message: "This Portal refused the code." }) },
  )
})

test("Sign out asks once and disconnects the account", async () => {
  const accounts = accountsOf({
    nous: { status: { logged_in: true, account_tier: "pro", free_tier: false } },
  })
  await withBot(
    async (mock) => {
      await openNous()
      await click(button("Sign out"))
      await until(() => !!find('[role="alertdialog"]'), "the sign-out ask")
      assert.equal(mock.calls.disconnects.length, 0, "nothing is sent before the answer")
      const ask = find('[role="alertdialog"]')!
      const yes = [...ask.querySelectorAll("button")].find(
        (b) => b.textContent?.trim() === "Sign out",
      )
      await click(yes ?? null)
      await until(() => !dialog(), "the sheet closes after the disconnect")
      assert.equal(mock.calls.disconnects.length, 1)
      await until(
        () => (matching("Nous Portal")?.textContent ?? "").includes("Not connected"),
        "the row reads not connected",
      )
    },
    { accounts },
  )
})

test("a host hint stands in place of Sign out", async () => {
  const accounts = accountsOf({
    nous: {
      status: { logged_in: true, account_tier: "pro", free_tier: false },
      hint: CODEX_HINT,
    },
  })
  await withBot(
    async () => {
      await openNous()
      assert.equal(button("Sign out"), null, "no Sign out where the host refuses one")
      assert.equal(
        find('[data-account-hint]')?.textContent?.trim(),
        CODEX_HINT,
        "the host's own hint is the sheet's sentence",
      )
    },
    { accounts },
  )
})

test("the profile lists a signed-in account", async () => {
  const accounts = accountsOf({
    nous: { status: { logged_in: true, account_tier: "pro", free_tier: false } },
  })
  await withBot(
    async () => {
      await until(
        () => (matching("Nous Portal")?.textContent ?? "").includes("pro"),
        "the signed-in account row on the profile",
      )
      assert.equal(
        matching("ChatGPT or Codex Subscription"),
        null,
        "a signed-out account stays off the profile list",
      )
      assert.ok(matching("Add new provider"), "the Providers section keeps its adding row")
    },
    { open: false, accounts },
  )
})

test("a signed-out account stays off the profile list", async () => {
  await withBot(
    async (mock) => {
      await until(() => mock.calls.reads >= 1, "the profile's accounts read")
      await settle()
      assert.equal(
        matching("Nous Portal"),
        null,
        "a signed-out account is not one of the bot's providers yet",
      )
      assert.ok(matching("Add new provider"), "the Providers section still stands")
    },
    { open: false, accounts: accountsOf() },
  )
})
