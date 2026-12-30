// Whatever the reader sends stands in the thread from the press, and stays there, on a host that admits
// a turn posted mid-run to its session's line as Hermes does (`fifo` mock). Three ways in that used
// to leave it out of sight until a long tool call or the running turn came back:
//   - a steer sent during a long tool call, then the page rejoining the run (a reload here, a wake or
//     a stream that reconnects on a phone): the rejoined turn was rebuilt without it, and Hermes
//     writes a steer's row only once the call returns;
//   - a steer sent into a run the page had not joined yet: there was no live turn to draw it on;
//   - a share sent into a chat whose turn is running: it was posted from the share sheet, Hermes held
//     the turn behind the running one, and the thread showed nothing until that turn ended;
//   - a send the reader left while it was on its way, in a chat and in a new one: leaving cancelled
//     the post, and coming back read the host's silence as a message it never took.
import {
  app,
  assert,
  chatPane,
  flow,
  openChatNext,
  queueOf,
  runId,
  pass,
  SEND_CHORD,
  startRun,
} from "./lib.mjs"

const LONG = "run a long tool call"

/** Where the pane shows `words`: in the thread's flow, nowhere, or only in the composer. */
const placeOf = (page, words) =>
  page.evaluate((words) => {
    const pane = [
      ...document.querySelectorAll('[data-chat-next][data-pane]:not([data-pane="main"])'),
    ].at(-1)
    if (!pane) return "absent"
    const hits = [...pane.querySelectorAll("*")].filter(
      (node) =>
        node.children.length === 0 &&
        node.textContent.includes(words) &&
        !node.closest("textarea, [data-slot=input-group-control]"),
    )
    return hits.length ? "shown" : "absent"
  }, words)

/**
 * Samples where `words` is until `done` says the host has written it, and fails on the first sample
 * that finds them gone once they were drawn — or not drawn within `firstMs` of the press.
 */
async function stays(page, words, { firstMs = 1000, done, untilMs = 30_000, what }) {
  const from = Date.now()
  let seen = false
  while (Date.now() - from < untilMs) {
    const place = await placeOf(page, words)
    if (place === "shown") seen = true
    else if (seen)
      assert.fail(`${what}: "${words}" left the thread ${Date.now() - from}ms after the press`)
    else if (Date.now() - from > firstMs)
      assert.fail(`${what}: "${words}" not in the thread ${firstMs}ms after the press`)
    if (seen && (await done())) return
    await page.waitForTimeout(150)
  }
  assert.fail(`${what}: the host never wrote "${words}" in ${untilMs}ms`)
}

const sessionOf = (page) =>
  page.evaluate(async (id) => {
    const { db } = await import("/src/lib/db.ts")
    return (await db.conversations.get(id)).hermesSessionId
  }, new URL(page.url()).pathname.split("/").at(-1))

/** Holds every new run's post for `ms`, as a slow network would, so the reader can leave mid-send. */
const slowPosts = (page, ms) =>
  page.route(/\/v1\/runs$/, async (route) => {
    if (route.request().method() === "POST") await new Promise((done) => setTimeout(done, ms))
    // `fallback`, so the post still goes through the flow's own rewrite to the mock.
    await route.fallback()
  })

/**
 * Leaves the chat a beat after the press and opens it again from the chat list before the post has
 * landed, then follows the message until the reply is in: it must stand there the whole time.
 */
async function leaveAndReturn(page, words, title, what) {
  await page.waitForTimeout(200)
  await page.locator('a[href="/projects"]').first().click()
  await page.waitForTimeout(600)
  await page.locator('a[href="/chat"]').first().click()
  await page.getByText(title).first().click()
  await stays(page, words, {
    firstMs: 1500,
    done: async () => (await chatPane(page).innerText()).includes(REPLY),
    what,
  })
  assert.equal(await placeOf(page, "didn't take the message"), "absent", `${what}: not refused`)
}

const REPLY = "Here's where the space is going"

const steerOn = (page) =>
  page.evaluate(async () => {
    const { saveSettings } = await import("/src/lib/db.ts")
    await saveSettings({ steerByDefault: true, developer: true })
  })

await flow("sent-at-once", async (ctx) => {
  const { page, until, shot } = ctx
  await steerOn(page)
  const pane = chatPane(page)
  const field = () => pane.getByRole("textbox").last()
  const said = (words) => pane.innerText().then((text) => text.includes(words))

  // 1. A steer during a long tool call, and the page joining the run again before the call returns.
  await openChatNext(ctx, { id: "e2e-steer-rejoin", title: "Steer rejoin" })
  await field().fill(LONG)
  await field().press(SEND_CHORD)
  await until(() => said("Starting the build."), 20_000, "the long call under way")
  await until(
    async () => (await field().getAttribute("placeholder")) === "Steer the response…",
    10_000,
    "the field offering the steer",
  )
  const STEER = "also run the linter"
  await field().fill(STEER)
  await field().press(SEND_CHORD)
  await until(async () => (await placeOf(page, STEER)) === "shown", 1000, "the steer at the press")
  await shot("1-steer-at-press")
  // Back online, as a phone coming back is: the run's stream is let go and the run joined again, its
  // turn rebuilt from the replay. The replayed reply types out again, and the steer waits for that
  // typing (ADR 0203), so it is owed back within the typing's cap and then stays.
  await page.evaluate(() => window.dispatchEvent(new Event("online")))
  await page.waitForTimeout(300)
  await until(async () => (await placeOf(page, STEER)) === "shown", 3000, "the steer after a rejoin")
  const rejoined = Date.now()
  await stays(page, STEER, {
    firstMs: 0,
    done: async () => Date.now() - rejoined > 3000,
    what: "a steer across a rejoin",
  })
  await shot("1-steer-after-rejoin")
  // And a page opened again, which draws it from what the device kept. The thread mounts its turn
  // in stages, so it is looked for once that turn is drawn whole.
  await page.reload()
  await pane.waitFor({ timeout: 20_000 })
  await until(() => said("Starting the build."), 10_000, "the turn drawn again")
  // A page opened again joins the run from its start, and the words of the round still running are
  // typed out again from the replay (the transcript has no row of them yet): the steer waits for that
  // typing, as it waits for any (ADR 0203), so it is owed back once the replay is drawn, then stays.
  await page.waitForTimeout(2500)
  await until(
    async () => (await placeOf(page, STEER)) === "shown",
    3000,
    "the steer after a reload",
  )
  await stays(page, STEER, {
    firstMs: 0,
    done: () => said(`Noted: ${STEER}.`),
    what: "a steer after a reload",
  })
  await shot("1-steer-after-reload")
  await until(() => said("The build is done."), 20_000, "the turn's end")
  const steers = await pane.evaluate(
    (node, words) =>
      [...node.querySelectorAll("*")].filter(
        (one) => one.children.length === 0 && one.textContent.trim() === words,
      ).length,
    STEER,
  )
  assert.equal(steers, 1, "the steer is drawn once when its row has landed")
  pass(
    "a steer sent during a long tool call stays in the thread across a rejoin until Hermes reads it",
  )

  // 2. A steer into a run another device started, sent before this page has joined it.
  await openChatNext(ctx, { id: "e2e-steer-unjoined", title: "Steer unjoined" })
  const session = await sessionOf(page)
  await startRun(session, LONG)
  await page.reload()
  await until(
    async () => (await field().getAttribute("placeholder")) === "Steer the response…",
    20_000,
    "the field offering the steer for the host's run",
  )
  const EARLY = "use the release profile"
  await field().fill(EARLY)
  await field().press(SEND_CHORD)
  await stays(page, EARLY, {
    done: () => said(`Noted: ${EARLY}.`),
    what: "a steer before the page joined the run",
  })
  await shot("2-steer-unjoined")
  pass("a steer sent before the page joined the run stands in the thread at once and stays")

  // 3. A share into a chat whose turn is running.
  // Its own title: the mock keeps every flow's chats, and the sheet lists them by title.
  const title = `Share busy ${runId()}`
  await openChatNext(ctx, { id: "e2e-share-busy", title })
  const chatUrl = page.url()
  await field().fill(LONG)
  await field().press(SEND_CHORD)
  await until(() => said("Starting the build."), 20_000, "the long call under way")
  const SHARED = "https://example.com/an-article-to-read"
  await page.evaluate((text) => window.gotsShare({ text }), SHARED)
  await until(async () => page.url().endsWith("/share"), 10_000, "the share sheet")
  // The sheet lists chats as the host answers, so a press can land on a row about to be replaced.
  await until(
    async () => {
      if (page.url() === chatUrl) return true
      await page
        .getByRole("button", { name: new RegExp(title) })
        .first()
        .click({ timeout: 1500 })
        .catch(() => {})
      return false
    },
    10_000,
    "the chat the share went to",
  )
  const busySession = await sessionOf(page)
  await until(async () => (await placeOf(page, SHARED)) === "shown", 1500, "the share at once")
  await shot("3-share-queued")
  // Followed past the hand-off too: the plugin starts it once the build is over, and the turn it
  // opens draws it in the queue's place.
  let started = 0
  await stays(page, SHARED, {
    done: async () => {
      if (!started) {
        const held = await queueOf(busySession)
        if (held.items.length === 0 && held.sent.length > 0) started = Date.now()
      }
      return started > 0 && Date.now() - started > 4000
    },
    untilMs: 45_000,
    what: "a share into a running chat",
  })
  await shot("3-share-started")
  pass("a share sent into a running chat is drawn at once, queued behind the turn, and stays")

  // 4. A send left on its way, in a chat that has a record.
  await slowPosts(page, 3000)
  const leftTitle = `Left mid-send ${runId()}`
  await openChatNext(ctx, { id: `e2e-left-${runId()}`, title: leftTitle })
  const LEFT = "tidy the disk please"
  await field().fill(LEFT)
  await field().press(SEND_CHORD)
  await leaveAndReturn(page, LEFT, leftTitle, "a send left on its way")
  await shot("4-left-mid-send")
  pass("a send the reader left on its way still reaches the host, and stands when they come back")

  // 5. The same from a new chat, whose first send is handed to the thread it opens.
  await page.goto(`${app}/new-chat`)
  const NEW = `a new chat left ${runId()}`
  const blank = page.getByLabel("Message", { exact: true })
  await blank.waitFor({ timeout: 15_000 })
  await blank.fill(NEW)
  await blank.press(SEND_CHORD)
  await until(async () => new URL(page.url()).pathname.startsWith("/c/"), 15_000, "the new chat")
  await leaveAndReturn(page, NEW, NEW, "a new chat's first send left on its way")
  await shot("5-new-chat-left")
  pass("a new chat's first send left on its way reaches the host, and stands when they come back")
})
