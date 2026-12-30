// Run with Vite on APP_URL and an isolated mock on MOCK_URL. Requires Playwright.
//
// The sidebar's Waiting for input row still wears the app's 40px row mark, and that mark stands on
// the row's own centre line. It is measured rather than read, because no component test can see it —
// a DOM without layout has no sizes (ADR 0019) — and the flows that draw this row are the ones
// leaving the e2e sweep. With a bare glyph in the mark's place this fails on the mark's absence, and
// a mark that is not the row's own height fails on where its centre falls.
import assert from "node:assert/strict"
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright")
import { launch, settleNav } from "./e2e/lib.mjs"

const app = process.env.APP_URL ?? "http://localhost:15173"
const mock = process.env.MOCK_URL ?? "http://localhost:18642"
const browser = await launch(chromium, true)
try {
  const page = await settleNav(await browser.newPage({ viewport: { width: 1440, height: 900 } }))
  // One session of the bot's waits on a question. The poll is not what this measures and the mock
  // cannot be made to hold a run, so the answer the plugin's route gives is the script's own.
  await page.route("**/plugins/gots/runs/live*", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ waiting: { "waiting-row-test": { kind: "question", count: 1 } } }),
    }),
  )
  await page.goto(app)
  await page.evaluate(async (mock) => {
    const { db } = await import("/src/lib/db.ts")
    const [profile] = await db.profiles.toArray()
    // A key is what the poll reads a bot's server for, so the bot's host is the mock's.
    await db.profiles.update(profile.id, {
      name: "Test bot",
      baseUrl: `${mock}/v1`,
      apiKey: "test-key",
      pluginChats: true,
    })
    await db.settings.put({
      id: "settings",
      activeProfileId: profile.id,
      onboarded: true,
      hideListScreens: false,
    })
    const at = Date.now()
    await db.conversations.put({
      id: "waiting-row",
      profileId: profile.id,
      title: "A session that waits",
      hermesSessionId: "waiting-row-test",
      createdAt: at - 1_000,
      updatedAt: at,
      changedAt: at,
    })
  }, mock)
  await page.reload()

  const row = page
    .getByRole("navigation", { name: "Waiting for input" })
    .getByRole("link", { name: "A session that waits" })
  await row.waitFor({ timeout: 20_000 })
  const boxes = await row.evaluate((node) => {
    const mark = node.querySelector('[data-slot="row-mark"]')
    const box = (element) => {
      const rect = element.getBoundingClientRect()
      return { height: rect.height, centre: rect.top + rect.height / 2 }
    }
    return mark ? { row: box(node), mark: box(mark) } : null
  })
  assert.ok(boxes, "the waiting row wears the app's row mark")
  const off = boxes.mark.centre - boxes.row.centre
  assert.ok(Math.abs(off) <= 1, `the mark stands on the row's centre, not ${off.toFixed(1)}px off it`)
  assert.ok(boxes.mark.height >= 40, `the mark is the row's disc, not a ${boxes.mark.height}px glyph`)
  console.log(
    `PASS: the waiting row's mark stands on the row's centre (row ${boxes.row.centre.toFixed(1)}px, mark ${boxes.mark.centre.toFixed(1)}px, ${boxes.mark.height.toFixed(0)}px tall)`,
  )
} finally {
  await browser.close()
}
