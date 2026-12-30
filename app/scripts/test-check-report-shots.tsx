/**
 * A check report's screenshots, asked for only once the report comes near the reader. A build's run
 * checks the page many times and every report carries its shots, so a run opened at its foot must
 * not mint a URL for every picture above it. Over a seeded device and a faked HTTP boundary, with
 * the browser's intersection watcher stood in for, which is what puts this in the component tier.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"

import { CheckReportView } from "@/components/chat/check-report"
import type { CheckReport } from "@/lib/check-report"

import { botProfile, mediaHost, mediaReads, mount, seedChat, until } from "./component-kit.tsx"

const CHAT = "c1"

const report: CheckReport = {
  tests: [{ name: "draws", ok: true, error: null }],
  console: [],
  shots: [
    { path: "/home/h/canvas/shots/390-light.png", label: "390 · light" },
    { path: "/home/h/canvas/shots/390-dark.png", label: "390 · dark" },
  ],
}

/** Stands in for the browser's watcher, so a test says when the report comes into view. */
function watchers() {
  const live: { fire: (near: boolean) => void }[] = []
  const was = globalThis.IntersectionObserver
  globalThis.IntersectionObserver = class {
    constructor(private readonly callback: IntersectionObserverCallback) {
      live.push({
        fire: (near) =>
          callback(
            [{ isIntersecting: near } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          ),
      })
    }
    observe() {}
    disconnect() {}
    unobserve() {}
    takeRecords() {
      return []
    }
  } as unknown as typeof IntersectionObserver
  return { live, restore: () => (globalThis.IntersectionObserver = was) }
}

test("a report far from the reader asks for none of its screenshots, and asks once it is near", async () => {
  await seedChat({ id: CHAT, profile: botProfile("check-shots") })
  const asked = mediaHost({ host: "check-shots" })
  const watch = watchers()
  try {
    await mount(<CheckReportView report={report} conversationId={CHAT} />, async () => {
      assert.equal(watch.live.length, 1, "the report watches for the reader")
      await act(async () => watch.live[0]!.fire(false))
      assert.deepEqual(mediaReads(asked), [], "nothing is minted while it is out of view")
      await act(async () => watch.live[0]!.fire(true))
      await until(
        async () => mediaReads(asked).length === 2,
        "the shots are asked for once it is near",
      )
      assert.deepEqual(
        mediaReads(asked),
        report.shots.map((shot) => shot.path),
      )
    })
  } finally {
    watch.restore()
  }
})
