/**
 * A bot switch keeps its flag while it runs: an earlier switch that ends after a newer one began
 * leaves the flag in place, so the switch that lands still fades.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import {
  afterPageMoves,
  changePage,
  holdPage,
  HOLD_MS,
  morphBox,
  morphCoin,
  morphFace,
  pageDrawn,
  swapBot,
} from "@/lib/motion"
import { popMotionFor } from "@/lib/history-motion"

test("an earlier bot switch ending late leaves the newer switch its fade", async () => {
  const doc = document as Document & { startViewTransition?: unknown }
  const ends: (() => void)[] = []
  doc.startViewTransition = (update: () => void) => {
    update()
    return { finished: new Promise<void>((resolve) => ends.push(resolve)) }
  }
  const root = document.documentElement
  try {
    swapBot(() => undefined)
    swapBot(() => undefined)
    assert.equal(root.dataset.swap, "bot")
    assert.equal(root.style.getPropertyValue("--swap-dir"), "", "no lateral direction")
    ends[0]()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(root.dataset.swap, "bot", "the first switch ending leaves the second its flag")
    ends[1]()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(root.dataset.swap, undefined, "the last switch clears it")
  } finally {
    delete doc.startViewTransition
    delete root.dataset.swap
    root.style.removeProperty("--swap-dir")
  }
})

test("reduced motion fades a page briefly", () => {
  const doc = document as Document & { startViewTransition?: unknown }
  const root = document.documentElement
  const wasReduced = (globalThis as { __reducedMotion?: boolean }).__reducedMotion
  let started = 0
  doc.startViewTransition = (update: () => void | Promise<void>) => {
    started += 1
    void update()
    return { finished: Promise.resolve() }
  }
  ;(globalThis as { __reducedMotion?: boolean }).__reducedMotion = true
  try {
    changePage(() => undefined, "back", -1)
    assert.equal(started, 1, "reduced motion still starts a view transition for the CSS fade")
    assert.equal(root.style.getPropertyValue("--page-dir"), "-1", "the page keeps its direction")
  } finally {
    delete doc.startViewTransition
    root.style.removeProperty("--page-dir")
    if (wasReduced === undefined)
      delete (globalThis as { __reducedMotion?: boolean }).__reducedMotion
    else (globalThis as { __reducedMotion?: boolean }).__reducedMotion = wasReduced
  }
})

test("page changes carry forward and back direction", () => {
  const doc = document as Document & { startViewTransition?: unknown }
  const root = document.documentElement
  doc.startViewTransition = (update: () => void | Promise<void>) => {
    void update()
    return { finished: Promise.resolve() }
  }
  try {
    changePage(() => undefined, "forward", 1)
    assert.equal(root.dataset.page, "forward", "opening a card is a forward page change")
    assert.equal(root.style.getPropertyValue("--page-dir"), "1", "forward enters from the right")
    changePage(() => undefined, "back", -1)
    assert.equal(root.dataset.page, "back", "Back is a backward page change")
    assert.equal(root.style.getPropertyValue("--page-dir"), "-1", "back enters from the left")
  } finally {
    delete doc.startViewTransition
    delete root.dataset.page
    root.style.removeProperty("--page-dir")
  }
})

test("the face morph flag stays until the transition ends", async () => {
  const doc = document as Document & { startViewTransition?: unknown }
  const ends: (() => void)[] = []
  const seen: (string | undefined)[] = []
  doc.startViewTransition = (update: () => void) => {
    seen.push(document.documentElement.dataset.morph)
    update()
    return { finished: new Promise<void>((resolve) => ends.push(resolve)) }
  }
  const root = document.documentElement
  try {
    morphFace(() => undefined)
    morphFace(() => undefined, "back")
    assert.equal(seen[0], "face", "the flag is on the root before the old snapshot")
    assert.equal(root.dataset.morph, "face")
    assert.equal(root.dataset.morphDir, "back", "the latest face morph keeps its direction")
    ends[0]()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(root.dataset.morph, "face", "the first morph ending leaves the second its flag")
    assert.equal(root.dataset.morphDir, "back", "the first morph ending leaves the second its direction")
    ends[1]()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(root.dataset.morph, undefined, "the last morph clears it")
    assert.equal(root.dataset.morphDir, undefined, "the last morph clears its direction")
  } finally {
    delete doc.startViewTransition
    delete root.dataset.morph
    delete root.dataset.morphDir
  }
})

test("a face morph that does not run leaves the running morph its flag", async () => {
  const doc = document as Document & { startViewTransition?: unknown }
  const ends: (() => void)[] = []
  doc.startViewTransition = (update: () => void) => {
    update()
    return { finished: new Promise<void>((resolve) => ends.push(resolve)) }
  }
  const root = document.documentElement
  try {
    morphFace(() => undefined)
    assert.equal(root.dataset.morph, "face")
    delete doc.startViewTransition
    let ran = false
    morphFace(() => {
      ran = true
    })
    assert.equal(ran, true, "the page still changes without a view transition")
    assert.equal(root.dataset.morph, "face")
    ends[0]()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(root.dataset.morph, undefined, "the running morph still clears its flag")
  } finally {
    delete doc.startViewTransition
    delete root.dataset.morph
  }
})

test("card container transforms are gone", () => {
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
  assert.ok(!css.includes('data-page="morph"'), "no morph page pattern remains")
  assert.ok(!css.includes('m-morph'), "no shared card class remains")
})

test("the face stays continuous and the desktop sidebar holds still", () => {
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
  assert.match(
    css,
    /:root\[data-morph="face"\] aside\[aria-label="Sidebar"\]\s*\{\s*view-transition-name:\s*hub-side;/,
    "the whole desktop sidebar is named out of the root snapshots",
  )
  assert.match(
    css,
    /:root\[data-morph="face"\] aside\[aria-label="Sidebar"\] \[data-side-active\]\s*\{\s*view-transition-name:\s*hub-side-active;/,
    "the active row is its own shared element",
  )
  for (const part of ["old", "new"]) {
    const rule = css.indexOf(`:root[data-morph="face"]::view-transition-${part}(bot-face)`)
    assert.notEqual(rule, -1, `the ${part} face snapshot exists`)
    const text = css.slice(rule, css.indexOf("}", rule) + 1)
    assert.match(text, /animation:\s*none;/, `the ${part} face does not fade`)
  }
  const face = (part: string) => {
    const at = css.indexOf(`:root[data-morph="face"]::view-transition-${part}(bot-face)`)
    return css.slice(at, css.indexOf("}", at) + 1)
  }
  assert.match(face("old"), /opacity:\s*0;/, "the old face is dropped")
  assert.match(face("new"), /opacity:\s*1;/, "the new face is visible from the first frame")
  const sidebar = (part: string) => {
    const at = css.indexOf(`:root[data-morph="face"]::view-transition-${part}(hub-side)`)
    assert.notEqual(at, -1, `the ${part} sidebar snapshot exists`)
    return css.slice(at, css.indexOf("}", at) + 1)
  }
  assert.match(sidebar("old"), /animation:\s*none;[\s\S]*opacity:\s*0;/, "the old sidebar is dropped")
  assert.match(sidebar("new"), /animation:\s*none;[\s\S]*opacity:\s*1;/, "the new sidebar stays still")
  const active = (part: string) => {
    const at = css.indexOf(`:root[data-morph="face"]::view-transition-${part}(hub-side-active)`)
    assert.notEqual(at, -1, `the ${part} active row snapshot exists`)
    return css.slice(at, css.indexOf("}", at) + 1)
  }
  assert.match(active("old"), /animation:\s*m-fade-out/, "the old highlight fades away")
  assert.match(active("new"), /animation:\s*m-fade-in/, "the returning highlight fades back in")
  const group = css.indexOf(':root[data-morph="face"]::view-transition-group(hub-side)')
  assert.notEqual(group, -1, "the sidebar group is stilled")
  assert.match(css.slice(group, css.indexOf("}", group) + 1), /animation:\s*none;/, "the sidebar has no group motion")
})

test("the motion tokens are the M3 easing and duration values", () => {
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
  const tokens: Record<string, string> = {
    "dur-short2": "100ms",
    "dur-short3": "150ms",
    "dur-short4": "200ms",
    "dur-medium1": "250ms",
    "dur-medium2": "300ms",
    "dur-medium4": "400ms",
    "dur-long2": "500ms",
    "ease-standard": "cubic-bezier(0.2, 0, 0, 1)",
    "ease-standard-decelerate": "cubic-bezier(0, 0, 0, 1)",
    "ease-standard-accelerate": "cubic-bezier(0.3, 0, 1, 1)",
    "ease-emphasized-decelerate": "cubic-bezier(0.05, 0.7, 0.1, 1)",
    "ease-emphasized-accelerate": "cubic-bezier(0.3, 0, 0.8, 0.15)",
  }
  for (const [name, value] of Object.entries(tokens)) {
    const found = new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1].trim()
    assert.equal(found, value, `--${name} is the M3 value`)
  }
  assert.ok(!css.includes("--ease-glide"), "the old glide curve is gone")
})

test("Roster expands from the face and keeps its 200ms stagger", () => {
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
  const block = (selector: string) => {
    const start = css.indexOf(selector)
    assert.notEqual(start, -1, `${selector} is missing`)
    let depth = 0
    for (let i = css.indexOf("{", start); i < css.length; i++) {
      if (css[i] === "{") depth++
      else if (css[i] === "}" && --depth === 0) return css.slice(start, i + 1)
    }
    assert.fail(`${selector} has no closing brace`)
  }
  const grow = block("@keyframes m-grow")
  const shrink = block("@keyframes m-shrink")
  assert.ok(!/\bscale\w*\b/.test(grow), "Roster grows without scaling")
  assert.ok(!/\bscale\w*\b/.test(shrink), "Roster shrinks without scaling")
  assert.ok(grow.includes("clip-path"), "Roster expands along y from the face")
  assert.ok(shrink.includes("clip-path"), "Roster collapses along y back to the face")
  assert.ok(!grow.includes("opacity"), "Roster grows with an opaque surface")
  assert.ok(!shrink.includes("opacity"), "Roster shrinks without fading its surface")
  const roster = block(".m-roster {")
  assert.ok(roster.includes("transform-origin: top center"), "Roster expands from the face")
  assert.match(
    roster,
    /animation:\s*m-grow\s+var\(--dur-short4\)\s+var\(--ease-emphasized-decelerate\)/,
    "Roster keeps its 200ms enter duration and decelerate ease",
  )
  const row = block(".m-roster-row {")
  assert.match(
    row,
    /animation:\s*m-row-in\s+var\(--dur-short4\)\s+var\(--ease-emphasized-decelerate\)/,
    "Roster rows keep the enter duration and decelerate ease",
  )
  assert.match(
    row,
    /animation-delay:\s*calc\(var\(--i,\s*0\)\s*\*\s*24ms\)/,
    "Roster rows stay 24ms apart",
  )
  const closing = block("[data-closing] .m-roster,\n[data-closing].m-roster {")
  assert.match(
    closing,
    /animation:\s*m-shrink\s+var\(--dur-short4\)\s+var\(--ease-emphasized-accelerate\)/,
    "Roster leaves on the M3 exit duration and accelerate ease",
  )
})

test("the status pill folds away while Roster is open", () => {
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
  const block = (selector: string) => {
    const start = css.indexOf(selector)
    assert.notEqual(start, -1, `${selector} is missing`)
    return css.slice(start, css.indexOf("}", start) + 1)
  }
  const base = block(".status-pill-away {")
  assert.match(
    base,
    /opacity var\(--dur-short4\) var\(--ease-emphasized-decelerate\)/,
    "the pill fades on the 200ms decelerate",
  )
  assert.match(
    base,
    /transform var\(--dur-short4\) var\(--ease-emphasized-decelerate\)/,
    "the pill lifts and settles on the same token",
  )
  const away = block('.status-pill-away[data-away="true"] {')
  assert.match(away, /pointer-events:\s*none;/, "the folded pill takes no press")
  assert.match(away, /opacity:\s*0;/, "the name fades away")
  assert.match(away, /transform:\s*translateY\(-4px\)\s*scale\(0\.96\);/, "it lifts toward the coin")
})

test("a tab swap slides the old body out and the new one in sideways while fading", () => {
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
  const start = css.indexOf(':root[data-swap="tabs"]::view-transition-group(hub-page)')
  assert.notEqual(start, -1, "the tabs swap suppresses hub-page")
  const rule = css.slice(start, css.indexOf("}", start) + 1)
  for (const part of ["group", "old", "new"])
    assert.ok(
      rule.includes(`:root[data-swap="tabs"]::view-transition-${part}(hub-page)`),
      `the ${part} hub-page snapshot is still during a tab swap`,
    )
  assert.match(rule, /animation:\s*none;/, "the page has no animation during a tab swap")
  for (const name of ["hub-tab", "root"]) {
    const group = css.indexOf(`:root[data-swap="tabs"]::view-transition-group(${name})`)
    assert.notEqual(group, -1, `the tab swap stills the ${name} group`)
    assert.match(
      css.slice(group, css.indexOf("}", group) + 1),
      /animation:\s*none/,
      `the ${name} group never stretches between tab heights`,
    )
  }
  const oldRule = css.indexOf(':root[data-swap="tabs"]::view-transition-old(hub-tab) {')
  assert.match(
    css.slice(oldRule, css.indexOf("}", oldRule) + 1),
    /m-tab-slide-out var\(--dur-short4\) linear both,\s*m-tab-fade-out var\(--dur-short3\) var\(--ease-standard\) both/,
    "the old tab body slides out linearly while fading out",
  )
  const newRule = css.indexOf(':root[data-swap="tabs"]::view-transition-new(hub-tab) {')
  assert.match(
    css.slice(newRule, css.indexOf("}", newRule) + 1),
    /m-tab-slide-in var\(--dur-short4\) linear var\(--dur-short2\) both,\s*m-tab-fade-in var\(--dur-short3\) var\(--ease-standard\) var\(--dur-short2\) both/,
    "the new tab body slides in from the other side after a short delay",
  )
  for (const key of ["m-tab-slide-out", "m-tab-slide-in", "m-tab-fade-out", "m-tab-fade-in"]) {
    assert.notEqual(css.indexOf(`@keyframes ${key}`), -1, `${key} keyframes exist`)
  }
  assert.ok(
    css.includes("translateX(calc(var(--swap-dir, 1) * -64px))") &&
      css.includes("translateX(calc(var(--swap-dir, 1) * 64px))"),
    "both tab snapshots travel 64px in the tabs' direction",
  )
  assert.match(
    css,
    /:root\[data-swap="tabs"\]::view-transition-group\(hub-tab\)\s*\{\s*clip-path:\s*inset\(-100vh 0 -100vh 0\);\s*\}/,
    "the sliding tab bodies stay clipped horizontally to the tab's own box",
  )
})

test("a bot swap fades its sidebar list and page through, out then in", () => {
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
  const rule = (selector: string, name: string) => {
    const at = css.indexOf(selector)
    assert.notEqual(at, -1, `the bot swap names ${name}`)
    return css.slice(at, css.indexOf("}", at) + 1)
  }
  for (const name of ["hub-page", "hub-side"]) {
    assert.match(
      rule(`:root[data-swap="bot"]::view-transition-old(${name})`, name),
      /animation:\s*m-page-top-out var\(--dur-short3\) var\(--ease-emphasized-accelerate\)/,
      `the old ${name} fades out first`,
    )
    assert.match(
      rule(`:root[data-swap="bot"]::view-transition-new(${name})`, name),
      /animation:\s*m-page-top-in var\(--dur-short3\) var\(--ease-emphasized-decelerate\)\s+var\(--dur-short3\)/,
      `the new ${name} fades in after it`,
    )
    assert.match(
      rule(`:root[data-swap="bot"]::view-transition-group(${name})`, name),
      /animation:\s*none/,
      `the ${name} group never moves or stretches`,
    )
  }
})

test("a forward or back page change slides an opaque new page over the old one", () => {
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
  const rule = (selector: string) => {
    const at = css.indexOf(selector)
    assert.notEqual(at, -1, `the page defaults name ${selector}`)
    return css.slice(at, css.indexOf("}", at) + 1)
  }
  assert.match(
    rule("::view-transition-old(hub-page)"),
    /animation:\s*m-page-out var\(--dur-short4\) var\(--ease-emphasized-accelerate\)/,
    "the old page slides out and fades on the accelerate curve",
  )
  const incoming = rule("::view-transition-new(hub-page)")
  assert.match(incoming, /background:\s*var\(--background\)/, "the new page is opaque as it slides in")
  assert.match(
    incoming,
    /animation:\s*m-page-in var\(--dur-medium2\) var\(--ease-emphasized-decelerate\)/,
    "the new page slides in on the decelerate curve without its own fade",
  )
  const keyframes = /@keyframes m-page-in\s*\{[\s\S]*?\n\}/.exec(css)?.[0] ?? ""
  assert.doesNotMatch(keyframes, /opacity/, "the incoming page does not fade in on its own")
})

test("reduced motion fades a closing scrim or Roster on the same element", () => {
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
  const blocks: string[] = []
  let at = 0
  while ((at = css.indexOf("@media (prefers-reduced-motion: reduce) {", at)) !== -1) {
    let depth = 0
    for (let i = css.indexOf("{", at); i < css.length; i += 1) {
      if (css[i] === "{") depth += 1
      else if (css[i] === "}" && --depth === 0) {
        blocks.push(css.slice(at, i + 1))
        at = i + 1
        break
      }
    }
  }
  const closing = blocks.find((block) => block.includes("[data-closing] .m-scrim"))
  assert.ok(closing, "there is a reduced-motion closing block")
  if (!closing) return
  assert.ok(closing.includes("[data-closing] .m-scrim"), "a closing scrim fades out on itself")
  assert.ok(closing.includes("[data-closing].m-roster"), "a closing Roster fades out on itself")
  assert.ok(closing.includes(".status-pill-away"), "the status pill snaps under reduced motion")
})

test("the coin morph flag is set before the snapshot and cleared when the transition ends", async () => {
  const doc = document as Document & { startViewTransition?: unknown }
  const ends: (() => void)[] = []
  const seen: (string | undefined)[] = []
  doc.startViewTransition = (update: () => void) => {
    seen.push(document.documentElement.dataset.morph)
    update()
    return { finished: new Promise<void>((resolve) => ends.push(resolve)) }
  }
  const root = document.documentElement
  try {
    morphCoin(() => undefined)
    assert.equal(seen[0], "coin", "the flag is on the root before the old snapshot")
    assert.equal(root.dataset.morph, "coin")
    assert.equal(root.dataset.morphDir, undefined, "the coin fly has no direction")
    morphFace(() => undefined)
    assert.equal(root.dataset.morph, "face", "a later face morph takes the flag")
    ends[0]()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(root.dataset.morph, "face", "the coin ending late leaves the face morph its flag")
    ends[1]()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(root.dataset.morph, undefined, "the last morph clears it")
  } finally {
    delete doc.startViewTransition
    delete root.dataset.morph
    delete root.dataset.morphDir
  }
})

test("the start coin flies into the thread header the page fades behind", () => {
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
  const naming = css.indexOf(':root[data-morph="coin"]:not(:has([data-thread-head])) [data-start-coin]')
  assert.notEqual(naming, -1, "the start's coin is named only while the page holds no thread header")
  const rule = css.slice(naming, css.indexOf("}", naming) + 1)
  assert.match(rule, /\[data-thread-coin\]\s*\{\s*view-transition-name:\s*bot-coin;/, "the header's coin shares the name")
  const group = css.indexOf(':root[data-morph="coin"]::view-transition-group(bot-coin)')
  assert.notEqual(group, -1, "the coin's group carries the fly")
  const groupRule = css.slice(group, css.indexOf("}", group) + 1)
  assert.match(groupRule, /animation-duration:\s*var\(--dur-long2\);/, "the coin travels on long2")
  assert.match(groupRule, /animation-timing-function:\s*var\(--ease-standard\);/, "on the standard curve")
  for (const part of ["old", "new"]) {
    const at = css.indexOf(`:root[data-morph="coin"]::view-transition-${part}(bot-coin)`)
    assert.notEqual(at, -1, `the ${part} coin snapshot exists`)
    const text = css.slice(at, css.indexOf("}", at) + 1)
    assert.match(text, /animation:\s*none;/, `the ${part} coin does not fade`)
  }
  const gone = css.indexOf(':root[data-morph="coin"]::view-transition-old(root)')
  assert.notEqual(gone, -1, "the old page fades out")
  assert.match(
    css.slice(gone, css.indexOf("}", gone) + 1),
    /m-fade-out\s+var\(--dur-short4\)\s+var\(--ease-emphasized-accelerate\)/,
    "the old page clears on short4",
  )
  const fresh = css.indexOf(':root[data-morph="coin"]::view-transition-new(root)')
  assert.notEqual(fresh, -1, "the new page fades in around the landed coin")
  assert.match(
    css.slice(fresh, css.indexOf("}", fresh) + 1),
    /m-fade-in\s+var\(--dur-medium2\)\s+var\(--ease-emphasized-decelerate\)\s+var\(--dur-short4\)/,
    "the header is created after the coin has started its flight and finishes as it lands",
  )
})

test("history pops pick the page transition the header Back button runs", () => {
  const back = (from: string, to: string) => popMotionFor(from, to, "back")
  const forward = (from: string, to: string) => popMotionFor(from, to, "forward")
  assert.deepEqual(back("/bot/p1/settings/appearance", "/bot/p1/settings"), {
    kind: "page",
    pattern: "settings",
    dir: -1,
  })
  assert.deepEqual(forward("/bot/p1/settings", "/bot/p1/settings/appearance"), {
    kind: "page",
    pattern: "settings",
    dir: 1,
  })
  assert.deepEqual(back("/bot/p1/settings", "/bot/p1/chat"), {
    kind: "page",
    pattern: "top",
    dir: 1,
  })
  assert.deepEqual(forward("/bot/p1/chat", "/bot/p1/settings"), {
    kind: "page",
    pattern: "top",
    dir: 1,
  })
  assert.deepEqual(back("/bot/p1/profile", "/bot/p1/chat"), { kind: "face", dir: "back" })
  assert.deepEqual(forward("/bot/p1/chat", "/bot/p1/profile"), {
    kind: "face",
    dir: "forward",
  })
  assert.deepEqual(back("/bot/p1/profile/upcoming", "/bot/p1/chat"), {
    kind: "face",
    dir: "back",
  })
  assert.deepEqual(back("/bot/p1/profile/advanced", "/bot/p1/profile"), {
    kind: "page",
    pattern: "back",
    dir: -1,
  })
  assert.deepEqual(back("/bot/p1/canvas/c1", "/bot/p1/canvas"), {
    kind: "page",
    pattern: "back",
    dir: -1,
  })
  assert.deepEqual(forward("/bot/p1/canvas", "/bot/p1/canvas/c1"), {
    kind: "page",
    pattern: "forward",
    dir: 1,
  })
  assert.deepEqual(back("/bot/p1/code/new", "/bot/p1/code"), { kind: "box" })
  assert.deepEqual(forward("/bot/p1/code", "/bot/p1/code/new"), { kind: "box" })
  assert.deepEqual(back("/bot/p1/threads/new", "/bot/p1/threads"), { kind: "box" })
  // Every place whose main screen's row opens a start page glides its box both ways.
  for (const place of ["research", "meetings", "shelf", "canvas", "routines"]) {
    assert.deepEqual(forward(`/bot/p1/${place}`, `/bot/p1/${place}/new`), { kind: "box" })
    assert.deepEqual(back(`/bot/p1/${place}/new`, `/bot/p1/${place}`), { kind: "box" })
  }
  assert.deepEqual(back("/bot/p1/code/new", "/bot/p1/chat"), {
    kind: "page",
    pattern: "back",
    dir: -1,
  })
  assert.deepEqual(back("/bot/p1/shelf?ask=a1", "/bot/p1/shelf"), {
    kind: "page",
    pattern: "back",
    dir: -1,
  })
  assert.equal(back("/bot/p1/shelf", "/bot/p1/shelf"), undefined, "an overlay pop stays still")
  assert.equal(back("/share", "/bot/p1/chat"), undefined, "a pop outside the hub has no pattern")
})

test("a page change waits for the screen it opens to draw, and no longer than the hold", async () => {
  const doc = document as Document & { startViewTransition?: unknown }
  let snapshot: Promise<unknown> | undefined
  doc.startViewTransition = (update: () => Promise<unknown>) => {
    snapshot = update()
    return { finished: snapshot.then(() => undefined) }
  }
  const root = document.documentElement
  try {
    let release: () => void = () => undefined
    let taken = false
    changePage(() => {
      release = holdPage()
    }, "forward")
    void snapshot!.then(() => (taken = true))
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.equal(taken, false, "the old page stays while the new one draws")
    release()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(taken, true, "the snapshot is taken as soon as it has drawn")

    // A change that lands on a later commit (a history pop, then a push) mounts its screen late: the
    // wait for it starts once it has landed, not beside it.
    let late: () => void = () => undefined
    taken = false
    changePage(
      () =>
        new Promise<void>((resolve) =>
          setTimeout(() => {
            late = holdPage()
            resolve()
          }, 5),
        ),
      "forward",
    )
    void snapshot!.then(() => (taken = true))
    await new Promise((resolve) => setTimeout(resolve, 30))
    assert.equal(taken, false, "a screen that lands late still holds the snapshot")
    late()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(taken, true, "and lets it go once it has drawn")

    const stuck = holdPage()
    const started = performance.now()
    await pageDrawn(40)
    assert.ok(performance.now() - started >= 35, "a screen that never draws is waited for")
    assert.ok(HOLD_MS <= 300, "the hold stays short enough that a tap never feels held")
    stuck()
    stuck()
    await pageDrawn()
  } finally {
    delete doc.startViewTransition
    delete root.dataset.page
    root.style.removeProperty("--page-dir")
  }
})

test("a chat from the sidebar fades in over the page with no frame showing neither", () => {
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
  const rule = (selector: string) => {
    const at = css.indexOf(selector)
    assert.notEqual(at, -1, `the fade names ${selector}`)
    return css.slice(at, css.indexOf("}", at) + 1)
  }
  const incoming = rule(':root[data-page="fade"]::view-transition-new(hub-page)')
  assert.match(incoming, /m-page-top-in var\(--dur-short3\)/, "the new chat fades in at once")
  assert.doesNotMatch(incoming, /decelerate\) var\(--dur/, "with no gap after the old one")
  const outgoing = rule(':root[data-page="fade"]::view-transition-old(hub-page)')
  assert.match(outgoing, /m-page-top-out var\(--dur-short3\)/, "the old chat goes as it comes")
  const panel = rule("::view-transition-new(hub-aside):only-child")
  assert.match(panel, /m-aside-in var\(--dur-medium2\) var\(--ease-emphasized-decelerate\)/)
  assert.match(css, /@keyframes m-aside-in\s*\{\s*from\s*\{\s*transform: translateX\(100%\)/)
})

test("a focus asked for mid page change waits for the change to end", async () => {
  const doc = document as Document & { startViewTransition?: unknown }
  const ends: (() => void)[] = []
  doc.startViewTransition = (update: () => void) => {
    update()
    return { finished: new Promise<void>((resolve) => ends.push(resolve)) }
  }
  const root = document.documentElement
  const focused: string[] = []
  try {
    afterPageMoves(() => focused.push("still"))
    assert.deepEqual(focused, ["still"], "with no change under way it runs at once")
    morphBox(() => {
      afterPageMoves(() => focused.push("landed"))
    })
    assert.equal(root.dataset.morph, "box", "the box morph flags the root before the snapshot")
    const cancelled = afterPageMoves(() => focused.push("cancelled"))
    cancelled()
    assert.deepEqual(focused, ["still"], "nothing runs while the box glides")
    ends[0]()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(root.dataset.morph, undefined)
    assert.deepEqual(focused, ["still", "landed"], "it runs once the change has ended")
  } finally {
    delete doc.startViewTransition
    delete root.dataset.morph
  }
})

test("the box glides between a list and its start while the rest fades behind it", () => {
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
  const rule = (selector: string) => {
    const at = css.indexOf(selector)
    assert.notEqual(at, -1, `${selector} exists`)
    return css.slice(at, css.indexOf("}", at) + 1)
  }
  assert.match(rule(':root[data-morph="box"] [data-slot="composer-box"]'), /view-transition-name:\s*hub-box;/)
  assert.match(
    rule(':root[data-morph="box"] [data-slot="composer-box"] [data-slot="composer-field"]'),
    /view-transition-name:\s*hub-box-words;/,
    "the words ride on their own so the controls never blink",
  )
  assert.match(
    rule(':root[data-morph="box"] .m-foot'),
    /view-transition-name:\s*none;/,
    "the header, page and foot fade with the root rather than snapping as their own snapshots",
  )
  assert.match(
    rule(':root[data-morph="box"]::view-transition-group(hub-box-words)'),
    /animation-duration:\s*var\(--dur-medium2\);\s*animation-timing-function:\s*var\(--ease-standard\);/,
  )
  assert.match(
    rule(':root[data-morph="box"]::view-transition-old(hub-box-words)'),
    /m-fade-out\s+var\(--dur-short2\)/,
    "the old words leave first",
  )
  assert.match(
    rule(':root[data-morph="box"]::view-transition-new(hub-box-words)'),
    /m-fade-in\s+var\(--dur-short4\)\s+var\(--ease-standard-decelerate\)\s+var\(--dur-short2\)/,
    "the new words come in after them",
  )
  assert.match(
    rule(':root[data-morph="box"]::view-transition-new(root)'),
    /m-fade-in\s+var\(--dur-short4\)\s+var\(--ease-emphasized-decelerate\)\s+var\(--dur-short2\)/,
    "the new page arrives as the old one goes",
  )
})

test("the work mark fades its ring only on a trade", () => {
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
  assert.ok(
    !/\.work-mark \[data-work-part="ring"\]\s*\{\s*animation:/.test(css),
    "a mark that mounts with its steps draws the ring without a fade",
  )
  assert.match(
    css,
    /\.work-mark\[data-work-trade="ring"\] \[data-work-part="ring"\]\s*\{\s*animation:\s*m-fade-in\s+var\(--dur-medium2\)\s+var\(--ease-standard\)/,
    "the trade fades the ring in",
  )
  assert.match(
    css,
    /\.work-mark\[data-work-trade="ring"\] \[data-work-part="ring"\]\s*\{\s*animation:\s*m-fade-in\s+var\(--dur-short2\)\s+var\(--ease-standard\)\s+both\s+!important;/,
    "reduced motion keeps the trade's shorter fade",
  )
})
