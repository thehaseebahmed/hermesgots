// The list beside what it opened, for Meetings, Projects, Code and Research: one pane
// on a phone and on a tablet in portrait, two on a tablet in landscape with the sidebar as a rail, one
// again with the sidebar open, and the list beside the item (the sidebar a third pane) from 1280px.
// The item pane opens the one opened last, New research asks in it, and New session opens the
// composer at its own address, on the project the chip beside the list was filtering to. With no
// console errors.
import { app, assert, environmentNoise, flow, itemTitle, pass } from "./lib.mjs"

const errors = []
// [width, sidebar collapsed, panes]
const CASES = [
  [390, false, 1],
  [820, true, 1],
  [1024, false, 1],
  [1024, true, 2],
  [1280, false, 2],
  [1280, true, 2],
  [1440, false, 2],
]

for (const [width, collapsed, panes] of CASES) {
  await flow(
    `panes-${width}${collapsed ? "-rail" : ""}`,
    async ({ page, profileId, seed, shot, until }) => {
      page.on("pageerror", (error) => errors.push(`${width}: ${error.message}`))
      page.on("console", (message) => {
        if (message.type() === "error" && !environmentNoise(message.text()))
          errors.push(`${width}: ${message.text()}`)
      })
      const look = `${width}${collapsed ? " with the rail" : ""}`
      await page.evaluate(
        async (collapsed) =>
          (await import("/src/lib/db.ts")).db.settings.update("settings", {
            meetings: true,
            sidebarCollapsed: collapsed,
          }),
        collapsed,
      )

      // Meetings: with room the top meeting opens beside the list.
      await page.goto(`${app}/meetings`)
      await page.getByText("Weekly product sync").first().waitFor({ timeout: 15_000 })
      if (panes === 2) {
        await page.waitForURL("**/meetings/m_*", { timeout: 5_000 })
        // The panes settle a frame or two after the redirect: the sidebar's own answer is read
        // asynchronously, so the meeting can be drawn once as a phone's before the list comes
        // beside it. What "with room" means is the settled screen — the list in its lane, and no
        // Back to Meetings in the meeting's header — so both are waited for rather than caught
        // mid-paint. A screen that never gets its list still fails, naming what is missing.
        await until(
          async () => {
            const lane = page.locator('[data-slot="list-lane"]')
            if ((await lane.count()) !== 1) return false
            const width = await lane.evaluate((element) => element.getBoundingClientRect().width)
            return width > 0 && width < 600
          },
          5_000,
          "the meeting's list in its lane beside it",
        )
        // The header is part of what "beside it" means: the count of a control that is not drawn
        // yet is zero too, so the wait reads the meeting's own title before it believes the bar.
        await until(
          async () =>
            (await page.evaluate(
              () =>
                document
                  .querySelector('[data-slot="item-lane"] [data-slot="header-title"]')
                  ?.textContent?.trim() ?? "",
            )) !== "" &&
            (await page.getByRole("button", { name: "Back to Meetings" }).count()) === 0,
          5_000,
          "the meeting drawn beside its list, no Back to Meetings in its header",
        )
        await shot("meetings")
        assert.equal(await page.getByRole("button", { name: "Back to Meetings" }).count(), 0)
        // Opening another takes the place of the one open, and it's the one open next time.
        const first = page.url()
        await page.getByText("Landing page review").first().click()
        await page.waitForURL((url) => url.href !== first)
        const last = page.url()
        await page.waitForFunction(
          ([key, id]) => localStorage.getItem(key) === id,
          ["gots:last-meetings", last.split("/").at(-1)],
        )
        await page.goto(`${app}/meetings`)
        await page.waitForURL(last, { timeout: 5_000 })
        pass(`${look}: meetings list beside the meeting, reopening the last one`)
      } else {
        assert.equal(new URL(page.url()).pathname, "/meetings", "stays on the list")
        await shot("meetings")
        pass(`${look}: meetings is one pane`)
      }

      // Projects: with room the top project opens beside the list.
      await page.goto(`${app}/projects`)
      await page.getByText("Smart Home").first().waitFor({ timeout: 15_000 })
      if (panes === 2) {
        await page.waitForURL(`**/projects/${profileId}/p_*`, { timeout: 5_000 })
        await shot("projects")
        assert.equal(await page.getByRole("button", { name: "Back to Projects" }).count(), 0)
        const first = page.url()
        await page.getByRole("link", { name: /Maze/ }).click()
        await page.waitForURL((url) => url.href !== first)
        const last = page.url()
        await page.waitForFunction(
          ([key, id]) => localStorage.getItem(key) === id,
          ["gots:last-projects", `${profileId}/p_5e6f7a8b`],
        )
        await page.goto(`${app}/projects`)
        await page.waitForURL(last, { timeout: 5_000 })
        // A session pressed in the project's own panel stays in this list's lane: the project is the
        // list's item, so the session that takes its place in the pane is the list's too (ADR 0236).
        await seed([
          { id: "pane-project-session", title: "The project's own", projectId: "p_5e6f7a8b" },
        ])
        await page.goto(`${app}/projects`)
        await page.waitForURL(last, { timeout: 5_000 })
        const sessionRow = page.locator('[data-slot="item-lane"] a[href="/c/pane-project-session"]')
        await sessionRow.waitFor({ timeout: 15_000 })
        await sessionRow.click()
        await page.waitForURL("**/c/pane-project-session", { timeout: 10_000 })
        await until(
          async () =>
            (
              (await page
                .locator('[data-slot="list-lane"] [data-slot="header-title"]')
                .textContent()) ?? ""
            ).trim() === "Projects",
          10_000,
          "the Projects list to keep its lane beside the session its project opened",
        )
        assert.equal(
          await page.getByRole("button", { name: "Back to Code" }).count(),
          0,
          "and the session offers no way back to Code: the list is on screen beside it",
        )
        pass(`${look}: projects list beside the project, reopening the last one, and beside a session`)
      } else {
        assert.equal(new URL(page.url()).pathname, "/projects", "stays on the list")
        await shot("projects")
        pass(`${look}: projects is one pane`)
      }

      // Code: every project's sessions in one list.
      await seed([
        { id: "pane-gots", title: "Rotate the logs", projectId: "p_1a2b3c4d" },
        { id: "pane-maze", title: "Add a timer", projectId: "p_5e6f7a8b" },
      ])
      await page.goto(`${app}/code`)
      if (panes === 2) {
        await page.waitForURL("**/c/pane-*", { timeout: 15_000 })
        await page.locator('main ul a[href="/c/pane-maze"]').waitFor({ timeout: 15_000 })
        await shot("code")
        assert.equal(await page.getByRole("button", { name: "Back to Code" }).count(), 0)
        const first = page.url()
        // Code's rows are one flat band (ADR 0190), so a press is the session's own link rather
        // than a row read under a state's heading.
        const other = first.endsWith("pane-gots") ? "pane-maze" : "pane-gots"
        await page.locator(`main ul a[href="/c/${other}"]`).click()
        await page.waitForURL((url) => url.href !== first)
        const last = page.url()
        await page.waitForFunction(
          ([key, id]) => localStorage.getItem(key) === id,
          ["gots:last-code", last.split("/").at(-1)],
        )
        await page.goto(`${app}/code`)
        await page.waitForURL(last, { timeout: 5_000 })
        // New session is Code's item rather than a page of its own: the list keeps its lane and the
        // screen that starts one stands in the item lane beside it, with no way back to a list on
        // screen.
        await page.getByRole("button", { name: "New session" }).click()
        await page.waitForURL("**/new", { timeout: 5_000 })
        await until(async () => (await itemTitle(page)) === "New chat", 5_000, "New chat, opened on a chat")
        const startLane = await page
          .locator('[data-slot="list-lane"]')
          .evaluate((element) => Math.round(element.getBoundingClientRect().width))
        assert.ok(Math.abs(startLane - 412) <= 1, `Code's list keeps its lane (${startLane})`)
        assert.equal(
          await page.getByRole("button", { name: "Back to Code" }).count(),
          0,
          "and New session's bar offers no way back to a list on screen",
        )
        await shot("code-new")
        pass(`${look}: code list beside the session, reopening the last one, New session beside it`)
      } else {
        await page.locator('main ul a[href="/c/pane-maze"]').waitFor({ timeout: 15_000 })
        assert.equal(new URL(page.url()).pathname, "/code", "stays on the list")
        // A chip picks the project, and New session opens the screen that starts one.
        await page.getByRole("button", { name: "Maze", exact: true }).click()
        // The filter lands on the next render; reading the list at the click loses the race.
        await until(
          async () => (await page.getByText("Rotate the logs").count()) === 0,
          5_000,
          "the chip's filter to apply",
        )
        assert.equal(await page.getByText("Rotate the logs").count(), 0, "the chip filters")
        await page.getByRole("button", { name: "New session" }).click()
        await page.waitForURL("**/new", { timeout: 5_000 })
        await page.getByRole("textbox", { name: "Message" }).waitFor({ timeout: 5_000 })
        assert.equal(
          await page.locator('[data-slot="composer-slot"] button[aria-label^="Bot: "]').count(),
          1,
          "the bot pill stands over the composer",
        )
        // The chip's project rides across: the screen opens on the one the reader filtered to.
        await page
          .getByRole("button", { name: "Project: Maze" })
          .waitFor({ timeout: 5_000 })
        assert.equal(
          await page.getByRole("button", { name: "Project: Maze" }).count(),
          1,
          "the project pill names the chip's project",
        )
        assert.equal(
          await page.getByRole("radiogroup").count(),
          0,
          "and the project picker's sheet is nowhere on screen",
        )
        await shot("code-new")
        pass(`${look}: code is one pane, New session opens on the chip's project`)
      }

      // Research.
      await page.goto(`${app}/research`)
      await page.getByText("How transformers work").first().waitFor({ timeout: 15_000 })
      if (panes === 2) {
        await page.waitForURL("**/research/*", { timeout: 5_000 })
        // The panes settle a frame or two after the redirect, as the meeting's do: the sidebar's own
        // answer is read asynchronously, so the mission can be drawn once as a phone's before the
        // list comes beside it. What "beside it" means is the settled screen — the list in its lane
        // and no Back to Research in the mission's header — so both are waited for rather than
        // caught mid-paint.
        await until(
          async () => {
            const lane = page.locator('[data-slot="list-lane"]')
            if ((await lane.count()) !== 1) return false
            const width = await lane.evaluate((element) => element.getBoundingClientRect().width)
            return (
              width > 0 &&
              width < 600 &&
              (await itemTitle(page)) !== "" &&
              (await page.getByRole("button", { name: "Back to Research" }).count()) === 0
            )
          },
          5_000,
          "the mission drawn beside its list, no Back to Research in its header",
        )
        await shot("research")
        const first = page.url()
        await page.getByRole("button", { name: /What kidneys do/ }).click()
        await page.waitForURL((url) => url.href !== first)
        const last = page.url()
        await page.waitForFunction(
          ([key, id]) => localStorage.getItem(key) === id,
          ["gots:last-research", last.split("/").at(-1)],
        )
        await page.goto(`${app}/research`)
        await page.waitForURL(last, { timeout: 5_000 })
        // New research asks in the item pane, beside the list.
        await page.getByRole("button", { name: "New research" }).click()
        await page.getByRole("textbox", { name: "What to research" }).waitFor({ timeout: 5_000 })
        assert.equal(new URL(page.url()).pathname, "/research")
        await shot("research-new")
        pass(`${look}: research list beside the mission, New research asks beside it`)
      } else {
        assert.equal(new URL(page.url()).pathname, "/research", "stays on the list")
        await page.getByRole("textbox", { name: "What to research" }).waitFor()
        await shot("research")
        pass(`${look}: research is one pane`)
      }
    },
    { viewport: { width, height: width < 768 ? 844 : 900 } },
  )
}

const real = errors.filter((e) => !/Failed to load resource|CORS policy/.test(e))
assert.deepEqual(real, [], "no console errors")
pass("no console errors")
