/**
 * A reply's tags as the thread draws them: what each one draws as — a Gallery cell, a recording's
 * row, a file's row — from the type the host answered, and the one it answered nothing for, which
 * draws nothing at all rather than the path it was written as. Read it as a rule: the order and the
 * split are what the thread draws.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { folderItems, mediaItems } from "../src/lib/media-items.ts"

const tag = (name) => ({ key: `0:${name}`, path: `/tmp/${name}`, name })
const ready = (type, size = 12) => ({
  status: "ready",
  read: { url: `https://host/media?path=${type}`, type, size },
})

test("a tag draws as what the host said its file is", () => {
  const tags = [tag("photo.png"), tag("clip.mp4"), tag("voice.mp3"), tag("notes.pdf")]
  const sources = new Map([
    [tags[0].key, ready("image/png")],
    [tags[1].key, ready("video/mp4")],
    [tags[2].key, ready("audio/mpeg")],
    [tags[3].key, ready("application/pdf")],
  ])
  const items = mediaItems(tags, sources)
  assert.deepEqual(
    items.map((item) => [item.name, item.kind, item.cell]),
    [
      ["photo.png", "image", "gallery"],
      ["clip.mp4", "video", "gallery"],
      ["voice.mp3", "audio", "audio"],
      ["notes.pdf", "file", "file"],
    ],
    "in the order the tags were written",
  )
  assert.equal(items[0].src, "https://host/media?path=image/png", "the URL the host signed")
  assert.equal(items[0].size, 12)
  assert.equal(items[0].type, "image/png")
})

test("a tag still being read holds the place its extension says", () => {
  const pending = tag("shot.png")
  const items = mediaItems([pending], new Map([[pending.key, { status: "reading" }]]))
  assert.equal(items.length, 1, "a read still out is not a tag the host refused")
  assert.equal(items[0].cell, "gallery")
  assert.equal(items[0].src, undefined)
})

test("a tag the host had nothing for draws nothing, and leaves nothing behind", () => {
  const tags = [tag("gone.pdf"), tag("photo.png")]
  const sources = new Map([
    [tags[0].key, { status: "undrawable" }],
    [tags[1].key, ready("image/png")],
  ])
  const items = mediaItems(tags, sources)
  assert.deepEqual(
    items.map((item) => item.name),
    ["photo.png"],
    "the file that is there draws; the one the host has no copy of is not drawn as its path",
  )
  assert.equal(
    mediaItems([tags[0]], new Map([[tags[0].key, { status: "undrawable" }]])).length,
    0,
    "a part whose every tag is gone has no item at all, so no cell and no text",
  )
})

test("a type nothing here draws takes the row that downloads it, not a cell that can't fill", () => {
  const tags = [tag("photo.heic"), tag("clip.mkv"), tag("chart.png")]
  const sources = new Map([
    // The route hands a phone's photo and a camera's clip over as a plain binary, and no browser
    // paints or plays those.
    [tags[0].key, ready("application/octet-stream")],
    [tags[1].key, ready("application/octet-stream")],
    [tags[2].key, ready("image/png")],
  ])
  const items = mediaItems(tags, sources)
  assert.deepEqual(
    items.map((item) => [item.name, item.cell]),
    [
      ["photo.heic", "file"],
      ["clip.mkv", "file"],
      ["chart.png", "gallery"],
    ],
    "the two the host answered nothing drawable for are rows; the photo a browser paints is a cell",
  )
})

test("a path naming nothing draws as the file it is", () => {
  const bare = tag("download")
  const type = tag("blob.bin")
  const sources = new Map([
    [bare.key, { status: "reading" }],
    [type.key, ready("application/octet-stream")],
  ])
  const items = mediaItems([bare, type], sources)
  assert.equal(items[0].name, "download")
  assert.equal(items[0].cell, "file")
  assert.equal(items[1].cell, "file")
})

test("a tag that names what its file is draws by that until the host answers, and by the host after", () => {
  // A room's file has no extension in the path it is known by, and its manifest already says what it
  // is: the cell a row holds its place with comes from the tag, not from an extension it hasn't got.
  const chart = {
    key: "at1",
    path: "room/room-1/e1/at1",
    name: "chart.png",
    type: "image/png",
    size: 2048,
  }
  const reading = mediaItems([chart], new Map([["at1", { status: "reading" }]]))
  assert.equal(reading[0].cell, "gallery", "the cell the type names, with no URL yet")
  assert.equal(reading[0].kind, "image")
  assert.equal(reading[0].type, "image/png")
  assert.equal(reading[0].size, 2048, "and the size the tag knew")
  assert.equal(reading[0].src, undefined)

  const answered = mediaItems(
    [chart],
    new Map([
      [
        "at1",
        { status: "ready", read: { url: "https://host/signed", type: "application/pdf", size: 9 } },
      ],
    ]),
  )
  assert.equal(answered[0].type, "application/pdf", "what the host answered wins over the tag")
  assert.equal(answered[0].size, 9)
  assert.equal(answered[0].cell, "file", "a PDF is the row that hands it over")
  assert.equal(answered[0].src, "https://host/signed")
})

test("a tag that names nothing of its own draws as it always did", () => {
  const pending = tag("shot.png")
  const items = mediaItems([pending], new Map([[pending.key, { status: "reading" }]]))
  assert.equal(items[0].type, "", "no type until the host answers")
  assert.equal(items[0].size, undefined)
  assert.equal(items[0].cell, "gallery", "the extension still says what it is")
})

/** A folder's files as the tree lists them, in the order it draws them. */
const folder = (...names) =>
  names.map((name) => ({ name, path: `/home/h/.hermes/library/library-tab/${name}` }))

test("a folder's list is the files the Previewer draws, in the order the folder draws them", () => {
  const files = folder(
    "chart.png",
    "notes.md",
    "photo.heic",
    "bundle.zip",
    "clip.mp4",
    "screenshot",
  )
  const { items, index } = folderItems(files, 4)
  assert.deepEqual(
    items.map((item) => item.name),
    ["chart.png", "notes.md", "clip.mp4"],
    "the photo, the note and the clip, and nothing the platform takes: not the HEIC, the archive or the file with no suffix",
  )
  assert.equal(index, 2, "the clip's place among the files that are stepped through")
  assert.deepEqual(
    items.map((item) => [item.kind, item.state, item.src]),
    [
      ["image", "reading", undefined],
      ["note", "reading", undefined],
      ["video", "reading", undefined],
    ],
    "each holds its place unsigned, drawn as its own kind until the host answers for it",
  )
  assert.equal(
    items.every((item) => item.folder === undefined),
    true,
    "a library folder's name is not a page's folder on the host",
  )
})

test("a file the folder's list leaves out has no place in it", () => {
  const files = folder("chart.png", "photo.heic", "clip.mp4")
  assert.equal(folderItems(files, 1).index, -1, "the HEIC is nowhere in the list")
  assert.equal(folderItems(files, 0).index, 0, "and the first photo is where the tree draws it")
  assert.equal(folderItems(files, 2).index, 1, "with the HEIC stepped over rather than counted")
})
