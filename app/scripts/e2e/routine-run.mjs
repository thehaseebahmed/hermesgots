// A routine's delivery is a notification and a run, never a row of a chat (ADR 0210): the host's
// ledger names the run the turn wrote, the Routines list's row opens the routine's page (ADR 0242),
// its Runs tab draws that run, and the run's row opens the run's own screen — its own transcript,
// read-only, under the routine's name, with the composer's place saying why nothing can be sent — at
// 390 and 1024px in both themes.
//
// What a real browser is needed for: the run reaching the device's ledger, the routine's page drawing
// its run, and the run's own session read on its own screen.
import { app, assert, flow, pass, settled } from "./lib.mjs"

const ROUTINES = `${app}/routines`
const RUN_SCREEN = "/routines/run/"
const TITLE = "Morning watch"
const SAID = "The tide turns at 06:40"
/** The run's own prompt: the transcript on its screen is its session, read whole. */
const ASKED = "Watch the tide and tell me in a chat when it turns."
const NOTE = "[data-slot=routine-note]"

/** The same claims at every look: the bar in the section, then the run read-only where it leads. */
async function drive({ page, send, newChat, lastReply, until, shot }) {
  // The routine is asked for in a chat of its own: its delivery is a run of the routines section,
  // not something said in this thread.
  const chatId = await newChat({ title: "Watching the tide" })
  await send("routine message")
  await page
    .locator("[aria-label=Messages]")
    .getByText("I'll watch the tide and tell you when it turns.")
    .waitFor({ timeout: 30_000 })
  await until(
    async () => {
      const reply = await lastReply(chatId)
      return reply?.status === "done"
    },
    20_000,
    "the reply to finish",
  )

  // A run is the routines section's, whatever else the host holds. This host writes no chat record for
  // one, so this leg is a screenshot of the list and the rule is asserted where a record exists:
  // `chat.mjs` seeds one and proves no list draws it.
  await page.goto(`${app}/chat`)
  await page.locator('a[href^="/c/"]').first().waitFor({ timeout: 20_000 })
  await settled(page)
  await shot("chat")

  // The list reads every bot's jobs and their runs when it opens, which is how the run reaches it.
  await page.goto(ROUTINES)
  const row = page.locator('[data-slot="routine-rows"] a', { hasText: TITLE }).first()
  await row.waitFor({ timeout: 30_000 })
  await settled(page)
  await shot("routines")

  // The row opens the routine's page, whose Runs tab lists the run the ledger named.
  await row.click()
  await until(
    async () => /^\/routines\/[^/]+\/[^/]+$/.test(new URL(page.url()).pathname),
    20_000,
    "the routine's page",
  )
  const run = page.locator('[data-slot="routine-runs"] button', { hasText: "Succeeded" }).first()
  await run.waitFor({ timeout: 30_000 })
  assert.ok(
    await page.locator('[data-slot="routine-history"]').isVisible(),
    "the page draws the routine's last runs under its bar",
  )
  const routine = new URL(page.url()).pathname
  await settled(page)
  await shot("routine")

  await run.click()
  await until(
    async () => new URL(page.url()).pathname.startsWith(RUN_SCREEN),
    20_000,
    "the run's own screen",
  )
  // The routine's page slides out as the run's screen slides in, so its bar can stand a beat
  // beside the run's: wait for the run's own bar rather than the first that names the routine.
  const header = page
    .locator("header")
    .filter({ hasText: TITLE })
    .filter({ hasText: /Ran \w{3} \d{1,2}/ })
  await header.first().waitFor({ timeout: 20_000 })
  assert.ok(
    await header.getByText(TITLE, { exact: true }).first().isVisible(),
    "the bar says when the run ran, off the ledger's own clock",
  )
  const screen = page.locator("[aria-label='Run transcript']")
  await screen.getByText(SAID, { exact: false }).first().waitFor({ timeout: 20_000 })
  assert.ok(
    (await screen.innerText()).includes(ASKED),
    "the run's own session is what was read, its prompt as well as its answer",
  )
  assert.equal(await page.getByRole("textbox").count(), 0, "a run's screen carries no composer")
  assert.match(
    await page.locator(NOTE).innerText(),
    /won't take a reply/i,
    "and the composer's place says why nothing can be sent",
  )
  await shot("run")

  // The way back is the routine's page this screen was pushed from.
  await page.getByRole("button", { name: /^Back to routines/ }).click()
  await until(async () => new URL(page.url()).pathname === routine, 10_000, "the routine's page")
  assert.equal(
    await page.locator(`[aria-label='Run transcript']`).count(),
    0,
    "and the run's screen is what was left",
  )
  await shot("back")
}

for (const { width, dark } of [
  { width: 390, dark: false },
  { width: 390, dark: true },
  { width: 1024, dark: false },
  { width: 1024, dark: true },
]) {
  await flow(`routine-run-${width}-${dark ? "dark" : "light"}`, drive, {
    viewport: { width, height: width === 390 ? 844 : 768 },
    dark,
  })
}

pass("a routine's run listed on its page and opened read-only with no composer")
