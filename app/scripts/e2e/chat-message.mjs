// A bare Enter in a composer is the browser's own default action, which this flow proves,
// so it runs in a browser (ADR 0019).
import { assert, app, flow, pass } from "./lib.mjs"

await flow("chat-message", async ({ page, profileId, until, shot }) => {
  await page.goto(`${app}/chat`)
  const chats = () =>
    page.evaluate(async () => {
      const { db } = await import("/src/lib/db.ts")
      // A room the mock syncs in is a conversation too: what the press may not make is a chat.
      return db.conversations.filter((one) => !one.room && !one.main).count()
    })
  const before = await chats()
  await page.getByRole("button", { name: "New", exact: true }).click()
  await page.getByRole("button", { name: "New chat", exact: true }).click()
  await page.waitForURL("**/new", { timeout: 15_000 })
  const composer = page.getByLabel("Message", { exact: true })
  await composer.waitFor({ timeout: 15_000 })
  assert.equal(await chats(), before, "the press makes no chat")

  await composer.fill("a first line")
  await composer.press("Enter")
  assert.equal(await composer.inputValue(), "a first line\n", "Enter inserted a line, not a send")
  assert.equal(new URL(page.url()).pathname, "/new", "and no chat was started")
  assert.equal(await chats(), before, "nothing was said")

  await composer.fill("sent by the chord")
  await composer.press("Control+Enter")
  await page.waitForURL("**/c/**", { timeout: 15_000 })
  const started = new URL(page.url()).pathname
  await page.getByText("sent by the chord").first().waitFor({ timeout: 15_000 })
  assert.equal(await composer.inputValue(), "", "the chord sent, so the field let the words go")
  const reply = await until(
    async () => {
      const replies = await page
        .locator('[data-slot="message"][data-align="start"] [data-slot="markdown"]')
        .allTextContents()
      const last = replies.at(-1)?.trim()
      return last && last.length > 0 ? last : null
    },
    20_000,
    "the reply to finish",
  )
  assert.ok(reply.length > 0, "the reply has text")
  await shot("reply")

  await page.goto(`${app}/chat`)
  await page.locator(`main ul a[href="${started}"]`).first().waitFor({ timeout: 15_000 })
  pass(`a new chat sent its message and got a ${reply.length}-character reply`)
})
