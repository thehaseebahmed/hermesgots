/**
 * The open thread's header pill: a code session's progress ring round the bot coin, the phone's
 * line and its press onto the work sheet, and the widest layout's project and branch kept beside it.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useState } from "react"

import type { Bot } from "@/components/bots"
import { ThreadBar, PILL_RESIZE_MS, type ThreadProgress } from "@/components/thread-bar"
import { morphCoin } from "@/lib/motion"
import { click, mount } from "./component-kit"

const bot = {
  id: "p1",
  name: "Hermes",
  host: "hermes.invalid",
  face: { hue: 140, tone: 0, glyph: 0, lobes: 5, phase: 0.2 },
  presence: "online",
} as unknown as Bot

const progress = (over: Partial<ThreadProgress> = {}): ThreadProgress => ({
  frac: 5 / 7,
  spin: false,
  line: "5 of 7 · Update the changelog",
  lineTone: "muted",
  dot: null,
  label: "Smoother drawer. 5 of 7 steps done. Now: Update the changelog. Open the work.",
  open: () => {
    opened += 1
  },
  ...over,
})

let opened = 0

const bar = (props: Partial<Parameters<typeof ThreadBar>[0]> = {}) => (
  <ThreadBar
    bot={bot}
    title="Smoother drawer"
    line="Gots · feat/smoother-drawer"
    lineTone="mono"
    backTo="Code"
    onBack={() => {}}
    phone
    {...props}
  />
)

test("on a phone the work button with progress opens the work and shows the line", async () => {
  opened = 0
  await mount(bar({ progress: progress(), onMenu: () => {} }), async () => {
    const pill = document.querySelector('[data-thread-head] button[aria-label^="Smoother drawer."]')
    assert.ok(pill, "the pill is a button named for the session and its progress")
    const head = document.querySelector("[data-thread-head]")!
    assert.equal(
      pill.getAttribute("aria-label"),
      "Smoother drawer. 5 of 7 steps done. Now: Update the changelog. Open the work.",
    )
    assert.match(pill.textContent ?? "", /5 of 7 · Update the changelog/)
    assert.doesNotMatch(pill.textContent ?? "", /Gots · feat\/smoother-drawer/)
    assert.ok(head.querySelector("[data-thread-pill]")?.classList.contains("h-12"), "the pill keeps its height")
    assert.ok(head.querySelector('svg[viewBox="0 0 36 36"]'), "the ring is drawn round the coin")
    assert.equal(
      head.querySelector("[data-progress-arc]")?.getAttribute("stroke-width"),
      "1.5",
      "the ring is half the 3px track it first drew",
    )
    assert.equal(
      head.querySelector('svg[viewBox="0 0 36 36"] circle')?.getAttribute("stroke-width"),
      "1.5",
      "both the track and the arc keep the same thinner stroke",
    )
    assert.ok(
      head.querySelector('svg[viewBox="0 0 36 36"]')?.getAttribute("aria-hidden") === "true",
      "the ring is hidden from screen readers",
    )
    assert.match(head.querySelector("[data-progress-arc]")?.getAttribute("class") ?? "", /stroke-success/)
    await act(async () => {
      ;(pill as HTMLElement).dispatchEvent(new MouseEvent("click", { bubbles: true }))
    })
    assert.equal(opened, 1, "a tap on the pill's text opens the work sheet")
  })
})

test("the coin in a thread header is a profile button when one opens", async () => {
  let opened = 0
  await mount(
    bar({ onProfile: () => { opened += 1 } }),
    async () => {
      const coin = document.querySelector<HTMLElement>(
        '[data-thread-head] button[aria-label="Hermes’s profile"]',
      )
      assert.ok(coin, "the coin is a button that names the profile")
      assert.ok(
        coin.querySelector("[data-bot-face][data-thread-coin]"),
        "the same element is both the face morph source and the header coin",
      )
      assert.match(coin.className, /before:-inset-1/, "its press reaches 44 px")
      await click(coin)
      assert.equal(opened, 1, "a press opens the profile")
    },
  )
})

test("a phone code session keeps the coin and the work press as separate buttons", async () => {
  opened = 0
  let profiled = 0
  await mount(
    bar(
      { progress: progress(), onMenu: () => {}, onProfile: () => { profiled += 1 } },
    ),
    async () => {
      const head = document.querySelector("[data-thread-head]")!
      const work = head.querySelector<HTMLElement>('button[aria-label^="Smoother drawer."]')
      const coin = head.querySelector<HTMLElement>('button[aria-label="Hermes’s profile"]')
      assert.ok(work, "the work sheet is a button")
      assert.ok(work.classList.contains("h-12"), "its box fills the pill's height")
      assert.ok(work.classList.contains("rounded-r-full"), "its right end follows the pill's border")
      assert.ok(work.classList.contains("pr-4"), "it owns the pill's right padding")
      assert.ok(work.classList.contains("-ml-1"), "it reaches the coin's press edge")
      assert.ok(work.classList.contains("pl-1"), "and keeps the words where they stood")
      assert.equal(
        work.classList.contains("after:-inset-y-1.5"),
        false,
        "the box itself carries the 44 px press",
      )
      const pill = head.querySelector<HTMLElement>("[data-thread-pill]")!
      assert.equal(pill.classList.contains("pr-4"), false, "the pill carries no right padding outside the title")
      assert.equal(pill.classList.contains("py-1.5"), false, "the pill carries no vertical padding outside the title")
      assert.ok(coin, "the coin is its own button")
      assert.ok(coin.contains(work) === false, "the two buttons do not nest")
      assert.ok(work.contains(coin) === false, "neither one wraps the other")
      await click(work)
      assert.equal(opened, 1, "the work press still opens the work sheet")
      await click(coin)
      assert.equal(profiled, 1, "the coin opens the profile")
      assert.ok(
        head.querySelector("[data-thread-pill]")?.classList.contains("h-12"),
        "the pill keeps its height",
      )
    },
  )
})

test("a plain phone pill's title is a profile button that fills the pill's end", async () => {
  let profiled = 0
  await mount(
    bar({ progress: null, onMenu: () => {}, onProfile: () => { profiled += 1 } }),
    async () => {
      const head = document.querySelector("[data-thread-head]")!
      const title = head.querySelector<HTMLElement>(
        'button[aria-label="Smoother drawer. Open Hermes’s profile"]',
      )
      assert.ok(title, "the title is a button that names the profile")
      assert.ok(title.classList.contains("h-12"), "its box fills the pill's height")
      assert.ok(title.classList.contains("rounded-r-full"), "its right end follows the pill's border")
      assert.ok(title.classList.contains("pr-4"), "it owns the pill's right padding")
      assert.ok(title.classList.contains("-ml-1"), "it reaches the coin's press edge")
      assert.ok(title.classList.contains("pl-1"), "and keeps the words where they stood")
      const pill = head.querySelector<HTMLElement>("[data-thread-pill]")!
      assert.equal(pill.classList.contains("pr-4"), false, "the pill carries no right padding outside the title")
      assert.equal(pill.classList.contains("py-1.5"), false, "the pill carries no vertical padding outside the title")
      assert.equal(title.querySelector("h2")?.textContent, "Smoother drawer")
      await click(title)
      assert.equal(profiled, 1, "a press opens the profile")
      const coin = head.querySelector<HTMLElement>('button[aria-label="Hermes’s profile"]')
      assert.ok(coin, "the coin keeps its own profile button")
      assert.ok(coin.contains(title) === false, "the two buttons do not nest")
    },
  )
})

test("on a tablet or desktop the pill keeps the project and branch and is not a button", async () => {
  await mount(bar({ phone: false, progress: progress(), onMenu: () => {} }), async () => {
    const head = document.querySelector("[data-thread-head]")!
    assert.equal(head.querySelector("button[aria-label^='Smoother drawer.']"), null)
    assert.ok(
      head.querySelector('[aria-label="Thread options"]'),
      "the menu button is still there, and only it is a button",
    )
    assert.match(head.textContent ?? "", /Gots · feat\/smoother-drawer/)
    assert.doesNotMatch(head.textContent ?? "", /5 of 7 · Update the changelog/)
    assert.ok(head.querySelector('svg[viewBox="0 0 36 36"]'), "the ring still shows")
  })
})

test("without progress the phone pill is unchanged: plain coin, project and branch, no button", async () => {
  await mount(bar({ progress: null, onMenu: () => {} }), async () => {
    const head = document.querySelector("[data-thread-head]")!
    assert.equal(head.querySelector("button[aria-label^='Smoother drawer.']"), null)
    assert.match(head.textContent ?? "", /Gots · feat\/smoother-drawer/)
    assert.equal(head.querySelector('svg[viewBox="0 0 36 36"]'), null)
    assert.equal(head.querySelector("[data-progress-dot]"), null)
  })
})

test("a wide pill's own line takes the state tone it is given", async () => {
  await mount(
    bar({ phone: false, progress: null, line: "#212 checks failed", lineTone: "danger" }),
    async () => {
      const line = [...document.querySelectorAll("[data-thread-head] p")].find((p) =>
        /#212 checks failed/.test(p.textContent ?? ""),
      )
      assert.match(line?.getAttribute("class") ?? "", /text-destructive-ink/)
      assert.match(line?.getAttribute("class") ?? "", /font-semibold/)
    },
  )
})

test("the ring's dot and the turning arc say how checks stand and that it is starting", async () => {
  await mount(bar({ progress: progress({ dot: "green", frac: 1, line: "#212 checks passed" }) }), async () => {
    const dot = document.querySelector("[data-progress-dot]")
    assert.ok(dot, "the green dot sits on the ring")
    assert.equal(dot.getAttribute("aria-hidden"), "true")
    assert.match(dot.getAttribute("class") ?? "", /bg-success/)
  })
  await mount(bar({ progress: progress({ dot: "red", frac: 1, line: "#212 checks failed", lineTone: "danger" }) }), async () => {
    const dot = document.querySelector("[data-progress-dot]")
    assert.match(dot?.getAttribute("class") ?? "", /bg-destructive/)
  })
  await mount(bar({ progress: progress({ frac: null, spin: true, line: "Working" }) }), async () => {
    const arc = document.querySelector("[data-progress-arc]")
    assert.match(arc?.getAttribute("class") ?? "", /motion-safe:animate-spin/)
    assert.match(arc?.getAttribute("class") ?? "", /1\.2s/)
  })
})

test("more than one open pull request draws +N muted beside the lead one", async () => {
  await mount(
    bar({ progress: progress({ frac: 1, dot: "green", line: "#212 checks passed +1", lineTone: "green" }) }),
    async () => {
      const line = [...document.querySelectorAll("[data-thread-head] p")].find((p) =>
        /#212 checks passed/.test(p.textContent ?? ""),
      )
      const spans = [...(line?.querySelectorAll("span") ?? [])].map((span) => ({
        text: span.textContent,
        cls: span.getAttribute("class") ?? "",
      }))
      assert.deepEqual(
        spans.map((s) => s.text),
        ["#212 checks passed", " +1"],
      )
      assert.match(spans[1].cls, /text-muted-foreground/)
    },
  )
})

test("an empty ring with no fraction draws no arc, while a full one fills it", async () => {
  await mount(bar({ progress: progress({ frac: null, spin: false, line: "Waiting for you" }) }), async () => {
    const arc = document.querySelector("[data-progress-arc]") as HTMLElement
    assert.ok(Number(arc.style.strokeDashoffset) > 100, "the empty ring's arc is hidden")
  })
  await mount(bar({ progress: progress({ frac: 1, line: "All 7 done" }) }), async () => {
    const arc = document.querySelector("[data-progress-arc]") as HTMLElement
    assert.equal(Number(arc.style.strokeDashoffset), 0, "the full ring's arc shows all the way round")
  })
})

function FlyingBar() {
  const [shown, setShown] = useState(false)
  return (
    <>
      <button type="button" aria-label="Start flying" onClick={() => morphCoin(() => setShown(true))}>
        go
      </button>
      {shown && bar({ progress: progress(), onMenu: () => {} })}
    </>
  )
}

test("a phone pill with progress keeps one element while the start's coin is flying", async () => {
  const doc = document as Document & { startViewTransition?: unknown }
  const was = doc.startViewTransition
  const ends: (() => void)[] = []
  doc.startViewTransition = (update: () => void | Promise<void>) => {
    void update()
    return { finished: new Promise<void>((resolve) => ends.push(resolve)) }
  }
  try {
    await mount(<FlyingBar />, async () => {
      await click(document.querySelector('button[aria-label="Start flying"]'))
      const head = document.querySelector("[data-thread-head]")
      assert.ok(head, "the header is drawn while the coin is still flying")
      assert.equal(
        head.querySelector('button[aria-label^="Smoother drawer."]'),
        null,
        "the pill is not swapped for a button mid-flight",
      )
      const coin = head.querySelector("[data-thread-coin]")
      assert.ok(coin, "the named coin stays in the DOM for the transition to land in")
      await act(async () => {
        ends.shift()?.()
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
      assert.ok(
        head.querySelector('button[aria-label^="Smoother drawer."]'),
        "once the coin has landed the pill is the button that opens the work",
      )
    })
  } finally {
    if (was === undefined) delete doc.startViewTransition
    else doc.startViewTransition = was
    delete document.documentElement.dataset.morph
  }
})

function ResizingBar() {
  const [title, setTitle] = useState("New chat")
  const [again, setAgain] = useState(0)
  return (
    <>
      <button
        type="button"
        aria-label={again ? "Name it again" : "Name it"}
        onClick={() => {
          if (again) setTitle("A much longer thread title for the chat")
          else setTitle("Smoother drawer")
          setAgain((n) => n + 1)
        }}
      >
        go
      </button>
      {bar({ title, progress: null, phone: true })}
    </>
  )
}

test("the header pill animates its width when its title or line resizes it", async () => {
  const rect = HTMLElement.prototype.getBoundingClientRect
  const animate = HTMLElement.prototype.animate
  const resizes: { frames: unknown; options: KeyframeAnimationOptions }[] = []
  const reduced = (globalThis as { __reducedMotion?: boolean }).__reducedMotion
  HTMLElement.prototype.getBoundingClientRect = function () {
    if (this instanceof HTMLElement && this.hasAttribute("data-thread-pill")) {
      const width = 40 + (this.textContent?.length ?? 0) * 6
      return {
        x: 0,
        y: 0,
        width,
        height: 48,
        top: 0,
        left: 0,
        right: width,
        bottom: 48,
        toJSON: () => ({}),
      } as DOMRect
    }
    return rect.call(this)
  }
  HTMLElement.prototype.animate = function (
    keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
    options?: number | KeyframeAnimationOptions,
  ) {
    if (this.hasAttribute("data-thread-pill")) {
      resizes.push({ frames: keyframes, options: options as KeyframeAnimationOptions })
      return { cancel() {}, finished: Promise.resolve() } as unknown as Animation
    }
    return animate.call(this, keyframes, options)
  }
  try {
    await mount(<ResizingBar />, async () => {
      assert.equal(resizes.length, 0, "the pill does not animate on mount")
      const before = (document.querySelector("[data-thread-pill]") as HTMLElement).getBoundingClientRect()
      await click(document.querySelector('button[aria-label="Name it"]'))
      const after = (document.querySelector("[data-thread-pill]") as HTMLElement).getBoundingClientRect()
      assert.notEqual(after.width, before.width, "the new name changes the pill's width")
      assert.equal(resizes.length, 1, "the pill glides to its new width once")
      assert.deepEqual(resizes[0].frames, [
        { width: `${before.width}px` },
        { width: `${after.width}px` },
      ])
      assert.equal(resizes[0].options.duration, PILL_RESIZE_MS)
      assert.equal(resizes[0].options.easing, "cubic-bezier(0.2, 0, 0, 1)")
      ;(globalThis as { __reducedMotion?: boolean }).__reducedMotion = true
      await click(document.querySelector('button[aria-label="Name it again"]'))
      assert.equal(resizes.length, 1, "reduced motion snaps the pill to its new width")
    })
  } finally {
    HTMLElement.prototype.getBoundingClientRect = rect
    if (animate === undefined) delete (HTMLElement.prototype as { animate?: unknown }).animate
    else HTMLElement.prototype.animate = animate
    if (reduced === undefined) delete (globalThis as { __reducedMotion?: boolean }).__reducedMotion
    else (globalThis as { __reducedMotion?: boolean }).__reducedMotion = reduced
  }
})
