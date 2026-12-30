/**
 * The block's log target, end to end below the rule: the page fills it only while Local Transcription
 * is on, the plugin reads it off the call, the config keeps it, and the service writes a take's row
 * through it while the coin keeps the bot it dictates with (ADR 0288).
 *
 * These are the lines no local tier can run — the page cannot configure a phone here, and the JVM tier
 * proves the rule alone — so they are pinned as text, as `push-source.mjs` pins the wiring Capacitor
 * makes unreachable.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const SRC = new URL("../src/lib/", import.meta.url)
const ANDROID = new URL("../android/app/src/main/java/dev/hermesgots/", import.meta.url)

const read = (base, name) => readFileSync(new URL(name, base), "utf8")

test("the page names the log's bot only while the phone hears takes itself", () => {
  const page = read(SRC, "bubble.ts")
  assert.match(
    page,
    /if \(state\?\.localTranscription !== true\) return undefined/,
    "the switch gates it",
  )
  assert.match(
    page,
    /localTakeLogBot\(await db\.profiles\.toArray\(\), readSyncServer\(\)\)/,
    "the rule names the log's bot from the device's bots and its sync server",
  )
  assert.match(page, /bubbleBlock\(bot, info, await logTargetNow\(\)/, "the mirror fills it in")
  assert.match(
    page,
    /const mirror = useMemo\(\(\) => bubbleMirrorKey\(active, bots \?\? \[\], server\), \[active, bots, server\]\)/,
    "the block is mirrored on the bots and the sync server, not on the picked bot alone",
  )
  assert.match(
    page,
    /void mirrorBubble\(\)\.catch\(\(\) => undefined\)[\s\S]{0,40}\}/,
    "turning the switch mirrors behind its own answer rather than waiting on the bot's host",
  )
})

test("the plugin reads the log target off the call", () => {
  const plugin = read(ANDROID, "BubblePlugin.kt")
  for (const field of ["logRoot", "logKey", "logProfileId"])
    assert.match(
      plugin,
      new RegExp(`log\\w+ = call\\.getString\\("${field}"\\)`),
      `configure must read ${field}, or the page's target never reaches the phone`,
    )
})

test("the config keeps the log target with the block", () => {
  const config = read(ANDROID, "BubbleConfig.kt")
  for (const field of ["logRoot", "logKey", "logProfileId"])
    assert.match(config, new RegExp(`val ${field}: String`), `${field} is part of the block`)
  for (const key of ["LOG_ROOT", "LOG_KEY", "LOG_PROFILE"]) {
    assert.match(config, new RegExp(`putString\\(${key},`), `${key} is written`)
    assert.match(config, new RegExp(`getString\\(${key},`), `${key} is read`)
    assert.match(config, new RegExp(`\\.remove\\(${key}\\)`), `${key} goes with the block`)
  }
})

test("the take engine writes the row through the log target and keeps a take under it", () => {
  const service = read(ANDROID, "TakeEngine.kt")
  assert.match(
    service,
    /val log = client\?\.let \{ BubbleNet\(it\.bot\.logTarget\(\)\) \}/,
    "the row's client is the log target",
  )
  assert.match(
    service,
    /if \(!log\.record\(id, answer\)\) keep\(log\.bot, id, answer\)/,
    "a row that fails is kept under the log's bot",
  )
  assert.match(
    service,
    /else \{\s*keep\(log\.bot, id, answer\)/,
    "a take that never landed is kept under the log's bot",
  )
  assert.doesNotMatch(
    service,
    /client\.record\(|keep\(client\.bot,/,
    "nothing writes the row to the bot that dictated",
  )
})
