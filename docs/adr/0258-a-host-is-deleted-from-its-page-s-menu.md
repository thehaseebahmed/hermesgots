# A host is deleted from its page's menu, and the menu is where it is synced too

**Amended by [ADR 0356](0356-a-host-is-removed-and-its-address-edited-from-its-page.md): the host
page's menu holds Delete host alone (Sync now is retired), removal unlinks the host through the
sync server's `bots` document rather than the registry, and an Address row opens a full-page
editor.**

**Amends [ADR 0248](0248-settings-lists-hosts-and-a-host-lists-its-bots.md), whose host's page put
**Sync now** at the header's right and nothing else beside it.** What it built stands: Settings lists
hosts, and a host's page lists and switches its bots.

ADR 0248 gave a host one page and one header control, the ask that runs the plugin's check-in pass. A
reader who wanted a host gone had only the bots' own pages: *Delete bot* on a host that can delete a
profile deletes that profile and leaves the host linked, and on one that cannot it unlinks the whole
host and every bot with it — the same outcome this page offers, reached one bot at a time, from a
screen that says nothing about the host. The page now has two actions, which is the condition
`AGENTS.md` sets for a page to earn an overflow menu.

**The decision: the host page's header trails a `…` holding Sync now above and Delete host under a
rule.**

- **The menu is the app's one `…`** (`BarMenu`), so the ask stands above the destructive group with a
  separator between them and the ending wears the destructive ink, as a canvas's and a chat's do
  (ADR 0196). A reader who has learned the order on one screen reads the next without looking.
- **Sync now stays a linked host's row.** A host whose bots were added by hand has no plugin to ask,
  so its menu holds Delete host alone — one group, and the component draws no separator for one.
- **Delete host unlinks and forgets; it destroys nothing.** A linked host is deleted at the registry,
  so the link leaves every device and the bots it served go with it on each; a host added by hand has
  no link to take away and only leaves this device. Its Hermes profiles, chats and sessions stay on
  the server: deleting a profile is *Delete bot*, on that bot's page, one at a time.
- **The question says which kind it is.** `ConfirmDestructive` asks *Delete &lt;host&gt;?* and says in
  the same breath that the bots leave this device and their chats stay on the server — the one fact a
  reader would otherwise assume the other way.
- **The reader leaves with the host.** The menu the page replaced stands where it was, so the press
  returns to Settings rather than to a page whose host is gone; the address's own fallback would
  otherwise do it a frame later.

## Considered options

- **A *Delete host* button at the page's foot, as *Delete bot* stands on a bot's.** Rejected: the page
  already carries one action in its bar, so a foot would be the second home for one of them, and the
  menu is where the app's other two-action pages keep both.
- **Deleting the host's profiles on the Hermes host as well.** Rejected: it needs one host call per
  profile, fails halfway on a host that is away, and takes away work a reader may only be tidying on
  this phone. A host is a link here, and the link is what this removes.
- **Leaving the device's active bot to fall back on its own.** Rejected: the stored id would point at
  a bot that no longer exists until something else writes it, and the composer opens from that id.

## Consequences

- A registry that refuses leaves the question open with its words and deletes nothing here, since the
  bots go only after the link did.
- The page's one icon became a `…`: a reader looking for the refresh glyph now finds the word, and the
  `…` spins while the ask is out, since the menu that opened it is gone by then.
- `deleteHost` is the host's own rule (`lib/hosts.ts`), so the page's phone and laptop layouts cannot
  word or order its two writes differently. The bot page's *Delete bot* still unlinks a host itself
  (`bot-settings.tsx`), which is the same call in another place: that page removes one bot, and folding
  the two into one caller is a later change.
