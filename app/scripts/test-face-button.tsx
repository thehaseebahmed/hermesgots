/**
 * The header face: a 70 px button whose coin face sits inside it (a 70 px coin box, about 53 px
 * of face), with the bot's state ring on the button's outer ring and its hold ring scaled to
 * match. No status dot sits over the coin. In the phone header the menu and search keep their
 * place as the face grows.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { BOTS } from "@/components/bots"
import { FaceButton } from "@/components/face-button"
import { FloatingHeader } from "@/components/floating-header"
import { Hub } from "@/components/hub"
import { mount } from "./component-kit"

const hermes = BOTS[0]

test("the header face is 1.25 times larger, with its outer ring carrying the loader", async () => {
  await mount(<FaceButton bot={hermes} others={0} onHold={() => undefined} />, async () => {
    const button = document.querySelector('button[aria-haspopup="dialog"]')
    assert.ok(button?.classList.contains("size-[70px]"), "70 px button, 1.25 × 56")
    assert.ok(
      button?.classList.contains("z-10"),
      "the face paints over the live status pill tucked under it",
    )
    const coin = button?.querySelector("svg.bc")
    assert.equal(coin?.getAttribute("width"), "70")
    assert.equal(coin?.getAttribute("height"), "70")
    assert.equal(coin?.querySelector(".bc-arc"), null, "the loader no longer turns inside the coin")
    assert.equal(coin?.querySelector(".bc-ring"), null, "no cue ring sits inside the coin")
    const cue = button?.querySelector('[data-face-cue="busy"]') as SVGElement | null
    assert.ok(cue, "the outer ring carries the working cue")
    assert.equal(cue?.style.width, "75px", "the cue ring fills the button's outer ring")
    assert.equal(cue?.style.height, "75px")
    assert.ok(
      cue?.classList.contains("-inset-[2.5px]"),
      "the cue sits 2.5 px outside the button, on its outer edge",
    )
    assert.ok(cue?.querySelector(".face-ring-arc"), "the loader arc turns on the outer ring")
    assert.equal(
      cue?.querySelector("circle")?.getAttribute("stroke"),
      "var(--hub, var(--primary))",
      "the arc wears the bot's colour",
    )
    const ring = [...(button?.querySelectorAll("svg") ?? [])].find(
      (svg) => svg.getAttribute("viewBox") === "0 0 60 60" && !svg.hasAttribute("data-face-cue"),
    )
    assert.equal(ring?.style.width, "75px")
    assert.equal(ring?.style.height, "75px")
    assert.ok(ring?.classList.contains("-inset-[2.5px]"), "2.5 px outside the larger button")
    const dots = [...(button?.querySelectorAll("span") ?? [])].filter(
      (span) => span.classList.contains("rounded-full") && span.style.width !== "",
    )
    assert.equal(dots.length, 0, "no status dot over the coin")
  })
})

test("the phone header's menu and search keep their place while the face grows", async () => {
  await mount(
    <FloatingHeader
      bot={hermes}
      others={0}
      onFaceHold={() => undefined}
      onMenu={() => undefined}
      onSearch={() => undefined}
    >
      <div data-roster-slot />
    </FloatingHeader>,
    async () => {
      const face = document.querySelector('button[aria-haspopup="dialog"]')
      const menu = document.querySelector('button[aria-label="Menu"]')?.parentElement
      const row = menu?.closest(".items-start")
      assert.ok(row?.contains(face ?? null), "menu, face and search share one top-aligned row")
      const search = document.querySelector('button[aria-label="Search Hermes"]')
      assert.ok(menu?.classList.contains("mt-1"), "menu keeps its 4 px offset")
      assert.ok(search?.classList.contains("mt-1"), "search keeps its 4 px offset")
      const slot = document.querySelector("[data-roster-slot]")
      assert.ok(
        slot?.parentElement?.classList.contains("top-[calc(var(--safe-top)+90px)]"),
        "Roster sits 12 px under the 70 px face",
      )
    },
  )
})

test("the phone header clears the status pill with its fade and Roster drop", async () => {
  await mount(
    <FloatingHeader
      className="m-head"
      bot={hermes}
      others={0}
      activity={<span data-pill />}
      onMenu={() => undefined}
      onSearch={() => undefined}
    >
      <div data-roster-slot />
    </FloatingHeader>,
    async () => {
      const fade = document.querySelector(".m-head")?.firstElementChild
      assert.ok(
        fade?.classList.contains("h-[calc(116px+var(--safe-top))]"),
        "the fade covers the status pill under the face",
      )
      const slot = document.querySelector("[data-roster-slot]")
      assert.ok(
        slot?.parentElement?.classList.contains("top-[calc(var(--safe-top)+114px)]"),
        "Roster sits 12 px under the status pill",
      )
      assert.equal(
        document.querySelector(".status-pill-away")?.getAttribute("data-away"),
        null,
        "the pill stays while Roster is closed",
      )
    },
  )
})

test("opening Roster folds the status pill away and hangs Roster 12 px under the face", async () => {
  await mount(
    <FloatingHeader
      className="m-head"
      bot={hermes}
      others={0}
      open
      activity={<span data-pill />}
      onMenu={() => undefined}
      onSearch={() => undefined}
    >
      <div data-roster-slot />
    </FloatingHeader>,
    async () => {
      const slot = document.querySelector("[data-roster-slot]")
      assert.ok(
        slot?.parentElement?.classList.contains("top-[calc(var(--safe-top)+90px)]"),
        "Roster sits 12 px under the 70 px face",
      )
      assert.ok(
        slot?.parentElement?.classList.contains("transition-[top]"),
        "Roster moves up toward the face with motion",
      )
      const fold = document.querySelector(".status-pill-away")
      assert.ok(fold?.hasAttribute("data-away"), "the status pill folds away")
      assert.ok(fold?.hasAttribute("inert"), "the folded pill takes no press")
      assert.equal(fold?.getAttribute("aria-hidden"), "true", "and no announcement")
    },
  )
})

test("the phone page starts below the enlarged header", async () => {
  await mount(
    <Hub bot={hermes}>
      <div data-chat-row />
    </Hub>,
    async () => {
      const main = document.querySelector("main")
      assert.ok(
        main?.classList.contains("pt-[calc(var(--safe-top)+94px)]"),
        "a chat starts 94 px down, 16 px under the 70 px face",
      )
    },
  )
})

test("the phone page starts below the status pill when one is drawn", async () => {
  await mount(
    <Hub bot={hermes} activity={<span data-pill />}>
      <div data-chat-row />
    </Hub>,
    async () => {
      const main = document.querySelector("main")
      assert.ok(
        main?.classList.contains("pt-[calc(var(--safe-top)+118px)]"),
        "a chat starts 118 px down, 16 px under the status pill",
      )
    },
  )
})
