# A project's press unfolds it where the tree stands beside it

Home's tree gives a project's row two presses (ADR 0236): the row opens the project's page, and the
chevron at its end unfolds the open sessions the project holds. On a phone that is the whole story —
the project replaces the tree, so an unfolded folder would be drawn where nobody is looking.

Where the app draws the tree **beside** what it opened, the press lands the project in the item pane
and leaves the row it just came from folded, so the sessions a reader was standing next to need a
second press of a 44px arrow on the far side of the row they already pressed. The tree has room to
unfold, and the press made the room.

**The decision: where the tree stands beside what it opened, a project's row press opens the project
and unfolds the folder it names.** Where one pane stands alone the press opens the project alone, as
it does today.

**What decides it is the pane, not the width.** The tree asks its own lane (`useHomePane().open`),
which is true exactly where `useSplit` draws a list beside its item — a tablet in landscape with the
sidebar as a rail included, and a laptop at 1280px with it open. A width could not say that: 1024px is
multi-pane with the rail and single-pane with the sidebar open, and a rule keyed to a number would be
right on one of them. `docs/agents/app-layout.md`'s `useSplit` is the app's one answer to "do two
panes fit", and Home reads it rather than repeating it.

**The press opens and never closes.** A press that also folded an open folder away would close the
row the reader just navigated from, which is a press doing one thing at the top of the tree and the
opposite one row down. The chevron stays at every width for the fold, and it is what closes the folder
at a laptop as it is on a phone.

`lib/home-open.ts`'s `openBranch` is the rule: the set it was given, unchanged, when the branch is
already open, so a press that finds the folder open writes nothing; otherwise that set with the branch
added. A press made while a search is running writes nothing at all — the search already reveals what
it matched, and ADR 0236 keeps a search a look rather than an edit of the arrangement.

## Considered options

- **Unfold on the press at 1280px and wider**, the app's `useXLarge` (ADR 0145's laptop). Rejected: the
  width is not what makes the unfold useful, and it goes wrong on both sides of the boundary — a
  tablet at 1024px with the rail draws the tree beside the project but would not unfold, and a 1280px
  screen is never single-pane, so the exception costs a reader nothing to take.
- **Make the press a toggle at the laptop, as the chevron is.** Rejected: the press navigates as well,
  so a second press would fold away the folder of the project the reader is looking at.
- **Fold the chevron away at the laptop**, leaving the press as the only fold. Rejected: a reader would
  then have no way to close a folder without leaving Home.
- **Unfold an agent's row on its press too.** Left out: the ask names the project row, and an agent's
  press opens its Main, which fills the item pane with a chat rather than with the agent's own work.

## Consequences

- A folder's press on a laptop now writes the kept expansion, so the folder is open the next time the
  tree is drawn — on this device, at any width.
- A press on a folder that is already open navigates and changes nothing, so the arrow remains the
  only control that closes one.
- The phone's press is unchanged, and `scripts/test-home-nav.tsx` holds both behaviours.
