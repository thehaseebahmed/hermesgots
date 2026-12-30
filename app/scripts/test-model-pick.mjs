import assert from "node:assert/strict"
import test from "node:test"

import { pickOf, samePick, storedPick } from "../src/lib/model-pick.ts"

const sonnet = { provider: "anthropic", model: "claude-sonnet-4.5" }
const gpt = { provider: "openai", model: "gpt-5" }

const chat = (extra = {}) => ({ id: "c1", profileId: "bot-1", ...extra })

test("a chat with a pick names it, and one with the marker names nothing", () => {
  assert.deepEqual(pickOf(chat({ modelChoice: gpt })), gpt, "the reader's own pick")
  // The marker is the reader choosing Hermes's model: the run names nothing, so the host runs the
  // model it is configured with.
  assert.equal(pickOf(chat({ modelChoice: storedPick(undefined) })), undefined)
  assert.equal(pickOf(chat()), undefined, "and a chat nobody picked for names nothing")
})

test("a send names nothing for a pick it could not send", () => {
  // The run body dropped such a pick anyway; the answer names nothing, so a turn's label, drawn
  // from the same answer, can't name a model the run never named.
  assert.equal(pickOf(chat({ modelChoice: { provider: "", model: "local/llama" } })), undefined)
  assert.equal(pickOf(chat({ modelChoice: { provider: "auto", model: "local/llama" } })), undefined)
})

test("two picks naming one model are the same pick", () => {
  assert.equal(samePick(sonnet, { ...sonnet }), true)
  assert.equal(samePick(sonnet, gpt), false)
  assert.equal(samePick(sonnet, undefined), false, "a pick and no pick are never the same")
  assert.equal(samePick(undefined, sonnet), false)
})
