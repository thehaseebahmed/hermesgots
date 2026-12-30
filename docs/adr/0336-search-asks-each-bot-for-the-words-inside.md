---
status: accepted
---

# Search asks each bot for the words inside, and finds names on the device

Search covers everything every bot holds. The device already has a row for each chat, code session
and room, and keeps the last list its hosts gave of meetings, research, canvases, the shelf, routines
and projects, so a name is found at the first letter with nothing asked of anyone. What was said
*inside* a thing is on its host.

**One plugin route, `GET search?q=`, asked of each bot by itself.** A bot's sessions are in its own
profile's store, so there is no one place on a host to ask, and hosts answer in their own time. The
app shows names at once and adds what is inside under them as each bot answers.

**Chats are read from the index Hermes already keeps** (`messages_fts` in the profile's `state.db`),
read-only, newest first, and folded onto the chat each session began as. Only chats the app lists are
answered. Meetings and missions are read through, and the shelf has its own index.

**Both halves hold one rule**: every word typed starts a word of one text, whatever its case or
accents. Where they differed, a row found by name would leave the list when its host answered.

## Considered options

- **`SessionDB.search_messages`.** Rejected: it falls back to matching any one of the words and to
  substrings when nothing holds them all, which the rule above can't follow, and it opens the store
  read-write inside the gateway.
- **Copying transcripts to the device and searching there.** Rejected: a device would hold every chat
  of every bot to find one line of one.
- **An index of the plugin's own.** Rejected for chats, which have one. A bot keeps tens of meetings
  and missions, so reading them costs less than an index to keep right.

## Consequences

- A host on an older plugin finds names only, and search says so.
- Rooms aren't in `state.db`. The app looks through the part of a room's log the device keeps.
- What a canvas's page says isn't found: nothing indexes it.
- Hermes's `messages_fts` and the columns search reads are Hermes's own. If they move, the answer
  leaves chats out and names them in `missed`, rather than failing.
