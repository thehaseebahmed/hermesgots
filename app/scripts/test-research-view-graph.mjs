// The share page imports the delivered research views and their model to draw a mission for a
// stranger, so nothing they reach may read the device or call a host: a bug there could otherwise
// reach the app's stored bots and keys. The boundary is an allow-list, so a module or package the
// views newly reach fails here until someone decides it is safe to add.
import assert from "node:assert/strict"
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import test from "node:test"
import ts from "typescript"

import { parseSource, sourceFiles } from "./source-tree.mjs"

const APP = resolve(import.meta.dirname, "..")
const SRC = join(APP, "src")

/** What a delivered mission may reach: none of it reads the device or calls a host. */
const ALLOWED_MODULES = new Set([
  "components/banner.tsx",
  "components/chip.tsx",
  "components/popup.tsx",
  "components/research-view/common.tsx",
  "components/research-view/memo.tsx",
  "components/research-view/review.tsx",
  "components/research-view/verdict.tsx",
  "components/research-view/visit.tsx",
  "components/ui/alert.tsx",
  "components/ui/badge.tsx",
  "components/ui/button.tsx",
  "components/ui/card.tsx",
  "components/ui/hover-card.tsx",
  "components/ui/sheet.tsx",
  "components/ui/skeleton.tsx",
  "components/ui/spinner.tsx",
  "lib/format.ts",
  "lib/image.ts",
  "lib/json-envelope.ts",
  "lib/media.ts",
  "lib/popup-form.ts",
  "lib/relative.ts",
  "lib/research-model.ts",
  "lib/spawn.ts",
  "lib/tool-calls.ts",
  "lib/tool-preview.ts",
  "lib/tools.ts",
  "lib/utils.ts",
  "lib/words.ts",
])
/** What the share page adds around those views: its own modules, the envelope and the sealing. */
const SHARE_MODULES = new Set([
  "index.css",
  "lib/base64url.ts",
  "lib/layout.ts",
  "lib/share-crypto.ts",
  "lib/share-format.ts",
  "share/load.ts",
  "share/main.tsx",
  "share/share-page.tsx",
])
const SHARE_PACKAGES = new Set(["react-dom"])
const ALLOWED_PACKAGES = new Set([
  "@base-ui/react",
  "class-variance-authority",
  "clsx",
  "lucide-react",
  "react",
  "tailwind-merge",
])

function runtimeImports(source, name = "source.tsx") {
  const out = []
  const visit = (node) => {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause
      const names = clause?.namedBindings
      const onlyTypes =
        clause?.isTypeOnly ||
        (!clause?.name &&
          names &&
          ts.isNamedImports(names) &&
          names.elements.length > 0 &&
          names.elements.every((one) => one.isTypeOnly))
      if (!onlyTypes) out.push(node.moduleSpecifier.text)
    } else if (ts.isExportDeclaration(node) && !node.isTypeOnly && node.moduleSpecifier) {
      out.push(node.moduleSpecifier.text)
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression
      const loads =
        callee.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(callee) && callee.text === "require")
      if (loads) {
        const [argument] = node.arguments
        assert.ok(
          argument && ts.isStringLiteralLike(argument),
          `${name} loads a module this test can't name`,
        )
        out.push(argument.text)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(parseSource(source, name))
  return out
}

/** The file a specifier means, as `component-loader.mjs`'s `locate` reads it. */
function locate(from, spec) {
  const base = spec.startsWith("@/") ? join(SRC, spec.slice(2)) : resolve(dirname(from), spec)
  const found = [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find(
    (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
  )
  assert.ok(found, `${relative(APP, from)} imports ${spec}, which resolves to no file`)
  return found
}

const packageOf = (spec) =>
  spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]

function walk(entries) {
  const modules = new Map(entries.map((entry) => [entry, [entry]]))
  const packages = new Map()
  const queue = [...entries]
  while (queue.length) {
    const file = queue.shift()
    const chain = modules.get(file)
    for (const spec of runtimeImports(readFileSync(file, "utf8"), file)) {
      if (spec.startsWith("@/") || spec.startsWith(".")) {
        const target = locate(file, spec)
        if (modules.has(target)) continue
        modules.set(target, [...chain, target])
        // A stylesheet or an asset is a leaf: it names no module that runs.
        if (/\.tsx?$/.test(target)) queue.push(target)
      } else if (!packages.has(packageOf(spec))) {
        packages.set(packageOf(spec), [...chain, spec])
      }
    }
  }
  return { modules, packages }
}

const show = (chain) => chain.map((file) => relative(APP, file)).join(" → ")

const under = (dir) => sourceFiles(join(SRC, dir)).map((path) => join(SRC, dir, path))

test("a type-only import is no run-time edge, and every other load is", () => {
  assert.deepEqual(runtimeImports('import type { A } from "@/lib/db"\n'), [])
  assert.deepEqual(runtimeImports('import { type A, type B } from "@/lib/db"\n'), [])
  assert.deepEqual(runtimeImports('import { type A, b } from "@/lib/db"\n'), ["@/lib/db"])
  assert.deepEqual(runtimeImports('import "@/lib/db"\nimport { useState } from "react"\n'), [
    "@/lib/db",
    "react",
  ])
  assert.deepEqual(runtimeImports('export * from "@/lib/research-model"\n'), [
    "@/lib/research-model",
  ])
  assert.deepEqual(runtimeImports('const db = await import("@/lib/db")\n'), ["@/lib/db"])
  assert.deepEqual(runtimeImports('const x = require("dexie")\n'), ["dexie"])
  assert.throws(() => runtimeImports("const db = await import(where)\n"), /can't name/)
})

test("an import that resolves to no file fails rather than reading as no edge", () => {
  assert.throws(
    () => locate(join(SRC, "lib/research-model.ts"), "@/lib/no-such-module"),
    /resolves to no file/,
  )
})

test("the delivered research views reach only what the allow-list names", () => {
  const entries = [join(SRC, "lib/research-model.ts"), ...under("components/research-view")]
  assert.ok(entries.length >= 6, "the views and the model are where this test looks")
  assertAllowed(walk(entries))
})

function assertAllowed({ modules, packages }, extra = { modules: new Set(), packages: new Set() }) {
  for (const [file, chain] of modules) {
    const path = relative(SRC, file)
    assert.ok(
      ALLOWED_MODULES.has(path) || extra.modules.has(path),
      `reaches ${path}, which the allow-list doesn't name: ${show(chain)}`,
    )
  }
  for (const [name, chain] of packages)
    assert.ok(
      ALLOWED_PACKAGES.has(name) || extra.packages.has(name),
      `reaches the package ${name}, which the allow-list doesn't name: ${show(chain.slice(0, -1))}`,
    )
}

test("the share page reaches only the views' allow-list and its own modules", () => {
  const entries = under("share")
  assert.ok(
    entries.some((file) => file.endsWith("main.tsx")),
    "the share page's entry is where this test looks",
  )
  assertAllowed(walk(entries), { modules: SHARE_MODULES, packages: SHARE_PACKAGES })
})
