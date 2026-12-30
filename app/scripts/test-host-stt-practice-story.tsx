import assert from "node:assert/strict"
import test from "node:test"
import { HostSttPracticePreview } from "@/components/host-stt-practice-preview"
import { DeviceProvider, type Device } from "@/components/responsive"
import { click, find, mount } from "./component-kit"

const tip = () => find("[data-setup-tip]")?.textContent ?? ""
const field = () => find("form textarea") as HTMLTextAreaElement
const done = () =>
  Array.from(document.querySelectorAll("[data-setup-tip] button")).find(
    (button) => button.textContent === "Done",
  ) ?? null

for (const device of ["phone", "tablet", "desktop"] as Device[]) {
  test(`Host STT practice Storybook walks the actual composer controls on ${device}`, async () => {
    await mount(
      <DeviceProvider device={device}>
        <HostSttPracticePreview start="mic" />
      </DeviceProvider>,
      async () => {
        assert.match(tip(), /Try dictation/)
        assert.equal(field().value, "")
        await click(find('[data-setup-anchor="host-stt-mic"]'))
        assert.match(tip(), /Stop when you’re done/)
        assert.match(
          find('[data-slot="voice-bar"]')?.textContent ?? "",
          /0:0[0-9]/,
          "sample meter has a realistic elapsed clock",
        )
        await click(find('[data-setup-anchor="host-stt-stop"]'))
        assert.equal(field().value, "Help me plan my day.")
        assert.match(tip(), /You’ve dictated a draft/)
        await click(done())
        assert.equal(tip(), "")
        assert.equal(field().value, "Help me plan my day.")
        await click(find('[aria-label="Talk"]'))
        assert.ok(
          find('[data-slot="voice-bar"] [aria-label="Send"]'),
          "normal recording controls return after the guide",
        )
        await click(find('[data-slot="voice-bar"] [aria-label="Cancel"]'))
      },
    )
    await mount(
      <DeviceProvider device={device}>
        <HostSttPracticePreview start="failed" />
      </DeviceProvider>,
      async () => {
        assert.match(tip(), /Try again/)
        const retry =
          Array.from(document.querySelectorAll("button")).find(
            (button) => button.textContent?.trim() === "Retry",
          ) ?? null
        await click(retry)
        assert.match(tip(), /You’ve dictated a draft/)
        assert.equal(field().value, "Help me plan my day.")
      },
    )
  })
}

test("the guided practice message sits above the composer and spotlights the exact live control", async () => {
  const realRect = HTMLElement.prototype.getBoundingClientRect
  const realRects = HTMLElement.prototype.getClientRects
  const rects: Record<string, DOMRect> = {
    "host-stt-draft": new DOMRect(16, 500, 324, 90),
    "host-stt-mic": new DOMRect(244, 540, 44, 44),
    "host-stt-stop": new DOMRect(290, 540, 44, 44),
    "host-stt-retry": new DOMRect(242, 540, 92, 44),
    "host-stt-text": new DOMRect(32, 510, 292, 24),
  }
  HTMLElement.prototype.getBoundingClientRect = function () {
    return rects[this.getAttribute("data-setup-anchor") ?? ""] ?? realRect.call(this)
  }
  HTMLElement.prototype.getClientRects = function () {
    const rect = rects[this.getAttribute("data-setup-anchor") ?? ""]
    return rect ? ([rect] as unknown as DOMRectList) : realRects.call(this)
  }
  const exact = (anchor: string) => {
    const coach = find("[data-host-stt-tip]") as HTMLElement
    assert.ok(coach, "the neutral Host STT message is visible")
    const bodyId = coach.querySelector("p")?.id
    assert.ok(bodyId)
    const targets = [...document.querySelectorAll("[data-setup-anchor][aria-describedby]")].filter(
      (el) => el.getAttribute("aria-describedby")?.split(" ").includes(bodyId),
    )
    assert.deepEqual(
      targets.map((el) => el.getAttribute("data-setup-anchor")),
      [anchor],
    )
    const overlay = find("[data-host-stt-spotlight]")
    assert.ok(
      overlay?.classList.contains("pointer-events-none"),
      "real controls remain interactive",
    )
    const edge = overlay?.querySelector('rect[stroke="currentColor"]')
    assert.ok(edge)
    const wanted = rects[anchor]
    for (const [name, value] of Object.entries({
      x: wanted.x,
      y: wanted.y,
      width: wanted.width,
      height: wanted.height,
    }))
      assert.equal(Number(edge.getAttribute(name)), value, `spotlight only the exact ${anchor}`)
    assert.equal(parseFloat(coach.style.left), 16, "aligned with the real composer card")
    assert.equal(parseFloat(coach.style.width), 324)
    assert.ok(
      parseFloat(coach.style.top) < rects["host-stt-draft"].y,
      "above the card, not over Dune or editable words",
    )
    assert.equal(find('[data-setup-tip] [aria-label="Stop"]'), null, "never copies the Stop button")
  }
  try {
    await mount(
      <DeviceProvider device="phone">
        <HostSttPracticePreview start="mic" />
      </DeviceProvider>,
      async () => {
        exact("host-stt-mic")
        assert.equal(find('[data-setup-anchor="host-stt-mic"]')?.getAttribute("aria-label"), "Talk")
        await click(find('[data-setup-anchor="host-stt-mic"]'))
        exact("host-stt-stop")
        assert.equal(
          find('[data-setup-anchor="host-stt-stop"]')?.getAttribute("aria-label"),
          "Stop",
        )
        await click(find('[data-setup-anchor="host-stt-stop"]'))
        exact("host-stt-text")
        assert.equal(field(), find('[data-setup-anchor="host-stt-text"]'))
        assert.match(done()?.className ?? "", /bg-secondary/)
        assert.doesNotMatch(done()?.className ?? "", /(?:^|\s)bg-primary(?:\s|$)/)
        await click(done())
        assert.equal(find("[data-host-stt-spotlight]"), null)
        assert.equal(find('[data-setup-anchor="host-stt-text"]'), null)
        assert.equal(field().value, "Help me plan my day.")
      },
    )
    rects["host-stt-draft"] = new DOMRect(16, 410, 324, 180)
    await mount(
      <DeviceProvider device="phone">
        <HostSttPracticePreview start="live" />
      </DeviceProvider>,
      async () => {
        assert.ok(find('[data-slot="local-dictation"]'), "the real Dune recorder is on screen")
        exact("host-stt-stop")
        rects["host-stt-draft"] = new DOMRect(16, 500, 324, 90)
        await click(find('[data-setup-anchor="host-stt-stop"]'))
        exact("host-stt-text")
        assert.equal(field().value, "Help me plan my day.")
      },
    )
    await mount(
      <DeviceProvider device="phone">
        <HostSttPracticePreview start="processing" />
      </DeviceProvider>,
      async () => {
        assert.match(tip(), /Writing your words/)
        assert.ok(find('[data-slot="local-dictation"]'))
        assert.equal(
          find("[data-host-stt-spotlight]"),
          null,
          "passive processing does not spotlight the recorder",
        )
        const coach = find("[data-host-stt-tip]") as HTMLElement
        assert.ok(parseFloat(coach.style.top) < rects["host-stt-draft"].y)
        assert.equal(find('[data-setup-anchor="host-stt-stop"]')?.hasAttribute("disabled"), true)
      },
    )
    await mount(
      <DeviceProvider device="phone">
        <HostSttPracticePreview start="failed" />
      </DeviceProvider>,
      async () => {
        exact("host-stt-retry")
        await click(find('[data-setup-anchor="host-stt-retry"]'))
        exact("host-stt-text")
      },
    )
  } finally {
    HTMLElement.prototype.getBoundingClientRect = realRect
    HTMLElement.prototype.getClientRects = realRects
  }
})
