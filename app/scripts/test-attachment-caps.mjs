import assert from "node:assert/strict"
import test from "node:test"

import {
  countRefusal,
  filesReason,
  fitsInline,
  fresh,
  inlineRefusal,
  intake,
  keptImage,
  MAX_ATTACHMENTS,
  MAX_FILE_BYTES,
  MAX_INLINE_BYTES,
  pastedFiles,
  pickRoad,
  ROOM_MAX_ATTACHMENTS,
  sizeRefusal,
  unreadableRefusal,
} from "../src/lib/attachment-caps.ts"

const file = (name, size, type = "application/octet-stream") => ({ name, size, type })

test("a pick stops at ten attachments and says how many were left out", () => {
  const many = Array.from({ length: 12 }, (_, index) =>
    file(`photo-${index}.jpg`, 1000, "image/jpeg"),
  )
  const picked = intake(many)
  assert.equal(picked.take.length, MAX_ATTACHMENTS)
  assert.deepEqual(
    picked.refusals.map((refusal) => refusal.message),
    ["A message can carry 10 attachments, so 2 were left out."],
    "the leftovers are one line, naming the limit",
  )

  const almostFull = intake(many, 8)
  assert.equal(almostFull.take.length, 2, "what the message already holds comes off the room")
  assert.match(almostFull.refusals[0].message, /so 10 were left out\./)

  assert.equal(intake(many, 10).take.length, 0, "a full message takes nothing")
  assert.match(intake(many, 10).refusals[0].message, /so 12 were left out\./)
})

test("a room's message takes eight files, where a chat's takes ten", () => {
  const nine = Array.from({ length: 9 }, (_, index) => file(`note-${index}.txt`, 1000))
  const room = intake(nine, 0, ROOM_MAX_ATTACHMENTS)
  assert.equal(room.take.length, 8, "the Host's own cap, and not one more")
  assert.deepEqual(
    room.take.map((one) => one.name),
    nine.slice(0, 8).map((one) => one.name),
    "the eight that fit, in the order they arrived",
  )
  assert.deepEqual(
    room.refusals.map((refusal) => refusal.message),
    ["A message can carry 8 attachments, so 1 was left out."],
    "the ninth is refused in the room's own number, before it goes up",
  )

  assert.equal(intake(nine).take.length, 9, "a chat's default is still ten, so nine all land")
  assert.deepEqual(intake(nine).refusals, [])
  assert.equal(
    intake(nine, 6, ROOM_MAX_ATTACHMENTS).take.length,
    2,
    "what the room's message already holds comes off its room too",
  )
  assert.equal(
    countRefusal(1, ROOM_MAX_ATTACHMENTS).message,
    "A message can carry 8 attachments, so 1 was left out.",
  )
  assert.equal(countRefusal(1).message, "A message can carry 10 attachments, so 1 was left out.")
  assert.equal(MAX_ATTACHMENTS, 10, "and the chat's number is the one the share screen says")
})

test("a file over nine megabytes is refused in its own name", () => {
  const picked = intake([file("clip.mov", MAX_FILE_BYTES + 1, "video/quicktime")])
  assert.deepEqual(picked.take, [], "it never lands")
  assert.deepEqual(
    picked.refusals.map((refusal) => refusal.message),
    ["clip.mov is over the 9 MB limit."],
  )
  assert.equal(picked.refusals[0].limit, "file")

  assert.equal(
    intake([file("clip.mov", MAX_FILE_BYTES, "video/quicktime")]).take.length,
    1,
  )
})

test("a photo that will be scaled is taken however big it arrives", () => {
  const shot = file("shot.heic", 12 * 1024 * 1024, "image/heic")
  assert.equal(intake([shot]).take.length, 1, "scaling it is what makes it fit the request")
  assert.deepEqual(
    intake([file("draw.svg", 10 * 1024 * 1024, "image/svg+xml")]).take,
    [],
    "SVG goes as a file",
  )
})

test("a photo over the inline budget is refused, in the budget's own words", () => {
  const megabyte = 1024 * 1024
  assert.equal(fitsInline(1 * megabyte, MAX_INLINE_BYTES - megabyte), true)
  assert.equal(fitsInline(1 * megabyte, MAX_INLINE_BYTES - megabyte + 1), false)
  assert.equal(fitsInline(0, MAX_INLINE_BYTES), true)
  assert.equal(fitsInline(1, MAX_INLINE_BYTES), false)

  const refusal = inlineRefusal("big.png")
  assert.equal(
    refusal.message,
    "big.png doesn't fit: a message's photos can add up to 6.5 MB. Send it in the next one.",
  )
  assert.equal(refusal.limit, "inline")
})

test("a paste and the drop it also fires add one copy, and a later pick adds another", () => {
  const seen = new Map()
  const photo = { ...file("cat.png", 10, "image/png"), lastModified: 5 }
  const other = { ...file("dog.png", 10, "image/png"), lastModified: 6 }

  assert.deepEqual(fresh([photo, other], seen, 1000), [photo, other])
  assert.deepEqual(
    fresh([photo, other], seen, 1100),
    [],
    "the same files arriving again moments later",
  )
  assert.deepEqual(fresh([photo], seen, 5000), [photo], "the user picking one again on purpose")
  assert.deepEqual(
    fresh([photo], seen, 5100, { repeat: false }),
    [photo],
    "an explicit pick lands however recently the same file was taken",
  )
  assert.deepEqual(
    fresh([photo], seen, 5200),
    [],
    "and is recorded, so a paste that follows it is still one copy",
  )
})

test("a share's refusals name the limits in the same words", () => {
  assert.equal(sizeRefusal("report.pdf").message, "report.pdf is over the 9 MB limit.")
  assert.equal(countRefusal(1).message, "A message can carry 10 attachments, so 1 was left out.")
  assert.equal(
    unreadableRefusal("clip.mp4").message,
    "Gots couldn't read clip.mp4 from that share.",
  )
})

test("Files is refused in one sentence wherever a file can arrive", () => {
  assert.equal(filesReason("yes"), null, "a host that has the route explains nothing")
  assert.equal(filesReason("no"), "File uploads need a newer Gots plugin.")
  assert.equal(filesReason("unknown"), "File uploads need the Gots plugin.")
})

test("a photo the model reads rides inline, whatever the host says about its route", () => {
  for (const route of ["yes", "unknown", "no"]) {
    assert.deepEqual(
      pickRoad({ picture: true, readsImages: true, route }),
      { road: "inline" },
      `the model's own bytes need no upload route (${route})`,
    )
  }
})

test("a photo for a model that takes no images takes the host's file route", () => {
  assert.deepEqual(
    pickRoad({ picture: true, readsImages: false, route: "yes" }),
    { road: "file" },
    "a picture the model can't read travels as the file Files already sends",
  )
})

test("a photo for a model that takes no images is refused where the host has no route", () => {
  assert.deepEqual(pickRoad({ picture: true, readsImages: false, route: "no" }), {
    road: "none",
    message: "File uploads need a newer Gots plugin.",
  })
  assert.equal(
    pickRoad({ picture: true, readsImages: false, route: "no" }).message,
    filesReason("no"),
    "a refused photo is refused in the words Files gives",
  )
})

test("a photo picked before the host answered is tried on its file road", () => {
  assert.deepEqual(
    pickRoad({ picture: true, readsImages: false, route: "unknown" }),
    { road: "file" },
    "a picture takes the file road while the host's answer is owed",
  )
  assert.deepEqual(
    pickRoad({ picture: false, readsImages: false, route: "unknown" }),
    { road: "none", message: filesReason("unknown") },
    "a document keeps needing a confirmed route",
  )
})

test("a pick that isn't a picture goes by the host's route, and nowhere without one", () => {
  assert.deepEqual(pickRoad({ picture: false, readsImages: true, route: "yes" }), { road: "file" })
  assert.deepEqual(pickRoad({ picture: false, readsImages: false, route: "yes" }), { road: "file" })
  assert.deepEqual(pickRoad({ picture: false, readsImages: true, route: "no" }), {
    road: "none",
    message: "File uploads need a newer Gots plugin.",
  })
  assert.deepEqual(pickRoad({ picture: false, readsImages: true, route: "unknown" }), {
    road: "none",
    message: "File uploads need the Gots plugin.",
  })
})

test("the host keeps the file the user chose, with the scaled copy as the model's part", () => {
  const original = { size: 4 * 1024 * 1024, type: "image/png" }
  const smaller = { size: 900 * 1024, type: "image/jpeg" }
  const kept = keptImage(original, smaller)
  assert.equal(kept.kept, original, "the copy kept is the file itself, bytes and all")
  assert.equal(kept.inline, smaller, "the scaled copy is only the part the model reads")
})

test("an original too big to keep is what the scaled copy stands in for", () => {
  const huge = { size: MAX_FILE_BYTES + 1, type: "image/heic" }
  const smaller = { size: 2 * 1024 * 1024, type: "image/jpeg" }
  const stand = keptImage(huge, smaller)
  assert.deepEqual(stand, { kept: smaller, inline: smaller })
  assert.equal(
    stand.inline,
    smaller,
    "and it is the part the model reads too, so a huge photo still rides inline",
  )
  assert.equal(
    keptImage({ size: MAX_FILE_BYTES }, smaller).kept.size,
    MAX_FILE_BYTES,
    "nine megabytes itself still fits",
  )
})

test("a photo over the file cap is exempt from it, since scaling is what makes it fit", () => {
  // A modern camera's photo is past 9 MB, and refusing it would be hostile: the caps measure a
  // file the host is handed, while a photo is scaled and its kept copy is what rides.
  const shot = { size: 12 * 1024 * 1024, type: "image/heic" }
  const scaled = { size: 700 * 1024, type: "image/jpeg" }
  assert.equal(keptImage(shot, scaled).kept, scaled, "the scaled JPEG is what the host keeps")
  assert.equal(sizeRefusal("IMG_0001.heic").limit, "file", "the words are still a file's")
})

test("a photo over the file cap is taken on the file road too", () => {
  const camera = file("IMG_0001.heic", 12 * 1024 * 1024, "image/heic")
  assert.deepEqual(
    pickRoad({ picture: true, readsImages: false, route: "yes" }),
    { road: "file" },
    "a model that reads no images sends the photo down the host's file road",
  )
  const picked = intake([camera])
  assert.deepEqual(picked.take, [camera], "the file road takes the photo at any size")
  assert.deepEqual(picked.refusals, [], "and says nothing about its size")
  assert.deepEqual(
    intake([file("notes.bin", MAX_FILE_BYTES + 1)]).take,
    [],
    "a file that isn't a picture is still measured against the cap",
  )
})

test("a photo that needed no scaling is one copy, and it is the model's too", () => {
  const photo = { size: 400 * 1024, type: "image/png" }
  assert.deepEqual(keptImage(photo, photo), { kept: photo, inline: photo })
  assert.deepEqual(keptImage(photo, null), { kept: photo, inline: photo })
})

test("a paste reads clipboard files then file items, once each", () => {
  const a = { name: "cat.png", size: 100, type: "image/png", lastModified: 1 }
  const b = { name: "notes.txt", size: 200, type: "text/plain", lastModified: 2 }
  const c = { name: "spec.pdf", size: 300, type: "application/pdf", lastModified: 3 }
  const read = pastedFiles({
    files: [a, b],
    items: [
      { kind: "file", getAsFile: () => a },
      { kind: "file", getAsFile: () => c },
      { kind: "string", getAsFile: () => null },
    ],
  })
  assert.deepEqual(read, [a, b, c], "the clipboard's files and file items, each once, in order")
})

test("a clipboard picture listed in files and items is one file, whatever timestamp each view carries", () => {
  const a = { name: "image.png", size: 88, type: "image/png", lastModified: 1798847692690 }
  const b = { name: "image.png", size: 88, type: "image/png", lastModified: 1798847692692 }
  const read = pastedFiles({
    files: [a],
    items: [{ kind: "file", getAsFile: () => b }],
  })
  assert.deepEqual(read, [a], "the browser's two views of one pasted picture are one file")
})

test("a paste with no file stays the field's own", () => {
  assert.deepEqual(
    pastedFiles({ files: [], items: [{ kind: "string", getAsFile: () => null }] }),
    [],
  )
  assert.deepEqual(pastedFiles(undefined), [])
  assert.deepEqual(pastedFiles(null), [])
})
