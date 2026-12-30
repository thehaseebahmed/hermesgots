// Home's selection (ADR 0245): the tree's chats, code sessions and rooms picked together, and acted
// on with the verbs the whole pick shares — a held finger or the bar's Select entering the mode, a
// mixed chat and session pick greying Resolve out while Archive and Delete stand, Archive taking the
// picked rows off the tree, and a bulk Delete asking once, for the lot, in the kinds it holds. The hold
// selects no text.
//
// What is here and not in the component tier is the browser's own: a real finger held on a real row
// (the app's own 450ms timer deciding it is a hold rather than a press), the row's press not landing
// under the hold that started it, the selection taking the screen's own bar with the count where the
// title stood, and the tree redrawing without the rows a write took away.
import { app, assert, flow, holdAt, pass, rowsStandApart } from "./lib.mjs"

const agents = '[data-slot="home-agents"] > li'
const threads = '[data-slot="home-threads"] > li'
const sessions = '[data-slot="home-sessions"] > li'
const bar = '[data-slot="selection-bar"]'
const row = (page, list, text) => page.locator(`${list}`).filter({ hasText: text }).first()
const count = (page) => page.locator('[data-slot="selection-count"]')
const verb = (page, name) => page.locator(`[data-slot="select-${name}"]`)

/** The two ways in: a finger held on a row, and the bar's Select where there is no finger. */
async function enter(page, { touch, rowSelector, text }) {
  if (touch) {
    // A finger held on the row itself, through the browser's own touch input: the hold is the app's
    // own timer, so this is the one leg that proves a held row starts a selection.
    const at = await page.locator(rowSelector).filter({ hasText: text }).first().boundingBox()
    assert.ok(at, "the row the finger is held on is on screen")
    await holdAt(page, { x: Math.round(at.x + 40), y: Math.round(at.y + at.height / 2) }, 700)
    return
  }
  await page.getByRole("button", { name: "Home options" }).click()
  await page.locator('[data-bar-menu-item="select"]').click()
}

/**
 * The mode entered and `text` the row picked, whichever way in this leg has: a held finger picks the
 * row it is held on, and Select opens the mode empty — the row is picked by the press that follows.
 */
async function pick(page, until, { touch, rowSelector, text }) {
  await enter(page, { touch, rowSelector, text })
  await until(async () => (await page.locator(bar).count()) === 1, 10_000, "the selection bar")
  if (!touch) {
    assert.equal(
      (await count(page).textContent())?.trim(),
      "0 selected",
      "Select opens the mode with nothing picked",
    )
    await row(page, rowSelector, text).locator("[data-slot=row-pick]").click()
  }
  await until(
    async () => ((await count(page).textContent()) ?? "").trim() === "1 selected",
    5_000,
    "the row picked",
  )
}

async function drive({ page, seed, until, shot, touch }) {
  const now = Date.now()
  await seed([
    { id: "pick-chat", title: "A chat to pick", createdAt: now - 9_000, updatedAt: now },
    { id: "pick-other", title: "A chat to leave", createdAt: now - 10_000, updatedAt: now - 5_000 },
    {
      id: "pick-session",
      title: "A session to pick",
      projectId: "p_1a2b3c4d",
      createdAt: now - 20_000,
      updatedAt: now - 1_000,
    },
  ])
  await page.goto(`${app}/`)
  await until(async () => (await page.locator(agents).count()) === 1, 20_000, "the agent")
  await page.locator('button[aria-label^="Expand "]').first().click()
  await until(async () => (await page.locator(threads).count()) === 2, 10_000, "the chats")

  // The tree's foot starts what the app makes (ADR 0248): New chat nearest the thumb, New room above
  // it, and a project above that. A third pill is the cluster's own geometry — three lines, one
  // cluster — so it is measured here, at every width and in both modes, before the selection begins.
  await page.locator("[data-new-menu]").click()
  await until(
    async () => (await page.locator("[data-picks]").getAttribute("aria-hidden")) === "false",
    5_000,
    "the foot's picks",
  )
  const picks = await page
    .locator("[data-picks] button[aria-label]")
    .evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")))
  assert.deepEqual(picks, ["New project", "New room", "New chat"], "the three picks, a project at the top")
  await shot("foot-picks")

  // Pressing New project opens the sheet Projects already uses, with the bots that can make one: on a
  // phone it is the bottom sheet, and from the laptop's width up the side drawer (ADR 0141's pop-up
  // rule). The tree stays behind it and the picks put themselves away.
  await page.locator('[data-picks] button[aria-label="New project"]').click()
  const sheet = page.locator("[data-popup-form]")
  await until(async () => (await sheet.count()) === 1, 10_000, "the New project sheet")
  assert.equal(
    (await sheet.locator('[data-slot="sheet-title"]').innerText()).trim(),
    "New project",
    "the sheet the pick opens",
  )
  await until(async () => (await page.locator("#project-name").count()) === 1, 10_000, "its form")
  // The commits land once the sheet has settled: a form still measuring its repositories is a form
  // drawn over the tree, not a sheet at rest.
  await page.waitForTimeout(600)
  await shot("new-project")
  // A short viewport — a tablet held square — gives the sheet less height than the form asks for, so
  // the sheet scrolls to its foot: Create is reachable rather than cut off.
  const create = page.getByRole("button", { name: "Create project" })
  await create.scrollIntoViewIfNeeded()
  await page.waitForTimeout(300)
  await shot("new-project-end")
  await page.keyboard.press("Escape")
  await until(async () => (await sheet.count()) === 0, 10_000, "the sheet put away")
  // The drawer's own exit is 300ms of transform, and its scrim catches a press until it has gone —
  // which is what the tree's next press would land on.
  await page.waitForTimeout(400)
  await until(
    async () => (await page.locator("[data-picks]").getAttribute("aria-hidden")) === "true",
    5_000,
    "the picks put away",
  )

  // The way in, and what it costs: the screen's own bar gives way to the selection's, and a held row
  // is opened by nothing — the tree is still the screen under the selection.
  await pick(page, until, { touch, rowSelector: threads, text: "A chat to pick" })
  assert.equal(
    new URL(page.url()).pathname,
    "/",
    "a held row is not opened by the hold that picked it",
  )
  assert.equal(
    await page.locator('[data-slot="header-row"] [data-slot="selection-count"]').count(),
    1,
    "the count stands in the bar's own row",
  )
  assert.equal(
    await page.locator('button[aria-label="Home options"]').count(),
    0,
    "and the screen's menu gave way to it",
  )
  assert.equal(
    await page.locator('[data-slot="list-foot"]').count(),
    1,
    "and the foot stands where it always did",
  )
  assert.equal(
    (await row(page, threads, "A chat to pick").locator("[data-slot=row-pick]").count()) === 1,
    true,
    "the row is drawn as a pick",
  )
  if (touch)
    assert.equal(
      await page.evaluate(() => String(window.getSelection() ?? "")),
      "",
      "the hold selected no text",
    )
  assert.ok(
    (await rowsStandApart(page, "picked", '[data-slot="home-threads"]')) > 0,
    "the picked rows, measured",
  )
  await shot("picked")

  // A code session picked beside it: the pick is now the mix the rule exists for.
  await page.locator('button[aria-label="Expand Gots"]').click()
  await until(async () => (await page.locator(sessions).count()) === 1, 10_000, "the session")
  await row(page, sessions, "A session to pick").locator("[data-slot=row-pick]").click()
  await until(
    async () => ((await count(page).textContent()) ?? "").trim() === "2 selected",
    5_000,
    "both picks",
  )
  assert.equal(await verb(page, "resolve").isDisabled(), true, "Resolve is greyed on the mix")
  assert.equal(await verb(page, "archive").isDisabled(), false, "Archive stands for both")
  assert.equal(await verb(page, "delete").isDisabled(), false, "and so does Delete")
  await shot("mixed")

  // Archive writes the whole pick and the tree redraws without it.
  await verb(page, "archive").click()
  await until(
    async () => (await page.locator(threads).count()) === 1,
    10_000,
    "the chat off the tree",
  )
  await until(async () => (await page.locator(bar).count()) === 0, 5_000, "the mode put away")
  assert.equal(
    await row(page, threads, "A chat to leave").count(),
    1,
    "and the row it was held on is not the one that went",
  )

  // A second pick, for the question a bulk Delete asks: one ask, naming the kinds it holds.
  await pick(page, until, { touch, rowSelector: threads, text: "A chat to leave" })
  await verb(page, "delete").click()
  const ask = page.locator("[role=alertdialog]")
  await until(async () => (await ask.count()) === 1, 10_000, "the question")
  assert.match(
    (await ask.textContent()) ?? "",
    /Delete 1 chat\?/,
    "the question names what it is about to take",
  )
  assert.match((await ask.textContent()) ?? "", /Hermes keeps its copy/, "and says what is kept")
  await shot("ask")
  await ask.getByRole("button", { name: "Cancel" }).click()
  await until(async () => (await ask.count()) === 0, 5_000, "the question put away")
  assert.equal(
    await row(page, threads, "A chat to leave").count(),
    1,
    "a question cancelled takes nothing away",
  )
  await shot("cancelled")
}

for (const { width, dark, touch } of [
  { width: 390, dark: false, touch: true },
  { width: 390, dark: true, touch: true },
  { width: 768, dark: false, touch: false },
  { width: 768, dark: true, touch: false },
  { width: 1024, dark: false, touch: false },
]) {
  // `flow` hands the body the page and its helpers, never the options it was given, so the leg's own
  // finger-or-menu choice rides in here.
  await flow(
    `home-select-${width}${dark ? "-dark" : ""}`,
    (context) => drive({ ...context, touch }),
    {
      viewport: { width, height: width === 390 ? 844 : 768 },
      dark,
      ...(touch ? { touch: true } : {}),
    },
  )
}

pass(
  "Home's foot opening the three picks it starts — New project above New room above New chat — New project opening the sheet that makes one, and Home's selection: a finger held on a chat starts one and never opens it, the selection takes the screen's own bar with the count where the title stood, a code session picked beside it greys Resolve out while Archive and Delete stand, Archive takes the whole pick off the tree and leaves the mode, Select in the bar's menu is the way in where there is no finger, and a bulk Delete asks once in the kinds it holds — at 390px with a touchscreen and at 768 and 1024px by the menu, light and dark",
)
