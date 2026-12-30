// A markdown file is a note: a session's library row tapped in a browser reads it in the app's own
// Previewer, drawn as the markdown it is, with Download in the bar — and the words came through the
// URL the host signed rather than a tab the platform opened. A note longer than the pane scrolls
// inside it rather than running past its foot, and the Previewer takes the whole screen at every
// width, so a phone's and a laptop's legs draw the same surface over the drawer it was opened from,
// in both themes. Escape closes it and the library is where the reader left it.
//
// What only a browser can say: the note's markdown is fetched from a signed URL answered `200` with a
// `text/markdown` body, painted by a real renderer, and scrolled in a box a DOM without layout cannot
// measure. The tiers under this one fake the fetch and have no sizes.
import { app, assert, flow, pass, runId } from "./lib.mjs"

const FOLDER = "log-cleanup"
const NOTE = "cleanup-report.md"

await flow("note", async ({ page, seed, send, shot }) => {
  const id = `note-${runId()}`
  await seed([{ id, title: "Read the cleanup report", projectId: "p_1a2b3c4d" }])

  // The note's own words, as the host served them, and the status it answered with.
  const fetched = []
  page.on("response", (response) => {
    const url = new URL(response.url())
    if (!url.pathname.endsWith("/plugins/gots/media")) return
    if (!(url.searchParams.get("path") ?? "").endsWith(NOTE)) return
    fetched.push({ status: response.status(), type: response.headers()["content-type"] ?? "" })
  })

  // A session files its library as it works, so it is sent one turn first — the pill counts what it
  // filed, and the drawer lists it.
  await page.goto(`${app}/c/${id}`)
  await send("read the cleanup report")
  const pill = page.getByRole("button", { name: /^Outputs \(\d+\)$/ })
  await pill.waitFor({ timeout: 30_000 })
  await pill.click()
  const drawer = page.getByRole("dialog")
  await drawer.getByRole("tab", { name: "Library" }).click()
  await drawer.getByText(FOLDER, { exact: true }).waitFor({ timeout: 15_000 })
  await drawer.getByText(FOLDER, { exact: true }).click()

  const note = page.locator('[data-slot="note"]')
  const pane = page.locator('[data-slot="previewer-note"]')
  // The file the drawer lists, as its own row, is the one the note is opened from. A sheet that was
  // dismissed and drawn again mounts folded, so the folder is opened again where its row is missing.
  const row = drawer.getByRole("button", { name: NOTE })
  const open = async () => {
    await drawer.getByText(FOLDER, { exact: true }).waitFor({ timeout: 15_000 })
    if ((await row.count()) === 0) await drawer.getByText(FOLDER, { exact: true }).click()
    await row.click()
    await note.waitFor({ timeout: 20_000 })
  }
  const close = async () => {
    await page.keyboard.press("Escape")
    await note.waitFor({ state: "detached", timeout: 5_000 })
  }

  await open()
  assert.equal(
    await note.getByRole("heading", { name: "A note the mock host keeps" }).count(),
    1,
    "the note's markdown is drawn as a heading, not left as its source",
  )
  assert.equal(await note.getByRole("listitem").count(), 2, "and its list as a list")
  assert.equal(
    await page.getByRole("button", { name: "Download" }).count(),
    1,
    "Download stands in the Previewer's bar, for a note alone",
  )
  assert.equal(
    await page.getByText("# A note the mock host keeps").count(),
    0,
    "no markdown source on screen",
  )
  assert.deepEqual(
    fetched.map((one) => one.status),
    [200],
    "the note's words were fetched once, from the URL the host signed",
  )
  assert.match(fetched[0].type, /text\/markdown/, `served as markdown (${fetched[0].type})`)
  await shot("note")
  await close()
  assert.equal(
    await drawer.getByText(FOLDER, { exact: true }).count(),
    1,
    "the library the note was opened from is where it was",
  )
  pass("a session's note read in the app, drawn as markdown, fetched through the host's signed URL")

  // A note at a phone's width and a laptop's, in both themes: the Previewer takes the whole screen at
  // every width, as it does for every file it draws.
  for (const { look, width, height, dark } of [
    { look: "note-phone", width: 390, height: 844, dark: false },
    { look: "note-phone-dark", width: 390, height: 844, dark: true },
    { look: "note-laptop", width: 1024, height: 900, dark: false },
    { look: "note-laptop-dark", width: 1024, height: 900, dark: true },
  ]) {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ colorScheme: dark ? "dark" : "light" })
    await open()
    assert.equal(
      await note.getByRole("heading", { name: "A note the mock host keeps" }).count(),
      1,
      `the note drawn at ${width}px${dark ? ", in the dark" : ""}`,
    )
    await shot(look)
    await close()
  }
  await page.emulateMedia({ colorScheme: "light" })

  // A note longer than the pane scrolls inside it, with the bar standing over it, rather than running
  // past the Previewer's foot. The mock's note is longer than a phone's pane.
  await page.setViewportSize({ width: 390, height: 844 })
  await open()
  const box = await pane.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    return {
      scrollable: el.scrollHeight > el.clientHeight + 8,
      footInside: rect.bottom <= window.innerHeight + 1,
    }
  })
  assert.equal(box.scrollable, true, "a long note scrolls in its own pane")
  assert.equal(box.footInside, true, "and its pane stops inside the screen")
  await pane.evaluate((el) => el.scrollTo(0, el.scrollHeight))
  assert.equal(await page.evaluate(() => window.scrollY), 0, "the page behind never scrolls")
  await shot("note-long")
  await close()
  pass("a note longer than the pane scrolls inside it, and the page behind it holds still")
})
