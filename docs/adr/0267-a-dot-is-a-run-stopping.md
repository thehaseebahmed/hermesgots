# A dot is a run stopping

**Amends [ADR 0220](0220-the-unread-dot-is-news-not-activity.md)** (2026-12-14): the dot is the run stopping,
not "something to read" — the bot's streamed words are no longer news, and the dot's clock is its own
field rather than the record's activity clock.

The dot said a chat held news: the bot's words, a question or approval it asked, or its run's end
([ADR 0220](0220-the-unread-dot-is-news-not-activity.md)). Three moments, and the words were the odd one out:
they arrived while the run was still working, so a chat was dotted for a reply the reader would be
shown anyway, a moment before the run it belonged to had finished. The notification a phone gets was
never like that — it waits for a run to end, or for one to stop and ask — so the two answers to "is
there anything here for me" disagreed, and the dot was the one that lied.

**The decision: a chat's dot is one moment — a run of it came back to the reader.** That is a run
that ended, finished or failed, or one that stopped to ask something: a question, an approval, a plan.
A run the reader stopped themselves is not that, and is neither a dot nor a notice — they stopped it,
and what it had said is where they left it. It is the same set the pushes cover
(`plugin/notice.py`'s `KINDS`), so a dot and a notification now answer the same question, and a phone
with notifications turned off loses nothing: the dot reads the host's own answer, not the notice.

**The dot reads `newsAt`, a field of its own.** It used to read `Conversation.updatedAt`, which every
send moves — this device's and another device's — so the row was dotted for text whoever wrote it. The
activity clock stays what orders and ages a row, and a run that stopped lifts it too, since that is
the session's news on the Code list's own row (ADR 0046); `newsAt` is local, never merged, and
`chat-news.ts` is its only writer: the host's ends (`runs/live`'s `ended`), a wait that just landed,
and a notice that arrived while the app was shut. A chat made before this build carries none and is
bare until its next run stops.

Words are gone from that list: `noteSaid` and the writer in `chat-next/store.ts` that called it are
deleted. A run that is working says so in its row's disc, which is a state rather than news.

**A run that finishes is told, however short it was.** The 60-second floor on `run_done` was the other
half of the same disagreement: a chat could dot for a run the phone never heard about. It kept a quick
turn quiet on the guess that the reader was still looking, and a wake turn was already exempt. The
floor and the two pieces of state that fed it (`alerts._started`, `alerts._resumed`) go, so every
finished run is news to the dot and to the notice alike; a device still picks whether it wants the
kind. A stopped turn is neither: it asks for no notice and leaves no dot, since nobody needs news of
work they stopped — what the run said is where they left it. The dot and the notices therefore cover
exactly the same runs. A failure is told at once, a plan waiting for review is told as a plan, and a
finished subagent's own turn is told by nobody: its fork is a step of the chat's run, and the chat's
own turn is the one whose end is the news.

**The run's push reads the page a tap opens on.** A phone with the app closed holds nothing of what
the run said, so the chat opened on the rows the device kept and filled in a beat later — nothing to
read for a second or two, which is the one moment the reader is looking. A notice about a chat now
carries that chat's id (`Notice.payload()`, which Web Push spreads and the relay to Android already
holds in its conversation part; ntfy's message is the phone's own and takes only words and a link),
and a browser's worker uses it to read the newest page of its transcript while the notice is still in
the tray: the same page the screen's own read would make, at the same width
(`src/chat-next/pages.ts`'s `PAGE`), with the bot's own address and key from the device's store.

**The page is read as the transcript's newest only when the host says it still is.** A screen that
opens asks the host for one row — not a page — and takes the kept page when that row is the page's
newest; when the host has written a row since, the page is older than the transcript and the screen
reads the host's own page. That probe is what makes the page safe to walk on from, since a read that
takes a page as the newest and then asks the next offset of a transcript that has moved on skips the
rows in between and draws a hole. The tap therefore costs one row on the wire instead of a turn's page
of tool calls — the bytes, not the round trip.

It is kept in Cache Storage for ten minutes, never in the app's schema: a raw page a read consumes,
not data the app owns. A page narrower than the read asks for is refused, since a short page is what
ends a walk through the transcript; a page nobody opened in time is dropped by the next one; and the
whole-transcript read a turn's end makes never consults it, since that read is taken because the
transcript just moved.

Android keeps its own way: its push is drawn in Kotlin from a data-only Firebase message, and nothing
there can write the WebView's storage. The prefetch is the PWA's alone.

## Considered options

- **Keep `updatedAt` as the dot's clock and only delete the words.** Rejected: the send path writes
  it — this device's own message, and another device's through the merge — so a chat would still be
  dotted for text, which is the thing the change is for.
- **Dot only a run's end, and no wait.** Rejected: a question or an approval is a run that stopped
  with its work unfinished, it is what the row's own warning disc already says, and the Unread pill
  has to keep finding it. The strict reading is a one-line change to the two writers if the reader
  wants it.
- **Carry the chat's id to Android only, as before, and let a compressed chat go unread.** Rejected:
  a push about a chat names the session the turn ran under, and compression moves a chat on to a
  child session the app's record does not hold — so the worker needs the chat itself to find its own
  session, and the long-running chats are exactly the ones a reader leaves alone.
- **Keep the page in Dexie beside the transcript.** Rejected: it is a page of raw rows the screen's
  own read consumes, so a schema version, a merge and a cleanup would all be work serving nothing.
- **Have the worker apply the page's rows to the transcript itself.** Rejected: that is the screen's
  fold — turns, tool cards, compaction seams — which lives in the app's own modules, not in a worker
  the browser may wake for two seconds.

## Consequences

- `noteSaid` and `noteChatNews` are gone; nothing writes a chat's clock for words any more.
- `runs/live`'s `ended` is the only thing a device dates a dot by, and a notice that landed while the
  app was shut is the fallback for a host that restarted since ([ADR 0220](0220-the-unread-dot-is-news-not-activity.md)).
- Code's session rows keep their own rule ([ADR 0046](0046-the-code-list-is-arranged-by-status-and-a-dot-marks-what-this-device-hasnt-read.md)): a
  pull request's checks moving is that session's news, which is not a chat's text.
- `run_done` now fires for every finished run. A device that turns the kind on hears about a turn that
  lasted a second between two others, which is what a run's end is.
- A notice's payload carries `chat` wherever a notice is spread whole: Web Push, and the Android
  relay's conversation part. ntfy's message is built field by field and takes none of it.
- A chat the older chat screen draws wears no dot: that screen's chats belong to a bot whose host
  cannot answer its own chat route, so no run of theirs stops and no read point is worth comparing.
  Its transcript is still what the reader opens, and the rows are there.
- A stopped turn neither dots nor pushes: `alerts.turn_finished` records no end for one, so the chat
  is left as the reader left it, on this device and every other.
