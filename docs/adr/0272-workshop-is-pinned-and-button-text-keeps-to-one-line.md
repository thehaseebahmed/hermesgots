---
status: accepted
---

# Workshop is pinned at the sidebar's foot, and button text keeps to one line

The redesign's sidebar folded Projects, Code, Routines and Rooms into one row, "Behind the scenes",
under the thread list. It scrolled away with the threads, a fold hid the one red dot that said a
routine was failing, and the tablet rail drew the four as a second column of unnamed icons. The
approved Menu board (15 December 2026) replaces it.

**The decision: the four are called Workshop, and Workshop never folds or scrolls away.**

- The desktop sidebar and the phone's menu scroll their list (bot card, search, places, threads) and
  pin Workshop under it, above you: four tiles with a dot each, blue for needs you, green for
  running, red for failing (`workshop.tsx`, `SidebarFoot` in `sidebar.tsx`).
- The tablet rail keeps one square at its foot. It carries the loudest dot and opens the four as a
  menu beside the rail, each with its live line.
- On a Workshop screen the screen's own tile, or the rail's square, is marked. The frame those screens
  share, and Meetings and Research with them, is `PageFrame` in `page-frame.tsx` (it was
  `BackstageShell` in `backstage.tsx`).
- The Menu board's Workshop moment is drawn on a tablet, as the board draws it, with the menu open.

**And button text never wraps onto a second line.** A button of a set height that lets its words
wrap spills out of itself. Every such button's words sit in something with `whitespace-nowrap` or
`truncate`; where there is no room for the words, the button becomes an icon button with an
`aria-label`. `scripts/test-redesign-screens.tsx` checks every moment of every board at every width
and fails on a set-height button whose words could wrap. jsdom has no layout, so the check reads the
classes, not the drawn lines.

## Considered options

- Keep the fold and pin it. Rejected: the board's reason for the change is that the four are always
  one glance away, and a fold hides the dots.
- Let the test measure overflow in a real browser. Rejected for now: the screens tests run in jsdom,
  and the class rule catches the same mistakes without a browser in CI.
