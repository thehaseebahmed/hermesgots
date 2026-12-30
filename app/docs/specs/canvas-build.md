# Canvas build and edit, as a storyboard

Read in order: a first build from the ask to version 1, then a change to a canvas that has a page,
then History. Haseeb agreed it, and the live Canvas place (`screens/canvas-place.tsx`,
`components/canvas-history.tsx`) draws these moments. Where this board and the Canvas board
([canvas.md](canvas.md)) disagree, this one stands; that board's older changes-panel moments are
the follow-up.

- **Screen:** `CanvasBuildBoard` in `src/components/canvas-build-board.tsx`
- **Stories:** `Redesign/Screens/Canvas build` in `src/components/redesign-screen-canvas-build.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md).

## Moments

Each moment is one Screens story, in the order a reader meets them.

### The first build

- **1 Ask for it** · `ask` · New in the app · phone
  Canvas with nothing made: the usual title and Gallery, with one line in place of the grid. Send makes the canvas at once.
- **2 It opens on its run** · `first-run` · New in the app · phone
  No page yet, so the page's place shows the build's run as it works, read only, with the phases and Stop on top.
- **3 The plan waits** · `first-wait` · New in the app · phone
  Only when the bot asks for an OK: the plan at the foot of the run, with Approve and Stop.
- **4 Version 1** · `first-live` · New in the app · phone
  The page takes the run's place, with no toast; the edit button waits in the corner.
- **5 It didn't build** · `first-failed` · New in the app · phone
  The run ends on why, with Try again. The box can ask again.
- **6 Left while it builds** · `away` · Works today · phone
  Its card on Canvas says where the build is, so leaving costs nothing.

### A change, on a phone

- **7 A canvas** · `page` · New in the app · phone
  The page whole, with the edit button over its corner and nothing else.
- **8 The box comes out** · `compose` · New in the app · phone
  The edit button grows into the box from its corner; a tap outside an empty box folds it back.
- **9 Say what to change** · `typing` · Works today · phone
  Type, or point at a part first; the part is outlined and named in the box.
- **10 The change runs** · `changing` · New in the app · phone
  The box folds back. The page stays live and the edit button carries the build's progress.
- **11 Watch it work** · `change-run` · New in the app · phone
  The button opens the run, read only, as a code session draws it, with Stop beside its close.
- **12 Its plan waits** · `change-wait` · New in the app · phone
  A plan that waits marks the button and opens its run at the plan, with Approve and Stop.
- **13 Version 5** · `change-live` · New in the app · phone
  The page swaps in place, with no toast: the page itself says so.
- **14 It didn't go through** · `change-failed` · New in the app · phone
  Still version 4. A toast says Not changed and why; the button is marked and opens the run.
- **15 History** · `history` · New in the app · phone
  Every build, newest first: the version it made, or how it ended without one.
- **16 A version's run** · `version-run` · New in the app · phone
  A row opens the run that made it, read only, with Go back to it.

### On a desktop

- **17 First build, desktop** · `desktop-first` · New in the app · desktop
  A faint page with the phases; History beside it holds the run and the box.
- **18 A canvas, desktop** · `desktop-page` · New in the app · desktop
  The History pane beside the page: the builds, and the box at its foot.
- **19 A change, desktop** · `desktop-changing` · New in the app · desktop
  The build working now tops the list, and the box adds to it.
- **20 A version's run, desktop** · `desktop-run` · New in the app · desktop
  A row turns the pane into that build's run, read only, with Go back; the cross returns to the list.

## Rules

### The page stays whole

- On a phone nothing sits under the page. The edit button floats over its corner and opens the
  box, growing from its corner to the box's width. A tap outside folds an empty box back into the
  button, while a box with words or files in it stays; sending folds it back too.
- The box's + adds images or files to go with the ask, such as a sample to copy.
- From a tablet up the box lives at the foot of the History pane. Closing the pane takes the box with
  it; the header's History opens both.
- The edit button is icon only, as every floating button is: a pencil at rest, a progress ring while
  a build works, an info mark while its plan waits, a red mark after a change that failed. It hides
  while the page scrolls down and comes back on the way up, so it never sits on what you are
  reading.

### A build's run

- Every build has a run: its own session on the host. It is drawn as a code session's chat (your
  words, the work row and its steps, the bot's summary) and is read only.
- On a phone the run opens as a sheet; from a tablet up it takes the History pane's place, with a
  cross back to the list, as a sub-agent's chat does in Code.
- A run still working is drawn live. A plan that waits sits at its foot with Approve and Stop.
- A run still working has Stop, an icon button like the close: beside the close of its sheet on a phone, beside the phases of a first
  build there, and in its header in the History pane. Stopping ends the build and its run on the
  host; nothing is published, the page stays the version it was, and the toast says Stopped.
- A run behind a version that isn't live has Go back. Going back makes a new version.
- A first build has no page, so its run stands where the page will be on a phone, and in the pane
  beside a faint page on a wider screen.

### Nothing made yet

- The home keeps its chrome when it is empty: the title and the Gallery, with one line where the
  grid would be, rather than the page turning into a separate empty screen.

### History

- One row a build, newest first: the version and its line, or Not changed and why, or the phase it
  is in, in the host's words, and from a minute on how long it has been there (`Checking the fixes ·
  4 min`). After a check the host says Fixing what the check found, then Checking the fixes, and a
  build it picked up again Picking up where it stopped. A row opens its run.
- A version with no run behind it (a Gallery update, a going back, one kept from before builds) has
  no run to open, and its row says what made it.
- It is the History pane beside the page from a tablet up, and a sheet on a phone.

### Endings

- A new version swaps in under the reader with no toast.
- A build that ends without one leaves the page as it was, with a toast in words only: Not changed,
  and why.

### What this needs, honestly

- Works today on the host: builds, their own sessions, plans and their OK, versions, going back,
  failures and their reason, a request joining an open build.
- Built in the app: the edit button, History and its pane, a build's run drawn read only, the first
  build drawn in the page's place, and reading builds at the fast pace from the moment a change is
  sent.
- Not yet: the failure toast carries words only, with no See why, since the app's toast has no
  action. A failure's run opens from the edit button, and going back is in History.
- Needs plugin work: the bot naming a new canvas from its first build. A version made with no build
  (a Gallery update, a restore) has no run, by design.
