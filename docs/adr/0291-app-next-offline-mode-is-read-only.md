---
status: accepted
---

# `app-next` offline mode is read-only with disabled mutation controls

Gots is a companion to a remote Hermes host, where chats, projects, routines, research missions, and settings are owned by the host. When the device is offline or a host is unreachable, `app-next` operates in **read-only mode**: every visited screen opens from its device-held copy with a quiet per-screen offline note distinguishing device offline (`"You're offline"`) from host unreachable (`"{bot} is offline"`, per ADR 0071), and host-backed mutation controls stay visible but disabled or muted rather than queuing offline writes or failing on tap.

Existing local-only capabilities that already operate without a host — in-progress meeting recording (`meetingRecordings` / `meetingChunks`), local device settings, local on-device dictation, and unsent draft preservation — remain active offline. Opening a chat or host item that has never been visited on this device shows an explicit offline empty state instead of a new-chat greeting.

## Considered Options

- **Offline mutation outbox with reconnect replay:** Rejected because conflict resolution across multi-device Hermes sessions, tool runs, and host config edits adds substantial complexity without a current requirement.
- **Hiding mutation controls offline:** Rejected because layout shifts hide affordances and leave users wondering whether a feature was removed.
- **Keeping controls clickable and toasting errors:** Rejected because letting users trigger doomed requests degrades trust compared to showing disabled controls upfront.
