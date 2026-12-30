/**
 * A routine's line above its answer: the pill's measures, the accessible name, the press and focus
 * states, the plain line when nothing opens, and the message's symbols acting on the words alone.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { RoutineLine, RoutineMessage } from "@/components/chat-parts"
import { click, mount } from "./component-kit"

let opened = 0
const open = () => {
  opened += 1
}

test("a routine line is a pill that opens its run and carries the hand-off's accessible name", async () => {
  opened = 0
  await mount(
    <RoutineLine
      name="Morning brief"
      when="7:00"
      runId="run-1"
      jobId="job-a"
      onOpen={open}
    />,
    async () => {
      const line = document.querySelector('[data-slot="routine-line"]') as HTMLElement
      assert.ok(line, "the line is on screen")
      assert.equal(line.tagName, "BUTTON")
      assert.equal(line.getAttribute("aria-label"), "Morning brief, routine run at 7:00. Open run")
      const classes = line.className
      for (const one of [
        "h-8",
        "pl-[10px]",
        "pr-3",
        "gap-1.5",
        "-ml-[10px]",
        "rounded-full",
        "text-routine-ink",
        "active:bg-routine-soft",
        "focus-visible:ring-2",
        "focus-visible:ring-routine-ink",
        "after:-top-1.5",
        "after:-bottom-1.5",
      ])
        assert.ok(classes.includes(one), `the pill carries ${one}: ${classes}`)
      const icon = line.querySelector("svg.lucide-calendar-clock")
      assert.ok(icon, "the line wears the routine's calendar-clock icon")
      assert.ok(icon?.getAttribute("class")?.includes("size-[15px]"), "the icon is 15px")
      assert.equal(icon?.getAttribute("aria-hidden"), "true")
      const name = line.querySelector("span.truncate")
      assert.equal(name?.textContent, "Morning brief")
      assert.ok(name?.getAttribute("class")?.includes("text-[13px]"))
      assert.ok(name?.getAttribute("class")?.includes("font-semibold"))
      const when = Array.from(line.querySelectorAll("span")).find((one) => one.textContent === "· 7:00")
      assert.ok(when, "the when is prefixed with a middle dot")
      assert.ok(when?.getAttribute("class")?.includes("text-muted-foreground"))
      assert.ok(when?.getAttribute("class")?.includes("font-medium"))
      assert.ok(when?.getAttribute("class")?.includes("shrink-0"), "the when never cuts")
      const arrow = line.querySelector("svg.lucide-chevron-right")
      assert.ok(arrow?.getAttribute("class")?.includes("size-3.5"), "the arrow is 14px")
      await click(line)
      assert.equal(opened, 1, "a tap opens the run")
    },
  )
})

test("a routine line with a job but no run opens the routine's page and still wears its arrow", async () => {
  await mount(<RoutineLine name="Morning brief" when="Mon 7:00" jobId="job-a" onOpen={open} />, async () => {
    const line = document.querySelector('[data-slot="routine-line"]') as HTMLElement
    assert.equal(line.tagName, "BUTTON")
    assert.equal(line.getAttribute("aria-label"), "Morning brief, routine run at Mon 7:00. Open routine")
    assert.ok(line.querySelector("svg.lucide-chevron-right"), "the arrow stays while it opens something")
  })
})

test("a routine line with neither a run nor a routine is plain text with no arrow", async () => {
  await mount(<RoutineLine name="Morning brief" when="3 Dec, 7:00" />, async () => {
    const line = document.querySelector('[data-slot="routine-line"]') as HTMLElement
    assert.equal(line.tagName, "SPAN")
    assert.equal(line.getAttribute("aria-label"), null)
    assert.equal(line.querySelector("svg.lucide-chevron-right"), null, "there is nothing to open")
    assert.match(line.textContent ?? "", /Morning brief/)
    assert.match(line.textContent ?? "", /3 Dec, 7:00/)
  })
})

test("a long routine name cuts while the time and arrow stay", async () => {
  const name = "Weekly look at every open pull request older than a week"
  await mount(<RoutineLine name={name} when="Fri 9:00" runId="run-1" onOpen={open} />, async () => {
    const line = document.querySelector('[data-slot="routine-line"]') as HTMLElement
    const cut = line.querySelector("span.truncate")
    assert.equal(cut?.textContent, name)
    assert.ok(cut?.getAttribute("class")?.includes("min-w-0"), "the name can shrink to cut")
    assert.ok(!cut?.getAttribute("class")?.includes("shrink-0"))
    const when = Array.from(line.querySelectorAll("span")).find((one) => one.textContent === "· Fri 9:00")
    assert.ok(when?.getAttribute("class")?.includes("shrink-0"))
    assert.ok(line.querySelector("svg.lucide-chevron-right")?.getAttribute("class")?.includes("shrink-0"))
  })
})

test("the pressed and focused drawings carry the tint and the 2px ring", async () => {
  await mount(<RoutineLine name="Morning brief" when="7:00" runId="run-1" pressed focused />, async () => {
    const line = document.querySelector('[data-slot="routine-line"]') as HTMLElement
    assert.ok(line.className.includes("bg-routine-soft"), "pressed wears the tint")
    assert.ok(line.className.includes("ring-2"), "focused wears the ring")
    assert.ok(line.className.includes("ring-routine-ink"), "the ring is the line's colour")
  })
})

test("a routine message draws the line 2px above the words, and its actions act on the words alone", async () => {
  let quoted = ""
  await mount(
    <RoutineMessage
      text="Main is green. Build 1.9.2 went to testers."
      thread="Main is green. Build 1.9.2 went to testers."
      onThread={(words) => {
        quoted = words
      }}
      routine={{ name: "Morning brief", when: "7:00", runId: "run-1", onOpen: open }}
    />,
    async () => {
      const column = document.querySelector('[data-slot="routine-line"]')?.parentElement as HTMLElement
      assert.ok(column.className.includes("gap-[2px]"), "the line sits 2px above the words")
      const words = column.querySelector(".select-text") as HTMLElement
      assert.ok(words, "the bot's words carry the actions")
      assert.equal(words.contains(column.querySelector('[data-slot="routine-line"]')), false)
      const row = column.querySelector('[data-slot="reply-actions"]') as HTMLElement
      assert.ok(words.contains(row), "the row sits under the words, not beside the line")
      await click(row.querySelector('button[aria-label="Make it a thread"]'))
      assert.equal(quoted, "Main is green. Build 1.9.2 went to testers.")
      assert.doesNotMatch(quoted, /Morning brief/, "the action is on the words, not the line")
    },
  )
})
