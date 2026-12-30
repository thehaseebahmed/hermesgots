# A canvas is drawn in the plugin's own headless Chromium

**Reverses in part [ADR 0171](0171-a-canvas-is-checked-on-its-host-after-its-run.md)**
(2026-12-14): a canvas's checks and its widget renders are drawn by the plugin in a headless Chromium
on the gateway host, not through Hermes's agent browser. The harness, the tests, the screenshots and
everything a check answers stand as that record has them.

**Narrowed by [ADR 0317](0317-widgets-are-drawn-on-the-phone-alone.md)**: the headless Chromium draws
a canvas's checks and nothing else. A widget is drawn on the phone, and `info` no longer answers
`canvas_widgets` or `widget_reason`; what is said of drawing widgets below is how it was.

ADR 0171 drew a build's draft through Hermes's own browser backend (`browser_exec`), and widget
renders followed it. That backend is the agent's browser, and Hermes places it where the agent's
terminal runs (`bots/desktop/placement.py`): on the gateway for a local terminal, inside the sandbox
for a Docker or SSH one, and nowhere for Modal, Daytona or Vercel. In a sandbox it is launched headed
on the sandbox's own desktop, which only the `nousresearch/hermes-sandbox:desktop` image carries. So a
host whose agent ran in a plain sandbox image drew no widget and checked no build, and the only fix on
offer was to run every agent on the desktop image. The widget bridge made it worse: it listens on the
gateway's loopback, which a browser inside a container cannot reach, and Hermes refuses private
addresses to a browser whose terminal is not local.

A widget is a picture of the plugin's own page. It has nothing to do with where the agent works, so it
is drawn where the page and the bridge are: `plugin/headless.py` starts a headless Chromium on the
gateway for one drawing, with a throwaway profile, drives one tab over CDP (open the harness, set the
size, the scale and the colour scheme, call the harness, screenshot) and stops it. The Chromium is the
one the Gots browser already finds (`browser.chromium_executable`: Hermes's own pick, its pinned path,
then the host's), and a host with none asks Hermes's launcher to install one in the background,
whatever the terminal backend. It drives the tab with the `websockets` sync client, which Hermes's own
browser tools already pull in; a host without it answers that reason rather than failing a drawing.
`canvas_checks.available()` and so `canvas_widgets` in `info` now mean a Chromium on the gateway, the
`websockets` client and the harness in the plugin; `widget_reason` names the missing one. The launch,
the DevTools port, the sandbox fallback and the process-group stop are `browser.py`'s own helpers,
shared with the Gots browser rather than copied.

A drawing's browser is kept off the network. The harness writes the canvas into a sandboxed frame
under a content policy, but a script placed ahead of the document's `<head>` runs before that policy
is parsed. So Chromium is launched with every connection sent to a proxy that does not exist
(`--proxy-server=http://127.0.0.1:9`), with only the address the drawing needs let past it: the
widget bridge's own `host:port`, which serves the harness and answers only its token, and nothing at
all for a check, whose harness is a file on disk. WebRTC is held to the proxy too, so a page cannot
reach the host's network around it.

ADR 0171 rejected the plugin shipping its own browser as "a new install on every host". That no longer
holds: the plugin already drives its own headless Chromium for the Gots browser (`plugin/browser.py`),
and this reuses the same binary and Hermes's same installer, so nothing new is installed.

## Considered options

- **Running the agent on the desktop image.** Rejected: it ties a picture of a widget to the image the
  agent's sandbox happens to run, and still draws nothing on a cloud sandbox.
- **`browser.placement: gateway`.** Rejected: it moves the agent's own browser out of its sandbox to
  draw a widget, which is the wrong trade for the agent's browsing.
- **Rendering without a browser (Satori, resvg).** Rejected: a widget is HTML with script, and the
  harness runs the same frame code the app does.
- **Drawing on the phone in a WebView.** Rejected: an Android widget has no WebView, and drawing one
  off screen from a worker is fragile and costs the phone's battery.
- **Keeping one browser open between drawings.** Rejected for now: a widget is drawn at most once a
  minute per size and mode, so a second to launch is cheaper than a browser held open and a profile
  shared between drawings.

## Consequences

- A host with Chromium on the gateway draws widgets and checks builds whatever its terminal backend,
  the plain `hermes-sandbox` image and Modal, Daytona and Vercel included.
- The gateway runs the bot's widget and page script in a Chromium of its own, inside the harness's
  sandboxed frame and its policy, as ADR 0171 already accepted for the Hermes host, and with the
  browser itself off the network but for the bridge, so a script the policy has not reached yet still
  reaches nothing on the host or beyond it.
- Every drawing has one deadline, from launch to screenshot: a browser that never listens, never
  finishes its handshake or hangs on a page is stopped by its process group within a second of it,
  and its profile removed.
- Drawings no longer go through Hermes's browser URL policy or its human-takeover lease: the pages are
  the plugin's own harness on loopback or on disk, and the bridge answers only its token.
- One widget drawing runs at a time on a host (`_render_lock`), so a phone asking for every size at
  once costs one extra Chromium at a time, not six.
- The plugin's tests draw with a planted page; `test_headless` drives a stand-in browser over a real
  socket, including one that never answers, and draws the real harness and proves the network lockdown
  where the machine has a Chromium (CI installs one for the plugin job).
