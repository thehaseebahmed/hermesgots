# A heavy collection is read as it is looked at

(2026-12-24)

A canvas's page opens on a copy of all its data: every collection swept, 500 documents a page,
before any read answers. That suits tasks and logs. A photo journal holds one photo a document,
about 170 KB each, so 300 photos were one answer of about 50 MB on every open, inside a read that
times out after 15 seconds. Then the copy stayed partial and the photos never drew.

**A collection past 4 MB whose documents average over 32 KB isn't swept.** The host's catalogue says
what each collection weighs, and the app leaves a heavy one there: `get` asks for the one document,
`page` for the host's page. Both limits have to be passed, so thousands of small documents are still
read ahead, and a page reading them one at a time still costs no requests.

- **A page of the data route weighs at most 4 MB**, whatever its row limit, and always carries at
  least one document. `next` names the rest as it always has, so an older app reads the shorter pages
  without knowing.
- **`list` still answers a heavy collection whole**, for canvases already written that way. It is
  read once, a page at a time, and the copy holds it from then on.
- **The copy still counts as whole** without a heavy collection. Its reads are the host's own, so a
  document one doesn't find is gone, not unread.
- **A host that doesn't weigh its collections is swept as before.** The weights and the
  one-document read ship in the same plugin version (0.176.0), so the weight's presence is the
  feature check.

The other way was to keep the photos on the device. It would cost each device up to 64 MB a canvas
and still download everything the first time.
