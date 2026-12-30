# A canvas travels as one file

**Amended by [ADR 0355](0355-a-gallery-canvas-may-carry-recordings.md)** (2026-12-30): a package may
also name `recordings`, the sound it ships with. An export never writes that key.

A user wants to hand a canvas to another bot or another person, and the Gallery will install canvases
someone else wrote. Both are the same act — a page arriving from outside this bot — so they share one
format rather than growing two: `<slug>.gots-canvas.json`, format 1, kind `gots-canvas`.

A package is what a canvas *is* to whoever receives it: the page its record points at, the tools that
version declares, the folder's memory and tests, the title, mark and image, and its documents only
when the user switches them on. It is not what the canvas is *here*: no versions (history is this
host's, and a past page may hold what the user since removed), no grants (consent is given by a
reader on a host, never carried), no chat, build sessions or draft, no placement, nothing naming the
bot or its host. `requires` says the oldest plugin that reads the format, so a host from before can
refuse it in words rather than half-read it.

An import is checked whole before anything is written — the page through the same `scan` a bot's
write passes, the tools through the same rules a declaration does — and then made as an ordinary
canvas with builds on, a fresh chat and version 1, marked foreign (ADR 0178). No run is queued: an
import asks the bot for nothing. A cap broken while writing (the data's, the folder's) takes the
whole canvas and its chat back, so a refused import leaves no trace.

Hermes refuses a request body over 10 MB, so an import is capped at an attachment's 9 MB and 20,000
documents, and an export that would pass either is refused at the export — weighed from the stored
sizes before a document is read — rather than written into a file no host takes. The file is compact
JSON with the stored documents spliced in, so the size the Export sheet shows, the bytes the export
ships and the bytes an import is held to are one number. The app saves those bytes as they came, and
names the file from the canvas's title, since the host's CORS exposes no header to name it with.

## Consequences

- The Gallery installs the same package the export writes, adding `source` for where it came from.
- Data is off by default, so a file shared casually carries the page and not what someone typed in it.
- A declared tool whose server this host lacks is named after the import; every tool asks again.
