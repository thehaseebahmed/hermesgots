---
status: accepted
---

**Changed by [ADR 0288](0288-a-take-the-phone-heard-is-the-sync-servers-default-profiles.md) on where a local take's row goes**: a take the phone's own model heard is logged to the sync server's default profile rather than to the bot whose chat or field it landed in, and the block the Bubble holds names that bot beside the bot it dictates with. Everything else here stands.

# A take that finishes in the composer is a row in History

Every take a bot hears is one row in its dictation log, wherever it was said. The Bubble has written
its takes since it landed; the composer's own mic never did — a take spoken into the app's box landed
its words and left no trace in History at all. The composer now writes the row itself, from what its
take already knows: the words that landed, the words the phone heard, how long the audio ran, and
what tidied it.

- **One rule per side, one row per take.** `composerTake` (`app-next/src/lib/dictation-take.ts`)
  builds the row from a finished take's result; the Bubble keeps the same rule in
  `LocalSttModels.recordedTake`, because a Kotlin service cannot call the page. Both write under the
  phone's own id, and the host's `INSERT OR IGNORE` makes a take handed over twice one row.
- **A cleanup that changed nothing is cleanup having run.** Coot Scribe answers an already-clean take
  with the words it was given: measured on the real model with the phone's own prompt, "Remind me to
  call the dentist on Thursday morning." comes back byte for byte. So the row names `smart` whenever
  the model answered, and `cleaned` says only whether the words moved. History draws "Cleaned up …
  nothing to change" instead of drawing nothing at all, which is what made a working cleanup look
  broken.
- **The phone says when its model answered.** `LocalStt.clean` answers `smart` beside `text` and a
  local take's result carries it, so the page never infers a cleanup from words that happen to match.
- **A hosted take carries what its host answers.** The Confirm has always answered `text`, `heard`,
  `level`, `cleaned`, `provider`, `model` and the spoken `ms`; the app read only `text`, which is why a
  hosted take's row could show neither its heard words nor what tidied it. The row now keeps all of
  them, so a take heard by a vendor's model is a row as complete as one heard on the phone.
- **The words still cost nothing.** A row that fails to write is logged and dropped: the words are in
  the box already, and a take is never held to its host's clock.

## Considered options

- **Reading the rows back from the host to fill History.** Rejected: the row has to exist before the
  app is next opened, and the host is the durable copy, not the source.
- **Logging only the takes Smart cleanup ran on.** Rejected: a take heard with Normal is still a take
  the bot heard, and a log that hides them answers the wrong question.
- **Drawing the words twice where a cleanup left them alone.** Rejected: the words are the words; one
  line saying nothing changed is what the reader needs.
