---
status: accepted
---

# A provider account signs in through the host's own device-code session

Gots could give a bot a model provider only by pasting an API key. Hermes's catalog also holds
providers that sign in through the vendor's own account — Nous Portal first, then OpenAI Codex,
MiniMax and xAI Grok OAuth — each a device-code flow its dashboard already runs: the host issues
a code and a portal link, polls until the account holder approves it, and saves the login on the
host. That sign-in was not reachable from the app, and `plugin/llm_providers.py` deliberately
skips the catalog's accounts tab.

**The decision: the plugin serves those providers from Hermes's own OAuth catalog and dashboard
session machinery, in process and in the bot's profile scope, and the app draws an Accounts
section on the LLM Providers page over the `llm_accounts` feature.**

- **The list is the host's catalog, filtered to the device-code flows.** A provider Hermes adds
  later is a row without a plugin release, and a provider on another flow (PKCE, or an external
  CLI) is no row rather than a control this sheet cannot finish.
- **The plugin calls Hermes's dashboard OAuth functions in process** — its catalog read, status
  read, device-code starter, long-poll reader, session registry and credential clear — rather
  than an HTTP call back to the dashboard, because the plugin carries no host token and the
  session the dashboard's workers write is the session it reads. Every import is lazy and checked
  by `available`: a host that renames one turns the feature off and the section disappears rather
  than a route failing.
- **A token never reaches the app.** A row carries `logged_in`, the tier word, the free-tier flag
  and the host's disconnect hint, and a session carries its display fields — the host's own
  status word, its message and the account it named.
- **Closing the sign-in sheet cancels the host session.** A reader who abandoned a pending
  sign-in does not leave it running on the host until it expires.
- **The host's own disconnect rules decide Sign out.** A login the host says is inherited from the
  default profile, or held as an environment key, shows the host's hint in place of the button.
- **A signed-in account also stands on the bot profile's Providers list**, because the profile
  lists the providers the bot has been given (ADR 0256), and a signed-out account stays off it.

## What this costs, said plainly

- The plugin leans on private Hermes dashboard OAuth names (`_build_oauth_catalog`,
  `_oauth_sessions`, `_start_device_code_flow`). A release that renames one hides the feature on
  that host until a plugin update names the new one.
- Sign-in sessions live in the host's in-memory dashboard registry, so a host restart drops a
  pending sign-in. The row still reads not connected and the reader starts again.
- Only the device-code flows are served here. PKCE submit and external CLI sign-in need other
  surfaces and stay out.
