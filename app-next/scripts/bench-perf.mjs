#!/usr/bin/env node
/**
 * The perf bench: what the app costs a phone on a fixed fixture (`bench/perf.ts`). It measures
 * startup, opening a chat and typing in the composer with the CPU slowed 4x, then opens and leaves
 * the same three chats many times to look for anything left behind.
 *
 * Usage, from app-next:
 *   pnpm bench:perf                    measure, compare with the baseline, fail on a leak
 *   pnpm bench:perf --write-baseline   record this run as bench/perf/baseline.json
 *   pnpm bench:perf --json             also print the whole record
 *
 * Timings move from run to run and from machine to machine, so they are printed beside the
 * baseline's and never fail a run. What fails a run is what doesn't move: the DOM nodes and event
 * listeners left after the repeated visits, once the first visit has warmed the page.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

import { build, heap, launchChrome, openPage, ROOT, serve, sleep, until } from "./bench-kit.mjs"

const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const option = (name) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 ? args[at + 1] : undefined
}
const BASELINE = resolve(ROOT, option("baseline") ?? join(ROOT, "bench/perf/baseline.json"))
const PHONE = { width: 390, height: 844 }
const WIDE = { width: 1440, height: 900 }
/** How much slower than the machine running it a phone is taken to be. */
const THROTTLE = 4
/** Rounds of opening and leaving the three chats, after the one that warms the page. */
const ROUNDS = 15
const CHATS = ["Plan the weekend trip", "Fix the login redirect", "Summarise the paper"]
const TYPED = "weekend trip plan"

// Only what is drawn counts: the hub keeps pages it isn't showing mounted, hidden, and a match
// there would time a chat that was on the device before the tap.
const text = (words) =>
  `[...document.querySelectorAll('main *, aside *')].find((one) => one.childElementCount === 0 && one.textContent.trim() === ${JSON.stringify(words)} && one.checkVisibility())`
const holding = (words) =>
  `[...document.querySelectorAll('main *')].some((one) => one.childElementCount === 0 && one.textContent.includes(${JSON.stringify(words)}) && one.checkVisibility())`

async function metrics(cdp) {
  const { metrics } = await cdp.send("Performance.getMetrics")
  return Object.fromEntries(metrics.map((one) => [one.name, one.value]))
}

/** Starts recording long tasks, which the page keeps until `longTasks` reads them. */
const LONG_TASKS = `globalThis.__perfTasks = []; new PerformanceObserver((list) => { for (const one of list.getEntries()) globalThis.__perfTasks.push(one.duration) }).observe({ type: "longtask", buffered: true })`
const longTasks = (cdp) => cdp.evaluate(`globalThis.__perfTasks.splice(0)`)
const ms = (seconds) => Math.round(seconds * 1000)

async function open(cdp, url, viewport, throttle) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    ...viewport,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle })
  // A fresh store each time: the fixture seeds it, and the last run's chats must not be there.
  await cdp.send("Storage.clearDataForOrigin", { origin: new URL(url).origin, storageTypes: "all" })
  await cdp.send("Page.navigate", { url: "about:blank" })
  await sleep(200)
  const { identifier } = await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
    source: LONG_TASKS,
  })
  const before = await metrics(cdp)
  const started = Date.now()
  await cdp.send("Page.navigate", { url })
  await until(cdp, text(CHATS[2]), "the thread list", 30000)
  const shown = Date.now() - started
  await sleep(1500)
  const after = await metrics(cdp)
  await cdp.send("Page.removeScriptToEvaluateOnNewDocument", { identifier })
  const tasks = await longTasks(cdp)
  return {
    shown,
    script: ms(after.ScriptDuration - before.ScriptDuration),
    longest: Math.round(Math.max(0, ...tasks)),
  }
}

async function click(cdp, words) {
  await cdp.evaluate(
    `(() => { const one = ${text(words)}; if (!one) throw new Error("no ${words}"); one.click(); return true })()`,
  )
}

async function openChat(cdp) {
  const before = await metrics(cdp)
  await longTasks(cdp)
  const started = Date.now()
  await click(cdp, CHATS[0])
  await until(cdp, holding("Here is the answer for request 6."), "the chat's last reply")
  const shown = Date.now() - started
  await sleep(1000)
  const after = await metrics(cdp)
  const tasks = await longTasks(cdp)
  return {
    shown,
    script: ms(after.ScriptDuration - before.ScriptDuration),
    longest: Math.round(Math.max(0, ...tasks)),
  }
}

async function typing(cdp) {
  await cdp.evaluate(`document.querySelector('textarea').focus()`)
  await sleep(300)
  const before = await metrics(cdp)
  for (const key of TYPED) {
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key, text: key })
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key })
    await sleep(120)
  }
  await sleep(400)
  const after = await metrics(cdp)
  const typed = await cdp.evaluate(`document.querySelector('textarea').value`)
  if (typed !== TYPED)
    throw new Error(`the composer holds ${JSON.stringify(typed)}, not what was typed`)
  return {
    task: Math.round(((after.TaskDuration - before.TaskDuration) * 1000 * 10) / TYPED.length) / 10,
    script:
      Math.round(((after.ScriptDuration - before.ScriptDuration) * 1000 * 10) / TYPED.length) / 10,
  }
}

async function rest(cdp) {
  for (let i = 0; i < 3; i++) await heap(cdp)
  const m = await metrics(cdp)
  return { nodes: m.Nodes, listeners: m.JSEventListeners, heap: await heap(cdp) }
}

async function visits(cdp) {
  const round = async () => {
    for (const words of CHATS) {
      await click(cdp, words)
      await sleep(700)
      await cdp.evaluate(`history.back()`)
      await until(cdp, text(CHATS[2]), "the thread list")
      await sleep(400)
    }
  }
  await round()
  const warm = await rest(cdp)
  for (let i = 0; i < ROUNDS; i++) await round()
  const after = await rest(cdp)
  return {
    nodes: after.nodes - warm.nodes,
    listeners: after.listeners - warm.listeners,
    heapKiB: Math.round((after.heap - warm.heap) / 1024),
  }
}

function check(run) {
  const failures = []
  if (run.visits.nodes > 0)
    failures.push(
      `${run.visits.nodes} DOM nodes were left behind by ${ROUNDS * CHATS.length} chat visits`,
    )
  if (run.visits.listeners > 0)
    failures.push(
      `${run.visits.listeners} event listeners were left behind by ${ROUNDS * CHATS.length} chat visits`,
    )
  return failures
}

function print(run, base) {
  const was = (path) => {
    const value = path.reduce((one, key) => one?.[key], base)
    return value === undefined ? "" : ` (baseline ${value})`
  }
  console.log(`
startup, phone, ${THROTTLE}x CPU   list shown ${run.startup.shown} ms${was(["startup", "shown"])}, script ${run.startup.script} ms${was(["startup", "script"])}, longest task ${run.startup.longest} ms${was(["startup", "longest"])}
open a chat, ${THROTTLE}x CPU      last reply ${run.chat.shown} ms${was(["chat", "shown"])}, script ${run.chat.script} ms${was(["chat", "script"])}, longest task ${run.chat.longest} ms${was(["chat", "longest"])}
type, ${THROTTLE}x CPU             ${run.typing.task} ms of work a key${was(["typing", "task"])}, ${run.typing.script} ms of it script${was(["typing", "script"])}
${ROUNDS * CHATS.length} chat visits, 1x     nodes ${run.visits.nodes >= 0 ? "+" : ""}${run.visits.nodes}, listeners ${run.visits.listeners >= 0 ? "+" : ""}${run.visits.listeners}, heap ${run.visits.heapKiB >= 0 ? "+" : ""}${run.visits.heapKiB} KiB${was(["visits", "heapKiB"])}`)
}

async function main() {
  if (!existsSync(join(ROOT, "bench/perf.ts"))) throw new Error("run from app-next")
  build("perf")
  const { server, port } = await serve("perf")
  const chrome = await launchChrome(WIDE)
  let cdp
  try {
    cdp = await openPage(chrome.page)
    const url = `http://127.0.0.1:${port}/bench/perf.html?path=${encodeURIComponent("/bot/p1/threads")}&delay=50`
    console.log("measuring startup…")
    const startup = await open(cdp, url, PHONE, THROTTLE)
    console.log("measuring a chat's opening…")
    const chat = await openChat(cdp)
    console.log("measuring typing…")
    const typed = await typing(cdp)
    console.log("visiting chats…")
    await open(cdp, url, WIDE, 1)
    const visited = await visits(cdp)
    const run = {
      object: "gots-perf-bench",
      version: 1,
      at: new Date().toISOString(),
      browser: chrome.browser,
      throttle: THROTTLE,
      startup,
      chat,
      typing: typed,
      visits: visited,
    }
    const base = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : undefined
    print(run, base)
    if (flag("json")) console.log(JSON.stringify(run, null, 2))
    if (flag("write-baseline")) {
      mkdirSync(dirname(BASELINE), { recursive: true })
      writeFileSync(BASELINE, `${JSON.stringify(run, null, 2)}\n`)
      console.log(`\nwrote ${BASELINE}`)
    }
    const failures = check(run)
    if (failures.length) {
      console.error("\nperf bench:")
      for (const failure of failures) console.error(`- ${failure}`)
      process.exitCode = 1
    } else console.log("\nperf bench: nothing left behind")
  } finally {
    cdp?.ws.close()
    chrome.child.kill()
    server.close()
    await sleep(250)
    rmSync(chrome.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

main().catch((error) => {
  console.error(`perf bench: ${error.message}`)
  process.exitCode = 1
})
