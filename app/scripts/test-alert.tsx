/**
 * The alert's icon, over the text it sits beside: the icon centres itself on the rows the words take
 * rather than lining up with their first line, with no rule nudging it — a nudge tuned for one line
 * is wrong for four. The contract is the rules the primitive carries, and it is the same whatever the
 * text's length, which is a thing a DOM without layout cannot see: a browser reads the centres on the
 * profile's banner (`scripts/e2e/bot-settings.mjs`, where a lone description is one row), and the
 * rules below are what the primitive promises a text of several rows (ADR 0019).
 */
import assert from "node:assert/strict"
import test from "node:test"
import { TriangleAlertIcon } from "lucide-react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { find, findAll, mount } from "./component-kit.tsx"

/** A notice long enough to wrap in a phone's column, which is the several-row text the rules are about. */
const WRAPPED = "Nothing is sent until you press Send, and the device keeps the draft until then."

/** The alert's rule for its icon, as the primitive writes it on its own root: cva's `*:[svg]:…`. */
const rule = (utility: string) => `*:[svg]:${utility}`

/** The same rule asked only where a title stands over the words: cva's `has-data-…:*:[svg]:…`. */
const titled = (utility: string) => `has-data-[slot=alert-title]:${rule(utility)}`

const rules = () => (find('[data-slot="alert"]')?.getAttribute("class") ?? "").split(/\s+/)

test("an alert centres its icon on the text beside it", async () => {
  await mount(
    <Alert>
      <TriangleAlertIcon aria-hidden />
      <AlertDescription>{WRAPPED}</AlertDescription>
    </Alert>,
    async () => {
      assert.ok(find('[data-slot="alert"]'), "the alert is drawn")
      assert.equal(
        findAll('[data-slot="alert"] > svg').length,
        1,
        "the alert draws its icon once, beside the text",
      )
      assert.ok(find('[data-slot="alert-description"]'), "the alert draws the description")
      assert.ok(
        rules().includes(titled("row-span-2")),
        "the icon spans a title and the words under it",
      )
      assert.ok(
        !rules().includes(rule("row-span-2")),
        "and takes no second row where no title stands, where an empty row and its gap would leave it low",
      )
      assert.ok(
        rules().includes(rule("self-center")),
        "the icon centres itself in the rows it spans",
      )
      assert.ok(
        !rules().some((one) => one.includes("translate-y-")),
        "no rule nudges the icon off that centre",
      )
    },
  )
})
