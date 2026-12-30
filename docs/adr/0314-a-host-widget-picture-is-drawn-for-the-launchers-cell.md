# A host widget picture is drawn for the launcher's cell, in the reader's palette

**Superseded by [ADR 0317](0317-widgets-are-drawn-on-the-phone-alone.md)**: the host draws no pictures. The launcher's cell, the app's palette,
Figtree and a picture per cell carried over to the phone's own drawing.

**Extends ADR 0312**: an HTML-only widget still reaches the Android home screen as a picture the
host draws, because the launcher can't run its HTML in the background. That picture used to be the
size class's fixed box (356×356 for 4×4) at 2×, in the harness's own Catppuccin palette and the
host's system font. Android then cropped it to the launcher's real cell and stretched it to the
phone's density, so the home screen showed a blurry middle slice in other colours and letters than
the app's preview.

The phone now names the cell it has. `GET canvases/{id}/widget/render` takes optional `width` and
`height` in dp (80–800), `scale` (the phone's density, 1–4 in quarter steps, kept under a 1440px
edge) and `tokens` (the app's theme tokens for that mode, a JSON object of known token names to plain
CSS values; anything that could close a declaration is refused). The host draws exactly that
viewport, at that scale, with those tokens over its own. Each fit is its own cache row and file
(`size~WxH@scale-palette`), so two widgets of one canvas at two sizes don't evict each other. Without
a cell the render is what it always was, so an older app and an older plugin each keep working: the
phone shows an older plugin's square picture letterboxed rather than cropped.

The app mirrors its palette for both modes to Android (`syncTheme`) behind the first paint and on
every theme change; a change redraws the pinned widgets. A widget's frame carries Figtree, the face
the canvas design names, as a data URL in both the app's preview and the host's harness, so the
letters no longer depend on what a device calls `system-ui`. A page that sets its own face keeps it.

On Android 12 and later a widget keeps one picture per cell the launcher may show (portrait and
landscape on a phone, at most two, since RemoteViews hold every picture in memory together) and hands
them over as sized RemoteViews, so a turn or a resize switches picture at once and offline rather than
waiting for a fetch. The layout renderer on the phone draws at the same cells and density. The picker the launcher opens
to choose a canvas is drawn in the app's own page and card colours.
