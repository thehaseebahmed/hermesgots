/**
 * The guard over confirmations: a body is a sentence of at most three lines.
 *
 * A confirmation is drawn at `max-w-xs`, so its body holds about forty characters a line
 * (`lib/dialog-copy.ts` is that budget). The rule is read off the sources as syntax: every
 * `AlertDialogDescription`'s children and every `ConfirmDestructive`'s `description` is collected,
 * and what it says is measured after whitespace is flattened.
 *
 * A body written as a name is resolved to the words that name holds, so a shared sentence is
 * measured rather than skipped — `CLOSE_WORDS + " …"` is its whole text, not the half after the
 * plus. Both branches of a conditional are candidates, and the longer one is the one measured.
 *
 * What it cannot see, and what review still has to catch: words that arrive at runtime. A body that
 * reads `{name}` or `{list}` is measured by the words written around that read, since the value is
 * a name rather than a sentence. A body that keeps its whole paragraph in a variable outside the
 * tree is measured nowhere, and one that draws its copy through a component of its own is not a
 * `ConfirmDestructive` at all.
 */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import test from "node:test"
import ts from "typescript"

import { CANVAS_READS, TRUST_WORDS, hostReadWords } from "../src/lib/canvas-bridge.ts"
import { MAX_DIALOG_CHARS, dialogLines } from "../src/lib/dialog-copy.ts"
import { parseSource, sourceFiles } from "./source-tree.mjs"

const SRC = resolve(import.meta.dirname, "../src")

/** The words as written, with entities read and the source's own line breaks taken out. */
const squash = (text) =>
  text
    .replace(
      /&(apos|quot|amp|lt|gt);/g,
      (_, name) => ({ apos: "'", quot: '"', amp: "&", lt: "<", gt: ">" })[name],
    )
    .replace(/\s+/g, " ")

/** A whole body, read flat: the spaces its pieces carry are the sentence's own, the edges are not. */
const flat = (text) => squash(text).trim()

/**
 * Every `export const NAME = "words"` in the app, so a body written as a name has its words read.
 * A name exported twice with different words stays unresolved: this guard does not guess.
 */
function constants(files, root) {
  const held = new Map()
  for (const path of files) {
    const source = parseSource(readFileSync(join(root, path), "utf8"), path)
    for (const statement of source.statements) {
      if (!ts.isVariableStatement(statement)) continue
      if (!statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword))
        continue
      for (const declared of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declared.name) || !declared.initializer) continue
        const init = declared.initializer
        const words =
          ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init)
            ? squash(init.text)
            : undefined
        if (words === undefined) continue
        const name = declared.name.text
        const before = held.get(name)
        held.set(name, before === undefined || before === words ? words : null)
      }
    }
  }
  return held
}

/** The words the tree's own names hold, once the walk has read them. */
let index = new Map()

/** The words a name holds, or `""` when it is a value this guard cannot read at build time. */
const held = (name) => index.get(name) ?? ""

/** Each way an expression can read, longest first. A conditional is two candidates, not a sum. */
function wordings(node) {
  if (!node) return [""]
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    return [squash(node.text)]
  if (ts.isTemplateExpression(node)) {
    const spans = node.templateSpans.map((span) => longest(wordings(span.expression)))
    return [
      node.head.text + node.templateSpans.map((span, at) => spans[at] + span.literal.text).join(""),
    ]
  }
  if (ts.isParenthesizedExpression(node)) return wordings(node.expression)
  if (ts.isJsxExpression(node)) return node.expression ? wordings(node.expression) : [""]
  if (ts.isIdentifier(node)) return [held(node.text)]
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    return wordings(node.left).flatMap((left) => wordings(node.right).map((right) => left + right))
  }
  if (ts.isConditionalExpression(node))
    return [...wordings(node.whenTrue), ...wordings(node.whenFalse)]
  if (ts.isJsxElement(node) || ts.isJsxFragment(node) || ts.isJsxSelfClosingElement(node)) {
    return [childrenWords(node.children ?? [])]
  }
  // A call, an element's property or anything else the app computes: no words of its own.
  return [""]
}

const longest = (wordings) =>
  wordings.reduce((so_far, words) => (words.length > so_far.length ? words : so_far), "")

/** One expression where it stands in a body: both sides of `&&` and `||` are said, not one. */
function childWords(node) {
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind
    if (
      operator === ts.SyntaxKind.AmpersandAmpersandToken ||
      operator === ts.SyntaxKind.BarBarToken
    ) {
      return `${childWords(node.left)} ${childWords(node.right)}`
    }
  }
  if (ts.isParenthesizedExpression(node)) return childWords(node.expression)
  if (ts.isJsxElement(node) || ts.isJsxFragment(node) || ts.isJsxSelfClosingElement(node)) {
    return childrenWords(node.children ?? [])
  }
  return longest(wordings(node))
}

/** What a description element says: its own text, and the text of the elements it nests. */
function childrenWords(children) {
  let words = ""
  for (const child of children) {
    if (ts.isJsxText(child)) words += ` ${child.text}`
    else if (ts.isJsxExpression(child) && child.expression)
      words += ` ${childWords(child.expression)}`
    else if (
      ts.isJsxElement(child) ||
      ts.isJsxSelfClosingElement(child) ||
      ts.isJsxFragment(child)
    ) {
      words += ` ${childrenWords(child.children ?? [])}`
    }
  }
  return words
}

/** Every confirmation body in one file, with the line it starts on. */
function bodies(tree) {
  const found = []
  const at = (node) => tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1
  const visit = (node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(tree)
      if (tag === "AlertDialogDescription") {
        const children = ts.isJsxElement(node.parent) ? node.parent.children : []
        found.push({ line: at(node), words: flat(childrenWords(children)) })
      }
      if (tag === "ConfirmDestructive") {
        for (const attribute of node.attributes.properties) {
          if (!ts.isJsxAttribute(attribute) || attribute.name.getText(tree) !== "description")
            continue
          const init = attribute.initializer
          found.push({ line: at(attribute), words: flat(longest(init ? wordings(init) : [""])) })
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return found
}

/** The bodies one file draws, from its source as written. */
function readBodies(path, source) {
  return bodies(parseSource(source, path)).map((body) => ({ ...body, file: path }))
}

const SOURCE = /\.tsx$/
const files = sourceFiles(SRC, "", SOURCE).filter((path) => !path.endsWith(".stories.tsx"))
// A body may be written as a name any file exports, so the index reads the `.ts` files too.
const EVERY_SOURCE = /\.(ts|tsx)$/

test("a body is measured whole, a name included, and one over three lines is caught", () => {
  index = new Map([
    ["SHARED", "Its run stops."],
    ["TRUST", "It reads your chats."],
  ])
  const planted = readBodies(
    "planted.tsx",
    `
const Ask = () => (
  <>
    <ConfirmDestructive description="Two lines is a sentence, and that is what a dialog draws." />
    <ConfirmDestructive description={SHARED + " Hermes keeps its copy."} />
    <ConfirmDestructive description={open ? "It leaves this device." : "It leaves the app."} />
    <ConfirmDestructive description="Every feature goes back to its usual order, and every row you hid shows again, and a pinned canvas stays pinned, and its place in the list is kept too." />
    <AlertDialog open onOpenChange={() => {}}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Trust it?</AlertDialogTitle>
          <AlertDialogDescription>Its page reads {TRUST} without asking.</AlertDialogDescription>
        </AlertDialogHeader>
      </AlertDialogContent>
    </AlertDialog>
  </>
)
`,
  )

  assert.deepEqual(
    planted.map((body) => body.words),
    [
      "Two lines is a sentence, and that is what a dialog draws.",
      "Its run stops. Hermes keeps its copy.",
      "It leaves this device.",
      "Every feature goes back to its usual order, and every row you hid shows again, and a pinned canvas stays pinned, and its place in the list is kept too.",
      "Its page reads It reads your chats. without asking.",
    ],
    "the whole body is read: the shared sentence, the longer branch, the nested words",
  )

  const over = planted.filter((body) => body.words.length > MAX_DIALOG_CHARS)
  assert.deepEqual(
    over.map((body) => body.line),
    [7],
    "only the paragraph is over the budget, and it is named by the line it starts on",
  )
  assert.equal(dialogLines(over[0].words), 4, "and it is a fourth line, not a second")
})

test("a body that reads a value at runtime is measured by the words around it", () => {
  index = new Map()
  const [body] = readBodies(
    "planted.tsx",
    `<ConfirmDestructive description={"Its sources and " + count + " claims go too."} />`,
  )
  assert.equal(
    body.words,
    "Its sources and claims go too.",
    "the value contributes nothing, and says so",
  )
})

test("the trust question names every read the page may then make", () => {
  assert.deepEqual(
    CANVAS_READS.map(hostReadWords).filter((words) => !TRUST_WORDS.includes(words)),
    [],
    "a read the bridge answers needs its words in the question that grants it",
  )
  assert.ok(
    TRUST_WORDS.length <= MAX_DIALOG_CHARS,
    `the question takes ${dialogLines(TRUST_WORDS)} lines, and a body is at most three`,
  )
})

test("every confirmation in the app says its body in three lines or fewer", () => {
  index = constants(sourceFiles(SRC, "", EVERY_SOURCE), SRC)
  const drawn = files.flatMap((path) => readBodies(path, readFileSync(join(SRC, path), "utf8")))
  assert.ok(
    drawn.length > 30,
    `the walk found ${drawn.length} confirmations, which is not the app's set`,
  )

  const over = drawn
    .filter((body) => body.words.length > MAX_DIALOG_CHARS)
    .map(
      (body) => `${body.file}:${body.line} takes ${dialogLines(body.words)} lines: ${body.words}`,
    )
  assert.deepEqual(over, [], "a confirmation's body is at most three lines of the dialog")
})
