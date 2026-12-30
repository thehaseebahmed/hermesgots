# The Gallery is a kind in the Marketplace

**Amends [ADR 0180](0180-the-gallery-installs-what-its-index-pins.md) and
[ADR 0318](0318-the-marketplace-is-read-and-added-from-on-the-host.md)** (2026-12-24).

**Amended by [ADR 0335](0335-gallery-canvases-are-shelved-by-category-with-screenshots.md)** (2026-12-25):
Canvases has a shelf for each of the store's categories in place of one Gallery shelf, and a
canvas's page shows its screenshots.

Canvas had a Gallery of its own: a button beside its title that opened a sheet of the store's
canvases, each with an Install, and a row that imported a canvas file. The Marketplace already did
the same job for skills, MCP servers and plugins, with search, a page for each listing, Lineup's
"which bots", and what each bot has under Installed. Two places that each offered "a thing someone
else made, added to your bot" were one too many.

**Canvases are a fourth kind in the Marketplace.** The plugin's `market.py` lists the Gallery's
index as `canvas:<slug>` listings, under a Canvases pill and as a shelf on All, searches them, gives
each a page, and installs one as an add like any other: a job on the host that ends `added` or
`failed` with the Gallery's own reason. The install itself is unchanged: `gallery.install`, from the
bytes the index pins, as a foreign canvas that runs locked down until it is trusted. The add carries
the app's name for the bot (`profile_id`), which a canvas keeps as the Gallery's install did.

Import a canvas file moved with it: it stands under the Canvases pill as Add your own server stands
under MCP servers, and in Lineup it asks which bots first.

Canvas keeps what is about a canvas already made: the band that offers a newer Gallery version,
export, and Delete.

## What a canvas is not, in the Marketplace

- **It has no switch.** A canvas is not on or off for its bot.
- **It is not removed there.** Deleting a canvas ends its chat and its Hermes session as well, which
  is Canvas's own Delete. The host refuses a switch or a removal for a canvas, and the listing's page
  draws neither.
- **A canvas that needs a newer plugin isn't listed**, as the Gallery's sheet left it out, since
  adding it could only be refused.

Installed lists each canvas a bot has from this host's store, one row each, so two installs of one
listing are two rows. A canvas from another store (`GOTS_GALLERY_ROOT` changed since) isn't listed.

## Considered and rejected

- **Reading the Gallery from the app, beside the Marketplace's host routes.** It needed no plugin
  change, but search, shelves, pages and Installed would each have had a second path for one kind.
- **Keeping a Gallery button on Canvas that opens the Marketplace.** Haseeb asked for the Gallery to
  leave Canvas.

## Consequences

- A host on plugin 0.171.0 or newer advertises `market_canvases`. An older one shows no Canvases
  pill, and with Canvas's Gallery gone it offers no way to install a Gallery canvas from the app.
- An imported or installed canvas no longer opens straight after it lands; it is in Canvas's list.
