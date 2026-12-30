/**
 * What a message's media draws as, over a seeded device database with the HTTP boundary faked: one
 * Gallery for the photos and clips, a recording in a row of its own, a file as a row the platform
 * takes — every one of them from the URL the host signed, never from bytes fetched into the app.
 * A photo or a clip keeps its cell whatever its read is doing: a skeleton while its URL is out, and
 * the same cell with a retry after a read that failed. A row that downloads is for a file kind and
 * never the fallback for a picture. Nothing is played in the thread: a tap opens the Previewer.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"

import type { Attachment, Message } from "@/lib/db"

import {
  botProfile,
  chatScreen,
  click,
  find,
  findAll,
  labelled,
  mediaHost,
  mediaReads,
  missing,
  mount,
  seedChat,
  until,
} from "./component-kit.tsx"

const HOST = "/home/h/.hermes/plugin-data/gots/attachments/session-1"

const photo: Attachment = {
  id: "photo",
  name: "cat.png",
  type: "image/png",
  size: 1024,
  image: true,
  blob: new Blob(["png bytes"], { type: "image/png" }),
  path: `${HOST}/cat.png`,
}

const clip: Attachment = {
  id: "clip",
  name: "clip.mp4",
  type: "video/mp4",
  size: 2048,
  image: false,
  path: `${HOST}/clip.mp4`,
}

const voice: Attachment = {
  id: "voice",
  name: "voice.mp3",
  type: "audio/mpeg",
  size: 512,
  image: false,
  path: `${HOST}/voice.mp3`,
}

const notes: Attachment = {
  id: "notes",
  name: "notes.pdf",
  type: "application/pdf",
  size: 4096,
  image: false,
  path: `${HOST}/notes.pdf`,
}

/** A markdown file a message carries: a note, which the Previewer reads rather than the platform. */
const note: Attachment = {
  id: "note",
  name: "notes.md",
  type: "text/markdown",
  size: 40,
  image: false,
  path: `${HOST}/notes.md`,
}

const message = (attachments: Attachment[]): Message => ({
  id: "m1",
  conversationId: "c1",
  role: "user",
  content: "here they are",
  status: "done",
  createdAt: 2,
  attachments,
})

const gallery = () => findAll('[role="group"][aria-label="Gallery"]')[0] ?? null
const cell = (name: string) => labelled("button", `Open ${name}`)
const row = (name: string) => labelled("button", `Play ${name}`)
const download = (name: string) => labelled("button", `Download ${name}`)

/** Whether the cell or row a file draws in has answered: its place is kept, busy until it has. */
const filled = (button: Element | null) => Boolean(button) && !button!.hasAttribute("aria-busy")

test("a message's photo and clip draw in one Gallery, its recording in a row, its note as a file", async () => {
  const profile = botProfile("media-gallery", { apiKey: undefined })
  await seedChat({
    id: "c1",
    profile,
    messages: [message([photo, clip, voice, notes])],
  })
  const asked = mediaHost()
  await mount(chatScreen("c1"), async () => {
    await until(async () => filled(cell("clip.mp4")), "the clip's cell")
    await until(async () => filled(row("voice.mp3")), "the recording's row")
    await until(async () => filled(download("notes.pdf")), "the file's row")

    const cells = gallery()!
    assert.ok(cells.contains(cell("cat.png")), "the photo keeps its place in the Gallery")
    assert.ok(cells.contains(cell("clip.mp4")), "and the clip sits beside it")
    assert.equal(cells.contains(row("voice.mp3")), false, "a recording is not a picture")
    assert.ok(missing('button[aria-label="Open notes.pdf"]'), "a PDF is not media")
    assert.equal(
      findAll('[role="group"][aria-label="Gallery"]').length,
      1,
      "two cells are one Gallery",
    )

    // Every file is drawn from the URL the host signed for it, and nothing is played here.
    assert.match(
      cell("cat.png")!.querySelector("img")?.getAttribute("src") ?? "",
      /\/media\?path=[^&]*cat\.png&token=/,
      "the photo draws from its signed URL",
    )
    assert.ok(missing("video"), "nothing is played in the thread")
    assert.ok(missing("audio"))
    assert.deepEqual(
      mediaReads(asked)
        .map((path) => path.replace(`${HOST}/`, ""))
        .sort(),
      ["cat.png", "clip.mp4", "notes.pdf", "voice.mp3"],
      "every file the message carries, asked for once",
    )

    await click(cell("clip.mp4"))
    await until(async () => document.querySelector("video") !== null, "the clip's player")
    const player = document.querySelector("video")!
    assert.match(player.getAttribute("src") ?? "", /clip\.mp4/, "on the URL it was drawn from")
    assert.equal(player.hasAttribute("autoplay"), false, "paused until it is pressed")
    await click(findAll("button").find((one) => one.getAttribute("aria-label") === "Close"))

    await click(row("voice.mp3"))
    await until(async () => document.querySelector("audio") !== null, "the recording's player")
    assert.match(
      document.querySelector("audio")!.getAttribute("src") ?? "",
      /voice\.mp3/,
      "from its own URL",
    )
  })
})

test("a message's note is a row that opens the Previewer, never a file to download", async () => {
  // A bot this device holds no key of its own for: the thread draws the rows it already has, and the
  // two files' reads are the only things that go to the host — through the URLs it signs.
  const profile = botProfile("media-note", { apiKey: undefined })
  await seedChat({ id: "c1", profile, messages: [message([note, photo])] })
  const asked = mediaHost({ host: "media-note", bytes: () => "# Minutes\n\n- shipped the flag\n" })
  await mount(chatScreen("c1"), async () => {
    await until(async () => cell("cat.png") !== null, "the photo's cell")
    assert.ok(
      labelled("button", "Open notes.md"),
      "a note draws a row beside the photos, which a tap opens",
    )
    assert.ok(
      missing('button[aria-label="Download notes.md"]'),
      "and not the file row that hands a note over",
    )
    await click(labelled("button", "Open notes.md"))
    await until(async () => find('[data-slot="note"] h1') !== null, "the note, drawn as markdown")
    assert.equal(find('[data-slot="note"] h1')?.textContent, "Minutes", "its heading")
    assert.ok(labelled("button", "Download"), "the bar offers Download, for the note alone")
    // A message's note and its photo are one list: the photo is first, the note second.
    const shown = (document.querySelector('[role="dialog"]')?.textContent ?? "").replace(/\s+/g, " ")
    assert.equal(shown.includes("2 of 2"), true, "stepped with the photo")
    assert.deepEqual(
      mediaReads(asked)
        .map((path) => path.replace(`${HOST}/`, ""))
        .sort(),
      ["cat.png", "notes.md"],
      "each file signed once, and the note's words read through its URL",
    )
  })
  mediaHost()
})

test("a photo whose URL never answers keeps its cell, never a download row", async () => {
  const profile = botProfile("media-missing", { apiKey: undefined })
  await seedChat({ id: "c1", profile, messages: [message([photo])] })
  // A host that can't be asked: nothing settles this file, and the cell says so.
  mediaHost({ fail: ["cat.png"], failure: 503 })
  await mount(chatScreen("c1"), async () => {
    await until(async () => cell("cat.png") !== null, "the photo's cell")
    assert.ok(
      missing('button[aria-label="Download cat.png"]'),
      "a picture is never handed over as a file to save",
    )
    assert.equal(gallery()?.contains(cell("cat.png")), true, "its place is kept in the Gallery")
  })
})

test("a photo whose read failed offers a retry that asks again and draws", async () => {
  const profile = botProfile("media-retry-cell", { apiKey: undefined })
  await seedChat({ id: "c1", profile, messages: [message([photo])] })
  const asked = mediaHost({ fail: ["cat.png"], failure: 503 })
  await mount(chatScreen("c1"), async () => {
    await until(
      async () => filled(cell("cat.png")),
      "the cell that couldn't read, kept where it was",
    )
    assert.ok(missing('button[aria-label="Download cat.png"]'), "still not a file to save")
    // The host comes back: the retry in the Previewer asks it again, and the picture draws.
    mediaHost({ asked })
    await click(cell("cat.png"))
    await until(
      async () => findAll("button").some((one) => one.textContent === "Try again"),
      "the retry",
    )
    await click(findAll("button").find((one) => one.textContent === "Try again")!)
    await until(
      async () => document.querySelector('img[alt="cat.png"]') !== null,
      "the photo drawn from the host's answer",
    )
    assert.deepEqual(
      mediaReads(asked).filter((path) => path.endsWith("cat.png")).length,
      2,
      "the retry asked the host a second time",
    )
  })
})

test("a photo the browser couldn't decode keeps its place and asks again", async () => {
  // jsdom decodes nothing, so a picture that fails is the browser's own error event arriving.
  const profile = botProfile("media-broken-photo", { apiKey: undefined })
  await seedChat({ id: "c1", profile, messages: [message([photo])] })
  const asked = mediaHost({ host: "media-broken-photo" })
  await mount(chatScreen("c1"), async () => {
    await until(async () => filled(cell("cat.png")), "the photo's cell")
    await click(cell("cat.png"))
    const shown = () => document.querySelector('[role="dialog"] img[alt="cat.png"]')
    await until(async () => shown() !== null, "the photo in the Previewer")
    await act(async () => {
      shown()!.dispatchEvent(new Event("error"))
    })
    await until(
      async () => findAll("button").some((one) => one.textContent === "Try again"),
      "Try again",
    )
    await click(findAll("button").find((one) => one.textContent === "Try again"))
    await until(async () => shown() !== null, "the picture again, from the URL asked again")
    assert.equal(
      mediaReads(asked).filter((path) => path.endsWith("cat.png")).length,
      2,
      "and the host was asked a second time",
    )
  })
})

test("a photo whose bytes the host refuses is a cell that says why, not a row", async () => {
  const profile = botProfile("media-refused", { apiKey: undefined })
  await seedChat({ id: "c1", profile, messages: [message([photo])] })
  // The route's refusal: the file is there, over the cap its kind is held to.
  mediaHost({
    host: "media-refused",
    fail: ["cat.png"],
    failure: 413,
    refusal: "cat.png is larger than the 200 MB limit for media.",
  })
  await mount(chatScreen("c1"), async () => {
    await until(async () => filled(cell("cat.png")), "the photo's cell, kept where it was")
    assert.ok(
      missing('button[aria-label="Download cat.png"]'),
      "and never the row a file downloads in",
    )
    await click(cell("cat.png"))
    await until(
      () => (document.querySelector('[role="dialog"]')?.textContent ?? "").includes("200 MB limit"),
      "the host's sentence, with the limit that applied, where the retry is",
    )
  })
})

test("Escape closes the Previewer, and the cell it was opened from is where the reader left it", async () => {
  const profile = botProfile("media-escape", { apiKey: undefined })
  await seedChat({ id: "c1", profile, messages: [message([photo, clip])] })
  mediaHost({ host: "media-escape" })
  await mount(chatScreen("c1"), async () => {
    await until(async () => filled(cell("cat.png")), "the photo's cell")
    await click(cell("cat.png"))
    await until(() => Boolean(document.querySelector('[role="dialog"]')), "the Previewer")
    assert.match(
      document.querySelector('[role="dialog"]')!.className,
      /motion-reduce:transition-none/,
      "and it opens without a transition for a reader who asked for none",
    )
    await act(async () => {
      document
        .querySelector('[role="dialog"]')!
        .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    await until(() => !document.querySelector('[role="dialog"]'), "the pop-up gone")
    assert.ok(cell("cat.png"), "and the thread still drawn behind it")
  })
})

test("a photo of any image type is drawn as the picture it is, SVG included", async () => {
  const profile = botProfile("media-svg", { apiKey: undefined })
  const diagram: Attachment = {
    id: "diagram",
    name: "diagram.svg",
    type: "image/svg+xml",
    size: 900,
    image: true,
    path: `${HOST}/diagram.svg`,
  }
  await seedChat({ id: "c1", profile, messages: [message([diagram])] })
  mediaHost({ host: "media-svg" })
  await mount(chatScreen("c1"), async () => {
    await until(async () => filled(cell("diagram.svg")), "the SVG's cell")
    await until(
      () => Boolean(document.querySelector('img[alt="diagram.svg"]')),
      "an SVG draws as the image it is, not as a file row",
    )
    assert.ok(missing('button[aria-label="Download diagram.svg"]'))
  })
})

test("a cell whose picture the browser couldn't decode says so, and keeps its place", async () => {
  const profile = botProfile("media-cell-broken", { apiKey: undefined })
  await seedChat({ id: "c1", profile, messages: [message([photo])] })
  mediaHost({ host: "media-cell-broken" })
  await mount(chatScreen("c1"), async () => {
    await until(async () => filled(cell("cat.png")), "the photo's cell")
    const drawn = () => cell("cat.png")!.querySelector("img")!
    await act(async () => {
      drawn().dispatchEvent(new Event("error"))
    })
    await until(
      () => (cell("cat.png")?.textContent ?? "").includes("Couldn't load"),
      "the cell says the picture didn't come, rather than showing a broken one",
    )
    assert.ok(gallery()?.contains(cell("cat.png")), "and it never becomes a download row")
  })
})

const report: Attachment = {
  id: "report",
  name: "report.html",
  type: "text/html",
  size: 300,
  image: false,
  path: `${HOST}/report.html`,
}

test("a page is a row of its own, and the Previewer steps from it to the photo beside it", async () => {
  const profile = botProfile("media-page", { apiKey: undefined })
  await seedChat({ id: "c1", profile, messages: [message([photo, report])] })
  mediaHost({ host: "media-page" })
  await mount(chatScreen("c1"), async () => {
    await until(async () => filled(cell("report.html")), "the page's row")
    assert.equal(gallery()?.contains(cell("report.html")), false, "a page is not a Gallery cell")
    assert.ok(missing('button[aria-label="Download report.html"]'), "nor a file handed over")

    await click(cell("report.html"))
    const frame = () => document.querySelector('[role="dialog"] iframe')
    await until(async () => frame() !== null, "the page drawn in the Previewer")
    assert.equal(frame()!.getAttribute("sandbox"), "allow-scripts")

    await click(labelled("button", "Previous"))
    await until(
      async () => document.querySelector('[role="dialog"] img[alt="cat.png"]') !== null,
      "the photo beside it",
    )
    assert.equal(frame(), null, "the page's frame is gone once stepped away")
    await click(labelled("button", "Next"))
    await until(async () => frame() !== null, "and the page again")
  })
})
