# A bot's own page names it, and its host stands under the name

**Amended by [ADR 0258](0258-a-bot-is-called-by-its-own-name.md)**: a bot is called by its own
name on every surface, so the page's bare name is no exception and the line under it stands; the pill
that opens a picker reads the name too, and there is one picker.

**Amends [ADR 0149](0149-a-bot-is-named-in-a-list-by-its-own-name.md)** in what a *page* calls a bot,
not what a list does: 0149's rule and its host ladder stand wherever a label is a row of a list.
**Amended 2026-12:** the bot's own screens — its Main bar, the Sidechats bar beside it, its settings
screens — and a host page's rows follow the page; the picker heads its rows by host, and its pill keeps
the label.

Every host seals its default profile **Hermes** (`plugin/link.py`), so a device with two linked hosts
holds two bots of one name, and every label reads `Hermes (domain)`, `Hermes (example)`. That is the
price 0149 chose for telling two rows apart. On a bot's own page it is the wrong price: the page exists
to say who a bot is, and nothing on it else says where the bot lives. The reader arrived from a host's
page, whose bar named the host, or from a chat whose bar named the bot.

**So the profile — the screen at a bot's own address, and the drawer it opens as — draws the bot's bare
name in the words the page itself says**, and puts the host under the name where a namesake makes it
worth saying:

- **The name is bare** in the page's title, in the words the face announces, in the tab bar's
  `aria-label`, in the sentence a page with no threads says, and in the drawer's own name. It is what
  the host sealed, or `Bot` where it sealed nothing — the same name 0149 gives a bot, without its
  host.
- **The host stands under the name**, in the muted line the page already spends on the bot's state:
  `domain · Online`. It shows only where another bot of that name answers at a different host, and it
  is 0148's ladder measured against those namesakes — the test `botLabel` makes, read as a line
  instead of a suffix. A bot nothing shares a name with carries none.
- **The bot's own screens follow the page.** Its Main bar, the Sidechats bar beside it, its door, its
  settings screens — the list a phone pushes and the pane a laptop draws beside it — and the Routines
  screen's chips and lines read the bare name, for the page's reason: each is a screen about one bot,
  reached from a list or a host's page that already said which.
- **A host's page names its bots bare too**, since its bar is the host: `hermes.domain.test` over a
  row reading `Hermes` says once what a suffix would say twice. It is ADR 0249's argument for Home,
  one screen over.
- **A list heads its rows by host instead of suffixing them** (amended 2026-12). Where two hosts serve
  the bots, the list draws one heading per host — the ladder's name for it, measured against the other
  hosts — and its rows read bare: the bot picker, Speech-to-text's bots and the room's seats
  (`lib/bot-groups.ts`). One host is no heading at all, so a device with one host reads as it did.
  The pill that opens a picker still says the label, since it stands alone on the screen it is on.
- **The page's own `Delete bot` confirmation reads the bare name too** — `Delete Hermes?` — because
  the page it stands over is the bot's, and that page says which bot it is. (Amended 2026-12: it read
  the label for one release, on the argument that a delete wants the host beside the name. The page's
  own title and its host line are the answer, one press behind the dialog.)

## Consequences

- A page whose bot nobody shares a name with reads exactly as it did: one name, one state line.
- A page whose bot has a namesake reads `Hermes` with `domain` under it, where a list reads
  `Hermes (domain)`: one fact, two spellings, the same ladder and the same peer set.
- Two bots of one name on one host read alike on their pages and carry no line, as they read alike in
  every list, since no host tells those two apart.
- The host line is read against every bot on the device, enabled or not, as the labels are — so a page
  and a picker never disagree about whether this bot needs one.
- A bot of a shared name reads bare in its page, its bar, its settings, its picker, its delete
  confirmation and its routines: one spelling, and the host said once, in the heading over the rows
  that need it.
- A list with no heading to spend — a chat row's corner face, the debug rows, the network log, the
  ntfy list — keeps the label, since the host is the only thing that tells two of its rows apart.

## Alternatives considered

- **Keeping the suffix in the title.** What the request was against: the page's own name, spent on an
  address, above a state line that has room for it.
- **Never showing the host on the page.** Two `Hermes` pages would then be indistinguishable, and the
  page is the one place that could say which is which.
- **Showing the host on every page.** A device with one host — the app's ordinary case — would carry a
  line nobody needs, against 0149's own rule that a name nobody shares reads bare.
- **The bot's full address instead of the ladder's name.** `hermes.domain.com:8642` is a setting, and
  the settings pages are where the app says it.
- **Drawing the host in the page's bar.** The bar is titled with nothing on this page: it holds a back
  and a menu, and a title there would name the page twice.
