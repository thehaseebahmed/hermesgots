# A failed turn shows the classified provider failure, with the raw text underneath

Hermes 1.0.5 names the provider failure that ended a turn on the same `on_session_end` hook as the
old notice: `failure_class` (a value from the closed `FailoverReason` set), `failure_retryable`,
`failure_resets_at` (epoch seconds) and `failure_attempts` (`agent/turn_observer_lifecycle.py`).
All four are `None` on success, on interruption and on a local failure; an older host does not send
them at all. They are closed strings, booleans and numbers — never provider response bodies.

**The plugin keeps them beside the words.** `failures.py` reads the four kwargs when the class is a
short identifier-shaped token, drops any value of the wrong type or sign, and writes them to four
new nullable columns on `session_failures` (schema v101, `store.py`). The existing `text` and `at`
stay untouched, so a store from before the columns and a host from before Hermes 1.0.5 render
exactly as they did. A classified failure that arrives with no words still writes its row — the text
is empty and the class carries the meaning. `GET /api/plugins/gots/sessions/{id}/failure` answers the
four keys nullable beside `text` and `at`; an older app ignores unknown JSON keys.

**The app words a known class and keeps the raw text.** `app-next/src/lib/turn-failure.ts` maps the
closed set (except `unknown`, which says nothing) to short sentences and builds the hint from
`failure_retryable`, a future `failure_resets_at` and attempts over one: for example
`Rate limited by the provider — retryable, resets in 12 min`. The Failed card draws that line and the
host's original words underneath in muted small text. A class the app does not know, or no class,
draws the raw text alone — never a guessed translation — and the Try again button stays on every
failed turn that has a request, as it was before. `failure_retryable` only words the hint; gating a
retry button on it is left as a product question.

**The state carries the detail, and both builds read the device's copy.** The app's per-row
`failures` map in memory holds a `FailureDetail`; on disk the record keeps the older build's
`failures` map of plain strings beside a `failureDetails` map of the typed details (`failureMapsOf` in
`turn-failure.ts`). This build reads either through `failureDetailsOf`, so a device record from the
previous build keeps its words, and an older build reading this record still reads each failure's
text rather than an object. The Storybook Chat board gains the corresponding `failedturn` moment so
the new card shape is designed and tested beside the live one.

## Considered options

- **A new table or a schema bump on the app's sync payload.** A new table moves nothing but adds a
  join to a lookup that is already one row per session; the columns are additive and SQLite's
  `ALTER TABLE` handles the upgrade with the existing row intact.
- **Translating every class, including `unknown`.** `unknown` is the classifier's unclassified
  bucket, so a sentence for it would be a guess; its raw text is more useful.
- **Putting the raw text behind a tap.** Underneath always shows it without an interaction, and the
  line is short enough that both fit.
- **Restricting Try again to retryable failures.** Today's failed card offers Try again for any
  failed turn with a request; changing that is a product call and not needed to explain the failure.

## Consequences

- A rate-limited or refused-key turn reads as one short reason with a hint, and the provider's own
  sentence remains visible under it.
- A host on Hermes v1.0.4 or an app from before this change shows the raw failure text as before;
  the stored rows and route payload stay additive.
- A host whose Hermes classifies a new reason not in the app's map falls back to raw text until the
  app's table learns it.
