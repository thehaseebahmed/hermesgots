# The marketplace is read and added from on the host

**Amended by [ADR 0329](0329-the-gallery-is-a-kind-in-the-marketplace.md)**: the Gallery's canvases
are a fourth kind, `canvas:<slug>`, with Import a canvas file beside them.

Add a server vanished from the app when Hermes dropped its own MCP catalogue (`hermes_cli.mcp_catalog`),
and there had never been a way to add a skill or a Hermes plugin. All three now come from one place,
the **Marketplace**, an eleventh place in the menu.

**The plugin reads every source and does every add.** The app asks `/market` and draws the answer. An
add runs on the host in a thread of its own, so it finishes with the app closed, and what it stopped
on waits there. The device never calls a stranger's server, not even for a picture.

**The sources**, none of them ours but the shelf names:

- Skills: Hermes's skills index and skills.sh, installed from GitHub by Hermes's own installer.
- MCP servers: the official MCP Registry, and the Hermes plugins that carry a server.
- Plugins: Hermes's plugin catalogue, installed by Hermes at the commit it pins.
- Shelves named by use ("Start here") come from no source, so Gots keeps a short list
  (`plugin/market_kept.py`): ids and one-line descriptions, never the listing itself.

**Hermes's verdict stands.** Every skill and plugin passes Hermes's scan. A warning can be passed only
after the reader has been shown what it found, which the plugin enforces: *anyway* counts only where
that bot's last try at that listing stopped on a scan. A dangerous verdict is never passed.

**A skill is asked for from one Hermes adapter by name**, its own for an official one and GitHub's for the
rest. Left to try them all, Hermes answers `mattpocock/skills/grill-me` with its own `grill-me`, so a
reader would read, and get, a skill other than the one listed.

**Hermes retired skills.sh**, refusing to search it by name. We read it all the same because it is
where skills are found, and the retirement was of the registry as an installer, not of GitHub: what
gets installed is the repository, through the same quarantine and scan as any other. If skills.sh
stops answering, its shelf and its search results go and nothing else does.

**A server signs in through the app's own address**, `/mcp/callback/<server>`. The flow's `state` is
kept on the device that started it, and an address with a state this device never made is turned away.
On Android the browser hands the address to the app as `gots://mcp`. The Mac app can't be handed one,
so it says to sign in from the web or a phone. *Amended by ADR 0324:* the Mac app takes `gots://mcp`
as well, and signs in where it is.

**Lineup has no bot picker.** Its Marketplace is every bot's: what any of them has is shown once, with
the bots that have it, and every add asks which bots it is for. Each bot's add is its own job on its own
host, so one that fails or stops on a question holds up none of the others.

**A logo can be borrowed.** A server with no icon of its own wears the logo of the product its name says
it works with, because a wall of made-up glyphs can't be scanned. A registry name proves nothing about
who made a server, so a row with a borrowed logo names its publisher, and only the listings Gots keeps
wear a brand's mark without that.

**Considered and not done:** a catalogue of Gots's own (someone has to keep it honest, and it would be
stale the day it shipped); skills of the reader's own (asked for later); ratings, which no source has.
