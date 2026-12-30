// A bot's settings as a list of pages: at a laptop's width the list takes the pane the Settings menu
// had and a page swaps into the pane beside it, and on a phone the list and every page push over
// what opened them and back out through the same history. Where a pane sits and what a back press
// lands on are the two things no DOM test has — a render has no pane widths and no history stack —
// while what each page holds is `test-bot-*-tab.tsx`'s and what the list draws is
// `test-bot-settings-list.tsx`'s.
import { app, assert, flow, pass, settled } from "./lib.mjs"

/**
 * The banner a bot whose plugin is behind wears under its bar, verbatim, for the app's own floor.
 * One line is all of it: the sentence is cut to a phone's column, so the words and their single row
 * are the same claim.
 */
const bannerOf = (page) =>
  page.evaluate(async () => {
    const { MIN_PLUGIN_VERSION } = await import("/src/lib/plugin-version.ts")
    return `Update this bot's plugin to ${MIN_PLUGIN_VERSION} or newer.`
  })
/** One row's subtitle, so a row is proved to say what it holds rather than only to be there. */
const CODING = "Away From Keyboard and this bot's pick budget"
const PACES = [
  ["coding", "Coding"],
  ["general", "General"],
  ["terminal", "Terminal"],
  ["delegation", "Delegation"],
  ["browser-settings", "Browser"],
  ["text-to-speech", "Text-to-speech"],
  ["llm-providers", "LLM Providers"],
  ["speech-to-text", "Speech-to-text"],
  ["vault", "Vault"],
]

/**
 * The profile's Settings tab carries an AI Dictation group: its switch and the model a take is heard
 * on, then the settings its host's `stt` tab cannot hold, since none of them is a `config.yaml` key
 * (ADR 0234) — the cleanup pair, then the bot's words.
 */
const DICTATION_SETTINGS = [
  "dictation-enabled",
  "speech-model",
  "cleanup-model",
  "cleanup-level",
  "vocabulary",
]
const assertDictation = async (page) => {
  const tab = page.locator("[data-profile-profile]")
  await tab.waitFor({ timeout: 15_000 })
  await tab.locator('[data-setting="vocabulary"]').waitFor({ timeout: 15_000 })
  assert.equal(
    await tab.getByText("AI Dictation", { exact: true }).count(),
    1,
    "the group is captioned AI Dictation",
  )
  const rows = (
    await tab
      .locator("[data-setting]")
      .evaluateAll((found) => found.map((row) => row.getAttribute("data-setting")))
  ).filter(
    // A row this group does not expect fails here rather than slipping through: the cleanup's own
    // rows and the three that stand beside them, and nothing else.
    (name) =>
      (name ?? "").startsWith("cleanup") ||
      ["dictation-enabled", "speech-model", "vocabulary"].includes(name),
  )
  assert.deepEqual(
    rows,
    DICTATION_SETTINGS,
    "the switch, the model, the cleanup's rows, then the words",
  )
}

/** A Settings row of the menu, which the bot's own list takes the place of. */
const menuRow = (page) => page.locator('a[href="/settings/appearance"]')

/**
 * Puts the bot's plugin behind the app's floor before the page first draws, so the banner is there the
 * moment the list is. The page then writes the version its host answers — the mock's own 0.29.1, which
 * is behind `MIN_PLUGIN_VERSION` too — so the banner stands on the host's answer, and the seed only
 * spares the flow the beat before that answer lands.
 */
const seedPlugin = (page, profileId) =>
  page.evaluate(async (id) => {
    const { db } = await import("/src/lib/db.ts")
    await db.profiles.update(id, { pluginVersion: "0.1.0" })
  }, profileId)

/**
 * A second bot on the device, so the bot on screen is one this device could be left without: the
 * delete at its foot is a live control rather than the off one a lone unlinked bot wears.
 */
const seedSibling = (page) =>
  page.evaluate(async () => {
    const { db } = await import("/src/lib/db.ts")
    const [profile] = await db.profiles.toArray()
    await db.profiles.add({ ...profile, id: `${profile.id}-sibling`, name: "Sibling bot" })
  })

/**
 * Opens the bot's settings at its own address — the page a bot's Main header presses onto, and the
 * only way in now that the Settings menu lists no bots.
 */
const openSettings = async (page, profileId) => {
  await page.goto(`${app}/settings/bots/${profileId}/advanced`)
  await settled(page)
}

/**
 * The bot's profile, which is where a bot's address lands: its face, its five tabs, the banner its
 * plugin earns and the delete at its foot.
 */
const openProfile = async (page, profileId) => {
  await page.goto(`${app}/settings/bots/${profileId}/profile`)
  await settled(page)
}

/** A Main record, so the bot's own address opens a chat whose header is the way to its settings. */
const seedMain = (page, profileId) =>
  page.evaluate(async (id) => {
    const { db } = await import("/src/lib/db.ts")
    await db.conversations.put({
      id: `main-${id}`,
      profileId: id,
      title: "Bot Chat",
      main: true,
      hermesSessionId: `gots-main-${id}`,
      createdAt: 1,
      updatedAt: 2,
      changedAt: 2,
    })
  }, profileId)

/**
 * One coding session of the bot's, in the project the mock's host names (ADR 0229): the profile's
 * Threads tab draws it as Code's own row, so it stands beside the bot's chats and rooms.
 */
const seedSession = (page, profileId) =>
  page.evaluate(async (id) => {
    const { db } = await import("/src/lib/db.ts")
    // A clock of its own, a minute behind now: the tab heads its rows by when they moved, and a
    // session seeded at the epoch would head a 1970 no reader would see.
    const at = Date.now() - 60_000
    await db.conversations.put({
      // One id across the flow's widths and themes: the chat list a bot carries is merged with the
      // host's, which outlives a pass, so a fresh id each time would draw the row once per pass.
      id: "threads-session",
      profileId: id,
      projectId: "p_1a2b3c4d",
      title: "A coding session",
      hermesSessionId: `gots-session-${id}`,
      createdAt: at,
      updatedAt: at + 1_000,
      changedAt: at + 1_000,
      prs: [],
    })
  }, profileId)

/** The session's row in the profile's Threads tab: its title, and the project it works in. */
const assertSessionRow = async (page) => {
  const rows = page.locator("[data-profile-threads] a")
  await rows
    .filter({ hasText: "A coding session" })
    .first()
    .waitFor({ timeout: 20_000 })
  const words = await rows.filter({ hasText: "A coding session" }).first().innerText()
  assert.ok(
    words.includes("Gots"),
    `the session's row says the project it works in (${words.replace(/\n/g, " · ")})`,
  )
}

/**
 * Opens the bot's settings the way a phone's reader does: its address lands the Main, and the Main's
 * header is the press onto the page. It leaves the chat behind it in history, which is what the phone's
 * back presses are read against.
 */
const openSettingsFromChat = async (page, profileId) => {
  await page.goto(`${app}/b/${profileId}`)
  await page.waitForURL((url) => url.pathname.startsWith("/c/"), { timeout: 20_000 })
  // The chat's title is the press onto the profile, and the profile's own menu is the press onto
  // the pages: two steps in, which is what the back presses below are read against.
  await page.locator('[data-slot="header-title"] a, [data-slot="header-title"] button').click()
  await page.waitForURL((url) => url.pathname === `/settings/bots/${profileId}`, {
    timeout: 15_000,
  })
  await settled(page)
}

/** The profile's `…`: Mute and Advanced settings, the second of which is the list of pages. */
const openAdvancedFromProfile = async (page, profileId) => {
  await page.locator('button[aria-label="Bot settings"]').click()
  const advanced = page.getByText("Advanced settings", { exact: true })
  await advanced.first().waitFor({ timeout: 15_000 })
  await advanced.first().click()
  await page.waitForURL((url) => url.pathname === `/settings/bots/${profileId}/advanced`, {
    timeout: 15_000,
  })
  await settled(page)
}

/**
 * The bar of the profile's tabs is a phone's, whatever window it stands in (ADR 0219): never wider than
 * the 412px the app draws a phone's screen at — Material 3's width, and the width its list lanes keep —
 * and never wider than the lane's own column, whose 16px gutters it keeps like the cards under it.
 * Between those two it is centred, so a drawer or a tablet shows the five icons at the same distance
 * rather than spreading them across the pane. `capped` is the state the 412 is what sets: the bar is
 * narrower than its lane's column, so the number reads exactly.
 */
const assertTabBarLane = async (lane, where, { capped = false } = {}) => {
  const bar = lane.locator("nav")
  // The screen reads its bot from the device, so the bar lands a beat after the address does.
  await bar.first().waitFor({ timeout: 15_000 })
  assert.equal(await bar.count(), 1, `the profile draws one tab bar (${where})`)
  const drawn = await bar.boundingBox()
  const box = await lane.boundingBox()
  assert.ok(drawn && box, `and the bar is drawn, in a lane that is (${where})`)
  assert.ok(
    drawn.width <= 413,
    `the tab bar never passes a phone's 412px (${where}: ${Math.round(drawn.width)})`,
  )
  if (capped)
    assert.ok(
      Math.abs(drawn.width - 412) <= 1,
      `and the 412px is what sets its width there, not the lane (${where}: ${Math.round(drawn.width)})`,
    )
  assert.ok(
    Math.abs(drawn.x + drawn.width / 2 - (box.x + box.width / 2)) <= 1,
    `and it is centred in the lane it stands in (${where}: ${Math.round(drawn.x + drawn.width / 2)} against the lane's ${Math.round(box.x + box.width / 2)})`,
  )
}

/**
 * The `…` a bar trails where that bar sits in the flow rather than floating over what it scrolls: the
 * glyph alone on the bar's own ground, as `BackButton` draws itself there (ADR 0189). A fill of its
 * own is a disc that belongs to a floating bar, and in a popup it is a shade off the surface it
 * stands on.
 */
const assertBarMenuBare = async (page, label) => {
  const fill = await page
    .locator(`button[aria-label="${label}"]`)
    .evaluate((one) => getComputedStyle(one).backgroundColor)
  assert.equal(
    fill,
    "rgba(0, 0, 0, 0)",
    `the profile's … draws no fill of its own, so the bar shows through (${fill})`,
  )
}

/**
 * The profile's one warning: the out-of-date plugin's banner, in the app's own words, with those
 * words on one line and its icon centred on them. Both the line count and the centres are layout, so
 * only a browser can measure them (ADR 0019): the description's height over its own line-height is
 * the count, and the icon's middle against the text's is the centring. One line is the claim the
 * profile's own copy makes — the sentence is cut to what a phone's column holds — and the centring is
 * exact here because a lone description is one row: a row span over one row would leave the icon half
 * the grid's row gap low, which is why the span is asked for only beside a title.
 */
const assertBanner = async (profile, words) => {
  const banner = profile.locator('[data-slot="alert"]').filter({ hasText: words })
  assert.equal(await banner.count(), 1, "the out-of-date plugin's banner is one alert")
  const { icon, text, lines } = await banner.evaluate((element) => {
    const middle = (node) => {
      if (!node) return null
      const box = node.getBoundingClientRect()
      return box.top + box.height / 2
    }
    const held = element.querySelector('[data-slot="alert-description"]')
    const style = held ? getComputedStyle(held) : null
    return {
      icon: middle(element.querySelector(":scope > svg")),
      text: middle(held),
      lines:
        held && style
          ? Math.round(held.getBoundingClientRect().height / Number.parseFloat(style.lineHeight))
          : null,
    }
  })
  assert.ok(icon !== null, "the banner draws its icon")
  assert.ok(text !== null, "the banner draws its text")
  assert.equal(lines, 1, `the banner's words hold one line (${lines})`)
  assert.ok(
    Math.abs(icon - text) < 0.5,
    `the banner's icon is centred on its text (${icon.toFixed(1)} against ${text.toFixed(1)})`,
  )
}

/**
 * The page's foot, which only a browser with layout can prove (ADR 0019): *Delete bot* sits under the
 * last card, inside the column the page's captions and cards stand in, with nothing of that column
 * below it — and no header on the screen carries a delete control, since the trash that used to live
 * there is this button now. The column is the page's own (`[data-bot-settings-list]`), not the pane
 * beside it, so the button's box has to fall inside the column's own.
 */
const assertDeleteAtFoot = async (page, column) => {
  const remove = column.getByRole("button", { name: "Delete bot", exact: true })
  assert.equal(await remove.count(), 1, "the page carries one button reading Delete bot")
  // One on the screen, not one in the column: a second control anywhere else — a row, a card, the
  // pane beside — is a second answer to where a bot is deleted.
  assert.equal(
    await page.getByRole("button", { name: "Delete bot", exact: true }).count(),
    1,
    "and it is the page's only one",
  )
  assert.equal(
    await remove.isDisabled(),
    false,
    "the device holds a bot to fall back on, so the control is live",
  )
  assert.equal(
    await page.locator("header").getByRole("button", { name: /delete|remove/i }).count(),
    0,
    "and no header carries a delete control",
  )
  const cards = column.locator("[data-settings-group]")
  const last = await cards.nth((await cards.count()) - 1).boundingBox()
  assert.ok(last, "the page's last card has a box")
  const geometry = await column.evaluate((element) => {
    const box = (node) => {
      const rect = node.getBoundingClientRect()
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right }
    }
    const button = [...element.querySelectorAll("button")].find(
      (one) => (one.textContent ?? "").trim() === "Delete bot",
    )
    if (!button) return null
    const at = box(button)
    const below = [...element.querySelectorAll("*")].filter(
      (node) => !button.contains(node) && box(node).bottom > at.bottom + 1,
    )
    return { button: at, column: box(element), below: below.map((node) => node.tagName) }
  })
  assert.ok(geometry, "the button is inside the page's own column")
  assert.ok(
    geometry.button.top >= last.y + last.height,
    `the button's top is below the last card's bottom (${Math.round(geometry.button.top)} over ${Math.round(last.y + last.height)})`,
  )
  assert.ok(
    geometry.button.left >= geometry.column.left - 1 &&
      geometry.button.right <= geometry.column.right + 1,
    `the button is inside the column's own width (${Math.round(geometry.button.left)}…${Math.round(geometry.button.right)} in ${Math.round(geometry.column.left)}…${Math.round(geometry.column.right)})`,
  )
  assert.deepEqual(
    geometry.below,
    [],
    `nothing in the column sits below the button (${geometry.below.join(", ")})`,
  )
  assert.ok(
    Math.abs(geometry.column.bottom - geometry.button.bottom) <= 1,
    `the column ends on the button (${geometry.column.bottom.toFixed(1)} against ${geometry.button.bottom.toFixed(1)})`,
  )

  // A live control is one that does something: the tap asks first, in the words the bot's kind
  // settled, and a cancel leaves the bot where it was. A disabled or dead button would pass every
  // number above, so the tap is the proof that the foot is a control and not a label.
  await remove.click()
  const dialog = page.locator('[role="alertdialog"]')
  await dialog.waitFor({ timeout: 15_000 })
  assert.equal(
    (await dialog.locator('[data-slot="alert-dialog-title"]').textContent())?.trim(),
    "Delete Test bot?",
    "the tap asks first, naming the bot",
  )
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
  await dialog.waitFor({ state: "detached", timeout: 15_000 })
  await settled(page)
  assert.ok(
    await column.isVisible(),
    "and cancelling leaves the page it stands on where it was",
  )
}

/**
 * A delete the host refuses, in the confirmation the tap opened: the host's own words, printed in
 * the dialog's notice, are a path, a slug and an error's name — tokens no line breaks at a space.
 * Whether they stayed inside the dialog is geometry, so it is a browser's to say (ADR 0019): the
 * dialog is one grid column, and a child that asks for more width than the dialog has takes every
 * sibling past its edge, which a render without layout draws as if it fitted.
 */
const HOST_REFUSAL =
  "Could not remove profile directory /opt/data/profiles/coder: [Errno 16] Device or resource busy: " +
  "PosixPath('/opt/data/profiles/coder'). Deletion of profile 'coder' did not finish: " +
  "/opt/data/profiles/coder still holds its files. Finish it with `hermes profile delete coder`, " +
  "or keep it with `hermes profile rename coder <new-name>`."

const assertRefusedDelete = async (page, profileId, shot) => {
  // A host's default profile is unlinked rather than deleted, and its refusal is a different write:
  // the bot is given the name the host's words speak of, on the screen that is already reading it.
  await page.evaluate(async (id) => {
    const { db } = await import("/src/lib/db.ts")
    await db.profiles.update(id, { hermesProfile: "coder" })
  }, profileId)
  // What the write asked for, so the case reads the route rather than the confirmation's copy: a bot
  // at the host's default profile would unlink instead, and the tap would have gone somewhere else.
  const refused = []
  await page.route("**/api/plugins/gots/**", (route) => {
    if (route.request().method() === "DELETE" && /\/profiles\/[^/]+$/.test(route.request().url())) {
      refused.push(new URL(route.request().url()).pathname)
      return route.fulfill({ status: 409, json: { error: { message: HOST_REFUSAL } } })
    }
    return route.fallback()
  })
  const remove = page.getByRole("button", { name: "Delete bot", exact: true })
  await remove.click()
  const dialog = page.locator('[role="alertdialog"]')
  await dialog.waitFor({ timeout: 15_000 })
  await dialog.getByRole("button", { name: "Delete", exact: true }).click()
  const notice = dialog.locator('[data-slot="alert"]')
  await notice.waitFor({ timeout: 15_000 })
  await settled(page)
  assert.equal(refused.length, 1, `the tap asked the host to delete the profile (${refused.join()})`)
  assert.ok(
    refused[0].endsWith("/profiles/coder"),
    `and it named the profile the host refuses (${refused[0]})`,
  )
  assert.equal(
    (await notice.locator('[data-slot="alert-description"]').innerText()).trim(),
    HOST_REFUSAL,
    "the refusal stands in the closed-off confirmation, in the host's own words",
  )
  await shot("refused-delete")
  const boxes = await dialog.evaluate((element) => {
    const box = (node) => {
      const rect = node.getBoundingClientRect()
      return { left: rect.left, right: rect.right }
    }
    return {
      dialog: box(element),
      children: [...element.children].map((child) => ({
        slot: child.dataset.slot ?? child.tagName.toLowerCase(),
        ...box(child),
      })),
    }
  })
  for (const child of boxes.children)
    assert.ok(
      child.left >= boxes.dialog.left - 1 && child.right <= boxes.dialog.right + 1,
      `the ${child.slot} stands inside the dialog it belongs to (${Math.round(child.left)}…${Math.round(child.right)} in ${Math.round(boxes.dialog.left)}…${Math.round(boxes.dialog.right)})`,
    )
  // Inside is not the whole of it: a notice told to clip would hold every box above while cutting
  // the words off at its own edge, so the words have to fit the boxes they are drawn in.
  const ink = await notice.evaluate((element) => {
    const words = element.querySelector('[data-slot="alert-description"]')
    return [
      { what: "the notice", box: element },
      { what: "its words", box: words },
    ].map(({ what, box }) => ({
      what,
      across: box.scrollWidth - box.clientWidth,
      down: box.scrollHeight - box.clientHeight,
    }))
  })
  for (const one of ink)
    assert.ok(
      one.across <= 1 && one.down <= 1,
      `${one.what} hold no more than they show (${one.across}px across, ${one.down}px down past their box)`,
    )
  // The words are the reader's to put away, and the bot is still there to delete: a refusal that
  // closed the dialog or removed the bot would pass every number above.
  await notice.getByRole("button", { name: "Dismiss", exact: true }).click()
  await notice.waitFor({ state: "detached", timeout: 15_000 })
  await dialog.waitFor({ state: "visible", timeout: 15_000 })
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
  await dialog.waitFor({ state: "detached", timeout: 15_000 })
  await settled(page)
  assert.equal(
    await page.getByRole("button", { name: "Delete bot", exact: true }).count(),
    1,
    "and the bot is still there, one tap from being deleted again",
  )
}

/**
 * The bot's list of pages: drawn, wholly on screen, its rows there at both widths, and — the one
 * thing a browser is here for — the banner over them and a row's own words. Answers the list.
 */
const assertList = async (page, viewport) => {
  const list = page.locator("[data-bot-settings-list]")
  await list.waitFor({ timeout: 15_000 })
  await settled(page)
  const box = await list.boundingBox()
  assert.ok(box, "the bot's list of pages has a box")
  assert.ok(box.width > 0 && box.height > 0, "the list is drawn, not collapsed")
  assert.ok(
    box.x >= -1 && box.x + box.width <= viewport.width + 1,
    `the list is on screen at ${viewport.width}px (${Math.round(box.x)}…${Math.round(box.x + box.width)})`,
  )
  for (const [segment, title] of PACES) {
    const row = list.locator(`[data-bot-page="${segment}"]`)
    await row.waitFor({ timeout: 15_000 })
    assert.equal(await row.count(), 1, `${title} has a row in the list`)
  }
  assert.equal(
    await list.getByText(CODING, { exact: true }).count(),
    1,
    "Coding's row says what it holds, verbatim",
  )
  // The list has no headings at all now: its pages sit in cards separated by gaps (ADR 0055).
  assert.equal(
    await list.getByRole("heading").count(),
    0,
    "the list carries no headings — its groups are cards, not headings",
  )
  // Two sections, and one card of pages inside each: Gots's own two pages, then the host's tabs and
  // the app's providers beside them (ADR 0234).
  assert.equal(
    await list.getByText("Gots", { exact: true }).count(),
    1,
    "the list is captioned Gots",
  )
  assert.equal(
    await list.getByText("Hermes", { exact: true }).count(),
    1,
    "and Hermes",
  )
  const cards = list
    .locator("[data-settings-group]")
    .filter({ has: page.locator("[data-bot-page]") })
  const count = await cards.count()
  assert.equal(count, 2, `one card of pages a section (${count})`)
  let previous = null
  for (let i = 0; i < count; i++) {
    const box = await cards.nth(i).boundingBox()
    assert.ok(box, `card ${i + 1} has a box`)
    if (previous) {
      assert.ok(
        box.y >= previous.y + previous.height + 4,
        `card ${i + 1} is separated from the one above by a gap (${Math.round(box.y)} over ${Math.round(previous.y + previous.height)})`,
      )
    }
    previous = box
  }
  return list
}

/** Whether two boxes are the same box, to a pixel — an animation or a reflow may leave a fraction. */
const same = (one, two) =>
  ["x", "y", "width", "height"].every((key) => Math.abs(one[key] - two[key]) <= 1)

/**
 * The profile's routines tab draws its rows as its threads tab draws threads: no bot's face on the
 * mark's corner and no repeat of the name in the line, since every row there is that one bot's and
 * the screen's own face and name are over them.
 */
const assertRoutineRows = async (page) => {
  const rows = page.locator("[data-profile-upcoming] a")
  await rows.first().waitFor({ timeout: 15_000 })
  assert.equal(
    await page.locator('[data-profile-upcoming] [data-slot="row-mark"] [role="img"]').count(),
    0,
    "no routine row wears the bot's face on its corner",
  )
  const name = (await page.locator("[data-bot-profile-name]").innerText()).trim()
  const words = await rows.allInnerTexts()
  assert.ok(
    !words.some((one) => one.includes(name)),
    `no routine row says the bot's name again (${words.join(" | ")})`,
  )
}

/**
 * A file nobody wrote yet, on a screen of its own: the empty state standing where its words would
 * be, under the file's own mark, with the bar's pencil the only control that opens the editor — the
 * second CTA the line used to carry under it repeated what the bar already holds. Back lands on the
 * profile the card opened it from.
 */
const assertEmptyFile = async (page, profileId, shot) => {
  await page.locator('[data-profile-file-card="memory"]').click()
  await page.waitForURL((url) => url.pathname === `/settings/bots/${profileId}/bot/memory`, {
    timeout: 15_000,
  })
  await settled(page)
  const empty = page.locator("[data-slot='profile-file-empty']")
  await empty.waitFor({ timeout: 15_000 })
  assert.equal(
    (await empty.innerText()).trim(),
    "Nothing written here yet.",
    "the empty file says what it lacks, in one line",
  )
  assert.equal(
    await page.getByRole("button", { name: "Write it", exact: true }).count(),
    0,
    "the empty file offers no second way in beside the bar's pencil",
  )
  await page.mouse.move(0, 0)
  await shot("file-empty")
  await page.goBack()
  await page.waitForURL((url) => url.pathname === `/settings/bots/${profileId}/profile`, {
    timeout: 15_000,
  })
  await settled(page)
}

/**
 * The providers this bot has been given (ADR 0256), at the end of its Settings tab: the model
 * providers it holds a key for and the voices it holds one for, under a caption each and A to Z
 * inside one, with the row that adds a provider last in a card of its own. That row opens the sheet
 * of every provider the host knows, and a row opens the provider's own screen — the key field
 * carrying the host's mask as its hint and the address the bot holds. Nothing is written: the sheet is
 * opened, read and shut, and the screen is opened and left by its back.
 */
const assertProviders = async (page, profileId, shot) => {
  const section = page.locator("[data-profile-providers]")
  await section.waitFor({ timeout: 15_000 })
  // The section's own read lands after the profile's, and its two halves land apart: the voices come
  // from the copy this device cached and the model providers from a fresh read, so the row the host
  // holds a key for is what the section is waited for — the last of them to be drawn. The same hold
  // is taken on the way back, where the section mounts anew and would otherwise repaint under the
  // assertion that follows it.
  await section
    .locator('[data-setting="provider-llm:openai"]')
    .waitFor({ timeout: 15_000 })
  const rows = await section
    .locator("[data-setting^='provider-']")
    .evaluateAll((all) => all.map((one) => one.getAttribute("data-setting") ?? ""))
  assert.deepEqual(
    rows,
    ["provider-llm:openai", "provider-stt:elevenlabs", "provider-stt:groq", "provider-add"],
    `the providers this bot holds, A to Z per kind, then the row that adds one (${rows.join(", ")})`,
  )
  const captions = await section
    .locator(":scope > p")
    .evaluateAll((all) => all.map((one) => (one.textContent ?? "").trim()))
  assert.deepEqual(
    captions,
    ["Providers"],
    `one caption over every provider the bot holds (${captions.join(", ")})`,
  )
  assert.equal(
    await page.locator("[data-profile-providers] input").count(),
    0,
    "no text box sits inside a settings card",
  )
  await section.scrollIntoViewIfNeeded()
  await page.mouse.move(0, 0)
  await shot("profile-providers")

  await page.locator('[data-setting="provider-add"]').click()
  await page.locator('[data-provider-pick="llm:groq"]').waitFor({ timeout: 15_000 })
  assert.ok(
    await page.getByText("Add Provider", { exact: true }).first().isVisible(),
    "the sheet names what it adds",
  )
  await page.mouse.move(0, 0)
  await shot("profile-providers-sheet")
  await page.keyboard.press("Escape")
  await page
    .locator('[data-provider-pick="llm:groq"]')
    .waitFor({ state: "detached", timeout: 15_000 })

  await page.locator('[data-setting="provider-llm:openai"]').click()
  // At this width the form is a card over the profile a reader pressed, not an address of its own: the
  // profile stays behind it, and shutting it leaves the reader where they were.
  await page.locator('[data-provider-card="llm:openai"]').waitFor({ timeout: 15_000 })
  assert.equal(
    await page.locator("[data-profile-providers]").count(),
    1,
    "the card opens over the profile, which stands behind it",
  )
  assert.equal(
    await page.locator("[data-provider-key]").getAttribute("placeholder"),
    "sk-o...c123",
    "the key field hints at the mask the host made, and holds nothing to write",
  )
  assert.equal(
    await page.locator("[data-provider-key]").inputValue(),
    "",
    "the field is empty, so an empty Save keeps the key that is there",
  )
  await page.mouse.move(0, 0)
  await shot("profile-provider")
  await page.keyboard.press("Escape")
  await page
    .locator('[data-provider-card="llm:openai"]')
    .waitFor({ state: "detached", timeout: 15_000 })
  const returned = await page
    .locator("[data-profile-providers] [data-setting^='provider-']")
    .evaluateAll((all) => all.map((one) => one.getAttribute("data-setting") ?? ""))
  assert.deepEqual(
    returned,
    ["provider-llm:openai", "provider-stt:elevenlabs", "provider-stt:groq", "provider-add"],
    `the section is still the profile's after the card shuts (${returned.join(", ")})`,
  )
}

/** ≥1024px: the menu's pane becomes the list, and a page swaps into the pane beside it. */
const wide = async ({ page, profileId, shot }) => {
  const viewport = page.viewportSize()
  assert.ok(viewport, "the page has a viewport")
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  await seedPlugin(page, profileId)
  await seedSibling(page)
  await seedMain(page, profileId)
  await openSettings(page, profileId)
  await shot("bot")
  assert.equal(await menuRow(page).count(), 0, "the bot's list takes the Settings menu's pane")
  const list = await assertList(page, viewport)
  const top = await list.boundingBox()
  const kept = await list.elementHandle()
  assert.ok(top && kept, "the list is a box and an element of its own")

  const general = page.getByRole("heading", { level: 1, name: "General", exact: true })
  await general.waitFor({ timeout: 15_000 })
  const generalBox = await general.boundingBox()
  assert.ok(generalBox, "General's page has a box")
  assert.ok(
    top.x + top.width <= generalBox.x + 1,
    `General sits in the pane beside the list (list ends at ${Math.round(top.x + top.width)}, page starts at ${Math.round(generalBox.x)})`,
  )
  await shot("general")

  const coding = list.locator('[data-bot-page="coding"]')
  const scrolledTo = () =>
    list.evaluate((element) => {
      // The pane the rows scroll in is the list's own column, not the list: ask the ancestor that
      // actually scrolls, so the number is the reader's place rather than an always-zero element.
      for (let node = element.parentElement; node; node = node.parentElement)
        if (node.scrollHeight > node.clientHeight + 1) return node.scrollTop
      return 0
    })
  await coding.scrollIntoViewIfNeeded()
  await settled(page)
  const before = await list.boundingBox()
  const scroll = await scrolledTo()
  assert.ok(before, "the list has a box to hold its place by")
  // Two sections of pages still fit a laptop's pane, so the row is reached without scrolling it: the
  // number says the list keeps its place either way, and a taller list scrolls as it always did.
  assert.ok(scroll >= 0, `reaching Coding left the list's pane at ${scroll}px`)
  await coding.click()
  await page.waitForURL((url) => url.pathname === `/settings/bots/${profileId}/coding`, {
    timeout: 15_000,
  })
  await settled(page)
  await page.getByRole("heading", { level: 1, name: "Coding", exact: true }).waitFor({
    timeout: 15_000,
  })
  assert.equal(
    await page.getByRole("heading", { level: 1, name: "General", exact: true }).count(),
    0,
    "the pane beside the list swapped from General to Coding",
  )
  assert.ok(
    await kept.evaluate((element) => element.isConnected),
    "the list is the same element it was",
  )
  assert.ok(await list.isVisible(), "the list is still on screen beside the page")
  assert.equal(await scrolledTo(), scroll, "and the swap left that scroll where it was")
  const after = await list.boundingBox()
  assert.ok(after, "the list still has a box")
  assert.ok(same(before, after), "the list's box did not move while the pane beside it swapped")
  await shot("coding")

  // The host's browser tab, drawn by the same page as General and Coding (ADR 0234): a page of its
  // own in the pane beside the list, its keys read from the host.
  await list.locator('[data-bot-page="browser-settings"]').click()
  await page.waitForURL((url) => url.pathname === `/settings/bots/${profileId}/browser-settings`, {
    timeout: 15_000,
  })
  await settled(page)
  await page.getByRole("heading", { level: 1, name: "Browser", exact: true }).waitFor({
    timeout: 15_000,
  })
  await page.locator('[data-setting="browser.headed"]').waitFor({ timeout: 15_000 })
  assert.equal(
    await page.locator('[data-setting^="browser."]').count(),
    15,
    "every key the host's browser section declares is a row, not the handful a fixture guessed",
  )
  await shot("browser")
  // The rows past the fold: the real-profile and dialog keys are the ones a hand-written fixture
  // left out, so the tail of the page is the part worth seeing.
  await page.locator('[data-setting="browser.dialog_timeout_s"]').scrollIntoViewIfNeeded()
  await shot("browser-tail")

  // Speech-to-text is that same page over the host's stt tab (ADR 0234): the keys it declares, and
  // none of the bespoke rows its own page used to carry.
  await list.locator('[data-bot-page="speech-to-text"]').click()
  await page.waitForURL((url) => url.pathname === `/settings/bots/${profileId}/speech-to-text`, {
    timeout: 15_000,
  })
  await settled(page)
  await page.getByRole("heading", { level: 1, name: "Speech-to-text", exact: true }).waitFor({
    timeout: 15_000,
  })
  await page.locator('[data-setting="stt.enabled"]').waitFor({ timeout: 15_000 })
  assert.ok(
    (await page.locator('[data-setting^="stt."]').count()) > 10,
    "the tab draws the host's stt section, not three keys of it",
  )
  await shot("speech-to-text")
  // And its provider cards, one per vendor the host files keys under.
  await page.locator('[data-setting="stt.deepinfra.model"]').scrollIntoViewIfNeeded()
  await shot("speech-to-text-tail")

  await page.goto(`${app}/settings/dictation`)
  await page.getByRole("tab", { name: "Bots" }).waitFor({ timeout: 15_000 })
  await page.getByRole("tab", { name: "Bots" }).click()
  const fromSection = page.locator(`[data-dictation-bot="${profileId}"]`).first()
  await fromSection.waitFor({ timeout: 15_000 })
  await fromSection.click()
  await page.waitForURL((url) => url.pathname.startsWith(`/settings/bots/${profileId}/`), {
    timeout: 15_000,
  })
  await settled(page)
  await page.getByRole("button", { name: "Back", exact: true }).click()
  await page.waitForURL((url) => url.pathname === "/settings/dictation", { timeout: 15_000 })
  await settled(page)
  assert.ok(
    await page.getByRole("heading", { level: 1, name: "AI Dictation", exact: true }).isVisible(),
    "back from a bot's page opened in AI Dictation returns to AI Dictation",
  )
  await shot("back-to-section")

  // Last, the profile itself: the screen a bot's address draws, wearing the banner its plugin
  // earned under its bar and over its face — one line of it, its icon centred — with the deletion at
  // the foot of its own column.
  await seedSession(page, profileId)
  await page.goto(`${app}/settings/bots/${profileId}`)
  await settled(page)
  await page
    .locator('[data-profile-threads], [data-profile-empty="threads"]')
    .first()
    .waitFor({ timeout: 15_000 })
  const threads = await page.locator("[data-profile-threads] a").allInnerTexts()
  assert.ok(
    !threads.some((one) => /^Main\b/.test(one)),
    `the profile's threads draw no Main row (${threads.join(" | ")})`,
  )
  await assertSessionRow(page)
  await shot("threads")

  await openProfile(page, profileId)
  const profile = page.locator("[data-profile-profile]")
  await profile.waitFor({ timeout: 15_000 })
  const banner = await bannerOf(page)
  assert.equal(
    await page.getByText(banner, { exact: true }).count(),
    1,
    "the profile wears the out-of-date plugin's banner, in its own words",
  )
  await assertBanner(page.locator("[data-bot-profile]"), banner)
  // The profile from its top — its files over its brain, with no row between them for the switch
  // that is its host's page's now (ADR 0250).
  await page.mouse.move(0, 0)
  await shot("profile-top")
  await assertDeleteAtFoot(page, profile)
  await assertRefusedDelete(page, profileId, shot)
  // The confirm's Cancel was the last press, and a row answers a pointer left over it: the shots
  // below are of the page as it reads, not of the row under the cursor.
  await page.mouse.move(0, 0)
  await shot("profile")
  // A file nobody wrote yet, on a screen of its own: the empty state the pencil fills.
  await assertEmptyFile(page, profileId, shot)

  // The profile's Settings tab carries the AI Dictation group: the settings the host's `stt` tab
  // cannot hold (ADR 0234), with the bot's words a screen further in.
  await assertDictation(page)
  await shot("profile-dictation")

  // What the two picks look like: the level's four cards, and the bot's own models. Neither is a
  // write — the sheet is opened, read and shut again.
  await page.locator('[data-setting="cleanup-level"]').click()
  await page.locator("[data-cleanup-level]").first().waitFor({ timeout: 15_000 })
  await page.mouse.move(0, 0)
  await shot("profile-dictation-level")
  await page.keyboard.press("Escape")
  await page.locator("[data-cleanup-level]").first().waitFor({ state: "detached", timeout: 15_000 })
  await page.locator('[data-setting="cleanup-model"]').click()
  await page.getByRole("dialog").waitFor({ timeout: 15_000 })
  await page.mouse.move(0, 0)
  await shot("profile-dictation-model")
  await page.keyboard.press("Escape")
  await page.getByRole("dialog").waitFor({ state: "detached", timeout: 15_000 })
  await page.locator('[data-setting="vocabulary"]').click()
  await page.waitForURL((url) => url.pathname === `/settings/bots/${profileId}/bot/vocabulary`, {
    timeout: 15_000,
  })
  await settled(page)
  await page
    .getByRole("heading", { level: 1, name: "Vocabulary", exact: true })
    .waitFor({ timeout: 15_000 })
  await shot("profile-vocabulary")
  await page
    .locator("header")
    .filter({ hasText: "Vocabulary" })
    .getByRole("button", { name: "Back", exact: true })
    .click()
  await page.waitForURL((url) => url.pathname === `/settings/bots/${profileId}/profile`, {
    timeout: 15_000,
  })
  await settled(page)

  // The providers this bot has been given, and the two states a reader reaches from them. Last of the
  // profile's own steps, since its shots scroll the tab and the drawer below is a fresh address.
  await assertProviders(page, profileId, shot)

  // The profile over the bot's own chat, which is a drawer from this width (ADR 0219): one bar over
  // it, one close, and its capability pages stand inside it rather than leaving the chat (ADR 0221).
  await seedMain(page, profileId)
  await page.goto(`${app}/c/main-${profileId}`)
  await settled(page)
  await page
    .locator('[data-slot="header-title"] button, [data-slot="header-title"] a')
    .first()
    .click()
  const drawer = page.locator("[data-popup-form='drawer']")
  await drawer.waitFor({ timeout: 15_000 })
  await settled(page)
  assert.equal(await drawer.locator("header").count(), 1, "the drawer wears one bar")
  assert.equal(
    await drawer.getByRole("button", { name: "Close", exact: true }).count(),
    1,
    "and one close control over the chat",
  )
  await assertBarMenuBare(page, "Bot settings")
  // The drawer this flow opens: a 412px lane, so its own gutters set the bar and the 412 does not bind.
  await assertTabBarLane(drawer, "a 1024px drawer")
  await shot("drawer")

  await drawer.locator('[data-profile-tab="profile"]').click()
  await drawer.locator('[data-bot-page="mcps"]').click()
  await page.locator("[data-mcp-tab]").waitFor({ timeout: 15_000 })
  assert.equal(
    new URL(page.url()).pathname,
    `/c/main-${profileId}`,
    "the MCP page opens with the chat still the screen",
  )
  assert.equal(
    await drawer.locator("[data-bot-profile-page]").getAttribute("data-bot-profile-page"),
    "mcps",
    "inside the drawer it was opened from",
  )
  await shot("drawer-mcps")

  await page.getByRole("button", { name: "Back", exact: true }).click()
  await page.locator("[data-profile-profile]").waitFor({ timeout: 15_000 })
  assert.equal(
    new URL(page.url()).pathname,
    `/c/main-${profileId}`,
    "back from the page returns to the profile, in the same drawer",
  )
  await page.getByRole("button", { name: "Close", exact: true }).click()
  await drawer.waitFor({ state: "detached", timeout: 15_000 })
  assert.ok(new URL(page.url()).pathname.startsWith("/c/"), "and its close lands the chat")

  // The bar a phone is drawn at, on the displays wider than it: 412px centred in the drawer a laptop
  // opens, and in the screen a tablet pushes (ADR 0219).
  await page.setViewportSize({ width: 1440, height: 900 })
  await settled(page)
  await page
    .locator('[data-slot="header-title"] button, [data-slot="header-title"] a')
    .first()
    .click()
  await drawer.waitFor({ timeout: 15_000 })
  await settled(page)
  await assertTabBarLane(drawer, "a 1440px drawer", { capped: true })
  await shot("drawer-wide")
  await page.getByRole("button", { name: "Close", exact: true }).click()
  await drawer.waitFor({ state: "detached", timeout: 15_000 })
  await page.setViewportSize({ width: 768, height: 1024 })
  await openProfile(page, profileId)
  // The words are cut to a phone's column, so the tablet's wider one holds them on one line too.
  await assertBanner(page.locator("[data-bot-profile]"), await bannerOf(page))
  await assertTabBarLane(page.locator("[data-bot-profile]"), "a 768px screen", { capped: true })
  await shot("tablet")
  // And the routines tab keeps the threads tab's rule at this width too, where the profile is a
  // screen rather than a drawer.
  await page.goto(`${app}/settings/bots/${profileId}/upcoming`)
  await settled(page)
  await assertRoutineRows(page)
  await shot("upcoming")
  // Back to the width this flow is, before the door is read: the legs below say they are read at 1024px.
  await page.setViewportSize(viewport)

  // A bot whose host names no chat at all: its door draws the chat it could not open, saying why
  // (ADR 0221), and its bar is the way onto the profile.
  // Every chat of the bot's, whichever id the host named its Main by, so the door has none to open.
  await page.evaluate(async (id) => {
    const { db } = await import("/src/lib/db.ts")
    await db.conversations.where("profileId").equals(id).delete()
  }, profileId)
  await page.route("**/plugins/gots/chats", (route) =>
    route.fulfill({ json: { object: "gots.chats", chats: {} } }),
  )
  await page.goto(`${app}/b/${profileId}`)
  await page.locator("[data-slot='bot-door']").waitFor({ timeout: 15_000 })
  // The door stands from the press and says it is asking until the host has answered (ADR 0222), so
  // the sentence is waited for rather than read off the first frame.
  await page
    .locator("[data-bot-door-words]")
    .filter({ hasText: "couldn't make a chat" })
    .waitFor({ timeout: 15_000 })
  assert.equal(
    (await page.locator("[data-bot-door-words]").innerText()).trim(),
    "This bot's host couldn't make a chat.",
    "the door says why there is no chat",
  )
  assert.equal(
    await page.locator("[data-slot='bot-door'] textarea, [data-slot='bot-door'] [role='textbox']").count(),
    0,
    "and draws no field, since there is nothing to send into",
  )
  await shot("door")

  assert.deepEqual(errors, [], `no error on the page (${errors.join("; ")})`)
}

/** 390px: the list pushes over the chat it was opened from, a page over the list, and back lands where it came from. */
const phone = async ({ page, profileId, shot }) => {
  const viewport = page.viewportSize()
  assert.ok(viewport, "the page has a viewport")
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  await seedPlugin(page, profileId)
  await seedSibling(page)
  await seedMain(page, profileId)
  await seedSession(page, profileId)
  await openSettingsFromChat(page, profileId)
  // The bot's Main is no row of a list (ADR 0182): the profile's own tab draws its side chats and
  // rooms, never its own conversation with its host. The tab draws nothing until its read answers,
  // so the wait is for the body it lands on either way.
  await page
    .locator('[data-profile-threads], [data-profile-empty="threads"]')
    .first()
    .waitFor({ timeout: 15_000 })
  const titles = await page.locator("[data-profile-threads] a").allInnerTexts()
  assert.ok(
    !titles.some((one) => /^Main\b/.test(one)),
    `the profile's threads draw no Main row (${titles.join(" | ")})`,
  )
  await assertSessionRow(page)
  await shot("bot")
  // Its routines tab draws each routine as its threads tab draws a thread: the bot's face and name
  // are the screen's, over the rows, and no row says them again.
  await page.locator('[data-profile-tab="upcoming"]').click()
  await assertRoutineRows(page)
  await shot("upcoming")
  // The profile opens on what the bot is saying; its own tab is the fifth press, where its files,
  // its models, its capabilities and its deletion stand.
  await page.locator("[data-bot-profile]").waitFor({ timeout: 15_000 })
  await page.locator('[data-profile-tab="profile"]').click()
  const profile = page.locator("[data-profile-profile]")
  await profile.waitFor({ timeout: 15_000 })
  // The phone's column is the one the words are cut to, so this is where the one line is read at
  // its narrowest.
  await assertBanner(page.locator("[data-bot-profile]"), await bannerOf(page))
  assert.equal(
    await page.locator("[data-bot-settings-list]").count(),
    0,
    "the bot's address is its profile, not the list of pages",
  )
  // The profile from its top — its files over its brain, with no row between them for the switch
  // that is its host's page's now (ADR 0250).
  await page.mouse.move(0, 0)
  await shot("profile-top")
  await assertDeleteAtFoot(page, profile)
  await assertRefusedDelete(page, profileId, shot)
  await assertBarMenuBare(page, "Bot settings")
  // As on the laptop: a pointer left over a row is the row lit, and the shot is of the page.
  await page.mouse.move(0, 0)
  await shot("profile")
  // A file nobody wrote yet, on a screen of its own: the empty state the pencil fills.
  await assertEmptyFile(page, profileId, shot)

  // The AI Dictation group on a phone, and the words it opens a step further in.
  await assertDictation(page)
  await shot("profile-dictation")

  // What the two picks look like: the level's four cards, and the bot's own models. Neither is a
  // write — the sheet is opened, read and shut again.
  await page.locator('[data-setting="cleanup-level"]').click()
  await page.locator("[data-cleanup-level]").first().waitFor({ timeout: 15_000 })
  await page.mouse.move(0, 0)
  await shot("profile-dictation-level")
  await page.keyboard.press("Escape")
  await page.locator("[data-cleanup-level]").first().waitFor({ state: "detached", timeout: 15_000 })
  await page.locator('[data-setting="cleanup-model"]').click()
  await page.getByRole("dialog").waitFor({ timeout: 15_000 })
  await page.mouse.move(0, 0)
  await shot("profile-dictation-model")
  await page.keyboard.press("Escape")
  await page.getByRole("dialog").waitFor({ state: "detached", timeout: 15_000 })
  await page.locator('[data-setting="vocabulary"]').click()
  await page.waitForURL((url) => url.pathname === `/settings/bots/${profileId}/bot/vocabulary`, {
    timeout: 15_000,
  })
  await settled(page)
  await page
    .getByRole("heading", { level: 1, name: "Vocabulary", exact: true })
    .waitFor({ timeout: 15_000 })
  await shot("profile-vocabulary")
  await page
    .locator("header")
    .filter({ hasText: "Vocabulary" })
    .getByRole("button", { name: "Back", exact: true })
    .click()
  await page.waitForURL((url) => url.pathname === `/settings/bots/${profileId}/profile`, {
    timeout: 15_000,
  })
  await settled(page)

  await openAdvancedFromProfile(page, profileId)
  assert.equal(await menuRow(page).count(), 0, "no Settings menu is drawn under the list")
  const back = page.getByRole("button", { name: "Back", exact: true })
  await back.waitFor({ timeout: 15_000 })
  assert.ok(await back.isVisible(), "the list screen pushes with a back control")
  const list = await assertList(page, viewport)
  await shot("list")

  await list.locator('[data-bot-page="coding"]').click()
  await page.waitForURL((url) => url.pathname === `/settings/bots/${profileId}/coding`, {
    timeout: 15_000,
  })
  await settled(page)
  await page.getByRole("heading", { level: 1, name: "Coding", exact: true }).waitFor({
    timeout: 15_000,
  })
  assert.ok(await back.isVisible(), "the page pushes with a back control of its own")
  assert.equal(
    await list.isVisible(),
    false,
    "the page covers the list rather than sitting beside it",
  )
  await shot("page")

  await page.goBack()
  await page.waitForURL((url) => url.pathname === `/settings/bots/${profileId}/advanced`, {
    timeout: 15_000,
  })
  await settled(page)
  assert.ok(await list.isVisible(), "back from the page returns to the list")
  assert.equal(
    await menuRow(page).count(),
    0,
    "back from the page does not skip the list for Settings",
  )
  await shot("back-to-list")

  // The host's browser tab on a phone: the row sits under General's and the page pushes over the
  // list like any other (ADR 0234).
  await list.locator('[data-bot-page="browser-settings"]').click()
  await page.waitForURL((url) => url.pathname === `/settings/bots/${profileId}/browser-settings`, {
    timeout: 15_000,
  })
  await settled(page)
  await page.getByRole("heading", { level: 1, name: "Browser", exact: true }).waitFor({
    timeout: 15_000,
  })
  await page.locator('[data-setting="browser.headed"]').waitFor({ timeout: 15_000 })
  await shot("browser")
  await page.goBack()
  await page.waitForURL((url) => url.pathname === `/settings/bots/${profileId}/advanced`, {
    timeout: 15_000,
  })
  await settled(page)

  // And the speech tab on a phone, whose user's own settings page this replaces (ADR 0234).
  await list.locator('[data-bot-page="speech-to-text"]').click()
  await page.waitForURL((url) => url.pathname === `/settings/bots/${profileId}/speech-to-text`, {
    timeout: 15_000,
  })
  await settled(page)
  await page.getByRole("heading", { level: 1, name: "Speech-to-text", exact: true }).waitFor({
    timeout: 15_000,
  })
  await page.locator('[data-setting="stt.enabled"]').waitFor({ timeout: 15_000 })
  await shot("speech-to-text")
  await page.goBack()
  await page.waitForURL((url) => url.pathname === `/settings/bots/${profileId}/advanced`, {
    timeout: 15_000,
  })
  await settled(page)

  // Out of the list the way it was entered: one step back to the profile tab it was opened from,
  // which is an address of its own, and from there to the chat behind it.
  await page.goBack()
  await page.waitForURL((url) => url.pathname.startsWith(`/settings/bots/${profileId}`), {
    timeout: 15_000,
  })
  await settled(page)
  assert.ok(
    await page.locator("[data-bot-profile]").isVisible(),
    "back from the list draws the profile, not Settings",
  )

  for (let step = 0; step < 3 && !new URL(page.url()).pathname.startsWith("/c/"); step += 1) {
    await page.goBack()
    await settled(page)
  }
  assert.ok(
    new URL(page.url()).pathname.startsWith("/c/"),
    "the chat the profile was opened over is still behind it",
  )
  assert.ok(
    await page.locator('[data-slot="header-title"] a').isVisible(),
    "whose header is the press the page was opened from",
  )
  await shot("back-to-chat")

  // A bot whose host names no chat: the door draws the chat it could not open, on a phone as on a
  // laptop, with the sentence where the thread's rows would be and no field (ADR 0221).
  await page.evaluate(async (id) => {
    const { db } = await import("/src/lib/db.ts")
    await db.conversations.where("profileId").equals(id).delete()
  }, profileId)
  await page.route("**/plugins/gots/chats**", (route) =>
    route.fulfill({ json: { object: "gots.chats", chats: {} } }),
  )
  await page.goto(`${app}/b/${profileId}`)
  await page.locator("[data-slot='bot-door']").waitFor({ timeout: 15_000 })
  // As on the laptop: the door stands from the press, and the sentence waits for the answer (ADR 0222).
  await page
    .locator("[data-bot-door-words]")
    .filter({ hasText: "couldn't make a chat" })
    .waitFor({ timeout: 15_000 })
  assert.equal(
    (await page.locator("[data-bot-door-words]").innerText()).trim(),
    "This bot's host couldn't make a chat.",
    "a phone's door says why there is no chat",
  )
  await shot("door")
  assert.deepEqual(errors, [], `no error on the page (${errors.join("; ")})`)
}

for (const dark of [false, true]) {
  await flow(`bot-settings-1024${dark ? "-dark" : ""}`, wide, {
    viewport: { width: 1024, height: 768 },
    dark,
  })
}
for (const dark of [false, true]) {
  await flow(`bot-settings-390${dark ? "-dark" : ""}`, phone, {
    viewport: { width: 390, height: 844 },
    dark,
  })
}
pass(
  "a bot's settings is a list of pages with no headings anywhere: the bot's own rows above one card holding every settings page, the cards separated by gaps under the page's bar, the out-of-date plugin's banner under that bar and over the bot's face, one line with its icon centred on it, and one Delete bot at the foot of the column under the last card with nothing below it, no delete control in the header, and a tap that opens the confirm a cancel leaves, whose refusal keeps the host's words and every line of them inside the dialog; at 1024px it takes the Settings menu's pane, General open in the pane beside it, and reaching Coding scrolls the list's pane and a tap swaps that pane to Coding with its scroll held while the same list element stays put at the same box; and the profile's Settings tab ends with the providers this bot has been given — the model provider it holds a key for and the voices it holds one for in one card under the one caption Providers, each block A to Z, the row that adds a provider last in that same card, a sheet listing every provider the host knows that a press shuts again, and a row opening that provider's form as a card over the profile — the host's mask as its key field's hint, its address filled, the address never moving — that a press of Escape shuts with the section still behind it — and carries the AI Dictation group — its switch, the speech model a take is heard on, cleanup model, cleanup level and the row counting the bot's words, which opens them on a screen of its own; on a 390px phone it opens from the Main chat's header, the profile's threads drawing no Main over it, its routines tab drawing each routine with no face on its row's corner and no name in its line — the rule the threads tab keeps — read on that phone and again on a 768px screen, the list pushes over that chat and a page over the list, both with a back control, and back returns to the list and then to the chat; and a page opened from AI Dictation's Bots tab comes back to AI Dictation, not to the menu, at 1024px; then at 1024px the bot's profile opens as a drawer over its own chat wearing one bar and one close, its bar's `…` drawing no fill of its own over the drawer's surface as it draws none over a phone's profile, the tab bar never past a phone's 412px and never past its lane's own column, centred in it — read in the 1024px drawer, and again in a 1440px one and on a 768px tablet's screen where the 412 is what sets it — MCP opens inside that drawer with the chat still the address behind it and back returning to the profile, its close lands the chat, and a bot whose host names no chat draws its door — the sentence where the thread would be, and no field — at 1024px and on a 390px phone, light and dark; and a bot's file nobody wrote yet opens on a screen of its own as one empty state under that file's own mark, with the bar's pencil the only way in and no second control under the line",
)
