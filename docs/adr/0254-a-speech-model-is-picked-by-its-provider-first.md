# A speech model is picked by its provider first

The profile's *Speech model* row listed one list: the local faster-whisper family, each row the
download it costs and the factor this host measured it at (ADR 0075). That was every model the row
could name, because the row wrote `POST speech {model}` — a key that only ever meant `stt.local.model`.
A bot whose host hears on Groq or Mistral had no way to say so from the app, and the row it read named
a model without naming who was hearing it.

So the row opens the host's own speech providers, `local` first and then each the host's `stt`
section offers, and a provider's press opens its models — the chat's *Model* picker, over the host's
speech section rather than its model catalogue (ADR 0234). A provider the host lists one model for is
taken by its own press, since there is nothing to choose between; one whose key the host does not hold
is drawn disabled with the reason, because a key lives on the host and the app cannot write one. A
pick writes `stt.provider` and then that provider's own model key — `stt.<provider>.model`, or
`stt.elevenlabs.model_id` where its schema spells it otherwise — through `POST stt`, the same route
the host's `stt` tab writes (ADR 0164). The row reads `provider/model`, as the chat's model row does:
`local/small`, `groq/whisper-large-v3-turbo`.

The local provider keeps the plugin's catalogue, with its measurements, because that is the only
provider this host measures; a vendor's models are Hermes's own list of names.

## Considered options

- **One flat list of every model, `provider/model`.** Rejected: the host offers four providers and
  thirty-odd models between them, and a list that long says nothing about which of them this bot's
  host can even hear on.
- **The chat's picker whole: search, sorts, BenchLM marks.** Rejected: a speech model has no price, no
  context window and no benchmark, and its one measurement is this host's own.
- **Leaving the row on the local family and pointing at the host's `stt` tab for a vendor.** Rejected:
  the tab's provider pick is a config key among forty others, and the row a reader looks at would keep
  naming a model that hears nothing.
- **Writing only the model, leaving the provider where it was.** Rejected: a model belongs to a
  provider, so `stt.groq.model` written under a provider still resolving `local` changes nothing.

## Consequences

- A pick is two writes where the provider moves, and one where it does not: the provider first,
  because the model key belongs to it.
- A write of `stt.provider` or of a model key is followed by a `GET speech`: the record names the model
  the host hears on, which the `stt` block a write answers with cannot say (ADR 0132).
- The group's providers come from the host's `stt` block, so a host that carries none is offered the
  local provider alone — the one its model field names — rather than an empty pick.
- `POST speech {model}` still exists and still writes `stt.local.model`; the profile no longer calls
  it, since `POST stt` writes the same key and the vendor keys beside it.
