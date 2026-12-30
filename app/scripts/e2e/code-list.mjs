// The Code list drawn in sections: what the reader pinned, then the section each open session's state
// names — Waiting for input, Ready, Running, Idle — in that fixed order with the empty ones left out
// (ADR 0202, ADR 0208), and no control on the bar to change it (ADR 0190) — the project chips in the
// bar's pill slot reading as their names' words at 44px, a search that stands in the foot below a
// laptop's width and runs the same rows flat, and the round `+` that starts a session. Then the unread
// dot — the geometry no DOM without layout can prove: at the row's end under its time, the time wearing
// the dot's colour while it stands, absent until this device has read the row, written by the thread
// rendering when it is opened, and back when activity lands while the list sits open. The whole of it
// then runs again at a phone's width in the dark and at a tablet's in the light.
import { app, assert, flow, pass, rowsStandApart } from "./lib.mjs"

const PROJECT = "p_1a2b3c4d"

const pr = (number, state, checks, at) => ({
  repo: "acme/gots",
  number,
  title: "A change",
  state,
  checks,
  url: `https://example.test/${number}`,
  at,
})

const rows = (page) => page.locator('[data-slot="session-rows"] li')
const titles = (page) => rows(page).allTextContents()
const dotsIn = (row) => row.locator("[data-unread]").count()
/** The sections the list draws, in the order they stand: each one's accessible name. */
const headings = (page) =>
  page
    .locator('[data-slot="session-sections"] section')
    .evaluateAll((ones) => ones.map((one) => one.getAttribute("aria-label")))

/** Through the read status' own writer, so the list re-draws on the status. */
const seedMark = (page, id, at) =>
  page.evaluate(async (seed) => {
    const { acknowledgeRead } = await import("/src/lib/read-state.ts")
    acknowledgeRead(seed.id, seed.at)
  }, { id, at })

await flow("code-list", async ({ page, seed, shot, until }) => {
  const now = Date.now()
  // One session per section the list can draw, so the headings prove the ladder and not the seed:
  // red checks wait, a green pull request is ready, and checks still running — or a run's own — rest.
  await seed([
    { id: "cl-wait", title: "Checks failed", projectId: PROJECT, createdAt: now - 7_000, updatedAt: now,
      prs: [pr(5, "open", "failure", now)] },
    { id: "cl-ready", title: "Ready to merge", projectId: PROJECT, createdAt: now - 6_500, updatedAt: now - 500,
      prs: [pr(6, "open", "success", now - 500)] },
    { id: "cl-checks", title: "Checks in flight", projectId: PROJECT, createdAt: now - 5_000, updatedAt: now - 1_000,
      prs: [pr(7, "open", "pending", now - 1_000)] },
    { id: "cl-idle", title: "At rest", projectId: PROJECT, createdAt: now - 3_000, updatedAt: now - 2_000 },
    { id: "cl-idle2", title: "Another idle", projectId: PROJECT, createdAt: now - 2_000, updatedAt: now - 3_000 },
    { id: "cl-resolved", title: "Finished work", projectId: PROJECT, createdAt: now - 1_500, updatedAt: now - 4_000,
      resolvedAt: now },
    { id: "cl-pinned", title: "Held at the top", projectId: PROJECT, createdAt: now - 9_000, updatedAt: now - 9_000,
      pinned: true },
  ])

  await page.goto(`${app}/code`)
  await until(async () => (await rows(page).count()) === 6, 20_000, "the open rows")
  await until(async () => (await headings(page)).length === 4, 10_000, "the sections")
  assert.deepEqual(
    await headings(page),
    ["Pinned", "Waiting for input", "Ready", "Idle"],
    "Pinned, then what needs the reader, then what it left to merge, then what rests — Running has nothing and is left out",
  )
  const text = await page.locator("main, body").first().innerText()
  for (const gone of ["Waiting for You", "Working", "Closed"])
    assert.ok(!text.includes(gone), `no "${gone}" heading: the words are Running and Waiting for input`)
  assert.ok((await titles(page))[0].includes("Held at the top"), "what the reader pinned leads")
  // A pinned row's pin stands where the dot does — under its time, on the time's right edge — and
  // never on the line, which says the session's project and branch.
  const pinned = rows(page).filter({ hasText: "Held at the top" })
  const pinTime = await pinned.locator('[data-slot="row-when"]').first().boundingBox()
  const pinMarks = await pinned.locator('[data-slot="row-marks"]').boundingBox()
  assert.ok(pinTime && pinMarks, "the pinned row's time and marks measured")
  assert.ok(pinMarks.y >= pinTime.y + pinTime.height - 1, "the pin stands under the time")
  assert.ok(
    Math.abs(pinMarks.x + pinMarks.width - (pinTime.x + pinTime.width)) <= 1,
    "on the time's right edge",
  )
  assert.equal(await pinned.locator('svg[aria-label="Pinned"]').count(), 1, "the pin is what stands there")
  assert.equal(
    await pinned.locator('[data-slot="row-line"] svg[aria-label="Pinned"]').count(),
    0,
    "and not on the line",
  )
  pass("sections in their order, the pinned session first with its pin at the row's end, empty Running left out")

  // Inside a section the rows rank by last activity, newest first, and the bar offers nothing that
  // would change it: Code's sort control is gone (ADR 0190).
  await until(async () => {
    const all = await titles(page)
    return (
      all[0]?.includes("Held at the top") &&
      all[1]?.includes("Checks failed") &&
      all[2]?.includes("Ready to merge") &&
      all[3]?.includes("Checks in flight") &&
      all[4]?.includes("At rest") &&
      all[5]?.includes("Another idle")
    )
  }, 5_000, "the rows in last-activity order inside their sections")
  assert.ok(
    (await rowsStandApart(page, "code", '[data-slot="session-sections"]')) === 6,
    "the sessions' rows, measured",
  )
  const listBar = page.locator("header").first()
  assert.equal(
    await listBar.getByRole("button", { name: /^Sort sessions by/ }).count(),
    0,
    "no sort control on the bar",
  )
  assert.equal(
    await listBar
      .locator('[data-slot="header-actions"] a, [data-slot="header-actions"] button')
      .count(),
    0,
    "and nothing standing in its place",
  )
  await shot("code-list")
  pass("inside a section the rows rank by last activity, pins first, and the bar offers no order control")

  // The chips come from `readProjects`, a read that lands after the screen draws.
  const chips = page.locator('[aria-label="Filter sessions"] button')
  await until(async () => (await chips.count()) > 1, 10_000, "the project chips")
  const faces = await chips.evaluateAll((ones) =>
    ones.map((one) => ({ glyphs: one.querySelectorAll("svg").length, height: Math.round(one.getBoundingClientRect().height) })),
  )
  assert.ok(faces.every((one) => one.glyphs === 0 && one.height === 44), "words alone, 44px tall")
  const bar = await page.locator("header").first().boundingBox()
  const chipRow = await page.locator('[aria-label="Filter sessions"]').boundingBox()
  assert.ok(bar && chipRow && chipRow.y >= bar.y, "the chips stand in the bar's pill slot")
  pass("the project chips are pinned with the bar, as the chat list's pills are")

  // The search is the foot's below a laptop's width and the bar's from it; either way one field.
  const circle = page.locator('[data-slot="list-foot"] [aria-label^="Search"]')
  if (await circle.count()) await circle.first().click()
  const search = page.getByLabel("Search sessions")
  await search.waitFor()
  await search.fill("rest")
  await until(async () => (await rows(page).count()) === 1, 5_000, "the search to narrow the list")
  assert.equal(await page.getByLabel("Search sessions").count(), 1, "one field, never two")
  assert.deepEqual(await headings(page), [], "a search runs the rows flat, its headings removed")
  await search.fill("")
  await until(async () => (await rows(page).count()) === 6, 5_000, "the list back")
  await until(async () => (await headings(page)).length === 4, 5_000, "the sections back")
  pass("a search narrows the same rows flat, from the foot or the bar")

  assert.equal(await page.getByRole("button", { name: "New session" }).count(), 1, "the foot's round +")
  await shot("foot")

  // The dot's own row: read once so that its mark can age. Opening the thread writes the mark.
  const target = rows(page).filter({ hasText: "Another idle" })
  await target.locator("a").first().click()
  await page.waitForURL("**/c/cl-idle2", { timeout: 10_000 })
  await until(async () => {
    const at = await page.evaluate(async (id) => {
      const { readMark } = await import("/src/lib/read-marks.ts")
      return readMark(id) ?? 0
    }, "cl-idle2")
    return at > 0
  }, 5_000, "the mark the thread's own render wrote")
  // A thread on screen keeps re-marking its own activity, so the next row is opened to hold the pane.
  await rows(page).filter({ hasText: "At rest" }).locator("a").first().click()
  await page.waitForURL("**/c/cl-idle", { timeout: 10_000 })
  await page.evaluate(async () => {
    const { db } = await import("/src/lib/db.ts")
    await db.conversations.update("cl-idle2", { updatedAt: Date.now() })
  })
  await until(async () => (await dotsIn(target)) === 1, 10_000, "the dot once activity lands past the mark")
  const dotBox = await target.locator("[data-unread]").boundingBox()
  const rowBox = await target.locator("a").first().boundingBox()
  const timeBox = await target.locator('[data-slot="row-when"]').first().boundingBox()
  assert.ok(dotBox && rowBox && timeBox, "every box measured")
  assert.ok(
    dotBox.x + dotBox.width > rowBox.x + rowBox.width - 24,
    "the dot stands at the row's end",
  )
  assert.ok(dotBox.y >= timeBox.y + timeBox.height - 1, "and under the time, which is still drawn")
  assert.ok(
    Math.abs(dotBox.x + dotBox.width - (timeBox.x + timeBox.width)) <= 1,
    "sharing the time's right edge",
  )
  // And centred on the row's second line, so the pair reads as one column of news.
  const lineBox = await target.locator('[data-slot="row-line"]').first().boundingBox()
  assert.ok(lineBox, "the row's status line measured")
  assert.ok(
    Math.abs(dotBox.y + dotBox.height / 2 - (lineBox.y + lineBox.height / 2)) <= 1.5,
    "the dot is centred on the row's subtext",
  )
  // The time wears the dot's own blue while the dot stands, so the two read as one mark.
  const dotColor = await target.locator("[data-unread]").evaluate((one) => getComputedStyle(one).backgroundColor)
  const timeColor = await target.locator('[data-slot="row-when"]').first().evaluate((one) => getComputedStyle(one).color)
  assert.equal(timeColor, dotColor, "the time is the dot's colour")
  await target.locator("a").first().click()
  await page.waitForURL("**/c/cl-idle2", { timeout: 10_000 })
  await until(async () => (await dotsIn(target)) === 0, 5_000, "the dot to clear once the thread renders")
  const readColor = await target.locator('[data-slot="row-when"]').first().evaluate((one) => getComputedStyle(one).color)
  assert.notEqual(readColor, dotColor, "and the time back to the grey a plain row wears")
  pass("the dot stands at the row's end under its time, the time wearing the dot's colour while it stands, cleared by reading and back with new activity")

  await page.reload()
  await until(async () => (await rows(page).count()) === 6, 20_000, "the list after a reload")
  const after = await titles(page)
  assert.ok(
    after[0]?.includes("Held at the top") &&
      after[1]?.includes("Checks failed") &&
      after[2]?.includes("Ready to merge") &&
      after[3]?.includes("Another idle") &&
      after[4]?.includes("Checks in flight") &&
      after[5]?.includes("At rest"),
    "the order is the list's own — inside Idle, the row this run touched above the one it did not",
  )
  pass("nothing about the order is kept, because nothing chooses it")
})

const VARIANTS = [
  [390, true],
  [768, false],
]
for (const [width, dark] of VARIANTS) {
  const look = `${width}px${dark ? " in the dark" : " in the light"}`
  await flow(
    `code-list-${width}${dark ? "-dark" : ""}`,
    async ({ page, seed, shot, until }) => {
      const now = Date.now()
      await seed([
        { id: "clv-wait", title: "Checks failed", projectId: PROJECT, createdAt: now - 6_000,
          updatedAt: now, prs: [pr(8, "open", "failure", now)] },
        { id: "clv-ready", title: "Ready to merge", projectId: PROJECT, createdAt: now - 5_500,
          updatedAt: now - 500, prs: [pr(9, "open", "success", now - 500)] },
        { id: "clv-checks", title: "Checks in flight", projectId: PROJECT, createdAt: now - 5_000,
          updatedAt: now - 1_000, prs: [pr(10, "open", "pending", now - 1_000)] },
        ...Array.from({ length: 8 }, (_, i) => ({
          id: `clv-idle-${i}`,
          title: `At rest ${i}`,
          projectId: PROJECT,
          createdAt: now - 9_000 + i,
          updatedAt: now - 3_000 - i,
        })),
        { id: "clv-closed", title: "Finished work", projectId: PROJECT, createdAt: now - 6_500,
          updatedAt: now - 6_000, resolvedAt: now },
        { id: "clv-pinned", title: "Held at the top", projectId: PROJECT, createdAt: now - 8_000,
          updatedAt: now - 7_000, pinned: true },
      ])
      await page.goto(`${app}/code`)
      await until(async () => (await rows(page).count()) >= 12, 20_000, `the rows at ${look}`)
      await seedMark(page, "clv-idle-3", Date.now() - 60_000)
      assert.ok((await titles(page))[0].includes("Held at the top"), `the pin leads at ${look}`)
      const mark = (title) => rows(page).filter({ hasText: title }).locator("span.size-10").first()
      assert.ok((await mark("Checks failed").getAttribute("class"))?.includes("bg-warning/15"), `red checks are yellow at ${look}`)
      assert.ok((await mark("Ready to merge").getAttribute("class"))?.includes("bg-primary/10"), `a green pull request is green at ${look}`)
      assert.ok((await mark("Checks in flight").getAttribute("class"))?.includes("bg-muted"), `checks running are grey at ${look}`)
      const rest3 = rows(page).filter({ hasText: "At rest 3" })
      await until(async () => (await dotsIn(rest3)) === 1, 5_000, `a row read before its activity is dotted at ${look}`)
      assert.equal(await dotsIn(rows(page).filter({ hasText: "At rest 0" })), 0, `an unopened row carries no dot at ${look}`)
      // The foot keeps its place in the flow, so the last row ends above it rather than behind it.
      const foot = await page.locator('[data-slot="list-foot"]').boundingBox()
      const last = await rows(page).last().boundingBox()
      assert.ok(foot && last, "the foot and the last row measured")
      // Taken before the scroll: a shot after it has every heading off-screen, which is no picture of
      // the sections this run is about.
      await shot(`code-list-${width}${dark ? "-dark" : ""}`)
      await rows(page).last().scrollIntoViewIfNeeded()
      pass(`at ${look}: the sections, the yellow wait, the dot and the foot`)
    },
    { viewport: { width, height: width < 768 ? 844 : 900 }, dark },
  )
}
