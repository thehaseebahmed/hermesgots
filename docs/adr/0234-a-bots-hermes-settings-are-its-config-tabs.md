# A bot's Hermes settings are its config tabs

**Superseded in part by [ADR 0255](0255-a-take-is-always-heard-with-its-hearing-prompt.md)** (2026-12-13): the *AI Dictation* group no longer carries a Hearing prompt switch, and the measured speech-model picker it says is drawn nowhere is that group's *Speech model* row now. The rest of this — the tabs, the keys, the warming — stands.

A bot's Hermes has a config file, and Hermes's own Dashboard draws it as tabs — General, Terminal,
Delegation, Browser, Text-to-speech, Speech-to-text, Vault and dozens more — one per category its
schema files a key under. Gots drew three of them: General and Delegation as one page parameterised
by tab, Speech-to-text as a page of its own that carried rather more than keys, and nothing else. A reader who wanted a bot's browser
timeouts, its shell backend or its password managers had to leave the app for the Dashboard.

**The decision: a bot's Hermes settings are the host's config tabs, listed as rows in `Advanced` in
the Dashboard's order, and all seven drawn by one page from the host's schema — `general.py`'s
`HOST_TABS` in the plugin, `GeneralPage` and `CONFIG_ROUTES` in the app.**

The selected tabs are the three the app already drew plus Browser, Text-to-speech, Terminal and
Vault, in the Dashboard's order — seven, Speech-to-text among them once it was redrawn. Everything is the same three questions with a different category:
which keys the category files, how a value is written back, and whether this host carries the tab at
all. A tab is advertised by its own `info` feature (`terminal_page`, `browser_page`, `tts_page`,
`stt_page`, `vault_page`, beside the existing `general_page` and `delegation_page`), gated on the host's schema
carrying that category, so an older plugin or an older Hermes draws no row rather than a page that
could only fail.

A key's card is the path segment after the tab's own name: `browser.headed` sits in the page's one
uncaptioned card, `tts.edge.voice` under *Edge*, and a key Hermes files outside its category keeps
its own first segment, which is what General's sections already were. Two pages keep rows this app
owns above the host's keys — General's Model and Fallback providers, Delegation's Subagent model —
because those are written through routes that keep their keys consistent.

## Considered options

- **One `Configuration` page listing the tabs.** Rejected by the owner: Browser would be two taps
  from Advanced rather than a row in it, and the reading of a settings list is its rows.
- **A row for every category the host has.** Rejected: this Hermes's schema carries about 70, and a
  settings card is not the place for a host's whole config. The seven are the ones the owner asked
  for; a tab is a line of data when another is wanted.
- **One component per tab.** Rejected: four near-identical page bodies drift in how a row behaves,
  and a new tab becomes a component rather than a line in the table.
- **Redrawing Speech-to-text from the schema too.** The owner chose it after seeing the other six:
  the schema page keeps the host's 31 `stt.*` rows and gives up everything the curated page carried
  that is not a key — see the consequences.

## Consequences

- `/api/plugins/gots/config/<tab>` serves every tab, and `/general` and `/delegation-settings` stay
  for apps from before the list. The app itself still asks those two at their old addresses, because
  a plugin at the app's own floor serves only them: a row whose feature an older host advertises
  must still read, so the app keeps writing nothing new there until that floor moves.
- A page's segment and its config tab are not always the same word: `browser` is the profile's own
  sessions tab, so the host's browser page stands at `browser-settings`, and `tts` is the
  Dashboard's category under the page named *Text-to-speech*. The app carries both (`HOST_TABS` in
  `bot-settings.tsx`) rather than deriving one from the other.
- Every tab is warmed when a bot is linked (`host-warm.ts`), so a page opens on values rather than on
  a spinner.
- Speech-to-text's rows are the host's keys and nothing else. What its own page carried outside
  `config.yaml` went with it, and only some of it came back: the vocabulary (a bot-record field,
  capped at fifty), the cleanup model and level, and the Hearing prompt switch are the **AI
  Dictation** group on the bot's profile, drawn by `bot-profile/dictation.tsx` over the bot's record
  and `POST speech`, with the words on a screen of their own at `bot/vocabulary`. The measured
  speech-model picker with this host's realtime factors, the recommendation and the probe, and the
  provider key forms (`POST`/`DELETE stt/key`) are still drawn nowhere, though their routes serve.
- The Advanced list grows with the app's pages, not the host's schema: adding a tab is a line in
  `BOT_PAGES`, `HOST_TABS`, `CONFIG_ROUTES`, `KEYED_PAGES` and the plugin's table.
