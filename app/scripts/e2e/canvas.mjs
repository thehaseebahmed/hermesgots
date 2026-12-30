// A canvas, end to end: the page its bot writes and the chat it is edited in — on a phone a screen
// each, at the split width the item's two swapped, and on a large display side by side — the chat
// reached from the page's options; a canvas made from a prompt opens on its chat while the bot
// builds, the page appears with the first build and draws it, its head's asks
// for Chart.js and d3 answered so both libraries run inside the frame (the drawn page a refactor
// has to leave as it was), a box ticked on the page is kept by the host, an edit sent from the chat
// lands as a new page, the lane's card says Published and its Details opens the build's run — with no
// version number in the list, the head or the lane (ADR 0232)), a page that asks to leave is refused
// and drawn again, and the chat's Point row sends the
// reader to the page and takes the element they tap back as the field's chip — and a visit costs
// only what its page asked: a page that asks for no library fetches none of one, and one that asks
// for three fetches each of those chunks once.
// The mark's own box at the head of the options' Name block opens the mark picker (issue #1065) as
// a sheet on the phone and a menu anchored to it on a wide screen, lucide's icons listed eight to a
// row and narrowed by the field, an icon then an emoji picked as the mark its row draws, and the one
// Remove Icon button under the grid clearing it back to the app's frame — and a pinned canvas's row
// in the docked sidebar wearing the mark it chose.
// The split width is the same canvas in two panes, and a large display in three; only boxes say where
// they are: no DOM without layout can measure which pane a header spans.
// The head is the last thing it reads, and only a browser can: how tight its line sits under its
// title's words, against a code session's head drawn in the same browser, and that the title stands
// at that head's floating step rather than a list's; the way back to the list leading a phone's page
// at any history, the browser's own entry included; and the app's back press at that entry returning
// Home, with the presses at the tree arming the exit and then leaving.

// A browser is the tier that holds it: the page is a sandboxed `srcdoc` document with an opaque
// origin of its own, the refusal of an outside navigation is the browser's own policy, the outline
// and the tap that answer a point are that document's own script, a library's source is a chunk
// only the browser runs (the component tier loads the sources, but no page makes a request), what a visit
// fetches is the browser's own request log rather than anything the build's output says, and the
// versions land from the mock's clock rather than a component test's single step. The mark's grid is
// boxes — eight to a row is a fact about layout — and which form the picker takes is the window's
// width, which a component test stands in for with a matchMedia stub and a browser answers itself.
import { app, assert, flow, mockJson, pass, SEND_CHORD, settled } from "./lib.mjs"

const PROMPT = "A checklist for the deck"
const EDIT = "Make it say the deck is done."

// The mock's check report (`mock-canvas.mjs`'s `checkOf`): the one turn a published version's
// checking visit holds, named for the version it read.
const checkReport = (version) => `version ${version} drew its heading and its box`

const FRAME = "iframe[data-canvas-frame]"

/**
 * A canvas's chat, from either of its screens: the head's Edit control, left of the `…`, pushes the
 * edit address with the page behind it (ADR 0130, ADR 0234).
 */
async function toEdit(page) {
  // One item pane draws one head, and a switch keeps a still copy of the one it left for a beat: the
  // press goes to the head that is drawn, never the fading one.
  await page.locator("[data-canvas-edit]:visible").first().click()
}

/**
 * Waits until a pop-up's panel has stopped moving: it slides up from the foot of the screen, and a box
 * read mid-slide is the box where it was passing, not where it rests. A reader who asked for reduced
 * motion, or a sheet already at rest, passes at once.
 */
async function resting(sheet) {
  await sheet
    .evaluate((node) => new Promise((resolve) => {
      const panel = node
      const still = () => {
        const transform = getComputedStyle(panel).transform
        return transform === "none" || transform === "matrix(1, 0, 0, 1, 0, 0)"
      }
      if (still()) return resolve(true)
      const watch = new ResizeObserver(() => {
        if (!still()) return
        watch.disconnect()
        resolve(true)
      })
      const tick = () => {
        if (still()) {
          watch.disconnect()
          return resolve(true)
        }
        requestAnimationFrame(tick)
      }
      watch.observe(panel)
      requestAnimationFrame(tick)
      setTimeout(() => {
        watch.disconnect()
        resolve(true)
      }, 4_000)
    }))
}

await flow(
  "canvas",
  async ({ page, seed, until, shot }) => {
    const frame = () => page.frameLocator(FRAME)
    /** The chat's leading control, which names the page it goes back to (ADR 0130, amended). */
    const pageLead = () => page.getByRole("button", { name: "Back to the page" })

    await page.goto(`${app}/canvas`)
    // The foot's New opens the screen that makes one, wherever the list stands (ADR 0234): a phone
    // steps onto it, and its bar names it at the list's step.
    await page.locator("[data-new-menu]").click()
    await page.waitForURL(/\/canvas\/new$/, { timeout: 20_000 })
    await page.getByRole("heading", { name: "New canvas" }).waitFor({ timeout: 20_000 })
    assert.equal(
      await page.locator("[data-new-canvas] textarea").count(),
      1,
      "the screen makes one, and is the only form on it",
    )
    await shot("new-screen")
    await page.emulateMedia({ colorScheme: "dark" })
    await settled(page)
    await shot("new-screen-dark")
    await page.emulateMedia({ colorScheme: "light" })
    await settled(page)
    // The start wears the canvas chat's own composer, so the field is the chat's and the send its
    // chord (ADR 0234).
    const startField = page.getByLabel("Message", { exact: true })
    await startField.fill(PROMPT)
    await startField.press(SEND_CHORD)
    // A canvas with no version has no page to preview, so its own address is the chat's: a phone
    // lands on the edit screen, and there is nothing in the header to flip to yet.
    await page.waitForURL(/\/canvas\/c_[^/]+\/edit$/, { timeout: 20_000 })
    const id = new URL(page.url()).pathname.split("/")[2]
    await page.getByLabel("Message", { exact: true }).waitFor({ timeout: 20_000 })
    // Both read in one turn of the page, so no later moment can answer for the one it opened at. The
    // chat is the whole of what this screen draws: the empty page, its icon and its line are the
    // preview's, and a phone is sent here once the record lands — a cold open draws that pane for a
    // frame before the address is replaced, which is the one moment it is seen at this width.
    const building = await page.evaluate(
      (frame) => ({
        said: document.body.innerText.includes("Canvas is building…"),
        empty: Boolean(document.querySelector("[data-slot=canvas-empty]")),
        frame: Boolean(document.querySelector(frame)),
        flip: Boolean(document.querySelector("[data-canvas-flip]")),
      }),
      FRAME,
    )
    assert.deepEqual(
      building,
      { said: false, empty: false, frame: false, flip: false },
      "the edit screen is the chat alone: nothing about the build, no page and no corner",
    )
    await shot("edit-no-build")
    pass(
      "the edit screen: a canvas made from a prompt lands on its chat, with no page and no corner",
    )
    // The lane while the build works: the block it is in — its request, the visits behind it and the
    // line saying what it is doing — over the composer. The mock holds its check a beat, so this is
    // the window it is drawn in.
    await shot("building")

    // The first page lands through the live record, so the chat's leading control is drawn without a
    // reload — and pressing it steps onto the page, which stands where the chat stood, so the next
    // back press leaves the canvas for the list rather than landing on the screen it just left
    // (ADR 0130). The lead appears the moment the record carries a page, and the head re-renders
    // under it — a press that meets the re-render is pressed again rather than lost.
    const lead = pageLead()
    await lead.waitFor({ timeout: 30_000 })
    for (let press = 0; press < 6 && !page.url().endsWith(`/canvas/${id}`); press += 1) {
      await lead.click({ force: true, timeout: 5_000 }).catch(() => {})
      await page.waitForTimeout(400)
    }
    await page.waitForURL(new RegExp(`/canvas/${id}$`), { timeout: 20_000 })
    await frame()
      .getByText("Version 1 of this canvas", { exact: false })
      .waitFor({ timeout: 20_000 })
    assert.equal(
      await frame().locator("#done").isChecked(),
      false,
      "the page opens with its box unticked",
    )
    // The page asks for Chart.js by name, and the source it asked for is in the document where the
    // ask stood: a page drawn from the bundle's copies and one drawn from a source fetched for its
    // ask are the same page, which is the leg that makes the fetch a refactor rather than a change.
    assert.equal(
      await frame()
        .locator("body")
        .evaluate(() => typeof window.Chart),
      "function",
      "the page's ask for chart drew Chart.js inside the frame",
    )
    // And a second ask in the same head is a second library, fetched as its own chunk: the page
    // drew with `d3.select`, so what arrived is the library and not only a name on `window`.
    assert.equal(
      await frame()
        .locator("#value")
        .evaluate((el) => el.getAttribute("data-drawn-by")),
      "d3",
      "the page's ask for d3 drew with d3.select inside the frame",
    )
    await shot("page-first")
    pass("the page screen: its leading control appears with the first page and draws it")
    pass("the page screen: a page that asks for chart draws with Chart.js in the frame")
    pass("the page screen: a page that asks for d3 draws with d3.select in the frame")

    // The page's box is the canvas's own data, so the host is what keeps the tick.
    const [kept] = await Promise.all([
      page.waitForResponse(
        (answer) =>
          /\/canvases\/[^/]+\/call$/.test(answer.url()) && answer.request().method() === "POST",
        { timeout: 15_000 },
      ),
      frame().locator("#done").check(),
    ])
    assert.equal(
      (await kept.json()).result?.doc?.done,
      true,
      "the host kept the tick the page wrote",
    )
    pass("the page screen: a box ticked on the page is kept by the host")

    // A page that asks to leave: the app's own `frame-src 'self'` refuses it, and the screen draws
    // the version again rather than leaving the browser's error page in the frame.
    const asked = []
    page.on("request", (request) => {
      if (request.url().startsWith("https://example.com")) asked.push(request.url())
    })
    const before = page.url()
    // A mark in the document that answers: the page drawn again is a new document, so the mark's
    // absence is the proof that the frame really was replaced and the screen really redrew it.
    await frame()
      .locator("body")
      .evaluate((body) => {
        body.dataset.e2eProbe = "1"
      })
    await frame().locator("#leave").click()
    await until(
      async () => (await frame().locator("body").getAttribute("data-e2e-probe")) !== "1",
      15_000,
      "the page to be replaced and drawn again",
    )
    assert.equal(asked.length, 0, "the browser never fetched the outside URL")
    assert.equal(page.url(), before, "the app stayed on the canvas's own address")
    await frame().locator("h1").waitFor({ timeout: 10_000 })
    const drawnFrame = await (await page.locator(FRAME).elementHandle())?.contentFrame()
    assert.equal(drawnFrame?.url(), "about:srcdoc", "the frame is the canvas's own document again")
    await shot("held")
    pass(
      "the page screen: a page that sets location to an outside URL stays put, and the app with it",
    )

    // Edit is the other screen, on its own address: a canvas's chat fills it, and the page it edits
    // is not drawn there at all.
    await toEdit(page)
    await page.waitForURL(new RegExp(`/canvas/${id}/edit$`), { timeout: 20_000 })
    // The chat is a rung above the page rather than the same rung twice: Edit canvas pushes its own
    // entry, so back from the chat is the page and the press after it is the list (ADR 0130, amended).
    assert.equal(
      await page.evaluate(() => window.history.state?.idx ?? 0),
      2,
      "Edit canvas steps onto the chat, leaving the page behind it",
    )
    const field = page.getByLabel("Message", { exact: true })
    await field.waitFor({ timeout: 20_000 })
    assert.equal(await page.locator(FRAME).count(), 0, "the edit screen draws no page")
    await field.fill(EDIT)
    await field.press(SEND_CHORD)
    // The lane draws the build it is in while it works: the host's listing carries the working build,
    // so its request and a row a step are drawn before it publishes, the step at work saying what it
    // is doing. The mock holds its check a beat, which is this window.
    const working = page.locator("[data-canvas-build]").filter({ hasText: EDIT })
    await working.locator("[data-build-step][data-working]").waitFor({ timeout: 30_000 })
    assert.match(
      (await working.locator("[data-build-step][data-working]").innerText()).trim(),
      /^(Planning|Building|Checking|Publishing)\b/,
      "the step at work says what the build is doing",
    )
    await shot("edit-building")
    pass("the edit screen: the working build is a row a step, the one at work saying what it does")
    // The lane is builds, not the transcript (G9, G10): the request it took is the row's line, and
    // once it publishes the card says Published — no version number stands in the head or the lane
    // (ADR 0232).
    const builds = page.locator("[data-canvas-builds]")
    await builds.waitFor({ timeout: 20_000 })
    await builds.getByText(EDIT, { exact: true }).waitFor({ timeout: 20_000 })
    assert.equal(
      (await page.locator("[data-canvas-builds] [data-build-details]").count()) > 0,
      true,
      "each build offers ready",
    )
    // Once it publishes, the build folds its steps into one card saying it published.
    const readyLine = builds
      .locator("[data-canvas-build]")
      .filter({ hasText: EDIT })
      .locator("[data-build-details]")
      .first()
    await readyLine.waitFor({ timeout: 40_000 })
    await until(
      async () => (await readyLine.locator("[data-build-state]").innerText()).trim() === "Published",
      40_000,
      "the build's card to say it published",
    )
    assert.equal(
      await page
        .locator("[data-build-details]")
        .first()
        .evaluate((one) => one.tagName),
      "BUTTON",
      "and the whole row is the press, not a word inside it",
    )
    const build = builds.locator("[data-canvas-build]").filter({ hasText: EDIT })
    assert.equal(
      await builds.getByText(checkReport(2)).count(),
      0,
      "the build's checking turn is not drawn in the lane",
    )
    pass("the edit screen: the lane draws the build's request and says it published")

    // No version is named anywhere a reader reads the canvas: not in the lane, and not in the head
    // (ADR 0232).
    const wording = await page.evaluate(() => ({
      lane: document.querySelector("[data-canvas-builds]")?.textContent ?? "",
      head: document.querySelector('[data-slot="header-line"]')?.textContent ?? "",
    }))
    assert.equal(
      /\bv\d+\b|version/i.test(wording.lane + " " + wording.head),
      false,
      `no version text in the lane or the head (${JSON.stringify(wording)})`,
    )
    assert.equal(
      await page.getByRole("button", { name: "Undo", exact: true }).count(),
      0,
      "and no Undo stands on either of the canvas's screens",
    )

    assert.equal(
      await build
        .locator("[data-build-card] [data-build-step], [data-build-card] [data-build-count]")
        .count(),
      0,
      "the build's card holds the finished build alone",
    )
    await build.locator("[data-build-steps-toggle]").click()
    await build.locator("[data-build-step]").first().waitFor({ timeout: 20_000 })
    await build.locator("[data-build-step]").last().click()
    // The run opens in the pop-up a subagent's row opens: the standard bottom sheet on a phone,
    // which rests at the foot of the screen and is dragged by its handle.
    const stepSheet = page.locator('[data-popup-form="sheet"]')
    await stepSheet.waitFor({ timeout: 20_000 })
    await resting(stepSheet)
    // The mock runs every build in one session, so the run holds each version's report. What the
    // report's card says, and that it is never a bubble, are test-canvas-build-steps.tsx's; the sweep
    // holds only that the mock's real check lands in the run the step opened.
    await stepSheet.locator("[data-check-report]").last().waitFor({ timeout: 20_000 })
    assert.equal(
      (await stepSheet.locator('[data-slot="sheet-title"]').innerText()).trim(),
      "Build",
      "the sheet is titled by the build whose row was pressed",
    )
    assert.equal(
      (await stepSheet.locator('[data-slot="sheet-description"]').innerText()).trim(),
      EDIT,
      "and describes the build by its first request",
    )
    // The run is marked where each visit began: a phase's divider stands over the turn that came
    // after it, so the work a phase did is read inside the run it was spent on.
    assert.ok(
      (await stepSheet.locator("[data-build-mark]").count()) > 0,
      "the run is marked where each visit began",
    )
    assert.match(
      (await stepSheet.locator("[data-build-mark]").first().innerText()).trim(),
      /^Planning\b/,
      "and its first mark is the planning visit the build began with",
    )
    // One scroller, not two: the pop-up's box holds the thread, and the thread's own viewport is
    // what moves, so a long step never scrolls its header away inside a second scroller.
    const stepBox = await page.evaluate(() => {
      const popup = document.querySelector('[data-popup-form="sheet"]')
      const box = popup?.querySelector('[data-slot="build-transcript"]')
      const handle = popup?.querySelector('[aria-label="Close"]')
      const viewport = popup?.querySelector('[data-slot="message-scroller-viewport"]')
      if (!popup || !box || !handle) return null
      const sheet = popup.getBoundingClientRect()
      const grip = handle.getBoundingClientRect()
      return {
        top: Math.round(sheet.top),
        bottom: Math.round(sheet.bottom),
        grip: Math.round(grip.top),
        box: box.scrollHeight - box.clientHeight,
        thread: Boolean(viewport),
        viewport: viewport ? Math.round(viewport.clientHeight) : 0,
        screen: window.innerHeight,
      }
    })
    console.log(
      `step sheet 390 — sheet ${stepBox?.top}→${stepBox?.bottom} of ${stepBox?.screen}, ` +
        `handle at ${stepBox?.grip}, pop-up box scrolled ${stepBox?.box}px, ` +
        `thread viewport ${stepBox?.viewport}px`,
    )
    assert.ok(stepBox, "the step's pop-up draws its box, its handle and the thread's viewport")
    assert.ok(
      Math.abs(stepBox.bottom - stepBox.screen) <= 1,
      `the sheet rests at the foot of the screen (bottom ${stepBox.bottom} of ${stepBox.screen})`,
    )
    assert.ok(stepBox.top > 0, `and rises from it (top ${stepBox.top})`)
    assert.ok(
      stepBox.grip - stepBox.top < 64,
      `the handle stands at the sheet's head (handle ${stepBox.grip}, sheet top ${stepBox.top})`,
    )
    assert.equal(
      stepBox.box,
      0,
      `the pop-up's own box never scrolls a second time (${stepBox.box}px past it)`,
    )
    assert.ok(
      stepBox.thread && stepBox.viewport > 0,
      `the thread's own viewport is the bounded scroller inside it (${stepBox.viewport}px)`,
    )
    await shot("step-sheet")
    pass("the edit screen: a checking marker opens a sheet holding that step's turn, and no other")
    await page.keyboard.press("Escape")
    await stepSheet.waitFor({ state: "detached", timeout: 10_000 })
    await shot("edited")
    pass("the edit screen: an edit sent from its chat lands as the next page")

    await pageLead().click()
    await page.waitForURL(new RegExp(`/canvas/${id}$`), { timeout: 20_000 })
    await frame()
      .getByText("Version 2 of this canvas", { exact: false })
      .waitFor({ timeout: 20_000 })
    assert.equal(
      await frame().getByText(EDIT, { exact: true }).isVisible(),
      true,
      "the page drawn holds the words the edit was asked with",
    )
    await until(
      () => frame().locator("#done").isChecked(),
      10_000,
      "the edit to keep the box ticked",
    )
    await shot("edited-page")
    pass("the page screen: the new page draws with the box still ticked")

    // A gap only a browser can measure: the sheet's heading starts 16px below its drag handle.
    await page.locator("[data-canvas-options-open]").click()
    // Named, not any sheet's title: the options open the mark picker as a sheet of its own, and a
    // screen with two sheets has two titles.
    const optionsTitle = page.getByRole("heading", { name: "Options", exact: true })
    await optionsTitle.waitFor({ timeout: 10_000 })
    await settled(page)
    const gap = await page.evaluate(() => {
      const popup = document.querySelector('[data-popup-form="sheet"]')
      const handle = popup?.querySelector('[aria-label="Close"]')
      const heading = document.querySelector('[data-slot="sheet-title"]')
      const bottom = handle?.getBoundingClientRect().bottom ?? null
      const top = heading?.getBoundingClientRect().top ?? null
      return {
        handle: bottom === null ? null : Math.round(bottom),
        heading: top === null ? null : Math.round(top),
        gap: bottom === null || top === null ? null : Math.round(top - bottom),
      }
    })
    console.log(
      `options sheet 390 — handle bottom ${gap.handle}, heading top ${gap.heading} ` +
        `(gap ${gap.gap}px)`,
    )
    assert.equal(
      gap.gap,
      16,
      `the sheet's heading clears the drag handle by 16px, not ${gap.gap} ` +
        `(handle bottom ${gap.handle}, heading top ${gap.heading})`,
    )
    await shot("options-sheet")
    // The face a pinned canvas's row draws (#1065, #1074): the box at the head of the options' Name
    // block opens the picker as a sheet on this phone, its search narrows lucide's own set, and what
    // is picked is the record's — an icon, then the app's own frame mark again. The other tab is the
    // thumbnail, which is one inline image on the same record.
    const grid = () =>
      page.locator('[data-slot="canvas-mark-picker"] [data-canvas-mark-grid="icons"]')
    await page.locator("[data-canvas-mark-open]").click()
    // The icons are one chunk fetched the first time something draws one, so the grid is waited for
    // rather than asserted at once.
    await grid().waitFor({ timeout: 40_000 })
    await page.getByRole("searchbox", { name: "Search icons" }).fill("heart")
    await page.getByRole("button", { name: "Heart", exact: true }).waitFor({ timeout: 10_000 })
    // Eight to a row, measured rather than read off a class: a wrapped cell is still a cell, and only
    // a box says which row it landed in.
    const gridBoxes = await page.evaluate(() => {
      const ys = [...document.querySelectorAll('[data-canvas-mark-grid="icons"] button')].map(
        (cell) => Math.round(cell.getBoundingClientRect().y),
      )
      return { inRow: ys.filter((y) => y === ys[0]).length, total: ys.length }
    })
    console.log(`mark picker 390 — ${gridBoxes.inRow} to the row of ${gridBoxes.total}`)
    assert.equal(gridBoxes.inRow, 8, `the picker draws eight icons to a row (${gridBoxes.inRow})`)
    assert.equal(
      await page.locator('[data-popup-form="sheet"] [data-slot="canvas-mark-picker"]').count(),
      1,
      "a phone draws the picker as a sheet",
    )
    // The grid is the thing that scrolls: the way back to the app's own mark is pinned under it, so
    // clearing a mark is never a scroll past every icon to find.
    const pinnedClear = await page.evaluate(() => {
      const picker = document
        .querySelector('[data-slot="canvas-mark-picker"]')
        ?.closest("[data-popup-form]")
      const clear = document.querySelector("[data-canvas-mark-unset]")
      if (!picker || !clear) return null
      const box = picker.getBoundingClientRect()
      const row = clear.getBoundingClientRect()
      return {
        popup: Math.round(box.bottom),
        row: Math.round(row.bottom),
        top: Math.round(row.top),
        popupTop: Math.round(box.top),
      }
    })
    assert.ok(
      pinnedClear &&
        pinnedClear.row <= pinnedClear.popup &&
        pinnedClear.top >= pinnedClear.popupTop,
      `the clear row is inside the picker without scrolling (row ${JSON.stringify(pinnedClear)})`,
    )
    await shot("mark-picker")
    await page.getByRole("button", { name: "Heart", exact: true }).click()
    await page.locator("[data-canvas-mark-open] svg.lucide-heart").waitFor({ timeout: 20_000 })
    await shot("mark-icon")
    pass(
      "the options: the picker searches lucide's icons eight to a row, and the icon picked is the mark",
    )

    // Two ways and no third: the icon just picked, and the thumbnail beside it.
    await page.locator("[data-canvas-mark-open]").click()
    await grid().waitFor({ timeout: 20_000 })
    assert.deepEqual(
      await page.getByRole("tab").allTextContents(),
      ["Icon", "Thumbnail"],
      "the card offers an icon and a thumbnail, and nothing else",
    )
    pass("the options: the picker offers an icon and a thumbnail, and no third way")

    // And the way back to the app's own frame mark, which is what clears the record's — the picker
    // just opened stands on the icons, so its clear row is under them already.
    await page.getByRole("button", { name: "Remove Icon" }).click()
    await page.locator("[data-canvas-mark-open] svg.lucide-frame").waitFor({ timeout: 20_000 })
    await page
      .locator('[data-slot="canvas-mark-picker"]')
      .waitFor({ state: "detached", timeout: 10_000 })
    pass("the options: the one button under the grid clears the mark back to the app's frame")
    // Shut again, so the legs after this one read the page and not a sheet laid over it.
    await page.keyboard.press("Escape")
    await optionsTitle.waitFor({ state: "detached", timeout: 10_000 })
    pass("the page screen: the options sheet's heading starts 16px below its drag handle")

    // A press on the words of the line rather than on a box a component test painted: hit-testing
    // lands on the block that answers it, which only a browser can prove.
    await page.locator('[data-slot="header-line"] span').first().click()
    await optionsTitle.waitFor({ timeout: 10_000 })
    await page.keyboard.press("Escape")
    await optionsTitle.waitFor({ state: "detached", timeout: 10_000 })
    pass("the page screen: a press on the line under the title opens the options")

    // Pointing is the phone's round trip: the edit screen draws no page, so its Point row sends the
    // reader to the page with pointing armed, and the tap that answers happens inside the sandboxed
    // document — the outline under the finger and the element's words are the page's own script
    // talking to the app through the bridge, which no DOM without a frame can produce.
    await toEdit(page)
    await page.waitForURL(new RegExp(`/canvas/${id}/edit$`), { timeout: 20_000 })
    await page.getByRole("button", { name: "Add context" }).click()
    await page.getByRole("button", { name: "Point at the page", exact: true }).click()
    await page.waitForURL(new RegExp(`/canvas/${id}\\?point=1$`), { timeout: 20_000 })
    await page.getByText("Tap an element on the page", { exact: true }).waitFor({ timeout: 20_000 })
    await shot("point-armed")
    pass("the edit screen: Point at the page sends the reader to the page, armed")

    // The page's own half: a pointer over an element outlines it, and a tap answers that element.
    const headed = frame().locator("h1")
    await headed.hover()
    await until(
      async () => (await headed.getAttribute("data-gots-point")) === "",
      10_000,
      "the page to outline the element under the pointer",
    )
    await headed.click()
    await page.waitForURL(new RegExp(`/canvas/${id}/edit$`), { timeout: 20_000 })
    const chip = page.locator("[data-draft-point]")
    await chip.waitFor({ timeout: 20_000 })
    assert.equal(
      (await chip.innerText()).trim(),
      "Deck checklist",
      "the chip is the tapped element's own words",
    )
    await shot("point-chip")
    pass("the page screen: a tap on the page's h1 comes back as the chat's chip")

    await page.getByRole("button", { name: "Remove the point on Deck checklist" }).click()
    await chip.waitFor({ state: "detached", timeout: 10_000 })
    pass("the edit screen: the chip's cross takes the point off the field")

    // What a visit fetches is the page's own ask, and nothing else: the two canvases seeded here
    // differ in nothing but the libraries their head names. The frame has been up since Preview
    // first drew, so this window holds the visits and not the app's boot, and what is counted is
    // the requests themselves — a library's source is one request of its own, `?raw` and `.js`,
    // which only the canvas's sources are (the base stylesheet is `.css`, the demos' article `.md`).
    const chunks = []
    page.on("request", (request) => {
      const { pathname } = new URL(request.url())
      if (request.url().endsWith("?raw") && pathname.endsWith(".js")) {
        chunks.push(pathname.split("/").pop())
      }
    })
    const visit = async (fixture) => {
      const { id: seeded } = await mockJson("/__mock/canvas", { fixture })
      const from = chunks.length
      await page.goto(`${app}/canvas/${seeded}`)
      const drawn = frame().locator("#drawn")
      // The frame is drawn only once the sources its page asked for are in hand, so a frame that
      // is up is a fetch that is over: nothing arrives after this to be counted.
      await drawn.waitFor({ timeout: 20_000 })
      return { id: seeded, fetched: chunks.slice(from), drew: await drawn.innerText() }
    }

    const quiet = await visit("plain")
    assert.deepEqual(
      quiet.fetched,
      [],
      `a page that asks for no library fetches none of one, fetched ${quiet.fetched.join(", ")}`,
    )
    assert.equal(quiet.drew, "nothing", "and the page drew, from the platform alone")
    await shot("no-libraries")
    pass("the page screen: a canvas that asks for no library fetches none of one")

    const many = await visit("many")
    assert.deepEqual(
      [...many.fetched].sort(),
      ["chart.umd.min.js", "d3.min.js", "dayjs.min.js"],
      `a page that asks for three libraries fetches each of those chunks once, fetched ` +
        `${many.fetched.join(", ") || "none"}`,
    )
    assert.equal(many.drew, "chart d3 date", "and the page drew with all three inside the frame")
    await shot("three-libraries")
    pass("the page screen: a canvas that asks for three libraries fetches each chunk once")

    // How tight the head is under its title, which only a browser can measure: the line's own top
    // against the words' bottom, in this head and in the code session's — the same row, read from the
    // left as every screen reads it.
    const headGap = () =>
      page.evaluate(() => {
        const title = document.querySelector('[data-slot="header-title"]')
        const line = document.querySelector('[data-slot="header-line"]')
        if (!title || !line) return null
        // The words' own box, which is the deepest box the title draws: a title that is a control
        // wraps them in one, and it is that box — not the title's — that ends where they end.
        let words = title
        while (words.firstElementChild) words = words.firstElementChild
        const round = (size) => Math.round(size * 10) / 10
        return {
          under: round(line.getBoundingClientRect().top - words.getBoundingClientRect().bottom),
          words: round(words.getBoundingClientRect().height),
          box: round(title.getBoundingClientRect().height),
          // The step the title is drawn at, which a canvas's page takes from the bar's floating form
          // and not from the list the reader came in by (ADR 0230).
          step: round(parseFloat(getComputedStyle(title).fontSize)),
        }
      })
    await settled(page)
    const canvasHead = await headGap()
    // A chat in a project draws the code session's head: a seeded one is read as unread rather than
    // unstarted, so its title and the repositories it names are drawn with no turn behind them. A
    // session names its repositories and nothing else on that line (ADR 0196), so the one it works in
    // is seeded with it — without one there is no line to compare against.
    await seed([
      {
        id: "gap-session",
        title: "A session in a project",
        projectId: "p_1a2b3c4d",
        worktree: {
          branch: "hermes/gap-session",
          instructions: "",
          repos: [{ name: "mock-user/gots", branch: "hermes/gap-session" }],
        },
      },
    ])
    await page.goto(`${app}/c/gap-session`)
    await until(
      async () =>
        Boolean(
          (
            await page
              .locator('[data-slot="header-title"]')
              .innerText()
              .catch(() => "")
          ).trim(),
        ) && Boolean(await page.locator('[data-slot="header-line"]').count()),
      20_000,
      "the session's head to draw its title and line",
    )
    const sessionHead = await headGap()
    console.log(
      `head 390 — canvas: title box ${canvasHead.box}px over words ${canvasHead.words}px, ` +
        `line ${canvasHead.under}px under them; code session: title box ${sessionHead.box}px ` +
        `over words ${sessionHead.words}px, line ${sessionHead.under}px under them`,
    )
    assert.ok(
      await page.locator("[data-code-session]").count(),
      "the head compared against is a code session's",
    )
    assert.ok(
      canvasHead.under <= 0.5,
      `the canvas's line begins under its title's words (${canvasHead.under}px of air)`,
    )
    assert.ok(
      Math.abs(canvasHead.under - sessionHead.under) <= 0.5,
      `and sits as tight as the code session's does (${sessionHead.under}px of air)`,
    )
    assert.ok(
      Math.abs(canvasHead.words - sessionHead.words) <= 0.5,
      "the title's box is its words' height in both heads",
    )
    assert.equal(
      canvasHead.step,
      sessionHead.step,
      `a canvas's page stands its title at the floating step, as a session's bar does ` +
        `(${canvasHead.step}px against ${sessionHead.step}px)`,
    )
    await shot("head-gap")
    pass("the page screen: the title and its line sit as tight as a code session's head")

    // Which control leads the head, and no DOM without layout can say which one a screen drew. A phone
    // draws the page a rung below the list, so its head leads back there even where the address was
    // the app's own entry — and the app's press at that entry returns Home, which stands behind every
    // screen, the presses at the tree arming the exit and then leaving (ADR 0260).
    await page.goto(`${app}/canvas/${many.id}`)
    await page.locator(FRAME).waitFor({ timeout: 20_000 })
    await settled(page)
    const entryHead = await page.evaluate(() => ({
      drawer: Boolean(document.querySelector('header [aria-label="Open conversations"]')),
      back:
        document.querySelector('header [aria-label="Back to Canvas"]')?.getAttribute("aria-label") ??
        null,
      idx: window.history.state?.idx ?? 0,
    }))
    assert.deepEqual(
      entryHead,
      { drawer: false, back: "Back to Canvas", idx: 0 },
      "a phone's page leads back to the list, with nothing behind it",
    )
    await shot("head-entry")
    const entryPress = await page.evaluate(async () => {
      const { answerBackPress } = await import("/src/lib/native.ts")
      return answerBackPress()
    })
    assert.equal(entryPress, "home", "a back press at the entry returns Home rather than leaving")
    await page.waitForURL((url) => url.pathname === "/", { timeout: 10_000 })
    const homePresses = await page.evaluate(async () => {
      const { answerBackPress } = await import("/src/lib/native.ts")
      return [answerBackPress(), answerBackPress()]
    })
    assert.deepEqual(
      homePresses,
      ["armed", "leave"],
      "and the presses at Home arm the app's exit and leave",
    )
    pass("the page screen: a phone's page leads to the list, and back returns Home")

    // A canvas opened from its home-screen shortcut stands as an app of its own (ADR 0233, amended
    // 2026-12-09): no head over the page, nothing of the app's drawn round it, the page to the
    // screen's own edges — a box only a browser can measure — and its first press arming the exit
    // with no menu opened, the press after it leaving.
    await page.goto(`${app}/canvas/${many.id}?standalone=1`)
    await page.locator(FRAME).waitFor({ timeout: 20_000 })
    await settled(page)
    const alone = await page.evaluate(() => {
      const box = document.querySelector("iframe[data-canvas-frame]")?.getBoundingClientRect()
      return {
        head: Boolean(document.querySelector("header")),
        drawer: Boolean(document.querySelector('button[aria-label="Open conversations"]')),
        box: box ? [box.x, box.y, box.width, box.height].map((n) => Math.round(n)) : null,
        screen: [window.innerWidth, window.innerHeight],
      }
    })
    assert.equal(alone.head, false, "no head stands over the page")
    assert.equal(alone.drawer, false, "and no drawer's door")
    assert.deepEqual(
      alone.box,
      [0, 0, alone.screen[0], alone.screen[1]],
      "the page is the whole screen, with no border, corner or inset of the app's",
    )
    await shot("standalone")
    const alonePresses = await page.evaluate(async () => {
      const { answerBackPress } = await import("/src/lib/native.ts")
      return [answerBackPress(), answerBackPress()]
    })
    assert.deepEqual(
      alonePresses,
      ["screen", "leave"],
      "the first press is the page's own, and the one after it leaves",
    )
    pass("a canvas's own app is the page alone, edge to edge, and its press arms then leaves")

    // The same page at a display's width: the list's lane, the chat's lane and the app's own docked
    // sidebar are all absent, and the page is still the whole screen — the boxes are the browser's,
    // which no class name can say (ADR 0233, amended 2026-12-09).
    await page.setViewportSize({ width: 1440, height: 900 })
    await settled(page)
    const wide = await page.evaluate(() => {
      const box = document.querySelector("iframe[data-canvas-frame]")?.getBoundingClientRect()
      return {
        asides: document.querySelectorAll("aside").length,
        lane: Boolean(document.querySelector('[data-slot="list-lane"]')),
        chat: Boolean(document.querySelector("[data-canvas-chat]")),
        box: box ? [box.x, box.y, box.width, box.height].map((n) => Math.round(n)) : null,
        screen: [window.innerWidth, window.innerHeight],
      }
    })
    assert.deepEqual(
      wide,
      { asides: 0, lane: false, chat: false, box: [0, 0, 1440, 900], screen: [1440, 900] },
      "at a display's width no list, chat or app sidebar stands beside it, and the page is still whole",
    )
    await shot("standalone-wide")
    await page.setViewportSize({ width: 390, height: 844 })
    await settled(page)

    // The list opens a canvas as its child, so the head leads back to it, named for the screen it
    // goes to, with no drawer drawn beside it — and the press steps there.
    await page.goto(`${app}/canvas`)
    // The list opens a canvas as its child, so the head leads back to it, named for the screen it
    // goes to, with no drawer drawn beside it — and the press steps there. The rows are the app's
    // own list anatomy, flat and in name order (ADR 0234).
    await page.locator("[data-canvas-rows] a").first().waitFor({ timeout: 20_000 })
    assert.ok(
      (await page.locator("[data-canvas-rows] a").count()) > 0,
      "the list draws its canvases as rows",
    )
    await shot("list-rows")
    // The same screen in the dark: the list draws the app's tokens, and a row that forgets one shows
    // here rather than on a reader's phone at night.
    await page.emulateMedia({ colorScheme: "dark" })
    await settled(page)
    await shot("list-rows-dark")
    await page.emulateMedia({ colorScheme: "light" })
    await settled(page)
    await page.locator("[data-canvas-rows] a").first().click()
    await page.waitForURL(new RegExp(`/canvas/c_[^/]+$`), { timeout: 20_000 })
    await page.locator(FRAME).waitFor({ timeout: 20_000 })
    await settled(page)
    const pushedHead = await page.evaluate(() => ({
      back:
        document.querySelector('header [aria-label="Back to Canvas"]')?.getAttribute("aria-label") ??
        null,
      drawer: Boolean(document.querySelector('header [aria-label="Open conversations"]')),
    }))
    assert.deepEqual(
      pushedHead,
      { back: "Back to Canvas", drawer: false },
      "a canvas the list opened leads back to the list, and draws no drawer beside it",
    )
    await shot("head-pushed")

    // The chat wears the same head, and its one control leads onto the page (ADR 0130, amended): the
    // press steps onto the page the reader came from, and back from that page is the list.
    await toEdit(page)
    await page.waitForURL(new RegExp(`/canvas/c_[^/]+/edit$`), { timeout: 20_000 })
    await settled(page)
    const chatHead = await page.evaluate(() => ({
      lead:
        document.querySelector('header [aria-label="Back to the page"]')?.getAttribute("aria-label") ??
        null,
      corner: Boolean(document.querySelector("[data-canvas-flip]")),
      drawer: Boolean(document.querySelector('header [aria-label="Open conversations"]')),
    }))
    assert.deepEqual(
      chatHead,
      { lead: "Back to the page", corner: false, drawer: false },
      "the chat leads with the page, and wears no corner of its own",
    )
    await shot("head-chat")
    await page.getByRole("button", { name: "Back to the page" }).click()
    await page.waitForURL(new RegExp(`/canvas/c_[^/]+$`), { timeout: 20_000 })
    await page.locator(FRAME).waitFor({ timeout: 20_000 })
    await page.goBack()
    await page.waitForURL(`${app}/canvas`, { timeout: 20_000 })
    pass("both screens: the chat leads onto the page, and back from it is the list")
  },
  { viewport: { width: 390, height: 844 }, touch: true },
)

const at = (box) => (box ? `${box.x},${box.y} ${box.width}×${box.height}` : "none")

await flow(
  "canvas-wide",
  async ({ page, shot }) => {
    await page.goto(`${app}/canvas`)
    // The foot's New opens the screen that makes one, wherever the list stands (ADR 0234).
    await page.locator("[data-new-menu]").click()
    await page.getByLabel("Message", { exact: true }).fill(PROMPT)
    // The page that isn't there yet is the pane's own empty state, and it is on screen for one gap
    // between the start and the first version. The watch is in place before the send, so it takes
    // that state at first sight — its words and where its two parts sit — rather than reading the
    // screen again after the page has landed.
    await page.evaluate(() => {
      window.__emptySeen = null
      const box = (node) => {
        if (!node) return null
        const { x, y, width, bottom } = node.getBoundingClientRect()
        return {
          x: Math.round(x),
          y: Math.round(y),
          width: Math.round(width),
          bottom: Math.round(bottom),
          middle: Math.round(x + width / 2),
        }
      }
      const look = () => {
        const block = document.querySelector("[data-slot=canvas-empty]")
        const line = block?.querySelector("p")
        if (!block || !line?.textContent) return
        window.__emptySeen = {
          words: line.textContent,
          icon: box(block.querySelector("svg")),
          line: box(line),
          pane: box(document.querySelector("[data-canvas-page]")),
          beside: block.parentElement?.children.length ?? 0,
          root: parseFloat(getComputedStyle(document.documentElement).fontSize),
        }
        watch.disconnect()
      }
      const watch = new MutationObserver(look)
      watch.observe(document.body, { childList: true, subtree: true })
      look()
    })
    await page.getByLabel("Message", { exact: true }).press(SEND_CHORD)
    // A wide screen has room for both panes, so a start lands on the canvas's own address and nothing
    // forwards it to the chat's: the lane is already drawn there.
    await page.waitForURL(/\/canvas\/c_[^/]+$/, { timeout: 20_000 })
    const empty = await (
      await page.waitForFunction(() => window.__emptySeen, null, { timeout: 20_000 })
    ).jsonValue()
    console.log(
      `wide 1600 — empty page: icon ${empty.icon?.width}px at ${empty.icon?.middle}, ` +
        `line at ${empty.line?.y} in the pane ${empty.pane?.x}+${empty.pane?.width}`,
    )
    assert.equal(empty.words, "Canvas is building…", "an empty page says the canvas is building")
    assert.equal(empty.icon?.width, 4 * empty.root, "under the Canvas icon, at size-16 in rems")
    assert.equal(empty.beside, 1, "and the pane draws nothing beside it")
    assert.ok(
      empty.icon && empty.line && empty.icon.bottom <= empty.line.y,
      "the icon over the line",
    )
    const paneMiddle = empty.pane ? empty.pane.x + empty.pane.width / 2 : null
    assert.ok(
      empty.icon && paneMiddle !== null && Math.abs(empty.icon.middle - paneMiddle) <= 2,
      `both centred in the pane (icon ${empty.icon?.middle} of ${paneMiddle})`,
    )
    await shot("wide-building")
    pass(
      "a wide screen: a canvas with no page says so over its Canvas icon, until the first page lands",
    )

    await page.locator(FRAME).waitFor({ timeout: 40_000 })
    await settled(page)
    // One read of the screen, so no two boxes are measured a reflow apart.
    const measured = await page.evaluate((selector) => {
      const box = (node) => {
        if (!node) return null
        const { x, y, width, height, right, bottom } = node.getBoundingClientRect()
        return {
          x: Math.round(x),
          y: Math.round(y),
          width: Math.round(width),
          height: Math.round(height),
          right: Math.round(right),
          bottom: Math.round(bottom),
        }
      }
      const list = document.querySelector('[data-slot="list-lane"]')
      const page = document.querySelector("[data-canvas-page]")
      const chat = document.querySelector("[data-canvas-chat]")
      const frame = document.querySelector(selector)
      // The list keeps its own bar; what the item pane must wear is one head and no more.
      const item = document.querySelector('[data-slot="item-lane"]')
      const heads = [...(item?.querySelectorAll("header") ?? [])]
      const head = heads[0] ?? null
      const control = document.querySelector("[data-canvas-options-open]")
      const middle = document.querySelector('[data-slot="header-middle"]')
      return {
        list: box(list),
        page: box(page),
        chat: box(chat),
        head: box(head),
        heads: heads.length,
        control: box(control),
        middle: box(middle),
        // The item lane's own: the list beside it trails actions of its own.
        actions: box(document.querySelector('[data-slot="item-lane"] [data-slot="header-actions"]')),
        frame: box(frame),
        pageHoldsHead: Boolean(page && head && page.contains(head)),
        chatHoldsHead: Boolean(chat && head && chat.contains(head)),
        listHoldsHead: Boolean(list && head && list.contains(head)),
        pageHoldsFrame: Boolean(page && frame && page.contains(frame)),
      }
    }, FRAME)
    console.log(
      `wide 1600 — list ${at(measured.list)}, page ${at(measured.page)}, ` +
        `chat ${at(measured.chat)}, head ${at(measured.head)}, frame ${at(measured.frame)}, ` +
        `title ${at(measured.control)} of the middle slot ${at(measured.middle)}`,
    )

    // Relationships rather than x values, so a wider screen moves all three and neither claim breaks.
    assert.ok(
      measured.list && measured.page && measured.chat,
      "the wide screen draws the list, the page and the chat",
    )
    assert.ok(
      measured.list.x < measured.page.x && measured.page.x < measured.chat.x,
      `in the order list, page, chat (${measured.list?.x}, ${measured.page?.x}, ${measured.chat?.x})`,
    )
    assert.ok(
      Math.abs(measured.list.width - 412) <= 1,
      `the list is the house's 412px lane (${measured.list.width})`,
    )
    assert.ok(
      Math.abs(measured.chat.width - 412) <= 1,
      `and so is the chat's (${measured.chat.width})`,
    )
    assert.ok(
      measured.page.width >= 400,
      `the page keeps at least 400px of what is left (${measured.page.width})`,
    )
    assert.equal(measured.heads, 1, "the item pane wears one head, and only one")
    assert.equal(measured.pageHoldsHead, false, "the page carries no header of its own")
    assert.equal(measured.chatHoldsHead, false, "nor does the chat")
    assert.equal(measured.listHoldsHead, false, "and the head is never drawn over the list")
    assert.ok(
      Math.abs(measured.head.x - measured.page.x) <= 1,
      `the head spans the item pane from the page's edge (head ${measured.head.x}, page ${measured.page.x})`,
    )
    assert.ok(
      Math.abs(measured.head.right - measured.chat.right) <= 1,
      `to the chat's (head right ${measured.head.right}, chat right ${measured.chat.right})`,
    )
    assert.ok(
      measured.head.bottom <= measured.page.y + 1,
      "and it stands above both, in one row of its own",
    )
    // The bar's content stands on the pane's edges, not in a thread's centred column: the title
    // begins on the page's own gutter and the marks end on the chat's, so the head reads as the
    // item's bar rather than a 672px column floating in the middle of two panes (ADR 0166, 0130).
    const edges = {
      title: measured.control.x - measured.page.x,
      marks: measured.head.right - measured.actions.right,
    }
    console.log(
      `wide 1600 — head content: title ${edges.title}px in from the page's edge, ` +
        `marks ${edges.marks}px in from the chat's`,
    )
    assert.ok(
      edges.title <= 24,
      `the title begins on the pane's gutter, not a centred column (${edges.title}px in)`,
    )
    assert.ok(
      edges.marks <= 24,
      `and the marks end on the chat's edge (${edges.marks}px in)`,
    )
    assert.ok(measured.pageHoldsFrame, "the frame is the page's")
    // The title's control fills the header's middle slot, so a press anywhere on the title line lands.
    assert.ok(
      measured.control && measured.middle,
      `the wide screen draws the header's title control (control ${at(measured.control)}, middle ${at(measured.middle)})`,
    )
    assert.ok(
      measured.control.width >= measured.middle.width * 0.8,
      `the title control fills the middle slot it is drawn in (control ${measured.control.width}, ` +
        `middle ${measured.middle.width})`,
    )
    const inset = {
      left: measured.frame.x - measured.page.x,
      right: measured.page.right - measured.frame.right,
    }
    assert.deepEqual(inset, { left: 8, right: 8 }, "the frame keeps its 8px inset on both sides")

    // No version is named anywhere a reader picks or reads the canvas — not on a row, not in the
    // head, not in the lane: the host keeps its versions and the app shows none (ADR 0232).
    const wording = await page.evaluate(() => ({
      rows: [...document.querySelectorAll("[data-canvas-rows] a")]
        .map((one) => one.textContent ?? "")
        .join("\n"),
      head: document.querySelector('[data-slot="header-line"]')?.textContent ?? "",
      lane: document.querySelector("[data-canvas-builds]")?.textContent ?? "",
    }))
    assert.equal(
      /\bv\d+\b|version/i.test(Object.values(wording).join(" ")),
      false,
      `no version text in the list, the head or the lane (${JSON.stringify(wording)})`,
    )
    await shot("wide-three-panes")
    pass(
      "a wide screen: list, page and chat, with one head over the page and the chat it spans",
    )

    // The chat is the third pane and the head is the one control that folds it away: the page keeps the
    // room the lane gives up, the fold is kept on this device, and the same control brings it back.
    await page.getByRole("button", { name: "Hide chat", exact: true }).click()
    await page.locator("[data-canvas-chat]").waitFor({ state: "detached", timeout: 10_000 })
    await settled(page)
    const folded = await page.evaluate((selector) => {
      const { width } = document.querySelector(selector).getBoundingClientRect()
      return Math.round(width)
    }, FRAME)
    assert.ok(
      folded > measured.frame.width,
      `the frame grows into the lane the chat gave up (${folded} > ${measured.frame.width})`,
    )
    assert.ok(
      await page.getByRole("button", { name: "Show chat", exact: true }).isVisible(),
      "and the head offers it back",
    )
    await shot("wide-chat-folded")
    await page.getByRole("button", { name: "Show chat", exact: true }).click()
    await page.locator("[data-canvas-chat]").waitFor({ timeout: 10_000 })
    await settled(page)
    pass("a wide screen: the chat folds away from the head and the page takes its room")

    // The mark the sidebar's row draws (#1065), where a wide screen keeps that row docked: the picker
    // is a floating menu beside the Mark row, and the pin is what puts the marked row in the band.
    await page.locator("[data-canvas-options-open]").click()
    const options = page.locator("[data-canvas-options]")
    await options.waitFor({ timeout: 10_000 })
    await page.locator("[data-canvas-mark-open]").click()
    const menu = page.locator('[data-popup-form="menu"] [data-slot="canvas-mark-picker"]')
    await menu.waitFor({ timeout: 40_000 })
    assert.equal(
      await page.locator('[data-popup-form="sheet"] [data-slot="canvas-mark-picker"]').count(),
      0,
      "a wide screen draws the picker as a menu beside its box, not a sheet",
    )
    await page.getByRole("searchbox", { name: "Search icons" }).fill("star")
    await page.getByRole("button", { name: "Star", exact: true }).click()
    await options.waitFor({ state: "visible", timeout: 10_000 })
    // Pin is the chat head's now (G9), and the wide screen's one head is the page's: the reader
    // narrows to the chat's address to reach it, and the marked row then stands in the docked band.
    await page.keyboard.press("Escape")
    const wide = new URL(page.url()).pathname.split("/")[2]
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`${app}/canvas/${wide}/edit`)
    await page.locator('[aria-label="Canvas options"]').waitFor({ timeout: 20_000 })
    await page.locator('[aria-label="Canvas options"]').click()
    const pin = page.locator('[data-bar-menu-item="pin"]')
    await pin.waitFor({ timeout: 10_000 })
    // Export is the menu's first row, above the marks, where the host saves one (ADR 0234).
    const exportRow = page.locator('[data-bar-menu-item="export"]')
    await exportRow.waitFor({ timeout: 10_000 })
    await shot("menu-export")
    const pinned = page.waitForResponse(
      (answer) =>
        /\/canvases\/[^/]+$/.test(answer.url()) &&
        answer.request().method() === "POST" &&
        (answer.request().postData() ?? "").includes('"pinned":true'),
      { timeout: 20_000 },
    )
    await pin.click()
    await pinned
    await page.setViewportSize({ width: 1600, height: 900 })
    await page.goto(`${app}/canvas/${wide}`)
    await page.locator("a[data-canvas-pinned] svg.lucide-star").waitFor({ timeout: 20_000 })
    await shot("pinned-mark")
    pass(
      "a wide screen: the picker is a menu beside the mark's box, and the pinned row draws its mark",
    )

    // The page's bar is the app's own (`index.css`, ADR 0166), written into the document's head by
    // `canvas-document.ts`: thin, and a grey mixed down from the ink, so the frame's bar is the one the
    // screen around it draws. What the app must not force is the page's own geometry — no `overflow`
    // rule, no `scrollbar-gutter`, no reserved gutter — since that would reflow a page its bot laid out
    // for the width it was given. The bar is drawn; the box the page lays out in is still the browser's.
    const scrolled = await page
      .frameLocator(FRAME)
      .locator("body")
      .evaluate(() => {
        document.body.style.minHeight = "3000px"
        const root = getComputedStyle(document.documentElement)
        return {
          grown: document.documentElement.scrollHeight,
          viewport: window.innerHeight,
          overflowY: root.overflowY,
          gutter: root.scrollbarGutter,
          reserved: window.innerWidth - document.documentElement.clientWidth,
          bar: root.scrollbarWidth,
          colour: root.scrollbarColor,
        }
      })
    console.log(
      `wide 1600 — frame document ${scrolled.grown}px in a ${scrolled.viewport}px viewport: ` +
        `overflow-y ${scrolled.overflowY}, scrollbar-gutter ${scrolled.gutter}, ` +
        `gutter reserved ${scrolled.reserved}px, bar ${scrolled.bar} in ${scrolled.colour}`,
    )
    assert.ok(
      scrolled.grown > scrolled.viewport,
      `the frame's document is grown past its viewport (${scrolled.grown} > ${scrolled.viewport})`,
    )
    assert.equal(
      scrolled.bar,
      "thin",
      `the page's bar is the app's thin one (scrollbar-width ${scrolled.bar})`,
    )
    assert.notEqual(
      scrolled.colour,
      "auto",
      `and wears the app's mixed ink (scrollbar-color ${scrolled.colour})`,
    )
    assert.equal(
      scrolled.overflowY,
      "visible",
      `the app forces no overflow on the page's document (overflow-y ${scrolled.overflowY})`,
    )
    assert.equal(
      scrolled.gutter,
      "auto",
      `and no scrollbar-gutter either (scrollbar-gutter ${scrolled.gutter})`,
    )
    assert.equal(
      scrolled.reserved,
      0,
      `the platform reserves no gutter of its own (${scrolled.reserved}px of ` +
        `${scrolled.viewport}px viewport width)`,
    )
    pass("a wide screen: the page's document draws the app's thin bar and lays out in its own box")
  },
  { viewport: { width: 1600, height: 900 } },
)

await flow(
  "canvas-narrow",
  async ({ page, shot, until }) => {
    // The split width: the list keeps its lane and the item lane holds the page alone — the chat is
    // its own screen there, one press away on the head, and back from it pops to the page.
    await page.goto(`${app}/canvas`)
    // The foot's New opens the screen that makes one, wherever the list stands (ADR 0234).
    await page.locator("[data-new-menu]").click()
    await page.getByLabel("Message", { exact: true }).fill(PROMPT)
    await page.getByLabel("Message", { exact: true }).press(SEND_CHORD)
    // A canvas with no page has none to draw, so the item lane holds its chat until the first version
    // lands — then the chat's lead is the page, and pressing it steps onto the page.
    await page.waitForURL(/\/canvas\/c_[^/]+(\/edit)?$/, { timeout: 20_000 })
    const id = new URL(page.url()).pathname.split("/")[2]
    const lead = page.getByRole("button", { name: "Back to the page" })
    await lead.waitFor({ timeout: 40_000 })
    for (let press = 0; press < 6 && !page.url().endsWith(`/canvas/${id}`); press += 1) {
      await lead.click({ force: true, timeout: 5_000 }).catch(() => {})
      await page.waitForTimeout(400)
    }
    await page.waitForURL(new RegExp(`/canvas/${id}$`), { timeout: 20_000 })
    await page.locator(FRAME).waitFor({ timeout: 40_000 })
    await settled(page)
    const measured = await page.evaluate((selector) => {
      const box = (node) => {
        if (!node) return null
        const { x, y, width, height, right } = node.getBoundingClientRect()
        return {
          x: Math.round(x),
          y: Math.round(y),
          width: Math.round(width),
          height: Math.round(height),
          right: Math.round(right),
        }
      }
      return {
        list: box(document.querySelector('[data-slot="list-lane"]')),
        page: box(document.querySelector("[data-canvas-page]")),
        chat: box(document.querySelector("[data-canvas-chat]")),
        frame: box(document.querySelector(selector)),
      }
    }, FRAME)
    console.log(
      `split 1280 — list ${at(measured.list)}, page ${at(measured.page)}, ` +
        `chat ${at(measured.chat)}, frame ${at(measured.frame)}`,
    )
    assert.ok(measured.list && measured.page, "the split tier draws the list beside the page")
    assert.equal(measured.chat, null, "and no chat: on this width it is a screen of its own")
    assert.ok(
      Math.abs(measured.list.width - 412) <= 1,
      `the list keeps its lane (${measured.list.width})`,
    )
    assert.ok(
      measured.page.x >= measured.list.right - 1,
      "and the page is the item pane to its right",
    )
    assert.ok(
      measured.page.width >= 400,
      `with room to read (${measured.page.width})`,
    )
    await shot("split-two-panes")
    pass("the split width: the list beside the page, and the chat on its own address")

    // Switching canvases in the lane takes the canvas's place: nothing is added to the history, no
    // control back to the list is drawn beside the list, and the back press is the list's own rather
    // than a walk back through every canvas opened before (ADR 0130, amended 2026-12-08).
    const other = await mockJson("/__mock/canvas", { fixture: "plain" })
    const before = await page.evaluate(() => window.history.state?.idx ?? 0)
    const otherRow = page.locator(`[data-canvas-rows] a[href="/canvas/${other.id}"]`)
    await until(async () => (await otherRow.count()) === 1, 20_000, "the other canvas's row")
    await otherRow.click()
    await page.waitForURL(new RegExp(`/canvas/${other.id}$`), { timeout: 20_000 })
    await page.locator(FRAME).waitFor({ timeout: 20_000 })
    await settled(page)
    const lane = await page.evaluate(() => ({
      idx: window.history.state?.idx ?? 0,
      back: Boolean(document.querySelector('header [aria-label="Back to Canvas"]')),
      // The drawer's button is drawn for the phone alone and laid down here: the bar carries it and
      // the width hides it.
      drawer: Boolean(
        document
          .querySelector('header [aria-label="Open conversations"]')
          ?.getClientRects().length,
      ),
    }))
    console.log(
      `split 1280 — after switching canvases: history idx ${before} → ${lane.idx}, ` +
        `back ${lane.back}, drawer ${lane.drawer}`,
    )
    assert.equal(lane.idx, before, "the lane's press replaces the canvas, adding no rung")
    assert.equal(lane.back, false, "and no control back to the list stands beside the list")
    assert.equal(lane.drawer, false, "nor a drawer drawn, the sidebar standing")
    await shot("split-switched")
    pass("the split width: switching canvases replaces the one before it, and nothing leads the head")
    // Back to the canvas this leg opened, so the screens below read the one they mean.
    await page.locator(`[data-canvas-rows] a[href="/canvas/${id}"]`).click()
    await page.waitForURL(new RegExp(`/canvas/${id}$`), { timeout: 20_000 })
    await page.locator(FRAME).waitFor({ timeout: 20_000 })
    await settled(page)

    // The back path: the head's control steps onto the chat in the item pane, and back pops to the
    // page the reader came from — the list never leaves.
    await toEdit(page)
    await page.waitForURL(new RegExp(`/canvas/${id}/edit$`), { timeout: 20_000 })
    await page.getByLabel("Message", { exact: true }).waitFor({ timeout: 20_000 })
    // The two screens swap inside one item pane, and the one left out fades before it goes: measured
    // mid-fade the pane would be holding both.
    await page.locator("[data-canvas-page]").waitFor({ state: "detached", timeout: 10_000 })
    const edit = await page.evaluate(() => ({
      list: Boolean(document.querySelector('[data-slot="list-lane"]')),
      chat: Boolean(document.querySelector("[data-canvas-chat]")),
      page: Boolean(document.querySelector("[data-canvas-page]")),
      // The list keeps its own bar; the item pane wears one head of its own.
      faces: [...document.querySelectorAll('[data-slot="item-lane"] header')].length,
      title: document.querySelector('[data-slot="header-title"]')?.textContent ?? "",
    }))
    assert.deepEqual(
      { list: edit.list, chat: edit.chat, page: edit.page, faces: edit.faces },
      { list: true, chat: true, page: false, faces: 1 },
      "the chat fills the item pane under its own head, with the list still standing",
    )
    await shot("split-edit")
    await page.goBack()
    await page.waitForURL(new RegExp(`/canvas/${id}$`), { timeout: 20_000 })
    await page.locator(FRAME).waitFor({ timeout: 20_000 })
    assert.ok(
      await page.locator('[data-slot="list-lane"]').isVisible(),
      "back from the chat lands on the page, and the list never left",
    )
    pass("the split width: back from the chat pops to the page, and the list stands throughout")

    // The step's transcript is the chat's, so the reader steps onto the chat again to open one.
    await toEdit(page)
    await page.waitForURL(new RegExp(`/canvas/${id}/edit$`), { timeout: 20_000 })

    // From 1024px a pop-up is the side drawer, and a step's transcript takes that same standard form:
    // full height on the right, not a sheet over the pane.
    const narrowBuild = page.locator("[data-canvas-build]").first()
    await narrowBuild.locator("[data-build-steps-toggle]").first().waitFor({ timeout: 40_000 })
    await narrowBuild.locator("[data-build-steps-toggle]").first().click()
    await narrowBuild.locator("[data-build-step]").last().click()
    const narrowStep = page.locator('[data-popup-form="drawer"]')
    await narrowStep.waitFor({ timeout: 20_000 })
    // The drawer slides in from the right; only at rest is its edge the screen's.
    await settled(page)
    await narrowStep.locator('[data-slot="message-scroller-viewport"]').waitFor({ timeout: 20_000 })
    const drawerBox = await page.evaluate(() => {
      const popup = document.querySelector('[data-popup-form="drawer"]')
      const box = popup?.querySelector('[data-slot="build-transcript"]')
      const viewport = popup?.querySelector('[data-slot="message-scroller-viewport"]')
      if (!popup || !box) return null
      const drawn = popup.getBoundingClientRect()
      return {
        top: Math.round(drawn.top),
        right: Math.round(drawn.right),
        height: Math.round(drawn.height),
        width: Math.round(drawn.width),
        box: box.scrollHeight - box.clientHeight,
        viewport: viewport ? Math.round(viewport.clientHeight) : 0,
        screen: { width: window.innerWidth, height: window.innerHeight },
      }
    })
    console.log(
      `step drawer 1280 — ${drawerBox?.width}×${drawerBox?.height} at right ${drawerBox?.right} ` +
        `of ${drawerBox?.screen?.width}, pop-up box scrolled ${drawerBox?.box}px, ` +
        `thread viewport ${drawerBox?.viewport}px`,
    )
    assert.ok(drawerBox, "1024 opens the step in the standard drawer, with the thread's box in it")
    assert.ok(
      Math.abs(drawerBox.right - drawerBox.screen.width) <= 1 &&
        Math.abs(drawerBox.height - drawerBox.screen.height) <= 1,
      `the drawer is the screen's full height on its right (right ${drawerBox.right} of ` +
        `${drawerBox.screen.width}, height ${drawerBox.height} of ${drawerBox.screen.height})`,
    )
    assert.equal(
      drawerBox.box,
      0,
      `the pop-up's own box never scrolls a second time (${drawerBox.box}px past it)`,
    )
    assert.ok(
      drawerBox.viewport > 0,
      `the thread's own viewport is the bounded scroller inside it (${drawerBox.viewport}px)`,
    )
    await shot("step-sheet-1024")
    pass(
      "a narrow screen: a step's transcript opens in the standard drawer, the thread its one scroller",
    )
  },
  { viewport: { width: 1280, height: 900 } },
)
