import { openPlaceWriter } from "./place-writer-kit"
/**
 * Shelf with a real bot: the host's shelf on the home (the pick for your time, what was just saved,
 * everything by kind), an item's page with why it was saved and what the host read, the fixes for
 * one it couldn't read, and only what the host offers: Ask needs `shelf_ask`, the place `shelf`.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { db, type Profile } from "@/lib/db"
import { BotHubScreen } from "@/screens/bot-hub"

import { click, find, installViewTransitions, mount, settle, until } from "./component-kit"

const T = Date.now()
const profile = (base: string): Profile => ({
  id: "p1",
  name: "Hermes",
  baseUrl: `https://${base}.invalid/v1`,
  apiKey: "own",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
})

const item = (more: Record<string, unknown>) => ({
  id: "a1",
  bot: "default",
  saved_by: "you",
  how: "share",
  kind: "read",
  url: "https://inkandswitch.com/local-first",
  file_name: null,
  source: "inkandswitch.com",
  title: "Local-first software",
  why: "For the sync rewrite",
  take: "Keep the data on the device, sync as a bonus.",
  summary: "An essay on apps that work offline and sync when they can.",
  points: ["CRDTs merge without a server"],
  tags: ["sync"],
  note: null,
  minutes: 25,
  state: "ready",
  step: null,
  error: null,
  done: false,
  later_until: null,
  unread: true,
  session_id: null,
  created_at: T - 3 * 86_400_000,
  updated_at: T - 3 * 86_400_000,
  parts: 2,
  ...more,
})
const READY = item({})
const READING = item({
  id: "b1",
  title: "Agent tool design",
  state: "reading",
  step: "reading",
  created_at: T - 60_000,
  parts: 0,
})
const FAILED = item({
  id: "x1",
  title: "Paywalled post",
  source: "medium.com",
  state: "failed",
  error: "The page asked for a sign-in.",
  bot: "scribe",
  saved_by: "bot",
  parts: 0,
})
const WORDS = item({
  id: "w1",
  title: "Idea for the sync rewrite",
  url: null,
  source: "",
  how: "paste",
  parts: 1,
})
const DETAIL = {
  ...READY,
  parts: [
    { n: 0, title: "CRDTs as a foundation", minutes: 12 },
    { n: 1, title: "How syncing works", minutes: 13 },
  ],
  used: [{ session_id: "s9", bot: "default", at: T - 86_400_000 }],
}

const main = () => find("main")?.textContent ?? ""
const button = (words: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === words) ?? null

type Wrote = { url: string; body: unknown }[]

function host(features: string[], wrote: Wrote) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const at = url.indexOf("/api/plugins/gots")
    const path = at >= 0 ? url.slice(at + "/api/plugins/gots".length) : new URL(url).pathname
    if (init?.method === "POST" && init.body instanceof Blob) {
      // A file goes up as it is, with its name and why in the address.
      const file = init.body
      wrote.push({ url: path, body: { bytes: await file.text(), type: file.type } })
      return new Response(JSON.stringify({ item: { ...READY, id: "f1", url: null } }))
    }
    if (init?.method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>
      wrote.push({ url: path, body })
      if (path === "/shelf/ask")
        return new Response(
          JSON.stringify({
            ask: {
              id: "q1",
              question: body.question,
              state: "ready",
              answer: {
                text: "Keep the data on the device.",
                used: [
                  // Parts from 0: the first one counts too.
                  { id: "a1", title: "Local-first software", kind: "read", source: "", part: 0 },
                ],
                searched: 3,
              },
              error: null,
            },
          }),
          { status: 202 },
        )
      return new Response(JSON.stringify({ item: { ...READY, ...body, unread: false } }))
    }
    if (path === "/info") return new Response(JSON.stringify({ features }))
    if (path === "/shelf")
      return new Response(
        JSON.stringify({
          items: url.includes("words.invalid") ? [WORDS] : [READING, READY, FAILED],
          unavailable: null,
        }),
      )
    if (path === "/shelf/a1") return new Response(JSON.stringify({ item: DETAIL }))
    if (path === "/shelf/asks/q1")
      return new Response(
        JSON.stringify({
          ask: {
            id: "q1",
            question: "What did I save on sync?",
            state: "ready",
            answer: {
              text: "Keep the data on the device.",
              used: [{ id: "a1", title: "Local-first software", kind: "read", source: "", part: 0 }],
              searched: 3,
            },
            error: null,
          },
        }),
      )
    if (path === "/shelf/x1") return new Response(JSON.stringify({ item: FAILED }))
    if (path === "/shelf/w1") return new Response(JSON.stringify({ item: { ...WORDS, parts: [] } }))
    return new Promise(() => undefined)
  }) as typeof fetch
}

async function on(address: string, run: () => Promise<void>) {
  await mount(
    <MemoryRouter initialEntries={[address]}>
      <Routes>
        <Route path="/bot/:botId/*" element={<BotHubScreen />} />
      </Routes>
    </MemoryRouter>,
    run,
  )
}

async function withHost(base: string, features: string[], run: (wrote: Wrote) => Promise<void>) {
  const wrote: Wrote = []
  const realFetch = globalThis.fetch
  globalThis.fetch = host(features, wrote)
  try {
    await db.profiles.bulkPut([profile(base)])
    await run(wrote)
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
    localStorage.clear()
  }
}

const settled = async () => {
  for (let i = 0; i < 4; i++) await settle()
}

test("Shelf draws the pick for your time, what was just saved and everything ready", async () => {
  await withHost("home", ["shelf"], async () => {
    await on("/bot/p1/shelf", async () => {
      await settled()
      assert.match(main(), /1 saved · 1 unread/)
      const just = find('section[aria-label="Just saved"]')?.textContent ?? ""
      assert.match(just, /Agent tool design.*Reading…/)
      assert.match(just, /Paywalled post.*Couldn’t read it/)
      assert.match(
        find('section[aria-label="Everything saved"]')?.textContent ?? "",
        /Local-first software/,
      )
      await openPlaceWriter()
      // No shelf_ask: the row offers Save and Upload, with no Ask.
      const startChoices = [
        ...document.querySelectorAll(
          '[role="radiogroup"][aria-label="What to start"] [role="radio"]',
        ),
      ].map((b) => b.textContent?.trim())
      assert.deepEqual(startChoices, ["Save", "Upload"])
      assert.ok(find('textarea[aria-label="Save to Shelf"]'))
      await click(find('button[aria-label="Back to Shelf"]'))
      await settled()
      await click(button("30 min"))
      assert.match(
        find('section[aria-label="Got some time?"]')?.textContent ?? "",
        /Local-first software/,
      )
    })
  })
})

test("a host without Shelf says to update its plugin", async () => {
  await withHost("none", [], async () => {
    await on("/bot/p1/shelf", async () => {
      await settled()
      assert.match(main(), /doesn’t have Shelf yet/)
    })
  })
})

test("an item's page shows why it was saved, its parts and the chat it was used in", async () => {
  await withHost("page", ["shelf"], async (wrote) => {
    await on("/bot/p1/shelf/a1", async () => {
      await settled()
      assert.match(main(), /For the sync rewrite/)
      assert.match(main(), /How syncing works/)
      assert.match(main(), /A chat with Hermes/)
      // Opened unread, it's read now.
      assert.deepEqual(
        wrote.find((w) => w.url === "/shelf/a1"),
        { url: "/shelf/a1", body: { opened: true } },
      )
    })
  })
})

test("an item header's coin opens the bot profile with the face morph", async () => {
  const vt = installViewTransitions()
  try {
    await withHost("coin", ["shelf"], async () => {
      await on("/bot/p1/shelf/a1", async () => {
        await settled()
        const coin = find('button[aria-label="Hermes’s profile"]')
        assert.ok(coin, "the item header's coin is a profile button")
        assert.ok(coin.querySelector("[data-bot-face]"), "the coin is the face morph source")
        await click(coin)
        await settle()
        assert.ok(find('[aria-label="Profile sections"]'), "the profile opens")
        assert.equal(document.documentElement.dataset.morph, "face", "the move is a face morph")
        assert.equal(document.documentElement.dataset.morphDir, "forward", "forward opens it")
        await vt.endAll()
        assert.equal(document.documentElement.dataset.morph, undefined, "the flag clears")
      })
    })
  } finally {
    vt.restore()
  }
})

test("a phone Shelf answer header keeps one face and its coin opens the profile", async () => {
  const vt = installViewTransitions()
  try {
    await withHost("answer", ["shelf", "shelf_ask"], async () => {
      await on("/bot/p1/shelf?ask=q1", async () => {
        await until(
          () => /Keep the data on the device/.test(main()),
          "the answer page draws its answer",
        )
        assert.equal(
          document.querySelectorAll("[data-bot-face]").length,
          1,
          "the phone answer page draws one face for the morph",
        )
        const coin = find('button[aria-label="Hermes’s profile"]')
        assert.ok(coin, "the answer header's coin is a profile button")
        assert.ok(coin.querySelector("[data-bot-face]"), "the coin is the face morph source")
        await click(coin)
        await settle()
        assert.ok(find('[aria-label="Profile sections"]'), "the profile opens")
        assert.equal(document.documentElement.dataset.morph, "face", "the move is a face morph")
        assert.equal(document.documentElement.dataset.morphDir, "forward", "forward opens it")
        await vt.endAll()
        assert.equal(document.documentElement.dataset.morph, undefined, "the flag clears")
      })
    })
  } finally {
    vt.restore()
  }
})

test("saved words have nothing to open, so their page has no Open", async () => {
  await withHost("words", ["shelf"], async () => {
    await on("/bot/p1/shelf/w1", async () => {
      await settled()
      assert.match(main(), /Idea for the sync rewrite/)
      const done = button("Done")
      assert.ok(done)
      assert.deepEqual(
        [...(done.parentElement?.querySelectorAll("button") ?? [])].map((b) => b.textContent),
        ["Ask", "Done"],
      )
    })
  })
})

test("one it couldn't read offers to paste, keep the link or try again", async () => {
  await withHost("failed", ["shelf"], async (wrote) => {
    await on("/bot/p1/shelf/x1", async () => {
      await settled()
      assert.match(main(), /Scribe/)
      await click(button("Try again"))
      await settled()
      assert.equal(wrote.at(-1)?.url, "/shelf/x1/retry")
    })
  })
})

test("a host that answers from the shelf names what it used", async () => {
  await withHost("ask", ["shelf", "shelf_ask"], async (wrote) => {
    await on("/bot/p1/shelf", async () => {
      await settled()
      await openPlaceWriter()
      const box = find('textarea[aria-label="Ask your shelf"]')
      if (!(box instanceof HTMLTextAreaElement)) assert.fail("the box is on screen")
      assert.equal(box.placeholder, "Ask what you saved…")
      await typeInto(box, "What did I save on sync?")
      await click(find('form button[type="submit"]'))
      await settled()
      assert.deepEqual(wrote.at(-1), {
        url: "/shelf/ask",
        body: { question: "What did I save on sync?" },
      })
      assert.match(main(), /Searched 3 · used 1/)
      assert.match(main(), /Local-first software · Part: 1/)
    })
  })
})

test("a link shared from another app saves to the shelf on a host that has it", async () => {
  const { receiveShare } = await import("@/lib/share")
  const { ShareScreen } = await import("@/screens/share-screen")
  await withHost("share", ["shelf"], async (wrote) => {
    receiveShare({
      id: "sh1",
      title: "Local-first software",
      links: ["https://inkandswitch.com/local-first"],
      files: [],
      refused: [],
    })
    await mount(
      <MemoryRouter initialEntries={["/share"]}>
        <Routes>
          <Route path="/share" element={<ShareScreen />} />
          <Route path="/bot/:botId/*" element={<p>hub</p>} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settled()
        assert.ok(find('section[aria-label="Save to Shelf"]'))
        await click(find('section[aria-label="Save to Shelf"] button'))
        await settled()
        assert.deepEqual(wrote.at(-1), {
          url: "/shelf",
          body: {
            url: "https://inkandswitch.com/local-first",
            title: "Local-first software",
            why: "",
            how: "share",
          },
        })
        assert.match(document.body.textContent ?? "", /hub/)
      },
    )
  })
})

test("a link shared with a file goes to a chat, so neither is lost", async () => {
  const { receiveShare } = await import("@/lib/share")
  const { ShareScreen } = await import("@/screens/share-screen")
  await withHost("both", ["shelf"], async () => {
    receiveShare({
      id: "sh2",
      title: "Notes",
      links: ["https://inkandswitch.com/local-first"],
      files: [new File(["x"], "notes.pdf", { type: "application/pdf" })],
      refused: [],
    })
    await mount(
      <MemoryRouter initialEntries={["/share"]}>
        <Routes>
          <Route path="/share" element={<ShareScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settled()
        assert.equal(find('section[aria-label="Save to Shelf"]'), null)
      },
    )
  })
})

async function shared(share: { id: string; title: string; text?: string; files: File[] }) {
  const { receiveShare } = await import("@/lib/share")
  const { ShareScreen } = await import("@/screens/share-screen")
  receiveShare({ links: [], refused: [], ...share })
  return (run: () => Promise<void>) =>
    mount(
      <MemoryRouter initialEntries={["/share"]}>
        <Routes>
          <Route path="/share" element={<ShareScreen />} />
          <Route path="/bot/:botId/*" element={<p>hub</p>} />
        </Routes>
      </MemoryRouter>,
      run,
    )
}

test("a file shared from another app goes up to the shelf as it is", async () => {
  await withHost("sharefile", ["shelf"], async (wrote) => {
    const draw = await shared({
      id: "sh3",
      title: "Notes",
      files: [new File(["# Notes"], "notes.md", { type: "text/markdown" })],
    })
    await draw(async () => {
      await settled()
      await click(find('section[aria-label="Save to Shelf"] button'))
      await settled()
      assert.deepEqual(wrote.at(-1), {
        url: "/shelf/upload?name=notes.md",
        body: { bytes: "# Notes", type: "text/markdown" },
      })
      assert.match(document.body.textContent ?? "", /hub/)
    })
  })
})

test("words shared from another app save as words", async () => {
  await withHost("sharewords", ["shelf"], async (wrote) => {
    const draw = await shared({
      id: "sh4",
      title: "Idea",
      text: "Sync as a bonus, not the base",
      files: [],
    })
    await draw(async () => {
      await settled()
      await click(find('section[aria-label="Save to Shelf"] button'))
      await settled()
      assert.deepEqual(wrote.at(-1), {
        url: "/shelf",
        body: { text: "Sync as a bonus, not the base", title: "Idea", why: "", how: "share" },
      })
    })
  })
})

async function typeInto(box: Element | null, words: string) {
  assert.ok(box instanceof HTMLTextAreaElement || box instanceof HTMLInputElement)
  await act(async () => {
    const proto = box instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement
    Object.getOwnPropertyDescriptor(proto.prototype, "value")?.set?.call(box, words)
    box.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

test("Save on the home keeps a link, words or a file", async () => {
  await withHost("save", ["shelf"], async (wrote) => {
    await on("/bot/p1/shelf", async () => {
      await settled()
      await openPlaceWriter()
      const startRadio = (name: string) =>
        [
          ...document.querySelectorAll(
            '[role="radiogroup"][aria-label="What to start"] [role="radio"]',
          ),
        ].find((b) => b.textContent?.trim() === name) ?? null
      const save = () => click(find('form button[type="submit"]'))
      const box = () => find('textarea[aria-label="Save to Shelf"]') as HTMLTextAreaElement | null
      // Saved from the start page, the item opens in its place; Back is the list again.
      const opened = async () => {
        assert.equal(box(), null, "the start page has given way to the item")
        await click(find('button[aria-label="Back to Shelf"]'))
        await settled()
        await openPlaceWriter()
      }

      assert.ok(box())
      assert.equal(box()?.placeholder, "Paste a link or some words")
      await typeInto(box(), "https://example.com/a")
      await save()
      await settled()
      assert.deepEqual(wrote.filter((w) => w.url === "/shelf").at(-1), {
        url: "/shelf",
        body: { url: "https://example.com/a", why: "", how: "app" },
      })
      await opened()

      await typeInto(box(), "Ask Dana about the sync bug")
      await save()
      await settled()
      assert.deepEqual(wrote.filter((w) => w.url === "/shelf").at(-1), {
        url: "/shelf",
        body: { text: "Ask Dana about the sync bug", why: "", how: "app" },
      })
      await opened()

      await click(startRadio("Upload"))
      await settled()
      const upload = find('textarea[aria-label="Upload to Shelf"]')
      assert.equal(upload?.getAttribute("placeholder"), "A file, up to 10 MB")
      assert.ok(button("Choose"))
      // The row's Choose opens the picker inside its own tap and the start page behind it; the
      // file picked lands though the tap redrew the box it was opened from.
      await click(find('button[aria-label="Back to Shelf"]'))
      await settled()
      const rowChoose = [...document.querySelectorAll("[data-place-launcher] button")].find(
        (b) => b.textContent?.trim() === "Choose",
      )
      assert.ok(rowChoose, "the row's end control is Choose")
      // The picker the tap opened is the one the pick comes back on.
      let picker: HTMLInputElement | undefined
      const opens = HTMLInputElement.prototype.click
      HTMLInputElement.prototype.click = function (this: HTMLInputElement) {
        if (this.type === "file") picker = this
      }
      try {
        await click(rowChoose)
      } finally {
        HTMLInputElement.prototype.click = opens
      }
      assert.ok(picker, "the picker opens inside the tap")
      await until(() => Boolean(find("[data-start-coin]")), "the start page opens behind it")
      await settled()
      assert.ok(picker.isConnected, "the picker is still in the document")
      await act(async () => {
        Object.defineProperty(picker, "files", {
          configurable: true,
          value: [new File(["plan"], "plan.txt", { type: "text/plain" })],
        })
        picker.dispatchEvent(new Event("change", { bubbles: true }))
      })
      await settled()
      assert.deepEqual(
        wrote.find((w) => w.url === "/shelf/upload?name=plan.txt"),
        {
          url: "/shelf/upload?name=plan.txt",
          body: { bytes: "plan", type: "text/plain" },
        },
      )
      // The file opens as its item, read as it lands.
      assert.deepEqual(wrote.at(-1), { url: "/shelf/f1", body: { opened: true } })
    })
  })
})

test("Shelf keeps the typed words when the choice switches", async () => {
  await withHost("switch", ["shelf", "shelf_ask"], async () => {
    await on("/bot/p1/shelf", async () => {
      await settled()
      await openPlaceWriter()
      const radios = [
        ...document.querySelectorAll(
          '[role="radiogroup"][aria-label="What to start"] [role="radio"]',
        ),
      ]
      assert.deepEqual(
        radios.map((b) => b.textContent?.trim()),
        ["Ask", "Save", "Upload"],
      )
      await typeInto(find('textarea[aria-label="Ask your shelf"]'), "https://example.com/x")
      await click(radios[1])
      await settle()
      const saved = find('textarea[aria-label="Save to Shelf"]')
      if (!(saved instanceof HTMLTextAreaElement)) assert.fail("the save box is on screen")
      assert.equal(saved.value, "https://example.com/x")
    })
  })
})

const heading = () => {
  const h = find("main h1")
  if (!h) assert.fail("the page draws its heading")
  return { cls: h.className, parent: h.parentElement?.className ?? "" }
}
const HOME_HEADING = {
  cls: "truncate px-1 text-[22px] leading-tight font-semibold tracking-tight",
  parent: "min-w-0",
}

test("Shelf's heading is the shared home title while loading, loaded and missing", async () => {
  const seen: Record<string, { cls: string; parent: string }> = {}
  await withHost("heading-loaded", ["shelf"], async () => {
    await on("/bot/p1/shelf", async () => {
      await settled()
      seen.loaded = heading()
    })
  })
  await withHost("heading-missing", [], async () => {
    await on("/bot/p1/shelf", async () => {
      await settled()
      seen.missing = heading()
    })
  })
  const realFetch = globalThis.fetch
  globalThis.fetch = (() => new Promise(() => undefined)) as typeof fetch
  try {
    await db.profiles.bulkPut([profile("heading-loading")])
    await on("/bot/p1/shelf", async () => {
      await settled()
      seen.loading = heading()
      assert.match(
        find("main h1")?.parentElement?.textContent ?? "",
        /0 saved · 0 unread/,
        "the stats line sits in Shelf's header while loading",
      )
    })
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
    localStorage.clear()
  }
  for (const state of ["loading", "missing", "loaded"])
    assert.deepEqual(seen[state], HOME_HEADING, `${state} Shelf draws the shared heading`)
})

async function openShelfFile(fileName: string, contentType: string, body: string) {
  const realFetch = globalThis.fetch
  const opened: { url: string; target?: string; features?: string }[] = []
  const createdBlobs: Blob[] = []
  let downloads = 0
  const fileItem = item({
    id: "f1",
    url: null,
    file_name: fileName,
    title: fileName,
    state: "failed",
    parts: 0,
  })
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    const at = url.indexOf("/api/plugins/gots")
    const path = at >= 0 ? url.slice(at + "/api/plugins/gots".length) : new URL(url).pathname
    if (path === "/info") return new Response(JSON.stringify({ features: ["shelf"] }))
    if (path === "/shelf") return new Response(JSON.stringify({ items: [fileItem], unavailable: null }))
    if (path === "/shelf/f1") return new Response(JSON.stringify({ item: fileItem }))
    if (path === "/shelf/f1/file") {
      return new Response(body, { status: 200, headers: { "Content-Type": contentType } })
    }
    return new Response("{}", { status: 404 })
  }) as typeof fetch
  let iframeSandbox: string | null = null
  let hasImage = false
  try {
    await db.profiles.bulkPut([profile("shelf-xss")])
    await on("/bot/p1/shelf/f1", async () => {
      const realOpen = window.open
      const realCreateObjectURL = URL.createObjectURL
      const realRevokeObjectURL = URL.revokeObjectURL
      const realAnchorClick = window.HTMLAnchorElement.prototype.click
      window.open = ((url?: string | URL, target?: string, features?: string) => {
        opened.push({ url: String(url), target, features })
        return null
      }) as typeof window.open
      URL.createObjectURL = ((blob: Blob) => {
        createdBlobs.push(blob)
        return `blob:test-${createdBlobs.length}`
      }) as typeof URL.createObjectURL
      URL.revokeObjectURL = () => undefined
      window.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
        if (this.hasAttribute("download")) downloads += 1
        else realAnchorClick.call(this)
      }
      try {
        await settled()
        await click(button("Open the file"))
        await settle()
        await settle()
        iframeSandbox = document.querySelector("iframe")?.getAttribute("sandbox") ?? null
        hasImage = Boolean(document.querySelector('[role="dialog"] img'))
      } finally {
        window.open = realOpen
        URL.createObjectURL = realCreateObjectURL
        URL.revokeObjectURL = realRevokeObjectURL
        window.HTMLAnchorElement.prototype.click = realAnchorClick
      }
    })
  } finally {
    globalThis.fetch = realFetch
    await db.profiles.clear()
    localStorage.clear()
  }
  return { opened, createdBlobs, downloads, iframeSandbox, hasImage }
}

test("Shelf downloads XML instead of opening a same-origin blob tab", async () => {
  for (const [name, type] of [
    ["feed.xml", "text/xml"],
    ["feed.xml", "application/xml"],
  ]) {
    const result = await openShelfFile(
      name,
      type,
      `<x xmlns:h="http://www.w3.org/1999/xhtml"><h:script>alert(1)</h:script></x>`,
    )
    assert.equal(result.opened.length, 0, `${type} must never window.open`)
    assert.equal(result.downloads, 1, `${type} triggers a download`)
    assert.equal(result.createdBlobs.at(-1)?.type, "application/octet-stream")
  }
})

test("Shelf renders XHTML in a sandboxed iframe and parameterized SVG as an image", async () => {
  const xhtml = await openShelfFile(
    "evil.xhtml",
    "application/xhtml+xml",
    `<html xmlns="http://www.w3.org/1999/xhtml"><head></head><body><script>alert(1)</script></body></html>`,
  )
  assert.equal(xhtml.opened.length, 0)
  assert.equal(xhtml.iframeSandbox, "allow-scripts")

  const svg = await openShelfFile(
    "evil.svg",
    "image/svg+xml; charset=utf-8",
    `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`,
  )
  assert.equal(svg.opened.length, 0)
  assert.equal(svg.hasImage, true)
})

test("Shelf still opens PDFs in a new tab with normalized MIME type", async () => {
  const pdf = await openShelfFile("notes.pdf", "application/pdf; version=1.7", "%PDF-1.7")
  assert.equal(pdf.downloads, 0)
  assert.equal(pdf.opened.length, 1)
  assert.equal(pdf.opened[0].target, "_blank")
  assert.equal(pdf.opened[0].features, "noopener,noreferrer")
  assert.equal(pdf.createdBlobs[0]?.type, "application/pdf")
})

