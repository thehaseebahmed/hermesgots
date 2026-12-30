# A canvas from elsewhere runs under a tighter sandbox

A canvas's sandbox (ADR 0114) was drawn for a page the user's own bot wrote at the user's request. Two
openings in it were acceptable there and are not for a page written somewhere else, which an import
or the Gallery will bring: the policy allows `img-src https:`, so page code can set an image's address
at run time and carry what it read out in the URL — the write-time scan reads markup and cannot see
it — and the four host reads (`usage`, `routines`, `projects`, `sessions`, the last answering every
chat's title) need no consent. `window.open` also posted its call with no check that the reader asked.

A canvas now carries `foreign` (`canvases.foreign_page`, schema v87). Only an import sets it, a build
that edits the page keeps it, and the user clears it with the Trust button on the banner a foreign page stands under (`POST canvases/{id}`
`{foreign: false}`); no route sets it to true. While it is set:

- the app draws the page under `FOREIGN_CANVAS_CSP`, the same policy with images only from `data:`
  and `blob:`, and a build's own check draws it under that policy too (`canvas_checks.check`'s
  `foreign`), so a page is never judged as something the reader will not see;
- each host read asks the reader once, as a declared tool does, under a grant named `host.<shape>`.
  The host enforces it (`canvases.may_read`), answering `consent_required` or `denied`; only a foreign
  canvas may be granted one, no version may declare one of the four names, and trusting the canvas
  drops the answers it held. `host.` is one constant on both sides (`page_calls.HOST_GRANT`,
  `canvas-bridge.ts`'s `HOST_GRANT`), held together by a test;
- an `open` call is honoured only while the parent's `navigator.userActivation.isActive` is true and
  the canvas's frame holds focus; a browser that can't say is refused. A tap inside the sandboxed
  frame reaches the parent's activation and focuses the frame (checked in Chromium), and the check is
  the parent's, so page code posting the call itself gains nothing on its own.

The page's own navigation is not a fourth opening: `location.href = "https://…"` or a `<meta
http-equiv="refresh">` set at run time would carry data out the way an image does, but a frame's
navigation is held to its parent's `frame-src`, and the app's `index.html` carries `frame-src
'self'`. Checked in Chromium on 2026-11-30: with that meta both navigations reach nothing, without it
both do. That meta is what closes it, for every canvas.

What the activation check does not close: activation is the window's and lasts about five seconds,
and focus stays on the frame after the reader taps it. So a page that retries `open` on a timer gets
its tab opened by the reader's next tap anywhere while the frame still holds focus — a tap on the
canvas itself, or one that leaves focus where it was — not only by a tap on its link. Accepted: it
can open a tab, the tab carries only what the URL does, and the same page could ask for the tap
honestly; a consent per link would ask at every link a page draws.

A canvas the user's own bot wrote is unchanged: the user asked for that page, and tightening it would
cost pages that load a picture from the web for a threat that needs a hostile author.

## Consequences

- An imported page that draws a web image shows it broken until the user trusts it; the canvas craft
  skill tells a build to carry its images inline, so a page written to be shared keeps them.
- Trust is one-way and sticky: it is the user vouching for the page, so a later build does not undo it.
- A host older than this plugin has no flag to give; the app reads an absent `foreign` as not foreign.
- An app older than this plugin, talking to a host that holds a foreign canvas, draws it under the
  ordinary policy and opens its links without a tap, because it has never heard of the flag. The host
  still refuses its four reads until they are answered, so the reads stay closed whatever app asks;
  the image and the link are the app's to enforce, and only a current app does.
