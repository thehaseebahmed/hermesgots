/** What a provider account has left: the percent, the pace, and the line that sums the accounts up. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  accountAt,
  accountStanding,
  byNeed,
  calledOf,
  chatNotice,
  chatRun,
  leftOf,
  outlookWords,
  outPlans,
  outSpans,
  paceOf,
  planWords,
  seatsOf,
  silentLine,
  standingOf,
  usageLead,
  waitWords,
  windowAt,
  withTags,
} from "../src/lib/provider-usage.ts"

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const NOW = new Date(2026, 11, 29, 14, 12).getTime()

const limit = (usedPercent, more = {}) => ({
  label: "Session",
  usedPercent,
  resetsAt: NOW + 2 * HOUR,
  lengthMs: 5 * HOUR,
  ...more,
})
const account = (name, usedPercent, more = {}) => ({
  id: name,
  provider: name,
  name,
  bots: [],
  windows: [limit(usedPercent)],
  deciding: "Session",
  facts: [],
  ...more,
})
const lead = (...accounts) =>
  usageLead(accounts, NOW)
    .map((part) => part.t)
    .join("")
    .trim()

test("a limit reads spent only when it is, and full only when untouched or nearly", () => {
  assert.deepEqual([0, 38, 99.8, 100, 130].map((used) => leftOf(limit(used))), [100, 62, 1, 0, 0])
  assert.deepEqual([79, 80, 100].map((used) => standingOf(limit(used))), ["room", "low", "out"])
})

test("a pace that spends the window before it resets says when", () => {
  // Three of five hours gone, so an even pace would have 40% left.
  const fast = paceOf(limit(75), NOW)
  assert.equal(Math.round(fast.evenLeft), 40)
  assert.equal(fast.runsOutAt, NOW + HOUR)
  assert.equal(paceOf(limit(50), NOW).runsOutAt, undefined)
  assert.equal(paceOf(limit(60), NOW).runsOutAt, undefined, "an even pace lasts to the reset")
})

test("no forecast from a window just begun, spent, untouched or of unknown length", () => {
  const begun = paceOf(limit(20, { resetsAt: NOW + 5 * HOUR - 10 * MINUTE }), NOW)
  assert.equal(begun.runsOutAt, undefined)
  assert.equal(paceOf(limit(100), NOW).runsOutAt, undefined)
  assert.equal(paceOf(limit(0), NOW).runsOutAt, undefined)
  assert.equal(paceOf(limit(50, { lengthMs: undefined }), NOW), undefined)
  assert.equal(paceOf(limit(50, { resetsAt: undefined }), NOW), undefined)
})

test("an account stands as its deciding window does, whatever else is spent", () => {
  const opus = limit(100, { label: "Opus week", scope: "model" })
  assert.equal(accountStanding(account("Claude", 10, { windows: [limit(10), opus] })), "room")
  assert.equal(accountStanding(account("Credits", 100, { deciding: undefined })), "room")
  assert.equal(accountStanding(account("Failed", 0, { windows: [] })), "unread")
})

test("accounts order by need and keep the host's order within it", () => {
  const order = byNeed([
    account("a", 10),
    account("unread", 0, { windows: [] }),
    account("low", 85),
    account("b", 5),
    account("soon", 70),
    account("out", 100),
  ], NOW)
  assert.deepEqual(order.map((a) => a.name), ["out", "low", "soon", "a", "b", "unread"])
})

test("the lead names who is out, low or unread, and never vouches for what it couldn't read", () => {
  const failed = account("Codex", 0, { windows: [], problem: "failed" })
  const key = account("Key", 0, { windows: [], problem: "key" })
  assert.equal(lead(account("Claude", 10), account("Codex", 10)), "Everything has room.")
  const unpaced = (name, used) =>
    account(name, 0, { windows: [limit(used, { lengthMs: undefined })] })
  assert.equal(
    lead(unpaced("Claude", 85), unpaced("Codex", 90), account("Nous", 1)),
    "Claude and Codex are running low. The other has room.",
  )
  assert.equal(lead(account("Claude", 10), failed), "Couldn’t read Codex. The other has room.")
  assert.equal(lead(failed), "Couldn’t read Codex.")
  assert.equal(lead(key), "")
  assert.equal(lead(), "")
})

test("a spent account is back when its last spent window resets, not its first", () => {
  const spent = (weekResets) =>
    account("Codex", 100, {
      windows: [limit(100), limit(100, { label: "Weekly", resetsAt: weekResets })],
    })
  const both = lead(spent(NOW + 2 * DAY))
  assert.match(both, /^Codex is out until /)
  assert.notEqual(both, lead(spent(NOW + 2 * HOUR)))
  assert.equal(lead(spent(undefined)), "Codex is out.")
})

test("waits read in their two largest units", () => {
  const waits = [20_000, 48 * MINUTE, 2 * HOUR, 2 * HOUR + 10 * MINUTE, 3 * DAY + 4 * HOUR]
  assert.deepEqual(waits.map(waitWords), ["1m", "48m", "2h", "2h 10m", "3d 4h"])
})

test("the foot names the providers that report nothing", () => {
  assert.equal(silentLine([]), "")
  assert.equal(silentLine(["Groq"]), "Groq doesn’t report usage.")
  assert.equal(silentLine(["Groq", "xAI", "DeepSeek"]), "Groq, xAI and DeepSeek don’t report usage.")
})

const weekly = (usedPercent, more = {}) =>
  limit(usedPercent, { label: "Weekly", resetsAt: NOW + 2 * DAY, lengthMs: 7 * DAY, ...more })

test("a limit carries on at its pace, refills at its reset, and a long one drains again", () => {
  // Half gone in five days: a tenth a day.
  const week = weekly(50)
  assert.equal(windowAt(week, NOW, NOW), week)
  assert.equal(leftOf(windowAt(week, NOW, NOW + DAY)), 40)
  assert.equal(leftOf(windowAt(week, NOW, NOW + 2 * DAY)), 100)
  assert.equal(leftOf(windowAt(week, NOW, NOW + 4 * DAY)), 80)
  assert.equal(windowAt(week, NOW, NOW + 4 * DAY).resetsAt, NOW + 9 * DAY)
})

test("a short limit stays full past its reset, and one of unknown pace holds until it", () => {
  assert.equal(leftOf(windowAt(limit(75), NOW, NOW + 3 * DAY)), 100)
  const held = weekly(50, { lengthMs: undefined })
  assert.equal(leftOf(windowAt(held, NOW, NOW + DAY)), 50)
  assert.equal(leftOf(windowAt(held, NOW, NOW + 3 * DAY)), 100)
  const quota = limit(40, { resetsAt: undefined })
  assert.equal(leftOf(windowAt(quota, NOW, NOW + 3 * DAY)), 60)
})

test("the week ahead marks the stretch an account is empty, between running out and its refill", () => {
  // 80% in five days leaves 30 hours: dry from then to the reset at 48.
  const codex = account("Codex", 0, { windows: [weekly(80)], deciding: "Weekly" })
  const [span, ...more] = outSpans(codex, NOW)
  assert.equal(more.length, 0)
  assert.ok(Math.abs(span.from - (NOW + 30 * HOUR)) <= 2 * HOUR)
  assert.equal(span.to, NOW + 48 * HOUR)
  assert.equal(accountStanding(accountAt(codex, NOW, NOW + 40 * HOUR)), "out")
  assert.match(lead(codex), /^Codex runs out .+, .+ before it refills\.$/)
})

test("a model's own limit running dry never empties the account", () => {
  const opus = weekly(90, { label: "Opus week", scope: "model" })
  const claude = account("Claude", 0, { windows: [weekly(10), opus], deciding: "Weekly" })
  assert.deepEqual(outSpans(claude, NOW), [])
  assert.equal(lead(claude), "Everything has room.")
})

const tagsOf = (...accounts) => withTags(accounts, (id) => id.toUpperCase()).map((a) => a.tag)
const codex = (login, bots = []) => account("Codex", 10, { login, bots })

test("accounts on one provider are told apart by the shortest thing that differs", () => {
  assert.deepEqual(tagsOf(codex("work@a.example"), codex("ada@b.example")), ["work", "ada"])
  assert.deepEqual(tagsOf(codex("me@a.example"), codex("me@b.example")), ["a.example", "b.example"])
  const crossed = ["me@a.example", "me@b.example", "you@a.example"].map((login) => codex(login))
  assert.deepEqual(tagsOf(...crossed), ["me@a.example", "b.example", "you"])
  assert.deepEqual(tagsOf(codex(undefined, ["x"]), codex(undefined, ["y", "z"])), ["X", "Y, Z"])
  assert.deepEqual(tagsOf(codex("work@a.example"), codex(undefined, ["y"])), ["work", "Y"])
  assert.deepEqual(tagsOf(codex(undefined, ["x"]), codex(undefined, ["x"])), [
    "account 1",
    "account 2",
  ])
})

test("an account alone on its provider carries no tag, and a tagged one is named by it", () => {
  assert.deepEqual(tagsOf(codex("work@a.example"), account("Claude", 1)), [undefined, undefined])
  const [work] = withTags([codex("work@a.example"), codex("ada@b.example")], String)
  assert.equal(calledOf(work), "Codex (work)")
})

test("what happens next: back, runs out, or refills", () => {
  const one = (window) => account("a", 0, { windows: [window], deciding: "Weekly" })
  assert.match(outlookWords(one(weekly(100)), NOW), /^Out until /)
  assert.match(outlookWords(one(weekly(80)), NOW), /^Runs out /)
  assert.match(outlookWords(one(weekly(10)), NOW), /^Refills /)
})

test("a bot whose account is out sits with its first fallback that can run, else where it is", () => {
  const spent = account("Codex", 100, { bots: ["coder"] })
  const full = account("Claude", 10, { bots: ["hermes"] })
  const dry = account("Nous", 100)
  const seat = (fallbacks) => seatsOf([spent, full, dry], fallbacks)
  assert.deepEqual(seat({ coder: ["Nous", "Claude"] }), {
    Codex: [],
    Claude: ["hermes", "coder"],
    Nous: [],
  })
  assert.deepEqual(seat({ coder: ["Nous"] }).Codex, ["coder"], "a spent fallback is no refuge")
  assert.deepEqual(seat({ coder: ["gone"] }).Codex, ["coder"], "nor is one that isn't there")
  assert.deepEqual(seat({}).Codex, ["coder"])
  assert.deepEqual(seat({ hermes: ["Codex"] }).Claude, ["hermes"], "nobody moves with room left")
})

test("a bot already on its fallback's account takes one seat there", () => {
  const spent = account("Codex", 100, { bots: ["coder"] })
  const both = account("Claude", 10, { bots: ["coder"] })
  assert.deepEqual(seatsOf([spent, both], { coder: ["Claude"] }).Claude, ["coder"])
})

test("only a bot with a fallback set has a plan, once its account is out or on course to be", () => {
  const claude = account("Claude", 10)
  const plan = (used, fallbacks) => {
    const codex = account("Codex", 0, { windows: [weekly(used)], deciding: "Weekly", bots: ["c"] })
    return outPlans([codex, claude], fallbacks, NOW).map((one) => planWords(one, NOW))
  }
  assert.match(plan(100, { c: ["Claude"] })[0], /^is on its fallback, Claude, until .+\.$/)
  assert.deepEqual(plan(80, { c: ["Claude"] }), [
    "switches to its fallback, Claude, when Codex runs out.",
  ])
  assert.deepEqual(plan(100, {}), [], "nothing is looked for on its behalf")
  assert.deepEqual(plan(80, {}), [])
  assert.deepEqual(plan(10, { c: ["Claude"] }), [], "an account that lasts needs no plan")
})

const run = (used, fallbacks = {}, more = {}) =>
  chatRun("c", [account("Claude", used, { bots: ["c"], ...more }), account("Nous", 10)], fallbacks)

test("a chat runs on its bot's account, or on the fallback only while that is out", () => {
  assert.equal(run(10, { c: ["Nous"] }).on.name, "Claude")
  assert.equal(run(100, { c: ["Nous"] }).on.name, "Nous")
  assert.equal(run(100).on.name, "Claude", "with nowhere to go it stays where it is")
  assert.equal(chatRun("stranger", [account("Claude", 10)], {}), undefined)
})

test("a chat says nothing about usage until its account is low or out", () => {
  const notice = (...args) => chatNotice(run(...args), NOW)
  // 70% gone in three of five hours runs out early, which Usage says and a chat doesn't.
  assert.equal(notice(70), undefined)
  assert.equal(notice(0, {}, { windows: [] }), undefined)
  assert.match(notice(88).text, /^Claude has 12% left\. Runs out /)
  assert.match(notice(100, { c: ["Nous"] }).text, /^On fallback Nous until /)
  assert.match(notice(100).text, /^Claude is out until /)
  const kinds = [notice(88), notice(100), notice(100, { c: ["Nous"] })].map((n) => n.kind)
  assert.deepEqual(kinds, ["low", "out", "moved"])
})

test("a dismissed note stays away until it would say something new", () => {
  const key = (...args) => chatNotice(run(...args), NOW).key
  assert.equal(key(85), key(88))
  assert.notEqual(key(88), key(100))
  assert.notEqual(key(100), key(100, { c: ["Nous"] }))
})
