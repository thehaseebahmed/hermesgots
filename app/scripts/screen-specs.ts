/**
 * Reads the screen specs in `docs/specs/`. Each file lists its screen's moments under `## Moments`,
 * one line a frame and its note on the line under it:
 *
 *     - **At rest** · `rest` · New in the app · 3 bots
 *       Three floating buttons and no words.
 *
 * The bold words are the story's name, the code is the screen's `start`, then the tag, the bots it
 * draws and the device the frame was drawn on (no device is a phone). A moment drawn on several
 * devices has a line for each, and the first line's name is the story's. A line in that section that
 * does not read this way throws, so a spec cannot drift into a shape the tests skip.
 */
import { readdirSync, readFileSync } from "node:fs"

import { FACT_LABEL, type Fact } from "@/components/facts"
import type { Device } from "@/components/responsive"

export interface Frame {
  start: string
  label: string
  fact: Fact
  bots?: number
  device: Device
  note: string
}

/** One moment, as its story draws it: every frame of it, device by device. */
export interface Moment {
  start: string
  /** The first frame's name, which is the story's name in the sidebar. */
  label: string
  fact: Fact
  bots?: number
  drawn: Frame[]
}

export interface ScreenSpec {
  /** The file's name without `.md`, which names the screen. */
  name: string
  title: string
  frames: Frame[]
  moments: Moment[]
}

const SPECS = new URL("../docs/specs/", import.meta.url)

const FACTS = new Map(Object.entries(FACT_LABEL).map(([fact, label]) => [label, fact as Fact]))

const LINE =
  /^- \*\*(.+)\*\* · `([a-z0-9-]+)` · ([A-Za-z ]+?)(?: · (\d+) bots)?(?: · (phone|tablet|desktop))?$/

/** One spec's frames and moments, from its text. */
export function parseSpec(name: string, text: string): ScreenSpec {
  const lines = text.split("\n")
  const title = lines.find((l) => l.startsWith("# "))?.slice(2)
  if (!title) throw new Error(`${name}.md has no title`)
  const from = lines.indexOf("## Moments")
  if (from < 0) throw new Error(`${name}.md has no Moments section`)
  const to = lines.findIndex((l, i) => i > from && l.startsWith("## "))
  const section = lines.slice(from + 1, to < 0 ? undefined : to)
  const frames: Frame[] = []
  section.forEach((line, i) => {
    if (!line.startsWith("- ")) return
    const found = LINE.exec(line)
    if (!found) throw new Error(`${name}.md: a moment line does not read as one: ${line}`)
    const [, label, start, tag, bots, device] = found
    const fact = FACTS.get(tag)
    if (!fact) throw new Error(`${name}.md: “${tag}” is not a tag (${[...FACTS.keys()].join(", ")})`)
    const note = section[i + 1]
    if (!note?.startsWith("  ") || !note.trim())
      throw new Error(`${name}.md: ${label} has no note on the line under it`)
    frames.push({
      start,
      label,
      fact,
      bots: bots === undefined ? undefined : Number(bots),
      device: (device as Device | undefined) ?? "phone",
      note: note.trim(),
    })
  })
  const moments = new Map<string, Moment>()
  for (const f of frames) {
    const seen = moments.get(f.start)
    if (!seen) {
      moments.set(f.start, { start: f.start, label: f.label, fact: f.fact, bots: f.bots, drawn: [f] })
      continue
    }
    if (seen.fact !== f.fact || seen.bots !== f.bots)
      throw new Error(`${name}.md: the frames of ${f.start} disagree on their tag or bots`)
    seen.drawn.push(f)
  }
  return { name, title, frames, moments: [...moments.values()] }
}

/** Every screen spec in `docs/specs/`, by its file's name. */
export function screenSpecs(): Map<string, ScreenSpec> {
  const specs = new Map<string, ScreenSpec>()
  for (const file of readdirSync(SPECS)) {
    if (!file.endsWith(".md") || file === "README.md") continue
    const name = file.slice(0, -3)
    specs.set(name, parseSpec(name, readFileSync(new URL(file, SPECS), "utf8")))
  }
  return specs
}
