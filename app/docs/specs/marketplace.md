# Marketplace

Where skills, MCP servers, Hermes plugins and the Gallery's canvases are found, read and added to a bot. It is a place of its own, last in the menu until someone moves it, and a bot's Skills and Tools rows open its Installed page. In Spotlight it is about the bot on screen and adds to that one. In Lineup it is about every bot at once: what any of them has is under Installed with the faces of the bots that have it, and every add asks which bots it is for. Neither has a bot picker in its header. Installed lists every skill and every MCP server the bot has, including plugin-provided ones, with a switch or bin only where the host can honour it. A server no source lists can be added by hand; custom skills are later. Browsing and reading are pages. Only a short step is a sheet. Every frame says whether it works today, is new in the app, needs plugin work, or is for later.

- **Live:** `useMarketRun` in `src/screens/market-place.tsx` and `lineup-market.tsx`, over the plugin's `/market` routes (`src/lib/market-host.ts`)
- **Drawn:** `MarketScreen` in `src/components/market-screen.tsx`, over mock listings
- **Stories:** `Redesign/Screens/Marketplace` in `src/components/redesign-screen-marketplace.stories.tsx`
- **Parts:** `market-parts.tsx` (browsing), `market-pages.tsx` (reading, what's added) and `market-sheets.tsx` (the short steps) in `src/components/`, over the mock listings in `market-data.ts` and the brand marks in `market-marks.ts`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the device it was drawn on where it matters (no device means a
phone). `scripts/test-redesign-screens.tsx` reads this list.

### Discover

- **Discover** · `discover` · Works today
  A page of its own: the menu and the title stand in the phone's header, with no face and no app search there. Under it what is installed, as pictures in one line that scrolls sideways, then Hermes's own plugins as pictures (one on a phone, two, then three), then shelves named by use that mix skills, servers and plugins, and the Gallery's canvases. Pills under the title switch between All, Skills, MCP servers, Plugins and Canvases, and search floats at the foot.
- **Discover** · `discover` · Works today · tablet
  The rail stays, search stands beside the title, and pictures and rows take two columns.
- **Discover** · `discover` · Works today · desktop
  The sidebar stays, with three pictures and three columns of rows.
- **Skills** · `skills` · Works today
  Popular (skills.sh, by installs), then Hermes's own shelves.
- **MCP servers** · `mcp` · Works today
  Add your own server first, then shelves of servers and the plugins that carry one.
- **Plugins** · `plugins` · Works today
  The catalogue's shelves.
- **Canvases** · `canvases` · Works today
  Import a canvas file first, then the Gallery's canvases on a shelf for each category, in the order the store names them, each wearing the mark it wears in Canvas.
- **A shelf** · `shelf` · Works today
  A shelf's name opens the whole of it.
- **A shelf** · `shelf` · Works today · desktop
  Back stands beside the shelf's name, over three columns.
- **Searching** · `search` · Works today
  On All the words look through every kind, and each row says which it is. On a kind's own page they stay in that kind, and switching the pill keeps the words.
- **Searching** · `search` · Works today · desktop
  The words are in the field beside the title and results take three columns.
- **Nothing matches** · `nomatch` · Works today
  One sentence, and Add your own server under it on MCP servers and All.
- **Reading the marketplace** · `loading` · Works today
  Skeleton rows while the host answers.
- **Host can't add yet** · `nohost` · Works today
  A plugin with none of the marketplace's routes: one sentence and no search.

### Reading one

- **A skill** · `skill` · Works today
  A full page: picture, name, publisher, what it does, then its SKILL.md. A phone puts installs, audits and files in a strip under the name and the full lists after the words, with the plus that adds it beside the name.
- **A skill** · `skill` · Works today · tablet
  The words and the facts beside them, with the plus by the name.
- **A skill** · `skill` · Works today · desktop
  The same page at its full 960 px.
- **An MCP server** · `server` · Works today
  Who publishes it, its address and its auth, as OAuth and the site it opens. A server's tools are not known until it is added, so none are drawn.
- **An MCP server** · `server` · Works today · desktop
  The facts stand beside what it does.
- **A plugin** · `plugin` · Works today
  Opens on the catalogue's picture, then its README, tools and what it asks for.
- **A plugin** · `plugin` · Works today · desktop
  The picture heads the words, with the facts beside it.
- **A canvas** · `canvas` · Works today
  Its phone screenshots in one line that scrolls sideways, under the name and over what it does, in the app's own light or dark.

### Adding

- **Downloads indicator** · `download-active` · Works today
  A round icon next to the floating search on phones and beside search on larger displays, with the number of active Canvas installs. It opens Downloads.
- **Downloads** · `downloads` · Works today
  A page of host jobs, with the mark, name, owning bot, actual downloaded bytes and percentage when reported. Preparation, verification and installation are distinct, indeterminate stages. Failed installs can be retried for their original bot; recently installed canvases are kept in a separate section.
  Like the rest of Marketplace, each group is a set of flat rows, not cards. They follow the Marketplace row-grid measure: one column, two from 640px of pane width, three from 1000px. A host that reports a phase without bytes gets a status, never a full-looking progress bar.
- **No downloads** · `download-empty` · Works today
  The empty Downloads page.

- **Adding** · `adding` · Works today
  The plus turns into a spinner while the host scans and installs.
- **Added** · `added` · Works today
  The plus goes, and the bot stands under the name with a switch and a bin. A toast says Added to Hermes.
- **What it asks for** · `key` · Works today
  A sheet with the values the listing declares. A secret is masked and never prefilled; the tick waits for the ones it must have.
- **What it asks for** · `key` · Works today · desktop
  The sheet is a 520 px card over the page.
- **Signing in** · `signin` · Works today
  A server that signs you in names the site it opens.
- **Hermes's scan warns** · `scan` · Works today
  What the scan found and the file it is in, then Don't add and Add anyway.
- **Hermes's scan refuses** · `refused` · Works today
  A dangerous verdict has only Close, since Hermes never forces one.
- **A plugin asks for more** · `asks` · Works today
  After it is added: what a plugin wants past its own tools, as Hermes words it, then Not now and Allow.
- **Your own server** · `custom` · Works today
  One field takes an address or a command. An address asks for its auth: OAuth, Token or None.
- **Your own server** · `custom` · Works today · desktop
  The sheet is a 520 px card over the page.
- **Your own command** · `command` · Works today
  The same sheet with a command in it asks for its environment variables instead.

### Every bot at once

- **Every bot's** · `lineup` · Works today
  Lineup's Marketplace: one tile for each thing any bot has, with their faces under its name. A row shows the faces of the bots that have it in the plus's place, and a tap on them offers it to the rest.
- **Every bot's** · `lineup` · Works today · desktop
  The same page, three columns wide.
- **Which bots** · `bots` · Works today
  Asked at every add: a row for each bot, ticked to pick it. One that has it, or whose host can't be reached or can't add it, says so and can't be picked.
- **On several bots** · `everywhere` · Works today
  The page lists the bots that have it, each with its own switch, sign-in and bin. The plus stays until all of them do.
- **What every bot has** · `installed` · Works today
  One row for a thing however many bots have it, with their faces. What waits on the reader is a row for each bot, since each is answered for itself. The button beside the title narrows it to one bot, whose rows then have their switches, and the pills to one kind.
- **Didn't start** · `failed` · Works today
  A bot's row has room for the first words of what went wrong. The mark beside them opens the rest.
- **Didn't start** · `failed` · Works today · desktop
  The bots that have it stand over the words, at their full width.

### What the bot has

- **What's added** · `yours` · Works today
  A server waiting on a sign-in first, then every skill and MCP server the bot has, each with a switch where the host can switch it. Pills narrow it to one kind, and Add your own server ends the servers.
- **What's added** · `yours` · Works today · desktop
  The same list in one 672 px column.
- **Nothing added** · `empty` · Works today
  One sentence, and Add your own server under MCP servers.

## Measures

- Rows stand on the page with no card, border or rule. A row is two lines and 60 px: a 44 px picture, the name, one line of what it does, and a 44 px Add target round a 36 px circle. Where kinds mix, the kind follows the name in small muted words. Under its cover a listing has no other picture, there or on its page, and what it does may take two lines, so three in all. Publisher and installs are on the listing's page, never on a row.
- Rows take columns by the width they have, not the device: one, two from 640 px, three from 1000 px. A shelf shows four rows in one column and six in more.
- A phone's header is the menu and the title at 32 px, and scrolls with the page.
- Every heading on Installed is 18 px semibold on one left edge, Needs you included, with no mark before it.
- An installed tile is 80 px wide: a 52 px picture, one line of its name, and the faces of the bots that have it. Faces stand side by side with no ring round them.
- Add, switch, sign in and remove are icons, with their words in the button's label. They are plain icons on grey: only a listing's own plus is filled with the bot's colour. Words stay where a choice has to be read: allowing what a plugin asks for, adding past a scan's warning, opening a site, removing for good.
- The page is up to 1080 px wide. A listing's page is up to 960 px: words up to 672 px beside a 280 px rail. What's added is a 672 px column.
- A picture is 44 px in a row, 64 px at the top of a phone's page and 80 px on a wide one. Covers are 2:1, as the catalogue draws them.
- A canvas's screenshot is a phone's shape, 390 by 844: 176 px wide on a phone and 208 px from 640 px, 12 px apart.

## Pictures

No source has a picture for everything, so a listing takes the first of these it has:

1. The brand's mark, for the listings Gots keeps, from the same simple-icons set the provider marks use, on the brand's own colour.
2. The icon a server gives itself. The MCP spec has had one since 2025-11-25 (`icons`, SEP-973) and the MCP Registry's `server.json` carries it; 39% of the first 2,500 servers filled it in.
3. The logo of the product its name says it works with (Outlook, Gmail, Slack and some 140 more, `plugin/market_icons.py`), read from Dashboard Icons at a pinned commit. Its publisher rarely owns that logo, so such a row names the publisher beside its name.
4. The icon of its publisher's own site.
5. The GitHub picture of the repository's owner.
6. A glyph chosen from its tags or shelf, on a tint.

The host fetches 2 to 5, so the reader's phone never calls a stranger's server. A plugin's `image` is a 2:1 cover and not an icon (1,106 of 3,328 have one).

## Sources

Checked against Hermes main `764e5cc` on 2026-12-23.

- **Skills:** Hermes's own optional skills (`optional-skills/`, 23 shelves), and skills.sh. Hermes has retired skills.sh: it refuses to search or install from it by name (`tools/skills_hub_search.py`). So the Gots plugin reads skills.sh itself for the names, repositories and install counts, and installs the skill from its GitHub repository through Hermes's `github` source, scan included. skills.sh's documented API needs a Vercel token; the open `/api/search` gives no description, so the words come from the skill's own file.
- **MCP servers:** the official MCP Registry (`registry.modelcontextprotocol.io/v0.1/servers`), in preview, with no install counts, shelves or tools. Hermes's own MCP catalogue is gone (`hermes_cli.mcp_catalog`), which is why Add a server vanished; its servers now come inside catalogue plugins.
- **Plugins:** Hermes's plugin catalogue (`plugin-catalog/`): about 3,300 entries in nine shelves, official, verified or community.
- **Canvases:** the Gallery's index (`thehaseebahmed/gots-canvas-gallery`, `plugin/gallery.py`), read by the host and kept an hour. One that needs a newer plugin than the host's isn't listed (ADR 0329). The index names the categories' order and pins each screenshot by its hash; the host fetches a screenshot for the page (ADR 0335).
- **Shelves named by use** ("Start here", "Make something") and MCP's shelves come from no source. Gots keeps a short list of its own for them.
- **The tick** is Hermes's own word: `official` and `trusted` for skills, `official` and `verified` for plugins. The Registry proves who owns a server's name and nothing about the server, so a server wears no tick.

## Rules

- The host does the adding (`plugin/market.py`, ADR 0318). An add keeps going when the app closes, and a server left mid sign-in, or a plugin whose question went unanswered, waits first on What's added.
- A kind shows only where the host can add its kind, and a source that didn't answer costs its own shelves and nothing else.
- What a bot has is switched and removed on the listing's page, bot by bot, and removing asks first. A switch, sign-in or bin shows only where the host offers that control.
- Installed lists every skill the bot holds and every MCP server, including plugin-provided ones, beside the plugins and canvases the Marketplace added. A skill whose host says it is essential, or a server a Hermes plugin provides, has no switch or bin. The bot filter narrows Installed to one bot in Lineup, and the address selects that bot and kind (`market/added?tab=skills&bot=<id>`). A plugin that predates `market_installed` keeps the profile rows hidden.
- An add for several bots runs on each bot's own host. A value it asks for is typed once and given to all of them, the same scan finding is asked about once, and each bot signs in for itself, one after another.
- Plugins Hermes puts on every install aren't counted as added.
- Downloads use each bot's existing Marketplace jobs, so an install continues with the app closed. The host reports progress from actual bytes read against the pinned size; old hosts report only the install state. Closing Marketplace stops polling, not the download; re-entering reads jobs again. Terminal jobs are held for 24 hours in the running host, not across a host restart. A failed read leaves last-known status unavailable, not a fictional percentage.
- A canvas is installed by the Gallery's own install, from the bytes its index pins, and runs locked down until it is trusted. It has no switch and isn't removed here: Delete is Canvas's, since it ends the canvas's chat and session too. Installed lists each canvas a bot has from this host's store, one row each.
- A canvas file is imported under Canvases, as a server of your own is added under MCP servers; in Lineup it asks which bots first.
- Signing in to a server ends at `/mcp/callback/<server>` on the Gots site. In a browser that is the app itself; for the Android and Mac apps that page has Open Gots, which hands the answer over through `gots://mcp` (ADR 0324).
- Hermes's scan runs on every skill from outside. Add anyway passes a warning, never a dangerous verdict.
- Not drawn: ratings, reviews, and custom skills. Updating what is added is later.
