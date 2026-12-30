/**
 * A project's usage sheet draws two sections plainly: the numbers the sheet opens on, and the split
 * by kind of token. "This project" is gone, so the stats speak for themselves; the token bar stands
 * under the Breakdown heading rather than after the stats, and neither that heading nor a kind row
 * draws a hairline — the stats grid keeps its own. Breakdown and Sessions wear one class, so the
 * two headings cannot drift apart again.
 *
 * Mounted over a faked `/usage` answer, because the claim is what the sheet draws rather than how
 * the project page opens it. The bar's place is read off the DOM's own order: a DOM without layout
 * has no geometry to measure, so the sweep reads the sheet's shape at a real width.
 *
 * The sessions list is a window on the project's recent work: the 50 most recently active, cut
 * before the chosen sort — so sorting by Tokens cannot draw a session the window dropped — and one
 * line above "Show less" says so where the window really dropped any. The meter reads that window
 * too, so a session left out cannot shorten every bar.
 *
 * Its order is the app's one sort control, with Tokens, Cost and Recent each read largest first,
 * and a second press on the chosen key turning the list round. The sheet's order is its own and is
 * not stored, so every open starts on Tokens descending. Under Recent a row reads both facts that
 * can be ranked — its tokens and its cost — and the meter follows the cost; under Tokens and Cost
 * one value column is drawn and the meter keeps following tokens. Share stays the token share of
 * the project's total in every mode.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { ProjectUsageView } from "@/components/project-usage"
import type { HermesProject } from "@/lib/hermes"

import {
  carries,
  click,
  connection,
  findAll,
  mount,
  projectHost,
  until,
  wordsOf,
} from "./component-kit.tsx"

const project: HermesProject = {
  id: "p_usage",
  name: "Maze",
  description: "A maze to solve",
  createdAt: 1,
  status: "ready",
  archived: false,
  folders: [{ path: "/hermes/projects/p_usage/maze", label: "maze", git: true, repo: "mock-user/maze" }],
}

/** The headings the sheet draws, in the order it draws them. */
const headings = () => [...document.querySelectorAll("h3")]
const heading = (name: string) => headings().find((one) => wordsOf(one) === name) ?? null

/** The session rows drawn, and the title each one leads with. */
const sessionRows = () => [...document.querySelectorAll("tbody tr")]
const sessionTitles = () => sessionRows().map((row) => wordsOf(row.querySelector("td")))

/** A control by the words it shows, since both footer states are one button. */
const control = (words: string) =>
  [...document.querySelectorAll("button")].find((one) => wordsOf(one) === words) ?? null

const NOTE = "Only the 50 most recent sessions are listed."

/** The note above the footer, where the window dropped sessions and the list is expanded. */
const note = () => [...document.querySelectorAll("p")].find((one) => wordsOf(one) === NOTE) ?? null

/**
 * A project's sessions as the usage route sums them, newest first: the last eleven carry the
 * largest token counts, so a sort placed before the window would draw them first and a window
 * placed before the sort cannot draw them at all.
 */
const threadsFor = (count: number) =>
  Array.from({ length: count }, (_, place) => {
    const old = place >= count - 11
    const tokens = old ? 9_000_000 - (place - (count - 11)) * 1000 : 100_000 + place * 1000
    return {
      id: `s_${String(place).padStart(2, "0")}`,
      title: old ? `Old ${place}` : `Session ${place}`,
      last_active: 1_700_000_000 - place * 3600,
      models: [
        {
          model: "claude-opus-4-1",
          input_tokens: tokens,
          output_tokens: 0,
          cache_read_tokens: 0,
          cache_write_tokens: 0,
        },
      ],
    }
  })

/** The row a kind is drawn on: the cell's own parent, which is the row that could wear a hairline. */
const kindRow = (name: string) => {
  const term = [...document.querySelectorAll("dt")].find((one) => wordsOf(one) === name)
  return term?.parentElement ?? null
}

test("the usage sheet draws the numbers, then the breakdown under its own bar", async () => {
  const config = connection("project-usage")
  // A project whose sessions used tokens of every kind, and one thread, so both sections and the
  // bar between them are drawn.
  projectHost({
    host: "project-usage",
    usage: {
      sessions: 3,
      input_tokens: 3000,
      output_tokens: 1200,
      cache_read_tokens: 4800,
      cache_write_tokens: 1000,
      cost_usd: 0.42,
      threads: [
        {
          id: "s_usage",
          title: "A session in the project",
          last_active: 1_780_000_000,
          models: [
            {
              model: "claude-sonnet-4-5",
              input_tokens: 3000,
              output_tokens: 1200,
              cache_read_tokens: 4800,
              cache_write_tokens: 1000,
            },
          ],
        },
      ],
    },
  })

  await mount(<ProjectUsageView config={config} project={project} />, async () => {
    await until(() => Boolean(heading("Breakdown")), "the Breakdown heading")

    assert.ok(
      !headings().some((one) => wordsOf(one) === "This project"),
      "the sheet opens on its numbers, with no project line above them",
    )

    const bar = document.querySelector('[role="img"]')
    assert.ok(bar, "the token bar is drawn")
    assert.equal(
      wordsOf(bar?.previousElementSibling ?? null),
      "Breakdown",
      "the bar follows the Breakdown heading",
    )
    assert.ok(
      wordsOf(bar?.nextElementSibling ?? null).startsWith("Input"),
      "and stands above the first kind row",
    )

    const breakdown = heading("Breakdown")
    assert.ok(!carries(breakdown, "border-b"), "Breakdown draws no hairline")
    for (const kind of ["Input", "Output", "Cache write", "Cache read"]) {
      assert.ok(kindRow(kind), `the ${kind} row is drawn`)
      assert.ok(!carries(kindRow(kind), "border-b"), `${kind} draws no hairline`)
    }
    assert.ok(
      carries(kindRow("Sessions"), "border-b"),
      "the stats grid keeps its own rule",
    )

    assert.equal(
      breakdown?.getAttribute("class"),
      heading("Sessions")?.getAttribute("class"),
      "Breakdown and Sessions are the same heading, styled in one place",
    )
  })
})

/** The meter's fill in a row: the bar inside the second cell's track, the one that carries a width. */
const fill = (row: Element | undefined) =>
  row?.querySelectorAll("td")[1]?.querySelector<HTMLElement>("div[style]")

test("the sessions list stops at the 50 most recently active, and says so", async () => {
  const config = connection("project-usage-window")
  projectHost({
    host: "project-usage-window",
    usage: {
      sessions: 61,
      input_tokens: 1,
      output_tokens: 1,
      cache_read_tokens: 1,
      cache_write_tokens: 1,
      threads: threadsFor(61),
    },
  })

  await mount(<ProjectUsageView config={config} project={project} />, async () => {
    await until(() => Boolean(heading("Breakdown")), "the Breakdown heading")
    await until(() => sessionRows().length > 0, "the session rows")

    assert.equal(sessionRows().length, 5, "the list opens on five rows")
    assert.ok(control("Show more"), "and offers Show more")
    assert.equal(note(), null, "no note before the list is expanded")

    await click(control("Show more"))

    assert.equal(
      sessionRows().length,
      50,
      "the window is the 50 most recently active sessions",
    )
    assert.ok(control("Show less"), "the footer folds the list back")
    assert.ok(!control("Show 56 more"), "the footer counts nothing")

    const titles = sessionTitles()
    assert.ok(
      titles.every((title) => title.startsWith("Session ")),
      "the eleven oldest — the largest token counts — are not drawn under Tokens",
    )
    assert.deepEqual(
      [...titles].sort(),
      Array.from({ length: 50 }, (_, place) => `Session ${place}`).sort(),
      "the window is the newest 50, then the chosen sort",
    )

    const said = note()
    assert.ok(said, "the note says the list is only the recent 50")
    assert.equal(
      said.nextElementSibling,
      control("Show less"),
      "the note stands above Show less",
    )
    assert.ok(carries(said, "text-center"), "and is a centred line")

    const widest = sessionRows().find((row) => wordsOf(row.querySelector("td")) === "Session 49")
    assert.equal(
      (fill(widest) as HTMLElement | undefined)?.style.width,
      "100%",
      "the meter still reaches its full width on the largest session drawn",
    )

    await click(control("Show less"))
    assert.equal(sessionRows().length, 5, "Show less folds the list back")
    assert.equal(note(), null, "and the note goes with it")
  })
})

test("a project of twelve sessions draws no note at either length", async () => {
  const config = connection("project-usage-window-twelve")
  projectHost({
    host: "project-usage-window-twelve",
    usage: {
      sessions: 12,
      input_tokens: 1,
      output_tokens: 1,
      cache_read_tokens: 1,
      cache_write_tokens: 1,
      threads: threadsFor(12),
    },
  })

  await mount(<ProjectUsageView config={config} project={project} />, async () => {
    await until(() => sessionRows().length > 0, "the session rows")

    assert.equal(note(), null, "no note while the list is folded")
    await click(control("Show more"))
    assert.equal(sessionRows().length, 12, "every session is drawn")
    assert.equal(note(), null, "and no note claims a window that dropped nothing")
  })
})

/** The sort button, found by the order it names: the arrow carries the direction, not the words. */
const sortButton = () =>
  document.querySelector<HTMLButtonElement>('button[aria-label^="Sort the sessions by "]')

/** The meter's fill in a row, as the percentage its width spells. */
const meterWidth = (row: Element | undefined) =>
  parseFloat((fill(row) as HTMLElement | undefined)?.style.width ?? "0")

/** The row a session's title leads. */
const rowOf = (title: string) =>
  sessionRows().find((row) => wordsOf(row.querySelector("td")) === title)

/** The cells a session's row draws, in the table's own order. */
const cellsOf = (title: string) => [...(rowOf(title)?.querySelectorAll("td") ?? [])]

/** A key pressed in the sort menu, waited for by the key it sorts by rather than by its words. */
async function pickSort(key: string) {
  await click(sortButton())
  await until(() => findAll("[data-sort-key]").length === 3, "the sort menu")
  const item = findAll("[data-sort-key]").find((one) => one.getAttribute("data-sort-key") === key)
  assert.ok(item, `the menu offers ${key}`)
  await click(item)
  await until(() => findAll("[data-sort-key]").length === 0, "the sort menu to close")
}

test("the sort turns around, and Recent reads Tokens and Cost in every row", async () => {
  const config = connection("project-usage-sort")
  // Three sessions whose three facts rank differently, so each order is told apart by the list
  // itself: Alpha uses most tokens and costs most, Bravo ran last, Charlie sits between them.
  projectHost({
    host: "project-usage-sort",
    usage: {
      sessions: 3,
      input_tokens: 600,
      output_tokens: 0,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      threads: [
        {
          id: "s_a",
          title: "Alpha",
          last_active: 2000,
          models: [
            {
              model: "gpt-5.5",
              input_tokens: 300,
              output_tokens: 0,
              cache_read_tokens: 0,
              cache_write_tokens: 0,
              cost_usd: 3,
            },
          ],
        },
        {
          id: "s_b",
          title: "Bravo",
          last_active: 3000,
          models: [
            {
              model: "gpt-5.5",
              input_tokens: 200,
              output_tokens: 0,
              cache_read_tokens: 0,
              cache_write_tokens: 0,
              cost_usd: 1,
            },
          ],
        },
        {
          id: "s_c",
          title: "Charlie",
          last_active: 1000,
          models: [
            {
              model: "gpt-5.5",
              input_tokens: 100,
              output_tokens: 0,
              cache_read_tokens: 0,
              cache_write_tokens: 0,
              cost_usd: 2,
            },
          ],
        },
      ],
    },
  })

  await mount(<ProjectUsageView config={config} project={project} />, async () => {
    await until(() => sessionRows().length === 3, "the session rows")

    assert.ok(sortButton(), "the sheet draws the app's one sort control")
    assert.equal(
      sortButton()?.getAttribute("aria-label"),
      "Sort the sessions by Tokens, descending",
      "the trigger names Tokens and the arrow it reads in",
    )
    assert.equal(wordsOf(sortButton()), "Tokens", "the trigger reads one sign and one name")
    assert.ok(
      sortButton()?.querySelector("svg.lucide-arrow-down-narrow-wide"),
      "the descending arrow stands ahead of the name",
    )
    assert.deepEqual(
      sessionTitles(),
      ["Alpha", "Bravo", "Charlie"],
      "the list opens on the most tokens first",
    )
    assert.equal(cellsOf("Alpha").length, 4, "Tokens draws one value column")
    assert.equal(meterWidth(sessionRows()[0]), 100, "with the meter on the largest token count")

    await click(sortButton())
    await until(() => findAll("[data-sort-key]").length === 3, "the sort menu")
    assert.deepEqual(
      findAll("[data-sort-key]").map((one) => one.getAttribute("data-sort-key")),
      ["tokens", "cost", "recent"],
      "the menu offers each key once, Tokens first",
    )
    await until(
      () => wordsOf(findAll("[data-sort-key]")[0]).startsWith("Tokens"),
      "the chosen row to name Tokens",
    )
    await click(findAll("[data-sort-key]")[0])
    await until(() => findAll("[data-sort-key]").length === 0, "the sort menu to close")

    assert.equal(
      sortButton()?.getAttribute("aria-label"),
      "Sort the sessions by Tokens, ascending",
      "pressing the chosen key again flips the arrow",
    )
    assert.ok(
      sortButton()?.querySelector("svg.lucide-arrow-up-narrow-wide"),
      "the trigger wears the ascending arrow",
    )
    assert.deepEqual(
      sessionTitles(),
      ["Charlie", "Bravo", "Alpha"],
      "and the list turns round",
    )

    await pickSort("recent")
    assert.equal(
      sortButton()?.getAttribute("aria-label"),
      "Sort the sessions by Recent, descending",
      "another key takes that key's own direction",
    )
    assert.deepEqual(
      sessionTitles(),
      ["Bravo", "Alpha", "Charlie"],
      "Recent reads the newest session first",
    )

    const header = [...document.querySelectorAll("thead th")].map((one) => wordsOf(one))
    assert.equal(header[2], "Tokens", "under Recent the table names its Tokens column")
    assert.equal(header[3], "Cost", "and its Cost column")

    const bravo = cellsOf("Bravo")
    assert.equal(bravo.length, 5, "a row reads its name, meter, tokens, cost and share")
    assert.equal(wordsOf(bravo[2]), "200", "the Tokens value is the session's own count")
    assert.equal(wordsOf(bravo[3]), "$1.00", "and the Cost value its own estimate")
    assert.equal(
      Math.round(meterWidth(rowOf("Bravo"))),
      33,
      "the meter draws the cost's share of the largest cost",
    )
    assert.equal(
      Math.round(meterWidth(rowOf("Alpha"))),
      100,
      "the dearest session's meter reaches its full width",
    )
    assert.equal(wordsOf(bravo[4]), "33%", "Share stays the token share of the project")

    await pickSort("cost")
    assert.equal(
      sortButton()?.getAttribute("aria-label"),
      "Sort the sessions by Cost, descending",
      "the trigger names Cost, still dearest first",
    )
    assert.deepEqual(
      sessionTitles(),
      ["Alpha", "Charlie", "Bravo"],
      "Cost ranks by the estimate",
    )

    const alpha = cellsOf("Alpha")
    assert.equal(alpha.length, 4, "Cost leaves one value column")
    assert.equal(wordsOf(alpha[2]), "$3.00", "the value column is the cost")
    assert.equal(meterWidth(rowOf("Alpha")), 100, "the meter keeps following tokens")
    assert.equal(wordsOf(alpha[3]), "50%", "Share is still the token share of the project")
    assert.equal(
      Math.round(meterWidth(rowOf("Charlie"))),
      33,
      "and a smaller session's meter follows its tokens",
    )
  })
})

test("a share too small to round reads under one percent, and no tokens reads zero", async () => {
  const config = connection("project-usage-share")
  projectHost({
    host: "project-usage-share",
    usage: {
      sessions: 3,
      input_tokens: 100_001,
      output_tokens: 0,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      threads: [
        {
          id: "s_big",
          title: "Big",
          last_active: 3000,
          models: [
            {
              model: "gpt-5.5",
              input_tokens: 100_000,
              output_tokens: 0,
              cache_read_tokens: 0,
              cache_write_tokens: 0,
            },
          ],
        },
        {
          id: "s_tiny",
          title: "Tiny",
          last_active: 2000,
          models: [
            {
              model: "gpt-5.5",
              input_tokens: 1,
              output_tokens: 0,
              cache_read_tokens: 0,
              cache_write_tokens: 0,
            },
          ],
        },
        {
          id: "s_zero",
          title: "Zero",
          last_active: 1000,
          models: [
            {
              model: "gpt-5.5",
              input_tokens: 0,
              output_tokens: 0,
              cache_read_tokens: 0,
              cache_write_tokens: 0,
            },
          ],
        },
      ],
    },
  })

  await mount(<ProjectUsageView config={config} project={project} />, async () => {
    await until(() => sessionRows().length === 3, "the session rows")

    assert.equal(
      wordsOf(cellsOf("Tiny")[3]),
      "<1%",
      "a session with tokens below one percent says so rather than rounding to nothing",
    )
    assert.equal(wordsOf(cellsOf("Zero")[3]), "0%", "a session with no tokens still reads zero")
    assert.equal(wordsOf(cellsOf("Big")[3]), "100%", "a whole share keeps its percentage")
  })
})
