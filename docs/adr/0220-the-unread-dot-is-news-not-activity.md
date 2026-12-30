# The unread dot is news, not activity

**Amended by [ADR 0267](0267-a-dot-is-a-run-stopping.md)** (2026-12-14): the dot is a run stopping —
the bot's streamed words are no longer news, and its clock is the record's own `newsAt` rather than
`updatedAt`.

The dot a list row wears says one thing: *there is something here you have not read*. It read that
off a clock (`Conversation.updatedAt`) compared with the item's read point, and the clock moved for
whatever happened — the reader's own send, a reply's first row, and an end the app *guessed*: a
session that had been in `runs/live` and was not in the next answer.

That guess is what put a dot on a chat whose run was still working through its tool calls. One
answer that misses a session — a poll that lands between two model calls, a stream's pause, a host
busy enough to drop a read — reads exactly like a run that ended, so the row was dotted for work
the reader had nothing to read yet. The other half of the same guess: an end that lands while the
app is closed is never seen at all, so the row a reader comes back to is bare after the run they
were waiting for finished.

The dot now stands for three moments and nothing else:

- **the bot's words** — the newest turn has said something, so there is text to read;
- **a question or an approval** (or a plan waiting for review) — the bot needs the reader;
- **the run's end** — the run finished, with or without words, successfully or not.

A run working over its calls has none of those, so it is never a dot.

Two facts have to come from the host for that to hold. Its **end** comes from
`runs/live`'s `ended` map (`alerts.ended_runs`), recorded where the plugin already judges a run
finished — its turn ended and nothing of it still works, the moment its notice goes out — so a gap
in an answer cannot stand in for one and an end the app missed is still answered when it comes back.
Its **waits** come from the map the poll already carries: a session that starts waiting on the
reader is news once, on the transition.

The clock itself stays where it is, because it is the one every dot and every sidebar badge compares
(a bot's row's count, its tile, the Chat row's mark, the Unread pill). What changed is what may move
it, in one module (`chat-news.ts`): the host's ends, a wait that lands, and a turn's first words —
the last one noted once per turn by the thread's writer. On a chat the new screen draws, the row's
dot reads that clock rather than the newest reply's own moment, which is when its **turn began**,
not when there was something to read.

## Considered options

- **Keep the poll's diff and gate the dot on "the row is working and says nothing".** Rejected: the
  gap that fakes an end is the very moment the run map has nothing to say, so the row would read as
  idle exactly when it must not.
- **Read each item's transcript wherever a badge is drawn.** Rejected: the sidebar's badges are
  comparisons over records on purpose, and a per-item transcript read on every write is unbounded
  work; the row that dots and the badge that counts would also become two rules that can disagree.
- **A second clock *on the record* beside `updatedAt`, with the dot reading that.** Rejected as an
  extra stored field every read would have to know about, when moving the one clock for the right
  reasons says the same thing and leaves every caller as it was. What the row carries is that same
  record clock (`ChatListRow.newsAt`), put on the row so a chat's dot stops reading the reply's
  arrival — which is when its turn began.

## Consequences

- `endedSessions` is gone. The app no longer infers an end from a session leaving `runs/live`, and an
  app older than this reads an older plugin's answer as no ends at all.
- `runs/live` carries `ended: { <session>: <ms> }`, always present, keyed like the run maps (the
  session a chat began as), bounded to a day and the newest few ends. In memory: a host restart
  forgets the ends of runs that finished just before it, and those chats keep the notification as
  their record.
- A device that has never seen an end — a fresh install — dots every chat the plugin still holds an
  end for, once.
- The phone's **notification is the second record of the same news**, and the one a host restart
  cannot take away: while the app is closed the Android service queues each news notice as it lands
  (`NoticeArrivals`), the service worker keeps the same rows in a cache of its own, and the page
  turns both into the chat's clock when it next runs (`newsArrivals`, `noteArrivals`). A notice that
  was never sent — notifications off, or a turn shorter than the quiet floor — leaves only the host's
  `ended`, which is why both sources are kept.
- `ChatListRow` carries `newsAt` for a chat the new screen draws: the record's clock, which the dot
  reads. `at` stays the row's ordering and age.
- A chat the older chat screen draws — a bot whose host cannot answer its own chat route — kept its
  old rule here, the newest reply's arrival. **[ADR 0267](0267-a-dot-is-a-run-stopping.md)** ends
  that: the dot is one field every row reads, so that screen's chats wear none until a run of theirs
  stops, which a bot no host answers cannot do.
- ~~The **words arm reaches the thread that writes them**: `noteSaid` runs where a chat's stream is
  read.~~ Struck by [ADR 0267](0267-a-dot-is-a-run-stopping.md): a run's streamed words are no news,
  and the writer that noted them is deleted.
- A **code session** is the same record as a chat (`SessionActivity` is a `Conversation`), so the same
  clock is what its row's dot reads and the ends and waits move it too. A pull request's own stamp
  still lifts that row (`lastActivityAt`, ADR 0046): a check turning green or a review landing is
  something to read, which is what this rule is about.
- The `bot-chats` flow drives the whole thing: a host's answer that misses the working run leaves the
  row bare, and the dot stands once the host says the run ended (`/__mock/run-gap` makes the gap).
