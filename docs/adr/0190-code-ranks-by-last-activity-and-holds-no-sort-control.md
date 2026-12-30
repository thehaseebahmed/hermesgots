# Code ranks by last activity, and holds no sort control

**Amends [ADR 0091](0091-a-sort-is-a-key-and-a-direction.md) and
[ADR 0095](0095-a-sort-is-one-sign-and-one-name-and-what-it-hides-it-hides-whole.md) where they say every
list that sorts itself carries a `SortMenu`**, and the record that moved Code's sort into its bar.

The list a reader opens to find the session that moved last ranked, by default, by when each session was
**created** — the one fact about a session that never changes and that nobody is tracking. **Code now ranks
by last activity, newest first**, over its one flat band with the reader's pins on top, and the control
that chose the order is gone from its bar.

**The order is not stored, because nothing chooses it.** `codeSort`/`codeSortDir`, the `codeOrder` rule
they drove and the unit test that pinned it are deleted rather than defaulted: a device that had picked
*Created* or *Title* would otherwise be left on an order it could no longer change, since the control that
turned it back is the one being removed.

## Considered options

- **Keeping the control and changing only its default.** Then an older pick is a one-way door, for exactly
  the reason above.
- **Keeping `codeOrder` for the one remaining order.** A sort with one key is a rule with no user; the
  order is one comparator in the screen.
- **Offering the order somewhere else — Code's Settings, a long press.** Nobody asked for a second way to
  it, and a list's order is the list's.

## Consequences

- `pnpm e2e code-list` proves the band's order, that the bar offers no control, and — by reloading after
  it has touched one row's activity — that the order is computed rather than remembered.
- `SortMenu` and `useStoredSort` stay, for the Library, the bots' lists and the model picker.
