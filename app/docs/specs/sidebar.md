# The quiet sidebar

A proposal for the sidebar, the tablet's rail and the phone's menu. Today's own are in
[menu.md](menu.md), and the live app still draws those. The sidebar is one list of thread titles. A
row has a mark only while something is going on, and what a thread has to say is in the thread.

- **Screen:** `QuietSideScreen` in `src/components/quiet-side-screen.tsx`
- **Stories:** `Redesign/Screens/Sidebar` in `src/components/redesign-screen-sidebar.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.

## Moments

### The list

- **A day with Hermes** · `day` · New in the app · desktop
  Chat, what is live, then the other threads. One thread needs you, so one row has a dot.
- **A busy day** · `busy` · New in the app · desktop
  Seven threads are live. The list gives up older threads to make room.
- **Nothing going on** · `calm` · New in the app · desktop
  Titles, and no marks at all.
- **Every bot’s threads** · `lineup` · New in the app · desktop
  Lineup’s sidebar: the same list, each row led by its bot’s face.
- **The list from the rail** · `threads` · New in the app · tablet
  The rail’s list button opens the same list beside it, with the field on top.

### Getting around

- **Find or start** · `find` · New in the app · desktop
  Search takes the head’s place and its results take the list’s. The words can always start a thread.
- **Every place** · `places` · New in the app · desktop
  More lists every place by name, then Edit places, Usage and Settings.
- **Edit the places** · `edit` · New in the app · desktop
  The same list, with a check on the pinned ones. Drag to order, tap to pin.
- **Switch bots** · `roster` · New in the app · desktop
  Roster, as today, from the bot’s name.

### Other times

- **The bot is offline** · `offline` · New in the app · desktop
  Its name says so, and nothing turns.
- **A new bot** · `empty` · New in the app · desktop
  Only Chat.

## Rules

### A row

- A title on one line. No icon, no time, no second line and no headings; a gap parts what is live from the rest.
- One mark at most: a blue dot needs you, a red mark failed, a grey ring is working. Unread is bold with no mark.
- The mark’s words are the row’s tooltip, and a screen reader hears them after the title.
- Needs you first, then failed, working, unread, pinned and the rest, newest first in each.
- An opened thread keeps its place until you leave it.
- The list stops at nine threads, or three beyond what is live. All threads opens the rest in Threads.

### What each size gets

- **Desktop, 264 px:** the list, with three pinned places and More as icons at the foot.
- **Tablet, the 80 px rail:** the bot, Chat, the list’s button with a dot when a thread needs you, New, then the same places.
- **Phone, the menu:** the list, with Settings and Usage at the foot. The places stay in the dock.

### What left the sidebar

- A question’s words and its choices: you answer in the thread.
- Steps, times, last lines and the count on each place.
- Later: scheduled runs are in Routines.
- Done: leaving a thread settles its news.
- New starts a thread at once. A code session starts from Code.

It needs nothing new from the plugin.
