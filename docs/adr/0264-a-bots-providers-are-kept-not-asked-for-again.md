# A bot's providers are kept, not asked for again

**Extended to speech by [ADR 0268](0268-a-bots-speech-answer-is-kept-not-asked-for-again.md)**: the
speech answer is kept in the same cache for the same minute, so `useSpeech` skips its read inside
the minute and a retry still asks the host. Everything here stands.

A bot's profile draws the providers it has been given, and every row opens the form that holds that
provider's key and its address. ADR 0256 built that as a section that reads and a form that reads
again, and it said so in as many words: *the form reads again when it opens*, because a reader who
edits a provider should see what the host holds at that moment, and the alternative it weighed —
lifting the reads above the profile so the card could inherit them — was rejected as work for the
four tabs that never draw a provider.

What that costs is a phone on a train. A reader checks a key, steps back, opens the next provider,
steps back, opens a third: each press asks the host for the model providers and for the speech block,
and each back onto the profile asks for the model providers once more — five `GET speech` and seven
`GET llm-providers` for a walk that changed nothing (measured against the mock). A section a reader
nudges back to work, over a connection that may be metered, is asked to fetch what it drew a second
ago.

## Decision

**A bot's providers are read once and kept, and everything that draws them draws that answer.
Opening a provider and stepping back asks a host nothing; a write lands the block it answered, and
that is what the section behind draws.**

- **The model providers are kept per connection for a minute** (`PROVIDERS_MS`,
  `lib/provider-cache.ts`). The profile's section and the form a row opens draw the same answer: a
  section mounting inside the minute draws it at once and asks nothing, and one mounting after it
  reads as it did before. The answer is kept by the connection and never by the bot's name, so one
  host's providers are never drawn as another's.
- **A write is the fresher answer, and it is landed rather than re-read.** Every write — a key, a
  removal, an address — answers the block the host now holds, so the cache takes it and the version
  moves: the section behind the card redraws from the write's own answer, which is what ADR 0256
  wanted when it had the section ask the route again.
- **The speech block is the profile's read, handed down.** `bot-profile.tsx` already reads `GET
  speech` once for the two sections that draw it; the provider form joins them instead of calling
  `useSpeech` again, so a bot's speech is read once per visit rather than once per screen. A voice's
  key or address written from the form lands the block on that read (`useSpeech`'s `land`), which is
  how the row behind a phone's pushed screen shows the mask that was just written — it did not
  before, since the section's copy of the block only moved on a fresh read.
- **A retry still asks the host.** The cache never answers a tap on *Try again*: a reader who says
  the answer is wrong is not handed the same one.
- **Nothing else changes.** The form is the same form and the section draws the same rows; what moved
  is where the answers come from. (The bar's own floor moved separately, in ADR 0266's change to
  `FormFoot` — a different decision about every edit screen.)

## What this costs, said plainly

- **A key rotated elsewhere is drawn for up to a minute.** A panel on the host, or a second device,
  can write a key that this phone shows masked until the minute is up. Before, the next open would
  have shown it. A minute is the same trust `PR_MS` and `LIST_MS` already extend to a list that
  rarely moves, and the form's write path is unchanged: what a reader types is written, and the mask
  it draws afterwards is the host's answer.
- **A card and the tab behind it now share one answer, so a refusal is one refusal.** Two reads of one
  route could disagree — one refused, one answered — and the section could say a key is set while the
  form said nothing could be read. One answer cannot.
- **The cache is this page's memory, not the device's.** A reload starts it empty, and the first open
  reads as it always did; nothing is written to Dexie, since a provider's mask is worth a read rather
  than a migration, and `bot-llm-providers-tab.tsx` — the Advanced page — still reads for itself.
- **A bot relinked under the same address could draw the answer for a minute.** The key it is read by
  is the connection, and a relink that keeps the address and the key is the same connection; nothing
  in this cache outlives the page it was read on.
