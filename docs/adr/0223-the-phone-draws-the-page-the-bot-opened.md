# The phone draws the page the bot opened

The pump behind the browser screen holds one CDP connection and draws one page: it enables
`Target.setDiscoverTargets`, and on the page target it is told about it attaches, starts
`Page.startScreencast` and feeds the newest JPEG to the phone. The intent, stated in its own module,
is that the page the agent acts on and the page the user sees are the same page.

They were not. `Target.targetCreated` recorded a new page's id and called `_attach`, and `_attach`
returned immediately while any session was attached — which, after the first page, is always. So the
pump's session stayed on the page it found at launch, and the only time it ever moved was when that
page was destroyed.

That is the case the agent's own browsing makes all the time: Hermes's browser harness navigates with
`new_tab(url)` — the helper its prompt hands the model for a first navigation — and that opens a page
target whenever the current one is not blank, as a link with `target="_blank"` or a popup also does.
The reader watched the page the turn began on, while the bot read a site in a tab the frame never
attached to, and the phone's taps went to the page the bot had left.

**The decision: a page target that appears becomes the page the phone draws.**

The pump lets go of the session it was drawing (`Target.detachFromTarget`) before attaching the newest
page, so one screencast feeds the screen at a time and no frame from the old page is acknowledged
against the new session. A target that is not a page — a worker, an iframe target that already belongs
to its page — moves nothing. A page that closes still gives way to the newest one left, as it did.

## Considered options

- **Attach to the target Hermes names for this turn.** Rejected as unavailable: the browser provider's
  contract is a `cdp_url` and a session id, with no channel for a target, and Hermes's own client
  attaches browser-wide and picks the first page target itself.
- **Keep the first page and let the bot come back to it.** Rejected: that is the bug. A harness tab is
  where the work happens, and a screen that shows the page it started on shows nothing of the turn.
- **Attach on the address poll instead of the event.** Rejected: the event is what says a page exists;
  polling the address afterwards would attach a second late and still need the same detach.

## Consequences

- One screencast is live at a time: the old session is detached before the new one is attached, and
  `Page.enable` and `Page.startScreencast` are sent again on the attach that answers.
- A page the site opens by itself — a popup, a link with `target="_blank"` — takes the screen, because
  it is the newest page. That is the same rule the bot's own tab follows, and a reader who wants the
  page before it can press Back.
- A reader's takeover still drives one page: the newest one, which is where the bot is.
- Hermes's own supervisor, which attaches to the first page target for dialogs and vault fills, keeps
  its own session; the two attachments are separate and neither detaches the other.
- `FollowTest` in `plugin/tests/test_browser_session.py` proves the decision off a recording socket, so
  it runs where no Chromium is installed: a page appearing detaches and attaches in that order, a
  worker target moves nothing, and a closed page gives way to the newest left.
