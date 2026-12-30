# A list keeps its place when the reader comes back to it

Opening what a list holds unmounts the list: a chat pushed over Home, a project pushed over the
tree, a session pushed over Code. Back then mounted the list again from the top, so a reader who
had scrolled to the twelfth row of Home was handed the first one, and the same for Chat, Code,
Projects, Meetings, Research, Routines, Canvas and the Settings menu. On a wide screen nothing was
lost, because the list stands in its own pane and never unmounts; on a phone — where every list is
the screen — the place was lost every time.

The app already knows which entry a screen was left on: the history keeps one key per entry
(`lib/nav.ts` mirrors the screen hierarchy onto it), and back is the entry the reader left.

## Decision

**A list's scroll is kept under the list's own name and the history entry it was left on, and put
back when that entry mounts again.** `useListScroll(name)` in `src/lib/list-scroll.ts` is the one
rule, and every list screen takes it:

- **Home**, **the Chat list** (`/chat`), **a bot's chats** (Bot Chat v1's Side Chat List), **Code**,
  **Projects**, **Meetings**, **Research**, **Routines**, **Canvas**, and the **Settings menu** —
  each names its place, and a bot's list names the bot, so two lists of chats cannot come back to
  each other's scroll.
- **Only a `POP` restores.** Back and forward are the reader returning to an entry they left; a
  press in the sidebar, a link or a push is a new entry and starts at the top, which is what
  opening a list means. A list opened afresh is not handed the scroll of the last visit.
- **A list that never left the page is not put back.** At a wide width the list stands in its own
  lane beside the item rather than instead of it, so it is never unmounted, and a place put back
  over it would undo the scroll the reader just made. The hook remembers the scrollers the reader
  has scrolled and restores only into one it has not: the list that *came back* is a new element.
  The shell draws its lane once today, so this is not a case the app reaches — it is the guard that
  keeps a lane safe if the shell ever does draw it again.
- **The place is written as the reader scrolls**, and once more as the ref is let go, because a
  list whose reads are still out draws nothing for an effect to find — the ref is a callback, and
  its cleanup is the last moment the element's scroll can be read.
- **A restore waits for the rows.** A list's rows land after the first frame (a live query's
  answer, a host's reply), so the place is asked for again on each frame until the list is tall
  enough to hold it, for `RESTORE_MS`. A reader who scrolls meanwhile has said where they want to
  be, so the first wheel, touch, press or key ends the wait.
- **The scroller carries `data-list-scroll="<name>"`**, written by the hook, so a flow measuring a
  scroll measures the list rather than a row of it.
- **Out of scope:** the sidebar's drawer, which is a menu that opens fresh rather than a list being
  read; a project's tabs (Sessions, Library, Pull requests), which are a switch rather than a
  navigation; a list narrowed by a filter or a search, which the reader changed themselves; and a
  reload, which starts at the top because a reloaded list may hold different rows.

## Consequences

A list added to the app takes the hook and a name, and gets the behaviour for free; a list that
does not take it loses its place, and nothing else notices. The rule is one module and one line per
screen, so the screens cannot drift apart — which is what a copy per screen would have done.

The place is kept in memory for the life of the page and bounded to the twenty-four most recently
used entries, so a long session does not grow without limit and a reloaded device is never put
where a list it no longer holds used to be.

What is kept is an offset, not a row's identity: a list that re-sorts while the reader is away — Chat
and Home's tree order by a clock and by what waits — puts them at the same distance from the top of
a list in a different order. A row that moved is a row that moved; the list is still where they were
reading it, and the alternative is a place silently dropped whenever a row's age changes.

`scripts/test-list-scroll.tsx` holds the rule over a mounted list (the place is written, put back
on a `POP`, not on a push, left alone on a lane that never unmounted, and put back only once the
list is tall enough — or not at all, once the reader has taken it over) and `pnpm e2e list-scroll`
holds the geometry at a phone's width and at a laptop's, where a real scroller has a height to hold
a place in and a lane that really stays mounted.
