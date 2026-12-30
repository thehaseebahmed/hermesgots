# A password manager is unlocked from the app, not through the chat

Hermes's `browser_vault` tool fills a login out of 1Password or Bitwarden, and an external manager is
locked until someone types its master password. Hermes asks for that password only through a masked
prompt the surface owns: the CLI panel, the TUI gateway's `vault.unlock_prompt` request to a local
viewer (`gateway/session_vault_prompt.py`), the Desktop dialog. A `/v1/runs` turn is an `api_server`
turn, which installs no such prompt, and `can_prompt_here` answers False there before any callback is
looked at (`_no_user_can_answer` counts `api_server` as unattended). So in a Gots chat the tool
answers `unlock_unavailable`, its listing marks the manager `unavailable_in_this_session`, and an
agent rightly refuses a master password typed into the chat.

**The decision: Gots unlocks a manager the way Hermes's Desktop does from Settings, not through the
agent's prompt.** The Desktop's `vault.sources`, `vault.unlock` and `vault.lock` RPCs
(`tui_gateway/methods_vault.py`) are mirrored on the API server, where the app can reach them, as
`GET vault`, `POST vault/unlock` and `POST vault/lock` (`plugin/vault.py`, `info` feature
`vault_unlock`). They call Hermes's own `enabled_backends`, `backend.unlock` and `unlock.lock` in the
request's profile scope, so the token the manager's CLI mints lives where Hermes keeps every unlock —
process memory, keyed by the profile's home and the backend, dropped at its idle TTL — and the
agent's next `browser_vault` call in that process finds the manager unlocked, exactly as after an
unlock from the Desktop. An unlock answers success only once the manager reports itself unlocked,
and a lock answers the managers as they stand afterwards, so neither route claims what it didn't
see; anything other than a refusal is a `vault_failed` 502 in words, never a bare 500 a screen would
read as a wrong password.

In the thread, a `browser_vault` call whose result carries one of the tool's lock words
(`unlock_unavailable`, `unlock_required`) or a non-empty `locked` list draws one card under it
(`app/src/lib/vault-unlock.ts`, matched by the word, never the sentence). `prompt_unavailable` draws
none: Hermes uses it for every prompt nobody answered and names which only in its sentence, and an
API server turn that needs an unlock is told `unlock_unavailable` before any prompt is tried. The card reads which managers are locked from the host and holds the form itself, one per
locked manager: a masked field whose value rides one request to the bot's plugin and is let go of
the moment it is sent, never a message, never the transcript, never a device row or a log line.
What the card says is about the managers its first read found locked: one already unlocked by then
says so, a manager whose CLI isn't on the host is offered no field, and a read that failed shows the
host's words (or that it didn't answer) with Try again rather than claiming no manager is on.
Beside Unlock is Not now, which puts that manager's form away on this screen and tells the bot
nothing, since no turn waits on the card. A refusal is the host's own words under the field; an unlock that timed
out or a host that didn't answer replaces the form with that sentence and Try again. A system-prompt section
(`gots_vault`) tells the agent the user unlocks from the app and never in chat, since the tool's own
words point at the Desktop app.

## Considered options

- **Make the agent's own prompt work on the API server**, holding the prompt as a run control the app
  answers, as a clarify question is. It needs `can_prompt_here` to say yes on an `api_server` turn,
  which means patching Hermes's unattended-surface rule rather than using it, and Hermes's own note on
  the code card (`gateway/session_vault_code_card.py`) calls a master password typed into a chat platform a separate decision. Not taken.
- **Let the agent take the password in chat.** It would sit in the transcript, the host's store and
  every device's sync. Refused by Hermes's tool description and by the agent; not an option.
- **A Settings page listing every manager with Unlock and Lock.** The card covers the moment a user
  needs it; the routes are there for a page if one is wanted later.

## Consequences

- An unlock made from the app has no owning session, like the Desktop's, so it lasts until the
  manager's idle TTL (30 minutes in Hermes) or a lock, not until the chat closes.
- The unlock reaches the agent only where the API server and the agent's turn share a process, which
  is how Hermes 0.22.5 serves `/v1/runs`.
- The password rides the request the way the bot's API key already does, so it is only as private in
  transit as the bot's address: over `https://` it is encrypted, while a bot reached at a plain
  `http://` address (a LAN or loopback host) carries it in clear text on that network.
