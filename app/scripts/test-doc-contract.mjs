import assert from "node:assert/strict"
import test from "node:test"

import { documentTransport } from "../src/lib/doc-transport.ts"

const answer = (status, body) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
  })

test("the document API keeps its etag and 412 contract", async () => {
  const calls = []
  const responses = [
    answer(404),
    answer(200, { etag: "e1", data: { a: 1 } }),
    answer(200, { etag: "e2" }),
    answer(412),
    answer(500, { error: "Server broke" }),
    answer(204),
    answer(500, { error: "Server broke" }),
  ]
  const docs = documentTransport(
    async (method, doc, body) => {
      calls.push({ method, doc, body })
      return responses.shift()
    },
    async (response) => new Error((await response.json()).error),
  )

  assert.equal(await docs.getDoc("bots"), null)
  assert.deepEqual(await docs.getDoc("bots"), { etag: "e1", data: { a: 1 } })
  assert.equal(await docs.putDoc("bots", { a: 2 }, "e1"), true)
  assert.equal(await docs.putDoc("bots", { a: 2 }, "e1"), false)
  await assert.rejects(() => docs.putDoc("bots", { a: 2 }, "e1"), /Server broke/)
  await docs.deleteDoc("bots")
  await assert.rejects(() => docs.deleteDoc("bots"), /Server broke/)

  assert.deepEqual(calls, [
    { method: "GET", doc: "bots", body: undefined },
    { method: "GET", doc: "bots", body: undefined },
    { method: "POST", doc: "bots", body: { data: { a: 2 }, etag: "e1" } },
    { method: "POST", doc: "bots", body: { data: { a: 2 }, etag: "e1" } },
    { method: "POST", doc: "bots", body: { data: { a: 2 }, etag: "e1" } },
    { method: "DELETE", doc: "bots", body: undefined },
    { method: "DELETE", doc: "bots", body: undefined },
  ])
})
