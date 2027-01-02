---
status: accepted
---

# A host has one change stream

A Hermes host can serve thirty profiles at one origin, and the app used to open one change stream per profile (or poll each profile separately). Thirty streams or thirty parallel polls to one origin exceed the browser's six connections, so the presence probe queues behind them and times out.

The host now serves one change stream, `GET /api/plugins/gots/host/events`, under its default profile. The app opens it once per host origin with the host's default-profile bot key. The stream carries the same content-free change notices for every profile the host serves, names the profile on each frame, and keeps one cursor per profile in one opaque `since` token. A profile that falls out of its event table resets alone. A host without a default-profile row falls back to polling.

The default-profile key is the only key that may open the host stream or the host batch reads, `GET /api/plugins/gots/host/runs/live` and `GET /api/plugins/gots/host/jobs`. The plugin refuses `/p/<profile>` paths and non-default stores for those routes, so a named profile's key cannot read its siblings' changes. The default-profile key sees change notices, never message text. The existing per-profile `GET /api/plugins/gots/events` stays for older apps.

The fallback order is the host stream, then the host batch reads, then per-bot polling under the app's per-origin budget. Title, settings and cron watchers run for every served home in that home's scope, and the host stream marks the device as watching every covered profile so pushes stay quiet while the app is on screen.

## Considered options

- **One stream per bot.** Rejected: thirty streams on one origin still exceed the WebView's six connections.
- **Any profile's key on the host stream.** Rejected: a named profile's key must not learn its siblings' changes or holds.
- **A host-wide event table.** Rejected: it needs a schema change and cross-profile writes, and each profile already owns its ledger.
- **Stateless reconnect.** Rejected: each profile's ledger has its own cursor, and a reconnect must resume each profile without a full host catch-up.
