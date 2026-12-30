//   node --test '.github/scripts/**/*.test.mjs'      (from the repository root)
import { readdirSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"

const WORKFLOW_DIRECTORY = fileURLToPath(new URL("../workflows/", import.meta.url))

/** Every workflow file — each `*.yml` and `*.yaml` in it, sorted so a failure names them in one order. */
export function workflowFiles(directory = WORKFLOW_DIRECTORY) {
  return readdirSync(directory)
    .filter((name) => /\.ya?ml$/.test(name))
    .sort()
    .map((name) => join(directory, name))
}

/**
 * A file's text with its whole-line comments taken out — a line that starts with `#` — so what the
 * tests below read is what a runner would. A trailing ` #` is left in place, since inside a `run: |`
 * block it can be part of a quoted string; the cost is that a trailing comment mentioning the token is
 * flagged, and a false positive is the safe direction for a guard that otherwise fails open.
 */
export function codeOf(text) {
  return text.replace(/^\s*#.*$/gm, "")
}

export function workflows(directory = WORKFLOW_DIRECTORY) {
  return workflowFiles(directory).map((path) => ({
    name: basename(path),
    code: codeOf(readFileSync(path, "utf8")),
  }))
}

const DEPLOY = /(?<=^|[\s;&|(/])netlify(?:-cli)?(?:@\S+)?(?:\/\S+)*\s+deploy\b/g

/** `command` without its trailing shell comment: a `#` that opens a word and sits outside quotes. */
function withoutComment(command) {
  let quote = null
  for (let at = 0; at < command.length; at++) {
    const char = command[at]
    if (quote) {
      if (char === quote) quote = null
    } else if (char === '"' || char === "'") quote = char
    else if (char === "#" && (at === 0 || /\s/.test(command[at - 1]))) return command.slice(0, at)
  }
  return command
}

/**
 * Every Netlify deploy in a workflow's text, one string per invocation, beginning at the CLI's own
 * name. Its `\` line continuations are joined, so a flag written on a later line stays with the
 * command it belongs to, and its trailing comment is cut, so a comment that mentions a flag is not
 * the flag. The launcher is not part of the match — `npx`, `pnpm dlx`, a bare `netlify` and a path
 * into `node_modules` all run the same CLI — and a match starts where a command starts, so a deploy
 * another command only names in its text is nobody's deploy. A deploy this missed is a rebuild
 * nothing checks, where a false positive costs a reader one look. Read out of `codeOf` too, so a
 * deploy someone commented out is nobody's deploy.
 */
export function deployCommands(text) {
  const joined = codeOf(text).replace(/\\\r?\n\s*/g, " ")
  return joined.split("\n").flatMap((line) => {
    const starts = [...line.matchAll(DEPLOY)].map((match) => match.index)
    return starts.map((start, index) =>
      withoutComment(line.slice(start, starts[index + 1] ?? line.length)).trim(),
    )
  })
}

/** Every Netlify deploy in the workflow files, each labelled with the file that writes it. */
export function deploysIn() {
  return workflows().flatMap(({ name, code }) =>
    deployCommands(code).map((command) => ({ name, command })),
  )
}

/** The lines that set `ANDROID_VERSION_CODE`: only `.github/scripts/build-code.mjs` may. */
export function strayCodeLines(text) {
  return codeOf(text)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /ANDROID_VERSION_CODE\s*[=:]/.test(line))
}

export function strayCodeIn(directory = WORKFLOW_DIRECTORY) {
  return workflowFiles(directory).flatMap((path) =>
    strayCodeLines(readFileSync(path, "utf8")).map((line) => `${basename(path)}: ${line}`),
  )
}
