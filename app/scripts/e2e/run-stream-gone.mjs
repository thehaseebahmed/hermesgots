// A chat opened on a run the host keeps no stream for. Hermes keeps a run's event stream for five
// minutes, drops that transport on a sweep when nobody watches it, and keeps the run's status: the
// plugin's runs/live names the run while its events route answers 404 run_not_found. The stream is
// how the page watches the run, so the turn stays as it stands — the chat goes on saying it works,
// as the sidebar does — and the host's own answer, not the missing stream, says when it is done.
import { assert, flow, LOOKS, pass } from "./lib.mjs"

const body =
  (look) =>
  async ({ page, newChat, send, until, shot }) => {
    // The swept transport answers before the page asks: on a host that dropped it, every run's
    // events are a 404 carrying the host's own code.
    await page.route("**/v1/runs/*/events*", (route) =>
      route.fulfill({
        status: 404,
        contentType: "application/json",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: JSON.stringify({ error: { message: "Run not found", code: "run_not_found" } }),
      }),
    )
    await newChat({ title: "Swept stream" })
    await send("keep going")
    const sign = page.locator("[data-slot=status-line]").first()
    const working = () =>
      page.locator("[data-slot=status-line]").count().then((count) => count > 0)
    await until(working, 20_000, "the chat to say it works")
    // The 404 lands within a frame of the join; the turn must not fold on it.
    await page.waitForTimeout(6_000)
    assert.equal(await sign.count(), 1, "the chat still says it works")
    assert.match((await sign.textContent()) ?? "", /\S/, "the line carries its word")
    const failures = await page.locator("[role=alert]").allTextContents()
    assert.equal(
      failures.filter((text) => /didn't answer|Couldn't read/.test(text)).length,
      0,
      "a swept stream is not a page that failed",
    )
    await shot("working")
    pass(`a run the host cannot stream still shows the chat working (${look})`)
  }

for (const { look, options } of LOOKS) await flow(`run-stream-gone-${look}`, body(look), options)
