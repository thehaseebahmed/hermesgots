// The sidebar's collapse button on the docked sidebar: it shrinks to an icon rail, hides the labels
// and the wordmark, keeps an accessible name and a 44px target on every row, remembers the choice
// across a reload, and puts the width back; the phone drawer has no such button.
import { app, assert, boxOf, centreOf, flow, holdAt, pass, settled } from "./lib.mjs"

const asideWidth = (page) =>
  page.locator("aside").evaluate((el) => Math.round(el.getBoundingClientRect().width))

const waitForWidth = (page, width) =>
  page.waitForFunction(
    (want) => {
      const aside = document.querySelector("aside")
      return aside && Math.round(aside.getBoundingClientRect().width) === want
    },
    width,
    { timeout: 5_000 },
  )

/**
 * The rail's rows, as boxes, to prove each one is still a 44px touch target on the rail's centre.
 * Playwright hands back element handles that outlive detachment, and the sidebar's list re-renders
 * while it reads (a sweep's shared mock hands it chats this flow never seeded), so a row the app has
 * already removed comes back with no box; `connected` tells the two apart.
 */
const railRows = (page) =>
  page.locator("aside a, aside button").evaluateAll((rows) => {
    const rail = document.querySelector("aside").getBoundingClientRect()
    return rows.map((row) => {
      const box = row.getBoundingClientRect()
      return {
        name: row.getAttribute("aria-label") ?? row.textContent.trim(),
        connected: row.isConnected,
        width: Math.round(box.width),
        height: Math.round(box.height),
        offCentre: Math.round(box.left + box.width / 2 - (rail.left + rail.width / 2)),
      }
    })
  })

/** The rows the rail is showing: one the app has already removed is not a target anyone can press. */
const shownRows = (rows) => {
  const shown = rows.filter((row) => row.connected)
  const gone = rows.filter((row) => !row.connected)
  if (gone.length)
    console.log(
      `note: ${gone.length} row(s) the rail had removed: ${gone.map((r) => r.name).join(", ")}`,
    )
  return shown
}

const PEEK = '[data-slot="rail-peek"]'
const PROJECT_ICON = 'aside a[href="/projects"]'
/** The rail's own box, inside the sidebar's 1px border: what a peek stands off. */
const RAIL = "aside > div"
/** `rail-peek.tsx`'s dwell and crossing grace, restated so the flow checks them independently. */
const HOVER_MS = 350
const CROSSING_MS = 150

const peekOf = (page) => page.locator(PEEK)

async function landedPeek(page) {
  await peekOf(page).waitFor({ timeout: 2_000 })
  await settled(page)
}

/**
 * The rail's peeks under a pointer: the row's open form beside its icon, 12px off the rail and level
 * with the icon; the next row's peek once the last has gone, rather than after the dwell again; the
 * peek gone when the pointer leaves for the page, kept while it crosses into the peek, and its row
 * opening the item.
 */
async function hoverPeeks(page, shot, width) {
  const aside = page.locator("aside")
  await aside.getByRole("link", { name: "Projects" }).first().hover()
  await landedPeek(page)
  assert.equal(
    await peekOf(page).getByText("Projects", { exact: true }).isVisible(),
    true,
    "the peek names the row",
  )
  assert.equal(
    await peekOf(page).locator("[data-sidebar-row], [aria-current=page]").count(),
    0,
    "the peek claims none of the row's identity",
  )
  // The rail's row already draws the feature's mark, so the card beside it does not repeat it.
  assert.equal(
    await peekOf(page).locator('[role="img"]').count(),
    0,
    "the peek repeats no picture of the icon it stands beside",
  )
  const [rail, icon, peek] = await Promise.all([
    boxOf(page, RAIL),
    boxOf(page, PROJECT_ICON),
    boxOf(page, PEEK),
  ])
  const gap = peek.left - rail.right
  assert.ok(Math.abs(gap - 12) <= 0.5, `the peek stands 12px off the rail's edge: ${gap}`)
  const level = peek.top + peek.height / 2 - (icon.top + icon.height / 2)
  assert.ok(Math.abs(level) <= 1, `the peek is level with its icon: ${level}`)
  // Its row's size, not one width for every row: the rail's card used to be a fixed 256px.
  assert.ok(
    peek.width < 256,
    `the card is its content's width, not the old fixed one: ${peek.width}`,
  )
  await shot("hover-projects")

  const code = aside.getByRole("link", { name: "Code", exact: true })
  await code.hover()
  const arrived = Date.now()
  await peekOf(page).getByText("Code", { exact: true }).waitFor({ timeout: 1_000 })
  const waited = Date.now() - arrived
  assert.ok(waited < HOVER_MS, `running down the rail skips the dwell: ${waited}ms`)
  await settled(page)
  // One card at a time, and the one that follows arrives once the last has gone.
  assert.equal(await peekOf(page).count(), 1, "only the row under the pointer has a card")
  assert.equal(
    await peekOf(page).getByText("Projects", { exact: true }).count(),
    0,
    "the card the pointer left has gone before the next arrives",
  )
  const codePeek = await boxOf(page, PEEK)
  assert.ok(
    codePeek.width < peek.width,
    `a one-word name makes a narrower card than a feature's: ${codePeek.width} vs ${peek.width}`,
  )
  // Code is the page this flow is on, so the rail's row for it wears the selected wash. The card
  // stands beside that row and is not a second copy of it, so it draws none of the selection.
  assert.equal(
    await peekOf(page)
      .locator("a")
      .first()
      .evaluate((row) => getComputedStyle(row).backgroundColor),
    "rgba(0, 0, 0, 0)",
    "the card's row is not drawn as the selected row",
  )
  await shot("hover-code")

  await page.mouse.move(width - 100, 400)
  await peekOf(page).waitFor({ state: "detached", timeout: 2_000 })

  await aside.getByRole("link", { name: "Research", exact: true }).hover()
  await landedPeek(page)
  await peekOf(page).getByRole("link").hover()
  // Past the crossing grace, which is the window a peek left behind would close in.
  await page.waitForTimeout(CROSSING_MS * 2)
  assert.equal(await peekOf(page).count(), 1, "a pointer inside the peek keeps it open")
  await peekOf(page).getByRole("link").click()
  await page.waitForURL(/\/research/, { timeout: 5_000 })
  await peekOf(page).waitFor({ state: "detached", timeout: 2_000 })
}

for (const dark of [false, true]) {
  const look = dark ? "dark" : "light"
  await flow(
    `sidebar-collapse-${look}`,
    async ({ page, shot }) => {
      // The app's sidebar holds its features and the sessions waiting on the reader.
      await page.goto(`${app}/code`)
      await page.getByRole("link", { name: "Code" }).first().waitFor({ timeout: 15_000 })
      // A tablet at lg: the docked sidebar is 320px before the button is pressed.
      assert.equal(await asideWidth(page), 320, "the sidebar starts at its full width")
      await shot("expanded")

      await page.getByRole("button", { name: "Collapse sidebar" }).click()
      await waitForWidth(page, 80)
      assert.equal(await asideWidth(page), 80, "the sidebar shrinks to the icon rail")

      // The wordmark and the labels go; the rows keep their names for a reader.
      const aside = page.locator("aside")
      assert.equal(
        await aside.getByText("Projects", { exact: true }).count(),
        0,
        "the feature labels are hidden",
      )
      assert.equal(
        await aside.getByText("Gots", { exact: true }).count(),
        0,
        "the wordmark is hidden",
      )

      // Every destination is still there, still named, and still a 44px target.
      for (const name of ["Projects", "Code", "Research", "Settings"]) {
        assert.equal(
          await page.getByRole("link", { name }).first().isVisible(),
          true,
          `${name} stays visible when collapsed`,
        )
      }
      for (const name of ["Expand sidebar"]) {
        assert.equal(
          await page.getByRole("button", { name }).first().isVisible(),
          true,
          `${name} stays visible when collapsed`,
        )
      }
      // The rail keeps no edit switch: the mode is opened from a sidebar with its labels (a Decision).
      assert.equal(
        await page.getByRole("button", { name: "Edit sidebar" }).count(),
        0,
        "the rail draws no edit button",
      )
      const rows = await railRows(page)
      const shown = shownRows(rows)
      // A filter can't leave nothing to check: the rail always shows its destinations and its one
      // header control at the least.
      assert.ok(shown.length >= 7, `the rail shows its rows: ${JSON.stringify(rows)}`)
      for (const row of shown) {
        assert.ok(
          row.width >= 44 && row.height >= 44,
          `row ${row.name} is 44px: ${JSON.stringify(row)}`,
        )
        // Every row sits on the rail's own centre line, whichever group it belongs to.
        assert.ok(
          Math.abs(row.offCentre) <= 1,
          `row ${row.name} is centred: ${JSON.stringify(row)}`,
        )
      }
      // The collapse control leads the rail, and nothing else of the header is drawn beside it.
      assert.equal(rows[0].name, "Expand sidebar", "the toggle is the top row")
      await shot("collapsed")

      // The choice is kept on the device: a reload comes back collapsed.
      await page.reload()
      await page.getByRole("link", { name: "Code" }).first().waitFor({ timeout: 15_000 })
      await waitForWidth(page, 80)
      assert.equal(await asideWidth(page), 80, "a reload comes back collapsed")

      await page.getByRole("button", { name: "Expand sidebar" }).click()
      await waitForWidth(page, 320)
      assert.equal(await asideWidth(page), 320, "the sidebar comes back")
      assert.equal(
        await aside.getByText("Gots", { exact: true }).count(),
        1,
        "the wordmark is back",
      )

      // The rail again after a reload: the sidebar holds the same rows.
      await page.reload()
      await page.getByRole("link", { name: "Code" }).first().waitFor({ timeout: 15_000 })
      assert.equal(
        await page.getByRole("button", { name: "Edit sidebar" }).count(),
        1,
        "the edit control is there while the sidebar is open",
      )
      await page.getByRole("button", { name: "Collapse sidebar" }).click()
      await waitForWidth(page, 80)
      assert.equal(
        await aside.getByText("Projects", { exact: true }).count(),
        0,
        "the feature labels are hidden with the rail collapsed",
      )
      assert.equal(
        await page.getByRole("button", { name: "Edit sidebar" }).count(),
        0,
        "the edit control is hidden with the rail collapsed",
      )
      assert.equal(
        await aside.getByRole("link", { name: "Projects" }).first().isVisible(),
        true,
        "a feature keeps its icon",
      )
      const rail = shownRows(await railRows(page))
      const railProjects = rail.find((row) => row.name === "Projects")
      assert.ok(
        railProjects,
        `the rail draws its feature rows: ${JSON.stringify(rail.map((row) => row.name))}`,
      )
      assert.equal(
        railProjects.height,
        44,
        `the rail's feature row keeps its 44px square (${railProjects.height})`,
      )
      await shot("collapsed-rows")

      await settled(page)
      await hoverPeeks(page, shot, 1024)

      pass(`The sidebar collapses to an icon rail and back at 1024px, ${look}`)
    },
    { viewport: { width: 1024, height: 768 }, dark },
  )
}

for (const dark of [false, true]) {
  const look = dark ? "dark" : "light"
  await flow(
    `sidebar-collapse-phone-${look}`,
    async ({ page, shot }) => {
      await page.goto(`${app}/code`)
      await page.getByRole("button", { name: "Open conversations" }).waitFor({ timeout: 15_000 })
      assert.equal(await page.locator("aside").count(), 0, "phones have no docked sidebar")
      await page.getByRole("button", { name: "Open conversations" }).click()
      // The drawer is the full list: the wordmark is there and no collapse control ever is.
      await page.getByText("Gots", { exact: true }).first().waitFor({ timeout: 5_000 })
      assert.equal(
        await page.getByRole("button", { name: "Collapse sidebar" }).count(),
        0,
        "the drawer offers no collapse button",
      )
      assert.equal(
        await page.getByRole("button", { name: "Expand sidebar" }).count(),
        0,
        "the drawer offers no expand button",
      )
      await shot("drawer")
      pass(`The phone drawer is always the full list, with no collapse button, ${look}`)
    },
    { viewport: { width: 390, height: 844 }, dark },
  )
}

for (const dark of [false, true]) {
  const look = dark ? "dark" : "light"
  await flow(
    `sidebar-peek-1440-${look}`,
    async ({ page, shot }) => {
      await page.goto(`${app}/code`)
      await page.getByRole("link", { name: "Code" }).first().waitFor({ timeout: 15_000 })
      await page.getByRole("button", { name: "Collapse sidebar" }).click()
      await waitForWidth(page, 80)
      await settled(page)
      await hoverPeeks(page, shot, 1440)
      pass(`A rail row shows its open row in a peek on hover at 1440px, ${look}`)
    },
    { viewport: { width: 1440, height: 800 }, dark },
  )
}

await flow(
  "sidebar-peek-touch",
  async ({ page, shot }) => {
    await page.goto(`${app}/code`)
    await page.getByRole("link", { name: "Code" }).first().waitFor({ timeout: 15_000 })
    await page.getByRole("button", { name: "Collapse sidebar" }).click()
    await waitForWidth(page, 80)
    await settled(page)
    const research = 'aside [data-sidebar-row="research"]'

    await holdAt(page, await centreOf(page, research), 700)
    await peekOf(page).waitFor({ timeout: 2_000 })
    assert.match(page.url(), /\/code$/, `the hold navigates nowhere: ${page.url()}`)
    await shot("held")

    await peekOf(page).getByRole("link").tap()
    await page.waitForURL(/\/research/, { timeout: 5_000 })
    await peekOf(page).waitFor({ state: "detached", timeout: 2_000 })

    const code = await centreOf(page, 'aside [data-sidebar-row="code"]')
    await page.touchscreen.tap(code.x, code.y)
    await page.waitForURL(/\/code$/, { timeout: 5_000 })
    assert.equal(await peekOf(page).count(), 0, "a tap opens no peek")

    pass("A held rail row shows its peek, and the hold opens nothing")
  },
  { viewport: { width: 1180, height: 820 }, touch: true },
)
