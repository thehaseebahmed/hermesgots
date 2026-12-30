# A bot is called by its own name, and a list says which host once

**Amends [ADR 0149](0149-a-bot-is-named-in-a-list-by-its-own-name.md)** in what a list calls a bot,
[ADR 0249](0249-home-heads-its-agents-by-host-once-two-hosts-serve-them.md) in where the grouping
applies, and [ADR 0253](0253-a-bots-page-names-it-and-says-its-host-under-it.md) in what a pill says
and in the one picker there is. 0148's host ladder and the one peer set every screen reads stand.

Every host seals its default profile **Hermes** (`plugin/link.py`), so a device with two linked hosts
holds two bots of one name. 0149 answered that by suffixing the host — `Hermes (domain)` — on every
list, every pill and every picker; 0249 answered it for Home alone by heading its agents per host; 0253
took the suffix off the bot's own screens and grouped the pickers. Two rules for one question left the
app saying a bot one way on Home and another way on the row beside it, and the suffix the app still
said was long enough to truncate the name it was meant to help read.

**So a bot is called by its own name everywhere, and the host a reader needs is said once, by the list
it stands in:**

- **The name is bare** on every surface: a list row, a chat row's announced word, a bar, a pill, a
  picker's row, a search, a settings row. `botLabel`, `botLabels`, `labelOf`, `bareLabels`,
  `byBotLabel` and `botsByLabel` are gone; `botName` is the name, and `byBotName`/`botsByName` order a
  list the way it reads (`src/lib/bot-name.ts`).
- **A list of bots heads its rows by host** — `botGroups`, ADR 0249's rule, now every list's and not
  Home's alone (Home's tree draws it through `homeHosts`, which is `botGroups` with its own agent row): a heading per host where two hosts serve the bots, ordered by the host's ladder name,
  and the bots no host is known for last. One host draws no heading, so a device with one host reads
  as it did.
- **Every bot pick is one dropdown** — `PickMenu` (`components/pick-menu.tsx`), the control and the
  pick surface in one component, standing as a pill in a row or as the full-width box a form field
  holds; `BotPicker` is it with the bots as its rows. New routine, New project's Bot field, Meetings'
  bot field and the Network log's filter all open it, and `BotChooser` and the New project card strip
  (`components/bot-cards.tsx`) are deleted. New room is the exception a list's foot keeps plain: its
  New room pill opens the room screen, whose own seats pick the bots (`BotHostGroups`), so the list
  asks no bot first. A control that can stand on no bot — the log's *All bots* — offers one row above
  the bots that picks none of them.
- **A bot's own page keeps the host under its name** where a namesake makes it worth saying (ADR
  0253): that is a line under the name, not the name.

## Considered options

- **A heading per host only on Home, and the suffix left wherever a list has no heading** — the rule
  this replaces. Two names for one bot on two screens of the same phone.
- **Grouping the chat list's rows by bot, and its bots by host**: the list's own order is pins then the
  newest words, and a heading would re-order what the reader came to read.
- **Keeping the New project card strip**: a strip of faces is one more way to pick a bot, and the ask
  was one dropdown; the strip's keyboard roving stop and its scroll bleed went with it.
- **A second `BotSelect` component for the fields that are not the composer's pill**: it would drift
  from the pill exactly where a reader compares them, and `PickSurface` already decides the sheet, the
  menu and the drawer from one rule (ADR 0237).

## Consequences

- The bot's own pages keep the line under the name only where a namesake exists; every list says the
  host in its heading, and a screen that held one bot's row alone in a list of one host says nothing.
- The strip of doors over the Chat list is a row of faces, not a list of rows: it names each bot bare
  and draws no heading, since the tile a namesake makes ambiguous is told apart by its face.
- The Host field of Create bot names a host by the ladder's name for its address, not by the bot that
  answers there: it picks a host, and two hosts' sealed defaults are both Hermes.
- New room's CTA on Home and Chat asks no bot: it opens the room screen, where the seats choose the
  bots. A bot's own list still carries its bot in the address's state for the way back, and the Chat
  list carries itself (`from`, as New chat does).
- `scripts/test-bot-name.mjs` proves the name rule and the ladder, `scripts/test-bot-groups.mjs` the
  grouping, and each screen's own spec the list it draws.
