/**
 * A canvas build's check report, read back off the turn that carries it. The host posts the report
 * on the build's own session as a user row (`plugin/builds.py`'s `_report_words`), and the plugin
 * cannot stamp what a row is — it posts a turn and Hermes writes the row — so the report is known by
 * its own words: it opens on `CHECK_OPENING` and ends on `CHECK_CLOSING`. Every heading here is the
 * host's, and `plugin/tests` holds each to the plugin's own.
 */
import { WIDGET_SIZES } from "./canvas-document.ts"
import type { CanvasCheckAnswer } from "./canvas-harness.ts"

export const CHECK_OPENING = "The canvas's draft was checked on the rendered page."
export const CHECK_TESTS = "Tests:"
export const CHECK_NO_TESTS = "No tests were filed, so the page was only drawn."
export const CHECK_CONSOLE = "The page's console:"
export const CHECK_SHOTS = "The screenshots are at:"
export const CHECK_CLOSING =
  "Fix what failed and write the page again, or reply with the change summary if nothing needs changing."

/** The shots' heading a host before plugin 0.126 wrote, still in the transcripts it kept. */
const LEGACY_SHOTS = "The four screenshots are at:"

export interface CheckShot {
  path: string
  /** `390 · light`, as the report names it. */
  label: string
}

export type CheckReport = CanvasCheckAnswer & { shots: CheckShot[] }

const PASSED = ": passed"
const FAILED = ": failed — "
const SHOT_PATTERNS: readonly { re: RegExp; label: (match: RegExpExecArray) => string }[] = [
  { re: /^- (\d+)px, ([a-z]+): (.+)$/, label: (m) => `${m[1]} · ${m[2]}` },
  {
    re: new RegExp(`^- widget (${WIDGET_SIZES.join("|")}), ([a-z]+): (.+)$`),
    label: (m) => `widget ${m[1]} · ${m[2]}`,
  },
]

/** The report a request's words are, or nothing for a message anyone else wrote. */
export function checkReportOf(text: string): CheckReport | undefined {
  const lines = text.split("\n").map((line) => line.trimEnd())
  if (lines[0] !== CHECK_OPENING) return undefined
  if (lines.findLast((line) => line !== "") !== CHECK_CLOSING) return undefined
  if (!lines.includes(CHECK_TESTS) && !lines.includes(CHECK_NO_TESTS)) return undefined
  const report: CheckReport = { tests: [], console: [], shots: [] }
  let section: "tests" | "console" | "shots" | undefined
  for (const line of lines.slice(1)) {
    if (!line) continue
    if (line === CHECK_TESTS) section = "tests"
    else if (line === CHECK_CONSOLE) section = "console"
    else if (line === CHECK_SHOTS || line === LEGACY_SHOTS) section = "shots"
    else if (!line.startsWith("- ")) section = undefined
    else if (section === "tests") readTest(line.slice(2), report)
    else if (section === "console") report.console.push(line.slice(2))
    else if (section === "shots") {
      for (const pattern of SHOT_PATTERNS) {
        const match = pattern.re.exec(line)
        if (match?.[3]) {
          report.shots.push({ path: match[3], label: pattern.label(match) })
          break
        }
      }
    }
  }
  return report
}

function readTest(item: string, report: CheckReport) {
  if (item.endsWith(PASSED)) {
    report.tests.push({ name: item.slice(0, -PASSED.length), ok: true, error: null })
    return
  }
  const cut = item.lastIndexOf(FAILED)
  if (cut >= 0)
    report.tests.push({
      name: item.slice(0, cut),
      ok: false,
      error: item.slice(cut + FAILED.length),
    })
}

function tally(passed: number, total: number) {
  if (!total) return "No tests filed"
  if (passed < total) return `${passed} of ${total} checks passed`
  if (total === 1) return "The check passed"
  return `All ${total} checks passed`
}

/** A console entry the page logged as an error, rather than a warning. */
export const isConsoleError = (entry: string) => entry.startsWith("error:")

/**
 * What a check came to. `failed` is the publisher's own rule — a test that failed — so the card and
 * the version's check flag (`canvas_checks.CheckReport.passing`) can never disagree; a console error
 * is said beside it and counted, but is information rather than a failure.
 */
export function checkVerdict(report: CheckReport): {
  words: string
  failed: boolean
  errors: number
} {
  const passed = report.tests.filter((one) => one.ok).length
  const total = report.tests.length
  const errors = report.console.filter(isConsoleError).length
  const logged = errors ? ` · ${errors} console ${errors === 1 ? "error" : "errors"}` : ""
  return { words: tally(passed, total) + logged, failed: passed < total, errors }
}
