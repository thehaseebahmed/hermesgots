/**
 * The canvas's guide and the host's `libraries.json` against the catalogue they are rendered from: a
 * bot is told what the build wrote, and a guide or a refusal list only one half of the repository
 * knows is a page drawing a hole, or a write refused for a library the app carries. ADR 0147 makes
 * the generator the one writer, so a drift is a failed gate rather than a bot reading stale words.
 */
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import test from "node:test"

import { CATALOGUE } from "../src/lib/canvas-catalogue.ts"
import {
  ARTIFACT,
  CRAFT_LIBRARIES,
  LIBRARIES,
  MAX_CHARS,
  librariesBlock,
  librariesReference,
  render,
} from "./build-canvas-catalogue.mjs"

const checkedIn = readFileSync(ARTIFACT, "utf8")
const rendered = render()

/** The names the host refuses by, as an installed plugin reads them at import. */
const carried = JSON.parse(readFileSync(LIBRARIES, "utf8"))

/** `DEFAULT_SYSTEM_PROMPT_SECTION_MAX_CHARS` in Hermes; a build may tighten its gate, never loosen it. */
const HOST_CAP = 4_000

test("the script owns the checked-in guide: it is its own render, byte for byte", () => {
  assert.equal(
    checkedIn,
    rendered,
    "plugin/canvas/prompt.txt and canvas-guide.in.txt disagree: run `pnpm build:canvas-catalogue`",
  )
})

test("the script owns the craft skill's library reference: it is its own render, byte for byte", () => {
  assert.ok(existsSync(CRAFT_LIBRARIES), "plugin/skills/canvas-craft/libraries.md exists")
  assert.equal(
    readFileSync(CRAFT_LIBRARIES, "utf8"),
    librariesReference(),
    "plugin/skills/canvas-craft/libraries.md is stale: run `pnpm build:canvas-catalogue`",
  )
})

test("it fits the host's section limit instead of being dropped whole", () => {
  // Hermes's DEFAULT_SYSTEM_PROMPT_SECTION_MAX_CHARS: an oversize section is skipped, not cut, and
  // `canvas_ready()` answers false, so an over-cap guide is a Canvas screen the app hides.
  assert.ok(MAX_CHARS <= HOST_CAP, `the gate is ${MAX_CHARS}, looser than the host's ${HOST_CAP}`)
  assert.ok(
    rendered.length <= MAX_CHARS,
    `${rendered.length} characters, over the gate's ${MAX_CHARS}`,
  )
})

test("the guide states the cap the host really enforces", () => {
  // A same-length edit can move this sentence and no pin or gate notices: the host refuses a page
  // over 256 KB (`MAX_BYTES` in plugin/canvases.py) and a bot told otherwise writes one it loses.
  assert.match(
    rendered,
    /under 256 KB/i,
    "the guide names the 256 KB document cap plugin/canvases.py enforces",
  )
})

test("the guide names the craft skill its method leans on", () => {
  // The guide's floor and method are all a session is told outright; how a page is built — its
  // document, tokens, classes, measures and the sandbox's refusals — rides in the bundled skill,
  // which a session only finds by the name the guide gives it (G2, G3).
  assert.match(rendered, /gots:canvas-craft/, "the guide names gots:canvas-craft")
  const skill = new URL("../../plugin/skills/canvas-craft/SKILL.md", import.meta.url)
  assert.ok(existsSync(skill), "plugin/skills/canvas-craft/SKILL.md exists")
  assert.match(readFileSync(skill, "utf8"), /^name: canvas-craft$/m, "the folder is its name")
})

test("the guide keeps the length it shipped with", () => {
  // The number is the guide's own. If it moves, a canvas session is told different words — a
  // legitimate edit updates this pin on purpose, the way a version's tests hold their literal.
  assert.equal(
    rendered.length,
    2_940,
    "the canvas's guide is 2,940 characters and stays that way",
  )
})

test("the catalogue, the sources it writes and the guide it renders are one list", () => {
  // One catalogue drives all three artifacts, so neither the guide nor the craft reference can
  // carry a name the app does not answer: the guide keeps the compact block, the craft reference
  // carries the full sentence, and the host's refusal names every entry.
  assert.ok(
    rendered.includes(librariesBlock()),
    "the guide carries the compact block the catalogue renders, not a hand-typed copy of it",
  )
  assert.equal(
    (rendered.match(/^## Libraries$/gm) ?? []).length,
    1,
    "the block lands once, where the slot was",
  )
  const guideBlock = librariesBlock().replace(/\s+/g, " ")
  assert.ok(
    guideBlock.includes('empty `<script data-canvas-lib="NAME"></script>`'),
    "the guide's compact block carries the closed, empty loading slot",
  )
  for (const library of CATALOGUE) {
    assert.ok(
      guideBlock.includes(`\`${library.name}\``),
      `the guide's library line names ${library.name}`,
    )
  }
  // The full loading sentence and each global live once, in the craft reference the guide points
  // at: wrapped prose, so an entry's words may be split by a line and are compared one space.
  const reference = librariesReference()
  assert.equal(reference, readFileSync(CRAFT_LIBRARIES, "utf8"))
  assert.ok(
    reference.replace(/\s+/g, " ").includes('`<script data-canvas-lib="NAME"></script>`'),
    "the craft reference carries the loading slot",
  )
  const full = reference.replace(/\s+/g, " ")
  for (const library of CATALOGUE) {
    assert.ok(
      full.includes(
        `\`${library.name}\` (${library.label}, \`${library.call ?? library.global}\`` +
          `${library.hint ? `; ${library.hint}` : ""})`,
      ),
      `the craft reference names ${library.name} as ${library.label}`,
    )
  }
  assert.ok(
    !guideBlock.includes(`(${CATALOGUE[0].label},`),
    "the guide's block is the compact line, not the full catalogue sentence",
  )
  // And the file the host refuses by is the same list, with what each name answers with and costs:
  // a name the app answers but the host refuses is a bot told to ask for what it cannot write.
  assert.deepEqual(
    Object.keys(carried),
    CATALOGUE.map((one) => one.name),
    "libraries.json names the catalogue's libraries, in its order",
  )
  assert.deepEqual(
    carried,
    Object.fromEntries(CATALOGUE.map((one) => [one.name, { global: one.global, bytes: one.bytes }])),
    "and each one carries its global and its measured size",
  )
})

test("the guide tells a question about the page from a change to it", () => {
  // The guide is the only place a build is told what a request is, and its method opens with
  // `canvas_plan` unconditionally: a build asked "what does the total do?" files a plan that waits,
  // so the reader's answer is a Plan card they have to Approve to get an answer. A question is
  // answered in words, with nothing planned and nothing written.
  assert.match(
    rendered,
    /A\s+question about the page is answered, not built/,
    "the guide says a question is answered rather than built",
  )
})
