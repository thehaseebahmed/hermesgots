// The Developer network log, end to end: recording on, a real send and its reads in the table with
// their routes and statuses, a bot's pill picked and put back, Clear emptying it. Phone and tablet,
// light and dark.
//
// The join no lower tier reaches: a request through the app's own transport, the buffered write behind
// it, and the screen's live query drawing it. The component test seeds its rows, so it would pass with
// the recorder wired to nothing.
import {
  addBot,
  app,
  assert,
  environmentNoise,
  flow,
  mock,
  pass,
  runId,
  writeTranscript,
} from "./lib.mjs"

const run = async ({ page, send, lastReply, seed, until, shot }) => {
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  page.on("console", (message) => {
    if (message.type() === "error" && !environmentNoise(message.text())) errors.push(message.text())
  })

  // The switch, written the way the settings sheet writes it: the recorder follows the setting through
  // its own live query, so nothing is reloaded between this and the send.
  await page.goto(app)
  await page.evaluate(async () => {
    const { saveSettings } = await import("/src/lib/db.ts")
    await saveSettings({ developer: true, netLog: true })
  })

  // Wait for the app's own request to land, so the send below is measured rather than racing the switch.
  await until(
    async () =>
      (await page.evaluate(async () => {
        const { db } = await import("/src/lib/db.ts")
        return db.netLog.count()
      })) > 0,
    10_000,
    "the recorder to start",
  )

  // A second bot, so the pills have something to choose between: both answer on one mock, so a request
  // to it belongs to both and every row carries both.
  await addBot(page, { name: "Ada", messages: [] })

  const session = `e2e-network-log-${runId()}`
  const chatId = `e2e-network-log-${runId()}`
  await seed([{ id: chatId, title: "Hello there", hermesSessionId: session }])
  await writeTranscript(mock, session, [])
  await page.goto(`${app}/c/${chatId}`)
  await send("hello there")
  await until(
    async () => (await lastReply(chatId))?.status === "done",
    20_000,
    "the reply to finish",
  )

  await page.goto(`${app}/c/${chatId}`)
  await page.getByText("hello there").first().waitFor({ timeout: 15_000 })

  await page.goto(`${app}/settings/network`)
  const table = page.locator("tbody tr")
  await until(async () => (await table.count()) > 0, 15_000, "a request in the log")
  // The send's wait lands on its answer's row, a moment after that row is drawn.
  await until(
    async () => (await page.locator("body").innerText()).includes("First words"),
    10_000,
    "the send's wait",
  )

  const drawn = await page.locator("body").innerText()
  assert.match(drawn, /Average/, "the strip names the mean")
  assert.match(drawn, /Slowest 5%/, "and the tail")
  assert.match(drawn, /Failed/, "and how many failed")
  assert.match(drawn, /Connected in/, "and a stream's own open time")
  assert.match(drawn, /First words/, "and the send's wait, marked as not network time")
  assert.match(drawn, /not network time/, "with that mark beside it")
  assert.match(drawn, /POST runs/, "the send is in the log")
  assert.match(
    drawn,
    /GET runs\/:id\/events/,
    "and the stream the answer arrived on, its id collapsed",
  )
  assert.doesNotMatch(drawn, /http:\/\/|apiKey|sk-/, "no address or key is drawn")
  // One pick stands over the table (ADR 0258): it reads All bots until a bot's row is pressed, then
  // says whose log is drawn, and its own row that picks no bot takes it back.
  const filter = page.locator('button[aria-label="All bots"], button[aria-label^="Bot: "]')
  // The bots the log heard from are a live query of their own, so the pick arrives with them.
  await until(async () => (await filter.count()) === 1, 10_000, "the log's one pick")
  assert.equal(await filter.getAttribute("aria-label"), "All bots", "reading All bots to start")
  await shot("log")

  const rowsAll = await table.count()
  await filter.click()
  const picked = page.locator("[data-bot-picker] [data-bot] button").filter({ hasText: "Ada" })
  await picked.first().click()
  await until(
    async () => (await filter.getAttribute("aria-label")) === "Bot: Ada",
    5_000,
    "the pick to say whose log is drawn",
  )
  assert.ok((await table.count()) > 0, "the bot's own requests are still drawn")
  await filter.click()
  await page.locator("[data-pick-clear] button").first().click()
  await until(
    async () => (await filter.getAttribute("aria-label")) === "All bots",
    5_000,
    "All bots again",
  )
  // Both bots answer one host, so a bot's rows are every bot's: the table never narrows, it keeps
  // growing as the log does.
  await until(async () => (await table.count()) >= rowsAll, 5_000, "every bot's rows again")

  // Clear empties the log, and the screen says how to fill it again.
  await page.getByRole("button", { name: "Clear the network log" }).click()
  await until(
    async () => (await page.locator("body").innerText()).includes("No requests recorded yet"),
    5_000,
    "the empty state",
  )
  await shot("cleared")

  assert.deepEqual(errors, [], `no console error (${errors.join("; ")})`)
}

for (const width of [390, 1024]) {
  for (const dark of [false, true]) {
    const look = `${width}${dark ? "-dark" : ""}`
    await flow(`network-log-${look}`, run, {
      viewport: { width, height: width < 768 ? 844 : 768 },
      dark,
    })
  }
}
pass(
  "the Developer network log records this device's own requests, draws them per bot and all of them, and empties on Clear, at 390 and 1024px, light and dark",
)
