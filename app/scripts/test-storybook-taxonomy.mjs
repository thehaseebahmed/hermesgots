/**
 * Storybook holds only the redesign. Every story file sits in `src/components/`, is named
 * `redesign-*.stories.tsx` and is titled under one of the redesign's four rungs, and
 * `.storybook/preview.tsx` sorts the sidebar into exactly that one section and its rungs. Storybook
 * reads the sort order out of the source with a parser of its own, so this test asks that parser, not
 * a copy of it. A story added anywhere else, or under another section, fails here.
 */
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"

import { getStorySortParameter } from "storybook/internal/csf-tools"

/** The redesign's ladder, in the order the sidebar draws it. */
const RUNGS = ["Foundation", "Atoms", "Molecules", "Screens"]

const SRC = fileURLToPath(new URL("../src/", import.meta.url))
const REDESIGN = join(SRC, "components")
const PREVIEW = fileURLToPath(new URL("../.storybook/preview.tsx", import.meta.url))

/** Every story file under `src/`. */
const files = readdirSync(SRC, { recursive: true })
  .filter((rel) => rel.endsWith(".stories.tsx"))
  .map((rel) => join(SRC, rel))

/** The title a story file gives its meta, before the stories it exports. */
function titleOf(path) {
  const text = readFileSync(path, "utf8")
  const meta = text.slice(text.indexOf("const meta"), text.indexOf("export default meta"))
  const found = /title:\s*"([^"]+)"/.exec(meta)
  assert.ok(found, `${path} declares no title in its meta`)
  return found[1]
}

test("every story file is a redesign story, beside the redesign's components", () => {
  assert.ok(files.length > 0, "no story files were found under src/")
  for (const path of files) {
    assert.equal(dirname(path), REDESIGN, `${path} is a story outside src/components/`)
    assert.match(basename(path), /^redesign-[a-z0-9-]+\.stories\.tsx$/, `${path} is not named redesign-*`)
  }
})

test("every story is titled under one of the redesign's rungs", () => {
  for (const path of files) {
    const [section, rung] = titleOf(path).split("/")
    assert.equal(section, "Redesign", `${basename(path)} is titled outside Redesign/`)
    assert.ok(RUNGS.includes(rung), `${basename(path)} sits on ${rung}, not one of ${RUNGS.join(", ")}`)
  }
})

test("the sidebar draws the redesign and its ladder, and nothing else", () => {
  const parameter = getStorySortParameter(readFileSync(PREVIEW, "utf8"))
  assert.ok(parameter, "preview.tsx declares no storySort parameter that Storybook can read")
  assert.deepEqual(parameter.order, ["Redesign", RUNGS])
})
