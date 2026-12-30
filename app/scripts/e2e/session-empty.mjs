// An empty chat's first words: a session not started greets on the first chat of the hour and names
// the repositories it will work in as a list of names, and every empty chat after it in that hour says
// one of the bot's five lines in turn, with nothing to press. A session not started names neither a
// bot nor a title in its header; a chat that already exists wears its own, empty as it is. Each chat
// is seeded as its own record and opened at `/c/<id>`: a chat is made by its first send now, so the
// bot's list is no longer where an empty one is reached.
import { app, assert, flow, pass, runId } from "./lib.mjs"

await flow(
  "session-empty",
  async ({ page, seed, shot }) => {
    // A project session nothing has been said in: its record's clocks are one, so the screen reads it
    // as not started rather than as a session that has moved since it was made, and its worktree names
    // two repositories this session will work in — one with its branch and base carried on the record
    // so the list proves it never draws them, and a second, plainly longer name carrying no branch at
    // all, so the two pills are of different widths and can be measured against one centre line.
    await seed([
      {
        id: "e2e-empty",
        title: "Draft session",
        projectId: "p_1a2b3c4d",
        createdAt: 1,
        updatedAt: 1,
        worktree: {
          branch: "main",
          instructions: "",
          repos: [
            { name: "mock-user/gots", branch: "main", base: true },
            { name: "mock-user/workspace-service" },
          ],
        },
      },
    ])
    const bot = await page.evaluate(async () => {
      const { db } = await import("/src/lib/db.ts")
      const { BOTS } = await import("/src/components/bots.tsx")
      const profile = (await db.profiles.toArray())[0]
      return {
        id: profile.botId,
        all: BOTS.map((b) => b.lines.length),
        lines: BOTS.find((b) => b.id === profile.botId).lines,
      }
    })
    assert.deepEqual(bot.all, Array(bot.all.length).fill(5), "every bot has five lines")

    const text = (locator) => locator.allInnerTexts()
    const paragraphs = page.locator("main div.text-lg p")
    const open = async (path) => {
      await page.goto(`${app}${path}`)
      await paragraphs.last().waitFor({ timeout: 15_000 })
      return text(paragraphs)
    }
    // A chat with nothing said in it: the record is the seed's, and the address is the chat's own —
    // the way a chat the first send made is opened, without a press minting one first.
    const newChat = async () => {
      const id = `e2e-empty-${runId()}`
      await seed([{ id, title: "A new chat" }])
      await page.goto(`${app}/c/${id}`)
      await paragraphs.last().waitFor({ timeout: 15_000 })
      return text(paragraphs)
    }
    // The page the flow starts on has already told its line; start the hour and the turns over.
    await open("/c/e2e-empty")
    await page.evaluate(() => localStorage.removeItem("gots:last-greeted"))
    await page.evaluate((id) => localStorage.removeItem(`gots:line-turn:${id}`), bot.id)

    // The first of the hour: a greeting, then the line, as two lines.
    const first = await open("/c/e2e-empty")
    assert.equal(first.length, 2, "the greeting and the line are two paragraphs")
    assert.match(first[0], /^Good (morning|afternoon|evening)\.$/, "the first one greets")
    assert.equal(first[1], bot.lines[0], "and says the bot's first line")
    assert.equal(
      await page.locator("main").getByText("Draft session").count(),
      0,
      "no title before it starts",
    )
    // The bar draws the bot's face at every width, and its picture is the door onto the bot's
    // profile (ADR 0228) — here at a phone's, where nothing stands beside the bar at all.
    assert.equal(
      await page.locator('[data-slot="chat-pane"] header [role="img"]').count(),
      1,
      "the session's own header draws its bot",
    )
    const repos = page.locator('[aria-label="Repositories"]')
    assert.equal(await repos.count(), 1, "the session names its repositories as one list")
    const rows = repos.locator("li")
    assert.equal(await rows.count(), 2, "one row for each repository")
    assert.deepEqual(
      (await rows.allInnerTexts()).map((one) => one.trim()),
      ["mock-user/gots", "mock-user/workspace-service"],
      "each named by itself, in the order the session names them",
    )
    assert.equal(
      await repos.getByText("new branch from", { exact: true }).count(),
      0,
      "and never says it starts a branch",
    )
    assert.equal(await repos.getByText("main", { exact: true }).count(), 0, "nor names a branch")
    // The pills stand on the bot picture's centre line (G11): each is as wide as its own name, so a
    // list that started them at the widest one's left edge would leave the shorter pill hanging half
    // the width it does not use off that line. One read of the picture and every pill, so no two boxes
    // are measured a reflow apart.
    const centred = await page.evaluate(() => {
      const list = document.querySelector('main [aria-label="Repositories"]')
      // The picture the list is drawn under: the empty state's own bot, beside the column the list
      // stands in — not the smaller head the bar above the pane wears.
      const sibling = list?.parentElement?.previousElementSibling
      const picture = sibling?.getAttribute("role") === "img" ? sibling : null
      const box = (node) => {
        const { left, width } = node.getBoundingClientRect()
        return { middle: left + width / 2, width }
      }
      return {
        picture: picture ? box(picture).middle : null,
        pills: [...(list?.querySelectorAll("li") ?? [])].map((pill) => ({
          name: pill.innerText.trim(),
          ...box(pill),
        })),
      }
    })
    assert.ok(centred.picture !== null, "the empty state draws the bot picture the pills answer to")
    assert.equal(centred.pills.length, 2, "both pills are measured")
    assert.notEqual(
      centred.pills[0].width,
      centred.pills[1].width,
      "the pills are of different widths, so a shared left edge is not a shared centre line",
    )
    for (const pill of centred.pills)
      assert.ok(
        Math.abs(pill.middle - centred.picture) <= 2,
        `${pill.name} stands on the bot picture's centre line (${pill.middle.toFixed(1)} against ${centred.picture.toFixed(1)})`,
      )
    // The header names no chat: no title of its own in it. The bot's picture beside the title is the
    // bar's own head, drawn at every width (ADR 0228); the usage ring in its corner says how much of
    // the hour's allowance is left, which is not this chat's name.
    const head = page.locator('[data-slot="chat-pane"] header')
    assert.equal(
      (await head.locator('[data-slot="header-title"]').allInnerTexts()).join("").trim(),
      "",
      "the header names no chat's title",
    )
    assert.equal(
      await head.locator("[role=img]").count(),
      1,
      "and the bar's own head is its only picture",
    )
    await shot("session")
    pass("a session not started shows the bot, a greeting and its first line")

    const next = await newChat()
    assert.deepEqual(next, [bot.lines[1]], "a chat in the same hour says the next line only")
    assert.match(new URL(page.url()).pathname, /^\/c\/[^/]+$/, "on the chat's own address")
    assert.equal(await page.getByText("Hey, I'm").count(), 0, "no introduction")
    // A chat that exists wears a chat's header even with nothing said in it — the name it was made
    // with, and the bot whose chat it is — where the unstarted session above names neither.
    const chatHead = page.locator("header")
    assert.equal(
      (await chatHead.locator('[data-slot="header-title"]').allInnerTexts()).join("").trim(),
      "A new chat",
      "the header names the chat it opened",
    )
    assert.equal(await chatHead.locator("[role=img]").count(), 1, "and wears its bot")
    await shot("chat")
    pass(
      "a new chat says the next line, with no greeting inside the hour, and offers nothing to press",
    )

    // The lines turn over and come round again after five. The turn is the bot's, so each new chat
    // takes the next line.
    for (const index of [2, 3, 4, 0]) {
      assert.deepEqual(await newChat(), [bot.lines[index]], `line ${index + 1}`)
    }
    pass("the five lines rotate")

    // From the laptop width the session leans on no list, and its bar — the code header — stands the
    // same bot's face as the chat's, a door onto its profile, with its words exactly the row's gap
    // from that picture and 8px inside the block whose hover background they sit in (ADR 0228). A
    // session that has moved carries the title and its repositories, so both lines are measured.
    await seed([
      {
        id: "e2e-empty-laptop",
        title: "Add a shared header",
        projectId: "p_1a2b3c4d",
        createdAt: 1,
        updatedAt: 2,
        worktree: {
          branch: "main",
          instructions: "",
          repos: [{ name: "mock-user/gots", branch: "main", base: true }],
        },
      },
    ])
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${app}/c/e2e-empty-laptop`)
    await page
      .locator('[data-slot="chat-pane"] [data-slot="header-title"]')
      .waitFor({ timeout: 15_000 })
    const codeBar = await page.evaluate(() => {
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
        faceRight: rect(picture).right,
        blockLeft: rect(block).left,
        titleLeft: rect(title).left,
      }
    })
    assert.ok(codeBar, "the code header's bar is measured")
    assert.equal(codeBar.control, "BUTTON", "the session's face is a door from the laptop width")
    assert.ok(
      codeBar.width >= 44 && codeBar.height >= 44,
      `and a target of 44px (${codeBar.width}×${codeBar.height})`,
    )
    assert.ok(
      Math.abs(codeBar.titleLeft - codeBar.faceRight - 12) <= 0.5,
      `the title keeps the row's gap from the face (${(codeBar.titleLeft - codeBar.faceRight).toFixed(1)}px)`,
    )
    assert.ok(
      Math.abs(codeBar.titleLeft - codeBar.blockLeft - 8) <= 0.5,
      `with room inside the hover background (${(codeBar.titleLeft - codeBar.blockLeft).toFixed(1)}px)`,
    )
    await shot("session-laptop")
  },
  { viewport: { width: 390, height: 844 } },
)
