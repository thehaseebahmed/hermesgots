# A versioned widget layout draws on the device

**Superseded by [ADR 0317](0317-widgets-are-drawn-on-the-phone-alone.md)**: the layout grammar and the host's pictures are gone; a widget is
drawn from its own HTML on the device.

**Superseded on the board point by [ADR 0316](0316-a-canvas-can-wear-its-widget-in-place-of-its-card.md)**:
there is no board of widgets any more; a canvas wears its widget in Canvas's grid in place of its
card, drawn the same way.

**Extends ADR 0267**: Hermes model authoring and browser checking still belong to the bot, but
rasterization need not. Android launchers cannot carry a WebView, and a detached background WebView
is not reliable. Keep the existing browser renderer for arbitrary legacy widgets rather than
silently dropping their background refresh capability.

The `canvas_widget_local` capability is independent of `canvas_widgets` (gateway rasterization).
`GET /canvases/{id}/widget/source` returns one version-consistent, authenticated, bounded snapshot.
For layout v1 it carries only the document collections and fields the layout names. A truncated
snapshot is marked partial; aggregates are unavailable rather than misrepresented as zero. The
widget layout is optional metadata in the same version as its HTML, and follows export, restore,
Gallery imports and builds. Replacing widget HTML without providing its layout drops the old layout.

The board and widget preview draw the layout in SVG and can draw compatible HTML inside an opaque
read-only Canvas frame. The latter refuses writes, link opens and new tool permissions, and falls
back to the legacy host picture for arbitrary tools or unsupported HTML. Source and last-good
pictures are held in the existing bounded device caches, separated by credential fingerprint.
Data/version/settings clocks, periodic refresh, explicit refresh, and reconnection reread the source.

Android's connected WorkManager job fetches the same source, renders the declarative layout to a
bitmap using `android.graphics.Canvas`, and gives it to the existing `RemoteViews`. It retains a
bounded credential-bound app-private snapshot, enabling a separate lightweight offline-only redraw
at the same user-selected frequency and on resize/theme changes. It never uses a background WebView;
legacy widgets still fetch their gateway PNG. Authentication denial and deletion remove the stored
snapshot and bitmap. Background scheduling remains best-effort under Android battery policy.

The grammar is deliberately finite (metrics, text, lists, progress, charts, scalar bindings, count,
sum, average, latest, equality and local-today). It can be expanded by format version, not arbitrary
native code. Local widgets do not fabricate new host data offline; the saved snapshot is labelled.
Widgets with host reads or MCP needs can remain HTML-only. Upgrading an existing widget is an
explicit bot build request; nobody rewrites it or removes the old HTML unasked.
