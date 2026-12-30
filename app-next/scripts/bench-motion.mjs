#!/usr/bin/env node
/**
 * The motion bench: one deterministic page, two switches, the same numbers before and after a
 * change. It measures frame pacing, DOM growth and JS heap; `--write-baseline` records the run, and
 * a plain run reads it and fails on a structural regression or a large pacing/heap regression.
 *
 * Usage, from app-next:
 *   pnpm bench:motion
 *   pnpm bench:motion --write-baseline
 *   CHROME_PATH=/path/to/chrome pnpm bench:motion
 *
 * It builds the bench fixture with Vite, serves it, drives Chromium over CDP and leaves no files
 * outside `bench/motion/dist` (which git ignores).
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

import { build, heap, launchChrome, openPage, ROOT, serve, sleep, until } from "./bench-kit.mjs"

const BASELINE = join(ROOT, "bench/motion/baseline.json")
const baselinePath = () => resolve(ROOT, option("baseline") ?? BASELINE)
const VIEWPORT = { width: 1280, height: 800 }
const CYCLES = 8
const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const option = (name) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 ? args[at + 1] : undefined
}

const scenarios = [
  {
    id: "bot-switch",
    kind: "bot",
    title: "Bot switch Hermes ↔ Scout",
    path: "/bot/p1/chat",
    list: "first",
    self: "p1",
    other: "p2",
  },
  {
    id: "settings-step",
    kind: "settings",
    title: "Settings list ↔ Appearance",
    path: "/bot/p1/settings",
    list: "first",
    label: "Appearance",
  },
  {
    id: "top-level",
    kind: "top-level",
    title: "Sidebar places and Settings",
    path: "/bot/p1/chat",
    list: "first",
  },
]

const listExpr = (which) =>
  which === "last"
    ? `([...document.querySelectorAll('[role="tablist"][aria-label="Which threads"]')].at(-1))`
    : `document.querySelector('[role="tablist"][aria-label="Which threads"]')`

const clickExpr = (which, label) =>
  `(() => { const list = ${listExpr(which)}; const tab = [...list.querySelectorAll('[role="tab"]')].find((one) => one.textContent.includes(${JSON.stringify(label)})); if (!tab) throw new Error("no ${label} tab"); tab.click(); return true })()`

const nodeCount = `({ nodes: document.querySelectorAll('*').length })`

async function startFrames(cdp) {
  await cdp.evaluate(`window.__motionFrames = []; window.__motionOn = true; window.__motionLast = performance.now(); window.__motionRaf = requestAnimationFrame(function tick(now) {
    window.__motionFrames.push({ t: now, dt: now - window.__motionLast, nodes: document.querySelectorAll('*').length });
    window.__motionLast = now;
    if (window.__motionOn) window.__motionRaf = requestAnimationFrame(tick);
  })`)
}

async function stopFrames(cdp) {
  return cdp.evaluate(`(() => { window.__motionOn = false; cancelAnimationFrame(window.__motionRaf); return window.__motionFrames })()`)
}

async function measureSwitch(cdp, which, label) {
  await startFrames(cdp)
  await cdp.evaluate(clickExpr(which, label))
  await sleep(700)
  return stopFrames(cdp)
}

async function openRoster(cdp) {
  await cdp.evaluate(`document.querySelector('.m-side [aria-label$="Switch bots"]')?.click()`)
  await until(cdp, `document.querySelector('[role="dialog"][aria-label="Switch bots"]')`, "Roster")
  await sleep(120)
}

async function pickBot(cdp, id, wait = 700) {
  await openRoster(cdp)
  await cdp.evaluate(`document.querySelector('[data-bot-id="${id}"]')?.click()`)
  await sleep(wait)
}

async function measureBot(cdp, which, id) {
  await openRoster(cdp)
  await startFrames(cdp)
  await cdp.evaluate(`document.querySelector('[data-bot-id="${id}"]')?.click()`)
  await sleep(700)
  return stopFrames(cdp)
}

const settingsButton = (label) =>
  `[...document.querySelectorAll('main button')].find((one) => one.textContent.includes(${JSON.stringify(label)}))`

async function waitForSettingsList(cdp, label) {
  await until(cdp, settingsButton(label), "the Settings list")
}

async function measureSettingsForward(cdp, label) {
  await startFrames(cdp)
  await cdp.evaluate(`(() => { const button = ${settingsButton(label)}; if (!button) throw new Error("no ${label} row"); button.click(); return true })()`)
  await until(cdp, `location.pathname.endsWith('/settings/${label.toLowerCase()}')`, "the option page")
  await sleep(700)
  return stopFrames(cdp)
}

async function measureSettingsBack(cdp) {
  await startFrames(cdp)
  await cdp.evaluate(`(() => { const back = document.querySelector('main [aria-label^="Back"]'); if (!back) throw new Error("no Settings Back"); back.click(); return true })()`)
  await until(cdp, `location.pathname.endsWith('/settings')`, "the Settings list")
  await sleep(700)
  return stopFrames(cdp)
}

const pageState = `(() => {
  const rules = [...document.styleSheets].flatMap((sheet) => {
    try { return [...sheet.cssRules] } catch { return [] }
  });
  const clip = rules.some((rule) =>
    rule.selectorText?.includes('::view-transition-group(hub-page)') && rule.style?.overflow === 'clip'
  );
  return {
    path: location.pathname,
    sidebar: Boolean(document.querySelector('aside[aria-label="Sidebar"]')),
    clip,
  };
})()`

const placeExpr = (name) =>
  `([...document.querySelectorAll('nav[aria-label="Places"] button')].find((one) => (one.getAttribute('aria-label') || one.textContent || '').includes(${JSON.stringify(name)})))`

const topLevelActions = [
  { label: "Threads", click: `document.querySelector('[data-more-place="threads"]')`, path: "/bot/p1/threads" },
  { label: "Canvas", click: placeExpr("Canvas"), path: "/bot/p1/canvas" },
  {
    label: "Settings",
    click: `document.querySelector('aside[aria-label="Sidebar"] button[aria-label="Settings"]')`,
    path: "/bot/p1/settings",
  },
  {
    label: "Chat",
    click: placeExpr("Chat"),
    path: "/bot/p1/chat",
  },
]

async function measureTopLevel(cdp, action) {
  if (action.label === "Threads") {
    await cdp.evaluate(`(() => {
      if (!document.querySelector('[data-more-place="threads"]'))
        document.querySelector('nav[aria-label="Places"] button[aria-label^="More"]')?.click()
    })()`)
    await until(cdp, `Boolean(${action.click})`, "Threads is visible in More")
    await sleep(220)
  }
  await startFrames(cdp)
  await cdp.evaluate(
    `(() => { const target = ${action.click}; if (!target) throw new Error("no ${action.label} destination"); target.click(); return true })()`,
  )
  await until(cdp, `location.pathname === ${JSON.stringify(action.path)}`, `the ${action.label} page`)
  await sleep(700)
  return stopFrames(cdp)
}

function frameStats(frames) {
  const dts = frames.map((one) => one.dt).filter((dt) => dt > 0)
  const sorted = [...dts].sort((a, b) => a - b)
  const at = (p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * p)))] ?? 0
  return {
    count: frames.length,
    p50: Math.round(at(0.5) * 10) / 10,
    p95: Math.round(at(0.95) * 10) / 10,
    max: Math.round((sorted.at(-1) ?? 0) * 10) / 10,
    dropped: dts.filter((dt) => dt > 25).length,
    nodesMax: Math.max(0, ...frames.map((one) => one.nodes)),
  }
}

async function runScenario(cdp, scenario) {
  const url = `http://127.0.0.1:${globalThis.__motionPort}/bench/motion.html?path=${encodeURIComponent(scenario.path)}`
  await cdp.send("Page.navigate", { url })
  await until(cdp, `document.querySelector('main')`, "the page")
  await sleep(600)
  // Warm the page: compile and first layout are not the animation.
  if (scenario.kind === "bot") {
    await pickBot(cdp, scenario.other, 500)
    await pickBot(cdp, scenario.self, 500)
  } else if (scenario.kind === "settings") {
    await waitForSettingsList(cdp, scenario.label)
    await measureSettingsForward(cdp, scenario.label)
    await measureSettingsBack(cdp)
  } else if (scenario.kind === "top-level") {
    for (const action of topLevelActions) await measureTopLevel(cdp, action)
  } else {
    await cdp.evaluate(clickExpr(scenario.list, "All threads"))
    await sleep(500)
    await cdp.evaluate(clickExpr(scenario.list, "Today"))
    await sleep(500)
  }

  const nodesBefore = await cdp.evaluate("document.querySelectorAll('*').length")
  const heapBefore = await heap(cdp)
  const allFrames =
    scenario.kind === "bot"
      ? [
          ...(await measureBot(cdp, scenario.list, scenario.other)),
          ...(await measureBot(cdp, scenario.list, scenario.self)),
        ]
      : scenario.kind === "settings"
        ? [
            ...(await measureSettingsForward(cdp, scenario.label)),
            ...(await measureSettingsBack(cdp)),
          ]
        : scenario.kind === "top-level"
          ? [
              ...(await measureTopLevel(cdp, topLevelActions[0])),
              ...(await measureTopLevel(cdp, topLevelActions[1])),
              ...(await measureTopLevel(cdp, topLevelActions[2])),
              ...(await measureTopLevel(cdp, topLevelActions[3])),
            ]
          : [
              ...(await measureSwitch(cdp, scenario.list, "All threads")),
              ...(await measureSwitch(cdp, scenario.list, "Today")),
            ]
  const frames = frameStats(allFrames)
  const after = await cdp.evaluate(nodeCount)
  const nodesAfter = after.nodes

  // Repeated switches catch a pane or listener left mounted after the first one.
  if (scenario.kind === "bot") {
    for (let i = 0; i < CYCLES; i += 1)
      await pickBot(cdp, i % 2 === 0 ? scenario.other : scenario.self, 450)
  } else if (scenario.kind === "settings") {
    for (let i = 0; i < CYCLES; i += 1) {
      await measureSettingsForward(cdp, scenario.label)
      await measureSettingsBack(cdp)
    }
  } else if (scenario.kind === "top-level") {
    for (let i = 0; i < CYCLES; i += 1)
      for (const action of topLevelActions) await measureTopLevel(cdp, action)
  } else {
    for (let i = 0; i < CYCLES; i += 1) {
      await cdp.evaluate(clickExpr(scenario.list, i % 2 === 0 ? "All threads" : "Today"))
      await sleep(450)
    }
    await cdp.evaluate(clickExpr(scenario.list, "Today"))
    await sleep(450)
  }
  const cyclic = await cdp.evaluate(nodeCount)
  const nodesAfterCycles = cyclic.nodes
  const heapAfterCycles = await heap(cdp)
  const page =
    scenario.kind === "settings" || scenario.kind === "top-level"
      ? await cdp.evaluate(pageState)
      : null

  return {
    kind: scenario.kind,
    p95: frames.p95,
    max: frames.max,
    dropped: frames.dropped,
    frames: frames.count,
    nodesBefore,
    nodesMax: frames.nodesMax,
    nodesAfter,
    nodesAfterCycles,
    cycleGrowth: nodesAfterCycles - nodesBefore,
    heapBefore,
    heapAfterCycles,
    heapGrowth: heapAfterCycles - heapBefore,
    ...(page ? { pagePath: page.path, sidebar: page.sidebar, sidebarClip: page.clip } : {}),
  }
}

function check(baseline, results) {
  const failures = []
  for (const [id, run] of Object.entries(results)) {
    const base = baseline.scenarios?.[id]
    if (!base) {
      failures.push(`${id}: no baseline entry`)
      continue
    }
    if (run.kind === "settings") {
      if (!run.sidebar) failures.push(`${id}: the Settings page lost its sidebar`)
      if (!run.sidebarClip) failures.push(`${id}: the Settings page snapshots are not clipped to the page`)
      if (run.pagePath !== "/bot/p1/settings")
        failures.push(`${id}: ended on ${run.pagePath}, expected the Settings list`)
    }
    if (run.kind === "top-level") {
      if (!run.sidebar) failures.push(`${id}: a top-level page lost the sidebar`)
      if (run.pagePath !== "/bot/p1/chat")
        failures.push(`${id}: ended on ${run.pagePath}, expected Chat`)
    }
    if (run.cycleGrowth > base.cycleGrowth + 8)
      failures.push(`${id}: DOM grew by ${run.cycleGrowth} nodes over ${CYCLES} switches (baseline ${base.cycleGrowth})`)
    if (run.heapGrowth > base.heapGrowth + 4 * 1024 * 1024)
      failures.push(
        `${id}: heap grew ${Math.round(run.heapGrowth / 1024)} KiB over ${CYCLES} switches (baseline ${Math.round(base.heapGrowth / 1024)} KiB)`,
      )
    if (run.p95 > base.p95 * 1.5 + 4)
      failures.push(`${id}: p95 frame ${run.p95} ms (baseline ${base.p95} ms)`)
    if (run.dropped > base.dropped + 4)
      failures.push(`${id}: ${run.dropped} frames over 25 ms (baseline ${base.dropped})`)
  }
  return failures
}

function printTable(results) {
  console.log("\nscenario          p95 ms  max ms  dropped  nodes before→max→after  cycle growth  heap growth")
  for (const [id, one] of Object.entries(results))
    console.log(
      `${id.padEnd(17)} ${String(one.p95).padStart(6)} ${String(one.max).padStart(7)} ${String(one.dropped).padStart(8)}  ${String(one.nodesBefore).padStart(6)}→${String(one.nodesMax).padStart(5)}→${String(one.nodesAfter).padEnd(6)} ${String(one.cycleGrowth).padStart(12)}  ${String(Math.round(one.heapGrowth / 1024)).padStart(8)} KiB`,
    )
}

async function main() {
  if (!existsSync(join(ROOT, "bench/motion.ts"))) throw new Error("run from app-next")
  build("motion")
  const { server, port } = await serve("motion")
  globalThis.__motionPort = port
  const chrome = await launchChrome(VIEWPORT)
  let cdp
  try {
    cdp = await openPage(chrome.page)
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: VIEWPORT.width,
      height: VIEWPORT.height,
      deviceScaleFactor: 1,
      mobile: false,
    })
    const results = {}
    for (const scenario of scenarios) {
      console.log(`measuring ${scenario.title}…`)
      results[scenario.id] = await runScenario(cdp, scenario)
    }
    const record = {
      object: "gots-motion-bench",
      version: 1,
      at: new Date().toISOString(),
      browser: chrome.browser,
      viewport: VIEWPORT,
      cycles: CYCLES,
      scenarios: results,
    }
    printTable(results)
    if (flag("json")) console.log(JSON.stringify(record, null, 2))
    if (flag("write-baseline")) {
      const target = baselinePath()
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, `${JSON.stringify(record, null, 2)}\n`)
      console.log(`\nwrote ${target}`)
      return
    }
    if (flag("no-check")) return
    const target = baselinePath()
    if (!existsSync(target)) {
      console.log(`\nno baseline at ${target}: run \`pnpm bench:motion --write-baseline\``)
      process.exitCode = 2
      return
    }
    const failures = check(JSON.parse(readFileSync(target, "utf8")), results)
    if (failures.length) {
      console.error("\nmotion bench regressions:")
      for (const failure of failures) console.error(`- ${failure}`)
      process.exitCode = 1
    } else console.log("\nmotion bench: no regressions")
  } finally {
    cdp?.ws.close()
    chrome.child.kill()
    server.close()
    await sleep(250)
    rmSync(chrome.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

main().catch((error) => {
  console.error(`motion bench: ${error.message}`)
  process.exitCode = 1
})
