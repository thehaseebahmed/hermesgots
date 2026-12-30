// One turn on the mock, told to stall so its reasoning is the only thing on the wire for a while:
// the only way a poll can look at a thread mid-thought. Three stretches of thinking, with a call
// breaking the first and a second call straight after it — and all of it one row of work, because a
// thought never ends a run of calls (ADR 0205). A thought reads where it fell: inside the row that
// holds the call it led into, on the row's own rail, led by a brain mark and read to the cap, the
// rest of it behind the thought's own tap (ADR 0217) — never in
// the thread itself, and never in the row's own words (ADR 0206). With Show thoughts off, the row
// is the same row and its sheet lists the calls alone.
//
// What only a browser has is asserted here: the row's height and its one left edge with the reply's
// words, the list's order as a laid-out sheet draws it, the colours as the theme resolves them, and
// the reload that reads the spans this device measured off the reply's own runs.
//
// What this flow no longer proves, and where it is proven instead: the sheet's follow on a live run
// and the wheel that stopped it. That belonged to a sheet opened over one run; the list now holds
// the calls too, and scrolling it out from under a reader reading a call was worth less than the
// follow, so the app no longer follows (ADR 0202, its amendment). The count of subagents at work is
// still read here, at both of its moments, since it is the line's own and never a row below it.
import { assert, app, flow, mock, mockPost, pass, settled } from "./lib.mjs"
// What a row reads is the app's own rule, imported rather than restated: a second copy of the label
// format here could drift from the one the thread draws and still pass.
import { BUSY_WORDS } from "../../src/lib/busy-words.ts"
import { THOUGHT_CAP } from "../../src/lib/layout.ts"
import { THINKING_WORD } from "../../src/lib/thinking.ts"

/** The reply's own item on the page: its rows, its calls and the sheet are all drawn inside it. */
const ITEM = "[data-slot=message-scroller-item]"
const WORKING = "[data-slot=status-line]"
const STATUS_WORDS = "[data-slot=status-words]"
const ROW = "[data-slot=tool-group]"
/** The status line's thinking words, which rotate: it is the one line of a reply that says them. */
const LINE_SAYING = BUSY_WORDS.thinking.map((word) => `${word}…`)
const saysWriting = (words) => BUSY_WORDS.writing.some((word) => words === `${word}…`)
/** Whether the line says the turn is working at all, in a word that rotates. */
const saysWorking = (words) => saysWriting(words) || LINE_SAYING.includes(words ?? "")
/** What a finished row's name says: the calls it ran, and nothing of the thinking they interrupted. */
const saysCallsOnly = (row) => Boolean(row?.name) && !/thought/i.test(row.name ?? "")
/** A row still thinking says its own literal word — the rotating ones are the status line's alone. */
const saysThinking = (label) => label === THINKING_WORD
/**
 * What the count reads for the one subagent this leg dispatches. `format.ts` owns those words but
 * imports through the app's `@/` aliases, which a plain-node flow cannot load, so they are written
 * here; a reword breaks this leg loudly rather than passing on a stale string.
 */
const COUNT = "1 subagent running"
/** How long the wake a finished delegation owes is held back, so the moment after its turn exists. */
const WAKE_HELD_MS = 30_000
/** How tall a reply's work row stands: the exception to the app's 44px target (ADR 0058). */
const ROW_HEIGHT = 29
const FIRST = "working-out, not just the answer"
const SECOND = "The first look says five gigabytes"
const THIRD = "The journal's own accounting agrees"
const ANSWER = "Here's where the space is going"

await flow("thinking-line", async ({ page, send, lastReply, until, shot, newChat }) => {
  await page.goto(`${app}/new-chat`)
  await send("think out loud, then stall: where did the space under /var/log go?")
  await page.waitForURL("**/c/**", { timeout: 15_000 })
  const chatId = new URL(page.url()).pathname.split("/").at(-1)
  const item = page.locator(ITEM).last()

  // The colours as this theme resolves them, read once before the waits: they cannot change inside a
  // flow, and a poll that re-derived them would colour a span on the live chat at every turn of a
  // wait. The design's names are `--color-muted-foreground` and `--color-info`, but `@theme inline`
  // folds those into the utilities it generates, so each is probed at the token it points at.
  const tone = await page.evaluate(() => {
    const probe = (property) => {
      const span = document.createElement("span")
      span.style.color = `var(${property})`
      document.body.append(span)
      const colour = getComputedStyle(span).color
      span.remove()
      return colour
    }
    return {
      accent: probe("--color-primary"),
      muted: probe("--muted-foreground"),
      info: probe("--info"),
    }
  })

  // The reply's status line, as the browser draws it: the words it says, the loader beside them, the
  // count of subagents at work riding their end or standing alone — and the colour each one took.
  const lineState = () =>
    page.evaluate(
      ({ item: itemSlot, line, words }) => {
        const box = [...document.querySelectorAll(itemSlot)].at(-1)?.querySelector(line)
        if (!box) return null
        const span = box.querySelector(words)
        const loader = box.querySelector("[data-slot=spinner]")
        const count = box.querySelector("button")
        return {
          words: span?.textContent ?? "",
          loader: Boolean(loader),
          loaders: box.querySelectorAll("[data-slot=spinner]").length,
          colour: getComputedStyle(box).color,
          wordsColour: span ? getComputedStyle(span).color : "",
          loaderColour: loader ? getComputedStyle(loader).color : "",
          count: count?.textContent?.trim() ?? "",
          countColour: count ? getComputedStyle(count).color : "",
          countLoaders: count?.querySelectorAll("[data-slot=spinner]").length ?? 0,
          countPulses: Boolean(count?.hasAttribute("data-working")),
          after:
            span && count
              ? Boolean(span.compareDocumentPosition(count) & Node.DOCUMENT_POSITION_FOLLOWING)
              : null,
          separator: box.querySelectorAll("[data-slot=status-separator]").length,
        }
      },
      { item: ITEM, line: WORKING, words: STATUS_WORDS },
    )

  // Everything the reply draws that only a laid-out page has: each row's words, its name, what it
  // wears, the box it stands in, the order the list an open row holds reads in, and the reply's own
  // words' edge beside it.
  const threadState = () =>
    page.evaluate(
      ({ item, row }) => {
        const own = [...document.querySelectorAll(item)].at(-1)
        const rows = [...(own?.querySelectorAll(row) ?? [])]
        const sheet = [...document.querySelectorAll("[data-popup-form]")].at(-1)
        const view = document.querySelector("[data-slot=message-scroller-viewport]")
        const box = (node) => {
          if (!node) return null
          const rect = node.getBoundingClientRect()
          return {
            top: Math.round(rect.top),
            bottom: Math.round(rect.bottom),
            height: Math.round(rect.height),
          }
        }
        // A part's inner left edge: its box less the inset it carries, so a row and the words beside
        // it are compared at the pixels their readers see rather than at their containers' edges.
        const edge = (node) => {
          if (!node) return null
          const rect = node.getBoundingClientRect()
          return {
            ...box(node),
            left: Math.round(rect.left + parseFloat(getComputedStyle(node).paddingLeft)),
          }
        }
        return {
          rows: rows.map((drawn) => {
            const label = drawn.querySelector("[data-slot=work-label]")
            return {
              label: label?.textContent?.trim() ?? null,
              name: drawn.getAttribute("aria-label"),
              expanded: drawn.getAttribute("aria-expanded"),
              pulses: drawn.hasAttribute("data-working"),

              colour: getComputedStyle(drawn).color,
              ...edge(drawn),
            }
          }),
          // The list an open row draws, in the order its rail reads: a thought, or a call.
          list: [...(sheet?.querySelectorAll("ol li") ?? [])].map((one) => {
            const thought = one.querySelector("[data-slot=thought-item]")
            // The box the cap and the shadow sit on: the thought's words, clipped at the cap while the
            // thought is shut (ADR 0217).
            const clip = thought?.firstElementChild
            return {
              kind: one.getAttribute("data-slot") === "thought" ? "thought" : "call",
              text: (one.textContent ?? "").trim(),
              brain: Boolean(one.querySelector("svg")),
              cut: Boolean(
                one
                  .querySelector("[data-slot=markdown]")
                  ?.className.match(/line-clamp-\d/),
              ),
              control:
                [...one.querySelectorAll("button")].find((button) =>
                  /Read it all|Show less/.test(button.textContent ?? ""),
                )?.textContent ?? null,
              // What only a laid-out sheet has: the height the thought reads at, the height of the
              // whole of it, the shadow that says more waits, and whether the thought is the target
              // that opens it.
              clip: clip ? Math.round(clip.getBoundingClientRect().height) : null,
              full: clip ? Math.round(clip.scrollHeight) : null,
              shadow: Boolean(thought?.querySelector("[data-slot=thought-more]")),
              target: thought?.getAttribute("role") ?? null,
              expanded: thought?.getAttribute("aria-expanded") ?? null,
            }
          }),
          sheetOpen: Boolean(sheet),
          text: [...(own?.querySelectorAll("[data-slot=markdown]") ?? [])].map(edge),
          thread: (own?.textContent ?? "").trim(),
          frame: box(view),
        }
      },
      { item: ITEM, row: ROW },
    )

  /** Nothing is clicked through a sheet: the reader closes it first, as a phone's sheet wants. */
  const shut = async () => {
    for (let tries = 0; tries < 3 && (await page.locator("[data-popup-form]").count()); tries++)
      await page.keyboard.press("Escape")
    await until(
      async () => ((await page.locator("[data-popup-form]").count()) === 0 ? true : null),
      5_000,
      "the sheet to close",
    )
    await settled(page)
  }

  /**
   * The rows a reply's work is drawn as, all on one left edge with the words it answered: geometry
   * only a laid-out page has, which is why it is asserted here and at every width.
   */
  const standing = (state, where) => {
    assert.ok(state.rows.length > 0, `${where}, the reply drew a row of work`)
    for (const row of state.rows) assert.equal(row.height, ROW_HEIGHT, `${where}, the row stands ${ROW_HEIGHT}px tall`)
    assert.ok(state.text.length > 0, `${where}, the reply answers after the work it did`)
    const edges = [...state.rows.map((one) => one.left), ...state.text.map((one) => one.left)]
    assert.equal(
      new Set(edges).size,
      1,
      `${where}, every part stands on one left edge (${edges.join(", ")})`,
    )
  }


  // The turn's own pause and lead-in: nothing has arrived, so the status line carries the turn — its
  // words spinning from the first moment the reply works, before a word of thinking arrives. A reply
  // with no word of thinking in it yet draws no row at all (ADR 0070).
  //
  // The store is chat-next's, not `db.messages`: a turn is written to the chat's own session, under
  // the session id it runs as (ADR 0110). Before any word of thinking lands the host's transcript
  // has no row for the reply yet — the turn the device is following is the whole of it, on the
  // session's record as `live`.
  await until(
    async () =>
      page.evaluate(async (id) => {
        const { db } = await import("/src/lib/db.ts")
        const chat = await db.conversations.get(id)
        if (!chat) return null
        const live = (await db.sessionStates.get(chat.hermesSessionId))?.live?.turn
        if (!live || live.done || live.failed) return null
        const said = live.parts.some((part) => part.kind === "text" && part.text)
        return !live.pendingThought && !said ? true : null
      }, chatId),
    20_000,
    "the reply to be up, streaming, before any thinking lands",
  )
  const before = await until(
    async () => {
      const state = await lineState()
      return state && saysWorking(state.words) ? state : null
    },
    10_000,
    "the line carrying the turn before any thinking lands",
  )
  const pending = await threadState()
  assert.equal(pending.rows.length, 0, "no row of work stands before a word of thinking arrives")
  assert.equal(before.loader, true, "a loader turns beside the line's words from that moment")
  assert.equal(before.colour, tone.muted, "the line reads muted, not the accent")
  assert.equal(before.loaderColour, tone.muted, "and the loader beside it")
  await shot("working")
  pass(`the line says "${before.words}" in ${before.colour} from the turn's first working moment`)

  // The first stretch lands, with more of it still to come and nothing said: the reply draws one row
  // of work, saying the turn is thinking in its own word, and none of that word is in the thread's
  // text. A line that turned while the row says it stands down (ADR 0070).
  const first = await until(
    async () => {
      const state = await threadState()
      return state.rows.length === 1 && saysThinking(state.rows[0].label) ? state : null
    },
    20_000,
    "the first row of thinking",
  )
  assert.ok(first.rows[0].pulses, "the row says it is at work by pulsing its own words")
  assert.equal(first.rows[0].expanded, "false", "its list starts shut")
  assert.equal(first.rows[0].colour, tone.muted, "the row reads muted")
  assert.ok(
    saysThinking(first.rows[0].label ?? ""),
    "its own words say it, being the only thing the row has to say",
  )
  assert.ok(
    !first.thread.includes(FIRST),
    "nothing of the working-out is drawn in the thread while the row is shut",
  )
  await shot("thinking")
  pass(`the reply draws one muted row saying "${THINKING_WORD}", its words nowhere in the thread`)

  // A tap opens the row's list, and the stretch reads there: led by its brain mark and read whole.
  await item.locator(ROW).first().click()
  const opened = await until(
    async () => {
      const state = await threadState()
      if (!state.sheetOpen || !state.list.length) return null
      // The stretch arrives a piece at a time, so its last piece is what the whole of it is read
      // after.
      return state.list[0].text.includes("safe to drop") ? state : null
    },
    20_000,
    "the row's list to open on the whole of its first stretch",
  )
  assert.equal(
    opened.list[0].kind,
    "thought",
    "the stretch that opened the reply reads first, before the call it leads into",
  )
  assert.match(opened.list[0].text, new RegExp(FIRST), "its own words, in its own order")
  assert.equal(opened.list[0].brain, true, "led by the brain mark")
  assert.match(opened.list[0].text, /safe to drop/, "its whole stretch reads, the last piece too")
  assert.equal(opened.list[0].cut, false, "nothing is cut at a line")
  assert.equal(opened.list[0].control, null, "and no control stands over it")
  // A stretch this short fits the cap a thought reads to, so it is no target and wears no shadow
  // (ADR 0217): the cap is what a long working-out meets, not what every thought becomes.
  assert.equal(opened.list[0].shadow, false, "a thought that fits the cap keeps no shadow")
  assert.equal(opened.list[0].target, null, "and is no target: there is nothing behind it to open")
  assert.equal(opened.list[0].expanded, null, "nor does it claim a state it hasn't got")
  await shot("opened")
  pass("a tap opens the row's list, the whole stretch reading under its brain mark")

  // The first call lands and breaks the stretch; the next stretch joins the row after it — a thought
  // reads between the calls it fell between, and the call it followed comes before it.
  const latched = await until(
    async () => {
      const state = await threadState()
      const kinds = state.list.map((one) => one.kind)
      return kinds.join(",") === "thought,call,thought" ? state : null
    },
    20_000,
    "the call and the stretch after it to land in the open list",
  )
  assert.match(latched.list[1].text, /Ran du -sh \/var\/log/, "the call reads where it ran")
  assert.match(latched.list[2].text, new RegExp(SECOND), "and the stretch it broke reads under it")
  assert.equal(latched.rows.length, 1, "still one row: the second call has not landed yet")
  await shot("latched")
  // The same list on a phone, where the sheet re-lays out: a stretch this short still fits the cap.
  await page.setViewportSize({ width: 390, height: 844 })
  await settled(page)
  await shot("latched-390")
  await page.setViewportSize({ width: 1440, height: 900 })
  await settled(page)
  pass("the call reads between the two stretches it broke, in the order they came")

  // The second call, straight after the first with nothing said between them: it lands in the same
  // row, under the stretch that separated it, rather than drawing a row of its own (ADR 0205). The
  // sheet the reader has open is never shut and never remounted under them.
  const joined = await until(
    async () => {
      const state = await threadState()
      if (!state.sheetOpen) return null
      if (state.list.map((one) => one.kind).join(",") !== "thought,call,thought,call") return null
      // The call is read once it has landed: while it runs its own row says so.
      return /Ran journalctl --disk-usage/.test(state.list[3].text) ? state : null
    },
    25_000,
    "the second call to land in the row already open",
  )
  assert.equal(joined.rows.length, 1, "one row holds both calls and the thinking between them")
  assert.match(joined.list[3].text, /Ran journalctl --disk-usage/, "the call that came second")
  await shot("joined")
  pass("a second call split off by a thought lands in the same row, its sheet still open")

  // The stretch the second call broke joins the same list after it, and the row is still one row.
  const third = await until(
    async () => {
      const state = await threadState()
      if (state.list.map((one) => one.kind).join(",") !== "thought,call,thought,call,thought")
        return null
      return new RegExp(THIRD).test(state.list[4].text) ? state : null
    },
    25_000,
    "the third stretch to land in the row",
  )
  assert.match(third.list[4].text, new RegExp(THIRD), "the stretch the second call broke")
  assert.equal(third.rows.length, 1, "the row holds every call and every stretch in the order they came")
  await shot("whole")
  pass("three stretches around two calls read in one row's list, in the order they came")

  // The turn ends and the host's transcript answers for it. A host keeps its reasoning as a row's
  // one string, so the calls' places in it are the live turn's to draw: the reply read back draws
  // one row holding every call, and its list holds every stretch in the order they came (ADR 0205).
  // The row's own line names the calls alone: it never says the reply thought (ADR 0206).
  const answered = await until(
    async () => {
      const state = await threadState()
      if (state.rows.length !== 1) return null
      if (!state.thread.includes(ANSWER)) return null
      return !state.rows[0].pulses && saysCallsOnly(state.rows[0]) ? state : null
    },
    60_000,
    "the turn to answer, and its row to name the calls alone",
  )
  assert.ok(!answered.rows[0].pulses, "nothing pulses once the turn has ended")
  assert.doesNotMatch(
    answered.rows[0].label ?? "",
    /thought/i,
    "and its line says what it ran, nothing of thinking",
  )
  await shot("answered")
  pass(`the answered reply draws one row reading "${answered.rows[0].name}"`)

  // Nothing of the working-out is in the thread once the sheets are shut: the words live in the
  // lists, and the thread holds the reply's own text alone.
  await shut()
  const answeredState = await threadState()
  assert.ok(answeredState.thread.includes(ANSWER), "the reply's own words are what the thread says")
  assert.ok(!answeredState.thread.includes(FIRST), "and no word of the working-out is among them")
  pass("with the sheet shut, the thread holds the answer and none of the working-out")

  // A reload reads the same row in the same place, with its list shut and every word out of the
  // thread.
  await page.reload()
  await settled(page)
  const restored = await until(
    async () => {
      const state = await threadState()
      return state.rows.length === 1 && saysCallsOnly(state.rows[0]) ? state : null
    },
    20_000,
    "the reloaded thread's row",
  )
  assert.deepEqual(
    restored.rows.map((one) => one.name),
    answered.rows.map((one) => one.name),
    "the same row, still naming the same calls",
  )
  assert.equal(restored.rows[0].expanded, "false", "with its list shut, as a reload draws it")
  assert.ok(!restored.thread.includes(FIRST), "and no word of the working-out in the thread")
  assert.doesNotMatch(
    restored.rows[0].label ?? "",
    /thought/i,
    "the row is read back without a word of thinking in it",
  )
  await shot("restored")
  pass("a reload draws the same row, its line naming the calls alone")

  // The switch in Appearance, read live by the thread: off, the working-out is not drawn at all, and
  // the row's sheet lists its calls alone (ADR 0206). The row itself is unchanged — one row, naming
  // the calls — because it never named the thinking.
  await page.evaluate(async () => {
    const { saveAppearance } = await import("/src/lib/db.ts")
    await saveAppearance({ showThoughts: false })
  })
  await settled(page)
  await item.locator(ROW).first().click()
  const without = await until(
    async () => {
      const state = await threadState()
      if (!state.sheetOpen || !state.list.length) return null
      return state.list.every((one) => one.kind === "call") ? state : null
    },
    15_000,
    "the sheet to list its calls alone",
  )
  assert.ok(without.list.length >= 2, "every call the turn ran still reads in it")
  assert.equal(without.rows.length, 1, "and the row is still one row")
  await shot("thoughts-off")
  pass("with Show thoughts off, the sheet lists its calls alone and no thought is drawn")
  // Back on, for the legs below: this device ships with thoughts shown.
  await shut()
  await page.evaluate(async () => {
    const { saveAppearance } = await import("/src/lib/db.ts")
    await saveAppearance({ showThoughts: true })
  })
  await settled(page)

  // The rows' geometry at a phone's width and a desktop's, in light and in dark: a work row stands
  // 29px, his words' row and the reply's own words share one left edge, and the mark sits inside it.
  for (const [width, height] of [
    [390, 844],
    [1024, 1112],
  ]) {
    await page.setViewportSize({ width, height })
    for (const theme of ["light", "dark"]) {
      const where = `at ${width}px in the ${theme}`
      await page.emulateMedia({ colorScheme: theme })
      await until(
        async () =>
          (await page.evaluate(() => document.documentElement.classList.contains("dark"))) ===
          (theme === "dark")
            ? true
            : null,
        10_000,
        `the app to draw its ${theme} theme ${where}`,
      )
      await settled(page)
      standing(await threadState(), where)
      // The row drawn at this width, and the list it opens: the sheet is the only place the thinking
      // reads, so a picture of it is what says the words are whole and the mark is level with them.
      await shot(`row-${width}-${theme}`)
      await item.locator(ROW).first().click()
      await until(
        async () => ((await threadState()).sheetOpen ? true : null),
        10_000,
        `the row's list ${where}`,
      )
      await shot(`list-${width}-${theme}`)
      await shut()
    }
  }
  await page.emulateMedia({ colorScheme: "light" })
  pass("every row stands 29px on the reply's one left edge, at 390px and 1024px in both themes")
  pass("the list draws every word of its short stretches at 390px and 1024px, in light and in dark")

  // A turn that hands the digging to a subagent: the count of them at work is the status line's own,
  // never a row below it (ADR 0070), so the line is read at both moments the count has. The mock's
  // child ends with the turn that dispatched it, so the plugin's own row — read here while the child
  // really works — is what the host keeps answering for this chat, and the wake such a delegation
  // owes is held back: the moment after a turn whose subagent is still at work is then a readable
  // one, and both are the host's state, never the app's drawing of it.
  const held = await mockPost("/__mock/wake", { delay: WAKE_HELD_MS })
  try {
    assert.equal((await held.json()).delay, WAKE_HELD_MS, "the wake is held for the window read below")
    const sessionId = await page.evaluate(async (id) => {
      const { db } = await import("/src/lib/db.ts")
      return (await db.conversations.get(id))?.hermesSessionId
    }, chatId)
    assert.ok(sessionId, "the chat has a Hermes session")
    const hosted = async () => {
      const answered = await fetch(
        `${mock}/api/plugins/gots/sessions/${encodeURIComponent(sessionId)}/agents`,
      ).catch(() => null)
      if (!answered?.ok) return []
      return (await answered.json()).agents ?? []
    }
    /** The count itself, page-wide: drawn once on the line, with no second row of it anywhere below. */
    const countRows = () =>
      page.evaluate((label) => {
        const named = [...document.querySelectorAll("button")].filter(
          (one) => (one.textContent ?? "").trim() === label,
        )
        return {
          drawn: named.length,
          onLine: named.filter((one) => one.closest("[data-slot=status-line]")).length,
        }
      }, COUNT)

    await until(
      async () =>
        (await page.evaluate(() => !document.documentElement.classList.contains("dark")))
          ? true
          : null,
      10_000,
      "the app to draw the light theme these colours were probed in",
    )

    await send("delegate and ask the subagent what is filling /var/log on this host")
    const delegated = await until(
      async () => {
        const found = await hosted()
        return found.length && found.every((agent) => agent.status === "running") ? found : null
      },
      20_000,
      "the plugin to list the subagent at work",
    )
    assert.equal(delegated.length, 1, "one subagent was dispatched")
    await page.route(/\/sessions\/[^/]+\/agents$/, (route) =>
      route.fulfill({ json: { object: "gots.agents", agents: delegated } }),
    )

    // The question the delegation asked in the composer's place, answered: the turn goes on working
    // with the subagent running under it, and the count rides the words the line says for it.
    const answer = page.getByRole("button", { name: "Yes, cap everything" })
    await answer.waitFor({ timeout: 20_000 })
    await answer.click()
    await page.getByRole("button", { name: "Send" }).click()
    const riding = await until(
      async () => {
        const state = await lineState()
        return state && saysWriting(state.words) && state.count === COUNT ? state : null
      },
      20_000,
      "the count to ride the line's words while the turn works",
    )
    assert.equal(riding.loaders, 1, "the line turns one loader, serving its words and the count")
    assert.equal(riding.countLoaders, 0, "the count carries no loader of its own")
    assert.equal(riding.after, true, "it rides the end of the words, not their head")
    assert.equal(riding.separator, 1, "set off from them by the line's own dot")
    assert.equal(riding.colour, tone.muted, "the line reads muted")
    assert.equal(riding.wordsColour, tone.muted, "its words too")
    assert.equal(riding.loaderColour, tone.muted, "and the loader beside them")
    assert.equal(riding.countColour, tone.info, "while the count alone reads in the info blue")
    assert.deepEqual(
      await countRows(),
      { drawn: 1, onLine: 1 },
      "the count is drawn once, on the line, with no row of it below",
    )
    await shot("count-riding")
    pass(`the count rides "${riding.words}" in ${riding.countColour}, the muted line's one loader beside it`)

    // The turn's own end with the subagent still at work: nothing is left on the line but the count,
    // and its own words pulse in that same blue.
    await until(
      async () => ((await lastReply(chatId))?.status === "done" ? true : null),
      60_000,
      "the delegating turn to finish",
    )
    await settled(page)
    const alone = await until(
      async () => {
        const state = await lineState()
        return state && !state.words && state.count === COUNT ? state : null
      },
      15_000,
      "the count to stand alone on the line",
    )
    assert.equal(alone.separator, 0, "with no words of the line's to be set off from")
    assert.equal(alone.loaders, 0, "and no spinner beside it: its own words pulse")
    assert.equal(alone.countPulses, true, "which is what keeps the line live")
    assert.equal(alone.countColour, tone.info, "the count reads in the info blue")
    assert.equal(alone.colour, tone.muted, "the line it stands on still muted")
    await shot("count-alone")
    pass(`a done turn with a subagent at work leaves "${alone.count}" alone on its muted line`)
  } finally {
    // The hold this flow put on the wake is its own: put back however the legs above ended, so
    // nothing run after it on this mock waits on a window that was here to be measured.
    await mockPost("/__mock/wake", { delay: 0 })
    await page.unroute(/\/sessions\/[^/]+\/agents$/)
  }

  // A row whose sheet holds nothing but the working-out reads it whole: no cap, no shadow, nothing to
  // tap (ADR 0227). Its turn runs no call, so the sheet is the thought and nothing else.
  await shut()
  await page.setViewportSize({ width: 390, height: 844 })
  await newChat({ title: "a long working-out" })
  await settled(page)
  await send("think at length: where did the space under /var/log go?")
  await until(
    async () => ((await threadState()).rows.length === 1 ? true : null),
    30_000,
    "the long-thinking turn's row",
  )
  await item.locator(ROW).first().click()
  const whole = await until(
    async () => {
      const state = await threadState()
      const one = state.list[0]
      return state.sheetOpen && one?.kind === "thought" && one.full > THOUGHT_CAP ? state : null
    },
    30_000,
    "the long stretch in the row's list",
  )
  const long = whole.list[0]
  assert.equal(long.clip, long.full, `every one of its ${long.full}px reads: nothing caps it`)
  assert.ok(long.full > THOUGHT_CAP, "and it is taller than a thought reads to where one is capped")
  assert.equal(long.shadow, false, "no shadow closes over words that are all read")
  assert.equal(long.target, null, "and the thought is no target at all")
  assert.equal(long.expanded, null, "with nothing to say to assistive tech as open or shut")
  assert.equal(long.control, null, "and nothing on the screen reads as a control")
  // The whole of it reads at every width the sheet is drawn at, in both themes, and each is what the
  // pull request shows: a phone's sheet and a tablet's, light and dark.
  for (const [width, height] of [
    [390, 844],
    [1024, 1112],
  ]) {
    await page.setViewportSize({ width, height })
    for (const theme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: theme })
      await until(
        async () =>
          (await page.evaluate(() => document.documentElement.classList.contains("dark"))) ===
          (theme === "dark")
            ? true
            : null,
        10_000,
        `the app to draw its ${theme} theme at ${width}px`,
      )
      await settled(page)
      const atWidth = (await threadState()).list[0]
      assert.equal(
        atWidth.clip,
        atWidth.full,
        `the thought reads whole at ${width}px in the ${theme}`,
      )
      assert.equal(atWidth.shadow, false, "with no shadow at any width")
      await shot(`thought-whole-${width}-${theme}`)
    }
  }
  await page.emulateMedia({ colorScheme: "light" })
  await page.setViewportSize({ width: 390, height: 844 })
  await settled(page)
  pass(`a ${long.full}px working-out alone in its sheet reads all of it, with nothing to tap`)

  // A working-out the row holds beside its calls reads to the cap: the calls can sit under it, so the
  // rest of the words wait behind a shadow — no control, no count, no sentence saying they are there —
  // and the thought itself is the tap that opens it and the tap that puts it back (ADR 0217).
  await shut()
  await newChat({ title: "a long stretch between calls" })
  await settled(page)
  await send("think long between calls: where did the space under /var/log go?")
  await until(
    async () => ((await threadState()).rows.length === 1 ? true : null),
    30_000,
    "the between-calls turn's row",
  )
  await item.locator(ROW).first().click()
  // The thought a cap closes is the long one, whichever place the rail gives it.
  const longOne = (state) =>
    state.list.find((one) => one.kind === "thought" && one.full > THOUGHT_CAP)
  const capped = await until(
    async () => {
      const state = await threadState()
      return state.sheetOpen && longOne(state) ? state : null
    },
    30_000,
    "the long stretch in the row's list",
  )
  const between = longOne(capped)
  assert.equal(between.clip, THOUGHT_CAP, `the thought stands at the ${THOUGHT_CAP}px cap`)
  assert.ok(between.full > THOUGHT_CAP, `and holds ${between.full}px of words behind it`)
  assert.equal(between.shadow, true, "a shadow closes over the words it keeps")
  assert.equal(between.target, "button", "the thought is what opens it: no second control")
  assert.equal(between.expanded, "false", "said to assistive tech as shut")
  assert.equal(between.control, null, "and nothing on the screen reads as a control")
  // The cap holds at every width the sheet is drawn at, in both themes.
  for (const [width, height] of [
    [390, 844],
    [1024, 1112],
  ]) {
    await page.setViewportSize({ width, height })
    for (const theme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: theme })
      await until(
        async () =>
          (await page.evaluate(() => document.documentElement.classList.contains("dark"))) ===
          (theme === "dark")
            ? true
            : null,
        10_000,
        `the app to draw its ${theme} theme at ${width}px`,
      )
      await settled(page)
      assert.equal(
        longOne(await threadState()).clip,
        THOUGHT_CAP,
        `the thought stands at the cap at ${width}px in the ${theme}`,
      )
      await shot(`thought-capped-${width}-${theme}`)
    }
  }
  await page.emulateMedia({ colorScheme: "light" })
  await page.setViewportSize({ width: 390, height: 844 })
  await settled(page)
  pass(
    `a ${between.full}px working-out beside its calls reads ${between.clip}px of it, closed on a shadow and nothing else`,
  )

  // The long thought is the second the row holds: the short stretch that opened the reply comes first.
  await page.locator("[data-slot=thought-item]").nth(1).click()
  const openedWide = await until(
    async () => {
      const state = await threadState()
      return longOne(state)?.expanded === "true" ? state : null
    },
    10_000,
    "the thought to open on all of it",
  )
  assert.equal(
    longOne(openedWide).clip,
    longOne(openedWide).full,
    "every word of it reads",
  )
  assert.equal(longOne(openedWide).shadow, false, "the shadow goes with the words it hid")
  await shot("thought-open")
  pass("a tap opens the thought on the whole of its working-out, the shadow gone with it")

  await page.locator("[data-slot=thought-item]").nth(1).click()
  const shutAgain = await until(
    async () => {
      const state = await threadState()
      const one = longOne(state)
      return one?.expanded === "false" && one?.shadow ? state : null
    },
    10_000,
    "the thought to close back to the cap",
  )
  assert.equal(longOne(shutAgain).clip, THOUGHT_CAP, "back at the cap it reads to")
  await shot("thought-shut-again")
  await shut()
  pass("a second tap puts it back at the cap, the shadow closing over the words again")
})
