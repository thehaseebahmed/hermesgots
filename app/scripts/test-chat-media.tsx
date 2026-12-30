/**
 * A reply's MEDIA tag draws the file it names through the chat's bot and opens it in the existing
 * Previewer, with the chat's other files a step away.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter, Route, Routes } from "react-router"

import { BotText } from "@/components/chat-parts"
import { db, type Conversation, type Profile } from "@/lib/db"
import { loadMedia } from "@/lib/media-url"
import { BotHubScreen } from "@/screens/bot-hub"
import { click, find, leave, mount, settle, until } from "./component-kit"

const HOST = "https://media-media.invalid"
const T = Date.now()

const profile: Profile = {
  id: "p1",
  name: "Hermes",
  baseUrl: `${HOST}/v1`,
  apiKey: "test-key",
  model: "",
  botId: "p1",
  createdAt: 1,
  updatedAt: 1,
}

const chat: Conversation = {
  id: "c1",
  profileId: "p1",
  hermesSessionId: "s1",
  title: "Chart",
  createdAt: T - 60_000,
  updatedAt: T - 1_000,
  changedAt: T - 1_000,
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

/** A host whose plugin signs both files, one picture and one PDF. */
function host() {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (url.endsWith("/health")) return json({ status: "ok" })
    if (url.endsWith("/info"))
      return json({ features: ["media", "media_url"], dictation: { ready: true } })
    if (url.endsWith("/runs/live")) return json({ sessions: {}, run_ids: {} })
    if (url.includes("/messages?"))
      return json({
        data: [
          { id: 1, role: "user", content: "Draw it", timestamp: 1 },
          {
            id: 2,
            role: "assistant",
            content: "Here:\n\nMEDIA:/tmp/chart.png\nMEDIA:/tmp/notes.pdf",
            finish_reason: "stop",
            timestamp: 2,
          },
        ],
      })
    if (url.endsWith("/agents")) return json({ agents: [] })
    if (url.includes("/queue")) return json({ items: [] })
    if (url.includes("/prs")) return json({ prs: {} })
    if (method === "POST" && url.endsWith("/media/url")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as { path?: string }
      const path = body.path ?? ""
      const picture = path.endsWith(".png")
      return json({
        url: `${HOST}/media?path=${encodeURIComponent(path)}`,
        type: picture ? "image/png" : "application/pdf",
        size: 1200,
        expires: Math.floor(Date.now() / 1000) + 600,
      })
    }
    return json({}, 404)
  }) as typeof fetch
}

const GALLERY = ["/tmp/gallery-one.png", "/tmp/gallery-two.png", "/tmp/gallery-three.png"]

/** A host that signs three pictures and serves their bytes, while it is not away. */
function galleryHost(state: { offline: boolean }, asked: string[]) {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? "GET"
    if (url.endsWith("/health")) return json({ status: "ok" })
    if (url.endsWith("/info"))
      return json({ features: ["media", "media_url"], dictation: { ready: true } })
    if (url.endsWith("/runs/live")) return json({ sessions: {}, run_ids: {} })
    if (url.includes("/messages?"))
      return json({
        data: [
          { id: 1, role: "user", content: "Draw three", timestamp: 1 },
          {
            id: 2,
            role: "assistant",
            content: `Here:\n\n${GALLERY.map((path) => `MEDIA:${path}`).join("\n")}`,
            finish_reason: "stop",
            timestamp: 2,
          },
        ],
      })
    if (url.endsWith("/agents")) return json({ agents: [] })
    if (url.includes("/queue")) return json({ items: [] })
    if (url.includes("/prs")) return json({ prs: {} })
    if (method === "POST" && url.endsWith("/media/url")) {
      if (state.offline) return json({ error: "The host is away." }, 503)
      const body = JSON.parse(String(init?.body ?? "{}")) as { path?: string }
      const path = body.path ?? ""
      asked.push(path)
      return json({
        url: `${HOST}/media?path=${encodeURIComponent(path)}&mint=${asked.length}`,
        type: "image/png",
        size: 9,
        expires: Math.floor(Date.now() / 1000) + 600,
      })
    }
    if (method === "GET" && url.includes("/media?")) {
      if (state.offline) return json({ error: "The host is away." }, 503)
      return new Response("png bytes", {
        headers: { "Content-Type": "image/png", "Content-Length": "9" },
      })
    }
    return json({}, 404)
  }) as typeof fetch
}

async function seedGallery() {
  await db.conversations.clear()
  await db.profiles.clear()
  await db.profiles.put(profile)
  await db.conversations.put(chat)
}

const chatScreen = (
  <MemoryRouter initialEntries={["/bot/p1/threads/c1"]}>
    <Routes>
      <Route path="/bot/:botId/*" element={<BotHubScreen />} />
    </Routes>
  </MemoryRouter>
)

const galleryTiles = () => document.querySelectorAll('[aria-label^="Open gallery-"] img').length

test("the Same chat grid draws every picture without a click", async () => {
  const realFetch = globalThis.fetch
  const state = { offline: false }
  const asked: string[] = []
  globalThis.fetch = galleryHost(state, asked)
  await seedGallery()
  try {
    await mount(chatScreen, async () => {
      await settle()
      await until(() => galleryTiles() === 3, "the three chat tiles draw")
      await click(find('[aria-label="Open gallery-one.png"]'))
      await until(
        () => document.querySelectorAll('[role="dialog"] ul img').length === 3,
        "the Same chat grid draws a thumbnail for each picture without a click each",
      )
    })
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
    try {
      await db.mediaCache.clear()
    } catch {
      // The table may not exist before the cache's own version.
    }
  }
})

test("returning to a chat draws its pictures with no waiting state and no sign ask", async () => {
  const realFetch = globalThis.fetch
  const make = URL.createObjectURL
  const revoke = URL.revokeObjectURL
  let made = 0
  URL.createObjectURL = () => `blob:photo-${++made}`
  URL.revokeObjectURL = () => {}
  const state = { offline: false }
  const asked: string[] = []
  globalThis.fetch = galleryHost(state, asked)
  await seedGallery()
  try {
    await mount(chatScreen, async () => {
      await settle()
      await until(() => galleryTiles() === 3, "the three chat tiles draw")
      for (const img of document.querySelectorAll('[aria-label^="Open gallery-"] img'))
        await act(async () => {
          img.dispatchEvent(new Event("load"))
        })
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50))
      })
    })
    state.offline = true
    const before = asked.length
    await mount(chatScreen, async () => {
      await settle()
      await until(() => galleryTiles() === 3, "the device's copies draw the tiles")
      assert.equal(document.querySelectorAll('[aria-busy="true"]').length, 0, "no tile waits")
      for (const img of document.querySelectorAll('[aria-label^="Open gallery-"] img'))
        assert.match(img.getAttribute("src") ?? "", /^blob:/, "drawn from the device's own copy")
      assert.equal(asked.length, before, "the host signs none of them again")
      await click(find('[aria-label="Open gallery-one.png"]'))
      await until(
        () => Boolean(document.querySelector('[role="dialog"] img[alt="gallery-one.png"]')),
        "the Previewer draws the picture at once",
      )
      assert.match(
        document.querySelector('[role="dialog"] img[alt="gallery-one.png"]')?.getAttribute("src") ??
          "",
        /^blob:/,
        "the Previewer draws it from the device's own copy",
      )
      assert.equal(
        document.querySelectorAll('[role="dialog"] [data-slot="spinner"]').length,
        0,
        "no spinner waits on the host",
      )
      assert.equal(asked.length, before, "and the Previewer asks the host for nothing")
    })
  } finally {
    URL.createObjectURL = make
    URL.revokeObjectURL = revoke
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
    try {
      await db.mediaCache.clear()
    } catch {
      // The table may not exist before the cache's own version.
    }
  }
})

test("a signed URL is asked for once, and a spent one is minted again", async () => {
  const realFetch = globalThis.fetch
  let expires = Math.floor(Date.now() / 1000) + 600
  let asked = 0
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    if (String(input).endsWith("/media/url")) {
      asked += 1
      return json({
        url: `${HOST}/media?mint=${asked}`,
        type: "image/png",
        expires,
      })
    }
    return json({}, 404)
  }) as typeof fetch
  const host = { baseUrl: `${HOST}/v1`, apiKey: "key" }
  try {
    const [first, second] = await Promise.all([
      loadMedia(host, "/tmp/asked-once.png"),
      loadMedia(host, "/tmp/asked-once.png"),
    ])
    assert.equal(first.url, second.url, "two asks share one mint")
    assert.equal(asked, 1, "the host is asked once")
    expires = Math.floor(Date.now() / 1000) - 10
    const stale = await loadMedia(host, "/tmp/spent.png")
    const fresh = await loadMedia(host, "/tmp/spent.png")
    assert.notEqual(stale.url, fresh.url, "a spent URL is minted again")
    assert.equal(asked, 3, "one mint for the stale URL and one for the new")
  } finally {
    globalThis.fetch = realFetch
  }
})

test("a picture that failed draws once the host answers again", async () => {
  const realFetch = globalThis.fetch
  const make = URL.createObjectURL
  const revoke = URL.revokeObjectURL
  let made = 0
  URL.createObjectURL = () => `blob:photo-${++made}`
  URL.revokeObjectURL = () => {}
  const state = { offline: true }
  const asked: string[] = []
  globalThis.fetch = galleryHost(state, asked)
  await seedGallery()
  await db.profiles.put({ ...profile, baseUrl: "https://reopen-media.invalid/v1" })
  try {
    await mount(chatScreen, async () => {
      await settle()
      await until(() => Boolean(find('[aria-label="Open gallery-one.png"]')), "the tile's row")
      await click(find('[aria-label="Open gallery-one.png"]'))
      await until(
        () =>
          (document.querySelector('[role="dialog"]')?.textContent ?? "").includes(
            "The host is away.",
          ),
        "the Previewer says the host is away",
      )
      await click(find(".m-scrim"))
      await leave()
      state.offline = false
      await click(find('[aria-label="Open gallery-one.png"]'))
      await until(
        () => Boolean(document.querySelector('[role="dialog"] img[alt="gallery-one.png"]')),
        "the picture draws once the host answers",
      )
      assert.equal(
        (document.querySelector('[role="dialog"]')?.textContent ?? "").includes(
          "The host is away.",
        ),
        false,
        "the old failure is gone",
      )
    })
  } finally {
    URL.createObjectURL = make
    URL.revokeObjectURL = revoke
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
    try {
      await db.mediaCache.clear()
    } catch {
      // The table may not exist before the cache's own version.
    }
  }
})

test("a reply's MEDIA tag draws the file and opens the Previewer", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = host()
  await db.conversations.clear()
  await db.profiles.clear()
  await db.profiles.put(profile)
  await db.conversations.put(chat)
  try {
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/threads/c1"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await settle()
        await until(() => Boolean(find('[aria-label="Open chart.png"]')), "the picture's cell")
        assert.ok(find('[aria-label="Open notes.pdf"]'), "the PDF's row")
        assert.equal(
          (find('[role="log"]')?.textContent ?? "").includes("MEDIA:"),
          false,
          "no tag is left as text",
        )

        await click(find('[aria-label="Open chart.png"]'))
        await until(
          () => Boolean(document.querySelector('[role="dialog"] img[alt="chart.png"]')),
          "a tap opens the Previewer on the picture",
        )
        assert.ok(
          document.querySelector('[role="dialog"] ul[aria-label="Same chat"]'),
          "with both chat files in the gallery",
        )
        assert.equal(
          (document.querySelector('[role="dialog"]')?.textContent ?? "").includes("Same chat"),
          false,
          "no Same chat heading above the gallery",
        )
        assert.equal(document.querySelector('[role="dialog"] textarea'), null, "no bottom composer")
        await click(find('[role="dialog"] button[aria-label="Quote in chat"]'))
        await until(
          () => Boolean(find('ul[aria-label="Files in your message"]')),
          "quoting puts the file in the chat composer",
        )
        assert.match(
          find('ul[aria-label="Files in your message"]')?.textContent ?? "",
          /chart\.png/,
          "the quoted picture waits in the box",
        )
        await until(() => !document.querySelector('[role="dialog"]'), "the sheet closes")
        await leave()

        await click(find('[aria-label="Open notes.pdf"]'))
        await until(
          () =>
            (document.querySelector('[role="dialog"]')?.textContent ?? "").includes(
              "The app can’t show this kind of file.",
            ),
          "the Previewer is the one that opens the PDF",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await db.conversations.clear()
    await db.profiles.clear()
  }
})

test("a reply ending in a MEDIA tag keeps its end mark, and its held words lose only the tag", async () => {
  await mount(<BotText text={"MEDIA:/tmp/a.png"} caret />, async () => {
    assert.ok(find('[data-slot="reply-end"]'), "the caret has somewhere to draw")
  })
  await mount(<BotText text={"MEDIA:/tmp/a.png"} stopped />, async () => {
    assert.ok(
      find('[data-slot="reply-end"]'),
      "a stopped reply ending in a file keeps its ellipsis",
    )
  })
  const written: string[] = []
  const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async (text: string) => {
        written.push(text)
      },
    },
  })
  try {
    await mount(
      <BotText text={"Here:\n\nMEDIA:/tmp/a.png\n\nDone."} />,
      async () => {
        assert.equal((document.body.textContent ?? "").includes("MEDIA:"), false)
        const rows = [...document.querySelectorAll('[data-slot="reply-actions"]')]
        assert.equal(rows.length, 2, "each run of words ends on its own row")
        await click(rows[0].querySelector('button[aria-label="Copy this text"]'))
        assert.deepEqual(written, ["Here:"], "a block copies its own words alone")
      },
    )
  } finally {
    if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard)
    else delete (navigator as { clipboard?: unknown }).clipboard
  }
})

test("a reply that is only a file still ends on a thread symbol and its age", async () => {
  let quoted: string | undefined
  await mount(
    <BotText
      text={"MEDIA:/tmp/only.png"}
      at={Date.now() - 5 * 60_000}
      thread="the words it had"
      onThread={(words) => {
        quoted = words
      }}
    />,
    async () => {
      const row = find('[data-slot="reply-actions"]')
      assert.ok(row, "a file's reply ends on a row")
      assert.deepEqual(
        [...row.querySelectorAll("button")].map((one) => one.getAttribute("aria-label")),
        ["Make it a thread"],
        "with nothing of its own to copy or read, it keeps the thread symbol alone",
      )
      assert.match(row.querySelector("time")?.textContent ?? "", /^\d+m ago$/, "and its age")
      await click(row.querySelector('button[aria-label="Make it a thread"]'))
      assert.equal(quoted, "the words it had")
    },
  )
})
