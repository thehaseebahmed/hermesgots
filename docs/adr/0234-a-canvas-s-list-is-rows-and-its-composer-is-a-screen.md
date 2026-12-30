# A canvas's list is rows, and the screen that makes one is its own address

`docs/adr/0130` gave a canvas two screens and an address each, and issue #934 made the Canvas list a
grid of picture tiles: what a reader picks from is a page, so the picture on the tile was the fact
they picked by. Both held while a device held a handful of canvases and the composer that makes one
could stand above them.

With a shelf of them, two things stopped holding. **A tile is a picture first and a name second**, so
finding a canvas by name meant scanning two screens of 4:3 pictures, and the Canvas list was the one
list in the app drawn as something other than the row every other list draws. And **the composer had
two homes**: above the tiles on a phone, in the item lane beside the list at the split widths, with an
`ask` flag travelling through the location state so the lane would draw it instead of an item — a
second arrangement of one form, and a state nothing else in the app carries.

**The list is rows, flat and in name order.** Each row is the app's one list row (`ItemRow`): the
canvas's own mark on the 40px disc with its bot's face on the corner, the name, one line saying where
it stands (the bot that holds it, a build at work, a build waiting for the reader's OK), and how long
since it moved at the row's end. The pills stay as they were — All, Building, Archived — and the name
orders what they keep: a shelf is found by name, so a pin is a mark on its row rather than a band above
the rest.

**The screen that makes a canvas is `/canvas/new`.** It is the third of the family New chat and New
session belong to (ADR 0230): the list's foot opens it, the pane rule keeps the list beside it at the
split widths, and a screen opened cold leads back to the list. `/canvas` with no canvas to open lands
on it rather than drawing a form inside the list, so the lane is never blank and the composer has one
home.

**And it is drawn the way those two are drawn.** A canvas's Edit is its chat, so the start screen
wears that chat's own composer: the bot's face over its greeting, the bot picked above the field, and
the field itself the app's chat composer — its `+` menu, its files, its model pill, its draft, its
refusal sentences. Starting a canvas and editing one are then one surface with different work to do,
and a reader moves from the first to the second without the field changing under them. The first
version of this screen used the plain composer a non-chat surface takes, under a `What should it be?`
heading and a `Make it` button; that made New the one start screen in the app whose field was not a
chat's, and it asked a reader with a heading what a greeting and a placeholder already say.

**A canvas's Edit and Export leave the options sheet for its head.** Edit is a button at the head's
end, to the left of the `…`, and Export is a row of that `…`. Neither is a setting of the canvas: one
opens a screen and one writes a file, and the head is where a reader looks for both. This reverses the
2026-12-08 amendment to ADR 0130, which put *Edit canvas* in the sheet — the sheet is the canvas's own
record, and a door to a screen drawn inside it was the one place the two were mixed.

## Considered options

- **Sections in the list** (Waiting on you, Working, then by date, as Meetings and Research draw them).
  Rejected by the user: the pills already narrow the list, and a canvas is looked for by name rather
  than by the section its state would put it in.
- **A row that draws the canvas's picture** in place of the mark. Rejected for now: `ItemRow`'s mark is
  a 40px disc, and a thumbnail is a second row shape the app does not have. A canvas's `image` is still
  chosen in the mark picker and is now drawn by nothing but that picker's own preview.
- **The composer as a sheet over the list** rather than an address. Rejected: it would be a second way
  to start a canvas, and the pane rule already keeps a list beside the screen it starts something on.
- **Export in the `…`'s marks group** beside Pin and Archive. Rejected: the marks say what the canvas
  is, and Export is an action — it stands above them, where a project's Edit stands.

## Consequences

- `scripts/test-canvas-tiles.tsx` becomes `scripts/test-canvas-rows.tsx`, `scripts/test-canvas-new.tsx`
  holds the start screen and the pane rule, and `scripts/test-canvas-list.mjs` holds the order and the
  pills as a pure rule.
- The start screen's field, its Send and its bot pill are the chat's, so `scripts/test-canvas-create.tsx`
  starts a canvas with `sendFromComposer` — the same press a chat's send is.
- `scripts/e2e/canvas.mjs` opens a canvas by its row and reaches its chat by the head's Edit.
- A device that held a link to the list's composer — there was none in the app — finds the form at
  `/canvas/new`. At the split widths `/canvas` opens the canvas last opened, else the screen that makes
  one in the item lane; on a phone the list is the screen (Chat's own rule) and its foot opens the
  form, so an empty list still says it is empty rather than hiding itself behind a form.
- A canvas's thumbnail is drawn by no list and by no page: the sheet that sets it is the only place it
  appears. That is the cost of rows — a tile was its one surface — and it is left as the picker's own
  preview until someone decides whether the record keeps the field or the canvas's face carries it.
