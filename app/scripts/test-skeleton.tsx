/**
 * A list waiting on a host read draws skeleton rows in place of the text-only wait, and fades the
 * rows in when the read lands.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useState } from "react"

import { Upcoming } from "@/components/profile-pages"
import { mount, settle } from "./component-kit"

const JOBS = [
  {
    id: "bin",
    name: "Bin day reminder",
    schedule: { kind: "cron", expr: "10 19 * * 2", display: "Tuesdays at 19:30" },
    enabled: true,
  },
]

test("upcoming shows skeleton rows, then fades the rows in", async () => {
  let resolve: (jobs: unknown[]) => void = () => undefined
  function Harness() {
    const [jobs, setJobs] = useState<unknown[] | undefined>(undefined)
    resolve = setJobs
    return <Upcoming name="Hermes" jobs={jobs} />
  }
  await mount(<Harness />, async () => {
    const skeleton = document.querySelector('[data-skeleton="upcoming"]')
    assert.ok(skeleton, "upcoming shows skeleton rows while the routines read is pending")
    assert.ok(
      skeleton.querySelectorAll(".m-skeleton-block").length > 0,
      "the skeleton draws pulsing blocks",
    )
    assert.ok(skeleton.querySelector("[aria-hidden]"), "the blocks are hidden from screen readers")
    assert.match(
      skeleton.textContent ?? "",
      /Reading Hermes’s routines…/,
      "screen readers hear a status",
    )
    assert.ok(skeleton.querySelector("section"), "the wait reserves the routines card")

    await act(async () => resolve(JOBS))
    await settle()

    assert.equal(document.querySelector("[data-skeleton]"), null, "the skeleton leaves")
    const faded = document.querySelector(".m-loaded")
    assert.ok(faded, "the rows fade in when the read lands")
    assert.match(faded.textContent ?? "", /Bin day reminder/)
  })
})
