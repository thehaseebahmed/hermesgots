// The model picker's first view: its rows keep the sheet's own gutter — the one a provider's sheet
// stacked over it keeps — and each provider row wears its own mark, with a neutral one where the app
// has no artwork. The gutter is geometry, which a DOM without layout cannot measure, so it is here.
import { app, assert, environmentNoise, flow, pass, rowsStandApart, settled } from "./lib.mjs"

const run = async ({ page, profileId, shot }) => {
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  page.on("console", (message) => {
    if (message.type() === "error" && !environmentNoise(message.text())) errors.push(message.text())
  })
  // How far a control stands from the edge of the sheet that holds it, whatever form that sheet is
  // (a bottom sheet on a phone, the drawer from a laptop's width). The search field is measured on
  // its left alone: a provider's sheet sets a sort menu beside its own, which moves its right edge.
  const inset = (control) =>
    control.evaluate((node) => {
      const sheet = node.closest("[data-popup-form]")
      const held = node.getBoundingClientRect()
      const edge = sheet.getBoundingClientRect()
      return {
        left: Math.round(held.left - edge.left),
        right: Math.round(edge.right - held.right),
      }
    })
  const left = async (control) => (await inset(control)).left

  // The pick a bot's settings opens: the one the picker's first sheet is drawn on a surface for.
  await page.goto(`${app}/settings/bots/${profileId}/delegation`)
  const field = page.locator('[data-setting="subagent-model"]')
  await field.waitFor({ timeout: 15_000 })
  await field.click()
  const search = page.getByRole("searchbox", { name: "Search models" })
  await search.waitFor({ timeout: 15_000 })
  await page.getByRole("heading", { name: "Providers" }).waitFor({ timeout: 10_000 })
  await settled(page)
  const first = {
    search: await left(search),
    row: await inset(page.getByRole("button", { name: /^Anthropic/ })),
  }
  // The row that clears the choice names the model the host runs now, and wears that model's
  // provider's mark. It is a radio: the list it heads is one of several, and picking it clears.
  const clearing = page.getByRole("radio", { name: /^Current Model/ })
  await clearing.waitFor({ timeout: 10_000 })
  assert.equal(
    await clearing.locator("[data-provider-mark]").getAttribute("data-provider-mark"),
    "openrouter",
    "the row that clears the choice is the model the host runs, wearing its provider's mark",
  )
  // Every row of the first view — the one that clears the choice, and every provider under it —
  // starts its words in the same column, which is the one a row's mark stands in.
  const titles = await page.evaluate(() =>
    [...document.querySelectorAll("[data-popup-form] li button")].map((row) =>
      Math.round(row.querySelector('[data-slot="pick-title"]').getBoundingClientRect().left),
    ),
  )
  assert.ok(titles.length > 1, "the first view draws its rows")
  assert.equal(new Set(titles).size, 1, "every row's words start in one column")
  // The pick rows stand 2px apart like every list's (ADR 0247), so a checked row and a hovered one
  // never read as one shade.
  assert.ok(
    (await rowsStandApart(page, "model picker", "[data-popup-form]")) > 1,
    "the picker's rows, measured",
  )
  await shot("providers")

  // Every provider row wears a mark, and a known one wears its own: the mark is the row's, from the
  // slug the host slugs it by, and a host's own endpoint answers the neutral one.
  const marks = await page.evaluate(() => {
    const heading = [...document.querySelectorAll("[data-popup-form] h3")].find(
      (node) => node.textContent?.trim() === "Providers",
    )
    return [...heading.nextElementSibling.querySelectorAll("li button")].map(
      (row) => row.querySelector("[data-provider-mark]")?.getAttribute("data-provider-mark") ?? null,
    )
  })
  assert.ok(marks.length > 1, "the sheet lists the host's providers")
  assert.deepEqual(
    marks.filter((mark) => !mark),
    [],
    "no provider row stands without a mark",
  )
  const markOf = (name) =>
    page
      .getByRole("button", { name })
      .locator("[data-provider-mark]")
      .getAttribute("data-provider-mark")
  assert.equal(await markOf(/^Anthropic/), "anthropic", "a vendor wears its own artwork")
  assert.equal(await markOf(/^Ollama Cloud/), "ollama", "named by its name where its slug names the host's endpoint")
  assert.equal(await markOf(/^OpenRouter/), "openrouter", "and through a slug of its own")
  assert.equal(await markOf(/^My Router/), "none", "a provider the app has no artwork for wears the neutral mark")

  // The sheet a provider opens keeps the sheet's own gutter, and the list behind it stands on the
  // same edge: the first view is not a wider one.
  await page.getByRole("button", { name: /^Anthropic/ }).click()
  const inside = page.getByRole("searchbox", { name: "Search Anthropic" })
  await inside.waitFor({ timeout: 10_000 })
  await settled(page)
  await shot("provider")
  const sub = {
    search: await left(inside),
    row: await inset(page.getByRole("radio", { name: /^claude-opus-4-1/ }).first()),
  }
  assert.equal(first.search, sub.search, "the first view's list holds the gutter the sheet over it holds")
  assert.deepEqual(first.row, sub.row, "and its rows stand where that sheet's rows stand")
  assert.deepEqual(
    errors,
    [],
    "with no console error",
  )
}

for (const width of [390, 1024]) {
  for (const dark of [false, true]) {
    await flow(`model-picker-${width}${dark ? "-dark" : ""}`, run, {
      viewport: { width, height: width < 768 ? 844 : 768 },
      dark,
    })
  }
}
pass(
  "the model picker's first view keeps the sheet's 24px gutter a provider's own sheet keeps, its first row names the Current Model and wears that model's provider's mark, and every provider row wears a mark — its own artwork for a known provider, a neutral one for a provider the app has no artwork for — at 390 and 1024px, light and dark",
)
