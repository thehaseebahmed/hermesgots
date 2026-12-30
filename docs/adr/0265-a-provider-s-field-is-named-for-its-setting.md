# A provider's field is named for its setting, and hints what it holds

A provider's form held two facts in the wrong slots. The key field was **labelled** with the variable
it is written to — `OPENAI_API_KEY`, `HERMES_CUSTOM_WORK_GATEWAY_API_KEY` — and **hinted** with the
mask the host made of the key, so a reader met two machine names and a secret look-alike before the
words "API key" appeared anywhere. The address field had the same shape: labelled
`stt.openai.base_url` with *The provider's own address* as its hint, which is prose where a fact
belongs.

The alternative was to ask the host for a friendly name. It has none to give: the catalog names the
*vendor* (`label`: OpenAI, Groq) and the variable (`env`, `base_url_env`), and Hermes's own config
schema carries `description` — a generated title (`stt → openai → base url`) — and no label, which is
why the app's config tabs already title their rows from the key's own name
(`general-settings.ts`'s `fieldLabel`) rather than from the host's answer.

## Decision

**A provider's field is labelled with the setting it holds — *API key*, *Base URL* — and its hint says
what is true of that setting now: the variable it is written to while nothing is set, and the mask the
host made of the key once one is.**

- **The label is the setting's name**, one word each: *API key* on a provider's key — the profile's
  form, the Advanced page's provider slot, and an endpoint's key — and *Base URL* on a provider's
  address field. A custom endpoint's own settings keep theirs (`NAME`, `API`, `DEFAULT_MODEL`,
  `SESSION_AFFINITY_HEADER`): that form is a whole endpoint rather than a provider's slot, and its
  naming is a decision this one does not reach (see the costs below). The screen's own title names the
  provider (*Edit ElevenLabs*, *Edit OpenAI (speech-to-text)*), so the field never repeats it.
- **The hint is the fact of the moment.** Nothing set, and it reads `OPENAI_API_KEY` — the variable a
  reader may need to match against the host's `config.yaml` or `.env`, and the one thing a label could
  not carry without becoming a machine name again. Something set, and it reads the mask the host made
  (`sk-o...c123`), which is the same line a row draws the same fact on. A voice held by its address
  alone hints its `stt.<name>.base_url` path the same way, and a host that names no variable for a key
  falls back to the app's own hint, *Paste the key*.
- **Nothing else is said.** A field carries no second line, no note beside its label and no *Not set*:
  the hint already answers "is it set" — a mask where the host holds one, the variable where it does
  not — and a form that says a thing twice reads as a form that does not trust the first saying
  (AGENTS.md's rule against explanatory copy).
- **The mask never becomes the value.** It stays a hint, so a typed key replaces nothing that is on
  screen and an empty field writes no key at all (ADR 0253's rule). A mask filled into the field would
  be a string a reader could edit one character of and write back as a key.
- **Both screens, one rule.** `lib/providers.ts` hands the profile's rows their `keyVariable` and
  `address.variable`, and exports the two labels (`API_KEY_LABEL`, `BASE_URL_LABEL`) and the one hint
  (`keyHint`); the Advanced page's provider and endpoint slots read the same three, so the two screens
  cannot spell a provider's key differently. The fields themselves stay `settings-fields.tsx`'s two.

## What this costs, said plainly

- **A hint disappears when a field is filled.** The address field is filled with what the bot holds,
  so on a provider with an address set the path is not on screen, and the key's mask takes the slot
  the variable had. That is what a hint is for — one line, one fact — and a reader who needs both at
  once is reading the host's file, not this screen.
- **The mask and the variable are never both on screen.** A reader who wants to know which variable a
  set key lives in reads the row that opens the form, or the host's file. The trade buys a field that
  never says two things at once, and it is the trade ADR 0253 already made when it put the mask in the
  hint rather than in the value.
- **The endpoint form's other fields keep their names.** `NAME`, `API`, `DEFAULT_MODEL` and
  `SESSION_AFFINITY_HEADER` are a whole endpoint's settings, not a provider's key and address; that
  screen's naming is its own decision and this one does not reach it.
- **Hermes may some day name its fields.** If a schema grows a label, the right change is to read it
  in `lib/providers.ts` and drop the derived text — one rule, one place, and this ADR's labels become
  its fallback.
