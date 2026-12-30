# A take a vendor heard is tidied too

**Reverses [ADR 0082](0082-cleanup-is-only-for-a-take-its-host-transcribes.md)** (2026-12-14): Cleanup
runs on every take, whichever route heard it. The rest of that record — that the rule lives in the
Confirm and that a bot's stored level is never rewritten by it — stands.

ADR 0082 made Cleanup the bot's route: a take a vendor decoded landed exactly as the vendor wrote it,
answered at the level **None** with `cleaned` false, and the bot's profile greyed the **Cleanup level**
and the **Cleanup model** while its **Speech provider** was a cloud one. The reason was honest — a
second model rewrote words it never heard — and the cost turned out to be the larger one. A reader who
picked **Light**, or picked a model for the tidying, saw two settings that did nothing for as long as
the bot stayed on a vendor, with a sentence on the page to explain it. A vendor's transcription also
keeps every filler, punctuates by pause and cannot be told a name in the bot's own spelling, which is
the whole of what the cleanup is for; and a take is a sentence the reader is about to send, so the
words they read are the ones that should have been tidied.

So the rule is the take's, not its route's: the **Confirm** tidies it at the bot's **Cleanup level**,
local or cloud, on the model the bot's **Cleanup model** row picks, and answers both texts as it always
has — `heard` for what the vendor said, `text` for the words that land. `none` is still what turns the
tidying off, and the level and the model are drawn as live rows on a bot whose takes leave the host,
because they now are.

A cloud take's **Confirm** bound grows by the tidying it now does: the queue, its whole upload and the
level's deadline, added, which is what `info.dictation.wait_ms` answers and what the app's bar holds
the take to. Nothing on the wire changes shape: an older app confirms and reads the same record, and
only a build that knows the rule stops greying the two rows.

## Considered options

- **Leaving it to the route, as ADR 0082 had it.** Rejected by the user: two settings a reader can pick
  should do what their names say, and a bot moved to a vendor for a week would otherwise dictate
  untidied for that week.
- **Tidying a cloud take only when a cleanup model has been picked.** Rejected: the model row is an
  override of the bot's own model, not the switch — the level is, and `none` is its off.
- **Refusing the Confirm for a cloud take at a level the host cannot run.** Rejected as before: a
  refusal there fails a finished take rather than refusing a cleanup.
- **Greying the rows and cleaning anyway.** Rejected: a page that greys a setting the host honours is
  the same lie in the other direction.

## Consequences

- A vendor's misheard name is now repaired by a second model that never heard the audio, which is the
  trade ADR 0082 refused. What ADR 0069 leaned on the cleanup for on a prompted decode holds for a
  vendor's words too.
- A bot left at **Medium** or **High** with a vendor route writes noticeably fewer words than the
  vendor returned. `heard` still carries what the vendor said, so the sheet draws both blocks.
- A cloud take's Confirm can take up to its level's deadline longer than it did — 8 s, or 12 s at
  **High** — and the bound the app holds it to says so.
- A bot's stored level is still never read, cleared or rewritten by the Confirm; the route reads it per
  request, so a bot moving between a vendor and its own host keeps the level its user chose.
