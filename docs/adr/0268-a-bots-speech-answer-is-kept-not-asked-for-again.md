# A bot's speech answer is kept, not asked for again

ADR 0264 kept a bot's model providers for a minute and landed every write's answer, so opening a
provider and stepping back asked the host nothing. The speech block it handed down from
`bot-profile.tsx` was still read again every time the hook mounted: the profile's dictation settings
and its speech providers come from one `GET speech`, and each mount of `useSpeech` asked for it
even though the model list beside it was drawn from the cache. A reader on a train who opened the
profile, opened a provider, stepped back and came back to the profile paid a speech read on every
visit, and the device's Dexie copy was only the stale fallback that a fresh read replaced.

**The decision: a bot's speech answer is kept per connection for `PROVIDERS_MS` in
`lib/provider-cache.ts`, beside its model providers, and a hook mounting inside the minute draws it
and asks the host nothing — with a retry still asking the host.**

- **One speech answer per connection, for the same minute.** `cachedSpeechSettings` and
  `keepSpeechSettings` share the `PROVIDERS_MS` life and the connection key the model providers use
  (ADR 0264), so one host's speech is never drawn as another's. The whole record is kept, since the
  profile's provider rows and its dictation settings are the one `GET speech` answer.
- **Every read and write lands it.** `host-speech.ts`'s `keepSpeech` writes the in-memory entry
  beside the Dexie copy it already kept, so every successful read, probe, setting write, key write
  and address write leaves the freshest answer for the next mount. The in-memory entry stands even
  where Dexie refuses the copy, and a mount that finds no Dexie row puts it back when it can.
- **A read's refusal belongs to its connection.** `readProblem` is keyed by the connection, so one
  bot's failed read does not stand over the next bot's kept answer.
- **A mount inside the minute draws it at once.** `useSpeech` draws the kept answer on render and its
  read effect returns without calling the host when one is fresh. The Dexie copy remains the offline
  and post-reload fallback, and the stale treatment (ADR 0132) still applies until a fresh answer
  lands.
- **A retry still asks the host.** The effect skips the kept answer when `attempt` is not zero, so
  a tap on *Try again* asks the route again rather than handing back the answer it was asked for.
- **Nothing else changes.** The same routes, fields and stale marking stand; the speech answer is
  just drawn from memory within its minute.

## What this costs, said plainly

- **A speech setting changed elsewhere is drawn for up to a minute.** A key, address, model or
  cleanup setting written on the host's dashboard or another device shows in this app's memory
  until the minute is up; the app's own writes land immediately. This is the same trust ADR 0264
  accepts for model providers.
- **The cache is page memory, not the device's.** A reload starts it empty and `useSpeech` reads
  once, with the Dexie copy as the fallback it always was.
- **A time-based boundary is pinned by the unit test's clock.** `cachedSpeechSettings`'s minute is
  tested in `scripts/test-provider-cache.mjs` with the runner's mocked `Date`, and the hook's skip
  and landing are tested without waiting on wall time in `scripts/test-bot-profile-providers.tsx`.
