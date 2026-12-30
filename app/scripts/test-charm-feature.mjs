/**
 * The rule behind Developer Settings' Charm switch: the charm is drawn where the app can reach one
 * and a developer has turned it on, and nowhere else. Read here as the rule alone — no database, no
 * phone — because what a screen asks is the rule's answer and not its conditions.
 *
 * The app's own capture is wired by `main.tsx`, which cannot be driven from `node --test` — a module
 * off the startup path, a phone's radio behind it — so its two lines are pinned here as text, while
 * the rule the capture asks is the case above.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import { charmShown } from "../src/lib/charm-feature.ts"

test("the charm is shown only on the app and only once a developer turns it on", () => {
  assert.equal(charmShown(true, true), true, "the app, with the switch on")
  assert.equal(charmShown(true, false), false, "the app, with the switch off")
  assert.equal(charmShown(true, undefined), false, "the app, with no switch written yet")
  assert.equal(charmShown(false, true), false, "a browser, whatever the switch says")
  assert.equal(charmShown(false, undefined), false, "a browser that has read nothing")
})

/** The app's startup, and the charm's own module, as text: the wiring is what is pinned, not a rule. */
const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8")

test("the app asks the switch before it reads a charm, on open and on its return", () => {
  const main = read("main.tsx")
  assert.ok(
    main.includes("charm.startCharmCapture()"),
    "the open goes through the capture that asks the switch",
  )
  assert.ok(
    !main.includes("charm.startCharmTake()"),
    "and never straight at the read that does not",
  )
  const capture = charmFunction("startCharmCapture")
  assert.ok(capture.includes("settings.charm") || capture.includes("settings?.charm"), "the capture reads the switch")
  assert.ok(
    capture.indexOf("settings") < capture.indexOf("startCharmTake("),
    "and reads it before the charm is asked for a take",
  )
  assert.ok(capture.includes("watchReturns()"), "and watches the app's return whatever the answer")
  const returned = charmFunction("watchReturns")
  assert.ok(
    returned.includes("onReturn(() => void startCharmCapture())"),
    "a return to the foreground asks the switch again, rather than reading a charm turned off",
  )
})

/** A function of `charm.ts` by name, from its signature to the brace that closes it at the margin. */
function charmFunction(name) {
  const source = read("lib/charm.ts")
  const at = source.indexOf(`function ${name}(`)
  return at === -1 ? "" : source.slice(at, source.indexOf("\n}", at))
}
