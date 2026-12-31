# Canvas, the pages a bot makes, each wearing its card or its widget

Ask for a page and your bot builds it, checks it and keeps it current. Any canvas can have a widget,
and a canvas with one can show it in Canvas's list in place of its card, at the widget's own size,
if you choose. Canvas opens on every canvas in one grid, with a start box at the bottom offering
Page and Widget. A canvas opens full size, with its changes beside it on a wide screen and over it
on a phone. The same widgets sit on the Android home screen.

- **Screen:** `CanvasScreen` in `src/components/canvas-screen.tsx`
- **Stories:** `Redesign/Screens/Canvas` in `src/components/redesign-screen-canvas.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.


Below 768px the Canvas home rests its box as one roomy row: +, the field and Send, with Page or Widget left to the full box. The field opens Canvas's start page at `canvas/new`: Back over the bot's coin and greeting, with the full box (Page or Widget, staged files) at its foot; + opens it with its + menu open, and Send (muted until there are words) sends nothing until pressed there. The canvas a start makes opens in the start page's place, the coin flying to the bot's coin with the canvas mark at its corner in the header.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the device it was drawn on (no device means a phone). The note
under it is what the moment shows. `scripts/test-redesign-screens.tsx` reads this list, so a story
named, tagged or started unlike its line here fails the tests.

### On a phone

- **Canvas** · `home` · New in the app · phone
  Every canvas in one grid: most as their card, the ones you chose as their live widget, with the bottom box offering Page and Widget and a + sheet of ideas and files.
- **No canvases yet** · `empty` · New in the app · phone
  The home keeps its title, with one line in place of the grid, and the start box at the foot.
- **A canvas** · `page` · Works today · phone
  The page the bot wrote, full screen. Change it or open its widget.
- **Standalone** · `standalone` · Works today · phone
  Opened from its home-screen shortcut, the page is the whole screen: no head, no list, edge to edge.
- **Its widget** · `widget` · Works today · phone
  The widget one cell in on a 6×6 home screen grid drawn in lines: drag a corner bracket and it lands on 2×2, 4×2 or 4×4. Refresh as a stepper under it, then its actions as list rows.
- **On the home screen** · `homescreen` · Works today · phone
  The same widgets on Android. Tap one to open the canvas.

### Make and change

- **The plan waits** · `plan` · Works today · phone
  Approve or Stop. Typing changes the plan.
- **Point at a part** · `point` · Works today · phone
  Tap a part of the page, then say what to change.
- **Options** · `options` · Works today · phone
  The … menu: widget, show as widget or card, pin, Places, settings, home screen, archive, delete.
- **Settings** · `settings` · Works today · phone
  Its name in a box at the top, then its mark, wiki backup, the tools it may use and export.

### Widgets

- **A canvas without a widget** · `makewidget` · Works today · phone
  Its … menu offers Add widget, which starts the ask in its box for you to finish; the header has no Widget button until there is one.
- **Every canvas as its card** · `cards` · New in the app · phone
  Nothing chosen yet: every canvas wears its card, a widget or not.
- **Arrange the board** · `arrange` · New in the app · phone
  Hold a tile: on a phone it alone wiggles, wider every tile does; a drag moves the one held, a corner bracket makes it bigger or smaller, a tap outside ends it.
- **Choose a widget** · `picker` · Works today · phone
  Android’s picker when you add a Gots Canvas widget.

### On a desktop

- **Canvas** · `home` · New in the app · desktop
  Six cells across: cards take 4×2, faces their widget's size, small faces packed into the gaps. The start box sits at the foot with Page and Widget, and the + sheet holds ideas and files.
- **Change it** · `changes` · Works today · desktop
  Page beside its changes: the box, the build, versions to go back to.
- **Reading the canvases** · `loading` · Works today · desktop
  Canvas waits on its host read when there are no saved faces: skeleton cards then the content fades in.
- **Saved faces while reading** · `cachedloading` · Works today · desktop
  The canvases shown as their widget stay visible with saved data while the host list loads; creation waits.
- **Saved faces while away** · `cachedaway` · Works today · desktop
  The saved faces stay visible with a host-away message, without a creation box.

### On a tablet

- **While it builds** · `building` · Works today · tablet
  Plan, build, check on phone and tablet, then one new version.
- **Its widget** · `widget` · Works today · tablet
  The same sheet beside the canvas.

### Shared canvases and every bot

- **From the Gallery** · `foreign` · Works today · desktop
  Locked down until you trust it. A newer Gallery version shows with Update; one that needs a newer
  plugin says which.
- **Every bot’s canvases** · `everyone` · New in the app · desktop
  Picked in the Roster. Coins show whose canvas it is, on cards and widgets alike.

### In Places

- **In Places** · `places` · New in the app · desktop
  Added from its … menu, a canvas stands among the sidebar's places and the phone's dock under its title and mark, and opens from there.

## Rules

The board's own measures and rules for this screen, as the canvas wrote them.

### Sizes

- Widget tiles: 170 px a step, so 2×2 is 170 × 170, 4×2 is 356 × 170 and 4×4 is 356 × 356.
- The widget sheet's grid: 6 × 6 cells of 77 px with 16 px gaps, so two cells are one 170 px step,
  558 px in all, scaled to fit the sheet and never past 350 px: a 2×2 draws at 107 px and a 4×4 at
  223 px.
- One grid of square cells, about the 170 px a widget step is drawn at: 2 across on a phone, 4 on a
  tablet, 6 on a desktop, each cell as tall as it is wide. The phone's layout counts its columns by
  the grid's width, so a 768 px tablet held upright draws 4 across rather than twice-size cells.
- A card takes 4×2 cells, or 2×2 made small: its picture keeps the room and the line under the
  title is left to the bigger card. A face takes its widget's size: 2×2, 4×2 or 4×4.
- The grid packs densely, so a 2×2 face fills a gap a card leaves.
- Changes beside a page: 380 px. On a phone they cover the page.

### Where Canvas lives

- Stays one of the places, after Threads. Its icon is three shapes (`Shapes`), anything it can
  make: not the frame a page or a widget wears, nor a grid like More's.
- Opens on the canvases: the title and its lead line, then the grid. No second heading and no
  filters; archived canvases stand faded at the end of the grid.
- The Gallery's canvases, and importing a canvas file, are in the Marketplace under Canvases
  (ADR 0329). Canvas keeps a Gallery canvas's newer version, export and Delete.
- A canvas opens full size. Changes sit beside it, or full screen on a phone.
- Opened from its home-screen shortcut, a canvas stands on its own: no head, no list lane, no
  Places dock, edge to edge, and a back press arms the exit rather than stepping into the app.
- Its header on a phone is the floating pieces a thread and a room have, 48px each: back, the bot's
  coin with the canvas mark at its corner and the title in a pill, History, and the … menu, which
  holds Widget. Wider, it is a page's row: back, the bot's coin with the canvas mark at its corner
  and the title, Widget, History and the … menu, with words on a desktop alone; the menu leaves
  Widget to that button. The coin opens the bot's profile with the face morph. On a phone the
  pill's title side fills the pill's height and rounded right end and opens the bot's profile too,
  so its press lights the whole title side out to the border.
- Under the title it says only when it was last updated, its page or its data, whichever is newer,
  and nothing before its first version.
  A build under way is the edit button's to show on a phone and History's on a wider screen; the
  version is History's.
- Pinning a canvas puts it first in your order; it can be dragged elsewhere after.
- **Add to sidebar** is a different thing from **Pin to the top**: it puts the canvas in the bot's Places, the
  sidebar's and the phone dock's shortcuts, at their foot (the end of More once More is drawn), and
  moves no pinned place. It is drawn as the places are, its own mark at their icon's size
  and ink with no plate of its own, and named by its title; it can be moved, pinned and unpinned in Edit places like any place, and **Remove
  from sidebar** takes it out. The words say sidebar on every screen, the
  phone's dock included. In Lineup it goes in Lineup's Places.
  The arrangement syncs with the rest of Places, up to 12 canvases: a 13th is refused with a note,
  never swapped for one already in. A canvas this device saw and a later read no longer has, or one
  whose bot is gone, leaves Places; one added on another device and not read here yet stays, drawn
  with the Canvas icon and named Canvas. Its open page stays a nested screen: no dock under it on a phone.

### The widget sheet

- The widget stands on a home screen's grid, drawn as hairlines down the middle of the gaps between
  cells, drawn at its size. The grid is 6×6 with the widget one cell in from the top left, so even
  at 4×4 a free cell stands round it on every side. It is scaled to fit 350 px, what a phone's
  sheet gives it, and no wider screen draws it bigger; the sheet's card there is 390 px, a phone's
  width, so the grid fills it from side to side.
- Its handles are the brackets Canvas's tiles and Mac dictation's overlay wear, one round each
  corner. Dragging any of them grows or shrinks the widget itself under the finger, from its top
  left, drawn for the nearest of 2×2, 4×2 and 4×4 with a tick as it crosses into another, and it
  lands on that size when let go. There is no tall 2×4. A tap on a cell sizes it to the smallest
  size that reaches it, and the first bracket, 44 px whatever the grid's scale, takes the arrow keys.
- No size label: the grid says it. A size the widget isn't made for is drawn faded inside a dashed
  frame, with Not made yet over the grid and a line saying to ask for it in Change it.
- Light or dark is one icon button over the grid. Under a divider, Refresh is a stepped slider from
  15 min at one end to By hand at the other, the pace named in the accent colour. Under another, the
  actions as Material 3 list rows with icons: Add to home screen (Android only), Refresh now and
  Remove widget, the last in the destructive colour. No buttons pinned at the foot.

### A canvas's face

- A canvas wears its card unless you choose its widget: **Show as widget** in its … menu.
  **Show as card** puts the card back.
- The face is the widget at the size the widget sheet picked, among the sizes the widget allows.
- Tapping a face opens the canvas, as the card does. A plan waiting rings it, a build shows a
  spinner in its corner; archived ones fade, as cards do. A pinned face shows its pin only by
  standing first, since the widget's own head holds that corner.
- A canvas asked for with the start box's Widget shows as its widget once the widget lands.
- Losing its widget puts the card back. There is no separate board: the grid is the board.

### Arranging

- Hold any tile for about half a second to start arranging; the press that starts it opens
  nothing. On a phone only the tile held is arranged, one at a time: it alone wiggles and shows its
  brackets, and the rest of the list still scrolls. Wider, every tile wiggles. A tap on a tile being
  arranged opens nothing; a tap anywhere else ends it, and a tap on another tile opens nothing
  either. A scroll doesn't end it. There is no Done button.
- Drag the held tile over another to move it there; the grid packs around it.
- A tile that can change size is resized as Mac dictation's overlay is: a rounded bracket round
  each of its four corners, following the tile's own curve a few pixels out; no icon and no border.
  One tile shows its brackets at a time, so two tiles' corners never meet in a gap: on a phone the
  one held, wider the last one pressed. A face sizes among the sizes its widget allows, a card
  between 2×2 and 4×2.
- Dragging any bracket grows or shrinks the tile itself under the finger, away from the opposite
  corner, with the held bracket in the accent colour and a haptic tick each time it crosses into
  another size; letting go lands it on the nearest size. A tap on a bracket steps to the next size,
  and the first one takes the arrow keys.
- The layout follows the reader to every device (ADR 0339): which canvases show as their widget, at
  which size, the order and the small cards. A canvas not placed yet stands first, so a new one is
  seen; pinning a canvas puts it first in your order.

### Drawing tiles

- A face opens on what it last drew in this session, never a spinner, and a new drawing (fresher
  data, another size, the other mode) is made behind it and swapped in once drawn. A read that
  brings back the same version and data draws nothing again.

### What widgets do today

- One widget per canvas, written by the bot.
- Every widget is drawn from its own HTML by the device that shows it: in the list, in the preview and
  on the Android home screen, with the app closed (ADR 0317). One that can't be drawn keeps its last
  picture on the home screen, and says it couldn't be drawn in the app.
- Refresh every 15 minutes to a day, or by hand. With the host away the kept data is drawn and marked
  as saved; data too large to send whole is marked partial. Android decides when background work runs.
- Resizing one on the home screen shows Gots' mark until it is drawn again at the new size.
- Read-only data and allowed tools only. Tap opens the canvas.
- Android home screen only.

### Making and changing

- Each ask is one build: plan, build, check, publish.
- The plan is the bot’s own words, a sentence or two, and it can wait for your OK.
- Checked on phone and tablet sizes, light and dark.
- The start box makes the canvas directly, on an empty home too: there is no New canvas sheet.
- The start box takes files: a picked or pasted file uploads under the canvas's own chat before the canvas is created, under the ten-file and 9 MB caps, and the first turn's body names each file with its host path.
- Every change is a version. Going back makes a new one.

### Motion

- Opening a card is a forward page change: the detail slides in from the right while the home fades, and Back slides it out to the right.
- Back from a canvas uses the backward slide.
- Canvas while its host read is pending draws skeleton cards, and a canvas waiting on its page draws skeleton rows; the content fades in when it lands. Under reduced motion the rows do not pulse and the content appears without a fade.

### What this needs, honestly

- Works today: making, its files on a new canvas, changing, the plan and its OK, pointing, versions, widgets and their
  pictures, the libraries a page can ask for, tools a page may use, export,
  wiki backup, pin and archive.
- New in the app: faces in the list, the grid, the new page chrome and every bot’s canvases in
  one list.
- App-only for now: which canvases show as their widget is kept on this device, so another phone
  or computer chooses its own.
- Not in the app yet: a canvas needs its host, since the app keeps no copy to use
  offline. Every bot's canvases in one list is drawn here but has no way in
  yet, since the app's Roster doesn't open it.
- Needs plugin work: more than one widget per canvas, and widgets you can tap into, like a tick
  or a toggle.
- Future: alerts when a widget’s value crosses a line.

### Open choices, and what the app does until you pick

- Face choice for all your devices, or one per device? One per device for now.
- One bot's Canvas shows only its own canvases' faces; every bot's widgets together are Lineup's
  Canvas.
- More than one widget per canvas? One, as the host keeps today.
