// Home (ADR 0234): the tree of rooms, agents and their work at `/`. A seeded bot stands as one agent
// under the Agents heading, collapsed on a first visit; its arrow unfolds its projects alphabetically
// and then its chats by recent activity, an unread chat wearing the dot where its age would stand; a
// project's row is the way to the project, and its arrow unfolds the open sessions under it. Every
// row's icon leads it at one measure — the alert for a wait, the pin where the reader pinned it, the
// pull request's arrow where one is green, and the dotted circle where nothing is doing anything —
// while the news dot keeps the app's one marker's own size. Then a search opens the branch it matched
// in, and a session opened from a project the tree unfolded keeps the tree in the lane, its row marked
// there. Everything here is order, placement and a press — the geometry a DOM without layout cannot
// measure — so the phone, the tablet and the laptop are walked, light and dark.
import { app, assert, flow, pass, rowsStandApart } from "./lib.mjs"

const agents = '[data-slot="home-agents"] > li'
const threads = '[data-slot="home-threads"] > li'
const folders = '[data-slot="home-folders"] > li'
const sessions = '[data-slot="home-sessions"] > li'

/** A folder's own link, not the session links nested under it. */
const folderNames = (page) =>
  page
    .locator('[data-slot="home-folders"] > li > div > a')
    .evaluateAll((rows) => rows.map((row) => row.textContent?.trim() ?? ""))

async function drive({ page, seed, until, shot }) {
  const now = Date.now()
  await seed([
    { id: "home-new", title: "Newer chat", createdAt: now - 9_000, updatedAt: now },
    { id: "home-old", title: "Older chat", createdAt: now - 10_000, updatedAt: now - 5_000 },
    { id: "home-pin", title: "Pinned chat", pinned: true, createdAt: now - 15_000, updatedAt: now - 12_000 },
    // The bot's Main: no row of the tree, and the conversation a two-pane width opens when this
    // device drew none (ADR 0240).
    {
      id: "home-main",
      title: "Bot Chat",
      main: true,
      createdAt: now - 30_000,
      updatedAt: now - 30_000,
    },
    {
      id: "home-session",
      title: "Fix the walls",
      projectId: "p_1a2b3c4d",
      createdAt: now - 20_000,
      updatedAt: now - 1_000,
    },
    {
      id: "home-ready",
      title: "Green pull request",
      projectId: "p_1a2b3c4d",
      createdAt: now - 30_000,
      updatedAt: now - 25_000,
      prs: [
        {
          repo: "mock-user/gots",
          number: 12,
          title: "Raise the walls",
          state: "open",
          checks: "success",
          url: null,
          at: now - 20_000,
        },
      ],
    },
    {
      id: "home-wait",
      title: "Waiting on a plan",
      projectId: "p_1a2b3c4d",
      createdAt: now - 40_000,
      updatedAt: now - 35_000,
      planPending: true,
    },
  ])
  // Read before its newest word, so the chat is news and its row wears the dot.
  await page.evaluate(async () => {
    const { acknowledgeRead } = await import("/src/lib/read-state.ts")
    acknowledgeRead("home-new", Date.now() - 60_000)
    // The session, too: a folder's count is the unread work under it.
    acknowledgeRead("home-session", Date.now() - 5_000)
  })
  await page.goto(`${app}/`)
  await until(async () => (await page.locator(agents).count()) === 1, 20_000, "the agent")

  // A width that holds two panes opens the conversation the bot was last in beside the tree — its
  // Main, on a device that has drawn none — rather than an empty pane; a single pane opens nothing
  // and stays on Home's own address (ADR 0240).
  const wide = (page.viewportSize()?.width ?? 0) >= 1280
  if (wide) {
    await until(
      async () => new URL(page.url()).pathname === "/c/home-main",
      20_000,
      "the bot's Main beside the tree",
    )
    assert.equal(
      await page.locator('[data-slot="list-lane"] [data-slot="home-hosts"]').count(),
      1,
      "and the tree keeps its lane",
    )
  } else {
    assert.equal(new URL(page.url()).pathname, "/", "a single pane opens nothing over the tree")
  }

  // The Agent heading names the section, and a Rooms heading stands only over the rooms it holds.
  assert.equal(await page.getByRole("heading", { name: "Agents" }).count(), 1, "the Agents heading")
  const rooms = await page.locator('[data-slot="home-rooms"] > li').count()
  assert.equal(
    await page.getByRole("heading", { name: "Rooms" }).count(),
    rooms ? 1 : 0,
    "the Rooms heading stands only where it holds a row",
  )
  assert.equal(
    await page.locator('[data-slot="home-agent-body"]').count(),
    0,
    "a first visit opens every agent collapsed",
  )
  await shot("collapsed")

  // The arrow unfolds it: projects first, alphabetical, then chats by the last activity they had.
  await page.locator('button[aria-label^="Expand "]').first().click()
  await until(async () => (await page.locator(folders).count()) > 0, 10_000, "the folders")
  const listed = await folderNames(page)
  assert.deepEqual(listed, [...listed].sort((a, b) => a.localeCompare(b)), "projects alphabetically")
  assert.ok(listed.includes("Gots"), `the bot's own project stands (${listed.join(", ")})`)

  // The rows settle as the list's tail reads land, so the order is waited for rather than caught —
  // with the room the agent row's own read takes on a cold device. The ladder puts the pinned chat
  // first; the two chats under it are read inside one band, where the clock decides (`test-chat-list`
  // holds that order, with clocks a device cannot move).
  await until(
    async () => {
      const rows = await page.locator(threads).allTextContents()
      return rows.length === 3 && (rows[0] ?? "").includes("Pinned chat")
    },
    20_000,
    "the pinned chat leading the chats",
  )
  const chatRows = await page.locator(threads).allTextContents()
  assert.ok(chatRows[0]?.includes("Pinned chat"), `the pinned chat leads (${chatRows[0]})`)
  assert.deepEqual(
    [chatRows[1], chatRows[2]].map((one) => (one ?? "").includes("Newer chat") ? "newer" : "older").sort(),
    ["newer", "older"],
    "and both chats under it are the ones seeded",
  )
  const rowOf = (text) => page.locator(threads).filter({ hasText: text })
  assert.equal(
    await rowOf("Newer chat")
      .locator('[data-slot="home-lead"] [data-unread]')
      .count(),
    1,
    "the unread chat leads with the dot",
  )
  // Every icon is the loader's own measure: the dotted circle where the row is at rest, the pin
  // where the reader pinned it, and the pull request's arrow where one is green.
  const sizeOf = async (mark) => {
    const box = await mark.boundingBox()
    return box ? [Math.round(box.width), Math.round(box.height)] : null
  }
  /**
   * A mark's 16px, waited for: a row mounts as the tree draws and as its own tail reads land, so a
   * first frame can catch a glyph a beat before it is laid out — the flow waits rather than catches,
   * as it does for the rows' order.
   */
  const sized = (mark, label) =>
    until(
      async () => {
        const box = await sizeOf(mark)
        return box?.[0] === 16 && box?.[1] === 16
      },
      5_000,
      label,
    )
  const idle = rowOf("Older chat").locator('[data-slot="home-lead"] [data-slot="home-idle"]')
  const pin = rowOf("Pinned chat").locator('[data-slot="home-lead"] [data-slot="home-pinned"]')
  assert.equal(await idle.count(), 1, "a chat at rest leads with the dotted circle")
  assert.equal(await pin.count(), 1, "a pinned chat leads with the pin, in its place")
  assert.equal(
    await rowOf("Pinned chat").locator('[data-slot="home-lead"] [data-slot="home-idle"]').count(),
    0,
    "and the dotted circle gives way to it",
  )
  await sized(idle, "the dotted circle at the loader's 16px")
  await sized(pin, "and the pin drawn at the same measure")
  assert.equal(
    await rowOf("Pinned chat").locator('[data-slot="row-when"]').count(),
    1,
    "and keeps its age at the end",
  )
  assert.equal(
    await rowOf("Older chat").locator('[data-slot="row-when"]').count(),
    1,
    "and a read chat keeps its age",
  )
  assert.equal(
    ((await rowOf("Older chat").locator('[data-slot="row-when"]').textContent()) ?? "").trim(),
    "<1m",
    "the age in the tree's short hand",
  )
  assert.equal(
    ((await page.locator('[data-slot="home-unread-count"]').first().textContent()) ?? "").trim(),
    "2 unread",
    "the agent's unread count, before its fold",
  )
  const counts = await page.locator('[data-slot="home-agent-counts"]').first().textContent()
  assert.match(counts ?? "", /\d+ Projects?, \d+ Threads?/, `the agent says its work (${counts})`)
  await shot("expanded")

  // The folder's arrow unfolds the open sessions it holds; its own row is the way to the project.
  await page.locator('button[aria-label="Expand Gots"]').click()
  await until(async () => (await page.locator(sessions).count()) === 3, 10_000, "the sessions")
  // The ladder holds the folder too: the session a plan waits on, then the one a green pull request
  // left, then the one at rest.
  const sessionRows = await page.locator(sessions).allTextContents()
  assert.ok(sessionRows[0]?.includes("Waiting on a plan"), `the waiting session leads (${sessionRows[0]})`)
  assert.ok(sessionRows[1]?.includes("Green pull request"), `then the ready one (${sessionRows[1]})`)
  assert.ok(sessionRows[2]?.includes("Fix the walls"), `and the one at rest last (${sessionRows[2]})`)
  assert.equal(
    await page
      .locator(sessions)
      .filter({ hasText: "Fix the walls" })
      .locator("a")
      .getAttribute("href"),
    "/c/home-session",
    "and a press opens it at its chat's address",
  )
  // A session a green pull request left leads with its arrow, in place of the dotted circle, and at
  // the same measure as every other mark.
  const arrow = page
    .locator(sessions)
    .filter({ hasText: "Green pull request" })
    .locator('[data-slot="home-lead"] [data-slot="home-ready"]')
  assert.equal(await arrow.count(), 1, "a ready session leads with its pull request's arrow")
  await sized(arrow, "at the loader's own measure")
  // A session a plan waits on leads with the alert, at that measure too — the glyph that used to be
  // drawn larger than the loader.
  const alert = page
    .locator(sessions)
    .filter({ hasText: "Waiting on a plan" })
    .locator('[data-slot="home-lead"] [data-slot="home-waiting"]')
  assert.equal(await alert.count(), 1, "a waiting session leads with the alert")
  await sized(alert, "drawn at the loader's 16px")
  assert.equal(
    await page
      .locator(sessions)
      .filter({ hasText: "Green pull request" })
      .locator('[data-slot="home-lead"] [data-slot="home-idle"]')
      .count(),
    0,
    "in place of the dotted circle",
  )
  assert.equal(
    ((await page
      .locator(`${folders}`)
      .filter({ hasText: "Gots" })
      .locator('[data-slot="home-unread-count"]')
      .textContent()) ?? "").trim(),
    "1 unread",
    "and the folder counts its unread session, before its fold",
  )
  const projectHref = await page
    .locator(`${folders}`)
    .filter({ hasText: "Gots" })
    .locator("a")
    .first()
    .getAttribute("href")
  assert.ok(projectHref?.startsWith("/projects/"), `the folder opens the project (${projectHref})`)
  await shot("sessions")

  // Each list's own rows, not the rows of a list folded open inside it: one measured per item.
  for (const slot of ["home-rooms", "home-agents", "home-folders", "home-threads", "home-sessions"]) {
    const items = await page.locator(`[data-slot="${slot}"] > li`).count()
    const drawn = await rowsStandApart(page, slot, `[data-slot="${slot}"] > li > [data-list-row]`)
    assert.equal(drawn, items, `every ${slot} item is a measured row`)
  }
  assert.ok((await page.locator('[data-slot="home-threads"] > li').count()) > 0, "the tree drew rows")

  // Search opens the branch it matched in, and clearing it gives the reader's own arrangement back.
  // From the laptop width the field stands in the bar rather than the foot, so there is no toggle.
  if (!wide) await page.locator("[data-search-toggle]").click()
  await page.locator("#chats-search").fill("maze")
  await until(
    async () =>
      (await folderNames(page)).length === 1 && (await page.locator(threads).count()) === 0,
    5_000,
    "the search's branch",
  )
  assert.deepEqual(await folderNames(page), ["Maze"], "the matched folder")
  assert.equal(await page.locator(threads).count(), 0, "and no chat that did not answer")
  await page.locator("#chats-search").fill("")
  await until(async () => (await page.locator(folders).count()) > 1, 5_000, "every folder again")
  await shot("search")

  // A start made from Home is Home's item: the tree keeps the lane while the chat the first send
  // makes stands beside it, rather than the Chat list whose record holds it (ADR 0236, amended
  // 2026-12-09). Only the split width has a lane to keep.
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    // A fresh Home, so the search the last step left open is no part of this press.
    await page.goto(`${app}/`)
    await until(async () => (await page.locator(agents).count()) === 1, 20_000, "the tree again")
    // Two panes need the sidebar as a rail at this width, and the reader asks for it with a press.
    const collapse = page.getByRole("button", { name: "Collapse sidebar" })
    if (await collapse.count()) await collapse.click()
    await until(
      async () => (await page.locator('[data-slot="list-lane"]').count()) === 1,
      10_000,
      "Home's lane",
    )
    await page.locator("[data-new-menu]").click()
    const picks = page.locator("[data-picks]")
    await until(
      async () =>
        (await picks.getAttribute("aria-hidden")) === "false" &&
        !(await picks.evaluate((el) => el.hasAttribute("inert"))),
      5_000,
      "the foot's picks",
    )
    await page.getByRole("button", { name: "New chat", exact: true }).click({ timeout: 15_000 })
    await page.waitForURL("**/new", { timeout: 15_000 })
    const composer = page.getByLabel("Message", { exact: true })
    const send = page.getByRole("button", { name: "Send", exact: true })
    await composer.waitFor({ timeout: 15_000 })
    // The screen is re-keyed when the tree's reads land, which empties the field, so the words and the
    // press are one act: typed again and sent, until the address is the chat's. The chord carries no
    // pointer, so a control mid-transition at a wide width cannot swallow the press.
    await until(
      async () => {
        await composer.fill("Where do I start?")
        if (await send.isDisabled()) return false
        await composer.press("Control+Enter")
        return page.url().includes("/c/")
      },
      25_000,
      "the chat the start makes",
    )
    await page.getByText("Where do I start?").first().waitFor({ timeout: 15_000 })
    assert.equal(
      (await page.locator('[data-slot="list-lane"] [data-slot="header-title"]').textContent())?.trim(),
      "Home",
      "the tree keeps the lane beside the chat it started",
    )
    assert.equal(
      await page.locator('[data-slot="list-lane"] [data-slot="home-hosts"]').count(),
      1,
      "and the lane draws the tree, not the Chat list",
    )
    await shot("start")
    // The lane is proven; the chat is put away so the tree the next variant walks is the seeded one.
    await page.getByRole("button", { name: "Chat options" }).click()
    await page.getByRole("menuitem", { name: "Archive" }).click()
    await until(
      async () =>
        !(await page.locator(threads).allTextContents()).some((one) =>
          one.includes("Where do I start"),
        ),
      10_000,
      "the started chat put away",
    )
  }

  // A session opened from a project the tree opened stays in the tree's lane (ADR 0236): the project
  // is the tree's item, so its own panel's rows carry the tree's tag — the session lands beside the
  // tree, with the row the reader pressed marked in it, never beside the Code list whose record holds
  // the session. Only a width with a lane has one to keep.
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    await page.goto(`${app}/`)
    await until(
      async () => (await page.locator(agents).count()) === 1,
      20_000,
      "the tree once more",
    )
    const collapse = page.getByRole("button", { name: "Collapse sidebar" })
    if (await collapse.count()) await collapse.click()
    await until(
      async () => (await page.locator('[data-slot="list-lane"]').count()) === 1,
      10_000,
      "Home's lane again",
    )
    const open = page.getByRole("button", { name: "Expand Test bot" })
    if (await open.count()) await open.click()
    await until(async () => (await page.locator(folders).count()) > 0, 10_000, "the folders again")
    const folder = page.locator(`${folders}`).filter({ hasText: "Gots" })
    if (!(await folder.count())) {
      await page.locator('button[aria-label="Expand Gots"]').click()
      await until(async () => (await page.locator(sessions).count()) > 0, 10_000, "the sessions")
    }
    await page.locator(`${folders}`).filter({ hasText: "Gots" }).locator("a").first().click()
    await page.waitForURL("**/projects/**", { timeout: 15_000 })
    const row = page.locator('[data-slot="item-lane"] a[href="/c/home-session"]')
    await row.waitFor({ timeout: 15_000 })
    await row.click()
    await until(
      async () => new URL(page.url()).pathname === "/c/home-session",
      15_000,
      "the session the project's panel opened",
    )
    // The tree's own marking lands with its next render, so it is waited for rather than caught (as
    // the rows' order is above) — and the row it marks is the tree's, since only the tree draws a
    // session under `home-sessions`.
    const marked = page.locator(`${sessions} a[href="/c/home-session"][aria-current="page"]`)
    await until(
      async () => (await marked.count()) === 1,
      10_000,
      "the tree to keep its lane and mark the session's row",
    )
    assert.equal(
      await page.locator('[data-slot="list-lane"] [data-slot="home-hosts"]').count(),
      1,
      "the lane draws the tree, not the Code list",
    )
    await shot("session-from-project")
  }
}

for (const { width, dark } of [
  { width: 390, dark: false },
  { width: 390, dark: true },
  { width: 768, dark: false },
  { width: 1024, dark: false },
  { width: 1024, dark: true },
  { width: 1280, dark: false },
  { width: 1280, dark: true },
]) {
  await flow(`home-${width}${dark ? "-dark" : ""}`, drive, {
    viewport: { width, height: width === 390 ? 844 : 768 },
    dark,
    ...(width === 390 ? { touch: true } : {}),
  })
}

pass(
  "Home draws Agents and Rooms headings only where they hold something, unfolds an agent into its projects alphabetically, orders its chats and a folder's sessions pinned first, then what waits, what a green pull request left, what runs and what rests, leads an unread chat with the dot, a pinned one with its pin, a waiting session with the alert and a ready one with its pull request's arrow — every icon at the loader's 16px — keeps each row's short age at the end, says each agent's project and thread counts with the unread count before its fold, opens a project and its open sessions, reveals a search's match, keeps the tree in the lane beside a chat started from its own foot and beside a session a project it unfolded opened (marking that session's row) — and at a two-pane width opens the bot's Main beside the tree while a single pane opens nothing",
)
