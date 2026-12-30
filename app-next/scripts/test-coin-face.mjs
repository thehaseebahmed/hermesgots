// A bot's coin face rendered as the PNG a notification tray fetches: query parsing, 192-square
// output, transparency, and a different picture for a different face.
import assert from "node:assert/strict"
import test from "node:test"

import { faceFromParams, renderCoinPng } from "../netlify/lib/coin-face.ts"
import { decode } from "./lib/png.mjs"

const FACE = {
  hue: 150,
  tone: "solid",
  lobes: 7,
  turn: 0.1,
  eyes: "pill",
  finish: "matte",
}

const params = (entries) =>
  new URLSearchParams(Object.entries(entries).map(([k, v]) => [k, String(v)]))

test("a complete face query reads every field", () => {
  assert.deepEqual(faceFromParams(params(FACE)), FACE)
})

test("a malformed face query is refused", () => {
  for (const patch of [
    { hue: "" },
    { hue: -1 },
    { hue: 360 },
    { tone: "glass" },
    { lobes: 4 },
    { turn: 1.1 },
    { eyes: "heart" },
    { finish: "shiny" },
  ]) {
    assert.equal(faceFromParams(params({ ...FACE, ...patch })), null, JSON.stringify(patch))
  }
  const missing = new URLSearchParams("hue=150")
  assert.equal(faceFromParams(missing), null)
})

test("a face renders a transparent 192-square PNG with the coin in it", () => {
  const png = renderCoinPng(FACE)
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const image = decode(png)
  assert.deepEqual([image.width, image.height], [192, 192])
  assert.equal(image.data[3], 0, "the corner is transparent")
  const center = (96 * 192 + 96) * 4
  assert.equal(image.data[center + 3], 255, "the coin body is opaque")
  assert.ok(image.data[center] > 0 || image.data[center + 1] > 0 || image.data[center + 2] > 0)
})

test("the same face renders the same bytes and another face differs", () => {
  const first = renderCoinPng(FACE)
  assert.deepEqual(renderCoinPng(FACE), first, "stable bytes for the immutable cache")
  assert.notDeepEqual(renderCoinPng({ ...FACE, hue: 0 }), first, "a hue changes the coin colour")
  assert.notDeepEqual(renderCoinPng({ ...FACE, eyes: "visor" }), first, "eyes change the face")
  assert.notDeepEqual(renderCoinPng({ ...FACE, lobes: 0, turn: 0 }), first, "lobes change the edge")
  assert.notDeepEqual(
    renderCoinPng({ ...FACE, finish: "neon" }),
    first,
    "finish changes the surface",
  )
})
