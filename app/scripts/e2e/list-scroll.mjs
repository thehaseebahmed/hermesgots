// A list keeps its place (ADR 0257): a reader who scrolled Home, Chat or Code and opened what stood
// there comes back to the place they left, not to the top of the list. Every leg is geometry — a
// scroll the browser applies and a scroller's height — which no DOM without layout can measure, so
// the phone is walked and each list is read by the name its own hook keeps it under.
import { app, assert, flow, pass } from "./lib.mjs"

/** The scroller a list stands in, by the name it keeps its place under. */
const list = (page, name) => page.locator(`[data-list-scroll="${name}"]`)

/**
 * Puts a list at `top` once it holds that much — a list whose rows are still landing cannot scroll
 * yet — and answers where it really landed.
 */
const scrollTo = async (page, name, top, until) => {
  await until(
    () =>
      page.evaluate(([name, top]) => {
        const box = document.querySelector(`[data-list-scroll="${name}"]`)
        return Boolean(box) && box.scrollHeight - box.clientHeight >= top
      }, [name, top]),
    15_000,
    `${name} holding ${top}px`,
  )
  return page.evaluate(
    ([name, top]) => {
      const box = document.querySelector(`[data-list-scroll="${name}"]`)
      if (!box) return null
      box.scrollTop = top
      return box.scrollTop
    },
    [name, top],
  )
}

/** Where a list stands now. */
const place = (page, name) =>
  page.evaluate((name) => {
    const box = document.querySelector(`[data-list-scroll="${name}"]`)
    return box ? box.scrollTop : null
  }, name)

/**
 * Presses a row that already stands clear of the bar and the foot, without the browser scrolling it
 * into view: a press that scrolled would move the very place this flow measures. Each selector is
 * tried in turn, so a leg can take whichever row the list drew first.
 */
async function pressVisible(page, selectors) {
  const at = await page.evaluate((selectors) => {
    for (const selector of selectors) {
      for (const link of document.querySelectorAll(selector)) {
        const box = link.getBoundingClientRect()
        const clear = box.top > 120 && box.bottom < window.innerHeight - 120 && box.width > 80
        if (clear) return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
      }
    }
    return null
  }, selectors)
  assert.ok(at, `a row of ${selectors.join(" or ")} stands clear of the bar and the foot`)
  await page.mouse.click(at.x, at.y)
}

/** Waits for the screen a press opened, then comes back the way a reader does. */
async function openAndComeBack(page, { opens, back: to }) {
  await page.waitForFunction((opens) => new RegExp(opens).test(location.pathname), opens, {
    timeout: 15_000,
  })
  await page.goBack()
  await page.waitForFunction((to) => location.pathname === to, to, { timeout: 15_000 })
}

/**
 * The list is back with its place: a list whose rows come from a host lands them after the mount,
 * so the place is asked for again for a moment after the screen is there.
 */
async function backAt(page, name, at, until) {
  await until(async () => (await list(page, name).count()) === 1, 15_000, `${name} again`)
  await until(async () => (await place(page, name)) === at, 5_000, `${name} at ${at}`)
  assert.equal(await place(page, name), at, `${name} comes back where it was left`)
}

await flow(
  "list-scroll",
  async ({ page, profileId, seed, shot, until }) => {
    const now = Date.now()
    // A tree, a chat list and a code list longer than a phone's screen: the reader has somewhere to
    // scroll to before they open anything.
    const chats = Array.from({ length: 16 }, (_, i) => ({
      id: `ls-chat-${i}`,
      title: `Chat ${i + 1}`,
      createdAt: now - 60_000 + i,
      updatedAt: now - i * 1_000,
    }))
    const sessions = Array.from({ length: 16 }, (_, i) => ({
      id: `ls-session-${i}`,
      title: `Session ${i + 1}`,
      projectId: "p_1a2b3c4d",
      createdAt: now - 120_000 + i,
      updatedAt: now - i * 2_000,
    }))
    await seed([...chats, ...sessions])
    // The tree's agent unfolded before it first draws, so Home is longer than the screen.
    await page.evaluate(
      (bot) =>
        localStorage.setItem("gots:home-open", JSON.stringify({ agents: [bot], projects: [] })),
      profileId,
    )

    // Home: a project opened from the tree, and back to the place it was opened from.
    await page.goto(`${app}/`)
    await until(async () => (await list(page, "home").count()) === 1, 30_000, "the tree")
    const homeAt = await scrollTo(page, "home", 200, until)
    assert.ok(homeAt > 100, `the tree scrolls (${homeAt})`)
    await shot("home-scrolled")
    await pressVisible(page, ['[data-slot="home-folders"] a[href^="/projects/"]'])
    await openAndComeBack(page, { opens: "^/projects/", back: "/" })
    await backAt(page, "home", homeAt, until)
    await shot("home-back")
    pass("Home keeps its place after a project")

    // Chat: the app's one list of chats, opened a chat deep down and come back.
    await page.goto(`${app}/chat`)
    await until(async () => (await list(page, "chats").count()) === 1, 30_000, "the Chat list")
    const chatAt = await scrollTo(page, "chats", 420, until)
    assert.ok(chatAt > 100, `the Chat list scrolls (${chatAt})`)
    await pressVisible(page, ['a[href^="/c/"]'])
    await openAndComeBack(page, { opens: "^/c/", back: "/chat" })
    await backAt(page, "chats", chatAt, until)
    await shot("chat-back")
    pass("Chat keeps its place after a chat")

    // Code: a session opened from the list, and back to the list.
    await page.goto(`${app}/code`)
    await until(async () => (await list(page, "code").count()) === 1, 30_000, "the Code list")
    const codeAt = await scrollTo(page, "code", 320, until)
    assert.ok(codeAt > 100, `the Code list scrolls (${codeAt})`)
    await pressVisible(page, ['a[href^="/c/"]'])
    await openAndComeBack(page, { opens: "^/c/", back: "/code" })
    await backAt(page, "code", codeAt, until)
    await shot("code-back")
    pass("Code keeps its place after a session")

    // A wide screen keeps a list in a lane beside what it opens, so the list never leaves the page:
    // back must leave it where the reader moved it, not put back the place from before they scrolled
    // it. The lane is drawn at 1024px and up.
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${app}/chat`)
    await until(async () => (await list(page, "chats").count()) === 1, 30_000, "the Chat lane")
    const laneAt = await scrollTo(page, "chats", 300, until)
    assert.ok(laneAt > 100, `the lane scrolls (${laneAt})`)
    await pressVisible(page, ['a[href^="/c/"]'])
    await page.waitForFunction(() => /^\/c\//.test(location.pathname), undefined, { timeout: 15_000 })
    // The chat stands beside the list, and the reader scrolls the lane again while it does.
    const moved = await scrollTo(page, "chats", 520, until)
    assert.ok(moved > laneAt, `the lane moves again (${moved})`)
    await page.goBack()
    await page.waitForFunction(() => location.pathname === "/chat", undefined, { timeout: 15_000 })
    await until(async () => (await list(page, "chats").count()) === 1, 15_000, "the lane again")
    assert.equal(
      await place(page, "chats"),
      moved,
      "the lane that never left the page keeps the place the reader moved it to",
    )
    await shot("lane-back")
    pass("a wide screen's lane is left where the reader moved it")
  },
  { viewport: { width: 390, height: 844 }, touch: true },
)
