---
status: accepted
---

# A Hermes sign-in comes back by a link, not a poll

After a Hermes sign-in ([ADR 0364](0364-a-hermes-sign-in-is-traded-for-the-hosts-key.md)) the browser
is on the host's page and the app still needs the code. The page sends it back by a link: to the return
screen on the web app's own origin, or to `gots://link` for the Android, Mac and Windows apps. Polling
the host would work the same everywhere, and would skip every platform's trouble with return links. It
would also let an attacker start a sign-in, send someone its address, and collect the key once that
person approved it.

- **The host returns only to addresses it already trusts**: `gots://link`, the Gots web app, or a web
  origin it allows to call its API. It refuses `*` and the native apps' own page origins, which any program on a computer
  can listen on.
- **The page presses for the person only where nobody else can collect the code** (see below).
  Where it waits for **Link**, it names the host and where the code will go, in words: “Gots on this
  device” for `gots://link`, which another app could claim too, so it also says to link only what was
  started in Gots. A web origin keeps its address, the one thing that tells it from another.
- **The app takes only a return it started.** It keeps the secret on the device and trades the code at
  the address the person typed. When the host that signed them in names another address, the app shows
  both and asks first, since a false host could send a person to a true host's sign-in to take its key.
- **There is no copy-and-paste return.** It would rescue a browser that shares no storage with the
  installed app, and it would give an attacker a link to ask people for.

## When the page goes without a press

Amended after the first release: a sign-in took too many steps, and nobody should have to run
`hermes gots link` for it.

- **A return to a web origin needs no press.** Only that origin receives the code, and it ignores a
  return it did not start. A loopback origin keeps the press, since any program on the device can
  listen there and would collect a code unseen.
- **A return to `gots://link` needs no press only just after the person typed their login on this
  host's own login page.** Any app can claim `gots://` and start a sign-in with a secret of its own.
  Three things must agree: the session is a password provider's, which an identity provider's silent
  sign-in never is; the page's referrer is the login page; and the history entry it left, which the
  browser alone records (`navigation.activation`), is the login page too. A site that moves a login
  page on has the wrong referrer, and an app that names a referrer leaves no such history. A reload,
  back or forward, and a browser without the Navigation API, keep the press. Chrome drops an `https`
  referrer an Android app names; a browser that did not, in a tab it reused for that app, is what
  this does not cover.
- **A browser may refuse to leave for an app with no press**, and does not say so, so the page shows
  **Open Gots**, which goes to the same address.
- **The typed address stands where the Webapp's host name vouches for it.** The app sends it as
  `host`, and the grant answers it when its host name is the one the browser reached the Webapp by, or
  when it is the saved address. Otherwise it answers the saved address and the app asks. Ports are
  not compared, since the Webapp and the API server differ by theirs, so another server on the same
  machine is vouched for too, and would be given the key by a person who typed its address. The page
  asks nothing about it: it could only repeat the address they just typed, and a typed API key goes to
  whatever address it is typed beside as well.
- **A host nobody linked by hand is set up by its first sign-in.** The running API server allows the
  Gots origins beside its owner's, and the first traded code saves the vouched address, turns the Gots
  platform on and arms the served profiles. It is done at the trade, not the grant: a page another
  site can send a signed-in browser to gives a code with no press, and only the app holding the secret
  can trade it. Nothing sets a password, turns the Webapp on or opens it to a network.

## Consequences

- An installed web app whose sign-in finishes in a browser with separate storage, as an iPhone's may,
  can't link this way. It says to start again on that device, and the API key still works there.
- Another app on the device can claim `gots://`. It can't use a code Gots started, as it lacks the
  secret. It can use one it started itself, which is what the rule above for `gots://link` is for.
