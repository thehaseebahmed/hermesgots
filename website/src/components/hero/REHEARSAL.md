# Rehearsal: Gots hero (GotsHero.tsx)

Redrawn on the new app, 2026-12. The film before it showed the old app and ended on an interface
drawn inside a thread, which the new app doesn't have; this one ends on a canvas, which it does.

Gold: `device-pair` for the layout (a window pinned top-left and off the bottom, a phone over its
edge), `phone-touch` for the phone. The look, the coins and the composer are the scenes' own
(`../scenes`), so the hero and the pictures under it are one set.

Beats (about 20s, then the reset):

1. The phone, on a new canvas with the keyboard up. The Bubble is tapped, records and is done; the
   ask lands in the box and is sent. The laptop's Canvas gains a tile as it is.
2. The phone locks. Pine's one question comes as a notification with a button for each choice;
   Apr 15-19 is tapped. The laptop's tile and its Canvas line go from asking back to building.
3. Home, 7:10: the phone is put down, the tile is ready, and it opens into the page: a map whose
   route draws itself, four days, the cost.
4. Reset: the laptop slides away and the phone is picked up and unlocks on a new canvas.

Compact (358 x 640): the phone alone, then a window over the top half with the phone under it. No
sidebar, three days, no cost.

Checked against the app's code and specs, not a running app:

- Choices as a notification's buttons: `plugin/push.py`, `GotsMessagingService.kt`,
  `app-next/public/push-sw.js`.
- Canvas's tiles, its box's words and a card opening into its page: `app-next/docs/specs/canvas.md`,
  `canvas-screen.tsx`, `app-next/DESIGN.md`.
- The sidebar's order and the places' live lines: `app-next/docs/specs/menu.md`.

Assumed: that a canvas's build may ask a question as a chat does, and the wording of the lines under
a tile. The trip, its prices and its times are examples. The map is ours, drawn from no one's.

Captured on the built site in Chrome, the whole loop at 1280 and 390, each in light and dark, and
the reduced-motion frame at 390 and 820. The first frame is rendered at build time, so at full
width the hero is drawn before its script arrives; a narrower screen waits for the script to fit it.

The gate (`film.mjs --gate`) does **not** pass, and its motion sampling was inconclusive on this
machine (gaps up to 1.6s), so its `jump` lines can't be told from missed frames. What stands:

- `kit override`: Astro bundles the kit's CSS into `/_astro/*.css`, so its own rules read as ours.
- `touching`: Canvas's tiles, still there under the page that opened over them.
- `clipped glyph`: the map, drawn larger than each slot shows of it.
- `narrower than tall` at 390: a window cropped for a phone.
- The keyboard's jump at the reset: it is put back under the lock screen, which is opaque.

Not checked: Safari and Firefox, a real phone, a second reader.
