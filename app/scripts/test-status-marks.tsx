/**
 * The status dot stays on the bot profile beside the host line, and no longer sits over the coin on
 * the sidebar card or a Roster row. The coin's own boundary already carries its state.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { BOTS, faceState } from "@/components/bots"
import { FaceButton } from "@/components/face-button"
import { ProfileTop } from "@/components/profile-parts"
import { RosterRow } from "@/components/roster"
import { BotCard, Rail } from "@/components/sidebar"
import { mount } from "./component-kit"

const hermes = BOTS[0]

/** The inline-sized dots a StatusDot draws; CountBadge has no inline width. */
const dots = (root: ParentNode) =>
  [...root.querySelectorAll("span.rounded-full")].filter(
    (span) => (span as HTMLElement).style.width !== "",
  )

test("the sidebar card keeps its written status and drops the coin dot", async () => {
  await mount(<BotCard bot={{ ...hermes, presence: "idle" }} />, async () => {
    const button = document.querySelector("button")
    assert.ok(button, "the bot card is on screen")
    assert.equal(dots(button).length, 0, "no status dot on the coin")
    assert.match(button.textContent ?? "", /Home server · online/)
  })
})

test("a Roster row keeps its written status and drops the coin dot", async () => {
  await mount(<RosterRow bot={{ ...hermes, presence: "idle" }} withHost />, async () => {
    const button = document.querySelector("button")
    assert.ok(button, "the Roster row is on screen")
    assert.equal(dots(button).length, 0, "no status dot on the coin")
    assert.match(button.textContent ?? "", /Online · Home server/)
  })
})

test("the bot profile keeps the dot beside the host and drops the written status", async () => {
  await mount(<ProfileTop bot={{ ...hermes, presence: "idle" }} />, async () => {
    const line = document.querySelector("p")
    assert.ok(line, "the host line is on screen")
    assert.equal(line.textContent?.trim(), "Home server")
    const found = dots(line)
    assert.equal(found.length, 1, "the presence dot remains")
    assert.ok(found[0].classList.contains("bg-success"), "green while online")
  })
})

test("the offline profile host line keeps its grey dot and no written status", async () => {
  await mount(<ProfileTop bot={{ ...hermes, presence: "offline" }} />, async () => {
    const line = document.querySelector("p")
    assert.ok(line, "the host line is on screen")
    assert.equal(line.textContent?.trim(), "Home server")
    const found = dots(line)
    assert.equal(found.length, 1, "the presence dot remains")
    assert.ok(found[0].classList.contains("bg-muted-foreground"), "grey while offline")
  })
})

test("a failed last run wears a red ring like waiting wears a blue one", async () => {
  assert.equal(faceState({ ...hermes, presence: "stuck" }), "failed")
  await mount(<FaceButton bot={{ ...hermes, presence: "stuck" }} others={0} />, async () => {
    const coin = document.querySelector("svg.bc")
    assert.ok(coin?.classList.contains("bc-failed"), "the coin wears the failed state")
    assert.equal(
      coin?.querySelector("circle.bc-ring"),
      null,
      "the ring is no longer inside the coin",
    )
    const cue = document.querySelector('[data-face-cue="failed"]')
    assert.ok(cue, "a ring sits on the outer ring")
    const ring = cue?.querySelector("circle")
    assert.equal(ring?.getAttribute("stroke"), "var(--destructive)")
    assert.ok(cue?.querySelector(".face-ring-pulse"), "the red ring pulses on the outer ring")
    assert.equal(coin?.querySelector('circle[fill="var(--destructive)"]'), null, "no corner dot")
  })
  await mount(<FaceButton bot={{ ...hermes, presence: "waiting" }} others={0} />, async () => {
    const coin = document.querySelector("svg.bc")
    assert.equal(coin?.querySelector("circle.bc-ring"), null, "no inner ring while it waits")
    const ring = document.querySelector('[data-face-cue="waiting"] circle')
    assert.ok(ring, "waiting keeps its ring on the outer ring")
    assert.equal(ring.getAttribute("stroke"), "var(--info)")
  })
})

// ADR 0305: the header's face carries the hub's own bot's state, so the sidebar doesn't repeat it.
test("the sidebar card and the rail's face move with the bot but wear no ring or arc", async () => {
  for (const presence of ["busy", "waiting", "stuck"] as const) {
    const bot = { ...hermes, presence }
    for (const sidebar of [<BotCard key="card" bot={bot} />, <Rail key="rail" bot={bot} />]) {
      await mount(sidebar, async () => {
        const coin = document.querySelector("svg.bc")
        assert.ok(
          coin?.classList.contains(
            `bc-${presence === "stuck" ? "failed" : presence === "busy" ? "working" : "needs"}`,
          ),
          `the coin still wears ${presence}`,
        )
        assert.equal(
          coin?.querySelector(".bc-arc, .bc-ring"),
          null,
          `no ring or arc while ${presence}`,
        )
      })
    }
  }
})

test("Roster still rings another bot's face", async () => {
  await mount(<RosterRow bot={{ ...hermes, presence: "busy" }} withHost />, async () => {
    assert.ok(document.querySelector("svg.bc .bc-arc"), "a working bot turns its arc in Roster")
  })
  await mount(<RosterRow bot={{ ...hermes, presence: "waiting" }} withHost />, async () => {
    assert.ok(document.querySelector("svg.bc .bc-ring"), "a waiting bot wears its ring in Roster")
  })
})
