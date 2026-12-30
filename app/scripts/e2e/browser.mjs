// The bot's browser, reached from its profile, drawn as a browser: a 16:9 page the phone scrolls
// sideways over, a bar holding the address with its refresh inside it, a `…` menu behind it, a FAB
// that hands the browser over, and a dialog for typing into the field a tap landed in.
//
// What the mock answers is a still of a page and the holder it keeps: the page's pixels are the
// browser's own to paint, so a DOM without one proves nothing about the frame, and the control is a
// round trip the screen has to make and read back. Its page has a form in its lower half, which is
// where a tap answers a field the way the pump's own does. The address a row opens is the browser's
// own, with the bot on it — the only way in (ADR 0226).
import { app, assert, flow, mock, pass } from "./lib.mjs"

await flow(
  "browser",
  async ({ page, profileId, shot }) => {
    // The mock keeps the browser between runs, so this one starts with the bot driving it.
    await fetch(`${mock}/api/plugins/gots/browser/control`, {
      method: "POST",
      body: JSON.stringify({ control: "bot" }),
    })
    // Every input the screen posts, in the order it posted them.
    const sent = []
    page.on("request", (request) => {
      if (!request.url().includes("/browser/input")) return
      try {
        sent.push(JSON.parse(request.postData() ?? "{}").action)
      } catch {
        sent.push(null)
      }
    })

    // The bot's profile, on its Browser tab: the sessions, newest first.
    await page.goto(`${app}/settings/bots/${profileId}/browser`)
    await page.waitForSelector("[data-browser-session]", { timeout: 20_000 })
    await shot("tab")

    // A session opens the browser page, for this bot and no other.
    await page.locator("[data-browser-session]").first().click()
    await page.waitForURL(`**/browser?bot=${profileId}`, { timeout: 20_000 })
    await page.waitForSelector("img[src*='/browser/frame']", { timeout: 20_000 })

    // The bar is a browser's: the page's address, with the refresh at the field's end.
    const address = page.getByRole("textbox", { name: "Address" })
    await address.waitFor({ timeout: 20_000 })
    assert.equal(await address.inputValue(), "https://example.com/", "the bar holds the address")
    assert.equal(
      await page.locator('[data-browser-address] button[aria-label="Reload"]').count(),
      1,
      "the refresh stands in the address field",
    )
    await shot("phone")
    pass("a session on the tab opens the browser page, its bar holding the address")

    // The page is the card's width at every size, so the whole page is on screen: 16:9, no scroll.
    const frame = page.locator("[data-browser-frame]")
    const fit = await frame.evaluate((el) => {
      const img = el.querySelector("img")
      const box = el.getBoundingClientRect()
      const drawn = img.getBoundingClientRect()
      return {
        across: Math.round(drawn.width),
        box: Math.round(box.width - 2),
        past: el.scrollWidth - el.clientWidth,
        ratio: drawn.width / drawn.height,
      }
    })
    assert.ok(
      Math.abs(fit.across - fit.box) <= 2,
      `the page is the card's width (${fit.across} across a ${fit.box} box)`,
    )
    assert.equal(fit.past, 0, "a page at fit has nothing to scroll")
    assert.ok(Math.abs(fit.ratio - 16 / 9) < 0.02, `the page is 16:9, not ${fit.ratio}`)
    await shot("phone")
    pass("the page is the card's width, 16:9, with nothing off screen")

    // The zoom gesture: the wheel with the modifier held draws the page in, and the chip says so.
    await page.mouse.move(
      (await frame.boundingBox()).x + 120,
      (await frame.boundingBox()).y + 60,
    )
    await page.keyboard.down("Control")
    await page.mouse.wheel(0, -400)
    await page.keyboard.up("Control")
    await page.waitForFunction(
      () => Number(document.querySelector("[data-browser-frame]").dataset.browserZoom) > 1,
      null,
      { timeout: 20_000 },
    )
    const drawn = await frame.evaluate((el) => {
      const img = el.querySelector("img")
      return {
        level: Number(el.dataset.browserZoom),
        across: Math.round(img.getBoundingClientRect().width),
        past: el.scrollWidth - el.clientWidth,
      }
    })
    assert.ok(drawn.level > 1.5, `one wheel notch draws the page in (${drawn.level})`)
    assert.ok(drawn.across > fit.across * 1.5, `and the page is drawn wider (${drawn.across}px)`)
    assert.ok(drawn.past > 0, "so the card has the page to pan over")
    await shot("zoomed")
    pass("the modifier's wheel draws the page in, and the card has it to pan over")

    // The point under the fingers stays under them: the page's own fraction there is unchanged.
    const spot = await frame.evaluate(async (el) => {
      const box = el.getBoundingClientRect()
      const x = box.left + 40
      const before = (el.scrollLeft + (x - box.left)) / Number(el.dataset.browserZoom)
      return { x, before, zoom: Number(el.dataset.browserZoom) }
    })
    await page.mouse.move(spot.x, (await frame.boundingBox()).y + 40)
    await page.keyboard.down("Control")
    await page.mouse.wheel(0, -200)
    await page.keyboard.up("Control")
    await page.waitForFunction(
      (was) => Number(document.querySelector("[data-browser-frame]").dataset.browserZoom) > was,
      spot.zoom,
      { timeout: 20_000 },
    )
    const after = await frame.evaluate((el, args) => {
      const box = el.getBoundingClientRect()
      return (el.scrollLeft + (args.x - box.left)) / Number(el.dataset.browserZoom)
    }, spot)
    assert.ok(
      Math.abs(after - spot.before) < 2,
      `the point under the wheel stays put (${spot.before.toFixed(1)} → ${after.toFixed(1)})`,
    )
    pass("the point under the wheel stays under it while the page is drawn in")

    // All the way in, the page is as many times the card's width as the level says: a page that
    // stopped at its own pixels while the level kept climbing was the flex row shrinking the picture.
    await page.keyboard.down("Control")
    await page.mouse.wheel(0, -2000)
    await page.keyboard.up("Control")
    await page.waitForFunction(
      () => Number(document.querySelector("[data-browser-frame]").dataset.browserZoom) === 4,
      null,
      { timeout: 20_000 },
    )
    const most = await frame.evaluate((el) =>
      Math.round(el.querySelector("img").getBoundingClientRect().width),
    )
    assert.ok(
      Math.abs(most - fit.across * 4) <= 4,
      `at 400% the page is four times the card (${most}px for a ${fit.across}px card)`,
    )
    pass("the page is drawn as far in as the level says, past its own pixels")

    // The level rides beside the FAB for a moment — one pill, the same height — and then goes.
    const chip = page.locator("[data-browser-zoom-chip]")
    assert.equal(await chip.count(), 1, "the level is beside the FAB")
    const heights = await page.evaluate(() => {
      const on = (selector) => document.querySelector(selector).getBoundingClientRect().height
      return { chip: Math.round(on("[data-browser-zoom-chip]")), fab: Math.round(on("[data-control-fab]")) }
    })
    assert.ok(
      Math.abs(heights.chip - heights.fab) <= 1,
      `the two pills are one size (${heights.chip}px and ${heights.fab}px)`,
    )
    await chip.waitFor({ state: "detached", timeout: 10_000 })
    pass("the level rides beside the FAB, at its size, and clears itself")

    // Pressing it is the way back to the whole page. The page is held at its four-times ceiling by
    // now, so the level is raised again by drawing *out* of that ceiling, not into it.
    await page.keyboard.down("Control")
    await page.mouse.wheel(0, 400)
    await page.keyboard.up("Control")
    await page.locator("[data-browser-zoom-chip]").waitFor({ timeout: 20_000 })
    await page.locator("[data-browser-zoom-chip]").click()
    await page.waitForFunction(
      () => Number(document.querySelector("[data-browser-frame]").dataset.browserZoom) === 1,
      null,
      { timeout: 20_000 },
    )
    assert.equal(
      await page.locator("[data-browser-zoom-chip]").count(),
      0,
      "the chip goes with the zoom",
    )
    pass("the chip says how far in the page is, and fits it again")

    // A tap while the bot drives is not the page's: it asks for a takeover and posts nothing.
    const picture = page.locator("[data-browser-frame] img")
    const box = await picture.boundingBox()
    await picture.click({ position: { x: box.width * 0.5, y: box.height * 0.66 } })
    await page.waitForFunction(
      () => document.body.innerText.includes("Take the browser over to use the page."),
      null,
      { timeout: 20_000 },
    )
    assert.equal(sent.length, 0, "a tap the bot did not ask for reaches nothing")
    await shot("held-by-bot")
    pass("a tap while the bot drives asks for a takeover and sends nothing")

    // The FAB hands the browser over, and a toast says which way it went.
    const fab = page.locator("[data-control-fab]")
    assert.equal(await fab.getAttribute("data-control-fab"), "bot", "the FAB starts on the bot")
    await fab.click()
    await page.waitForFunction(() => document.body.innerText.includes("You have control"), null, {
      timeout: 20_000,
    })
    assert.equal(await fab.getAttribute("data-control-fab"), "human", "the FAB says you drive")
    const held = await (await fetch(`${mock}/api/plugins/gots/browser`)).json()
    assert.equal(held.control, "human", "the host has the reader holding it")
    await shot("you")
    pass("the FAB hands the browser over, saying so")

    // A tap in the page's field opens the dialog named after it; what is typed goes to the page.
    await picture.click({ position: { x: box.width * 0.5, y: box.height * 0.66 } })
    await page.waitForSelector("[data-browser-typing]", { timeout: 20_000 })
    assert.match(
      await page.locator("[data-browser-typing]").evaluate(() => document.body.innerText),
      /Type into Email/,
      "the dialog names the field the tap landed in",
    )
    await shot("typing")
    await page.getByRole("textbox", { name: "Text" }).fill("me@example.com")
    await page.getByRole("button", { name: "Send", exact: true }).click()
    await page.waitForSelector("[data-browser-typing]", { state: "detached", timeout: 20_000 })
    assert.deepEqual(
      sent.at(-1),
      { type: "text", text: "me@example.com" },
      "the words reached the page",
    )
    pass("a tap on a field opens a dialog, and what is typed goes to the page")

    // The `…` menu holds the step back a page's own history answers.
    await page.getByRole("button", { name: "Browser options" }).click()
    await page.getByRole("menuitem", { name: "Back a page" }).waitFor({ timeout: 10_000 })
    await shot("menu")
    await page.keyboard.press("Escape")
    pass("the menu holds a page back")

    // Handed back, the bot drives again.
    await fab.click()
    await page.waitForFunction(
      () => document.body.innerText.includes("The bot is in control"),
      null,
      { timeout: 20_000 },
    )
    assert.equal(await fab.getAttribute("data-control-fab"), "bot", "the FAB handed it back")
    pass("the FAB hands the browser back")

    // On a display with room for it the page is its own 720p size, centred: no upscaling, no scroll.
    // A laptop at 1920 leaves the app's column wider than the page; 1440 does not, with a sidebar.
    await page.setViewportSize({ width: 1920, height: 1080 })
    await page.waitForFunction(
      () => {
        const img = document.querySelector("[data-browser-frame] img")
        if (!img) return false
        const box = img.getBoundingClientRect()
        return Math.round(box.height) === 720
      },
      null,
      { timeout: 20_000 },
    )
    const wide = await page.locator("[data-browser-frame]").evaluate((el) => {
      const img = el.querySelector("img")
      const picture = img.getBoundingClientRect()
      const box = el.getBoundingClientRect()
      return {
        height: Math.round(picture.height),
        width: Math.round(picture.width),
        past: el.scrollWidth - el.clientWidth,
        left: Math.round(picture.left - box.left),
        right: Math.round(box.right - picture.right),
      }
    })
    assert.equal(wide.height, 720, `the page is 720 tall, not ${wide.height}`)
    assert.equal(wide.width, 1280, `and 1280 wide, not ${wide.width}`)
    assert.equal(wide.past, 0, "a display with room for the page does not scroll it")
    assert.ok(
      Math.abs(wide.left - wide.right) <= 1,
      `the page is centred (${wide.left}px left, ${wide.right}px right)`,
    )
    await shot("wide")
    pass("a display bigger than 720p shows the page at its own size, centred")

    // A wide bar is still a browser's: back at the corner, the menu at the other, the address between.
    const bar = await page.evaluate(() => {
      const row = document.querySelector('[data-slot="header-row"]').getBoundingClientRect()
      const back = document.querySelector('[data-slot="header-leading"]').getBoundingClientRect()
      const menu = document.querySelector('[data-slot="header-actions"]').getBoundingClientRect()
      const address = document.querySelector("[data-browser-address]").getBoundingClientRect()
      return {
        width: Math.round(row.width),
        toBack: Math.round(back.left - row.left),
        toMenu: Math.round(row.right - menu.right),
        offCentre: Math.round((address.left + address.right) / 2 - (row.left + row.right) / 2),
      }
    })
    assert.ok(bar.toBack <= 2, `back sits at the bar's left corner (${bar.toBack}px in)`)
    assert.ok(bar.toMenu <= 2, `the menu sits at its right corner (${bar.toMenu}px in)`)
    assert.equal(bar.offCentre, 0, "and the address holds the middle")
    pass("a wide bar keeps back and menu at the corners, the address between them")

    // A tab closes from the profile's own list, and the row goes with it.
    await page.goto(`${app}/settings/bots/${profileId}/browser`)
    await page.waitForSelector("[data-browser-session]", { timeout: 20_000 })
    const before = await page.locator("[data-browser-session]").count()
    const closed = await page.locator("[data-browser-row]").first().getAttribute("data-browser-row")
    const close = await page.locator(`[data-browser-close="${closed}"]`).boundingBox()
    assert.ok(
      close.width >= 44 && close.height >= 44,
      `the close is a thumb's width (${Math.round(close.width)}x${Math.round(close.height)})`,
    )
    await page.locator(`[data-browser-close="${closed}"]`).click()
    await page.waitForFunction(
      (id) => !document.querySelector(`[data-browser-session="${id}"]`),
      closed,
      { timeout: 20_000 },
    )
    assert.equal(
      await page.locator("[data-browser-session]").count(),
      before - 1,
      "the closed tab's row is gone and the others stand",
    )
    await page.waitForFunction(() => document.body.innerText.includes("Tab closed"), null, {
      timeout: 20_000,
    })
    await shot("closed")
    pass("a tab closes from the session list, and its row goes with it")

    // The user's own Chrome, through WebBridge: a row of its own opens the same screen on that page.
    const post = (route, body) =>
      fetch(`${mock}/api/plugins/gots/${route}`, { method: "POST", body: JSON.stringify(body) })
    await page.setViewportSize({ width: 390, height: 844 })
    await post("webbridge", { mode: "alongside" })
    await post("webbridge/control", { control: "bot" })
    const chromeInputs = []
    page.on("request", (request) => {
      if (!request.url().includes("/webbridge/input")) return
      chromeInputs.push(JSON.parse(request.postData() ?? "{}"))
    })
    await page.goto(`${app}/settings/bots/${profileId}/browser`)
    await page.locator("[data-browser-session-kind=webbridge]").click()
    await page.waitForURL(`**/browser?bot=${profileId}&chrome=*`, { timeout: 20_000 })
    await page.waitForSelector("img[src*='/webbridge/frame']", { timeout: 20_000 })
    await page.waitForSelector("[data-control-fab=bot]")
    assert.equal(
      await page.locator("[data-control-fab=keyboard]").count(),
      0,
      "no keyboard before the take-over",
    )
    await page.locator("[data-control-fab=bot]").click()
    await page.waitForSelector("[data-control-fab=human]")
    await page.waitForSelector("[data-control-fab=keyboard]")
    await shot("chrome")
    // Scripts are off in the mock, so a tap names no field and the keyboard is how a reader types.
    await page.locator("[data-control-fab=keyboard]").click()
    await page.waitForSelector("[data-browser-typing]")
    const dialog = await page.locator("[data-popup-form=dialog]").boundingBox()
    assert.ok(
      dialog.y < 844 * 0.5,
      `the typing box stands in the upper half over the keyboard (${Math.round(dialog.y)}px)`,
    )
    await page.fill("#browser-text", "hello")
    await shot("chrome-typing")
    await page.getByRole("button", { name: "Send", exact: true }).click()
    await page.waitForFunction(() => !document.querySelector("[data-browser-typing]"))
    assert.deepEqual(
      chromeInputs.map((body) => [body.group, body.action.type]),
      [["gots-task-3", "text"]],
      "the text went to the tab group the read named",
    )
    pass("the user's Chrome opens from its row, is taken over, and takes typing in a dialog")

    // With nothing to draw it says why, and the holder stays: the user can hand it back.
    await page.goto(
      `${app}/browser?bot=${profileId}&chrome=${encodeURIComponent("webbridge:nothing")}`,
    )
    await page.waitForSelector("[data-slot=browser-empty]")
    await page.waitForSelector("[data-control-fab=human]")
    assert.equal(
      await page.locator("img[src*='/webbridge/frame']").count(),
      0,
      "no picture is asked for",
    )
    await shot("chrome-empty")
    await post("webbridge/control", { control: "bot" })
    await post("webbridge", { mode: "builtin" })
    pass("an empty Chrome view says why and keeps the holder")
  },
  { viewport: { width: 390, height: 844 }, touch: true },
)
