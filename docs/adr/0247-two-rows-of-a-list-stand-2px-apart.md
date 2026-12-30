# Two rows of a list stand 2px apart

Home's tree stopped two shaded rows from running into one (ADR 0236): each row keeps 2px of its
height outside its press and the list gives that 2px back as a gap. The other lists did not. Code's,
Chat's and a project's Sessions tab drew their rows edge to edge, so the open row's shade and a
hovered row's, or two picks of a selection, met and read as one tall block. A pop-up's pick rows did
the same with the checked row and the one under the pointer.

## Decision

**Every list drawn by the app's row primitives stands its rows 2px apart, and a row is drawn 2px
shorter to pay for it.** The primitives are `ItemRow`, `PickRow`, Home's tree rows and the sidebar's
rows. `RowList` is the one `<ul>` all their lists take (`ROW_LIST` where the column is a `<nav>` or a
`<div>`), so a list of rows cannot be drawn without the gap.

- `ItemRow`'s box (`ROW_BOX`) is 62px rather than 64px, and every list of them takes `ROW_LIST`, a
  column with a 2px gap: `ItemGroup` composes it, and so does every screen's own list of rows. A
  row stands as far from the next as it always did; only its press and its shade are 2px shorter.
  The `short` form Home's tree wore is gone, since every row is now that row.
- `PickGroup` renders a `RowList` too. A pick row is the 44px a finger needs and cannot give the 2px
  back, so a pop-up's list grows 2px a row.
- The sidebar's lists and Home's tree already stood their rows 2px apart; they now take `ROW_LIST`
  rather than typing the gap out.
- A settings card is not such a list: its rows are divided by its hairlines (`Group`).
- **Out of scope:** rows written by hand rather than drawn by a primitive — AFK's task links
  (`afk.tsx`), a verdict's claim rows (`research-view/verdict.tsx`) and the Library's file rows
  (`library.tsx`). Moving each onto a primitive is its own task, and until then this rule and its
  check do not reach them.
- Every primitive's row carries `data-list-row`, and the e2e helper `rowsStandApart(page, where,
  scope)` measures the rows inside one list or pane for the gap and the 44px. The screens
  (Projects, a project's Sessions, Routines), home, home-select, code-list and bot-list flows run
  it, each scoped to the list under test so the sidebar's rows never stand in for it.

## Consequences

The check guards the primitives, not hand-written rows. A list of marked rows that writes its own
`flex flex-col` instead of `ROW_LIST` draws them edge to edge again, and a flow that measures that
list fails. A row without `data-list-row` is invisible to the check: a hand-written list of them
(the repository pickers' `ScrollFrame`, AFK's task links, a verdict's claims) can touch and still
pass every flow, so it is caught only by review until it moves onto a primitive. That is why a list
of rows is a `RowList` (or `ItemGroup`) and a new kind of row carries `data-list-row`.
