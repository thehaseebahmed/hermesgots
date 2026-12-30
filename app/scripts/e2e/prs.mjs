// The project's Pull requests tab: a session that shipped a pull request lists it, a host that
// can't reach GitHub leaves the tab as it was — the batch names that session unread, so the app
// keeps the pull requests it already knows instead of storing "no pull requests" over them (see
// plugin/github.py's `strict` and the batch route's `unread`) — and a merge that landed after its
// session closed still leaves Open on the next look, because the tab asks a closed session's live
// pull request on its own route.
import { app, assert, flow, mock, pass, runId } from "./lib.mjs"

await flow("prs", async ({ page, profileId, seed, send, stored, until, shot }) => {
  // A run that failed mid-way leaves the mock failing; every run starts from a host that answers.
  await fetch(`${mock}/__mock/prs`, { method: "POST", body: JSON.stringify({ fail: false }) })
  // The batch reads the screen makes, as the host answered them.
  const batches = []
  page.on("response", async (response) => {
    if (!response.url().includes("/prs?session=")) return
    await response.json().then((body) => batches.push(body), () => undefined)
  })
  const project = `${app}/projects/${profileId}/p_1a2b3c4d`

  // A session that ships: its pull request lists in the project's Pull requests tab.
  const shipped = `prs-ship-${runId()}`
  await seed([{ id: shipped, title: "Rotate the logs", projectId: "p_1a2b3c4d" }])
  await page.goto(`${app}/c/${shipped}`)
  await send("ship it")
  await until(
    async () => (await stored(shipped))?.length,
    30_000,
    "the shipped pull request to arrive",
  )
  await page.goto(project)
  await page.getByRole("tab", { name: "Pull requests" }).click()
  await page.locator("main").getByText("#27").waitFor({ timeout: 15_000 })
  await shot("shipped")
  pass("a shipped pull request lists in the project's Pull requests tab")

  // A host that can't reach GitHub: the read answers with the session unread, and what the app
  // already knows stays. The failure goes on first, so no read of the new session can answer an
  // empty list meanwhile.
  const known = `prs-known-${runId()}`
  await fetch(`${mock}/__mock/prs`, { method: "POST", body: JSON.stringify({ fail: true }) })
  await seed([{ id: known, title: "A session with a pull request", projectId: "p_1a2b3c4d" }])
  // The batch names the session by the id the host knows it by, never the chat's: the wire carries
  // `hermesSessionId`, which the seed minted.
  const knownSession = await page.evaluate(async (id) => {
    const { db } = await import("/src/lib/db.ts")
    return (await db.conversations.get(id))?.hermesSessionId
  }, known)
  await page.evaluate(async (id) => {
    const { db } = await import("/src/lib/db.ts")
    await db.conversations.update(id, {
      worktree: {
        branch: "hermes/prs-known",
        repos: [{ name: "mock-user/other", branch: "hermes/prs-known" }],
        instructions: "",
      },
      prs: [
        {
          repo: "mock-user/other",
          number: 91,
          title: "A pull request from an earlier read",
          state: "open",
          checks: "success",
          url: "https://github.com/mock-user/other/pull/91",
          // Older than the screen's freshness window, so opening the project reads again.
          at: Date.now() - 120_000,
        },
      ],
    })
  }, known)
  batches.length = 0
  await page.goto(project)
  await until(
    async () => batches.some((batch) => batch.unread.includes(knownSession)),
    20_000,
    "the batch naming the session it couldn't read",
  )
  assert.equal(
    (await stored(known))?.length,
    1,
    "a failed read must not empty the session's pull requests",
  )
  await page.getByRole("tab", { name: "Pull requests" }).click()
  await page.locator("main").getByText("#91").waitFor({ timeout: 15_000 })
  assert.equal(
    await page.getByText("No pull requests yet").count(),
    0,
    "the tab must not claim there are none",
  )
  await shot("github-unreachable")
  await fetch(`${mock}/__mock/prs`, { method: "POST", body: JSON.stringify({ fail: false }) })
  pass("a host that can't reach GitHub keeps the pull requests the app already knows")

  // A merge that lands after its session closed. The host has merged it and the session is done, so
  // the list never reads the row again; the tab asks it on its own route and the pull request leaves
  // Open. The device is put in the state a merge landing after the close leaves behind: closed, with
  // its pull request still held Open and older than the tab's freshness.
  const held = `prs-held-${runId()}`
  await seed([{ id: held, title: "A session that shipped and closed", projectId: "p_1a2b3c4d" }])
  await page.goto(`${app}/c/${held}`)
  await send("ship it")
  await until(
    async () => (await stored(held))?.length,
    30_000,
    "the shipped pull request to arrive",
  )
  await send("merge it")
  await until(
    async () => (await stored(held))?.some((pr) => pr.state === "merged"),
    30_000,
    "the merge to land",
  )
  const merged = (await stored(held)).find((pr) => pr.state === "merged")
  await page.evaluate(
    async ({ id, number }) => {
      const { db } = await import("/src/lib/db.ts")
      const chat = await db.conversations.get(id)
      await db.conversations.update(id, {
        resolvedAt: chat.resolvedAt ?? Date.now(),
        prs: chat.prs.map((pr) =>
          pr.number === number
            ? { ...pr, state: "open", checks: "success", at: Date.now() - 120_000 }
            : pr,
        ),
      })
    },
    { id: held, number: merged.number },
  )
  const done = page.locator('section[aria-label="Done"]')
  await page.goto(project)
  await page.getByRole("tab", { name: "Pull requests" }).click()
  await done.getByText(`#${merged.number}`).waitFor({ timeout: 15_000 })
  assert.equal(
    await page.locator('section[aria-label="Open"]').getByText(`#${merged.number}`).count(),
    0,
    "the merged row must not still be drawn under Open",
  )
  assert.equal(
    (await stored(held)).find((pr) => pr.number === merged.number)?.state,
    "merged",
    "the tab's own read must store the merge",
  )
  await shot("closed-session-merge")
  pass("a merge that landed after its session closed leaves Open")

  // A project's history is every merge it ever shipped. The tab keeps the week's — the one a reader
  // still works from — says where the rest are, and cuts nothing that hasn't finished.
  const thisWeek = `prs-week-${runId()}`
  const lastMonth = `prs-month-${runId()}`
  await seed([
    { id: thisWeek, title: "Merged this week", projectId: "p_1a2b3c4d" },
    { id: lastMonth, title: "Merged last month", projectId: "p_1a2b3c4d" },
  ])
  await page.evaluate(
    async ({ thisWeek, lastMonth }) => {
      const { db } = await import("/src/lib/db.ts")
      const day = 24 * 60 * 60_000
      for (const [id, daysAgo, number] of [
        [thisWeek, 2, 41],
        [lastMonth, 30, 42],
      ]) {
        await db.conversations.update(id, {
          resolvedAt: Date.now(),
          prs: [
            {
              repo: "mock-user/gots",
              number,
              title: `Merged ${number === 41 ? "this week" : "last month"}`,
              state: "merged",
              checks: null,
              url: `https://github.com/mock-user/gots/pull/${number}`,
              at: Date.now() - 120_000,
              mergedAt: Date.now() - daysAgo * day,
            },
          ],
        })
      }
    },
    { thisWeek, lastMonth },
  )
  await page.goto(project)
  await page.getByRole("tab", { name: "Pull requests" }).click()
  await page.locator('section[aria-label="Done"]').getByText("#41").waitFor({ timeout: 15_000 })
  assert.equal(
    await page.locator("main").getByText("#42").count(),
    0,
    "a merge older than the week must not be drawn",
  )
  await page
    .getByText("Merged over a week ago? They're on GitHub.")
    .waitFor({ timeout: 5_000 })
  await shot("week-of-merges")
  pass("the tab keeps the week's merges and says where the older ones are")
})
