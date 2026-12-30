// A server waiting on Server access says so on its row and offers the one thing that helps, on the
// same line: Click here to authenticate — and so does a server whose grant failed, whose reason is
// the line and whose access the Host can still start. Taking it asks the Host to start the flow and
// opens the provider's page by itself, with nothing to copy and no address to paste: the flow's
// redirect is the Gots site's own page for that server, so the provider returns the browser there,
// and that page posts the address it ended on back to the Host. The row clears by itself once the
// grant lands: the page's own re-read is what the list follows, and the sheet asks for it directly
// while it waits. A second tap answers the same flow, never a second provider authorization. A server
// with no Server access offers no such line, and neither does one a Hermes plugin provides. Phone and
// tablet, light and dark.
import { app, assert, environmentNoise, flow, mock, pass } from "./lib.mjs"

/**
 * Where the bot's host answers: a `.test` address the harness stands in for the mock at. Both the
 * app's own page and the page a provider returns the browser to talk to it, so the route is on the
 * context rather than on the page this flow drives.
 */
const TEST_HOST = /^http:\/\/[a-z0-9.-]+\.test\//

/**
 * The provider, drawn by the harness at the address its start answered with: nothing here reaches the
 * internet, so consenting is one link. Approving sends the browser back to the site's page for the
 * server with a code and the flow's own state — what a provider does — which is how the flow is driven
 * without a network.
 */
const PROVIDER = /^https:\/\/[a-z]+\.example\//

const run = async ({ page, profileId, shot, until }) => {
  const editor = `/settings/bots/${profileId}`
  const screen = `${editor}/mcps`
  // The starts and the deliveries the app sent, so both routes are asserted by name. The delivery is
  // posted by the page the provider returns the browser to, which is a page of its own, so every page
  // this browser opens is read the same way.
  const starts = []
  const callbacks = []
  const reads = []
  const errors = []
  const listen = (target) => {
    target.on("pageerror", (error) => errors.push(error.message))
    target.on("console", (message) => {
      if (message.type() === "error" && !environmentNoise(message.text())) errors.push(message.text())
    })
    target.on("request", (request) => {
      const path = new URL(request.url()).pathname
      if (path === "/api/plugins/gots/mcp") reads.push(1)
      if (request.method() === "POST" && path.endsWith("/access")) starts.push(path)
      if (request.method() === "POST" && path.endsWith("/access/callback")) callbacks.push(path)
    })
  }
  listen(page)
  // Every page in this browser answers as the mock for the bot's host, and the provider's page is
  // drawn by the harness: the tab the sheet opens and the page the provider returns it to are pages
  // of their own, so both are wired here rather than on the one page this flow drives.
  const context = page.context()
  await context.route(TEST_HOST, async (route) => {
    const url = new URL(route.request().url())
    await route.continue({ url: `${mock}${url.pathname}${url.search}` })
  })
  await context.route(PROVIDER, async (route) => {
    const url = new URL(route.request().url())
    const name = url.hostname.split(".")[0]
    const back = new URL(`${app}/mcp/callback/${name}`)
    back.searchParams.set("code", `code-${name}`)
    back.searchParams.set("state", url.searchParams.get("state") ?? "")
    back.searchParams.set("iss", url.origin)
    await route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><title>${name}</title><a href="${back.href}">Approve</a>`,
    })
  })
  const AUTHENTICATE = "Click here to authenticate"
  const health = (name, text) =>
    page.locator(`[data-mcp="${name}"]`).getByRole("button", { name: text, exact: true })
  const sheet = page.getByRole("dialog")
  /** The tab a tap opened, waited for before the tap so the page it makes can't be missed. */
  const openedTab = () => {
    const opened = context.waitForEvent("page", { timeout: 20_000 })
    // A flow that fails before the tab appears must say which assertion it failed on, rather than
    // reporting an unhandled rejection from a wait nobody came back to.
    opened.catch(() => {})
    return opened
  }

  try {
    // The page lists the bot's servers, and only the one waiting on access offers the action.
    await page.goto(`${app}${screen}`)
    await page.locator('[data-mcp="notion"]').waitFor({ timeout: 15_000 })
    // A failed row offers it too — the Host says its access can be started — and a server that isn't
    // waiting on access at all never does.
    assert.equal(
      await health("notion", AUTHENTICATE).count(),
      1,
      "the waiting server's health line offers Server access",
    )
    assert.equal(
      await health("sentry", "Connection refused: nothing is listening on localhost:3100.").count(),
      1,
      "the failed one's reason is its line, and the line is the way back into the flow",
    )
    for (const name of ["github", "postgres", "filesystem"]) {
      assert.equal(
        await page.locator(`[data-mcp="${name}"]`).getByRole("button").count(),
        1,
        `${name} offers only its name as a button`,
      )
    }
    assert.ok(
      await page.locator('[data-mcp="notion"]').getByText(AUTHENTICATE, { exact: true }).isVisible(),
      "the waiting server says so on its row",
    )
    assert.ok(
      await page
        .locator('[data-mcp="sentry"]')
        .getByText("Connection refused: nothing is listening on localhost:3100.", { exact: true })
        .isVisible(),
      "the failed server says why on its row",
    )
    await shot("rows")

    // The waiting row stands no taller than a plain one: the line's press box takes the 44px a thumb
    // needs out of the row's own padding rather than out of its height, and never reaches the row
    // beneath it, whose switch is a tap of its own.
    const rowBox = (name) => page.locator(`[data-mcp="${name}"]`).boundingBox()
    const waiting = await rowBox("notion")
    const plain = await rowBox("github")
    assert.equal(
      Math.round(waiting.height),
      Math.round(plain.height),
      `the waiting row stands as tall as a plain one (${Math.round(waiting.height)}px against ${Math.round(plain.height)}px)`,
    )
    const lineBox = await health("notion", AUTHENTICATE).boundingBox()
    assert.ok(
      Math.abs(lineBox.height - 44) <= 0.5,
      `the line's press box is 44px tall (${lineBox.height.toFixed(1)}px)`,
    )
    // …and the thumb gets all of it. A wrapper that clamps the line to its two lines of text clips
    // the button's own box away from its top and bottom, so the 44px is only measured, never hit:
    // the edges of that box have to answer the line itself rather than the title above it or the row
    // around it.
    const edge = await page.evaluate((text) => {
      const line = [...document.querySelectorAll('[data-mcp="notion"] button')].find(
        (one) => one.textContent.trim() === text,
      )
      const box = line.getBoundingClientRect()
      const at = (y) => document.elementFromPoint(box.left + box.width / 2, y)
      const named = (node) =>
        node === line
          ? "the line"
          : node
            ? `${node.tagName.toLowerCase()} "${(node.textContent ?? "").trim().slice(0, 24)}"`
            : "nothing"
      return {
        top: at(box.top + 0.5) === line,
        bottom: at(box.bottom - 0.5) === line,
        topHit: named(at(box.top + 0.5)),
        bottomHit: named(at(box.bottom - 0.5)),
      }
    }, AUTHENTICATE)
    assert.ok(
      edge.top,
      `the top edge of the line's box is the line itself, not what it sits under (${edge.topHit})`,
    )
    assert.ok(
      edge.bottom,
      `the bottom edge of the line's box is the line itself (${edge.bottomHit})`,
    )
    assert.ok(
      lineBox.y + lineBox.height <= waiting.y + waiting.height + 0.5,
      `the line's press box ends inside its own row (${Math.round(lineBox.y + lineBox.height)}px against the row's ${Math.round(waiting.y + waiting.height)}px)`,
    )

    // Taking it asks the Host to start the flow, and the provider's page opens by itself — no
    // Continue tap, and nothing to copy out of it. What is left of the sheet is what it can say: the
    // address the Host would have shown, the box it was pasted into and the Send that took it are all
    // gone.
    const firstTab = openedTab()
    await health("notion", AUTHENTICATE).click()
    await sheet.waitFor({ timeout: 15_000 })
    // The start answers a moment after the sheet opens, and the waiting line is that answer: waiting
    // for it is what tells the sheet's own two states apart.
    await page.getByText("Waiting for the host…").waitFor({ timeout: 15_000 })
    assert.ok(
      await page.locator('[data-mcp="notion"]').getByText(AUTHENTICATE, { exact: true }).isVisible(),
      "the row keeps saying it is waiting while the flow runs",
    )
    assert.equal(
      await page.getByLabel("The address to open").count(),
      0,
      "the sheet shows no address to open",
    )
    assert.equal(
      await page.getByLabel("Address it ended on").count(),
      0,
      "the sheet asks for no address to paste",
    )
    assert.equal(
      await sheet.getByRole("button", { name: "Send", exact: true }).count(),
      0,
      "the sheet offers no Send",
    )
    await shot("sheet")
    const provider = await firstTab
    listen(provider)
    await provider.waitForLoadState("domcontentloaded")
    assert.match(
      provider.url(),
      /^https:\/\/notion\.example\/authorize\?state=/,
      `the provider's own page opened (${provider.url()})`,
    )

    // Closing and reopening the sheet answers the same flow: a second start must not mint a new one
    // and invalidate the provider page the user may already be looking at.
    await provider.close()
    await page.keyboard.press("Escape")
    await sheet.waitFor({ state: "hidden", timeout: 15_000 })
    const secondTab = openedTab()
    await health("notion", AUTHENTICATE).click()
    const again = await secondTab
    listen(again)
    await again.waitForLoadState("domcontentloaded")
    assert.equal(again.url(), provider.url(), "a second start answers the same URL")
    await sheet.waitFor({ timeout: 15_000 })

    // Consenting on the provider returns this browser to the site's own page for the server, and that
    // page hands the address it ended on to the Host — which is what lands the grant.
    await again.getByRole("link", { name: "Approve" }).click()
    await again.getByRole("heading", { name: "Authentication successful" }).waitFor({
      timeout: 20_000,
    })
    // The page the provider returned to is a screen of the app, and the only one a reader sees with
    // no bar around it: captured as it stands, since the page this flow drives is the list behind it.
    await shot("landed", again)
    await until(
      async () =>
        (await page.locator('[data-mcp="notion"]').getByText("Healthy", { exact: true }).count()) ===
        1,
      20_000,
      "the row to clear without a manual refresh",
    )
    await until(
      async () => (await sheet.count()) === 0,
      15_000,
      "the sheet to close once the access lands",
    )
    // Both openings asked the plugin's own route for that server (React runs an effect twice in
    // development, so one opening is two requests; the URL equality above is what proves reuse).
    assert.ok(starts.length >= 2, `both openings reached the plugin (${starts.length} starts)`)
    assert.deepEqual(
      [...new Set(starts.map((path) => decodeURIComponent(path)))],
      ["/api/plugins/gots/mcp/notion/access"],
      "every start named the server on the plugin's own route",
    )
    assert.deepEqual(
      [...new Set(callbacks.map((path) => decodeURIComponent(path)))],
      ["/api/plugins/gots/mcp/notion/access/callback"],
      "the site's page delivered the address it ended on to the plugin's own route",
    )
    const openedReads = reads.length
    await until(() => reads.length > openedReads, 15_000, "the page to read the bot's servers again")
    assert.equal(
      await page.locator('[data-mcp="notion"]').getByText("Healthy", { exact: true }).count(),
      1,
      "the granted server stays healthy across a re-read",
    )
    assert.equal(
      await health("notion", AUTHENTICATE).count(),
      0,
      "a server whose access landed offers no such line",
    )
    await shot("granted")

    // The same on a failed row, whose read the page's own poll is not following: the access lands
    // there too, and the row clears itself — the failed reason going with it. Every other row is
    // answered settled first, so the page's poll has nothing to follow and the clearing can only
    // come from the sheet's own read: without that, this assertion would pass on the mock's
    // connecting row and prove nothing about a host whose rows are all failed.
    await page.route("**/mcp", async (route) => {
      // The row's read is asked of the bot's named host, which only `flow`'s own route answers.
      const url = new URL(route.request().url())
      const response = await route.fetch({ url: `${mock}${url.pathname}${url.search}` })
      const body = await response.json()
      for (const server of body?.object?.servers ?? []) {
        if (server.state === "connecting" || server.state === "needs_access") server.state = "on"
      }
      await route.fulfill({ response, json: body })
    })
    await page.reload()
    await page.locator('[data-mcp="sentry"]').waitFor({ timeout: 15_000 })
    assert.equal(
      await health("sentry", "Connection refused: nothing is listening on localhost:3100.").count(),
      1,
      "with every other row settled, only the failed one's line starts Server access",
    )
    const failedTab = openedTab()
    await health("sentry", "Connection refused: nothing is listening on localhost:3100.").click()
    const failedProvider = await failedTab
    listen(failedProvider)
    await failedProvider.waitForLoadState("domcontentloaded")
    assert.match(
      failedProvider.url(),
      /^https:\/\/sentry\.example\/authorize\?state=/,
      "the failed row's sheet opens its own Host URL",
    )
    await failedProvider.getByRole("link", { name: "Approve" }).click()
    await failedProvider.getByRole("heading", { name: "Authentication successful" }).waitFor({
      timeout: 20_000,
    })
    await until(
      async () =>
        (await page.locator('[data-mcp="sentry"]').getByText("Healthy", { exact: true }).count()) ===
        1,
      20_000,
      "the failed row to clear without a manual refresh",
    )
    await until(
      async () => (await sheet.count()) === 0,
      15_000,
      "the sheet to close once the failed row's access lands",
    )
    assert.equal(
      await page
        .locator('[data-mcp="sentry"]')
        .getByText("Connection refused:", { exact: false })
        .count(),
      0,
      "the reason goes with the state it explained",
    )
    assert.deepEqual(
      [...new Set(starts.map((path) => decodeURIComponent(path)))].sort(),
      ["/api/plugins/gots/mcp/notion/access", "/api/plugins/gots/mcp/sentry/access"],
      "both servers were started on the plugin's own route",
    )
    assert.deepEqual(
      [...new Set(callbacks.map((path) => decodeURIComponent(path)))].sort(),
      [
        "/api/plugins/gots/mcp/notion/access/callback",
        "/api/plugins/gots/mcp/sentry/access/callback",
      ],
      "both addresses the provider returned the browser to were delivered to the plugin",
    )
    await shot("granted-failed")

    // Neither the app nor the page the provider returned to logged a failure: every delivery here
    // was the flow's own, so none was refused.
    assert.deepEqual(errors, [], `no console error (${errors.join("; ")})`)
  } finally {
    // The rest of the suite finds the mock's whole list, with nothing granted, again.
    await fetch(`${mock}/__mock/mcp`, { method: "POST" })
  }
}

for (const width of [390, 1024]) {
  for (const dark of [false, true]) {
    const look = `${width}${dark ? "-dark" : ""}`
    await flow(`mcps-access-${look}`, run, {
      viewport: { width, height: width < 768 ? 844 : 768 },
      dark,
    })
  }
}
pass(
  "a server waiting on Server access, and one whose grant failed, each start their flow off the health line alone, the provider's page opens by itself with no address to copy or paste, the site's own return page lands the grant and clears the row by itself, at 390 and 1024px, light and dark",
)
