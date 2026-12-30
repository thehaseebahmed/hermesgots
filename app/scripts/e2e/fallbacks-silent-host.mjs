// A host that takes a fallback write and never answers it: the rows of General's Fallback providers
// drill-in are given up on and come back on their own, rather than staying greyed out with a save
// that never lands.
import { assert, flow, mock, openFallbacks, pass, pickModel } from "./lib.mjs"

await flow("fallbacks-silent-host", async ({ page, profileId, until, shot }) => {
  const add = page.getByRole("button", { name: "Add fallback" })
  const row1 = page.locator('[data-fallback="1"]')
  // The host's own record, so an answer it gave can be told from a pick the app made.
  const hosted = async () => {
    const response = await fetch(`${mock}/api/plugins/gots/fallbacks`)
    return (await response.json()).fallbacks
  }

  // A dev's mock may be holding another run's fallbacks, so start from none.
  await fetch(`${mock}/api/plugins/gots/fallbacks`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fallbacks: [] }),
  })
  assert.deepEqual(await hosted(), [])

  await openFallbacks(page, profileId)
  await add.waitFor({ timeout: 15_000 })

  // The route answers before the flow's own test-host route does, so a read is handed on to that
  // route — `fallback()` is the call for that, where `continue()` would skip it and send the read to
  // the network, where a bot's `.test` host has no answer at all.
  await page.route("**/api/plugins/gots/fallbacks", (route) => {
    if (route.request().method() === "POST") return new Promise(() => {})
    return route.fallback()
  })

  await add.click()
  await pickModel(page, "gpt-5-mini", "openai/gpt-5-mini")

  // While it waits, the pick is on show, greyed out, with the row wearing its saving state.
  await row1.waitFor({ timeout: 15_000 })
  assert.ok(await row1.isDisabled(), "the pick on show is greyed out")
  assert.equal(await row1.getAttribute("aria-busy"), "true", "with the row saying a save is on")
  await shot("waiting")

  // `WRITE_TIMEOUT_MS` (src/lib/freshness.ts) is the window: past it the field has to be usable
  // again, and the pick that never landed off the rows rather than left on them for good.
  await until(async () => !(await add.isDisabled()), 40_000, "the rows to come back on their own")
  assert.equal(
    await page.locator('[data-fallback][aria-busy="true"]').count(),
    0,
    "and no row is still wearing a save",
  )
  assert.deepEqual(await hosted(), [], "the host, which never answered, holds what it did")
  assert.equal(await row1.count(), 0, "and no row is left from the pick")
  await shot("recovered")
  pass("a host that never answers its write gives the rows back instead of wedging them")
})
