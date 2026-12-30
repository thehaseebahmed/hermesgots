// Projects, a project, Code, the one Routines screen, a chat and a coding session load their data at
// phone and tablet widths, in light and dark mode, with no errors in the console; the New project
// sheet's cards are a strip on a phone, holding each card inside it with the room its ring needs, and
// a grid from 768px that stops clipping them, with its repository list a box hugging its rows and
// its scroller and the 1024 drawer drawing the strip and that list together; switching bot with
// repositories picked asks first; the Edit sheet is the screen's full height in that drawer, its
// picker scrolling inside a frame whose corners cut its bar; a project's header draws no repository
// pills, its strip runs to the reading column's edges with each panel's rows inset and Sessions
// first; its Usage sheet's footer is centred under the table; and the session's bar reads from
// the left — its bot's picture at every width, the title over its repositories and the actions on
// the row's right edge, with its usage ring standing on the bar's own background rather than on its
// bottom edge — at the browser's top padding and under a phone's notch alike, the bar growing taller
// with the notch.
import {
  addBot,
  app,
  botHost,
  assert,
  assertOneLine,
  boxOf,
  environmentNoise,
  flow,
  leftAligned,
  pass,
  readHeader,
  rowsStandApart,
  runId,
  settled,
} from "./lib.mjs"

/** The session's title, drawn as the flow seeded it. */
const SESSION_TITLE =
  "Give a coding session's screen the left-aligned bar it reads, with every repository named"
const BRANCH = "hermes/sunny-biscuit-03af"
const PROJECT = "p_1a2b3c4d"

/**
 * How much of the bar's own background stands under its usage ring: the distance from the ring's
 * lower arc to where the bar stops being solid. The bar fades out under its row so the thread can be
 * read behind it, and a ring whose arc sits on that fade reads as touching the bar's bottom edge.
 */
const RING_CLEARANCE = 10

/**
 * A notched phone's top inset, which the installed app carries in the bar's own padding — so the bar
 * is taller there than any browser a flow runs in, and the ring must still stand on solid fill.
 */
const PHONE_INSET = "47px"

const ringClearance = (header) =>
  header.evaluate((node) => {
    const ring = node.querySelector('[data-slot="header-actions"] button')
    if (!ring) throw new Error("the bar draws no usage ring")
    const box = node.getBoundingClientRect()
    // The bar's background is a gradient, and its first stop is where it stops being solid: a share
    // of the bar's height, or a distance up from its bottom edge where the padding varies.
    const background = getComputedStyle(node).backgroundImage
    const upFromBottom = /calc\(\s*100%\s*-\s*([\d.]+)px\s*\)/.exec(background)?.[1]
    const share = /(\d+(?:\.\d+)?)%\s*,/.exec(background)?.[1]
    const solid =
      upFromBottom !== undefined
        ? box.bottom - Number(upFromBottom)
        : share !== undefined
          ? box.top + (box.height * Number(share)) / 100
          : undefined
    if (solid === undefined)
      throw new Error(`the bar's background is no read gradient: ${background}`)
    return +(solid - ring.getBoundingClientRect().bottom).toFixed(1)
  })

/** The clearance read again with a notched phone's top padding under the bar. */
const notchedClearance = async (page, header) => {
  await page.evaluate(
    (px) => document.documentElement.style.setProperty("--list-header-pt", px),
    PHONE_INSET,
  )
  const clearance = await ringClearance(header)
  await page.evaluate(() => document.documentElement.style.removeProperty("--list-header-pt"))
  return clearance
}

/**
 * A project's strip, its open panel and that panel's first row, read after the screen has settled:
 * the column the strip spans, the hairline itself, the gutter its rows stand in, the active tab's
 * words, and the item pane it must stay inside where the list stands beside it.
 */
const PANEL = '[data-slot="tabs-content"]:not([hidden])'

const stripBoxes = async (page) => {
  const [column, list, panel, row, pane] = await Promise.all([
    boxOf(page, '[data-slot="tabs"]'),
    boxOf(page, '[data-slot="tabs-list"]'),
    boxOf(page, PANEL),
    // The first row's own mark — the icon its content starts at, past the row's own -mx-2 — or the
    // empty panel's line where the project has no sessions.
    boxOf(page, `${PANEL} :is([data-slot="session-rows"] a [data-slot="row-mark"], p)`),
    boxOf(page, '[data-slot="item-lane"]'),
  ])
  const { active, width } = await page.evaluate(() => ({
    active:
      document
        .querySelector('[data-slot="tabs-trigger"][aria-selected="true"]')
        ?.textContent?.trim() ?? null,
    width: window.innerWidth,
  }))
  return { column, list, panel, row, pane, active, width }
}

const errors = []
for (const width of [390, 1024]) {
  for (const dark of [false, true]) {
    const look = `${width}${dark ? "-dark" : ""}`
    await flow(
      `screens-${look}`,
      async ({ page, profileId, send, seed, lastReply, until, shot }) => {
        page.on("pageerror", (error) => errors.push(`${look}: ${error.message}`))
        page.on("console", (message) => {
          if (message.type() === "error" && !environmentNoise(message.text()))
            errors.push(`${look}: ${message.text()}`)
        })
        await page.goto(`${app}/projects`)
        await page.getByText("Smart Home", { exact: true }).first().waitFor({ timeout: 15_000 })
        assert.ok(
          (await rowsStandApart(page, `projects ${look}`, '[data-slot="project-rows"]')) > 0,
          "Projects draws its rows",
        )
        await shot("projects")

        // One more bot per row, first: five, since the sheet's Bot field stands once two bots do —
        // and the drawer at 1024 has to show that field and the repository list together. They are
        // profiles of the first bot's host, so the Projects list reads one set of projects rather than
        // the same set through a second connection, and they are put back afterwards, so nothing below
        // reads them.
        const extra = [
          await addBot(page, { name: "Second bot", messages: [] }),
          await addBot(page, { name: "Third bot", messages: [] }),
          await addBot(page, { name: "Fourth bot", messages: [] }),
          await addBot(page, { name: "Fifth bot", messages: [] }),
        ]
        await page.evaluate(
          async ({ ids, host }) => {
            const { db } = await import("/src/lib/db.ts")
            for (const id of ids) await db.profiles.update(id, { baseUrl: `${host}/v1` })
          },
          { ids: extra, host: botHost },
        )

        await page.getByRole("button", { name: "New project" }).first().click()
        await page
          .locator('[role="dialog"] [data-slot="scroll-frame-list"] li button')
          .first()
          .waitFor({ timeout: 15_000 })
        const field = page.locator('[role="dialog"] button[aria-label^="Bot: "]')
        await field.waitFor({ timeout: 15_000 })
        await settled(page)
        await shot("new-project-list")
        if (width === 1024) {
          // The drawer holds the Bot field over the list: the shot above is where a reader sees both,
          // and this is the same fact as boxes — neither part is scrolled out of the drawer.
          const pill = await boxOf(page, '[role="dialog"] button[aria-label^="Bot: "]')
          const drawer = await boxOf(page, '[role="dialog"]')
          const list = await boxOf(page, '[role="dialog"] [data-slot="scroll-frame"]')
          assert.ok(
            pill &&
              list &&
              drawer &&
              pill.top >= drawer.top - 1 &&
              pill.bottom <= drawer.bottom + 1 &&
              list.bottom <= drawer.bottom + 1,
            `the drawer draws the bot field and the repository list together at ${look} (field ${Math.round(pill?.top)}–${Math.round(pill?.bottom)}, list to ${Math.round(list?.bottom)}, in ${Math.round(drawer?.top)}–${Math.round(drawer?.bottom)})`,
          )
        }
        const frame = await boxOf(page, '[role="dialog"] [data-slot="scroll-frame"]')
        const scroller = await boxOf(page, '[role="dialog"] [data-slot="scroll-frame-list"]')
        assert.ok(
          frame.left <= scroller.left && frame.right >= scroller.right - 1,
          `the list scrolls inside its frame's corners at ${look} (${Math.round(frame.left)}–${Math.round(frame.right)} holding ${Math.round(scroller.left)}–${Math.round(scroller.right)})`,
        )
        if (width === 390) {
          assert.ok(
            frame.height <= 258,
            `the repository list keeps its 16rem ceiling on a phone (${Math.round(frame.height)}px)`,
          )
          // Scrolled to its end, so the bar runs down to the corner the frame cuts.
          await page
            .locator('[role="dialog"] [data-slot="scroll-frame-list"]')
            .evaluate((element) => (element.scrollTop = element.scrollHeight))
          await settled(page)
          await shot("new-project-list-end")
        } else {
          const create = await boxOf(page, '[role="dialog"] button[type="submit"]')
          assert.ok(
            Math.abs(scroller.height - (frame.height - 2)) <= 1,
            `the list fills its frame, with no dead space inside the border at ${look} (${Math.round(scroller.height)}px in ${Math.round(frame.height)}px)`,
          )
          assert.ok(
            frame.bottom <= create.top + 1,
            `and the box hugs its rows rather than stretching down to Create at ${look} (${Math.round(frame.bottom)} against ${Math.round(create.top)})`,
          )
        }
        await page.keyboard.press("Escape")
        await until(
          async () => (await page.locator('[role="dialog"]').count()) === 0,
          15_000,
          "the New project sheet to close",
        )

        await page.getByRole("button", { name: "New project" }).first().click()
        const sheet = page.getByRole("dialog")
        await sheet.getByRole("heading", { name: "New project" }).waitFor({ timeout: 15_000 })
        const bot = sheet.locator('button[aria-label^="Bot: "]')
        await bot.waitFor({ timeout: 15_000 })
        await settled(page)
        await shot("new-project")

        // The Bot field stands on the form's own gutter, and its pill keeps to one line.
        const fieldBoxes = await page.evaluate(() => {
          const form = document.querySelector('[role="dialog"] form')
          const button = document.querySelector('[role="dialog"] button[aria-label^="Bot: "]')
          if (!form || !button) throw new Error("the sheet draws no Bot field")
          const f = form.getBoundingClientRect()
          const b = button.getBoundingClientRect()
          return {
            left: b.left - f.left,
            right: f.right - b.right,
            over: button.scrollWidth - button.clientWidth,
          }
        })
        assert.ok(
          fieldBoxes.left >= 16 && fieldBoxes.right >= 16,
          `the pill stands on the form's own gutter at ${look} (${Math.round(fieldBoxes.left)} left, ${Math.round(fieldBoxes.right)} right)`,
        )
        assert.ok(
          fieldBoxes.over <= 0,
          `and its words stay on one line at ${look} (${fieldBoxes.over}px over)`,
        )

        // The bots are that pill's rows: one a bot, the picked one ticked (ADR 0258).
        await bot.click()
        const rows = page.locator("[data-bot-picker] [data-bot] button")
        await until(async () => (await rows.count()) === 5, 15_000, "a row per bot")
        await settled(page)
        if (width === 1024) {
          // The menu a field opens is the field's width, so the list lines up with the box it came
          // out of rather than floating narrower than it (ADR 0258).
          const widths = await page.evaluate(() => {
            const field = document.querySelector('[role="dialog"] button[aria-label^="Bot: "]')
            const menu = document.querySelector('[data-popup-form="menu"]')
            if (!field || !menu) throw new Error("the sheet draws no Bot field or no menu")
            return {
              field: Math.round(field.getBoundingClientRect().width),
              menu: Math.round(menu.getBoundingClientRect().width),
            }
          })
          assert.ok(
            Math.abs(widths.menu - widths.field) <= 1,
            `the Bot field's menu is the field's width at ${look} (${widths.menu} against ${widths.field})`,
          )
        }
        await shot("new-project-bots")
        await page.keyboard.press("Escape")
        await until(
          async () => (await page.locator("[data-bot-picker]").count()) === 0,
          15_000,
          "the pick to close",
        )

        // Two repositories picked with five bots on the sheet, then another bot's row: the press that
        // would spend the picks asks first, and Cancel keeps the bot and both picks.
        const picking = page.locator('[role="dialog"] [data-slot="scroll-frame-list"] li button')
        await picking.first().waitFor({ timeout: 15_000 })
        await picking.nth(0).click()
        await picking.nth(1).click()
        const before = await bot.getAttribute("aria-label")
        await bot.click()
        await rows.nth(1).waitFor({ timeout: 15_000 })
        await rows.nth(1).click()
        const question = page.getByRole("alertdialog")
        await question.getByText("Change bot?").waitFor({ timeout: 15_000 })
        await settled(page)
        await shot("new-project-switch")
        await question.getByRole("button", { name: "Cancel" }).click()
        await until(
          async () => (await page.getByRole("alertdialog").count()) === 0,
          15_000,
          "the question to close",
        )
        assert.equal(
          await page.getByRole("button", { name: "Remove mock-user/maze" }).count(),
          1,
          `Cancel keeps the picks at ${look}`,
        )
        assert.equal(
          await bot.getAttribute("aria-label"),
          before,
          `and keeps the bot the sheet would make it on at ${look}`,
        )

        await page.keyboard.press("Escape")
        await until(
          async () => (await page.locator('[role="dialog"]').count()) === 0,
          15_000,
          "the New project sheet to close",
        )
        await page.evaluate(async (ids) => {
          const { db } = await import("/src/lib/db.ts")
          for (const id of ids) await db.profiles.delete(id)
        }, extra)

        // A session of the project's own, seeded before its page is read: the Sessions panel lists
        // a row of the project's, which is what the strip's gutter is measured against. Nothing is
        // sent from it — the host's workspace answer would replace the worktree seeded here.
        const sessionId = `e2e-header-${runId()}`
        await seed([
          {
            id: sessionId,
            hermesSessionId: sessionId,
            title: SESSION_TITLE,
            projectId: PROJECT,
            mode: "auto",
            worktree: {
              branch: BRANCH,
              instructions: "",
              repos: [
                { name: "mock-user/gots", branch: BRANCH },
                { name: "mock-user/gots-app", branch: BRANCH },
                { name: "mock-user/docs", branch: BRANCH },
                { name: "mock-user/website", branch: BRANCH },
              ],
            },
          },
        ])
        await page.evaluate(async (id) => {
          const { db } = await import("/src/lib/db.ts")
          await db.messages.put({
            id: `${id}-opening`,
            conversationId: id,
            role: "user",
            content: "Ship the header",
            status: "done",
            createdAt: Date.now() - 900,
          })
        }, sessionId)

        await page.goto(`${app}/projects/${profileId}/${PROJECT}`)
        await page.getByRole("tab", { name: "Pull requests" }).waitFor({ timeout: 15_000 })
        await until(
          async () => (await page.locator('[data-slot="session-rows"] a').count()) > 0,
          15_000,
          "the project's sessions on its first panel",
        )
        await settled(page)
        assert.ok(
          (await rowsStandApart(page, `project ${look}`, '[data-slot="session-sections"]')) > 0,
          "the Sessions tab draws its rows",
        )
        await shot("project")

        const banner = page
          .locator("header")
          .filter({ has: page.locator('[data-slot="header-title"]', { hasText: "Gots" }) })
          .first()
        await banner.waitFor({ timeout: 15_000 })
        assert.equal(
          await banner.locator("li").count(),
          0,
          `the header draws no repository pills at ${look}`,
        )
        assert.equal(
          (await banner.locator('[data-slot="header-line"]').innerText()).trim(),
          "Test bot · 4 repositories",
          `the line under the title still names the bot and its repositories at ${look}`,
        )

        const strip = await stripBoxes(page)
        assert.equal(strip.active, "Sessions", `a project opens on its sessions at ${look}`)
        const span =
          Math.abs(strip.list.left - strip.column.left) +
          Math.abs(strip.list.right - strip.column.right)
        assert.ok(
          span <= 2,
          `the strip's hairline spans the reading column at ${look} (${span.toFixed(1)}px off)`,
        )
        assert.ok(
          strip.row && strip.row.left >= strip.panel.left + 15,
          `the panel's first row stands inside its gutter at ${look} (${strip.row ? Math.round(strip.row.left - strip.panel.left) : "no row"}px of it)`,
        )
        if (width === 390) {
          assert.ok(
            strip.column.left <= 0.5 && strip.column.right >= strip.width - 0.5,
            `the strip meets both screen edges on a phone at ${look} (${Math.round(strip.column.left)}–${Math.round(strip.column.right)} of ${strip.width})`,
          )
        } else {
          // At this width the reading column fills the item pane exactly, so the strip's edges are
          // the pane's: what is asserted here is that it never crosses them — no gutter adding a
          // margin of its own, and no overflow into the sidebar or the screen's own edge.
          assert.ok(
            strip.pane &&
              strip.list.left >= strip.pane.left - 1 &&
              strip.list.right <= strip.pane.right + 1,
            `the strip stays inside the item pane at ${look} (${Math.round(strip.list.left)}–${Math.round(strip.list.right)} in ${Math.round(strip.pane?.left)}–${Math.round(strip.pane?.right)})`,
          )
        }

        // Usage left the strip: it opens as a sheet from the "…" menu.
        await page.getByRole("button", { name: "Project options" }).click()
        await page.getByRole("menuitem", { name: "Usage" }).click()
        const usage = page.getByRole("dialog")
        await usage.getByRole("heading", { name: "Usage" }).waitFor({ timeout: 15_000 })
        await usage.getByRole("heading", { name: "Breakdown" }).waitFor({ timeout: 15_000 })
        await settled(page)
        await shot("project-usage")
        // The footer is centred under the table rather than starting at its left edge. A DOM
        // without layout cannot measure that, so the sheet's own box is read here — the table
        // spans the content box, so the two centres are one comparison.
        await usage.getByRole("button", { name: "Show more" }).click()
        const less = usage.getByRole("button", { name: "Show less" })
        await less.waitFor({ timeout: 15_000 })
        await settled(page)
        const [table, footer] = [
          await boxOf(page, '[role="dialog"] table'),
          await less.boundingBox(),
        ]
        assert.ok(table && footer, `the Usage footer is drawn at ${look}`)
        const off = Math.abs((table.left + table.right) / 2 - (footer.x + footer.width / 2))
        assert.ok(
          off <= 2,
          `the Usage footer is centred under the table at ${look} (${off.toFixed(1)}px off)`,
        )

        // Recent draws both facts a row can be ranked by — its tokens and its cost — and that is
        // one more numeric column than the sheet held before. The table is the sheet's content
        // box; every value has to stand inside its own cell, and the session name has to give up
        // its width (an ellipsis) rather than push a column past the sheet.
        await usage.getByRole("button", { name: /^Sort the sessions by / }).click()
        await page.getByRole("menuitem", { name: "Recent" }).click()
        await usage
          .getByRole("button", { name: "Sort the sessions by Recent, descending" })
          .waitFor({ timeout: 15_000 })
        await settled(page)
        await shot("project-usage-recent")
        const recent = await usage.evaluate((sheet) => {
          const table = sheet.querySelector("table")
          const sheetBox = sheet.getBoundingClientRect()
          const tableBox = table.getBoundingClientRect()
          const spills = []
          const range = document.createRange()
          for (const cell of table.querySelectorAll("tbody td")) {
            if (cell.cellIndex === 0) continue // the name truncates by design
            const box = cell.getBoundingClientRect()
            range.selectNodeContents(cell)
            const words = range.getBoundingClientRect()
            if (words.width && (words.left < box.left - 0.5 || words.right > box.right + 0.5))
              spills.push(`${cell.textContent.trim()} in ${Math.round(box.width)}px`)
          }
          const cells = [...table.querySelectorAll("th, td")].map((cell) => {
            const box = cell.getBoundingClientRect()
            return { left: box.left, right: box.right }
          })
          return {
            spills,
            widest: Math.max(...cells.map((one) => one.right)),
            sheetLeft: sheetBox.left,
            sheetRight: sheetBox.right,
            tableLeft: tableBox.left,
            tableRight: tableBox.right,
            scroll: sheet.scrollWidth - sheet.clientWidth,
            tableScroll: table.scrollWidth - table.clientWidth,
            truncates: getComputedStyle(table.querySelector("tbody td")).textOverflow,
          }
        })
        assert.deepEqual(recent.spills, [], `every value fits its own cell under Recent at ${look}`)
        assert.ok(
          recent.tableLeft >= recent.sheetLeft - 0.5 &&
            recent.tableRight <= recent.sheetRight + 0.5,
          `the Recent table stands inside the sheet's content box at ${look} (${Math.round(recent.tableLeft)}–${Math.round(recent.tableRight)} in ${Math.round(recent.sheetLeft)}–${Math.round(recent.sheetRight)})`,
        )
        assert.ok(
          recent.widest <= recent.sheetRight + 0.5,
          `no cell reaches past the sheet under Recent at ${look} (${Math.round(recent.widest)} of ${Math.round(recent.sheetRight)})`,
        )
        assert.ok(
          recent.scroll <= 1 && recent.tableScroll <= 1,
          `the sheet holds its width under Recent at ${look} (${recent.scroll}px and ${recent.tableScroll}px over)`,
        )
        assert.equal(
          recent.truncates,
          "ellipsis",
          `the session name truncates rather than pushing a column out at ${look}`,
        )
        await page.keyboard.press("Escape")
        await until(
          async () => (await page.locator('[role="dialog"]').count()) === 0,
          15_000,
          "the Usage sheet to close",
        )

        await page.goto(`${app}/projects/${profileId}/p_3a4b5c6d`)
        await page.locator("[data-chat-settings-open]").waitFor({ timeout: 15_000 })
        await page.locator("[data-chat-settings-open]").click()
        const edit = page.getByRole("dialog")
        await edit.getByRole("heading", { name: "Edit project" }).waitFor({ timeout: 15_000 })
        await settled(page)
        await shot("edit-sheet")
        if (width === 1024) {
          // The Edit sheet is a drawer at this width, and a drawer is the screen's whole height: a
          // sheet's 85% cap left it short of every other drawer.
          const drawer = await boxOf(page, '[role="dialog"]')
          const viewport = await page.evaluate(() => window.innerHeight)
          assert.ok(
            drawer && Math.abs(drawer.height - viewport) <= 1,
            `the Edit drawer is the screen's full height at ${look} (${Math.round(drawer?.height)}px of ${viewport})`,
          )
        }
        await edit.getByRole("button", { name: "Add context" }).click()
        const picker = edit.locator('[data-slot="scroll-frame"]')
        await picker.waitFor({ timeout: 15_000 })
        const pickerList = picker.locator('[data-slot="scroll-frame-list"]')
        await pickerList.locator("li button").first().waitFor({ timeout: 15_000 })
        await picker.scrollIntoViewIfNeeded()
        await settled(page)
        await shot("edit-picker")
        const pickerRows = await pickerList.evaluate((element) => ({
          scroll: element.scrollHeight,
          client: element.clientHeight,
        }))
        assert.ok(
          pickerRows.scroll > pickerRows.client,
          `the picker's list scrolls at ${look} (${pickerRows.scroll}px of ${pickerRows.client}px)`,
        )
        await pickerList.evaluate((element) => (element.scrollTop = element.scrollHeight))
        await settled(page)
        await shot("edit-picker-end")
        const pickerFrame = await boxOf(page, '[role="dialog"] [data-slot="scroll-frame"]')
        const pickerBox = await boxOf(page, '[role="dialog"] [data-slot="scroll-frame-list"]')
        assert.ok(
          pickerBox.left > pickerFrame.left && pickerBox.right <= pickerFrame.right + 0.5,
          `the picker's bar rides inside the frame's corners at ${look} (${Math.round(pickerBox.left)}–${Math.round(pickerBox.right)} in ${Math.round(pickerFrame.left)}–${Math.round(pickerFrame.right)})`,
        )
        const clip = await page.evaluate(() => {
          const element = document.querySelector('[role="dialog"] [data-slot="scroll-frame"]')
          const style = getComputedStyle(element)
          return { overflow: style.overflow, radius: parseFloat(style.borderTopLeftRadius) }
        })
        assert.equal(clip.overflow, "hidden", `the frame clips its list at ${look}`)
        assert.ok(clip.radius > 0, `and its corner is round at ${look} (${clip.radius}px)`)
        await page.keyboard.press("Escape")
        await until(
          async () => (await page.locator('[role="dialog"]').count()) === 0,
          15_000,
          "the Edit sheet to close",
        )

        if (width === 1024) {
          await page.evaluate(async () =>
            (await import("/src/lib/db.ts")).saveSettings({ sidebarCollapsed: true }),
          )
          await page.goto(`${app}/projects/${profileId}/${PROJECT}`)
          await page.locator('[data-slot="list-lane"]').waitFor({ timeout: 15_000 })
          await until(
            async () =>
              (await page
                .locator('[data-slot="list-lane"]')
                .evaluate((element) => element.getBoundingClientRect().width)) < 600,
            15_000,
            "the list in its lane",
          )
          await until(
            async () => (await page.locator('[data-slot="session-rows"] a').count()) > 0,
            15_000,
            "the project beside its list",
          )
          await settled(page)
          await shot("project-beside")
          const beside = await stripBoxes(page)
          assert.ok(beside.pane, "the project is drawn inside an item pane")
          assert.ok(
            beside.list.left >= beside.pane.left - 1 && beside.list.right <= beside.pane.right + 1,
            `the strip stays inside the item pane at ${look} (${Math.round(beside.list.left)}–${Math.round(beside.list.right)} in ${Math.round(beside.pane.left)}–${Math.round(beside.pane.right)})`,
          )
          assert.ok(
            Math.abs(beside.list.left - beside.column.left) <= 1,
            `and meets the column's edge beside the list at ${look}`,
          )
          assert.ok(
            beside.row && beside.row.left >= beside.panel.left + 15,
            `its panel's first row stands inside its gutter beside the list at ${look}`,
          )
          await page.evaluate(async () =>
            (await import("/src/lib/db.ts")).saveSettings({ sidebarCollapsed: false }),
          )
        }

        await page.goto(`${app}/code`)
        await page.getByRole("button", { name: "New session" }).first().waitFor({ timeout: 15_000 })
        await shot("code")
        // Routines is one screen for every bot, and the sidebar's row at Code's foot opens it (ADR
        // 0198). A docked sidebar draws that row, so this leg arrives by it; a phone's drawer is
        // closed, so the phone asks the address itself. Either way the bot's heading is open and its
        // job is drawn, at both widths.
        if (width === 1024) {
          const rows = await page
            .locator('nav[aria-label="Main"] a')
            .evaluateAll((links) => links.map((link) => link.getAttribute("data-sidebar-row")))
          assert.equal(
            rows.indexOf("routines"),
            rows.indexOf("code") + 1,
            `the Routines row stands directly under Code at ${look} (${rows.join(", ")})`,
          )
          await page.getByRole("link", { name: "Routines" }).first().click()
        } else {
          await page.goto(`${app}/routines`)
        }
        // Beside the list a wide screen opens a routine at once, so the address may move on from the
        // list's own: the list's rows are what say the screen is drawn.
        await page.waitForURL("**/routines**", { timeout: 15_000 })
        await page
          .locator('[data-slot="routine-rows"] a', { hasText: "Inbox triage" })
          .first()
          .waitFor({ timeout: 15_000 })
        await settled(page)
        assert.ok(
          (await rowsStandApart(page, `routines ${look}`, '[data-slot="routine-rows"]')) > 0,
          "Routines draws its rows",
        )
        await shot("routines")

        // The session seeded above is drawn beside Code's list, as every chat is.
        await page.goto(`${app}/c/${sessionId}`)
        // The app shell's own header is in the page too, so the session's is the one with its title.
        const header = page.locator("header").filter({ hasText: SESSION_TITLE })
        const title = header.getByText(SESSION_TITLE, { exact: true })
        await title.waitFor({ timeout: 15_000 })
        await settled(page)
        await shot("session")

        // The owner the repositories share said once, the first name, and the rest counted: one line at
        // every width, since the count is decided before the line is drawn (`repoLine`). The session's
        // line is its repositories alone — no bot's name rides it (G4).
        const line = "gots +3 more"
        const subtitle = header.getByText(/^gots \+3 more$/)
        await subtitle.first().waitFor({ timeout: 5_000 })
        assert.equal(
          (await subtitle.first().innerText()).trim(),
          line,
          `the session's line names its repositories at ${look}`,
        )
        assert.ok(
          !(await header.innerText()).includes(BRANCH),
          `the branch is not in the session's header at ${look}`,
        )
        await assertOneLine(title, `the session's title at ${look}`)
        await assertOneLine(subtitle.first(), `the session's line at ${look}`)

        const boxes = await readHeader(header.locator('[data-slot="header-row"]'))
        assert.ok(
          boxes.scroll > boxes.client,
          `the session's title truncates at ${look} (${boxes.scroll}px of ${boxes.client}px)`,
        )
        // The count is decided before the line is drawn, so the whole line — its +N with it — fits.
        assert.ok(
          boxes.lineScroll <= boxes.lineClient + 1,
          `the session's line fits at ${look} (${boxes.lineScroll}px of ${boxes.lineClient}px)`,
        )
        leftAligned(boxes, look)
        // The ring stands on the bar's own background rather than on its edge: a little of the bar
        // stays solid under the ring's lower arc.
        const clearance = await ringClearance(header)
        assert.ok(
          clearance >= RING_CLEARANCE,
          `the session's bar keeps ${RING_CLEARANCE}px under its usage ring at ${look} (${clearance}px)`,
        )
        // The installed app's bar is taller: the notch rides in its own top padding, so the fade must
        // not be a share of the bar's height or the ring lands back on it.
        const notched = await notchedClearance(page, header)
        assert.ok(
          notched >= RING_CLEARANCE,
          `the session's bar keeps ${RING_CLEARANCE}px under its usage ring at ${look} under a phone's notch (${notched}px)`,
        )
        // The picture is drawn at every width on a session's bar, a list beside it included: it is
        // the bar's one tell of which bot the thread is (ADR 0228, which amends 0196's rule that the
        // head was drawn only where no list stood beside the pane).
        assert.equal(
          await header.locator('[role="img"]').count(),
          1,
          `the session's bar draws its bot's picture at ${look}`,
        )

        await page.goto(`${app}/new-chat`)
        await send("hello")
        await page.waitForURL("**/c/**", { timeout: 15_000 })
        const chatId = new URL(page.url()).pathname.split("/").at(-1)
        await until(
          async () => (await lastReply(chatId))?.status === "done",
          20_000,
          "the reply to finish",
        )
        await shot("chat")
        // A chat's bar is the session's, so the ring stands on the same background there.
        const chatBar = page
          .locator("header")
          .filter({ has: page.locator('[data-slot="header-actions"] button') })
        const chatClearance = await ringClearance(chatBar.first())
        assert.ok(
          chatClearance >= RING_CLEARANCE,
          `a chat's bar keeps ${RING_CLEARANCE}px under its usage ring at ${look} (${chatClearance}px)`,
        )
        const chatNotched = await notchedClearance(page, chatBar.first())
        assert.ok(
          chatNotched >= RING_CLEARANCE,
          `a chat's bar keeps ${RING_CLEARANCE}px under its usage ring at ${look} under a phone's notch (${chatNotched}px)`,
        )
        // The width's own boundaries, inside this pass: at 768px the bar stands alone as it does on a
        // phone, and at 1280px Code's list stands beside the session — and the same left-aligned
        // gates and the same picture rule hold in each. The line is the same count at every width
        // (`repoLine`), so the width's own claim here is the arrangement and the fit.
        if (width === 1024) {
          for (const [at, expected] of [
            [768, line],
            [1280, line],
          ]) {
            await page.setViewportSize({ width: at, height: at === 768 ? 768 : 900 })
            await page.goto(`${app}/c/${sessionId}`)
            const laptop = page.locator("header").filter({ hasText: SESSION_TITLE })
            const laptopLine = laptop.getByText(/^gots \+3 more$/)
            await laptopLine.first().waitFor({ timeout: 15_000 })
            assert.equal(
              (await laptopLine.first().innerText()).trim(),
              expected,
              `the session's line names its repositories at ${at}px (${look})`,
            )
            const beside = (await page.locator('[data-slot="list-lane"]').count()) > 0
            // The picture is the bar's at every width the flow drives, the list beside it or not.
            assert.equal(
              await laptop.locator('[role="img"]').count(),
              1,
              `the session's bar draws its bot's picture at ${at}px (${look}), ${
                beside ? "with Code's list beside it" : "standing alone"
              }`,
            )
            const boxes = await readHeader(laptop.locator('[data-slot="header-row"]'))
            leftAligned(boxes, `${at}px in ${look}`)
          }
        }
        pass(
          `Projects, the New project sheet's cards and list, a project's header, strip and panels, the Edit sheet's picker, Code, the one Routines screen, a chat and a session's left-aligned bar, its picture drawn at every width and its usage ring standing on the bar's own background, under a phone's notch too, hold at ${look}`,
        )
      },
      { viewport: { width, height: width < 768 ? 844 : 900 }, dark },
    )
  }
}
// A failed fetch the browser logs on its own (a 404 with no CORS headers) isn't the app's error.
const real = errors.filter((e) => !/Failed to load resource|CORS policy/.test(e))
assert.deepEqual(real, [], "no errors in the console")
pass("no errors in the console")
