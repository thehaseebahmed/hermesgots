// The app's one Chat list (ADR 0182): every enabled bot's chats and rooms as one flat band at
// `/chat` — the pins on top, the rest by when each chat last moved — each row wearing its bot's face,
// a record an older plugin published for a routine's run left out (ADR 0210), and no bot's Main
// anywhere. Over the rows stands a strip of the bots the pill keeps (ADR 0211), each tile a way into
// its Main — the chat's own address where this device holds one, the bot's doorway where it does not
// (ADR 0222) — and the chats under it wear the Threads heading (ADR 0205). At the
// split width the list keeps the lane and the item lane asks for a chat until a row is opened, and a
// bot pressed over the list is that lane's item too: the door stands beside it, and a tile whose Main
// is held swaps the chat the way a row does, never taking the screen down and building it again. On a
// phone the list is the screen and a row opens one step above it.
//
// Two bots are seeded, because the claim is that one list holds every bot's chats at once: a row of
// each bot's must be in the one list, and each must wear its own bot's face. What only a browser can
// say is the geometry of the lane and the drawer, and that a real press walks the address it says.
//
// The last leg is the Bar's own claim (ADR 0187): every feature's list — Chat, Projects, Canvas,
// Research and Meetings — stands its title at one step, and that step is Code's, measured against
// Code's own bar; the three lab features' bars wear the Labs mark the Bar draws rather than the screen.
// The screens a reader starts something on — New chat and New session — are measured against it too
// (ADR 0230).
import {
  app,
  assert,
  flow,
  itemTitle,
  mock,
  mockJson,
  pass,
  rung,
  writeTranscript,
} from "./lib.mjs"

const LANE = '[data-slot="list-lane"]'
const ITEM = '[data-slot="item-lane"]'
const rowsIn = (scope) => `${scope} ul a[href^="/c/"]`
const FACES = '[data-slot="row-mark"] [role="img"]'

const FIRST = { id: "e2e-chat-first", title: "Trip to Lisbon" }
const SECOND = { id: "e2e-chat-second", title: "Sourdough starter" }
const PINNED = { id: "e2e-chat-pinned", title: "The pinned one" }
const RUN = { id: "e2e-chat-run", title: "Morning watch" }

await flow("chat", async ({ page, until, shot }) => {
  const now = Date.now()

  // The host's chat list starts empty for this flow: the mock keeps it between flows, and a **Main**
  // another flow seeded would be merged onto this device's bot, whose tile the door leg below needs to
  // have none of (ADR 0222). What this flow writes is then the whole list.
  await mockJson("/__mock/chats", { chats: {} })

  // A second bot of the same host, so the list has two faces to draw.
  const second = await page.evaluate(async () => {
    const { db } = await import("/src/lib/db.ts")
    const first = (await db.profiles.toArray())[0]
    const twin = { ...first, id: "e2e-chat-twin", name: "Second bot", botId: "pixel" }
    await db.profiles.put(twin)
    return { id: twin.id, botId: twin.botId, first: first.id }
  })

  // Four chats: two of the first bot's, one of them pinned, one of the second bot's — and a record an
  // older plugin published for a routine's run, which no list draws. Each is written with its own
  // clock, so the order the list draws is the claim.
  await page.evaluate(
    async ({ FIRST, SECOND, PINNED, RUN, secondId, at }) => {
      const { db } = await import("/src/lib/db.ts")
      const first = (await db.profiles.toArray()).find((bot) => bot.id !== secondId)
      const row = (chat, profileId, updatedAt, extra = {}) => ({
        profileId,
        hermesSessionId: `${chat.id}-session`,
        createdAt: at - 60_000,
        updatedAt,
        changedAt: updatedAt,
        titleEdited: true,
        ...extra,
        ...chat,
      })
      await db.conversations.bulkPut([
        row(FIRST, first.id, at - 40_000),
        row(SECOND, first.id, at - 20_000),
        row(PINNED, first.id, at - 50_000, { pinned: true, pinnedAt: at - 50_000 }),
        row(RUN, first.id, at - 10_000, { routine: true, line: "Watching the garden." }),
      ])
      await db.conversations.put({
        ...row({ id: "e2e-chat-twin-chat", title: "Colour study" }, secondId, at - 30_000),
      })
      // Every row says something, since a chat nothing was said in is no row of any list (ADR 0158).
      await db.messages.bulkPut(
        [
          [FIRST.id, "Booked the flights.", at - 40_000],
          [SECOND.id, "It doubled overnight.", at - 20_000],
          [PINNED.id, "Do not lose this one.", at - 50_000],
          [RUN.id, "Watching the garden.", at - 10_000],
          ["e2e-chat-twin-chat", "Two greys and a blue.", at - 30_000],
        ].map(([id, text, createdAt]) => ({
          id: `${id}-said`,
          conversationId: id,
          role: "assistant",
          status: "done",
          content: text,
          createdAt,
        })),
      )
    },
    { FIRST, SECOND, PINNED, RUN, secondId: second.id, at: now },
  )

  // The split width: the list in the lane, the item lane asking for a chat.
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${app}/chat`)
  // The mock seeds a chat of its own ("Planning"), so the wait is for this flow's rows, not a count.
  await until(async () => (await page.locator(rowsIn(LANE)).count()) >= 4, 20_000, "the list")
  assert.equal(await page.locator(`${ITEM} a[href^="/c/"]`).count(), 0, "nothing is open beside it")
  assert.match(
    await page.locator(ITEM).innerText(),
    /Pick a chat/i,
    "and the item lane asks for one",
  )
  // The pins stand on top, whatever their clock, and the rest follow newest first. The run is no row
  // of it at all, so it is asked for and found absent rather than ordered.
  assert.equal(
    await page.locator(`${LANE} a[href="/c/${RUN.id}"]`).count(),
    0,
    "a routine's run is no row of the list",
  )
  const mine = [PINNED.id, FIRST.id, SECOND.id, "e2e-chat-twin-chat"]
  const order = await page
    .locator(rowsIn(LANE))
    .evaluateAll((rows) => rows.map((row) => row.getAttribute("href")))
  assert.deepEqual(
    order.filter((href) => mine.some((id) => href === `/c/${id}`)),
    [`/c/${PINNED.id}`, `/c/${SECOND.id}`, `/c/e2e-chat-twin-chat`, `/c/${FIRST.id}`],
    "pins on top, then by when each chat last moved at all",
  )
  // Two bots, two faces: the list is every bot's, not one bot's, and each face announces the name this
  // device calls its bot (ADR 0258, ADR 0182).
  assert.ok((await page.locator(FACES).count()) >= 4, "each row wears a face")
  const faceOf = (id) =>
    page
      .locator(`${LANE} a[href="/c/${id}"] [data-slot="row-mark"] [role="img"]`)
      .first()
      .getAttribute("aria-label")
  const firstFace = await faceOf(FIRST.id)
  const twinFace = await faceOf("e2e-chat-twin-chat")
  assert.equal(twinFace, "Second bot", `the second bot's row says its own name (${twinFace})`)
  assert.ok(firstFace && firstFace !== twinFace, `and the first bot's its own (${firstFace})`)

  // The bots stand over the list as doors (ADR 0205): one tile a bot, each a link to that bot's address,
  // where the door opens its **Main** and nothing else (ADR 0211), in the order the app's own rule puts
  // them — `botsByName`, read here rather than sorted again with the browser's collation, which would
  // pin a second ordering rule and redden on a correct list. Above the heading that names the chats
  // under them, which only a browser can say.
  const TILE = `${LANE} [aria-label="Bots"] [data-slot="bot-tile"]`
  const tiles = await page.locator(TILE).allInnerTexts()
  assert.ok(tiles.length >= 2, `every bot has a tile over the list (${tiles.length})`)
  const expected = await page.evaluate(async () => {
    const { db } = await import("/src/lib/db.ts")
    const { botsByName } = await import("/src/lib/bot-name.ts")
    return botsByName(await db.profiles.toArray()).map((bot) => bot.name)
  })
  assert.deepEqual(
    tiles,
    expected.filter((name) => tiles.includes(name)),
    "the tiles stand in the app's own name order",
  )
  assert.ok(
    await page.evaluate(() => {
      const strip = document.querySelector('[aria-label="Bots"]')
      const heading = document.querySelector('section[aria-label="Threads"] h2')
      return (
        Boolean(strip && heading) &&
        (strip.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
      )
    }),
    "and stand above the Threads heading",
  )

  // The pills narrow the doors with the rows (ADR 0211): the second bot's chat is read up to its
  // newest word while the first bot's sit behind the reader's last look, so Unread stands that one
  // bot, and the rows under it are that bot's alone.
  await page.evaluate(
    async ({ at, mine }) => {
      const { acknowledgeRead } = await import("/src/lib/read-state.ts")
      for (const id of mine) acknowledgeRead(id, at)
    },
    { at: now - 120_000, mine: [FIRST.id, SECOND.id, PINNED.id, RUN.id] },
  )
  await page.evaluate(async () => {
    const { acknowledgeRead } = await import("/src/lib/read-state.ts")
    acknowledgeRead("e2e-chat-twin-chat")
  })
  const filterPills = page.locator('[role="group"][aria-label="Filter chats"] button')
  await filterPills.filter({ hasText: /^Unread$/ }).click()
  await until(
    async () => (await page.locator(`${LANE} [data-slot="bot-tile"]`).count()) === 1,
    20_000,
    "the one bot the pill keeps",
  )
  assert.notEqual(
    await page.locator(`${LANE} [data-slot="bot-tile"]`).first().getAttribute("data-bot"),
    second.id,
    "the bot whose chats are all read stands no door",
  )
  assert.equal(
    await page.locator(`${LANE} a[href="/c/e2e-chat-twin-chat"]`).count(),
    0,
    "and its chat is no row of the pill",
  )
  await shot("unread")
  // Both back, so the legs below read the list they were written for.
  await filterPills.filter({ hasText: /^All$/ }).click()
  await until(
    async () => (await page.locator(`${LANE} [data-slot="bot-tile"]`).count()) === 2,
    20_000,
    "every bot back",
  )

  // The same screen in the dark mode, since the list's faces, its pills and its row lines are the
  // only things on it and each has a token of its own in either mode.
  await page.evaluate(() => localStorage.setItem("theme", "dark"))
  await page.reload()
  await until(
    async () => (await page.locator(rowsIn(LANE)).count()) >= 4,
    20_000,
    "the list in the dark",
  )
  await shot("split-dark")
  await page.evaluate(() => localStorage.setItem("theme", "light"))
  await page.reload()
  await until(async () => (await page.locator(rowsIn(LANE)).count()) >= 4, 20_000, "the list again")

  // A row opens beside the list, and the list keeps its lane with that row marked.
  await page.locator(`${LANE} a[href="/c/${SECOND.id}"]`).click()
  await until(async () => new URL(page.url()).pathname === `/c/${SECOND.id}`, 20_000, "the chat")
  await until(
    async () =>
      (await page.locator(`${LANE} a[aria-current="page"][href="/c/${SECOND.id}"]`).count()) === 1,
    20_000,
    "the row marked",
  )
  assert.equal(await page.locator(`${LANE}`).count(), 1, "and the list still beside it")
  await shot("split-open")

  // The bar's picture is the bot's door at every width, and the words beside it keep the row's gap:
  // its 8px of room stands inside the hover background and is pulled back off the block's own edge,
  // so a bar with a press stands its words where one without stands them (ADR 0228). Layout, so it is
  // measured here rather than in the DOM tier — and at every width the app has a step for.
  const barMeasured = () =>
    page.evaluate(() => {
      const bar = document.querySelector('[data-slot="chat-pane"] header')
      const face = bar?.querySelector('[data-slot="header-head"]')
      const picture = face?.querySelector('[role="img"]')
      const block = bar?.querySelector('[data-slot="header-middle"] > div')
      const title = bar?.querySelector('[data-slot="header-title"]')
      if (!bar || !face || !picture || !block || !title) return null
      const rect = (one) => one.getBoundingClientRect()
      return {
        control: face.tagName,
        width: rect(face).width,
        height: rect(face).height,
        // From the picture's own edge rather than the door's box: the thumb's 44px overhangs the
        // picture by 2px on each side, and it is the picture the reader sees the words beside.
        faceRight: rect(picture).right,
        blockLeft: rect(block).left,
        titleLeft: rect(title).left,
        named: face.getAttribute("aria-label"),
      }
    })
  for (const width of [390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 })
    // Measured through the poll rather than once: a resize lands a reflow after the press that moved
    // the viewport, and a box read a frame early is the previous width's bars.
    const bar = await until(
      async () => {
        const one = await barMeasured()
        return one && Math.abs(one.titleLeft - one.faceRight - 12) <= 0.5 ? one : null
      },
      20_000,
      `the bar measured at ${width}px`,
    )
    assert.equal(bar.control, "BUTTON", `the face is a door at ${width}px`)
    assert.ok(
      bar.width >= 44 && bar.height >= 44,
      `and a target of 44px at ${width}px (${bar.width}×${bar.height})`,
    )
    assert.match(String(bar.named), /^Open /, `named for the profile it opens at ${width}px`)
    assert.ok(
      Math.abs(bar.titleLeft - bar.faceRight - 12) <= 0.5,
      `the words keep the row's gap from the face at ${width}px (${(bar.titleLeft - bar.faceRight).toFixed(1)}px)`,
    )
    assert.ok(
      Math.abs(bar.titleLeft - bar.blockLeft - 8) <= 0.5,
      `with room inside the hover background at ${width}px (${(bar.titleLeft - bar.blockLeft).toFixed(1)}px)`,
    )
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await until(
    async () => (await page.locator(LANE).count()) === 1,
    20_000,
    "the list back beside the chat",
  )

  // The face is a door: from the laptop width it opens the bot's profile over the chat, the way the
  // name beside it does, and closing it leaves the chat where it was (ADR 0228).
  const face = page.locator('[data-slot="chat-pane"] [data-slot="header-head"]')
  await face.click()
  const profile = page.getByRole("dialog").locator('[aria-label$="\'s profile"]')
  await profile.waitFor({ timeout: 20_000 })
  await shot("split-profile")
  assert.equal(await profile.count(), 1, "the face opens the bot's profile over the chat")
  assert.equal(
    await page.locator(`${LANE}`).count(),
    1,
    "with the list and the chat still behind it",
  )
  await page.keyboard.press("Escape")
  await until(async () => (await profile.count()) === 0, 20_000, "the profile put away")
  assert.equal(
    new URL(page.url()).pathname,
    `/c/${SECOND.id}`,
    "and the chat never left its address for the bot's",
  )

  // A bot pressed at the top of the list is a way into its chat, and at this width the press swaps the
  // chat beside the list the way a row does: the list keeps its lane and a chat stays drawn until the
  // next one lands — never the whole screen taken down and built again (ADR 0222). It is watched frame
  // by frame, because the fault was two frames of nothing between two screens that both exist.
  const firstTile = `[data-slot="bot-tile"][data-bot="${second.first}"]`
  const watchPress = async (press) => {
    await page.evaluate(() => {
      globalThis.__frames = []
      const tick = () => {
        const lane = document.querySelector('[data-slot="list-lane"]')
        const item = document.querySelector('[data-slot="item-lane"]')
        globalThis.__frames.push({
          t: Math.round(performance.now()),
          path: location.pathname,
          lane: lane ? Math.round(lane.getBoundingClientRect().width) : null,
          // A chat pane, or the door's own chat-shaped screen: what the item lane stands empty of
          // when the address it lands on is a doorway with nothing beside it.
          pane: Boolean(item?.querySelector('[data-slot="chat-pane"], [data-slot="bot-door"]')),
        })
        if (globalThis.__frames.length < 120) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    await press()
    await page.waitForTimeout(1_500)
    return page.evaluate(() => globalThis.__frames)
  }
  /**
   * What the press kept: the Chat list's lane, on every frame, and an item lane that never stood empty
   * for longer than a blink — a pane that is read in a frame or two is what every press does, and the
   * whole screen leaving and coming back is the fault (ADR 0222).
   */
  const kept = (frames, why) => {
    assert.ok(frames.length > 10, `the press was watched (${frames.length} frames)`)
    const gone = frames.filter((frame) => frame.lane === null)
    assert.equal(
      gone.length,
      0,
      `${why}: the list's lane never left the screen (${gone.length} of ${frames.length} frames)`,
    )
    const widths = frames.map((frame) => frame.lane)
    assert.ok(
      widths.every((width) => Math.abs(width - 412) <= 1),
      `${why}: the list keeps its 412px lane (${Math.min(...widths)}-${Math.max(...widths)})`,
    )
    let empty = 0
    let since
    for (const frame of frames) {
      if (frame.pane) {
        since = undefined
        continue
      }
      since ??= frame.t
      empty = Math.max(empty, frame.t - since)
    }
    assert.ok(
      empty <= 150,
      `${why}: the item lane never stands empty for longer than a blink (${empty}ms)`,
    )
  }

  // A bot this device holds no Main for still opens its own door, and the door is that list's item:
  // its lane stays, and it draws its own chat-shaped screen from the press rather than the pane
  // standing empty while the host is asked (ADR 0222).
  let frames = await watchPress(() => page.locator(firstTile).click())
  await until(
    async () => new URL(page.url()).pathname === `/b/${second.first}`,
    20_000,
    "the bot's door",
  )
  kept(frames, "a bot's door opens beside the Chat list")
  await until(
    async () => (await page.locator(ITEM).innerText()).includes("chat"),
    20_000,
    "the door's own screen",
  )
  assert.equal(
    await page.getByRole("button", { name: "Back to Chat" }).count(),
    0,
    "and the door's bar offers no way back to a list on screen",
  )
  await shot("split-bot-door")
  pass("a bot's door stands beside the Chat list, which keeps its lane")

  // The Main this device holds is the chat a tile opens, at that chat's own address: the doorway is no
  // stop on the way, since it is a screen with nothing of the list beside it (ADR 0222).
  const MAIN = "e2e-chat-main"
  await page.evaluate(
    async ({ id, profileId, at }) => {
      const { db } = await import("/src/lib/db.ts")
      await db.conversations.put({
        id,
        profileId,
        title: "Bot Chat",
        main: true,
        hermesSessionId: `${id}-session`,
        createdAt: at - 60_000,
        updatedAt: at - 5_000,
        changedAt: at - 5_000,
        titleEdited: true,
      })
      await db.messages.put({
        id: `${id}-said`,
        conversationId: id,
        role: "assistant",
        content: "The bot's own chat.",
        status: "done",
        createdAt: at - 5_000,
      })
    },
    { id: MAIN, profileId: second.first, at: now },
  )
  // And its turn on the host, which is what a chat screen reads: the capture of this press shows a
  // thread rather than an empty chat the mock never held words for.
  await writeTranscript(mock, `${MAIN}-session`, [
    { role: "user", content: "Morning — anything for me?", timestamp: Math.round(now / 1000) - 60 },
    { role: "assistant", content: "The bot's own chat.", timestamp: Math.round(now / 1000) - 50 },
  ])
  await page.locator('aside a[href="/chat"]').first().click()
  await until(
    async () => (await page.locator(`${LANE} a[href="/c/${SECOND.id}"]`).count()) === 1,
    20_000,
    "the list again",
  )
  await page.locator(`${LANE} a[href="/c/${SECOND.id}"]`).click()
  await until(async () => new URL(page.url()).pathname === `/c/${SECOND.id}`, 20_000, "the chat")
  await until(
    async () => (await page.locator(firstTile).getAttribute("href")) === `/c/${MAIN}`,
    20_000,
    "the tile pointing at the bot's own chat",
  )
  frames = await watchPress(() => page.locator(firstTile).click())
  await until(async () => new URL(page.url()).pathname === `/c/${MAIN}`, 20_000, "the bot's Main")
  kept(frames, "a bot's tile opens its chat beside the list")
  assert.equal(
    frames.filter((frame) => frame.path === `/b/${second.first}`).length,
    0,
    "and the press never stands on the bot's doorway",
  )
  assert.equal(
    await page.getByRole("button", { name: "Back to Chat" }).count(),
    0,
    "with no way back to a list that is on screen",
  )
  await shot("split-bot-tile")
  pass("a bot's tile opens its Main's own address, the chat beside the list swapped like a row")

  // One of the two bars that link a host — Home's is the other (ADR 0246).
  await page.locator(`${LANE} button[aria-label="Chat options"]`).click()
  await until(
    async () => (await page.getByRole("menuitem", { name: "Link a host" }).count()) === 1,
    20_000,
    "the list's menu",
  )
  await shot("list-menu")
  await page.keyboard.press("Escape")
  await until(
    async () => (await page.getByRole("menuitem", { name: "Link a host" }).count()) === 0,
    20_000,
    "the menu closed",
  )

  // The two screens this list starts something on are its item, not pages of their own: New chat and
  // New room keep the list in its lane and stand in the item lane beside it, with no way back to a
  // list that is already on screen — as Code's New session stands beside Code's list.
  const laneWidth = () =>
    page.locator(LANE).evaluate((element) => Math.round(element.getBoundingClientRect().width))

  await page.getByRole("button", { name: "New", exact: true }).click()
  await page.getByRole("button", { name: "New chat", exact: true }).click()
  await until(async () => new URL(page.url()).pathname === "/new", 20_000, "New chat")
  await until(
    async () => (await itemTitle(page)) === "New chat",
    20_000,
    "New chat in the item lane",
  )
  assert.equal(await page.locator(LANE).count(), 1, "the list keeps its lane beside New chat")
  const chatLane = await laneWidth()
  assert.ok(Math.abs(chatLane - 412) <= 1, `in its own 412px lane (${chatLane})`)
  assert.equal(
    await page.getByRole("button", { name: "Back to Chat" }).count(),
    0,
    "and New chat's bar offers no way back to a list on screen",
  )
  await shot("split-new-chat")

  await page.getByRole("button", { name: "New", exact: true }).click()
  await page.getByRole("button", { name: "New room", exact: true }).click()
  await until(async () => new URL(page.url()).pathname === "/new-room", 20_000, "New room")
  await until(
    async () => (await itemTitle(page)) === "New room",
    20_000,
    "New room in the item lane",
  )
  assert.equal(await page.locator(LANE).count(), 1, "the list keeps its lane beside New room")
  assert.equal(
    await page.getByRole("button", { name: "Back to Chat" }).count(),
    0,
    "and New room's bar offers no way back to a list on screen",
  )
  await shot("split-new-room")

  // The phone: the list is the screen, a row opens one step above it, and the way back lands it.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${app}/chat`)
  await until(async () => (await page.locator(rowsIn("main")).count()) >= 4, 20_000, "the list")
  assert.equal(await page.locator(LANE).count(), 0, "no lane on a phone")
  assert.equal(await rung(page), 0, "the list stands at the app's only entry")

  // Three bots to a page on a phone: the tiles are a third of the column less their share of its two
  // gaps, so three of them fill the strip exactly — nothing peeking in at either edge — and a fourth
  // begins the next page. Only a browser has widths.
  const pageOfBots = (count) =>
    page.evaluate((count) => {
      const strip = document.querySelector('[aria-label="Bots"]')
      const tile = strip?.querySelector("a")
      if (!strip || !tile) return null
      const style = getComputedStyle(strip)
      const gap = parseFloat(style.columnGap) || 0
      return {
        across: strip.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
        page: tile.getBoundingClientRect().width * count + gap * (count - 1),
      }
    }, count)
  const phonePage = await pageOfBots(3)
  assert.ok(phonePage, "the strip is on the phone's screen")
  assert.ok(
    Math.abs(phonePage.across - phonePage.page) <= 2,
    `three bots fill a phone's page (${phonePage.page.toFixed(1)} of ${phonePage.across.toFixed(1)}px)`,
  )
  await shot("phone")

  // More bots than a page (ADR 0205's strip): four to a page, and the row never rests with a bot cut by
  // the edge — a swipe moves a whole page of whole tiles. Geometry, so it is measured here.
  await page.evaluate(async () => {
    const { db } = await import("/src/lib/db.ts")
    const first = (await db.profiles.toArray())[0]
    await db.profiles.bulkPut(
      ["Alder", "Birch", "Cedar", "Dogwood"].map((name, at) => ({
        ...first,
        id: `e2e-strip-${at}`,
        name,
        botId: "pixel",
      })),
    )
  })
  const STRIP_TILES = '[aria-label="Bots"] [data-slot="bot-tile"]'
  await until(
    async () => (await page.locator(STRIP_TILES).count()) >= 6,
    20_000,
    "more bots than a page",
  )
  const pageOf = () =>
    page.evaluate(() => {
      const strip = document.querySelector('[aria-label="Bots"]')
      const style = getComputedStyle(strip)
      const box = strip.getBoundingClientRect()
      const left = box.left + parseFloat(style.paddingLeft)
      const right = box.right - parseFloat(style.paddingRight)
      const tiles = [...strip.querySelectorAll("a")].map((tile) => {
        const rect = tile.getBoundingClientRect()
        const inside = rect.left >= left - 0.5 && rect.right <= right + 0.5
        const outside = rect.right <= left + 0.5 || rect.left >= right - 0.5
        return { inside, outside }
      })
      return {
        whole: tiles.filter((tile) => tile.inside).length,
        cut: tiles.filter((tile) => !tile.inside && !tile.outside).length,
      }
    })
  const firstPage = await pageOf()
  assert.equal(firstPage.whole, 3, "three bots to a page on a phone")
  assert.equal(firstPage.cut, 0, "and none cut by the edge")
  await shot("phone-many")
  await page.evaluate(() => {
    const strip = document.querySelector('[aria-label="Bots"]')
    strip.scrollBy({ left: strip.clientWidth, behavior: "instant" })
  })
  await page.waitForTimeout(400)
  const nextPage = await pageOf()
  assert.equal(nextPage.cut, 0, "a swipe lands on whole tiles too")
  assert.ok(nextPage.whole >= 2, `the page it lands on holds bots (${nextPage.whole})`)
  await shot("phone-many-swiped")

  // From the tablet step the page is four, measured where the breakpoint sits: the strip is still the
  // list's column, so the four fill it exactly and nothing peeks in.
  await page.setViewportSize({ width: 820, height: 1000 })
  await page.goto(`${app}/chat`)
  await until(
    async () => (await page.locator(STRIP_TILES).count()) >= 6,
    20_000,
    "six bots at 820px",
  )
  const tabletPage = await pageOf()
  assert.equal(tabletPage.whole, 4, "four bots to a page from the tablet step")
  assert.equal(tabletPage.cut, 0, "and none cut by the edge there either")
  const tabletFit = await pageOfBots(4)
  assert.ok(
    Math.abs(tabletFit.across - tabletFit.page) <= 2,
    `four fill a tablet's page (${tabletFit.page.toFixed(1)} of ${tabletFit.across.toFixed(1)}px)`,
  )
  await shot("tablet-many")
  await page.setViewportSize({ width: 390, height: 844 })

  await page.goto(`${app}/chat`)
  await until(
    async () => (await page.locator(rowsIn("main")).count()) >= 4,
    20_000,
    "the list again",
  )
  await page.locator(`main a[href="/c/${FIRST.id}"]`).click()
  await until(async () => new URL(page.url()).pathname === `/c/${FIRST.id}`, 20_000, "the chat")
  // Below the laptop width the face is the bot's own address rather than a drawer over the chat: the
  // profile is the screen there (ADR 0219, ADR 0228).
  await page.locator('[data-slot="chat-pane"] [data-slot="header-head"]').click()
  await until(
    async () => new URL(page.url()).pathname.startsWith("/settings/bots/"),
    20_000,
    "the bot's profile at a phone's width",
  )
  await page.locator('[aria-label$="s profile"]').waitFor({ timeout: 20_000 })
  await page.goBack()
  await until(
    async () => new URL(page.url()).pathname === `/c/${FIRST.id}`,
    20_000,
    "the chat back",
  )
  await shot("phone-chat")
  await page.goBack()
  await until(async () => new URL(page.url()).pathname === "/chat", 20_000, "the list again")

  // Every feature's list stands its title at one step, and that step is Code's own: each bar is
  // measured against Code's, so no two can drift apart. The three lab features also wear the Labs mark
  // the Bar draws itself, so the mark is the component's rather than a screen's (ADR 0187).
  await page.evaluate(async () => {
    const { db } = await import("/src/lib/db.ts")
    await db.settings.update("settings", { meetings: true })
  })
  const barOf = async (path) => {
    await page.goto(`${app}${path}`)
    const title = page.locator('[data-slot="header-title"]').first()
    await title.waitFor({ timeout: 20_000 })
    return {
      step: await title.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
      words: await title.innerText(),
    }
  }
  const code = await barOf("/code")
  for (const [path, lab] of [
    ["/chat", false],
    ["/projects", false],
    ["/canvas", true],
    ["/research", true],
    ["/meetings", true],
  ]) {
    const bar = await barOf(path)
    assert.equal(
      bar.step,
      code.step,
      `${path}'s bar stands at Code's step (${bar.step}px against ${code.step}px)`,
    )
    assert.equal(
      /Labs/.test(bar.words),
      lab,
      `${path}'s bar ${lab ? "wears" : "wears no"} the Labs mark`,
    )
  }
  // The screens a reader starts something on stand at that step too: New chat and New session are
  // their list's item rather than a page one rung down, so the bar a reader lands on says what the
  // list behind it says (ADR 0230).
  for (const path of ["/new"]) {
    const bar = await barOf(path)
    assert.equal(
      bar.step,
      code.step,
      `${path}'s bar stands at Code's step (${bar.step}px against ${code.step}px)`,
    )
  }

  // The Main this flow seeded is taken out of the host's chat list and off the device again: the mock
  // keeps that list between flows, and a second Main for a bot is a state the app has no rule for. The
  // flow ends as it found the host, for the flows that run after it.
  await page.evaluate(async (id) => {
    const { db } = await import("/src/lib/db.ts")
    await db.conversations.delete(id)
  }, MAIN)
  await mockJson("/__mock/chats", { remove: [MAIN] })

  pass("Chat draws every bot's chats at once, pins on top, and keeps its lane")
})
