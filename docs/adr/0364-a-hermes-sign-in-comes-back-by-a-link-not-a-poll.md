---
status: accepted
---

# A Hermes sign-in comes back by a link, not a poll

After a Hermes sign-in ([ADR 0363](0363-a-hermes-sign-in-is-traded-for-the-hosts-key.md)) the browser
is on the host's page and the app still needs the code. The page sends it back by a link: to the return
screen on the web app's own origin, or to `gots://link` for the Android, Mac and Windows apps. Polling
the host would work the same everywhere, and would skip every platform's trouble with return links. It
would also let an attacker start a sign-in, send someone its address, and collect the key once that
person approved it.

- **The host returns only to addresses it already trusts**: `gots://link`, or a web origin it allows to
  call its API. It refuses `*` and the native apps' own page origins, which any program on a computer
  can listen on.
- **The page waits for a press on Link**, and shows where the code will go. Someone already signed in
  would otherwise give a code away by opening an address.
- **The app takes only a return it started.** It keeps the secret on the device and trades the code at
  the address the person typed. When the host that signed them in names another address, the app shows
  both and asks first, since a false host could send a person to a true host's sign-in to take its key.
- **There is no copy-and-paste return.** It would rescue a browser that shares no storage with the
  installed app, and it would give an attacker a link to ask people for.

## Consequences

- An installed web app whose sign-in finishes in a browser with separate storage, as an iPhone's may,
  can't link this way. It says to start again on that device, and the API key still works there.
- Another app on the device can claim `gots://`. It can't use a code Gots started, as it lacks the
  secret.
