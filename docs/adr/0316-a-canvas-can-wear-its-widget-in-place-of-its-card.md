# A canvas can wear its widget in place of its card

**Supersedes the board of ADR 0312's "board and widget preview"** for where a widget shows inside
the app. Canvas used to open on a board of widgets from every bot, kept on the device, above a
separate list of canvas cards. A widget was shown twice (its tile on the board, its canvas's card
below), and the board had its own arranging mode, its own order and its own New widget sheet.

Canvas now has one list. Each canvas wears its card unless the reader chooses its widget, from the
canvas's … menu (**Show as widget** / **Show as card**) or the widget sheet's **Show as face**.
The list is a grid of square cells about the 170 px a widget step is drawn at (2 across on a
phone, 4 on a tablet, 6 on a desktop); a card takes 4×2 and a face its widget's size, and the grid
packs densely so small faces fill the gaps cards leave. Tapping a face opens the canvas, as a card
does. A canvas asked for with the start box's Widget is marked to wear its widget once it lands.

The choice is kept on this device under the old board's storage key, so the widgets a device had on
its board become the canvases that wear their widget, at the same size. New widget, whose only
door was the board, goes with it; a widget for an existing canvas is asked for in its widget sheet,
and a new one from the start box.

The grid is the board. Holding any tile starts arranging it: tiles wiggle, a drag moves the one
held, a face's corner handle drags it bigger or smaller among its widget's sizes, and a press outside the tiles ends it.
The order is kept on this device (`canvas-order`, `bot/id` keys); a canvas not placed yet stands
first so a new one is seen, and pinning puts a canvas first in the order rather than keeping a
separate pinned group the reader could not drag past. A card stays 4×2; it is made small by
showing it as its widget.

One bot's Canvas shows only its own canvases' faces. Every bot's widgets side by side is Lineup's
Canvas, where each card and face carries its bot's coin. Before, a single bot's board also drew
other bots' widgets; that cross-bot view now lives only in Lineup.

The home carries no second heading and no filters: the title, its lead line and Gallery stand in
one row over the grid, and archived canvases stand faded at the end of it.

Amended 2026-12-25: the choice and the order now sync with the appearance document (ADR 0339).
