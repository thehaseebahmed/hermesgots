/**
 * The address a reader types for the bot's browser: what the screen sends, and what it refuses.
 *
 * The field takes what a thumb types — a bare host, a host and a port, a pasted address — and the
 * host's route takes an address a browser opens, so the rule between them is proved here: `https`
 * where none was named, `http` for the loopback names a dev server sits on, and nothing at all for
 * text that is no address, so the screen never posts one the host would refuse.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { pageAddress } from "../src/lib/browser-address.ts"

test("a bare host is given the https a phone expects", () => {
  assert.equal(pageAddress("example.com"), "https://example.com/")
  assert.equal(pageAddress("  example.com/docs?q=1 "), "https://example.com/docs?q=1")
})

test("the loopback names a dev server sits on are given http", () => {
  assert.equal(pageAddress("localhost:5173"), "http://localhost:5173/")
  assert.equal(pageAddress("127.0.0.1:8642/health"), "http://127.0.0.1:8642/health")
  assert.equal(pageAddress("[::1]:3000"), "http://[::1]:3000/")
  assert.equal(pageAddress("gots.localhost"), "http://gots.localhost/")
})

test("a scheme the reader named is the one kept", () => {
  assert.equal(pageAddress("http://example.com"), "http://example.com/")
  assert.equal(pageAddress("HTTPS://Example.COM/Path"), "https://example.com/Path")
})

test("text that is no address a browser opens is nothing", () => {
  assert.equal(pageAddress(""), undefined)
  assert.equal(pageAddress("   "), undefined)
  assert.equal(pageAddress("not an address"), undefined)
  assert.equal(pageAddress("https://"), undefined)
  assert.equal(pageAddress("javascript:alert(1)"), undefined)
  assert.equal(pageAddress("file:///etc/passwd"), undefined)
  assert.equal(pageAddress("mailto:someone@example.com"), undefined)
})
