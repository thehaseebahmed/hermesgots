/** Which tabs a host can fill, what a marketplace address names, and how a typed command is split. */
import assert from "node:assert/strict"
import test from "node:test"

import { commandWords } from "../src/components/market-item.ts"
import { marketAt, marketTabs } from "../src/lib/market-features.ts"

test("a host shows a tab only for a kind it can add", () => {
  const has = (...features) => marketTabs((feature) => features.includes(feature))
  assert.deepEqual(has("market"), ["discover"])
  assert.deepEqual(has("market", "market_mcp", "market_skills"), ["discover", "skills", "mcp"])
})

test("an address names one page, and one that lacks what its page needs names none", () => {
  assert.deepEqual(marketAt(undefined, "?tab=mcp"), { on: "home", tab: "mcp" })
  assert.deepEqual(marketAt(undefined, "?tab=nonsense"), { on: "home", tab: "discover" })
  assert.deepEqual(marketAt("item", "?id=skill%3Aa%2Fb%2Fc"), { on: "item", id: "skill:a/b/c" })
  assert.deepEqual(marketAt("shelf", "?tab=skills&shelf=creative"), {
    on: "shelf",
    tab: "skills",
    shelf: "creative",
  })
  assert.deepEqual(marketAt("added", ""), { on: "yours" })
  assert.deepEqual(marketAt("added", "?tab=skills&bot=p1"), {
    on: "yours",
    tab: "skills",
    bot: "p1",
  })
  assert.deepEqual(marketAt("added", "?tab=nonsense&bot="), { on: "yours" })
  assert.deepEqual(marketAt("downloads", ""), { on: "downloads" })
  for (const [under, search] of [
    ["item", ""],
    ["shelf", "?tab=skills"],
    ["else", ""],
  ])
    assert.equal(marketAt(under, search), undefined, under)
})

test("a command keeps a quoted part as one word", () => {
  assert.deepEqual(commandWords(`npx -y  server "/my notes" 'a b'`), [
    "npx",
    "-y",
    "server",
    "/my notes",
    "a b",
  ])
})
