---
status: accepted
---

# A host's connection row is on its page, and polls cannot hold the probe

ADR 0259 put the Connection row on each bot's Advanced page, beside its plugin version, because a bot's stream was its own. A host stream covers every bot on a host, so the app draws one Connection row on Settings, Hosts, this host, in the host page's Gots section. The value is `Stream` with `Stream open`, or `Polling` with the reason: stream connecting, plugin has no host stream, host has no default-profile bot, device offline, or app in the background. This replaces ADR 0259's per-bot row for a host stream.

Requests to one host origin share the browser's six connections. The app gives each origin one budget: one stream and three ordinary requests in flight, with at most two background requests. The presence probe goes ahead of every queued read, ordinary foreground reads go before background reads, and a background read with no free slot waits for its next tick. A background request never sets or clears the away hold. The away hold stays keyed as before, so one profile's failed foreground read cannot mark every bot on the host away.

## Considered options

- **Per-bot Connection rows.** Rejected: thirty identical rows would follow one host stream.
- **Unbounded foreground reads.** Rejected: a screen's thirty initial reads can still queue the six-second probe.
- **Keying the away hold by host origin.** Rejected: one profile's failure would mark all thirty bots away.
