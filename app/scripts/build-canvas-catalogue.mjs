/**
 * Renders the artifacts a canvas's libraries are told by, from the app's one catalogue:
 * `scripts/canvas-guide.in.txt` → `plugin/canvas/prompt.txt` (its compact `{{libraries}}` block
 * composed from `canvas-catalogue.ts`), the full craft reference the guide points to
 * (`plugin/skills/canvas-craft/libraries.md`), and that catalogue → `plugin/canvas/libraries.json`,
 * the names the host refuses a write by. Run it with `pnpm build:canvas-catalogue`; a test fails
 * the gates on drift or an oversize guide.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath, pathToFileURL } from "node:url"

import { writePromptArtifact } from "./prompt-artifact.mjs"

import { CATALOGUE } from "../src/lib/canvas-catalogue.ts"

/**
 * The prose a hand writes, which no plugin ships: `plugin/canvas/prompt.txt` is what a plugin is
 * installed with, so the template stays in the repository and the render travels.
 */
export const TEMPLATE = fileURLToPath(new URL("./canvas-guide.in.txt", import.meta.url))

/** The section `plugin/canvas_guide.py` registers as a canvas's (`ARTIFACT`), read at import. */
export const ARTIFACT = fileURLToPath(new URL("../../plugin/canvas/prompt.txt", import.meta.url))

/**
 * The full catalogue the craft skill reads: each name, label and global/call, beside the data and
 * widget guides. The guide itself keeps only a compact generated line naming the slot.
 */
export const CRAFT_LIBRARIES = fileURLToPath(
  new URL("../../plugin/skills/canvas-craft/libraries.md", import.meta.url),
)

/**
 * The names a canvas write is refused by (ADR 0147), read at import by `plugin/canvases.py`: a page
 * asking for anything these do not carry is refused before it is stored.
 */
export const LIBRARIES = fileURLToPath(new URL("../../plugin/canvas/libraries.json", import.meta.url))

/**
 * The host's `DEFAULT_SYSTEM_PROMPT_SECTION_MAX_CHARS` in `hermes_cli/plugins_dispatch.py` (and
 * `LIMIT` in `plugin/canvas_guide.py`) is 4,000, and a section past it is dropped whole at render. The gate
 * is 20 under it on purpose: the guide is nearly full, and a render that merely fits the cap leaves
 * no room for the next name the catalogue grows (ADR 0147).
 */
export const MAX_CHARS = 3_980

/** The one place the template gives the block; the render refuses a template that moved it. */
const SLOT = "{{libraries}}"

/** Where the template's prose wraps, so a name added to the list stays a readable line. */
const WIDTH = 100

/** A list as prose says it: `a`, `a and b`, `a, b and c`. */
function listed(names) {
  return names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}

/**
 * The sentence wrapped on its spaces, with a `code span` held whole, as the template's prose is: a
 * `<script data-canvas-lib="NAME"></script>` broken over two lines reads as two, not as the tag.
 */
function wrapped(text) {
  const chunks = []
  let ticks = 0
  for (const word of text.split(" ")) {
    if (chunks.length === 0) chunks.push(word)
    // A word that starts inside a span is that span's, not a token of its own.
    else if (ticks % 2 === 1) chunks[chunks.length - 1] += ` ${word}`
    else chunks.push(word)
    ticks += (word.match(/`/g) ?? []).length
  }
  const lines = []
  let line = ""
  for (const chunk of chunks) {
    if (!line) line = chunk
    else if (line.length + 1 + chunk.length <= WIDTH) line += ` ${chunk}`
    else {
      lines.push(line)
      line = chunk
    }
  }
  lines.push(line)
  return lines.join("\n")
}

/**
 * Each catalogue entry as the craft reference sentence names it. The guide's compact library line
 * carries only the names, so the label, global/call and hint live in `librariesReference()` from
 * this same CATALOGUE.
 */
function libraryItems() {
  return CATALOGUE.map(
    (library) =>
      `\`${library.name}\` (${library.label}, \`${library.call ?? library.global}\`` +
      `${library.hint ? `; ${library.hint}` : ""})`,
  )
}

/**
 * The craft reference's full catalogue — heading and loading sentence, composed from the catalogue
 * rather than written beside it: the ask a page makes, then each name with what it is called and
 * what it hands the page. Adding a library is one catalogue entry and one run of this script
 * (ADR 0147).
 */
export function librariesReference() {
  const are = CATALOGUE.length === 1 ? "is" : "are"
  return (
    "# Libraries\n\n" +
    wrapped(
      `${listed(CATALOGUE.map((one) => one.label))} ${are} built in, no CDN: an empty ` +
        '`<script data-canvas-lib="NAME"></script>` becomes the library where it stands — ' +
        `${libraryItems().join(", ")}.`,
    ) +
    "\n"
  )
}

/**
 * The guide's compact libraries line: the loading slot and the catalogue's names, pointing at the
 * craft reference for each global. Composed from the catalogue so the guide cannot name a library
 * the app does not answer, without spending the guide's cap on the full sentence (ADR 0147).
 */
export function librariesBlock() {
  const names = CATALOGUE.map((one) => `\`${one.name}\``)
  return (
    "## Libraries\n\n" +
    wrapped(
      "Built in, no CDN: empty `<script data-canvas-lib=\"NAME\"></script>` loads " +
        `${listed(names)}; \`gots:canvas-craft\` \`libraries.md\` names each global.`,
    )
  )
}

/**
 * The file the host refuses by: each name the catalogue carries, with the global it answers with and
 * the bytes it costs. Small and plain, because a plugin reads it at import and a refusal is the only
 * thing it is asked for.
 */
export function librariesJson() {
  const carried = CATALOGUE.map((one) => [one.name, { global: one.global, bytes: one.bytes }])
  return `${JSON.stringify(Object.fromEntries(carried), null, 2)}\n`
}

/** The guide as the template and the catalogue say it: the prose whole, with the block filled in. */
export function render() {
  const parts = readFileSync(TEMPLATE, "utf8").split(SLOT)
  if (parts.length !== 2) {
    throw new Error(
      `canvas guide: ${SLOT} is in ${TEMPLATE} ${parts.length - 1} times, and the block is ` +
        `rendered into it exactly once — the slot moved, so the guide would ship without the ` +
        `section the catalogue writes.`,
    )
  }
  return parts[0] + librariesBlock() + parts[1]
}

function write() {
  const text = render()
  writePromptArtifact({ artifact: ARTIFACT, text, max: MAX_CHARS, label: "canvas guide" })
  writeFileSync(CRAFT_LIBRARIES, librariesReference(), "utf8")
  writeFileSync(LIBRARIES, librariesJson(), "utf8")
  console.log(
    `canvas libraries: wrote ${CRAFT_LIBRARIES} and ${LIBRARIES} — ${CATALOGUE.length} names: ` +
      `${CATALOGUE.map((one) => one.name).join(", ")}`,
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  write()
}
