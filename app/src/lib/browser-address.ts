/**
 * An address a reader types for the bot's browser, as the browser is sent it.
 *
 * The screen's field takes what a person types on a phone — `example.com`, `localhost:3000`, or a
 * pasted address — and the page's route takes an address a browser opens, so the one rule for the
 * gap between them lives here: a scheme is kept where one was named, `https` is given to a host that
 * named none, and a host the bot's own machine answers on gets the `http` a dev server listens on.
 * Anything else — another scheme, no host at all — is nothing, because the host refuses it in words
 * and a button that promises nothing is worse than a field that says no.
 *
 * Import-free, so the screen that sends it and `scripts/test-browser-address.mjs` read one rule.
 */

import { schemeOf } from "./host-url.ts"

/**
 * Whether a typed host is one this machine answers on. The loopback names and addresses only: a
 * private-range address may as easily be an `https` service, and a reader who meant `http` there can
 * type it, where `localhost:5173` typed bare is never a certificate.
 */
function loopback(host: string) {
  const bare = host.replace(/^.*@/, "").replace(/:\d+$/, "").toLowerCase()
  return (
    bare === "localhost" ||
    bare.endsWith(".localhost") ||
    bare === "127.0.0.1" ||
    bare === "[::1]" ||
    bare === "::1"
  )
}

/**
 * A host and an optional port, the way the field is typed when no scheme is: `example.com`,
 * `localhost:5173`, `[::1]:3000`, each followed by a path, a query, a fragment or the end. Anything
 * else in the front position — `mailto:someone@example.com`, `javascript:alert(1)` — is a scheme or
 * text, never a host, so it is refused here rather than handed to the parser to make a URL of.
 */
const HOST = /^(\[[0-9a-f:.]+\]|[^:/@?#\s]+)(:\d+)?(?=[/?#]|$)/i

/**
 * What the browser is told to open, or `undefined` where the text is no address it can open: the
 * origin and path a URL parser keeps, with the scheme the field left out supplied.
 */
export function pageAddress(typed: string): string | undefined {
  const text = typed.trim()
  if (!text) return undefined
  const scheme = schemeOf(text)
  if (scheme) {
    if (scheme !== "http" && scheme !== "https") return undefined
  } else if (!HOST.test(text)) {
    return undefined
  }
  const authority = text.split(/[/?#]/)[0]
  let url: URL
  try {
    url = new URL(scheme ? text : `${loopback(authority) ? "http" : "https"}://${text}`)
  } catch {
    return undefined
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined
  if (!url.hostname) return undefined
  return url.href
}
