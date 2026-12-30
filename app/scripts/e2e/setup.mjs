// Setup's leaderboard and link steps, which wear the one frame every step of the first run is drawn
// in (ADR 0197): a headline, a card stating what the step does to you, and the dots saying which
// step it is. The leaderboard is on by default, Continue joins the board, and a user who switches it
// off goes on to link bots without joining.
import { app, assert, pass, signedIn } from "./lib.mjs"

const CARD = '[data-slot="setup-card"]'

/**
 * The frame one step is drawn in: its one headline, and — where the step states a consequence — the
 * card that says it. Read by the step's own words and the frame's own card, never by a class a
 * restyle would move.
 */
async function frame(page, { heading, card }) {
  const title = page.getByRole("heading", { level: 1 })
  await title.waitFor({ timeout: 15_000 })
  assert.equal(await page.getByRole("heading", { level: 1 }).count(), 1, "one headline per step")
  assert.equal(await title.innerText(), heading, `${heading}: the step's headline`)

  const drawn = page.locator(CARD)
  if (!card) {
    assert.equal(await drawn.count(), 0, `${heading}: the step states its one fact, and no card`)
    return undefined
  }
  assert.equal(await drawn.count(), 1, `${heading}: one consequence card`)
  // The card's words as the step states them: its eyebrow is drawn in caps, which is the style
  // rather than the claim.
  const said = await drawn.textContent()
  assert.ok(said.includes(card.eyebrow), `${heading}: the card says what it does, under "${card.eyebrow}"`)
  assert.ok(said.includes(card.title), `${heading}: the card states "${card.title}"`)
  return drawn
}

async function stepDots(page, words) {
  const dots = page.locator('ol[aria-label^="Step "]')
  assert.equal(await dots.count(), 1, "the frame draws one row of dots")
  assert.equal(await dots.getAttribute("aria-label"), words, "the dots announce the step")
}

async function scenario(name, { width, dark, joinOn }) {
  // A signed-in user with an unlocked vault, so setup is the first thing on screen.
  const { browser, page, session, joins, errors, shot } = await signedIn({ width, dark })
  try {
    await page.goto(app)
    await page.evaluate(
      async ({ user }) => {
        const { db, getSettings, saveSettings } = await import("/src/lib/db.ts")
        const settings = await getSettings()
        await saveSettings({ ...settings, onboarded: false })
        const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, [
          "encrypt",
          "decrypt",
        ])
        await db.vault.put({ id: "key", userId: user.id, key })
      },
      { user: session },
    )
    await page.reload()
    const toggle = page.getByRole("switch")
    await toggle.waitFor({ timeout: 15_000 })
    assert.equal(await toggle.getAttribute("aria-checked"), "true", "the switch starts on")

    // The leaderboard is the third step, and it says what it publishes — the notes included, inside
    // the card that states the consequence rather than beside it.
    const board = await frame(page, {
      heading: "Leaderboard",
      card: { eyebrow: "What's published", title: "Your counts, and nothing you write" },
    })
    assert.equal(
      await board.getByText("Never shared:", { exact: false }).count(),
      1,
      "the sharing notes stand inside the consequence card",
    )
    await stepDots(page, "Step 3 of 4")
    await shot(`${name}-community`)

    if (!joinOn) await toggle.click()
    await page.getByRole("button", { name: "Continue" }).click()

    // The link step is the fourth and last: its one fact is the command, and it draws no card.
    await frame(page, { heading: "Link your bots" })
    await stepDots(page, "Step 4 of 4")
    await shot(`${name}-link`)
    assert.deepEqual(joins, joinOn ? ["POST"] : [], `join calls for ${name}`)
    assert.deepEqual(errors, [], `page errors for ${name}`)
    pass(`${name}: ${joinOn ? "joins the board" : "switched off, does not join"}`)
  } catch (error) {
    await shot(`${name}-failed`)
    throw error
  } finally {
    await browser.close()
  }
}

await scenario("setup-390-light-on", { width: 390, dark: false, joinOn: true })
await scenario("setup-390-dark-off", { width: 390, dark: true, joinOn: false })
await scenario("setup-1024-dark-on", { width: 1024, dark: true, joinOn: true })
