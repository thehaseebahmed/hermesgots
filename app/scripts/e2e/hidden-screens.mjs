// Developer's **Hide Chat, Projects and Code**, on by default: a fresh device draws the smaller app —
// no Chat, Projects or Code row, a visit to /chat, /projects or /code landing Home, and a chat's way
// back naming the tree. Turning the switch off brings all three back. At 390 and 1024px, light and
// dark.
import { app, assert, flow, pass } from "./lib.mjs"

for (const [width, dark] of [
  [390, false],
  [1024, true],
]) {
  await flow(
    `hidden-screens-${width}${dark ? "-dark" : ""}`,
    async ({ page, seed, shot, until }) => {
      // A chat of the bot's, so a chat screen has something to draw and a way back to name.
      await seed([{ id: "hidden-chat", title: "A kept chat" }])
      // The flow library's device turns the switch off so the other flows drive the three screens;
      // this one takes the field back out, so the app draws what a fresh install meets.
      await page.evaluate(async () => {
        const { db, saveSettings } = await import("/src/lib/db.ts")
        await saveSettings({ developer: true })
        const row = await db.settings.get("settings")
        delete row.hideListScreens
        await db.settings.put(row)
      })
      await page.goto(`${app}/settings/developer`)
      const toggle = page.getByRole("switch", { name: "Hide Chat, Projects and Code" })
      await toggle.waitFor({ timeout: 15_000 })
      assert.equal(
        await toggle.getAttribute("aria-checked"),
        "true",
        "on by default: the row never wrote it",
      )
      await shot("1-default")

      // The three addresses land Home, one replace each, and Home draws its tree (or, at the split
      // width, the item lane it keeps beside it).
      const tree = page.locator('[data-slot="home-agents"], [data-slot="home-pane-empty"]').first()
      for (const path of ["/chat", "/projects", "/code"]) {
        await page.goto(`${app}${path}`)
        await page.waitForURL((url) => url.pathname === "/", { timeout: 10_000 })
        await tree.waitFor({ timeout: 15_000 })
      }
      pass(`${width}: the three list screens' addresses land Home by default`)
      await shot("2-home")

      // The sidebar draws Home and no list screen's row (the drawer is closed on a phone).
      if (width >= 1024) {
        const sidebar = page.getByRole("navigation", { name: "Main" })
        for (const name of ["Chat", "Projects", "Code"])
          assert.equal(
            await sidebar.getByRole("link", { name, exact: true }).count(),
            0,
            `no ${name} row`,
          )
      }

      // A chat's way back names the tree it lands on, and the screen is whole: its bar and the
      // composer under the thread.
      await page.goto(`${app}/c/hidden-chat`)
      const back = page.getByRole("button", { name: "Back to Home" })
      await back.waitFor({ timeout: 15_000 })
      await page.getByRole("textbox").last().waitFor({ timeout: 15_000 })
      await shot("3-chat")
      await back.click()
      await page.waitForURL((url) => url.pathname === "/", { timeout: 10_000 })
      await tree.waitFor({ timeout: 15_000 })
      pass(`${width}: a chat's way back is the tree`)

      // Turning it off draws the three back: the rows, and Chat's own list at its address.
      await page.goto(`${app}/settings/developer`)
      await toggle.waitFor({ timeout: 15_000 })
      await toggle.click()
      await until(
        async () => (await toggle.getAttribute("aria-checked")) === "false",
        10_000,
        "the switch to read off",
      )
      if (width >= 1024) {
        const sidebar = page.getByRole("navigation", { name: "Main" })
        for (const name of ["Chat", "Projects", "Code"])
          assert.equal(
            await sidebar.getByRole("link", { name, exact: true }).count(),
            1,
            `the ${name} row is back`,
          )
      }
      await page.goto(`${app}/chat`)
      await page.locator('[data-slot="chat-rows"]').waitFor({ timeout: 15_000 })
      assert.equal(new URL(page.url()).pathname, "/chat", "Chat's address draws again")
      await shot("4-off")
      pass(`${width}: turning the switch off brings Chat, Projects and Code back`)
    },
    { viewport: { width, height: width < 768 ? 844 : 900 }, dark },
  )
}
