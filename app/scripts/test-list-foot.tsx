/**
 * The foot's search at the width where the field is the foot's own: a list narrowed by words keeps the
 * field that shows them, even when those words were typed into the bar at a wider width. A reader who
 * narrows the window must not be left with rows missing and no field to clear.
 *
 * The screen holds the words and the foot holds whether its field is up, so this draws the pair over a
 * real state, not a stub.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { useState } from "react"

import { ListFoot } from "@/components/list-foot"

import { click, find, findAll, missing, mount } from "./component-kit.tsx"

/** The foot, with its words held by the screen the way every list holds them. */
function Foot({ words = "" }: { words?: string }) {
  const [query, setQuery] = useState(words)
  return (
    <ListFoot
      searchable
      query={query}
      onQueryChange={setQuery}
      searchLabel="Search projects"
      onNew={() => {}}
      newLabel="New project"
    />
  )
}

test("a foot whose words narrow the list draws the field that holds them", async () => {
  await mount(<Foot words="web" />, async () => {
    const field = find("#chats-search") as HTMLInputElement | undefined
    assert.ok(field, "the field stands with the words, though no circle was pressed")
    assert.equal(field?.value, "web", "and it holds them")

    await click(find('[aria-label="Close search"]'))
    assert.ok(missing("#chats-search"), "closing puts the field away")
    assert.ok(find('[data-search-toggle]'), "and the circle is back in its place")
  })
})

/** The foot a screen that starts three things hands in: every pick it can offer, and what it answers. */
function Starting({ onPick }: { onPick: (pick: string) => void }) {
  return (
    <ListFoot
      searchable
      canMakeRoom
      query=""
      onQueryChange={() => {}}
      onNewChat={() => onPick("chat")}
      onNewRoom={() => onPick("room")}
      onNewProject={() => onPick("project")}
    />
  )
}

/**
 * A third pick is the foot's own business: the cluster draws it topmost, above New room above New chat,
 * and pressing it reports the press — the sheet is the screen's, not the bar's (ADR 0141, ADR 0248).
 */
test("a foot given a project's pick draws it above the others", async () => {
  const picked: string[] = []
  await mount(<Starting onPick={(pick) => picked.push(pick)} />, async () => {
    await click(find("[data-new-menu]"))
    assert.deepEqual(
      findAll("[data-picks] button[aria-label]").map((one) => one.getAttribute("aria-label")),
      ["New project", "New room", "New chat"],
      "New project at the top, New chat nearest the thumb",
    )

    await click(find('[data-picks] button[aria-label="New project"]'))
    assert.deepEqual(picked, ["project"], "the press is the screen's to answer")
    assert.ok(missing("[data-picks]:not([inert])"), "and the picks put away behind it")
  })
})
