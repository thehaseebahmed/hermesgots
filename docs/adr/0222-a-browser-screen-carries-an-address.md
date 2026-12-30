# A browser screen carries an address

The browser screen is a picture and a thumb: a frame of the page, a tap and a scroll that land in it,
and a field at the bottom that sends text into it. The route behind it has taken a `go` action since
the screen was written — the app's own `BrowserAction` names it, `browser.py` navigates on it, and the
mock answers it — but no control ever sent one, so the screen had no way to be given a page.

That reads as a broken browser. The only place to type is the field labelled *Type into the page*, and
what that sends is `Input.insertText`, which writes into whatever the page has focused. A page with
nothing focused — the `about:blank` a browser starts on, a page the bot is reading — takes the text
nowhere, silently: no error, no change, no answer. A reader who types an address there has done the
one thing a browser is for and seen nothing happen at all.

**The decision: the screen carries an address bar above the page, and it sends `go`.**

What it holds is the page's own address, and the field follows the page the way a browser's does —
the bot's own navigation moves it too — while the reader is not typing in it, so a half-typed address
is never replaced under a thumb. What the reader types is read by one rule (`pageAddress`, in
`browser-address.ts`, import-free so the unit tier proves it): a scheme is kept where one was named,
`https` is given to a host that named none, and the loopback names a dev server answers on —
`localhost`, `*.localhost`, `127.0.0.1`, `[::1]` — get the `http` they actually listen on. Anything
else is refused in words under the field and posts nothing: another scheme, text that is no host at
all, `mailto:` and `javascript:` included, since the host's route only opens a web address and a
button that promises nothing is worse than a field that says no.

*Type into the page* stays exactly what it was. Two fields with two meanings is the point: one moves
the browser, the other types where the page's own caret is.

## Considered options

- **Let the text field mean an address when it looks like one.** Rejected: a login form's own field
  takes a URL-shaped value — an email, a callback address, a handle with a dot — and a field that
  guesses is one a reader cannot predict. It also leaves no field for typing into the page.
- **Have the bot navigate when the reader asks it in chat.** Rejected: the screen must work when no
  turn is running, which is most of the time a reader takes the browser over — that is what the
  takeover is for.
- **Send whatever was typed and let the host's route answer.** Rejected: the scheme the field left
  out and the `http` a loopback host needs are the app's to supply, the host takes an absolute
  address, and a refusal that costs a round trip is a worse answer than one given under the field.
- **Give the field to `Page.navigate` through the `text` action.** Rejected: `insertText` is text, not
  navigation; conflating them breaks typing into a page's form.

## Consequences

- `browser-address.ts` is a new import-free leaf beside `host-url.ts`, and `test-browser-address.mjs`
  runs it in the unit tier: a bare host, a port, the loopback names, a named scheme, and the text that
  is refused.
- The screen's error line moves under the address bar. It is the same sentence a failed input already
  used; a refusal the reader just caused belongs at the top of the screen they are looking at.
- `test-browser-navigate.tsx` drives the contract at the component tier: a bare address posts
  `{type: "go", url: "https://example.com/"}`, and text that is no address shows the sentence and
  posts nothing.
- The address is the screen's, not the session's: it moves that bot's one browser, which is what the
  takeover already drives. Per-session pages would give it a session to move.
