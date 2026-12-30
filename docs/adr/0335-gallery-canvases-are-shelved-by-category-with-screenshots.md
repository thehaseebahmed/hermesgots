# Gallery canvases are shelved by category and show screenshots

**Amends [ADR 0180](0180-the-gallery-installs-what-its-index-pins.md) and
[ADR 0329](0329-the-gallery-is-a-kind-in-the-marketplace.md)** (2026-12-25).

The Marketplace's Canvases pill had one shelf, Gallery, and a canvas's page had only its mark and its
words. A reader choosing a canvas could not see what it looks like before adding it, and every
store entry already carried a category nobody shelved by. Six of the store's ten canvases sat in
Personal.

**The store's index names its categories in order, and the host shelves by them.** `index.json`
gains `categories`, the list the store's own check accepts (Journal, Health, Food, Travel, Reading,
Learning, Play, Work, Money, Tools). `market.py` makes one shelf a category that has a canvas, in that
order, then any category the store didn't name, by name, then the canvases with none under
"More canvases". The store can add or reorder categories without a plugin release.

**A canvas carries phone screenshots, pinned like its package.** A store entry may name up to four,
each a light WebP with an optional dark one beside it (`canvases/<slug>/screens/<n>-<theme>.webp`).
The index pins each by its path, its size and its SHA-256 at the commit it pins the package at. The
host lists only how many a canvas has; `GET market/screen?id=&n=&theme=` fetches one at that commit,
refuses bytes that don't match or aren't a WebP, and keeps a few dozen in memory by their hash. A dark
one the canvas lacks is its light one. The app asks in its own light or dark, and the listing's page
draws them in one line that scrolls sideways, between who has it and what it does.

The package's own `canvas.image` stays what it was: the picture of one installed canvas, which no
store canvas uses. A screenshot is not part of the package, so changing one needs no version bump.

## Considered and rejected

- **Screenshots inline in the index.** Ten canvases at three pairs each would make the index a few
  MB, read every hour by every host to list shelves that show none of them.
- **The app fetching screenshots from the store itself.** It would be the one listing picture a
  phone fetched from a stranger's server, and it would trust bytes nothing had checked.
- **A cover on each row.** Rows stay two lines with the canvas's own mark, as every other kind's do.
