---
status: accepted
---

# A Hermes sign-in is traded for the host's key

A host links by its API key, from a QR code or typed by hand. A person who already signs in to that
host's Hermes should be able to link with that login instead. Hermes checks its logins on the Webapp,
which refuses requests from the app's origins, while the API server the app calls takes only the key.
So the plugin serves a page on the Webapp that gives a signed-in person a one-use code, and a route on
the API server that takes the code and answers with the host's API key.

- **The device ends up holding the same key a QR code gives.** Every route, the sync group and the
  native apps already work with it. Access of its own for each device would need a second kind of
  credential on every one of them.
- **Two routes on the API server take no key**: where to sign in, and the trade. The app has no key yet
  when it calls them. The trade needs a random code and the random secret the app started with. The host
  keeps only their hashes, for two minutes, and removes the code before it compares the secret.
- **Everyone Hermes lets in may link.** Hermes has one owner, and treats each account a sign-in admits
  as that owner, with the same chats, agent and terminal. `hermes gots link` warns when a login can
  admit more than one account, and a sign-in no longer needs that command to have run.
- **Only the default profile's Webapp gives a code**, because the key it is traded for is the default
  profile's.

## Considered options

- **A code signed with the API key, and nothing stored.** Whoever saw a code could test guesses of a
  weak key against it, and a restart would forget which codes were used.
- **A password form in Gots.** It would cover one kind of login, and Gots would handle the password.

## Consequences

- A key outlives the login that earned it. Changing the password, or removing someone at the identity
  provider, does not end a device's access. Changing the host's key does, and every device then links
  again.
- Signing in needs Hermes 1.0 or newer with its Webapp reachable. Older hosts keep the QR code and key.
