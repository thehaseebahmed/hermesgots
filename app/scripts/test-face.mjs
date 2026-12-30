/** The face a bot wears: a synced value read field by field, and a default that stays put. */
import assert from "node:assert/strict"
import test from "node:test"

import {
  AGENT_SHAPES,
  EYES,
  FINISHES,
  LOBES,
  READY_FACES,
  agentShape,
  agentStart,
  defaultFace,
  faceOf,
  sameFace,
  savedFace,
} from "../src/lib/face.ts"
import { faceType, newFace, shuffledFace } from "../src/lib/new-face.ts"
import { HUES } from "../src/lib/face-colours.ts"

test("a bot with no face wears the same default on every device", () => {
  assert.deepEqual(defaultFace("bot-1"), defaultFace("bot-1"))
  assert.deepEqual(faceOf(undefined, "bot-1"), defaultFace("bot-1"))
})

test("a picked face reads back as it was saved", () => {
  const { name: _name, ...pine } = READY_FACES[4]
  assert.ok(sameFace(faceOf(pine, "bot-1"), pine))
})

test("a field another build wrote that this one can't draw falls back alone", () => {
  const face = faceOf(
    { hue: 400, tone: "light", lobes: 3, turn: 0.5, eyes: "star", finish: "clay" },
    "x",
  )
  const fallback = defaultFace("x")
  assert.equal(face.hue, fallback.hue)
  assert.equal(face.lobes, fallback.lobes)
  assert.equal(face.eyes, fallback.eyes)
  assert.equal(face.tone, "light")
  assert.equal(face.turn, 0.5)
  assert.equal(face.finish, "clay")
})

test("there are ten ready faces with distinct names", () => {
  assert.equal(READY_FACES.length, 10)
  assert.equal(new Set(READY_FACES.map((f) => f.name)).size, 10)
})

test("automatically assigned bot coins use unused ready faces before other types", () => {
  const others = []
  // Deliberately use the same id to start every allocation at the same candidate.
  for (let i = 0; i < READY_FACES.length + 20; i++) {
    const next = newFace("colliding-id", others)
    assert.ok(!others.some((face) => faceType(face) === faceType(next)))
    if (i < READY_FACES.length)
      assert.ok(READY_FACES.some((face) => faceType(face) === faceType(next)))
    others.push(next)
  }
  assert.equal(new Set(others.map(faceType)).size, READY_FACES.length + 20)
})

test("coin types reflect drawn accents, not aliases, rotations or invisible neon tone changes", () => {
  const first = { hue: 25, eyes: "pill", finish: "neon", lobes: 0, tone: "solid", turn: 0.1 }
  assert.equal(faceType(first), faceType({ ...first, hue: 0, tone: "light", turn: 0.9 }))
  assert.notEqual(faceType(first), faceType({ ...first, eyes: "dot" }))
  assert.notEqual(faceType(first), faceType({ ...first, lobes: 7 }))
  assert.notEqual(faceType(first), faceType({ ...first, finish: "matte" }))
  assert.notEqual(
    faceType({ ...first, finish: "matte" }),
    faceType({ ...first, finish: "matte", tone: "light" }),
  )
})

test("a duplicate is impossible until all maker types are occupied", () => {
  const every = HUES.flatMap(({ hue }) =>
    EYES.flatMap((eyes) =>
      FINISHES.flatMap((finish) =>
        LOBES.flatMap((lobes) =>
          (finish === "neon" ? ["solid"] : ["solid", "light"]).map((tone) => ({
            hue,
            eyes,
            finish,
            lobes,
            tone,
            turn: 0,
          })),
        ),
      ),
    ),
  )
  const missing = every.at(-1)
  const used = every.slice(0, -1)
  assert.equal(
    faceType(newFace("crowded", used)),
    faceType(missing),
    "find the last remaining type",
  )
  const reused = newFace("crowded", every)
  assert.ok(
    every.some((face) => faceType(face) === faceType(reused)),
    "reuse only when none are free",
  )
  assert.equal(
    faceType(shuffledFace("crowded", missing, used)),
    faceType(missing),
    "shuffle keeps the last unique type rather than selecting a twin",
  )
})

test("a Claude or Codex bot wears its agent's outline, which a saved record can't claim", () => {
  const { name: _name, ...pine } = READY_FACES[4]
  assert.equal(faceOf(pine, "bot-1", "claude").shape, AGENT_SHAPES.claude)
  assert.equal(faceOf(pine, "bot-1", "codex").shape, AGENT_SHAPES.codex)
  assert.equal(faceOf(pine, "bot-1").shape, undefined, "a Hermes bot has no agent outline")
  assert.equal(faceOf({ ...pine, shape: "terminal" }, "bot-1").shape, undefined)
  assert.equal(faceOf(pine, "bot-1", "gemini").shape, undefined)
  assert.equal(agentShape("claude"), "terminal")
  assert.equal(agentShape("codex"), "dewdrop")
})

test("an agent bot keeps every other pick as saved, and its outline is never saved", () => {
  const { name: _name, ...plum } = READY_FACES[8]
  const face = faceOf(plum, "bot-1", "codex")
  assert.ok(sameFace(savedFace(face), plum), "colour, eyes, finish and tone stay the owner's")
  assert.equal("shape" in savedFace(face), false)
  assert.equal(sameFace(face, plum), false, "the outline tells it apart from a disc")
})

test("an agent bot with no face starts in its agent's finish", () => {
  assert.equal(faceOf(undefined, "bot-1", "claude").finish, "clay")
  assert.equal(faceOf(undefined, "bot-1", "codex").finish, "matte")
  assert.equal(agentStart(defaultFace("bot-1"), "codex").finish, "matte")
  assert.deepEqual(agentStart(defaultFace("bot-1"), undefined), defaultFace("bot-1"))
})

test("an agent's outline is its own type, so it is no twin of a round coin", () => {
  const { name: _name, ...pine } = READY_FACES[4]
  assert.notEqual(faceType(faceOf(pine, "a", "claude")), faceType(pine))
  assert.notEqual(faceType(faceOf(pine, "a", "claude")), faceType(faceOf(pine, "a", "codex")))
  const shuffled = shuffledFace("seed", faceOf(pine, "a", "codex"), [])
  assert.equal(shuffled.shape, "dewdrop", "a shuffle keeps the outline")
})
