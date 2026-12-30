# A read status lives on the host that owns the item

Every item with a read status — a chat, a session, a research mission, a meeting, a canvas — lives
on exactly one Hermes host. So the moment it was read belongs there, beside the item, the way a
pin, a mute and an archive already do in the plugin's chat list.

Until now it lived in the account's sealed `reads` document instead, and that made a read the
account's most frequent sync trigger: opening a chat moved the settings row's `readsAt` clock, and
the debounced pass it scheduled was a Netlify request that checked the sign-in again and resolved the
account with one to three Blob reads. A reader who opens ten threads in a minute paid for ten of
them, and no device learned a read until its next pass.

**The decision: the plugin keeps the read status of its own items, and nothing else carries one.**

- **The store is the document's map** (`plugin/reads.py`, `gots.db` v95): `{ id: at }`, one row per
  item, the later moment of two wins and the earlier one is dropped. So the app's own code moves
  across unchanged in shape — the same map it sealed, the same merge rule, the same adopt on the
  way back — and two devices reading the same item keep the later read rather than fighting.
- **`POST reads`** takes a device's statuses and answers every status the host holds, so one request
  both writes a read and learns the ones made elsewhere; **`GET reads[?since=]`** answers them, which
  is what the stream's `reads` event makes the app do. A merge that moved nothing notes no event, so
  two devices merging the same statuses can't wake each other's streams for ever.
- **`info` advertises `read_sync`, and a host without it is sent nothing.** The document this
  replaces is retired outright — no write, no pull — rather than kept as a fallback for a bot on an
  older plugin. The user's call: there is one account and the app is not published, so there is no
  older build to keep in step, and a second carrier would be a second answer to "what was read". A
  read on such a bot clears its dot on the device that made it and nowhere else, which is what that
  host could do anyway.
- **The store stops serving the name.** `netlify/lib/docs.ts` refuses `reads` the way it refuses any
  invented name, so nothing can read or write a document the app no longer uses. A document an older
  build left there is nobody's to read, and nothing was migrated out of it: there is one account and
  no build in the field to serve.
- **A read travels alone.** The attachment's plan had it ride the chat-list record, so a chat's read
  came down with the merge the app already makes. It doesn't: a chat's record merges on
  `changedAt`, so a read carried there would have to move that clock — reordering the list on every
  read and making a read look like an edit — and a read is not a change to the chat. Every read goes
  through `POST reads`, batched per host for two seconds and sent `keepalive`.
- **The host an item belongs to is one this device already knows.** A chat's is read from the
  device's own conversations; a canvas, a meeting and a mission hand theirs over, because they live
  in the screen that opened them. An item that can't be placed — nothing here holds it — stays on
  this device: its status is written, its own dot clears, and no other device hears of it.
- **A read reaches the other devices through the stream.** A host that moved a status notes `reads`,
  the app takes that host's statuses and their dots clear while the reader is still looking, without
  a pass and without Netlify. A launched device also asks each host what it keeps, once, beside the
  chat merge it was already making — which is also why the seed runs in the chat lane and not the
  documents' lane: a bot's host must never hold a sync open, and the account's lane must never wait
  on one.

## What this costs, said plainly

- A read is plaintext in the host's `gots.db`, not sealed on Netlify. The host already holds the item
  itself, so this adds nothing it couldn't read already.
- A host that is away can't take a read. The item isn't reachable there either; the read stays on
  the device, the other devices' dots wait, and the next launch's seed carries it.
- A bot on an older plugin has no cross-device read sync at all: the app sends it no read, since
  there is nowhere to send one. Every other bot is unaffected, and a device keeps its own dots
  either way. It ends when that host is updated.

## What is left open

- **A seed covers chats only.** It sends what this device holds for the ids it can place without
  asking anyone: its chats. A canvas, a meeting or a mission read before the upgrade reaches its host
  the next time it is opened, which is the next time its dot could be seen at all.
- **A read that failed to send is retried by the next launch's seed**, not by a retry inside the
  launch: the seed is a forward-only merge, so a repeat costs a request that changes nothing, and the
  queue is the batch's, not a store of its own.
- **Android's Mark as read still queues on the phone** and reaches the account when the app runs,
  through the same `acknowledgeRead` every screen uses. Posting it from the phone with the app closed
  needs a route the platform's own background code can call, and that is a change of its own.

## Alternatives considered

- **One `GET sync?docs=all` and one write for every document.** That is the other half of the same
  plan and it is not this change: it shrinks the passes that remain rather than removing the one that
  fired most.
- **Keeping the `reads` document as a fallback for older hosts.** The plan proposed it, and it was
  dropped on the user's call: one account, no published app, and two writers of one fact are two
  answers to "what was read".
- **A kind on each row** (chat, canvas, mission, meeting). Nothing reads one: the app finds an item in
  the store it lives in, and a host that later wants to skip a push has the id alone.
