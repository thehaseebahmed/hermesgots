# Hosts and agents, in full

Where one linked Hermes host is managed under Settings › Hosts › <Host>: the bots running on it,
the Hermes peers configured on that host (scoped to that instance only, with no global mesh), and
the external agents (Claude, ChatGPT, Antigravity, MCP, A2A) that talk to or from it — the OpenAI
and Anthropic kinds behind a Developer switch, off by default (ADR 0298).

- **Screen:** `HostsScreen` in `src/components/hosts-screen.tsx`
- **Stories:** `Redesign/Screens/Hosts and agents` in `src/components/redesign-screen-hosts.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's `start`, the
moment's tag, then the bots it draws and the device it was drawn on where they matter (no device
means a phone). The note under it is what the moment shows.
`scripts/test-redesign-screens.tsx` reads this list, so a story named, tagged or started unlike its
line here fails the tests.

### One host

- **A host** · `host` · New in the app
  The host detail page: a Gots card on top with the plugin's version and its Connection state, bots
  on this host with their coins and Show in Gots switches, its Hermes peers with an in-place
  enable/disable toggle and tap-to-edit, and its external agents wearing their vendor marks — OpenAI
  and Anthropic kinds hidden while the Developer switch is off.
- **Host connection editor** · `host-address` · New in the app
  Full-page screen with an Address field holding the host's current address, an empty API key
  field and the neutral Cancel | Save bar on the page floor.
- **Delete host question** · `host-delete` · New in the app
  The host page with the … menu's AskOnce asking Delete Home Server? and saying its bots leave every
  device in the sync group while their chats stay on the server.
- **With OpenAI and Anthropic agents** · `host-api` · New in the app
  The host page with Developer's OpenAI & Anthropic agents switch on: Claude and ChatGPT return
  beside Antigravity.
- **Plugin update available** · `plugin-update` · New in the app
  The Gots card's Plugin version row with an up-arrow mark, reading the host's version then
  Update available with the newer one in brackets.
- **A Gots CLI host** · `cli-host` · New in the app
  The Gots card on a host that runs the Gots CLI: a terminal mark and a Gots version row, the CLI's
  version and, where a newer one is published, Update available with it in brackets.
- **No peers or agents yet** · `empty` · New in the app
  Just the Add Hermes peer and Add external agent rows — no extra empty-state copy.

### Hermes peers

- **Add a Hermes peer** · `peer-add` · New in the app
  Full-page screen with Name, URL and API key fields, scoped to this host, and the neutral
  Cancel | Save bar on the page floor.
- **Edit a Hermes peer** · `peer-edit` · New in the app
  Same full-page screen for an existing peer, with header Remove (AskOnce) and Cancel | Save on the
  page floor.

### External agents

- **External agent, outbound** · `agent-outbound` · New in the app
  Full-page editor with Outbound and Inbound segmented tabs, filled 48 px fields and Kind dropdown,
  Test connection row, and the neutral Cancel | Save bar on the page floor; Kind offers A2A and MCP
  while the Developer switch is off.
- **External agent, API kind** · `agent-outbound-api` · New in the app
  Outbound editor with Developer's OpenAI & Anthropic agents switch on: Kind is Anthropic and the
  Model field shows.
- **Connection tested** · `agent-tested` · New in the app
  Outbound tab showing the Test connection row updated in place with its pass status.
- **External agent, inbound** · `agent-inbound` · New in the app
  Inbound tab with copyable MCP URL (`gots/peers/mcp`) and bare Generate token button under the
  Bearer token heading (no outer card).
- **Token generated** · `agent-token` · New in the app
  Generated token as its own single card (no outer card) with copy button and a centred warning
  line beneath; Regenerate stays hidden until the screen is reopened.
- **Regenerate token** · `agent-regenerate` · New in the app
  Returning to edit an agent with an existing token: Regenerate token asks once before rotating.
- **Delete external agent** · `agent-delete` · New in the app
  Header Delete button opens AskOnce before removing the agent and revoking its inbound token.

## Rules

### Host scope

- Hermes peers belong to one Hermes host at a time; there is no "Connect all hosts" button.
- Hermes peers appear as two-column toggle rows: the switch toggles `bot_peers.<name>.enabled` in
  the host's config in place, and tapping the row opens the full-page edit screen. A peer row names
  the profiles its key reaches under its address (`Reaches default, finance`), or `Reaches no
  profiles` when the host reports none; a plugin that answers no `profiles` field draws no line,
  and a disabled peer's row has no line until it is toggled back on. Saving a peer edit, adding a
  peer, or toggling one re-reads the list from the host, so its `Reaches` line follows a changed
  key, URL or on-off state.
- Sections backed by plugin features (`hermes_peers`, `external_agents`, `mcp_bridge`) stay hidden
  when the host's `/info` does not advertise them.

### Host menu and address

- The host page's top bar trails a `…` (`Host options`) whose menu holds Delete host alone; Sync now
  stays retired (ADR 0281, ADR 0356). Delete host asks once before anything is removed.
- Removing a host deletes every row of its group with tombstones and syncs those tombstones through
  the bots document on the sync server so every device drops the host; it then clears the local
  sync-server record when it names that host. Removing a member host also removes its member record
  from the sync server. Its Hermes profiles and chats stay on the server.
- The Address row under the Host section opens the full-page host connection editor holding the
  current address and a blank API key field, with Cancel | Save on the page floor. The API key row
  sits under Address and reads `••••••••` when the host has a key or Not set when it has none; it
  opens the same editor.
- Saving an address rewrites every row of the host group to the new origin, keeping each row's id,
  its `/v1` or `/p/<slug>/v1` path and its API key; the sync-server record moves when it names that
  host, the edit syncs, and cached host answers and media under old addresses no remaining row uses
  are forgotten.
- Saving a key replaces the key on every row holding the host's current key (the default profile's
  key when it has one, else the first keyed row) and leaves a named profile's own key alone; when
  no row holds an old key, every row takes the new key. A blank key changes none. When the host is
  the sync server, its stored record moves to the new key and keeps its url and group.

### Gots

- The Gots card is the page's first. Its Plugin version row shows the version the host's `/info`
  names and waits for that answer; a host whose answer names none draws no row. Its Connection row
  reads the host's one change-stream state for the host's origin and shows `Stream (Stream open)`
  while the stream is open, or `Polling (<reason>)` with `Stream connecting`, `Plugin has no host
  stream`, `Host has no default-profile bot`, `Device is offline` or `App is in the background`
  (ADR 0370). It reports the state and never opens anything.
- The newest version is `version:` in `plugin/plugin.yaml` on `main`, read from
  raw.githubusercontent.com once an hour, since `hermes plugins update gots` pulls that branch.
  The value is one line: the version alone, or `<version> · Update available (<newer>)` once a
  newer one is read.

### Edit screens and action bar

- Adding and editing are consistent: both Hermes peers and External agents use full-page screens,
  never a bottom sheet.
- Edit actions follow Samsung One UI (ADR 0105, ADR 0266): one neutral muted pill on the page
  floor holding Cancel (regular) and Save (medium), with no primary accent fill and clear spacing on
  both sides of the hairline divider.
- Outbound and Inbound switch via `Segmented` at the top, with no extra navigation buttons between
  tabs.
- Kind dropdown matches the 48 px height and filled pill shape of the text inputs.
- Developer's OpenAI & Anthropic agents switch off hides OpenAI and Anthropic external agents from
  the host page and editor; A2A and MCP stay drawn. A two-way OpenAI or Anthropic agent hides its
  inbound token with its row. The Kind dropdown offers A2A and MCP and defaults a new agent to A2A.
  On, all four kinds show and Anthropic is the default.
- The Bearer token heading stays visible in every state (before generation, just generated, and when
  returning to regenerate).
- Delete/Remove sits in the top bar on edit and asks once.

### Mention menu (`@`)

- Every enabled bot the device holds is offered, wearing its `CoinFace`: this host's siblings as
  `bot` mentions, and another linked host's bots as that host's Hermes peer mention (`<peer>` for
  its default profile, `<peer>/<slug>` otherwise). A bot without a stored `hermesProfile` takes the
  slug its `/p/<name>` address names.
- A peer whose host has bots on the device yields its hostname row to those bots; a peer with no
  known bots keeps its host row, and the active bot's own host row is never drawn.
- Known external agents (Anthropic/Claude, OpenAI/ChatGPT, Gemini, etc.) render their `ProviderMark`
  and unknown agents fall back to the neutral mark.
- OpenAI and Anthropic external agents hide from the @ menu while Developer's OpenAI & Anthropic
  agents switch is off; A2A, MCP and Hermes peers stay.
