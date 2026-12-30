/**
 * One text read for the two things that need a file's words rather than a URL a element points at: a
 * page and a note. The read is the same — a bounded fetch, a cap by kind, a sentence that says what
 * went wrong — and only the row that names the file differs, so a test here proves the shared rule and
 * the two rows together.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { NOTE_MAX_BYTES, readNote } from "../src/lib/note-read.ts"
import { PAGE_MAX_BYTES, readPage } from "../src/lib/page-read.ts"

const answering = (body, init = {}) => async () => new Response(body, init)

test("a note is read as its own text", async () => {
  const markdown = "# Cleanup report\n\n- freed 2 GB\n"
  const read = await readNote("https://host.test/media?path=r.md&token=t", {
    fetch: answering(markdown, { status: 200, headers: { "content-type": "text/markdown" } }),
  })
  assert.deepEqual(read, { state: "ready", text: markdown })
})

test("a note and a page are served under the media route's one cap", () => {
  assert.equal(NOTE_MAX_BYTES, PAGE_MAX_BYTES)
  assert.equal(NOTE_MAX_BYTES, 25 * 1024 * 1024)
})

test("a note past the cap is refused in its own words, said up front or found after", async () => {
  const said = await readNote("https://host.test/x", {
    fetch: answering("", { headers: { "content-length": String(NOTE_MAX_BYTES + 1) } }),
  })
  assert.equal(said.state, "failed")
  assert.equal(said.note, "This note is larger than the 25 MB limit.")
  const unsaid = await readNote("https://host.test/x", {
    limit: 2 * 1024 * 1024,
    fetch: answering("x".repeat(2 * 1024 * 1024 + 1)),
  })
  assert.equal(unsaid.state, "failed")
  assert.equal(unsaid.note, "This note is larger than the 2 MB limit.")
})

test("a note that never answers fails as a note's", async () => {
  const read = await readNote("https://host.test/x", {
    timeoutMs: 10,
    fetch: (_url, init) =>
      new Promise((_resolve, reject) =>
        init.signal.addEventListener("abort", () => reject(new Error("aborted"))),
      ),
  })
  assert.deepEqual(read, { state: "failed", note: "The note took too long to load." })
})

test("a page's read still answers the shape its caller draws from", async () => {
  const read = await readPage("https://host.test/x", { fetch: answering("<p>hi</p>") })
  assert.deepEqual(read, { state: "ready", html: "<p>hi</p>" })
})

test("a host that answers with a status is said as the status, whatever is read", async () => {
  for (const read of [
    await readNote("https://host.test/x", { fetch: answering("no", { status: 401 }) }),
    await readPage("https://host.test/x", { fetch: answering("no", { status: 401 }) }),
  ])
    assert.deepEqual(read, { state: "failed", note: "The host answered 401." })
})
