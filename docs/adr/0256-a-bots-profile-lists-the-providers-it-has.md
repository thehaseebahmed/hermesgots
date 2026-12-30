# A bot's profile lists the providers it has been given, both kinds, and its last row adds one

**Superseded on one point by [ADR 0264](0264-a-bots-providers-are-kept-not-asked-for-again.md)**:
the form no longer reads again when it opens. A bot's model providers are kept for a minute and every
write lands the block it answered, and the speech block is the profile's own read handed to the form —
so a reader opening a provider and stepping back asks their host nothing. Everything else here — the
one card, what *configured* means, the sheet, the two writes and their refusal rules — stands.

The LLM Providers page holds every provider a bot can be given a key for, and it is a page under
*Advanced*: a reader who has just linked a bot and wants it working has to know that a settings page
three steps away is where `OPENAI_API_KEY` lives, and the speech providers were not there at all —
their keys were written by a route the app had no screen for, and their addresses were hidden from
every screen on purpose (ADR 0063). The profile is where a reader looks for what a bot *is*, and the
model it thinks with was already there, one card below where a provider should stand.

**The decision: the last tab of a bot's profile lists the providers the bot has been given — the model
providers and the speech providers, each row opening the screen that holds that provider's key and,
where Hermes reads one, the address it dials — and its last row, *Add Provider*, opens the pick list
every provider the host knows.**

- **One caption, one card, both kinds.** *Providers* stands over a single card holding every
  provider the bot has been given — the model providers it thinks with first, then the voices it hears
  with, each block A to Z — and *Add Provider* is that card's last row, since it adds either kind and
  belongs to neither block. A reader looking for any provider looks in the one place they are all
  called by; the pick list the last row opens is where the two kinds are named apart (*LLM*,
  *Speech-to-text*), which is where a reader is choosing between them rather than reading what is
  there. The card is drawn even where the bot holds nothing, with the row that adds one alone: a
  heading over no rows is a control that can't be pressed, and that row is the whole of the empty
  state.
- **A provider is listed once it holds something.** A key the host holds, or an address of its own — a
  self-hosted gateway may need no key at all. The host's catalog lists every provider it knows, so
  "configured" is what the row says rather than a second flag beside it: a provider with nothing set is
  *Not set*, and the section does not draw it. A host too old to say what a key is sends `key_set` and
  no mask, and that row reads *Set* — the word the app already uses for a secret it holds and cannot
  show — rather than vanishing from the section that a reader came to check.
- **The form is a card over the profile from 1024px, and the pushed screen below it.** One form serves
  both kinds — a key field whose placeholder is the host's mask, and an address field filled with what
  the bot holds — and it is drawn the way every edit on a bot's page is: the profile the reader pressed
  stays behind a card, and a phone gets the screen the address `/bot/provider/<target>` pushes. The
  pick sheet and the form are then one flow: a reader presses a provider, its form stands over the
  profile, and shutting it leaves them where they were. A target spells its kind and its id
  (`llm:openai`, `stt:groq`), which is what lets one address name a provider of either kind, and
  `lib/providers.ts` is the one rule that reads one.
- **A voice's address is offered only where its runtime reads one.** openai, elevenlabs, xai and
  deepinfra read `stt.<name>.base_url`; groq's address is a module constant read from `GROQ_BASE_URL`
  and mistral's is its SDK's, so a field for either would write a key nothing reads. The plugin's
  `BASE_URL_PROVIDERS` is that list, and a provider outside it is refused in a sentence rather than
  written. The field is drawn from the host's own answer: a provider entry that carries no `base_url`
  at all — one of those two, or a host from before this read — draws no field, which is the same
  absence a plugin too old for the route produces.
- **The sheet is the model pick's shape.** `PickSurface` and `PickRow`, as the model picker draws
  them — the surface a phone gets as a sheet and a wide screen as a card, the search a list this long
  needs, the provider's own mark on every row — with each row a way into that provider's screen rather
  than a choice that closes. A provider the bot already holds says the key it holds on its row, so a
  reader can see what is there before opening it.
- **The write is the same write.** A key goes through the credential lifecycle on both routes, an
  address through the host's own env writer or its round-trip config writer, and every write answers the
  block it made — so the screen draws the mask and the address the host now holds rather than the app's
  guess, and the section reads again when it mounts, which is what puts a provider on the profile on
  the way back from giving it one.

## What this costs, said plainly

- **The profile tab reads the host's speech block once, and hands it to both sections.** The *AI
  Dictation* group and the *Speech-to-text* list draw the same `GET speech` answer, so the tab takes it
  (`useSpeech`) and passes it down: two readers of one route would spend a host's single refusal on
  whichever asked first, and the reader would see a section that failed beside one that answered.
- **Custom endpoints are not rows here.** An endpoint's whole form — name, model, transport, the
  affinity header — is the LLM Providers page's, and a second form for one entry is the drift that
  page's rows exist to prevent. The section lists providers the host's catalog knows; an endpoint is
  added and edited where its form already lives.
- **The plugin's list of providers that take an address mirrors the host's runtime.** A host that
  starts reading another provider's `stt.<name>.base_url` needs one name added to
  `BASE_URL_PROVIDERS`; until then that provider draws the key alone, which writes what the runtime
  reads and no more.
- **The form reads again when it opens.** A row's press asks both routes once more, where the section
  had just answered: the form draws what the host holds at the moment a reader edits it, and the
  alternative — lifting the reads above the profile so the card could inherit them — asks every tab
  that never draws a provider for two routes it has no use for.
- **A row says what the bot holds, and one key is drawn once.** A row draws the mask where the host made
  one, *Set* where the host can only say a key is there, and the address where the provider is held by
  its address alone — a provider that dials a gateway of its own is one the bot was given, and a row
  reading *Not set* over it contradicts the list it stands in. And because a voice and a model provider
  of one vendor read one variable, their rows name their kind (*Groq (speech-to-text)*), and a removal
  says whose key it would take — it takes it from both. Folding the voice into the model provider's row
  would be truer still, and it is what a later change should do; it needs a form that edits one key under
  two names, which this one does not have.
- **A card takes no unsaved-changes guard.** The app's rule for an edit drawn as a card is that a
  pop-up is closed rather than committed, so a typed key Escape takes with it and only the pushed
  screen asks before it goes.
- **A key is still never in the app.** What a row draws and what a field hints at is `mask_secret`'s
  output, and a mask is refused if it is ever sent back — the rule ADR 0253 set for the page, kept here
  by the same helpers.
