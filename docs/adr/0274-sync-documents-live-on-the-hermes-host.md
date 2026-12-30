---
status: accepted
---

# Sync documents live on the user's Hermes host, in a sync group

The synced documents (`bots`, `prompts`, `settings`, `shares`, `code`) lived on Netlify: the sync
function's Blobs store held them sealed with a vault data key, Netlify Identity named the account
that owned them, and the registry told the app which hosts it could reach. That made Netlify the
place a user's Gots setup depended on, even though their chats and bots' work already lived on
their own Hermes hosts.

**The decision: the synced documents live in plaintext in one Hermes host's Gots plugin store, and
the servers that share them form a sync group.**

- **The host is the sync server.** The first host the user links from the new app (`app-next/`)
  becomes the sync server. It stores the synced documents in its plugin store with the same contract (the five shared names plus `appearance` for the app's theme choice)
  the Netlify function kept: a fixed allowlist, a 1 MiB cap, an etag per write and 412 on a stale
  etag. Writes use `POST /sync/docs/{name}` (with `PUT` kept as an alias), and the document and
  group routes use the API-key Bearer auth every other plugin route uses; `POST /sync/members` is
  keyless by the unguessable group id, which only unlocks member names and addresses. Every sync
  route refuses `/p/<name>` scopes and a store whose own profile home is not the default profile, so
  only the default profile serves or links sync.
- **A sync group is one set of documents, and a server joins at most one group.** The sync server
  mints the group id and holds the member address list. A later host links into the same group as
  a bot host: the app hands it the group id, the sync server's address and its own address, and
  the host calls the sync server's member route directly to register and learn peers. The group
  id is the join credential; the sync server's API key never leaves the app. If that call fails,
  the host keeps its membership and only loses peer features.
- **Another group's host is refused.** A host that already holds a group id refuses a join for
  another group id, and a member host refuses to become a first link's sync server. Both answer
  409 with the sync server it already belongs to, and the app shows that error without adding a
  bot.
- **No encryption in steady-state sync.** The documents are plaintext JSON. The vault, data key,
  recovery code, passkey, inbox and their documents are dropped from sync because the data lives
  on the user's own host; the old vault, Identity and sealed-document code remains only for the
  deprecated app and the one-time migration.
- **The `bots` document carries every linked host.** A new device that links the sync host gets
  its group and pulls the `bots` document, which holds each bot's host address, key and
  preferences. That is how adding back the sync host brings back all linked hosts.
- **Linking is a QR code or typed address and key.** `hermes gots link` prints a
  `gots://link?url=…&key=…` deep link and QR code that the phone camera opens, and writes the API
  server key, enable flag and app CORS origins into the default profile. The Hermes dashboard's
  Gots page is removed. The old `<code> --site` CLI path and registry stay for the deprecated
  `app/`.
- **No server-to-server document sync.** Each server keeps its own chats, sessions, projects,
  routines and reads. No feature relies on the user's device to coordinate between servers.
- **The old Netlify documents migrate once.** On the first link, the new app reads the old
  Netlify session and the old data key (from the deprecated app's `gots` IndexedDB database),
  pulls and unseals the five documents, and merges them into the host's copies with the same
  etag retry. A device without the old session or key skips the import with no error. The old
  Netlify functions stay for the deprecated app, migration and the new app's Account, Firebase push
  and Community features (ADR 0295).

## Considered options

- **Keep encrypting documents on the host.** Rejected: the host is the user's own machine, and
  keeping the vault, passkey and recovery-code flows would drag the old setup into the new app.
- **Replicate documents between servers.** Rejected: each server keeps its own chats, sessions
  and work, so a second copy of the shared documents creates forks for no benefit.
- **Build a peer mesh now.** Rejected: no current feature reads the member list; recording member
  addresses and returning them on join is enough for the features the sync group promises today.
- **Keep Netlify Identity as an optional sign-in.** Rejected: the app must open unsynced without
  an account, and steady-state sync never calls Netlify.
- **Pass the sync server's API key to the joining host.** Rejected: the group id is unguessable
  and only unlocks member names and addresses, never documents or other plugin routes.
