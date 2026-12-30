# Kimi WebBridge is a second browser, driven by its own tools

A bot's built-in browser is a headless Chromium on its host, with its own logins. Some tasks need the
user's: a shop's cart, a site that bot-checks headless browsers, an account only the user is signed
in to. Kimi WebBridge reaches the user's own Chrome through an extension and a daemon beside it,
which answers `GET /status` and `POST /command` and checks no caller.

**The decision: WebBridge is a bot's second browser, in one of three modes, and the plugin drives it
through `webbridge_*` tools of its own.**

- `builtin`, the default: the built-in browser alone, as before.
- `alongside`: both, the bot choosing per task — headless for plain pages, the user's Chrome where a
  task needs their logins.
- `webbridge`: the user's Chrome alone; the built-in browser's tools are switched off.

The mode is kept per bot (`webbridge.py`) and enforced twice: an agent the API server builds is given
only the tools its mode allows (`webbridge_tools.trim_agent` and `wire`), and `before_tool` refuses a
switched-off tool on every other surface. Each tool is one daemon action, in a tab group per Hermes
task (`gots-<task>`).

## Considered options

- **Translate `browser_*` calls to WebBridge.** Rejected: `browser_exec` runs Python against
  browser-harness helpers over CDP, not a list of actions, so there is nothing to translate a call
  into.
- **A CDP shim the built-in tools drive unchanged.** Rejected for now: WebBridge's command API is a
  request and an answer, while the harness waits on CDP events (new targets, loads, dialogs), and
  `chrome.debugger` refuses `Browser.*`.
- **One browser per bot, no alongside.** Rejected: the owner's own routing sends plain browsing to
  headless and only logged-in work to their Chrome, so either-or would lose the split.

## Consequences

- The address is loopback by default, or `https` behind a tunnel the user runs; plain `http` off
  loopback is refused (`insecure_address`), since the daemon checks no caller.
- No upload tool: WebBridge's takes paths on the browser's computer. Screenshots and PDFs come back
  through `cdp` as bytes and are kept under the bot's plugin data, never at a path the model names.
- `webbridge_eval`, `webbridge_cdp` and `webbridge_network` answer `scripts_off` until the owner turns
  page scripts on, and so does a screenshot of one element, whose box is read by a script: off means
  no script runs in the user's pages at all.
- Every refusal carries a code — a tool's `{ error, code }` and `before_tool`'s block alike — the
  daemon's own or one of the plugin's (`webbridge.py` and `webbridge_tools.py` are the list), so
  nothing reads a message to decide. The app acts on `webbridge_off`, `browser_off` and `scripts_off`.
- The phone's live view and Take over stay the built-in browser's: the user is at their own Chrome.
  (Superseded in part by ADR 0243: the user can now take their Chrome over, which holds the bot's
  webbridge tools out until they give it back.) A
  WebBridge session's row in the Browser tab carries `browser: "webbridge"`, is keyed apart from the
  built-in browser's row for the same task, and is settled by each navigate in that task.
- Canvas checks stay on the built-in browser whatever the mode.
