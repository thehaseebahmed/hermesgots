/**
 * The one rule for an untrusted document drawn in a frame (ADR 0114): an opaque-origin
 * `<iframe sandbox="allow-scripts" srcdoc>` — never `allow-same-origin` — whose head starts with a
 * policy and the safety scripts, ahead of anything the document's author wrote.
 *
 * The policy is the caller's, so the boxes that draw such a document (a canvas, the Previewer's page)
 * may differ in what they let in; the safety scripts are the same for all of them. A canvas composes
 * this with its theme, compiled classes and bridges; a page needs nothing more.
 *
 * Import-free, so `scripts/test-canvas-document.mjs` runs it as a pure rule.
 */

/**
 * A sandboxed document's policy, put together from its parts: nothing leaves the frame, and nothing
 * loads from outside it but an image over https (ADR 0134) — unless `webImages` is off — and, where
 * a `source` origin is named, that origin's scripts, styles, images and fonts. Every policy here is
 * built by this one function, so no caller rewrites another's string.
 */
export function sandboxPolicy({
  source,
  webImages = true,
}: { source?: string; webImages?: boolean } = {}): string {
  const from = source ? ` ${source}` : ""
  const images = `data: blob:${webImages ? " https:" : ""}${from}`
  return (
    `default-src 'none'; script-src 'unsafe-inline'${from}; style-src 'unsafe-inline'${from}; ` +
    `img-src ${images}; font-src data:${from}; connect-src 'none'; frame-src 'none'; form-action 'none'`
  )
}

/** The policy a sandboxed document is drawn under by default. */
export const SANDBOX_CSP = sandboxPolicy()

/**
 * WebRTC, taken away before the page's own scripts run: a peer connection is a way out of the
 * sandbox that no policy covers, and a sandboxed page has no reason to open one.
 */
export const NO_PEER = `(function(){var names=["RTCPeerConnection","webkitRTCPeerConnection","mozRTCPeerConnection"];for(var i=0;i<names.length;i++){try{delete window[names[i]]}catch(e){}try{window[names[i]]=undefined}catch(e){}}})()`

/**
 * A form's submit, kept on the page it was made on. `form-action 'none'` refuses the navigation, so
 * without this the reader is left on a refusal with the page's state gone; the guard cancels the
 * default instead, and the page stays whole.
 *
 * It listens on `window` in the bubble phase: a submit travels from the form up to the window, so every
 * handler the page put on the form or on a field has already run and kept whatever it did, and a submit
 * the page prevented itself arrives already prevented and is left alone. Only an unprevented submit is
 * cancelled, so nothing the page means to happen is taken away from it. One it put on the window itself
 * is registered after this and runs afterwards, which is the cost of being first in the head. The policy
 * does not move: this cancels a navigation, it does not permit one.
 */
export const SUBMIT_IN_PLACE = `(function(){addEventListener("submit",function(event){if(event&&!event.defaultPrevented){event.preventDefault()}},false)})()`

/** HTML5 ASCII whitespace only: non-breaking spaces and other Unicode spaces open the body. */
function isAsciiSpace(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\f" || ch === "\r"
}

/** Where the tag opened at `at` closes: its first `>` outside an HTML5 quoted attribute value, or -1 for never. */
export function tagEnd(html: string, at: number): number {
  let state: "space" | "name" | "after-name" | "before-value" | "double" | "single" | "unquoted" =
    "space"
  for (let i = at; i < html.length; i += 1) {
    const ch = html[i]
    if (state === "double") {
      if (ch === '"') state = "space"
      continue
    }
    if (state === "single") {
      if (ch === "'") state = "space"
      continue
    }
    if (ch === ">") return i
    if (ch === "<") return -1
    if (state === "space") {
      if (isAsciiSpace(ch) || ch === "/") continue
      state = "name"
    } else if (state === "name") {
      if (ch === "=") state = "before-value"
      else if (isAsciiSpace(ch)) state = "after-name"
      else if (ch === "/") state = "space"
    } else if (state === "after-name") {
      if (isAsciiSpace(ch)) continue
      if (ch === "=") state = "before-value"
      else if (ch === "/") state = "space"
      else state = "name"
    } else if (state === "before-value") {
      if (isAsciiSpace(ch)) continue
      if (ch === '"') state = "double"
      else if (ch === "'") state = "single"
      else state = "unquoted"
    } else if (isAsciiSpace(ch)) {
      state = "space"
    }
  }
  return -1
}

/** Where an HTML5 comment starting at `lt` ends (`<!-->`, `<!--->`, `-->`, or `--!>`), or -1 if unclosed. */
function commentEnd(html: string, lt: number): number {
  const body = lt + 4
  if (html[body] === ">") return body + 1
  if (html.startsWith("->", body)) return body + 2
  const normal = html.indexOf("-->", body)
  const bang = html.indexOf("--!>", body)
  if (normal === -1 && bang === -1) return -1
  if (bang !== -1 && (normal === -1 || bang < normal)) return bang + 4
  return normal + 3
}

/**
 * Where the page's real `<head>` starts. Per CSP3 §4.2.1 and HTML5 parsing rules, only an optional
 * leading BOM, ASCII whitespace, comments, one `<!doctype>` before `<html>`, and one `<html>` tag
 * may appear before `<head>`; anything else ends the walk with `null` so a fresh head is prepended
 * ahead of page markup.
 */
export function findHead(html: string): { index: number; length: number } | null {
  let at = html.charCodeAt(0) === 0xfeff ? 1 : 0
  let seenDoctype = false
  let seenHtml = false
  while (at < html.length) {
    while (at < html.length && isAsciiSpace(html[at])) at += 1
    if (at >= html.length) return null
    if (html[at] !== "<") return null
    if (html.startsWith("<!--", at)) {
      const next = commentEnd(html, at)
      if (next === -1) return null
      at = next
      continue
    }
    if (!seenDoctype && !seenHtml && /^<!doctype(?=[\t\n\f\r >])/i.test(html.slice(at, at + 16))) {
      const end = html.indexOf(">", at + 9)
      if (end === -1) return null
      seenDoctype = true
      at = end + 1
      continue
    }
    const name = /^<([a-z][a-z0-9-]*)(?=[\t\n\f\r />])/i.exec(html.slice(at, at + 64))
    if (!name) return null
    const end = tagEnd(html, at + name[0].length)
    if (end === -1) return null
    const tag = name[1].toLowerCase()
    if (tag === "head") return { index: at, length: end + 1 - at }
    if (tag === "html" && !seenHtml) {
      seenHtml = true
      at = end + 1
      continue
    }
    return null
  }
  return null
}

/**
 * The policy a page the Previewer draws from a folder on the host is held to (ADR 0135): the
 * sandbox's, with the host's origin let in for its scripts, styles, images and fonts. The origin is
 * all a policy can name and still survive a redirect; what the page reaches on it is the folder its
 * token covers, which the host's route enforces. Connections, frames and form posts stay shut.
 */
export function folderPolicy(folder: string): string {
  return sandboxPolicy({ source: new URL(folder).origin })
}

const attribute = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")

/**
 * A page as the Previewer draws it: the sandbox head first, and — where the page lies in a folder the
 * host signed — a `<base href>` at that folder right after the policy, ahead of any of the page's
 * own markup, so every relative URL it names or its scripts build resolves there. A page with no
 * folder (one staged and not yet sent) is drawn under the plain sandbox policy, without its files.
 */
export function previewerPage(html: string, folder?: string): string {
  if (!folder || !/^https?:\/\//i.test(folder))
    return sandboxedDocument(html, { policy: SANDBOX_CSP })
  return sandboxedDocument(html, {
    policy: folderPolicy(folder),
    afterPolicy: `<base href="${attribute(folder)}">`,
  })
}

/**
 * The markup with the sandbox head put first in its head: the policy, then `afterPolicy` (styles a
 * caller wants ahead of the scripts), then the safety scripts, then `afterSafety` (scripts a caller
 * hands the page). A meta policy only governs what follows it, so markup with no head of its own gets
 * one prepended rather than being drawn with the page ahead of its policy.
 */
export function sandboxedDocument(
  html: string,
  {
    policy,
    afterPolicy = "",
    afterSafety = "",
    head = findHead(html),
  }: {
    policy: string
    afterPolicy?: string
    afterSafety?: string
    /** The page's head, where the caller has found it already. */
    head?: { index: number; length: number } | null
  },
): string {
  const prefix =
    `<meta http-equiv="Content-Security-Policy" content="${policy}">` +
    afterPolicy +
    `<script>${NO_PEER}</script>` +
    `<script>${SUBMIT_IN_PLACE}</script>` +
    afterSafety
  if (!head) return `<head>${prefix}</head>` + html
  const at = head.index + head.length
  return html.slice(0, at) + prefix + html.slice(at)
}
