# Widgets are drawn on the phone alone

**Supersedes ADR 0312** (the layout grammar), **ADR 0314** (the host's picture) **and the switch of
ADR 0315**, whose way of drawing with the app closed stands. **Narrows ADR 0267**: the host's own
Chromium draws a canvas's checks and nothing else.

The trial of ADR 0315 held: a widget drawn from its own HTML on the phone looks like the app's
preview, because it is the same code. So that is the one way a widget is drawn, in the app and on the
Android home screen, and what the switch chose between is gone:

- The host's renderer: `canvas_widgets.py`, the `widget/render` and `widget/refresh` routes, the
  `canvas_widgets` feature, the cached pictures (`canvas_widget_renders`, dropped by schema 102) and
  the loopback bridge that answered them.
- The version 1 layout: its grammar, its tool argument, and its web and Android renderers. A `layout`
  an older version or an imported file still carries is ignored, and its HTML is drawn.
- **Draw on this device** and its refresh log. What came of a refresh is in Android's log, under
  `GotsWidget`.

`canvas_widget_local` is the feature that offers widgets, so a host needs no Chromium for them.
`widget/source` always carries whole documents. An app and a plugin from either side of this change
meet as follows: this app asks an older plugin for `?data=whole`, and counts documents a layout cut as
partial; an older app with the switch off asks this plugin for a picture, is refused, and draws again
once it is updated.

**A nudge no longer waits for a picture.** The host used to push a phone's widget only where it held a
picture of it to mark stale, so a widget the phone drew itself heard of a change at its next clock
refresh. Any change to a canvas with a widget now nudges, a widget taken away included.

**A resize shows the mark.** Android stretches or letterboxes the last picture into a widget's new
cell until a new one lands, which looks broken. When a widget's cell changes to one it has no picture
for, it shows Gots' mark on the widget's card at once, and the phone draws the new shape as soon as
the launcher stops reporting sizes for 400 ms. A cell it already has a picture for (a turn of the
phone) shows that picture. Where nothing can be drawn, the picture it had comes back rather than
leaving the mark up; so it does when a drawing fails. The mark is sent as an update of its own, not as
one of the pictures Android picks by size, because a launcher that misreports its sizes would then
show it for good.
