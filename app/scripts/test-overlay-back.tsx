/**
 * The overlay stack's history entries: two layers that leave in one commit — a selection and the
 * question asked over it — step off both their entries, whichever cleans up first.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { leaveOverlays, registerOverlay } from "@/lib/overlay-back"

const token = () => (window.history.state as { gotsOverlay?: string } | null)?.gotsOverlay
const popped = () =>
  new Promise<void>((resolve) =>
    window.addEventListener("popstate", () => resolve(), { once: true }),
  )

for (const order of ["question first", "selection first"] as const) {
  test(`a selection and its question leaving together step off both entries (${order})`, async () => {
    window.history.replaceState({ page: true }, "")
    const selection = registerOverlay(() => undefined)
    const question = registerOverlay(() => undefined)
    assert.ok(token(), "each layer takes an entry")
    const back = popped()
    if (order === "question first") {
      question.detach()
      selection.detach()
    } else {
      selection.detach()
      question.detach()
    }
    await back
    assert.equal(token(), undefined, "back on the page's own entry")
    assert.equal((window.history.state as { page?: boolean }).page, true)
  })
}

test("a navigation leaves a spent entry under the layer it closes", async () => {
  window.history.replaceState({ page: true }, "")
  const selection = registerOverlay(() => undefined)
  const sheet = registerOverlay(() => undefined)
  selection.detach()
  await leaveOverlays()
  assert.equal(token(), undefined, "the spent selection entry went with the sheet's")
  sheet.detach()
})

test("a navigation takes a spent entry between two open layers too", async () => {
  window.history.replaceState({ page: true }, "")
  const bottom = registerOverlay(() => undefined)
  const middle = registerOverlay(() => undefined)
  const top = registerOverlay(() => undefined)
  middle.detach()
  await leaveOverlays()
  assert.equal(token(), undefined, "back on the page's own entry")
  top.detach()
  bottom.detach()
})
