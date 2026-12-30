/**
 * A picture in the Previewer fills the room above its strip, in a wider panel, and zooms with Ctrl
 * and scroll, a pinch or a double click, never leaving its box. The next picture opens whole again.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useState } from "react"

import { Previewer, type PreviewFile } from "@/components/previewer"
import { DeviceProvider } from "@/components/responsive"
import { click, find, mount, until } from "./component-kit"

const PICTURE = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#335"/></svg>`,
)}`

const files: PreviewFile[] = [
  {
    key: "harbor",
    name: "harbor-sunset.png",
    type: "image/png",
    width: 300,
    height: 200,
    size: 1_887_437,
    where: "site/assets",
    src: PICTURE,
  },
  {
    key: "map",
    name: "map.png",
    type: "image/png",
    width: 300,
    height: 200,
    size: 2_048,
    where: "site/assets",
    src: PICTURE,
  },
]

const note: PreviewFile = {
  key: "plan",
  name: "launch-plan.md",
  type: "text/markdown",
  text: "# Launch plan",
}

/** The box around the picture, given the size a browser would lay out, and the element zoom moves. */
function boxOf(name: string) {
  const img = find(`[role="dialog"] img[alt="${name}"]`) as HTMLImageElement | null
  assert.ok(img, "the picture is drawn")
  const moved = img.parentElement as HTMLElement
  const box = moved.parentElement as HTMLElement
  Object.defineProperty(box, "clientWidth", { value: 400, configurable: true })
  Object.defineProperty(box, "clientHeight", { value: 300, configurable: true })
  box.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      width: 400,
      height: 300,
      right: 400,
      bottom: 300,
      x: 0,
      y: 0,
      toJSON() {},
    }) as DOMRect
  return { box, img, moved }
}

const drawn = (moved: HTMLElement) => {
  const match = /translate\(([-\d.e]+)px, ([-\d.e]+)px\) scale\(([-\d.e]+)\)/.exec(
    moved.style.transform,
  )
  assert.ok(match, `a transform is drawn, got “${moved.style.transform}”`)
  return { x: Number(match[1]), y: Number(match[2]), scale: Number(match[3]) }
}

const about = (got: number, want: number) =>
  assert.ok(Math.abs(got - want) < 1e-4, `expected ${want}, got ${got}`)

async function wheel(
  box: HTMLElement,
  init: { deltaY: number; clientX: number; clientY: number; ctrlKey?: boolean },
) {
  const event = new window.WheelEvent("wheel", { bubbles: true, cancelable: true, ...init })
  await act(async () => {
    box.dispatchEvent(event)
  })
  return event
}

async function gesture(
  box: HTMLElement,
  type: string,
  init: { pointerId: number; clientX: number; clientY: number },
) {
  await act(async () => {
    box.dispatchEvent(
      new window.PointerEvent(type, { bubbles: true, pointerType: "touch", ...init }),
    )
  })
}

async function doubleClick(box: HTMLElement, clientX: number, clientY: number) {
  await act(async () => {
    box.dispatchEvent(new window.MouseEvent("dblclick", { bubbles: true, clientX, clientY }))
  })
}

function TwoPictures({ from = 0 }: { from?: number }) {
  const [index, setIndex] = useState(from)
  return <Previewer files={files} index={index} onIndex={setIndex} onClose={() => {}} />
}

test("a picture gets the wider panel; a note keeps the panel's own width", async () => {
  await mount(
    <DeviceProvider device="desktop">
      <Previewer files={[files[0]!]} index={0} onIndex={() => {}} onClose={() => {}} />
    </DeviceProvider>,
    async () => {
      assert.match(find('[role="dialog"]')?.getAttribute("class") ?? "", /w-\[min\(720px,56%\)\]/)
    },
  )
  await mount(
    <DeviceProvider device="desktop">
      <Previewer files={[note]} index={0} onIndex={() => {}} onClose={() => {}} />
    </DeviceProvider>,
    async () => {
      assert.match(find('[role="dialog"]')?.getAttribute("class") ?? "", /w-\[460px\]/)
    },
  )
})

test("Ctrl and scroll zooms at the pointer, and a plain scroll is left to the panel", async () => {
  await mount(
    <DeviceProvider device="desktop">
      <Previewer files={[files[0]!]} index={0} onIndex={() => {}} onClose={() => {}} />
    </DeviceProvider>,
    async () => {
      const { box, moved } = boxOf("harbor-sunset.png")

      const down = await wheel(box, { deltaY: 100, clientX: 300, clientY: 150 })
      assert.equal(down.defaultPrevented, false, "a plain scroll is not held")
      assert.deepEqual(drawn(moved), { x: 0, y: 0, scale: 1 }, "a plain scroll down leaves it whole")

      const up = await wheel(box, { deltaY: -100, clientX: 300, clientY: 150 })
      assert.equal(up.defaultPrevented, false, "a plain scroll up is not held either")
      assert.deepEqual(drawn(moved), { x: 0, y: 0, scale: 1 }, "a plain scroll never zooms")

      const out = await wheel(box, { deltaY: 100, clientX: 300, clientY: 150, ctrlKey: true })
      assert.equal(out.defaultPrevented, true, "Ctrl + wheel is held from page zoom")
      assert.deepEqual(drawn(moved), { x: 0, y: 0, scale: 1 })

      const into = await wheel(box, { deltaY: -100, clientX: 300, clientY: 150, ctrlKey: true })
      assert.equal(into.defaultPrevented, true)
      const zoomed = drawn(moved)
      about(zoomed.scale, Math.exp(1))
      about(zoomed.x, 100 - 100 * Math.exp(1))

      const whileZoomed = await wheel(box, { deltaY: -100, clientX: 300, clientY: 150 })
      assert.equal(whileZoomed.defaultPrevented, false)
      assert.equal(drawn(moved).scale, zoomed.scale, "a plain scroll does not zoom a zoomed picture")

      await wheel(box, { deltaY: 100, clientX: 300, clientY: 150, ctrlKey: true })
      assert.deepEqual(drawn(moved), { x: 0, y: 0, scale: 1 }, "Ctrl + scroll back out returns to whole")
    },
  )
})

test("a double click zooms in or back to whole, and a zoomed picture drags no further than its box", async () => {
  await mount(
    <DeviceProvider device="desktop">
      <Previewer files={[files[0]!]} index={0} onIndex={() => {}} onClose={() => {}} />
    </DeviceProvider>,
    async () => {
      const { box, moved } = boxOf("harbor-sunset.png")

      await doubleClick(box, 300, 150)
      assert.deepEqual(drawn(moved), { x: -150, y: 0, scale: 2.5 })

      await gesture(box, "pointerdown", { pointerId: 1, clientX: 300, clientY: 150 })
      await gesture(box, "pointermove", { pointerId: 1, clientX: 350, clientY: 150 })
      about(drawn(moved).x, -100)

      await gesture(box, "pointermove", { pointerId: 1, clientX: 3300, clientY: 150 })
      assert.equal(drawn(moved).x, 300, "the picture stops at the box's edge")
      await gesture(box, "pointerup", { pointerId: 1, clientX: 3300, clientY: 150 })

      await doubleClick(box, 200, 150)
      assert.deepEqual(
        drawn(moved),
        { x: 0, y: 0, scale: 1 },
        "a double click while zoomed goes back to whole",
      )
    },
  )
})

test("two fingers pinch the picture", async () => {
  await mount(
    <DeviceProvider device="desktop">
      <Previewer files={[files[0]!]} index={0} onIndex={() => {}} onClose={() => {}} />
    </DeviceProvider>,
    async () => {
      const { box, moved } = boxOf("harbor-sunset.png")
      await gesture(box, "pointerdown", { pointerId: 11, clientX: 150, clientY: 150 })
      await gesture(box, "pointerdown", { pointerId: 12, clientX: 250, clientY: 150 })
      await gesture(box, "pointermove", { pointerId: 11, clientX: 100, clientY: 150 })
      about(drawn(moved).scale, 1.5)
      await gesture(box, "pointermove", { pointerId: 12, clientX: 300, clientY: 150 })
      about(drawn(moved).scale, 2)
      await gesture(box, "pointerup", { pointerId: 11, clientX: 100, clientY: 150 })
      await gesture(box, "pointerup", { pointerId: 12, clientX: 300, clientY: 150 })
    },
  )
})

test("the next picture opens whole", async () => {
  await mount(
    <DeviceProvider device="desktop">
      <TwoPictures />
    </DeviceProvider>,
    async () => {
      const first = boxOf("harbor-sunset.png")
      await doubleClick(first.box, 300, 150)
      about(drawn(first.moved).scale, 2.5)

      await click(find('[role="dialog"] ul button[aria-label="map.png"]'))
      const second = boxOf("map.png")
      assert.deepEqual(drawn(second.moved), { x: 0, y: 0, scale: 1 })
    },
  )
})

test("a picture shows a simple tile gallery, with no tabs, no heading and a where - shape - size line", async () => {
  await mount(
    <DeviceProvider device="desktop">
      <TwoPictures />
    </DeviceProvider>,
    async () => {
      assert.equal(find('[role="tab"]'), null, "no tabs on a picture")
      assert.equal(find('[role="dialog"] dl'), null, "no details rows")
      const head = find('[role="dialog"] header')?.textContent ?? ""
      assert.ok(
        head.includes("site/assets - 300 × 200 - 1.8 MB"),
        `the line under the name reads where - shape - size, got “${head}”`,
      )
      assert.equal(
        (find('[role="dialog"]')?.textContent ?? "").includes("Same chat"),
        false,
        "no Same chat heading above the gallery",
      )
      const list = find('[role="dialog"] ul') as HTMLUListElement
      assert.ok(list, "the Same chat gallery is drawn")
      assert.equal(list.getAttribute("aria-label"), "Same chat")
      assert.match(list.className, /snap-x snap-mandatory/)
      const items = list.querySelectorAll("li")
      assert.equal(items.length, 2)
      for (const item of items) assert.match(item.className, /shrink-0 snap-start snap-always/)
      for (const tile of list.querySelectorAll("button"))
        assert.match(tile.className, /\bsize-28\b/, "every tile is a fixed size")
      assert.ok(list.querySelector('button[aria-label="map.png"]'), "the chat's other picture is listed")
      assert.equal(
        list.querySelector('[aria-current="true"]')?.getAttribute("aria-label"),
        "harbor-sunset.png",
      )
      await click(list.querySelector('button[aria-label="map.png"]'))
      assert.ok(find('[role="dialog"] img[alt="map.png"]'), "tapping one opens it here")
    },
  )
})

test("the same chat gallery opens on the open picture and follows a tile tap", async () => {
  const was = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetLeft")
  Object.defineProperty(HTMLElement.prototype, "offsetLeft", {
    configurable: true,
    get() {
      const parent = this.parentElement
      return parent?.tagName === "UL" ? [...parent.children].indexOf(this) * 120 : 0
    },
  })
  try {
    await mount(
      <DeviceProvider device="desktop">
        <TwoPictures from={1} />
      </DeviceProvider>,
      async () => {
        const list = find('[role="dialog"] ul') as HTMLUListElement
        assert.equal(list.scrollLeft, 120, "the gallery starts scrolled to the opened picture")
        await click(find('[role="dialog"] ul button[aria-label="harbor-sunset.png"]'))
        assert.equal(list.scrollLeft, 0, "stepping to the other file scrolls the gallery with it")
      },
    )
  } finally {
    if (was) Object.defineProperty(HTMLElement.prototype, "offsetLeft", was)
    else delete (HTMLElement.prototype as { offsetLeft?: number }).offsetLeft
  }
})

test("a picture alone still shows its tile gallery and where - shape - size line", async () => {
  await mount(
    <DeviceProvider device="desktop">
      <Previewer files={[files[0]!]} index={0} onIndex={() => {}} onClose={() => {}} />
    </DeviceProvider>,
    async () => {
      assert.equal(find('[role="tab"]'), null, "no tab for one file")
      const list = find('[role="dialog"] ul') as HTMLUListElement
      assert.ok(list, "the gallery is drawn for one file too")
      const tiles = list.querySelectorAll("button")
      assert.equal(tiles.length, 1)
      assert.match(tiles[0]?.className ?? "", /\bsize-28\b/, "a single tile stays the fixed size")
      assert.equal(tiles[0]?.getAttribute("aria-label"), "harbor-sunset.png")
      const head = find('[role="dialog"] header')?.textContent ?? ""
      assert.ok(head.includes("site/assets - 300 × 200 - 1.8 MB"), `got “${head}”`)
    },
  )
})

test("a phone sheet has no Close cross and is dismissed by its scrim", async () => {
  let closed = 0
  await mount(
    <DeviceProvider device="phone">
      <Previewer
        files={[files[0]!]}
        index={0}
        onIndex={() => {}}
        onClose={() => {
          closed += 1
        }}
        onQuote={() => {}}
      />
    </DeviceProvider>,
    async () => {
      assert.ok(find('button[aria-label="Quote in chat"]'), "the quote button takes the room")
      assert.equal(find('button[aria-label="Close"]'), null, "no cross on the sheet")
      await click(find(".m-scrim"))
      assert.equal(closed, 1, "the scrim still dismisses the sheet")
    },
  )
  await mount(
    <DeviceProvider device="desktop">
      <Previewer files={[files[0]!]} index={0} onIndex={() => {}} onClose={() => {}} />
    </DeviceProvider>,
    async () => {
      assert.ok(find('button[aria-label="Close"]'), "the wide panel keeps its Close")
    },
  )
})

test("a drag in the phone sheet's body belongs to the content, not the sheet swipe", async () => {
  await mount(
    <DeviceProvider device="phone">
      <Previewer files={[files[0]!]} index={0} onIndex={() => {}} onClose={() => {}} />
    </DeviceProvider>,
    async () => {
      const dialog = find('[role="dialog"]')
      const head = dialog?.querySelector("header") as HTMLElement | null
      if (!head) return assert.fail("the phone sheet draws its header")
      assert.equal(
        head.getAttribute("data-base-ui-swipe-ignore"),
        null,
        "the header keeps the sheet's downward swipe",
      )
      assert.ok(
        head.nextElementSibling?.hasAttribute("data-base-ui-swipe-ignore"),
        "the body below the header opts out of the sheet swipe",
      )
    },
  )
})

test("the quote button is in the header only when the screen can take a quoted file", async () => {
  let quoted = 0
  await mount(
    <DeviceProvider device="desktop">
      <Previewer
        files={[files[0]!]}
        index={0}
        onIndex={() => {}}
        onClose={() => {}}
        onQuote={() => {
          quoted += 1
        }}
      />
    </DeviceProvider>,
    async () => {
      assert.equal(find('[role="dialog"] textarea'), null, "no bottom composer")
      const quote = find('[role="dialog"] button[aria-label="Quote in chat"]')
      if (!quote) return assert.fail("the quote button is drawn")
      assert.ok(quote.querySelector("svg.lucide-at-sign"), "the quote button wears the at-sign glyph")
      assert.equal(quote.querySelector("svg.lucide-quote"), null, "the quote glyph is gone")
      await click(quote)
      assert.equal(quoted, 1)
    },
  )
  await mount(
    <DeviceProvider device="desktop">
      <Previewer files={[files[0]!]} index={0} onIndex={() => {}} onClose={() => {}} />
    </DeviceProvider>,
    async () => {
      assert.equal(find('button[aria-label="Quote in chat"]'), null)
    },
  )
})

test("the header trades the file arrows for a Download button that saves the picture", async () => {
  const realFetch = globalThis.fetch
  const make = URL.createObjectURL
  const anchorProto = Object.getPrototypeOf(document.createElement("a")) as HTMLAnchorElement
  const wasClick = anchorProto.click
  const asked: string[] = []
  const saved: { name?: string; blob?: Blob } = {}
  URL.createObjectURL = ((value: Blob) => {
    saved.blob = value
    return "blob:saved"
  }) as typeof URL.createObjectURL
  anchorProto.click = function (this: HTMLAnchorElement) {
    saved.name = this.download
  }
  let signal: AbortSignal | null | undefined
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    asked.push(String(url))
    signal = init?.signal
    return new Response("png bytes", { headers: { "Content-Type": "image/png" } })
  }) as typeof fetch
  try {
    await mount(
      <DeviceProvider device="desktop">
        <TwoPictures />
      </DeviceProvider>,
      async () => {
        const dialog = find('[role="dialog"]')
        assert.equal(
          dialog?.querySelector('button[aria-label="Previous file"]'),
          null,
          "the previous arrow is gone",
        )
        assert.equal(
          dialog?.querySelector('button[aria-label="Next file"]'),
          null,
          "the next arrow is gone",
        )
        const button = dialog?.querySelector('header button[aria-label="Download"]')
        if (!button) return assert.fail("the header draws a Download button")
        await click(button)
        await until(
          () => saved.name === "harbor-sunset.png",
          "the picture saves under its own name",
        )
        assert.deepEqual(asked, [PICTURE], "the picture's own address is read")
        assert.ok(signal, "the read carries a timeout signal")
        assert.equal(saved.blob?.type, "image/png", "the blob keeps the picture's type")
      },
    )
    const unready: PreviewFile[] = [
      { ...files[0]!, loading: true },
      { ...files[0]!, failed: "Couldn’t reach Hermes’s host." },
    ]
    for (const one of unready) {
      await mount(
        <DeviceProvider device="desktop">
          <Previewer files={[one]} index={0} onIndex={() => {}} onClose={() => {}} />
        </DeviceProvider>,
        async () => {
          assert.equal(
            find('button[aria-label="Download"]'),
            null,
            "no Download while the file is not ready",
          )
        },
      )
    }
  } finally {
    globalThis.fetch = realFetch
    URL.createObjectURL = make
    anchorProto.click = wasClick
  }
})

test("a note downloads its read words without asking the host", async () => {
  const realFetch = globalThis.fetch
  const make = URL.createObjectURL
  const anchorProto = Object.getPrototypeOf(document.createElement("a")) as HTMLAnchorElement
  const wasClick = anchorProto.click
  let asked = 0
  const saved: { name?: string; blob?: Blob } = {}
  URL.createObjectURL = ((value: Blob) => {
    saved.blob = value
    return "blob:saved"
  }) as typeof URL.createObjectURL
  anchorProto.click = function (this: HTMLAnchorElement) {
    saved.name = this.download
  }
  globalThis.fetch = (async () => {
    asked += 1
    throw new Error("no host ask")
  }) as typeof fetch
  try {
    await mount(
      <DeviceProvider device="desktop">
        <Previewer files={[note]} index={0} onIndex={() => {}} onClose={() => {}} />
      </DeviceProvider>,
      async () => {
        await click(find('[role="dialog"] button[aria-label="Download"]'))
        await until(() => saved.name === "launch-plan.md", "the note saves under its own name")
        assert.equal(asked, 0, "the note's words are already in hand")
        assert.equal(saved.blob?.type, "text/markdown", "the note keeps its markdown type")
      },
    )
  } finally {
    globalThis.fetch = realFetch
    URL.createObjectURL = make
    anchorProto.click = wasClick
  }
})

test("an undrawable file offers Download once, in its header", async () => {
  await mount(
    <DeviceProvider device="desktop">
      <Previewer
        files={[
          {
            key: "backup",
            name: "site-backup.zip",
            type: "application/zip",
            src: "https://host.test/site-backup.zip",
          },
        ]}
        index={0}
        onIndex={() => {}}
        onClose={() => {}}
      />
    </DeviceProvider>,
    async () => {
      const dialog = find('[role="dialog"]')!
      assert.match(dialog.textContent ?? "", /The app can’t show this kind of file\./)
      const buttons = [...dialog.querySelectorAll("button")]
      assert.equal(
        buttons.filter((one) => one.getAttribute("aria-label") === "Download").length,
        1,
        "one Download button",
      )
      assert.ok(
        dialog.querySelector('header button[aria-label="Download"]'),
        "it sits in the header",
      )
      assert.equal(
        buttons.filter((one) => one.textContent?.trim() === "Download").length,
        0,
        "the body has no second Download",
      )
    },
  )
})
