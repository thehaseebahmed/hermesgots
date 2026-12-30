# Canvas's layout follows the reader to every device

(2026-12-25)

Canvas's grid was arranged per device: which canvases wear their widget, at which size, and the
order were kept in the device's own storage (ADR 0316). A reader who arranged the grid on a phone
found the tablet in its old order, and every new device started from nothing.

**The layout is three records of the appearance document**, beside the theme: `canvasBoard` (which
canvases show as their widget, and at which size), `canvasOrder` (`bot/id` keys) and
`canvasSmallCards` (the cards made 2×2). Each is last write wins on its own clock, so arranging on one
device and resizing on another both land. Bot ids are the synced bots' own, so a key means the same
canvas everywhere.

- **Only the reader's choice is synced.** A tile also caches what it last read of its canvas (title,
  sizes, version, refresh) so another bot's tile draws while its list isn't read; that stays on the
  device, and refreshing it moves no clock. A tile taken off because its widget is gone is a change,
  and is synced.
- **A layout kept before this had no clock**, so it is offered at the oldest clock: an empty account
  takes it, and any layout already synced wins over it.
- **It goes 1.5 s after the reader stops arranging**, through the same small pass the Places
  arrangement takes every 30 s while the app is open, so a drag that moves a tile many times a
  second writes once and an open device picks it up without a reload.

A card can also be made 2×2 now, from the brackets at its corners, as a face can. The other way was one
record for the whole grid; resizing on one device would then undo an order changed on another.
