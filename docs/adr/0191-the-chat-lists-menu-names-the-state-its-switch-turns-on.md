# The chat list's menu names the state its switch turns on, and shuts on the press

**Amends [ADR 0182](0182-one-chat-list-for-every-bot.md) where the bar's three-dot holds one switch named
*Routine runs*.**

That menu carried a heading, *Show in Chat*, over a row called *Routine runs*, and stayed open on the press
so a reader could watch the list redraw behind it. **The heading is gone, the row is *Hide routine runs*,
and the press shuts the menu** as every other item in every other menu of the app does.

**The row is named for the state, not the action**, as every switch row in the app is: the switch is on
exactly when a routine's run is kept out of the list. The value behind it is the same account fact it was
(`routineRuns`), read from the other end.

**The toggle it wears is drawn, not a second control.** The row is a check item, so it already tells a
reader and a screen reader whether it is on; a focusable switch inside it would put two stops on one
setting, and let a press mean one thing while the other stayed behind.

## Considered options

- **Keeping the item open on the press.** That was the earlier record's argument — the switch was the
  menu's whole errand — but a menu that outlives its one press reads as a menu that did not take it.
- **A plain menu item with a working switch.** Then the row stops being a switch to assistive technology,
  which is the whole thing a check item is for.

## Consequences

- `scripts/test-chats.tsx` holds the row's words, the toggle drawn at its end, the absent heading, and the
  menu shutting on the press.
- The check item stays open by default (`closeOnClick` defaults to false for a check item, unlike a plain
  item), so this row passes `closeOnClick` explicitly.
