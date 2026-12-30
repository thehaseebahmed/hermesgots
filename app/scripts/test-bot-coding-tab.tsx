/**
 * The bot editor's Coding page, over a seeded device database and a faked HTTP boundary: the page
 * only where the host advertises `afk_picks` (and an address into it landing back on General where it
 * doesn't), its Pick budget as one value row — title, what it counts, then the value in the accent
 * colour, with the stepper beside it and no section headings (ADR 0055) — the bot's pick budget read
 * from its own bot-level route, the stepper writing one number at a time between one and ten, a write
 * the host refuses leaving the budget the page had, and a host holding none reading as the default
 * five. Under it the usage threshold (ADR 0026): Off then the whole tens from 50 to 100 as segments,
 * the value the host answered chosen, Off a write like the others — and the account's own figure
 * beside it, which is drawn only while it holds the bot back.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { useLiveQuery } from "dexie-react-hooks"
import { MemoryRouter, Route, Routes, useLocation, useParams } from "react-router"
import { toast } from "sonner"

import { BotSettingsList, BotSettingsPage } from "@/components/bot-settings"
import { Screen } from "@/components/settings-chrome"
import { botPageOf, botTabOf, type BotTab } from "@/lib/bot-tabs"
import { db } from "@/lib/db"
import {
  Call,
  afkHost,
  botProfile,
  click,
  find,
  findAll,
  labelled,
  missing,
  mount,
  seedSettings,
  until,
  watchNotes,
  withToasts,
  wordsOf,
} from "./component-kit.tsx"

function LiveEditor() {
  const { tab } = useParams()
  const profile = useLiveQuery(() => db.profiles.get("bot-1"), [])
  if (!profile) return null
  return (
    <>
      {botTabOf(tab) !== undefined && <BotSettingsList profile={profile} replace />}
      {/* The chrome a bot's page is drawn in: the page's one refusal is the Screen's to hold. */}
      <Screen title="Coding">
        <BotSettingsPage key={profile.id} profile={profile} tab={botTabOf(tab) ?? "bot"} />
      </Screen>
    </>
  )
}

/**
 * The same page with no `Screen` above it: a row drawn on its own, as the routine chat draws a
 * message — nothing in the tree stands ready to draw a refusal it makes.
 */
function BareEditor() {
  const { tab } = useParams()
  const profile = useLiveQuery(() => db.profiles.get("bot-1"), [])
  if (!profile) return null
  return <BotSettingsPage key={profile.id} profile={profile} tab={botTabOf(tab) ?? "bot"} />
}

function Where() {
  const location = useLocation()
  return <span data-here>{location.pathname}</span>
}

const editor = (path: string) => (
  <MemoryRouter initialEntries={[path]}>
    <Where />
    <Routes>
      <Route path="/settings/bots/:botId/:tab?" element={<LiveEditor />} />
    </Routes>
  </MemoryRouter>
)

const bareEditor = (path: string) => (
  <MemoryRouter initialEntries={[path]}>
    <Where />
    <Routes>
      <Route path="/settings/bots/:botId/:tab?" element={<BareEditor />} />
    </Routes>
  </MemoryRouter>
)

const here = () => find("[data-here]")?.textContent
/** The pages the list draws, by the title each row carries. */
const pageTitle = (row: Element) => botPageOf(row.getAttribute("data-bot-page") as BotTab).title
const tabNames = () => findAll("[data-bot-page]").map(pageTitle)
const codingTab = () => find('[data-bot-page="coding"]')
const budget = () => find("[data-pick-budget]")
const shown = () => budget()?.textContent
/** The row a setting sits in: the budget's card, then the threshold's. */
const rowsOf = (index: number) => findAll(`[data-bot-coding] > div:nth-child(${index}) > div`)
/** The rows the budget's page draws: one, and the budget is in it. */
const rows = () => rowsOf(1)
const thresholdValue = () => find("[data-usage-threshold]")
const thresholdShown = () => thresholdValue()?.textContent
/** The threshold's segments, in the order the row reads them. */
const segments = () => [...(find("[data-usage-control]")?.querySelectorAll('[role="radio"]') ?? [])]
const chosenSegment = () =>
  segments().find((one) => one.getAttribute("aria-checked") === "true") ?? null
const segment = (label: string) => segments().find((one) => one.textContent === label) ?? null
const accountFigure = () => find("[data-usage-window]")
/** The line saying what a pick counts, under the setting's title. */
const budgetPurpose = () =>
  [...(find("[data-bot-coding]")?.querySelectorAll("span") ?? [])]
    .map((span) => span.textContent?.trim())
    .find((text) => text?.startsWith("How many tasks")) ?? null
const step = (name: "Decrease pick budget" | "Increase pick budget") =>
  findAll("button").find((button) => button.getAttribute("aria-label") === name) ?? null
const botWrites = (calls: Call[]) =>
  calls.filter((call) => call.method === "POST" && call.path.endsWith("/plugins/gots/afk"))
const botReads = (calls: Call[]) =>
  calls.filter((call) => call.method === "GET" && call.path.endsWith("/plugins/gots/afk"))

/** A bot of this test's own — its connection names a host, so no other test's feature list is read. */
async function seed(name: string, features: string[], options: Parameters<typeof afkHost>[0] = {}) {
  await seedSettings()
  await db.profiles.clear()
  await db.profiles.put(botProfile(name))
  const host = afkHost({ features, ...options })
  globalThis.fetch = host.fetch as unknown as typeof fetch
  return host.calls
}

test("a host that advertises afk_picks has a Coding tab, holding the bot's pick budget", async () => {
  const calls = await seed("coding-tab", ["general_page", "afk", "afk_switch", "afk_picks"], {
    pickBudget: 3,
  })
  await mount(editor("/settings/bots/bot-1/coding"), async () => {
    assert.ok(codingTab(), "the Coding page is on the list")
    assert.deepEqual(
      tabNames(),
      ["Coding", "General"],
      "in the sections' order: Gots's Coding first, then Hermes's General",
    )
    assert.equal(here(), "/settings/bots/bot-1/coding", "the address is the tab's own")
    assert.equal(shown(), "3 tasks", "the budget the bot's own route answers")
    assert.equal(botReads(calls).length, 1, "read once from the bot-level route")
  })
})

test("the Coding page shows Pick budget as one value row, saying what a pick counts", async () => {
  await seed("coding-sections", ["afk", "afk_picks"], { pickBudget: 4 })
  await mount(editor("/settings/bots/bot-1/coding"), async () => {
    assert.equal(
      findAll("[data-bot-coding] h2").length,
      0,
      "no group headings: the card carries the setting alone",
    )
    assert.match(
      find("[data-bot-coding]")?.textContent ?? "",
      /^Pick budget\s*How many tasks one bot's AFK may hold at once across all of its projects\s*4 tasks/,
      "the title, then what a pick counts, then the value",
    )
    assert.equal(find("#pick-budget-label")?.textContent, "Pick budget", "the setting's title")
    assert.equal(
      budgetPurpose(),
      "How many tasks one bot's AFK may hold at once across all of its projects",
      "the purpose line, verbatim",
    )
    assert.equal(rows().length, 1, "one row, and the budget is in it")
    assert.equal(rows()[0].contains(budget()), true, "the value sits in the row")
    assert.equal(
      rows()[0].contains(step("Increase pick budget")),
      true,
      "and so does the stepper, which stays where it is",
    )
    assert.equal(shown(), "4 tasks", "the value reads the host's number")
  })
})

test("a host without afk_picks has no Coding tab, and its address lands on the bot's page", async () => {
  await seed("no-coding-tab", ["general_page", "afk", "afk_switch"])
  await mount(editor("/settings/bots/bot-1/coding"), async () => {
    assert.ok(missing('[data-bot-page="coding"]'), "no Coding page")
    assert.equal(here(), "/settings/bots/bot-1", "the address is the bot's own")
    assert.ok(
      find("[data-bot-card]"),
      "and the bot's own page is drawn, which is where a page the host hasn't got leaves the reader",
    )
    assert.ok(missing("[data-pick-budget]"), "and no budget to set")
  })
})

test("the stepper writes one number at a time through the bot's own route", async () => {
  const calls = await seed("coding-stepper", ["afk", "afk_picks"], {
    pickBudget: 5,
    holdsHeld: 3,
  })
  await mount(editor("/settings/bots/bot-1/coding"), async () => {
    await click(step("Increase pick budget"))
    assert.deepEqual(
      botWrites(calls).map((call) => call.body),
      [{ pick_budget: 6 }],
      "one write, naming the budget alone",
    )
    assert.equal(botWrites(calls)[0].path, "/api/plugins/gots/afk", "on the bot-level route")
    assert.equal(shown(), "6 tasks", "the tab reads the budget the host answered")

    await click(step("Decrease pick budget"))
    await click(step("Decrease pick budget"))
    assert.deepEqual(
      botWrites(calls).map((call) => call.body),
      [{ pick_budget: 6 }, { pick_budget: 5 }, { pick_budget: 4 }],
      "every step is its own write",
    )
    assert.equal(shown(), "4 tasks")
  })
})

test("the stepper stops at the host's own ends, one and ten", async () => {
  await seed("coding-most", ["afk", "afk_picks"], { pickBudget: 10 })
  await mount(editor("/settings/bots/bot-1/coding"), async () => {
    assert.equal(shown(), "10 tasks")
    assert.equal(step("Increase pick budget")?.hasAttribute("disabled"), true, "nothing above ten")
    assert.equal(step("Decrease pick budget")?.hasAttribute("disabled"), false, "and down is open")
  })
  await seed("coding-least", ["afk", "afk_picks"], { pickBudget: 1 })
  await mount(editor("/settings/bots/bot-1/coding"), async () => {
    assert.equal(shown(), "1 task")
    assert.equal(step("Decrease pick budget")?.hasAttribute("disabled"), true, "nothing below one")
    assert.equal(step("Increase pick budget")?.hasAttribute("disabled"), false, "and up is open")
  })
})

test("a write the host refuses leaves the budget it had, and says why", async () => {
  const refusal = "pick_budget must be a whole number from 1 to 10."
  const calls = await seed("coding-refused", ["afk", "afk_picks"], {
    pickBudget: 5,
    budgetRefusal: refusal,
  })
  const said: unknown[] = []
  const real = toast.error
  toast.error = ((message: unknown) => {
    said.push(message)
  }) as typeof toast.error
  try {
    await mount(editor("/settings/bots/bot-1/coding"), async () => {
      await click(step("Increase pick budget"))
      assert.equal(botWrites(calls).length, 1, "the write was made")
      assert.equal(shown(), "5 tasks", "and the budget the host still holds is what shows")
      await until(async () => Boolean(find('[role="alert"]')), "the refusal")
      assert.equal(
        wordsOf(find('[role="alert"]')),
        refusal,
        "the host's own refusal stands over the page it refused",
      )
      assert.deepEqual(said, [], "and nothing is said in passing")
    })
  } finally {
    toast.error = real
  }
})

test("a host that holds no pick budget reads as the default five", async () => {
  const calls = await seed("coding-unset", ["afk", "afk_picks"])
  await mount(editor("/settings/bots/bot-1/coding"), async () => {
    assert.equal(shown(), "5 tasks", "the count the host would use where it holds none")
    assert.equal(botWrites(calls).length, 0, "and reading it wrote nothing")
  })
})

test("a read the host refused says so, with a way to ask again, and the tap draws the budget", async () => {
  const calls = await seed("coding-refused-read", ["afk", "afk_picks"], {
    pickBudget: 3,
    afkReadsRefused: 1,
  })
  const notes = watchNotes("pick budget")
  await mount(editor("/settings/bots/bot-1/coding"), async () => {
    const notice = '[data-bot-coding] [role="alert"]'
    await until(async () => Boolean(find(notice)), "the refusal to be said")
    assert.equal(
      wordsOf(find(notice)),
      "This bot's config.yaml can't be read right now.",
      "the notice holds the host's own sentence, as every sibling hook does",
    )
    assert.equal(notes.count(), 1, "and the throw was noted for the console")

    const retry = labelled(`${notice} button`, "Try again")
    assert.ok(retry, "and one control offering to ask the same read again")
    assert.equal(
      retry.getAttribute("title"),
      "Try again",
      "an icon, so the words it is named are what a reader hears",
    )
    assert.equal(wordsOf(retry), "", "and no label is drawn beside it")
    assert.equal(botReads(calls).length, 1, "the tab asked its own route once, and was refused")

    await click(retry)
    await until(async () => shown() === "3 tasks", "the budget the host answered")

    assert.deepEqual(
      botReads(calls).map((call) => call.method),
      ["GET", "GET"],
      "the tap asked the same route again, once",
    )
    assert.ok(missing(notice), "the notice goes with it")
    notes.stop()
  })
})

test("a retry still out keeps the stepper shut, so no budget the host never sent is written", async () => {
  // The retry's read never answers: the tab is looked at in the one moment the old code opened the
  // stepper over the default, and a tap there would have written five as the bot's real budget.
  const calls = await seed("coding-retry-out", ["afk", "afk_picks"], {
    pickBudget: 3,
    afkReadsRefused: 1,
    holdAfk: new Promise<void>(() => {}),
  })
  await mount(editor("/settings/bots/bot-1/coding"), async () => {
    const notice = '[data-bot-coding] [role="alert"]'
    await until(async () => Boolean(find(notice)), "the refusal to be said")

    await click(labelled(`${notice} button`, "Try again"))

    assert.equal(
      step("Increase pick budget")?.hasAttribute("disabled"),
      true,
      "the stepper stays shut while the retry is out",
    )
    assert.equal(step("Decrease pick budget")?.hasAttribute("disabled"), true)
    assert.equal(shown(), "5 tasks", "the default is drawn, not written")
    assert.equal(botWrites(calls).length, 0, "and nothing was sent as the bot's budget")
  })
})

test("the usage threshold reads as Off until it is set, and offers Off and the six tens", async () => {
  await seed("threshold-off", ["afk", "afk_picks"])
  await mount(editor("/settings/bots/bot-1/coding"), async () => {
    assert.equal(thresholdShown(), "Off", "a bot with no limit reads as Off, not as a number")
    assert.deepEqual(
      segments().map((one) => one.textContent),
      ["Off", "50", "60", "70", "80", "90", "100"],
      "Off first, then the whole tens from 50 to 100",
    )
    assert.equal(
      find('[data-usage-control] [role="radiogroup"]')?.getAttribute("aria-label"),
      find("[data-usage-threshold-title]")?.textContent?.trim(),
      "the group is announced by the name the row shows",
    )
    assert.equal(chosenSegment()?.textContent, "Off", "and Off is the value chosen")
  })
})

test("a tap on a segment writes the threshold, and the row draws the host's answer", async () => {
  const calls = await seed("threshold-write", ["afk", "afk_picks"], {
    // The host keeps something other than what this tap asked for: the row reads back its answer.
    thresholdAnswer: 70,
  })
  await mount(editor("/settings/bots/bot-1/coding"), async () => {
    await click(segment("80"))
    assert.deepEqual(
      botWrites(calls).map((call) => call.body),
      [{ usage_threshold: 80 }],
      "one write, naming the threshold alone",
    )
    assert.equal(botWrites(calls)[0].path, "/api/plugins/gots/afk", "on the bot-level route")
    assert.equal(thresholdShown(), "70% used", "the value the host answered, not the one asked for")
    assert.equal(
      chosenSegment()?.textContent,
      "70",
      "and the segment the host kept is the chosen one",
    )
  })
})

test("Off is a choice of the same control, and it is a write like any other", async () => {
  const calls = await seed("threshold-off-write", ["afk", "afk_picks"], { usageThreshold: 90 })
  await mount(editor("/settings/bots/bot-1/coding"), async () => {
    assert.equal(thresholdShown(), "90% used", "the threshold the host holds")
    assert.equal(chosenSegment()?.textContent, "90")
    await click(segment("Off"))
    assert.deepEqual(
      botWrites(calls).map((call) => call.body),
      [{ usage_threshold: null }],
      "turning the limit off is one tap on the same row",
    )
    assert.equal(thresholdShown(), "Off")
  })
})

test("a threshold write the host refuses leaves the value it had, and says why", async () => {
  const refusal = "usage_threshold must be a whole number from 50 to 100."
  const calls = await seed("threshold-refused", ["afk", "afk_picks"], {
    usageThreshold: 60,
    thresholdRefusal: refusal,
  })
  const said: unknown[] = []
  const real = toast.error
  toast.error = ((message: unknown) => {
    said.push(message)
  }) as typeof toast.error
  try {
    await mount(editor("/settings/bots/bot-1/coding"), async () => {
      await click(segment("90"))
      assert.equal(botWrites(calls).length, 1, "the write was made")
      assert.equal(thresholdShown(), "60% used", "and the value the host still holds is what shows")
      await until(async () => Boolean(find('[role="alert"]')), "the refusal")
      assert.equal(
        wordsOf(find('[role="alert"]')),
        refusal,
        "the host's own refusal stands over the page it refused",
      )
      assert.deepEqual(said, [], "and nothing is said in passing")
    })
  } finally {
    toast.error = real
  }
})

test("the row names the deciding window once the account is at the bot's threshold", async () => {
  await seed("threshold-figure", ["afk", "afk_picks"], {
    usageThreshold: 80,
    hostProvider: "anthropic",
    windows: [{ label: "Weekly", usedPercent: 92 }],
    deciding: { label: "Weekly", usedPercent: 92 },
  })
  await mount(editor("/settings/bots/bot-1/coding"), async () => {
    assert.equal(
      accountFigure()?.getAttribute("data-usage-window"),
      "Weekly",
      "the window is named",
    )
    assert.match(
      accountFigure()?.textContent ?? "",
      /Weekly is at 92% used, at or above this bot's 80% threshold/,
      "with its own percent and the number it is measured against",
    )
  })
})

test("under the threshold the row says the window is under the number, not that it is out", async () => {
  await seed("threshold-quiet", ["afk", "afk_picks"], {
    usageThreshold: 80,
    windows: [{ label: "Weekly", usedPercent: 40 }],
    deciding: { label: "Weekly", usedPercent: 40 },
  })
  await mount(editor("/settings/bots/bot-1/coding"), async () => {
    assert.equal(thresholdShown(), "80% used", "the control is still there")
    assert.match(
      accountFigure()?.textContent ?? "",
      /Weekly is at 40% used, under this bot's 80% threshold/,
      "and the figure says the window is under the number rather than at it",
    )
  })
})

test("a host that answers no deciding window leaves the row silent", async () => {
  const calls = await seed("threshold-silent", ["afk", "afk_picks"], {
    usageThreshold: 80,
    windows: [{ label: "Monthly", usedPercent: 100 }],
    deciding: null,
  })
  await mount(editor("/settings/bots/bot-1/coding"), async () => {
    assert.ok(missing("[data-usage-window]"), "a host with nothing to say draws no figure")
    assert.equal(
      calls.filter((call) => call.path.endsWith("/plugins/gots/usage")).length,
      1,
      "and the tab did ask it, once",
    )
  })
})

test("a host older than the threshold draws no figure, since there is no number to judge it by", async () => {
  const calls = await seed("threshold-old", ["afk", "afk_picks"])
  await mount(editor("/settings/bots/bot-1/coding"), async () => {
    assert.ok(missing("[data-usage-window]"))
    assert.equal(
      calls.filter((call) => call.path.endsWith("/plugins/gots/usage")).length,
      0,
      "Off reads no account at all",
    )
  })
})

test("opened again with the host away, the page draws the budget the host last gave, shut", async () => {
  await seed("coding-held", ["general_page", "afk", "afk_switch", "afk_picks"], { pickBudget: 3 })
  const live = globalThis.fetch
  await mount(editor("/settings/bots/bot-1/coding"), async () => {
    await until(async () => shown() === "3 tasks", "the first open")
    await until(async () => (await db.hostCache.count()) > 0, "the copy kept")
  })
  const hung = new Promise<Response>(() => {})
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
    String(input).endsWith("/plugins/gots/afk") ? hung : live(input, init)) as typeof fetch
  await mount(editor("/settings/bots/bot-1/coding"), async () => {
    await until(async () => shown() === "3 tasks", "the held budget")
    assert.equal(step("Increase pick budget")?.hasAttribute("disabled"), true, "shut until fresh")
  })
})

test("a row with no Screen above it says the host's words in passing", async () => {
  // The fallback the seam keeps for a page that has nothing to hold a refusal: the words a reader
  // would otherwise never see are said in passing instead of being kept where nothing draws them.
  const refusal = "pick_budget must be a whole number from 1 to 10."
  await seed("coding-bare", ["afk", "afk_picks"], { pickBudget: 5, budgetRefusal: refusal })
  await withToasts(async (said) => {
    await mount(bareEditor("/settings/bots/bot-1/coding"), async () => {
      await click(step("Increase pick budget"))
      await until(async () => said.length > 0, "the host's words said in passing")
      assert.deepEqual(said, [refusal], "the host's own sentence, said where a reader is")
      assert.ok(missing('[role="alert"]'), "and nothing held where no notice could stand")
    })
  })
})
