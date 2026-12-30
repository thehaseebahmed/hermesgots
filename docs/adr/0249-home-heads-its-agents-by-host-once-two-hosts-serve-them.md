# Home heads its agents by host once two hosts serve them

**Widened by [ADR 0258](0258-a-bot-is-called-by-its-own-name.md)**: every list of bots groups
its rows this way — the pickers, a settings page's per-bot cards, Home — since no label carries a host
any more. What stands here is the reasoning and the rule; "Home only" is what 0258 replaced.

**Amends [ADR 0148](0148-a-bot-is-named-in-a-list-by-the-host-it-lives-on.md)'s rejected option "Grouping
the rows under host headings"** for Home only, and **amends [ADR 0149](0149-a-bot-is-named-in-a-list-by-its-own-name.md)**
in the one place a list needs no host suffix.

**Amended by [ADR 0253](0253-a-bots-page-names-it-and-says-its-host-under-it.md)**: the chat bar and a
bot's settings read the bare name too, and a host's page names its rows bare as Home does. What stands
here is the reasoning, and every list still says which host. What both built — the host ladder and one peer set — stands.

0148 rejected host headings because "the label already splits the rows, and on a phone a heading
restates the title above it". With the label now a suffix (0149), the cost shows on Home: a device with
several hosts reads `Hermes (domain)`, `Hermes (example)` on every row of the screen the app opens on,
and a row truncates at its width. A heading says the host once for every agent under it, which is the
room the suffix was spending.

**So Home, where two or more hosts serve the device's agents, draws one heading per host in place of
"Agents", and its rows read by their bare name**:

- A host is its registry `hostId`, else its address's `host[:port]` (`hostKeys`); a hand-added bot at a
  linked host's address is that host. A bot with no address
  belongs to no host and, where Home is grouped, stands under a trailing "Agents".
- The heading names the host through ADR 0148's ladder, measured against every other host
  (`hostAgainst`), so it always names its host; a row's suffix is measured against namesakes only, so
  it names one only where a name repeats. Hosts run by name; agents keep Home's order.
- The count is of every enabled bot, never of what a search left, so narrowing to one host's agents does
  not change how Home is drawn.
- With one host Home is exactly as it was: a single "Agents" heading and the labels 0149 gives.
- Everywhere else — pickers, the chat bar, Settings, a chip — a bot still reads `Hermes (domain)`:
  those surfaces hold a label and no heading.

## Considered options

- **A fold row per host** and **a host filter strip**: mocked beside this one. A fold hides the agents
  behind a tap and adds a third level to a tree that is already two deep; a filter leaves the flat list
  with no host on it while "All hosts" is on.

## Consequences

- Home's row label has one rule per grouping: `bareLabels` where grouped, `botLabel` where not, chosen
  once when the tree is built, so `HomeAgent.label` means one thing and a search matches what is drawn.
  (2026-12: both helpers are gone with ADR 0258 — the label is the bot's own name everywhere, and the
  tree reads it from `botName`.)
- `data-slot="home-agents"` names every agent `<ul>` (one per host); `data-slot="home-hosts"` is the one
  wrapper around them, which is what a gate asking whether the tree stands asks for.
