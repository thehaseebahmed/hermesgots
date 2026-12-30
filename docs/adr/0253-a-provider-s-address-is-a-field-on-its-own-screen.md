# A provider's address is a field on its own screen, and its row reads A to Z under its own mark

**Amended by [ADR 0265](0265-a-provider-s-field-is-named-for-its-setting.md)**: a provider's fields are
named for their settings — *API key*, *Base URL* — and hint the variable while nothing is set and the
mask once something is, so the sentences below that have a field *labelled with its variable* read as
the hints they became. Everything else here — the address on its own screen, one Save, the write's
rules, and the mask never riding a write — stands.

The LLM Providers page drew the host's answer in the host's order — `nous`, `fireworks`,
`openrouter`, `moa` — with no mark on a row and a slot that held one setting: a key. Three costs came
with it. A reader looking for one provider scanned fifty rows. Two rows an inch apart differed only
in letters, where the Model Selector beside them wears each vendor's artwork. And a reader whose
provider answers at a proxy or their own mirror had no in-place way to say so: the page could set
`OPENAI_API_KEY` and nothing else, while the Dashboard sets `OPENAI_BASE_URL` as an advanced,
non-secret field on the same card, so the only route here was to add a *custom endpoint* beside the
provider — a second row for a provider the host already knew.

**The decision: the page's order is the reader's A to Z, its rows lead with the Model Selector's own
mark, and a provider whose catalog names a base-URL variable gets that field on its own screen.**

- **The order is the app's.** `providerRows` and `endpointRows` sort by the name a row is titled with,
  folding case and accents, and leave the host's answer untouched: the catalog is the host's fact, a
  second screen may want another order, and one pure rule in `app/src/lib/llm-providers.ts` is what a
  unit test pins. Two rows one name ties keep the host's order, since the sort is stable.
- **The mark is `ProviderMark`'s.** The same component the Model Selector draws, so the two screens
  cannot answer "which logo is this provider" differently: the vendor's simple-icons artwork where the
  alias table knows the slug, and that component's own neutral glyph where it doesn't. A custom
  endpoint answers by its name as well as its id, so an endpoint the host named `Ollama Cloud` wears
  the mark the picker gives it. It stands in a column of its own and is centred on the row's title and
  the line under it, not on the whole row: a value line below the two belongs to the row's setting,
  and a mark dropped to the middle of three lines would sit beside the value rather than the name.
- **A row names one thing.** A provider's line is the host's own description; a custom endpoint's is
  the address it dials, and not the model beside it — the model is a setting of the endpoint's own
  screen, and two facts in one line read as one.
- **The address comes from the catalog, never from a list here.** Hermes names a variable per provider
  it can be pointed elsewhere with (`base_url_env_var`), so the page draws a field exactly where the
  host says one exists, labelled with that variable the way the key's field is labelled with its own.
  The write is the host's `save_env_value` behind its name guard — not the credential lifecycle, which
  reconciles a key — and an empty field is a removal (`remove_env_value`), so a provider goes back to
  the address Hermes gives it. A URL with no scheme or host is refused in the host's own sentence,
  except where it holds a `{PLACEHOLDER}`, which the runtime expands and the host's own normalizer
  therefore accepts unvalidated.
- **One screen, one Save, two writes.** The slot's form holds the key and, where there is one, the
  address; its Save writes whichever of them changed, the key first, because a refused key is the one
  refusal the reader can answer from this screen. The alternative boundary was a second row on the
  provider's page (*Base URL*) drilling into its own edit screen: a route segment, a second form and a
  second action bar for one field, which is the shape ADR 0055 gives a card of unrelated settings, not
  one provider's slot.

## What this costs, said plainly

- **The address is read whole, never masked.** A URL is not a secret — the Dashboard reveals it — and
  a field that opened empty would read as *not set* where the provider is in fact pointed elsewhere.
  What leaves the host is the value of the catalog's own variable and nothing else.
- **The key screen is no longer `EditForm`.** It is the endpoint screen's shape — fields, `FormFoot`,
  `FormActions` — because it now holds two settings, so its show/hide toggle, refusal banner and
  unsaved-changes guard are the screen's own. The key's write, its mask rule and its removal are
  unchanged.
- **A provider the catalog renames moves in the list.** The order is the label's, not the slug's.
- **`llama` resolves to Meta's mark.** `ProviderMark`'s alias table names the model family, so a local
  server called `Local Llama` wears Meta's artwork. That is the Model Selector's answer too, and the
  alternative — a second alias table for this page — is how the two screens drift apart.
