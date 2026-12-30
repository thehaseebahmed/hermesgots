# The Gallery installs what its index pins

**Amended by [ADR 0329](0329-the-gallery-is-a-kind-in-the-marketplace.md)**: the Gallery is listed and
installed from the Marketplace's Canvases, not from a sheet on Canvas.

**Amended by [ADR 0335](0335-gallery-canvases-are-shelved-by-category-with-screenshots.md)** (2026-12-25):
the index also names its categories' order and pins each canvas's phone screenshots by their own
SHA-256, which the host fetches at the same commit.

**Amended by [ADR 0355](0355-a-gallery-canvas-may-carry-recordings.md)** (2026-12-30): a package may
carry recordings, which are sound and nothing else. It still carries no data.

The Gallery is the store's canvases, offered in the app and installed on a bot. The store is a
public repository, `thehaseebahmed/gots-canvas-gallery`, whose merges are its owner's alone and
whose CI writes `index.json` at its root: one entry a canvas, naming the package's path
(`canvases/<slug>/package.gots-canvas.json`), its version, size, SHA-256, the oldest plugin it needs,
and the commit those bytes were checked at.

The host reads the index, not the app, from one address: the repository's raw root, which
`GOTS_GALLERY_ROOT` in the profile's `.env` replaces for a test or a fork. It keeps the index an
hour for the list, and an install reads it afresh. An install fetches the package at the commit the index pins, refuses bytes whose size or hash
disagree, and hands the rest to the import a file takes (ADR 0179), so a Gallery canvas is a foreign
canvas under the tighter sandbox (ADR 0178) and the index can never vouch for a page its hash didn't.

A store canvas carries no data and declares no tool at all: it is read by people with none of its
author's servers, and a canvas a stranger wrote gets no reach beyond the page's own sandbox until its
reader chooses it (an imported file's tools are the reader's own choice, a store's are not). A
starting dataset is the page's to draw rather than the package's to carry. The host refuses either,
whatever the store's own CI let through.

## Consequences

- Installing reaches GitHub from the host, never from the device, so a phone fetches nothing new.
- A store canvas updates through ADR 0181: its record says where it came from.
- An entry needing a newer plugin is listed with the version it needs, and the host refuses its install on the same comparison.
