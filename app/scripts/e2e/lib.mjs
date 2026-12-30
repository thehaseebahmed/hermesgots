// Shared setup for the e2e flows: a browser on the app (APP_URL) with its first bot pointed at the
// mock Hermes (MOCK_URL), and helpers to seed chats, send, wait and take screenshots. The CLI
// (`pnpm e2e`, `cli.mjs`) starts the servers and sets these variables; a flow also runs on its own.
import assert from "node:assert/strict"
import { mkdirSync } from "node:fs"
import { statfsSync } from "node:fs"

export { assert }
export const app = process.env.APP_URL ?? "http://127.0.0.1:15173"
export const mock = process.env.MOCK_URL ?? "http://127.0.0.1:18642"
/** The Gots plugin's change stream, as the app opens it. */
export const eventsUrl = /\/events(?:\?|$)/
/** The press that sends in either state of the device's Send on Enter switch (ADR 0078). */
export const SEND_CHORD = "Control+Enter"

/**
 * Console noise the environment makes rather than the app: the dev server ships a verification SDK
 * that dials a local daemon this harness has none of, and the browser logs the refused socket
 * itself. A flow that reads the console for errors asks this first.
 */
export const environmentNoise = (text) => /ws:\/\/localhost:\d+\/reticle/.test(text)
const shots = process.env.SHOTS_DIR
const headed = process.env.E2E_HEADED === "1"
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright")

/** A short id so each run's sessions are new to the mock, which keeps its state between flows. */
export const runId = () => Math.random().toString(36).slice(2, 8)

/** The page's own words, in the order the app drew them. */
export const drawn = (page) => page.evaluate(() => document.body.innerText)

/** The title the item lane draws: what the list opened beside itself. */
export const itemTitle = (page) =>
  page.evaluate(
    () =>
      document
        .querySelector('[data-slot="item-lane"] [data-slot="header-title"]')
        ?.textContent?.trim() ?? "",
  )

/** How deep in the browser's history the page stands: 0 is a press from leaving the app. */
export const rung = (page) => page.evaluate(() => window.history.state?.idx ?? null)

/** A user's words, long enough that a few turns fill a phone's pane. */
export const long = (name, turns = 10) =>
  `${name}: ` + Array.from({ length: turns }, (_, i) => `The ${name}'s point ${i + 1}.`).join(" ")

/** A PNG of the page's own making, so a flow carries no binary of its own. */
export const png = (page) =>
  page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 64, height: 48 })
    const context = canvas.getContext("2d")
    context.fillStyle = "#3b7"
    context.fillRect(0, 0, 64, 48)
    context.fillStyle = "#fff"
    context.fillRect(8, 8, 24, 30)
    return canvas.toDataURL("image/png").split(",")[1]
  })

/**
 * A pick through the composer's `+`: the source's own button, and the chooser the browser opens in
 * answer. Answers whether the button was offered, so a caller can assert the gate it saw — a host
 * without the plugin's `attachments` feature leaves Files out of reach. A bot's screen draws Main's
 * composer beside the chat it has open, so the picker meant is the open chat's: the last one, as the
 * field `helpers.composer` reaches is.
 */
export async function pick(page, source, file) {
  const add = page.getByRole("button", { name: "Add context" }).last()
  await add.click()
  const button = page.getByRole("button", { name: source, exact: true })
  await button.waitFor({ timeout: 10_000 })
  const offered = await button.isEnabled()
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser", { timeout: 10_000 }),
    button.click(),
  ])
  await chooser.setFiles(file)
  return offered
}

/**
 * Resolves once nothing the clock drives is still moving: a sheet's slide, a pane's push, a fade.
 * Two frames first, so a transition the last step started has been created; then every animation
 * with an end — a spinner, a skeleton's pulse and a bot's idle motion have none — has reached it. A
 * box read before then is a moving target. An animation a scroll places rather than the clock is
 * skipped: a chat thread too short to scroll leaves its fade's scroll timeline before its range, so
 * it can sit pending for as long as the page is open.
 */
export async function settled(page, timeout = 5_000) {
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  )
  await page.waitForFunction(
    () =>
      document
        .getAnimations()
        .every(
          (animation) =>
            animation.effect?.getComputedTiming().iterations === Infinity ||
            !(animation.timeline instanceof DocumentTimeline) ||
            (animation.playState !== "running" && !animation.pending),
        ),
    undefined,
    { timeout, polling: "raf" },
  )
}

/** A screenshot of the page at rest: animations with an end are run to it, and endless ones stop. */
const capture = (page, path) => page.screenshot({ path, animations: "disabled" })

/**
 * Launches Chromium for a flow or a probe. Playwright passes `--disable-dev-shm-usage` by default —
 * right for docker's 64MB /dev/shm — which points Chromium's shared memory at /tmp as unlinked
 * files instead. A page load can hold hundreds of MB of those, a small /tmp fills, and the next
 * navigation dies with ERR_INSUFFICIENT_RESOURCES. Where /dev/shm has room, Chromium keeps it.
 */
export function launch(chromium, headless = true, args = []) {
  const shm = statfsSync("/dev/shm")
  const room = shm.bavail * shm.bsize
  return chromium.launch({
    headless,
    args: ["--no-sandbox", ...args],
    ...(room >= 512 * 1024 * 1024 ? { ignoreDefaultArgs: ["--disable-dev-shm-usage"] } : {}),
  })
}

/**
 * Wraps a page's navigations so each one waits for the module graph before the next can begin. The
 * module graph finishes after the load event; a second navigation during it exhausts the browser's
 * pending-request cap, and the new page then fetches nothing at all (a white screen). The wait is
 * the page's code requests landing — module graphs are what a navigation abandons and what piles
 * up — and it gives up after 8s, so a module the client has lost simply moves on. A graph that
 * takes its time under four lanes' contention lands in a couple of seconds once the dev server
 * is warm; a wait longer than this only ever waits out a lost request.
 */
export async function settleNav(page) {
  // The memory cache keeps every module body the page has ever fetched, each in its own
  // shared-memory region at 2MB granularity — hundreds per route graph. Five routes in one browser
  // reach a gigabyte, and when the regions stop being pruned the next navigation dies with
  // ERR_INSUFFICIENT_RESOURCES (a white page). Re-fetching is Vite's transform cache, not the
  // network: the dev server already holds every transformed module.
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Network.enable")
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true })
  const streams = eventsUrl
  // What must land before the next navigation is the module graph — code the page asked for. A
  // bot's picture, a host probe or an API read is not part of it, and several of those never settle
  // client-side at all, so waiting on one burns the whole cap and delays every case for nothing.
  const code = /\.(?:m?js|[jt]sx|css)(?:\?|$)/
  const pending = new Map()
  page.on("request", (request) => {
    if (!streams.test(request.url()) && code.test(request.url())) pending.set(request, Date.now())
  })
  const landed = (request) => pending.delete(request)
  page.on("requestfinished", landed)
  page.on("requestfailed", landed)
  if (process.env.E2E_PROBE_NAV) {
    page.on("requestfailed", (request) =>
      console.log(`[req-fail ${request.failure()?.errorText}] ${request.url().split("/").at(-1)}`),
    )
    page.on("response", (response) => {
      if (response.status() === 404) console.log(`[404] ${response.url()}`)
    })
  }
  const settle = async (since) => {
    for (const end = Date.now() + 8_000; Date.now() < end;) {
      // Requests older than this navigation are the last page's stragglers: an abandoned fetch
      // neither finishes nor fails in the client, and waiting on one burns the whole cap and then
      // still leaves the page to the next navigation. Only this document's graph counts.
      for (const [request, at] of pending) if (at < since) pending.delete(request)
      if (![...pending.values()].some((at) => at >= since)) return
      await new Promise((done) => setTimeout(done, 100))
    }
  }
  for (const name of ["goto", "reload"]) {
    const navigate = page[name].bind(page)
    page[name] = async (...args) => {
      const since = Date.now()
      const result = await navigate(...args)
      await settle(since)
      if (process.env.E2E_PROBE_NAV) {
        const mock = process.env.MOCK_URL
        const state = await page
          .evaluate(async (mock) => {
            const race = (work, label) =>
              Promise.race([
                work.then(() => `${label}-ok`),
                new Promise((no) => setTimeout(() => no(`${label}-hung`), 3000)),
              ])
            const db = await race(import("/src/lib/db.ts"), "db")
            const root = document.querySelector("#root")?.childElementCount
            const more =
              root > 0
                ? ""
                : ` ${await race(import("/src/routes/routines.tsx"), "route")} ${await race(
                    fetch(`${mock}/api/jobs?include_disabled=true`).then((r) => r.status),
                    "jobs",
                  )}`
            return `${document.readyState} root=${root} ${db}${more}`
          }, mock)
          .catch((error) => error.message.slice(0, 60))
        console.log(
          `[nav ${new URL(page.url()).pathname}] ${state} pending=${[...pending.keys()]
            .map((r) => r.url())
            .join(",")}`,
        )
      }
      return result
    }
  }
  return page
}

/** The two devtools of this image that sit where a screen keeps its own bottom-right control. */
export async function hideDevtools(page) {
  // The component library mounts a devtools bunny of its own in a development build, in a root of
  // its own over the bottom-right of every page — where a screen's Send sits. Its own opt-out is
  // the flag it checks before mounting, so no flow has to click around a widget no user has.
  await page.addInitScript(() => {
    globalThis[Symbol.for("openui.devtools.autoMount")] = true
  })
  // The dev image adds Reticle's presenter, whose button sits over the app's bottom-right corner —
  // where a sheet's Send and a canvas's Edit pill are. It is a devtools widget of the image rather
  // than anything a user has, and its own panel is driven by hand, so a flow hides it and drives the
  // app the reader gets.
  await page.addInitScript(() => {
    // `[data-reticle-overlay]` is the root the `@reticlehq/browser` presenter mounts in this image
    // (`presenter/shell`), and hiding it is what keeps its button off the app's bottom-right corner.
    // A frame has no devtools of its own, and a canvas's page is the document under test.
    if (window.top !== window) return
    const hide = () => {
      const style = document.createElement("style")
      style.setAttribute("data-e2e-devtools", "")
      style.textContent = "[data-reticle-overlay]{display:none !important}"
      document.head?.append(style)
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", hide)
    else hide()
  })
}

/**
 * Opens the app with the bot set up, runs `body`, and closes the browser. A failure saves
 * `failed.png` (with SHOTS_DIR set) before it is thrown. `touch` gives the page a touchscreen, for a
 * flow that has to send a real finger — off by default, so every other flow keeps a mouse-only page.
 * `account` signs the browser in (see `signIn`) before the app loads, for a flow whose screen needs
 * the account — a bot pointed at the mock either way. The `shot` the body is given takes a second
 * argument, a page other than the one the flow drove, for a screen that opens in a tab of its own.
 */
export async function flow(
  name,
  body,
  { viewport = { width: 1440, height: 900 }, dark, touch, account } = {},
) {
  const browser = await launch(chromium, !headed)
  const page = await settleNav(
    await browser.newPage({
      viewport,
      colorScheme: dark ? "dark" : "light",
      ...(touch ? { hasTouch: true } : {}),
    }),
  )
  // The bot's named host answers as the mock does: the request goes to `mock` with its path, and the
  // browser keeps the address it asked for — the same protocol, so the address can be swapped.
  await page.route(TEST_HOST, async (route) => {
    const url = new URL(route.request().url())
    await route.continue({ url: `${mock}${url.pathname}${url.search}` })
  })
  await hideDevtools(page)
  // The account has to be in place before the document that reads it: the init script lands on the
  // next navigation, which is the flow's own `goto`.
  if (account) await signIn(page.context())
  const shot = async (step, target = page) => {
    if (!shots) return
    mkdirSync(shots, { recursive: true })
    const path = `${shots}/${name}-${step}.png`
    await capture(target, path)
    return path
  }
  try {
    await page.goto(app)
    const profileId = await setUpBot(page)
    await body({ page, profileId, shot, ...helpers(page) })
  } catch (error) {
    await shot("failed").catch(() => {})
    throw error
  } finally {
    await browser.close()
  }
}

/**
 * The address a flow's bot answers at: a `.test` host, which `flow` answers with the mock. A row
 * names a bot by its own name (ADR 0149), so this address stands in for a host and never a name.
 */
export const botHost = "http://test-bot.test"

/** Any name under `.test` is a bot's host in a flow, and every one of them answers as the mock. */
export const TEST_HOST = /^http:\/\/[a-z0-9.-]+\.test\//

const botPatch = (baseUrl) => ({
  baseUrl: `${baseUrl}/v1`,
  apiKey: process.env.E2E_API_KEY ?? "mock-key",
  pluginChats: true,
  // A bot on a Host is one of its profiles: the name is what seats it in a room, and what the
  // sidebar's Rooms section needs to offer New room (ADR 0124, ADR 0138).
  hermesProfile: "default",
})

/** Points the first bot at the mock and skips the setup wizard; answers the bot's id. */
export async function setUpBot(page) {
  return page.evaluate(async (patch) => {
    const { db } = await import("/src/lib/db.ts")
    const profile = (await db.profiles.toArray())[0]
    await db.profiles.update(profile.id, { ...patch, name: "Test bot" })
    // Developer's **Hide Chat, Projects and Code** is on by default; these flows drive the three
    // screens, so their device turns it off explicitly. AFK's own switch is off by default, and the
    // flows draw its surfaces, so it is turned on here too.
    await db.settings.put({
      id: "settings",
      activeProfileId: profile.id,
      onboarded: true,
      hideListScreens: false,
      afk: true,
    })
    return profile.id
  }, botPatch(botHost))
}

const hostAuth = { Authorization: `Bearer ${process.env.E2E_API_KEY ?? "mock-key"}`, "Content-Type": "application/json" }

/** What the plugin holds for a session's queue: the items waiting, and the runs it started. */
export async function queueOf(sessionId) {
  const res = await fetch(
    `${mock}/api/plugins/gots/sessions/${encodeURIComponent(sessionId)}/queue`,
    { headers: hostAuth },
  )
  return res.json()
}

/** Starts a turn straight on the host, as another device would. */
export async function startRun(sessionId, input) {
  const res = await fetch(`${mock}/v1/runs`, {
    method: "POST",
    headers: hostAuth,
    body: JSON.stringify({ session_id: sessionId, input }),
  })
  assert.equal(res.status, 202, `the host starts "${input}"`)
  return (await res.json()).run_id
}

/**
 * Writes a session's transcript on a host, as Hermes's own session DB holds it. A screen that reads
 * the host draws these rows, so a seed aimed at one writes here rather than into the device's copy.
 * `timestamp` is Hermes's unit, seconds since the epoch.
 */
export async function writeTranscript(host, sessionId, rows) {
  const res = await fetch(`${host}/__mock/transcript`, {
    method: "POST",
    headers: hostAuth,
    body: JSON.stringify({ session_id: sessionId, rows }),
  })
  assert.equal(res.status, 200, `the host takes ${rows.length} rows for ${sessionId}`)
}

export async function runStatus(id) {
  const res = await fetch(`${mock}/v1/runs/${id}`, { headers: hostAuth })
  return (await res.json()).status
}

export async function addBot(page, { name, messages, hour = 3_600_000 }) {
  return page.evaluate(
    async ({ name, messages, patch, hour }) => {
      const { addProfile, createConversation, db } = await import("/src/lib/db.ts")
      const profile = await addProfile({ ...patch, name, model: "hermes-agent" })
      // One chat of its own, holding these rows: a bot's chats are its own, made when one is spoken
      // in (G1) — nothing makes a Main for it.
      const chat =
        messages.length > 0
          ? await createConversation(profile.id, { title: `${name}'s chat` })
          : null
      if (chat) {
        const now = Date.now()
        await db.messages.bulkPut(
          messages.map((content, index) => ({
            id: `${chat.id}-${index}`,
            conversationId: chat.id,
            role: index % 2 ? "assistant" : "user",
            content,
            status: "done",
            createdAt: now - hour + index,
          })),
        )
      }
      return profile.id
    },
    { name, messages, patch: botPatch(mock), hour },
  )
}

/**
 * A chat of its own on the new chat screen (chat-next), which a callable bot opens: seeded, drawn,
 * and ready for a send.
 */
export async function openChatNext({ page, seed }, { id, title }) {
  await page.evaluate(async () => {
    const { saveSettings } = await import("/src/lib/db.ts")
    await saveSettings({ developer: true })
  })
  const chat = `${id}-${runId()}`
  await seed([{ id: chat, title }])
  await page.goto(`${app}/c/${chat}`)
  // A bot's chat opens beside its Main, which draws first: until the chat's own pane is there and
  // ready (an inert pane's field is no textbox at all), the last field on the page — the one `send`
  // types into — is Main's.
  await page
    .locator('[data-chat-next][data-pane]:not([data-pane="main"]):not([inert])')
    .last()
    .waitFor({ timeout: 20_000 })
}

/** The chat `openChatNext` opened: its own pane, never the bot's Main drawn beside it. */
export const chatPane = (page) =>
  page.locator('[data-chat-next][data-pane]:not([data-pane="main"])').last()

/** The button a question offers for `choice`. Anchored at the start of the label, which a
 * recommended first choice carries the badge after, so one label's start never matches inside
 * another's. */
export const choiceButton = (scope, choice) =>
  scope.getByRole("button", {
    name: new RegExp(`^${choice.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
  })

/** The one page of a question card showing, where the card holds a call's questions as pages. */
export const questionPage = (scope) => scope.locator("[data-question-page]:not([inert])")

/**
 * Answers the question in `scope` — by picking one of its choices, or by typing into it — and
 * presses `press`, waiting on nothing further. A card holding a call's questions is one form shown a
 * page at a time: the answer goes on the page showing, and a page before the last presses Next.
 */
export async function answerWith(scope, { pick, type }, press = "Send") {
  const page = (await questionPage(scope).count()) ? questionPage(scope) : scope
  if (pick) await choiceButton(page, pick).first().click()
  else await page.getByPlaceholder("Type your answer").fill(type)
  // The press is the card's, not the page's: the footer sits outside the pages — and never a
  // composer's own Send, which a bot's Main beside the chat draws too. A page before a form's last
  // moves on with Next; only the last sends.
  await scope.locator("[data-slot=card]").getByRole("button", { name: press, exact: true }).click()
}

/** Answers the question the host asked with `choice`, and waits for the thread's card to read it. */
export async function answerQuestion(page, choice) {
  const thread = page.locator("[aria-label=Messages]")
  await answerWith(page, { pick: choice })
  await thread.getByText("Answered", { exact: true }).waitFor({ timeout: 30_000 })
  await thread.getByText(choice, { exact: true }).waitFor({ timeout: 30_000 })
  assert.equal(await thread.getByText("No answer", { exact: true }).count(), 0, "not a miss")
}

/**
 * Counts, frame by frame, the frames in which a waiting question's form left the composer or its one
 * line left the thread *after* being drawn. A blink is what the claim is about, and a poll sees only
 * the frames it lands on; `window.__questionLost()` reads the counts and ends the watching.
 */
export async function watchQuestion(page) {
  await page.evaluate(() => {
    const state = { formSeen: false, form: 0, lineSeen: false, line: 0 }
    const scan = () => {
      const slot = document.querySelector("[data-slot=composer-slot]")
      const thread = document.querySelector("[aria-label=Messages]")
      const form = Boolean(slot?.textContent?.includes("Question"))
      const line = Boolean(thread?.textContent?.includes("Waiting for your answer"))
      if (form) state.formSeen = true
      else if (state.formSeen) state.form += 1
      if (line) state.lineSeen = true
      else if (state.lineSeen) state.line += 1
      return state
    }
    const observer = new MutationObserver(scan)
    observer.observe(document, { subtree: true, childList: true, characterData: true })
    scan()
    window.__questionLost = () => {
      observer.disconnect()
      return state
    }
  })
}

/**
 * Opens General's Fallback providers drill-in — where the chain Hermes tries after a bot's main model
 * lives — and answers once its rows are on screen.
 */
export async function openFallbacks(page, profileId) {
  await page.goto(`${app}/settings/bots/${profileId}/general`)
  const row = page.locator('[data-setting="fallback_providers"]')
  await row.waitFor({ timeout: 15_000 })
  await row.click()
  await page.waitForURL(
    (url) => url.pathname === `/settings/bots/${profileId}/general/fallback_providers`,
    { timeout: 15_000 },
  )
}

/**
 * Picks a model in the model picker's sheet. The sheet's field is an `input type=search`, a searchbox
 * to the accessibility tree rather than a textbox, and every pick is scoped to the dialog because the
 * screen under it may show a row for the same model.
 */
export async function pickModel(page, query, label) {
  const picker = page.getByRole("dialog")
  await picker.getByRole("searchbox", { name: "Search models" }).fill(query)
  await picker.getByRole("radio", { name: label }).first().click()
}

/** The signed-in account the wizard flows start from, and the one `flow`'s `account` seeds. */
export const accountUser = {
  id: "11111111-2222-4333-8444-555555555555",
  email: "tester@example.com",
}

/**
 * Signs a browser context in to Identity and stubs the site's functions an account reads: the sync
 * document endpoint, the community leaderboard and Identity's settings. `vault` is "missing" for a
 * first run, "exists" for an account that already has one, or a holder `{ data }` the flow seeds —
 * that stub then behaves like the sync function, serving what it holds and taking writes with etags,
 * so a flow can watch a vault change over several writes. Answers `session`, the `vaults` every
 * vault PUT carried, the `held` holder itself and the `joins` the leaderboard took. The caller
 * supplies the page (and closes the browser).
 */
export async function signIn(context, { vault = "exists" } = {}) {
  const now = Math.floor(Date.now() / 1000)
  const expires = now + 3600
  const jwtPayload = Buffer.from(JSON.stringify({ sub: accountUser.id, exp: expires })).toString(
    "base64url",
  )
  const session = {
    ...accountUser,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    url: `${app}/.netlify/identity`,
    token: {
      access_token: `h.${jwtPayload}.s`,
      token_type: "bearer",
      expires_at: expires * 1000,
      refresh_token: "r",
    },
  }
  await context.addInitScript(
    (session) => localStorage.setItem("gotrue.user", JSON.stringify(session)),
    session,
  )
  await context.addCookies([{ name: "nf_jwt", value: session.token.access_token, url: app }])

  const vaults = []
  // A vault the flow seeds (`{ data }`) is served like the sync function's: written over its etag,
  // and what it holds changes with each write.
  const held = typeof vault === "object" ? vault : undefined
  let etag = "v1"
  await context.route("**/.netlify/functions/sync?**", async (route) => {
    const request = route.request()
    const doc = new URL(request.url()).searchParams.get("doc")
    if (request.method() === "PUT") {
      const body = request.postDataJSON()
      if (doc === "vault") {
        vaults.push(body.data)
        if (held) {
          if (body.etag && body.etag !== etag) return route.fulfill({ status: 412, json: {} })
          held.data = body.data
          etag = `v${Number(etag.slice(1)) + 1}`
        }
      }
      return route.fulfill({ json: { ok: true } })
    }
    const data = held ? held.data : {}
    if (doc === "vault" && (held ? data !== undefined : vault !== "missing"))
      return route.fulfill({ json: { data, etag } })
    return route.fulfill({ status: 404, json: { error: "missing" } })
  })

  const joins = []
  await context.route("**/.netlify/functions/community?**", async (route) => {
    const url = new URL(route.request().url())
    if (url.searchParams.get("route") !== "join") return route.fulfill({ json: { joined: false } })
    joins.push(route.request().method())
    return route.fulfill({
      json: {
        joined: true,
        login: "tester",
        via: "github",
        totals: { today: 0, week: 0, month: 0 },
      },
    })
  })

  // The account a sign-in belongs to: the harness's one identity is its own account, and the app
  // keys its sealed documents by that id (`netlify/lib/accounts.ts`).
  await context.route("**/.netlify/functions/account?**", (route) =>
    route.fulfill({ json: { owner: accountUser.id } }),
  )

  // Identity's settings say which sign-in providers are on; without GitHub the app is unavailable.
  await context.route("**/.netlify/identity/**", (route) =>
    route.request().url().endsWith("/settings")
      ? route.fulfill({
          json: { external: { github: true }, autoconfirm: false, disable_signup: false },
        })
      : route.fulfill({ status: 500, body: "" }),
  )
  return { session, vaults, held, joins }
}

/**
 * A browser signed in to Identity with the sync, community and Identity routes stubbed, for a flow
 * that has to start before the wizard — see `signIn` for what `vault` means. `shot(name)` saves a
 * screenshot. The caller closes `browser`.
 */
export async function signedIn({ width = 1440, dark = false, vault = "exists" } = {}) {
  const browser = await launch(chromium, !headed)
  const context = await browser.newContext({
    viewport: { width, height: width < 768 ? 844 : 768 },
    colorScheme: dark ? "dark" : "light",
  })
  const { session, vaults, joins } = await signIn(context, { vault })

  const page = await settleNav(await context.newPage())
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  return {
    browser,
    context,
    page,
    session,
    vaults,
    joins,
    errors,
    async shot(name) {
      if (!shots) return
      mkdirSync(shots, { recursive: true })
      await capture(page, `${shots}/${name}.png`)
    },
  }
}

/** The laptop and the phone in the dark, which a flow checks its marks at; the height convention is `cli.mjs`'s. */
export const LOOKS = [1440, 390].map((width) => ({
  look: width < 768 ? "phone-dark" : "laptop",
  options: { viewport: { width, height: width < 768 ? 844 : 900 }, dark: width < 768 },
}))

/**
 * The basemap a map's tiles were asked for, from their URLs: the theme `map-surface.tsx` names, and
 * `none` where the layer hasn't been pointed anywhere yet. One reading for every flow that checks
 * that the map follows the screen.
 */
export const basemapOf = (tiles) =>
  tiles.some((tile) => tile.includes("World_Dark_Gray_Base"))
    ? "dark"
    : tiles.some((tile) => tile.includes("World_Street_Map"))
      ? "light"
      : "none"

/** The middle of the element a selector reaches, in the page's own px: where a drag starts. */
export const centreOf = (page, selector) =>
  page.evaluate((sel) => {
    const box = document.querySelector(sel).getBoundingClientRect()
    return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) }
  }, selector)

/**
 * One element's box, in the page's own px: its edges and its size, or nothing where the selector
 * reaches none — so a caller asserts a box it expects and reads `null` for one that may not be
 * drawn (a pane, a row) without hand-rolling `getBoundingClientRect` around the page again. Every
 * edge claim in a flow reads a box through this, so two of them cannot measure differently.
 */
export const boxOf = (page, selector) =>
  page.evaluate((sel) => {
    const node = document.querySelector(sel)
    if (!node) return null
    const { x, y, width, height } = node.getBoundingClientRect()
    return { left: x, top: y, width, height, right: x + width, bottom: y + height }
  }, selector)

/**
 * How far a row's mark — the picture a row draws for its bot — sits from the row's own centre line,
 * in the page's px: 0 when it hangs on the line. Strict, so a row or a mark the selectors cannot
 * reach fails here rather than measuring nothing and reading as centred.
 */
export const markOffsetIn = (page, rowSelector, markSelector = '[role="img"]') =>
  page.evaluate(
    ([rowSelector, markSelector]) => {
      const row = document.querySelector(rowSelector)
      const mark = row?.querySelector(markSelector)
      if (!row || !mark) throw new Error(`no row or mark for ${rowSelector} → ${markSelector}`)
      const outer = row.getBoundingClientRect()
      const inner = mark.getBoundingClientRect()
      return Math.round((inner.top + inner.height / 2 - (outer.top + outer.height / 2)) * 100) / 100
    },
    [rowSelector, markSelector],
  )

/**
 * One finger from `at`, moving `dy` px down the screen: a thumb's swipe, sent through the browser's
 * own input pipeline so `touch-action` and the handler decide what it does. Ten moves, a frame apart,
 * as a hand makes them, and settled afterwards.
 */
export async function swipeBy(page, at, dy) {
  const client = await page.context().newCDPSession(page)
  try {
    const steps = 10
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: at.x, y: at.y }],
    })
    for (let step = 1; step <= steps; step += 1) {
      await client.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: at.x, y: Math.round(at.y + (dy * step) / steps) }],
      })
      await page.waitForTimeout(16)
    }
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  } finally {
    await client.detach()
  }
  await settled(page)
}

/** One finger held still at `at` for `ms` and lifted, through the browser's own touch input. */
export async function holdAt(page, at, ms) {
  const client = await page.context().newCDPSession(page)
  try {
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: at.x, y: at.y }],
    })
    await page.waitForTimeout(ms)
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  } finally {
    await client.detach()
  }
  await settled(page)
}

/** One finger, or a mouse, dragging from `at` by the given px, settled afterwards. */
export async function dragBy(page, at, dx, dy) {
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x + dx, at.y + dy, { steps: 10 })
  await page.mouse.up()
  await settled(page)
}

function helpers(page) {
  const composer = page.getByRole("textbox").last()
  return {
    /** The chat's field, as `send` types into it: one owner for "the last textbox is the composer". */
    composer,
    centreOf: (selector) => centreOf(page, selector),
    drag: (at, dx, dy) => dragBy(page, at, dx, dy),
    /** A thread's message row holding `text`. */
    row: (text) => page.locator("[data-slot=message]").filter({ hasText: text }),
    /** Sends a photo from the page, as the composer's own attachment flow would. */
    photo: (chatId, text) =>
      page
        .evaluate(
          async ([id, text]) => {
            const { prepareAttachment } = await import("/src/lib/attachments.ts")
            const { sendMessage } = await import("/src/lib/chat.ts")
            const canvas = Object.assign(document.createElement("canvas"), { width: 8, height: 8 })
            const blob = await new Promise((done) => canvas.toBlob(done, "image/png"))
            const photo = await prepareAttachment(
              new File([blob], "photo.png", { type: "image/png" }),
              true,
            )
            void sendMessage(id, text, { attachments: [photo] })
          },
          [chatId, text],
        )
        .catch(() => undefined),
    /** Writes chats straight to Dexie: `{ id, title, projectId? }`, titled for good. */
    async seed(chats) {
      await page.evaluate(async (chats) => {
        const { db } = await import("/src/lib/db.ts")
        const profile = (await db.profiles.toArray())[0]
        const at = Date.now()
        await db.conversations.bulkPut(
          chats.map((chat) => ({
            profileId: profile.id,
            hermesSessionId: `${chat.id}-${Math.random().toString(36).slice(2, 8)}`,
            createdAt: at - 1000,
            updatedAt: at,
            changedAt: at,
            titleEdited: true,
            ...(chat.projectId ? { draftAt: at } : {}),
            ...chat,
          })),
        )
      }, chats)
    },
    /**
     * Starts a chat of its own and opens it, so a flow never sends into whichever one the app
     * restored; `{ title }` names it, and its id is the answer.
     */
    async newChat({ title } = {}) {
      const id = await page.evaluate(async (named) => {
        const { createConversation, db } = await import("/src/lib/db.ts")
        const profile = (await db.profiles.toArray())[0]
        return (await createConversation(profile.id, named ? { title: named } : undefined)).id
      }, title ?? null)
      await page.goto(`${app}/c/${id}`)
      return id
    },
    /** Types into the composer and sends. */
    async send(text) {
      await composer.fill(text)
      await composer.press(SEND_CHORD)
    },
    /**
     * The chat's reply as the screen draws it. A chat reads its host's transcript, and this device
     * keeps those rows rather than its own messages, so the reply is the last turn folded from them
     * (ADR 0111). A turn still being written has no row yet — chat-next holds it as the session's own
     * `live` record until the transcript answers for it (ADR 0110) — so a reply mid-stream is read from
     * that turn. A chat the device holds messages for — one a flow seeded, or a send the host never
     * took — answers from those instead.
     */
    lastReply(chatId) {
      return page.evaluate(async (id) => {
        const { db, getMessages } = await import("/src/lib/db.ts")
        const { readRows } = await import("/src/chat-next/store.ts")
        const { foldTurns, thinkingOf } = await import("/src/chat-next/fold.ts")
        const { anchoredKept, runsWithSpans } = await import("/src/lib/thinking.ts")
        /** Runs as a flow compares them: a field the app left absent is `null` here. */
        const readRuns = (runs) =>
          (runs ?? []).map((run) => ({
            text: run.text,
            afterToolId: run.afterToolId ?? null,
            spanMs: run.spanMs ?? null,
          }))
        const session = (await db.conversations.get(id))?.hermesSessionId
        // The turn this device is following, while it is still being written: its words and its
        // thinking in the order they arrived, a stretch of thinking riding the part it introduced.
        const writing = session ? (await db.sessionStates.get(session))?.live?.turn : undefined
        if (writing && !writing.done && !writing.failed) {
          const words = []
          let tools = 0
          for (const part of writing.parts) {
            if (part.kind === "text") {
              if (part.text) words.push(part.text)
            } else if (part.kind === "tools") tools += part.calls.length
          }
          // The app's own rule, read here rather than restated: a stretch a call or the answer has
          // closed carries the span this device watched it take, and the one still arriving none.
          const runs = thinkingOf(writing, { working: true })
          const content = words.join("\n\n")
          return {
            status: "streaming",
            length: content.length,
            content,
            reasoning: runs.map((one) => one.text).join("\n\n"),
            runs: readRuns(runs),
            tools,
          }
        }
        const rows = session ? await readRows(db, session, "live") : []
        if (rows.length) {
          const turn = foldTurns(rows).at(-1)
          if (!turn) return null
          const words = turn.parts.flatMap((part) => (part.kind === "text" ? [part.text] : []))
          const record = await db.sessionStates.get(session)
          // The thinking this device watched, kept beside the row that opened the turn: the flows'
          // own reload leg reads the number the live runs wrote from here (ADR 0038).
          const kept = turn.row === undefined ? undefined : record?.thinking?.[turn.row]
          // The app's own rules, as the thread draws them: a live stretch names the call the stream
          // broke it on, which a transcript's own calls may not answer.
          const held = thinkingOf(turn)
          const calls = new Set(
            turn.parts.flatMap((part) =>
              part.kind === "tools" ? part.calls.map((call) => call.id) : [],
            ),
          )
          const runs = held.length ? runsWithSpans(held, kept) : (anchoredKept(kept, calls) ?? [])
          return {
            status: turn.failed ? "error" : record?.live || !turn.done ? "streaming" : "done",
            length: words.join("\n\n").length,
            content: words.join("\n\n"),
            reasoning: runs.map((one) => one.text).join("\n\n"),
            runs: readRuns(runs),
            tools: turn.parts.reduce(
              (count, part) => count + (part.kind === "tools" ? part.calls.length : 0),
              0,
            ),
          }
        }
        // The index the table already carries, not a full fetch sorted in memory: every flow polls
        // this for the reply's own fields while the run is still writing.
        const last = (await getMessages(id)).at(-1)
        return last?.role === "assistant"
          ? {
              status: last.status,
              length: last.content.length,
              content: last.content,
              reasoning: last.reasoning ?? "",
              // A reply's thinking in runs, each with the span this device measured for it.
              runs: (last.reasoningRuns ?? []).map((run) => ({
                text: run.text,
                afterToolId: run.afterToolId ?? null,
                spanMs: run.spanMs ?? null,
              })),
              tools: last.tools?.length ?? 0,
            }
          : null
      }, chatId)
    },
    /** The pull requests the app has stored for a chat. */
    stored(chatId) {
      return page.evaluate(async (id) => {
        const { db } = await import("/src/lib/db.ts")
        return (await db.conversations.get(id))?.prs ?? null
      }, chatId)
    },
    /**
     * Polls `check` until it answers something truthy. Use it over `page.waitForFunction` with an
     * async predicate, whose promise is truthy and so ends the wait at once.
     */
    async until(check, ms, what) {
      for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(500)) {
        const value = await check()
        if (value) return value
      }
      throw new Error(`Timed out after ${ms / 1000}s waiting for ${what}`)
    },
    /**
     * Holds every request matching `pattern` back, so a placeholder can be looked at while the bytes
     * are still coming: `hold()` holds what arrives from then on, `release()` lets it all through. A
     * hold lasts 10s at most, so a flow that throws can't hang. With `fail`, a url ending in it is
     * answered as a file the host can't serve (which reads as "Couldn't load"). This route answers
     * before the flow's own test-host route does, so the request is handed on to that route rather
     * than to the network — `fallback()` is the call for that, where `continue()` would skip it and
     * leave a bot's `.test` host to fail at DNS.
     */
    async held(pattern, fail) {
      const waiting = []
      let holding = false
      await page.route(pattern, async (route) => {
        if (fail && route.request().url().endsWith(fail))
          return route.fulfill({ status: 500, contentType: "text/plain", body: "no capture" })
        if (holding)
          await new Promise((done) => {
            waiting.push(done)
            setTimeout(done, 10_000)
          })
        await route.fallback().catch(() => {})
      })
      return {
        hold: () => {
          holding = true
        },
        release: () => {
          holding = false
          for (const done of waiting.splice(0)) done()
        },
      }
    },
    /**
     * Records every skeleton the page renders from then on, with the box it took: a placeholder can
     * live for a single commit, which polling misses. `skeletons()` reads them, `stopSkeletons()`
     * ends the recording.
     */
    async watchSkeletons() {
      await page.evaluate(() => {
        const boxes = new Map()
        window.__skeletons = []
        window.__skeletonObserver = new MutationObserver(() => {
          for (const node of document.querySelectorAll("[data-slot=skeleton]")) {
            const box = node.getBoundingClientRect()
            boxes.set(node, {
              width: Math.round(box.width),
              height: Math.round(box.height),
              inButton: Boolean(node.closest("button")),
            })
          }
          window.__skeletons = [...boxes.values()]
        })
        window.__skeletonObserver.observe(document.body, { childList: true, subtree: true })
      })
    },
    skeletons() {
      return page.evaluate(() => window.__skeletons ?? [])
    },
    stopSkeletons() {
      return page.evaluate(() => window.__skeletonObserver?.disconnect())
    },
    /**
     * Records whether the page ever shows `text`, from its next navigation on: it watches each change
     * rather than polling, so a line that lives for a single frame is still seen. `sawText()` reads
     * it and `stopText()` ends the watching. The thread is scanned where there is one, since that is
     * where a message's own words are drawn.
     */
    async watchText(watched) {
      await page.addInitScript((text) => {
        window.__sawText = false
        const scan = () => {
          if (window.__sawText) return
          const scope = document.querySelector("[aria-label=Messages]") ?? document.body
          if (scope?.textContent?.includes(text)) window.__sawText = true
        }
        scan()
        window.__textObserver = new MutationObserver(scan)
        window.__textObserver.observe(document, {
          subtree: true,
          childList: true,
          characterData: true,
        })
      }, watched)
    },
    sawText() {
      return page.evaluate(() => Boolean(window.__sawText))
    },
    stopText() {
      return page.evaluate(() => window.__textObserver?.disconnect())
    },
  }
}

export const pass = (text) => console.log(`PASS: ${text}`)

/** The mock's own key, for the calls a flow makes to it as another device would. */
export const mockAuth = {
  "Content-Type": "application/json",
  Authorization: `Bearer ${process.env.E2E_API_KEY ?? "mock-key"}`,
}

/** Posts to one of the mock's own routes, as a flow sets a host's state up. */
export const mockPost = (path, body = {}) =>
  fetch(`${mock}${path}`, { method: "POST", headers: mockAuth, body: JSON.stringify(body) })

/** `mockPost`, answering the body: a route the mock turned down says so by name, not as HTML. */
export const mockJson = async (path, body = {}) => {
  const answer = await mockPost(path, body)
  if (!answer.ok) throw new Error(`the mock refused ${path}: ${answer.status}`)
  return answer.json()
}

/**
 * Compresses a chat on the mock: Hermes rotates `session` onto `child`, as it does mid-run, and
 * keys what comes after on the child. Answers the mock's response, so a flow can assert it took.
 */
export const compress = (session, child) => mockPost("/__mock/compress", { session, child })

/**
 * Creates a project on the mock and waits for the clone to land, so its screen offers the options
 * menu; answers its id. `until` is `helpers(page)`'s poll, and the name is the flow's own so a run's
 * projects are told apart in the mock's list.
 */
export async function makeProject(until, name) {
  const created = await fetch(`${mock}/api/plugins/gots/projects`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: `${name} ${runId()}`, repos: ["mock-user/gots"] }),
  })
  const pending = await created.json()
  const ready = await until(
    async () => {
      const listed = await (await fetch(`${mock}/api/plugins/gots/projects`)).json()
      const found = listed.projects.find((project) => project.slug === pending.slug)
      return found?.status === "ready" ? found : null
    },
    20_000,
    "the mock to finish cloning the project",
  )
  return ready.id
}

/** A project screen with its options menu's AFK pop-up open. */
export async function openAfk(page, screen) {
  await page.goto(screen)
  const options = page.getByRole("button", { name: "Project options" })
  await options.waitFor({ timeout: 15_000 })
  await options.click()
  await page.getByRole("menuitem", { name: "AFK" }).click()
}

/** Says something to the mock's AFK switch, the way the plugin's own write would. */
export const say = (body) =>
  fetch(`${mock}/__mock/afk`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })

/** AFK's answer for a project, read straight from the mock rather than through the app's own sheet. */
export const afkRead = async (projectId) =>
  (await fetch(`${mock}/api/plugins/gots/projects/${projectId}/afk`)).json()

/**
 * Seeds this device's vault the way a returning device's is: a data key minted here, and its locked
 * copy in the device's own database — the state an account's device is in with the vault unlocked.
 * The account's sealed documents are sealed with that key, so whatever a flow answers them with
 * opens on this page. `userId` is the account the page is signed in as.
 */
export async function seedVault(page, userId = accountUser.id) {
  await page.evaluate(async (id) => {
    const vault = await import("/src/lib/vault.ts")
    const { db } = await import("/src/lib/db.ts")
    await db.vault.put({
      id: "key",
      userId: id,
      key: await vault.lockDown(await vault.generateDataKey()),
    })
  }, userId)
}

/** Leaves a project to work on its own: the AFK pop-up opened, the switch turned on and read back. */
export async function afkOn(page, screen, until) {
  await openAfk(page, screen)
  const control = page.getByRole("switch", { name: "Work on its own" })
  await control.waitFor({ timeout: 15_000 })
  await control.click()
  await until(
    async () => (await control.getAttribute("aria-checked")) === "true",
    15_000,
    "the switch to read on",
  )
  return control
}

/**
 * One header row's geometry, read in one measure: `row`, `title`, `line` and `middle` boxes, the
 * `actions` box of the last control they carry, the scroll widths the title and line cut at, and
 * the margins the header's own padding keeps between its shell and the row. The control is the last
 * button inside the actions slot, not the slot itself — the slot stretched to its whole track even
 * when the buttons inside sat at that track's left edge, which is how a row once drew its controls
 * anywhere but the corner and still measured as ending on the row's edge. Boxes are asserted, so a
 * header that draws no title or no action fails by name rather than as a null. The row is the
 * caller's own locator: scoped to the header it came for, so a second header on the screen cannot
 * be measured by mistake, and one `evaluate` wide, so no two boxes can be read a reflow apart.
 */
export async function readHeader(row) {
  assert.equal(await row.count(), 1, `${row} is drawn once`)
  const boxes = await row.evaluate((element) => {
    const box = (node) => {
      if (!node) return null
      const { x, width } = node.getBoundingClientRect()
      return { x, width, right: x + width }
    }
    const title = element.querySelector('[data-slot="header-title"]')
    const line = element.querySelector('[data-slot="header-line"]')
    // The words' own width, not the box's `scrollWidth`: a title cut with an ellipsis reports its box
    // rather than what it holds, so the text is measured by a range over it — what a reader would see
    // if the box let it out.
    const textWidth = (node) => {
      if (!node) return 0
      const range = document.createRange()
      range.selectNodeContents(node)
      return range.getBoundingClientRect().width
    }
    const buttons =
      element.querySelector('[data-slot="header-actions"]')?.querySelectorAll("button") ?? []
    const rowBox = box(element)
    const shell = element.closest("header")?.getBoundingClientRect()
    return {
      row: rowBox,
      title: box(title),
      line: box(line),
      middle: box(element.querySelector('[data-slot="header-middle"]')),
      actions: box(buttons[buttons.length - 1]),
      scroll: textWidth(title),
      client: title?.clientWidth ?? 0,
      lineScroll: textWidth(line),
      lineClient: line?.clientWidth ?? 0,
      marginLeft: shell ? rowBox.x - shell.x : 0,
      marginRight: shell ? shell.right - rowBox.right : 0,
    }
  })
  assert.ok(boxes.title, "the header carries a title")
  assert.ok(boxes.actions, "the header carries an action to hold its corner")
  return boxes
}

/**
 * The set every room of a left-aligned header gets, under `look`: its line drawn where the screen
 * has one, the header's margins kept on both sides, the title starting at the left of the room the
 * controls leave and staying inside that room's right edge, the line starting where the title does,
 * and the actions ending on the row's right edge. One set for every width the flow measures, so a
 * width cannot drift apart from the next.
 */
export const leftAligned = (boxes, look, { line = true } = {}) => {
  // A bot's thread carries its name alone: the line under Main's is the bot's thread count, and a
  // project session's is its repos, so a header without one is asked to read left as it is drawn.
  if (line) assert.ok(boxes.line, `the header draws its line (${look})`)
  assert.ok(
    boxes.marginLeft >= 8 && boxes.marginRight >= 8,
    `the header keeps its margins on both sides at ${look} (${Math.round(boxes.marginLeft)}px left, ${Math.round(boxes.marginRight)}px right)`,
  )
  assert.ok(
    Math.abs(boxes.title.x - boxes.middle.x) <= 2,
    `the title starts at the left of the room the controls leave at ${look} (${Math.round(boxes.title.x)} against ${Math.round(boxes.middle.x)})`,
  )
  assert.ok(
    boxes.title.right <= boxes.middle.right + 2,
    `the title stays inside the room the controls leave at ${look}`,
  )
  if (line)
    assert.ok(
      Math.abs(boxes.line.x - boxes.title.x) <= 2,
      `the line starts where the title does at ${look} (${Math.round(boxes.line.x)} against ${Math.round(boxes.title.x)})`,
    )
  assert.ok(
    Math.abs(boxes.actions.right - boxes.row.right) <= 2,
    `the actions end on the row's right edge at ${look} (${Math.round(boxes.actions.right)} against ${Math.round(boxes.row.right)})`,
  )
}

/**
 * Fails unless the element's text fits on one line. Its height is compared with a line, since a block
 * reports a single client rect whether it wraps or not.
 */
export async function assertOneLine(locator, what) {
  const { height, line } = await locator.evaluate((el) => ({
    height: el.getBoundingClientRect().height,
    line: parseFloat(getComputedStyle(el).lineHeight),
  }))
  assert.ok(height <= line * 1.3, `${what} is on one line (${height}px of ${line}px)`)
}

/**
 * Fails unless the text wraps only after a hyphen, so a code too wide for its box breaks between its
 * groups rather than inside one. Returns the lines it found, for a caller that also cares how many.
 */
export async function assertBreakAtHyphen(locator, what) {
  const lines = await locator.evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    const found = []
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (let index = 0; index < node.data.length; index++) {
        const range = document.createRange()
        range.setStart(node, index)
        range.setEnd(node, index + 1)
        found.push({
          char: node.data[index],
          top: Math.round(range.getBoundingClientRect().top),
        })
      }
    }
    const lines = []
    for (const { char, top } of found) {
      if (lines.at(-1)?.top !== top) lines.push({ top, text: "" })
      lines.at(-1).text += char
    }
    return lines.map((line) => line.text)
  })
  assert.ok(lines.length > 0, `${what} has text to measure`)
  for (const line of lines.slice(0, -1))
    assert.ok(line.endsWith("-"), `${what} breaks at a hyphen, not "${line}"`)
  return lines
}

/**
 * Two rows of one list never share an edge: every row (`data-list-row`) that `scope` selects or holds
 * stands at least 2px clear of the row above it in its own list and column, so two shades — the open
 * row and a hovered one, or two picks — never run into one (ADR 0247), and each is a finger's 44px.
 * `scope` is the list or pane under test, so the sidebar's rows never stand in for a screen that drew
 * none, and the count returned is that scope's, for the caller to say the list drew its rows. `where`
 * names the screen in a failure's message and nowhere else. A row the page does not draw at all
 * (`display: none`) is no row; one collapsed to nothing is measured, and fails.
 */
export async function rowsStandApart(page, where, scope) {
  // Rows are bucketed by their list and by the column they stand in (a left edge within 1px), so each
  // row is measured against the row truly above it.
  const columns = await page.evaluate((sel) => {
    const byList = new Map()
    for (const root of document.querySelectorAll(sel)) {
      const rows = root.matches("[data-list-row]") ? [root] : root.querySelectorAll("[data-list-row]")
      for (const row of rows) {
        if (!row.getClientRects().length) continue
        const box = row.getBoundingClientRect()
        const list = row.closest("ul, nav") ?? row.parentElement
        if (!byList.has(list)) byList.set(list, [])
        const listColumns = byList.get(list)
        let column = listColumns.find((one) => Math.abs(one.left - box.left) <= 1)
        if (!column) listColumns.push((column = { left: box.left, rows: [] }))
        column.rows.push({
          top: box.top,
          bottom: box.bottom,
          name: row.getAttribute("aria-label") || row.textContent.trim().slice(0, 40),
        })
      }
    }
    return [...byList.values()].flat().map((one) => one.rows.sort((x, y) => x.top - y.top))
  }, scope)
  let measured = 0
  for (const rows of columns)
    for (const [index, row] of rows.entries()) {
      measured += 1
      // A min-height lays a row out at exactly its px, and a rect is not snapped to device pixels, so
      // a hair's tolerance only absorbs float error; a 43.5px row is a row too short.
      assert.ok(row.bottom - row.top >= 44 - 0.01, `${where}: "${row.name}" is a finger's target`)
      const above = rows[index - 1]
      if (!above) continue
      const clear = row.top - above.bottom
      assert.ok(
        clear >= 2 - 0.01,
        `${where}: "${above.name}" and "${row.name}" stand ${clear.toFixed(2)}px apart, not 2px`,
      )
    }
  return measured
}
