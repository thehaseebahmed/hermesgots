/**
 * Your sent message lights its `/skill` and `@reference` words in its bubble, as the composer's field
 * did while it was typed, and leaves code, links and unknown words plain.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { useState } from "react"

import { MyBubble } from "@/components/chat-parts"
import { click, find, mount } from "./component-kit"

const lit = () =>
  [...document.querySelectorAll('[data-slot="my-bubble"] [data-pick]')].map(
    (one) => one.textContent,
  )

test("a sent message accents the skills and mentions it names", async () => {
  await mount(
    <MyBubble
      text="/plan the trip, then ask @Scout about **/review** and @Nobody"
      botName="Hermes"
      picks={{ skills: ["plan", "review"], mentions: ["Scout"] }}
    />,
    async () => {
      assert.deepEqual(lit(), ["/plan", "@Scout", "/review"])
    },
  )
})

test("code, links and paths stay plain", async () => {
  await mount(
    <MyBubble
      text="run `/plan` on /usr/bin/plan and [/plan](https://example.com) but /plan here"
      botName="Hermes"
      picks={{ skills: ["plan"], mentions: [] }}
    />,
    async () => {
      assert.deepEqual(lit(), ["/plan"], "only the bare word is lit")
    },
  )
})

test("a bubble with no names to match draws its words as before", async () => {
  await mount(<MyBubble text="/plan it" botName="Hermes" />, async () => {
    assert.deepEqual(lit(), [])
  })
})

test("skills read after the bubble is drawn still reach it", async () => {
  function Late() {
    const [skills, setSkills] = useState<string[]>([])
    return (
      <>
        <button type="button" id="read" onClick={() => setSkills(["plan"])}>
          read
        </button>
        <MyBubble
          text="/plan it"
          botName="Hermes"
          picks={skills.length ? { skills: [...skills], mentions: [] } : undefined}
        />
      </>
    )
  }
  await mount(<Late />, async () => {
    assert.deepEqual(lit(), [])
    await click(find("#read"))
    assert.deepEqual(lit(), ["/plan"], "the accent lands once the skills arrive")
  })
})
