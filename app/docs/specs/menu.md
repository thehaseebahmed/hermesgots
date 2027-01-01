# The menu and the sidebar, in full

The desktop sidebar and tablet rail show the same Places shortcuts and More as the phone dock. The desktop sidebar and phone drawer also show the bot card, Pinned and Today, and a foot for New, Usage and Settings. The Places Bar order and pin count follow each bot across linked devices.

- **Screen:** `MenuScreen` in `src/components/menu-screen.tsx`
- **Stories:** `Redesign/Screens/Menu and sidebar` in `src/components/redesign-screen-menu.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the bots it draws and the device it was drawn on where they
matter (no device means a phone). The note under it is what the moment shows.
`scripts/test-redesign-screens.tsx` reads this list, so a story named, tagged or started
unlike its line here fails the tests.

### On a phone

- **The menu button** · `closed` · Works today · phone
  Today’s drawer button, in the floating header from Detail 1. Four shortcuts and More stay in the dock under the box.
- **The menu** · `open` · New in the app · phone
  The bot card with Search beside it, Pinned and Today with this bot’s threads, then New on the left and Usage and Settings on the right. Destinations stay in the dock.
- **More and Less** · `push` · New in the app · phone
  On a phone, More raises the whole page to reveal the remaining places in matching five-column dock rows, with visible labels. The rail shows an up chevron when open; desktop text changes from More to Less. On both, further places reveal above the toggle.
- **Edit the places** · `edit` · New in the app · phone
  Open More and tap Edit: the same dock rows stay visible and wiggle in place. Drag across the pinned boundary or tap a place to pin/unpin; arrow keys reorder. The checkmark closes editing and Reset restores four pins and default order.
- **Settings** · `settings` · Works today · phone
  The gear opens Settings as a screen of its own: **This device** first with hosts and their bots, Appearance, Dictation and Notifications, then an **Account** group holding Account and Community while signed in, with a Back button to the hub. **Guides** lists the guides alphabetically: Calls, then Speech-to-text.
- **Settings on a Mac** · `settings-mac` · New in the app · phone
  The Mac app adds **Updates** to This device, saying New Mac app, with a check button that asks the picked channel at once: it spins while it checks, says _Up to date_ when this Mac runs the channel's build, and otherwise installs it there and then and asks to restart. The channel picker stands at the row's end only while Developer settings is on: a ghost-pill trigger that opens the bottom sheet on a phone or the menu on a wider screen to pick **Stable** or **Dev** (ADR 0311, ADR 0367, exception E13).
- **Settings on Android** · `settings-android` · New in the app · phone
  Android adds the same **Updates** row to This device, saying New phone app; it downloads the channel's APK and opens the phone's installer (ADR 0360, ADR 0367).
- **Settings signed out** · `signin` · Works today · phone
  Signed out, the same list has **This device** then a **Sign in** card saying what signing in enables with a button per provider, and a **Frequently Asked Questions** card with three questions; no Account row and no Community.

### On a desktop

- **The sidebar** · `full` · New in the app · desktop
  Docked at 320 px, as today. The pinned places show what each is doing, and Today lists this bot’s threads by what you do next. Today’s finished threads and what was resolved or archived today fold into one row at its foot.

### More and offline

- **More on the rail** · `more` · New in the app · tablet
  The rail’s More button reveals the rest of the places above itself, moving down and becoming Less. The page stays in place.
- **An open place above More** · `active-overflow` · New in the app · desktop
  Shelf is the current unpinned place, so it remains highlighted immediately above collapsed More. The same selection shows on the rail; opening More reveals the other places without repeating Shelf.
- **The bot is offline** · `offline` · New in the app · desktop
  The card goes grey with today’s Offline line. Work that was moving shows as paused until it’s back.

### Switching bots

- **Other bots need you** · `others` · New in the app · desktop
  A blue count on the card says how many other bots wait on you. Today’s Waiting for input section already gathers them.
- **Roster from the card** · `roster` · New in the app · desktop
  Clicking the card opens Roster: who needs you, then recent bots with today’s Alt+1 to Alt+3.

### On a tablet

- **The rail** · `rail` · New in the app · tablet
  Today’s 80 px rail, with the places named under their icons. New: a tablet always shows it, with Edit places, Search, the plus, Usage and Settings stacked at its foot.

### Later

- **A super agent** · `desktop-super` · Future · desktop
  Everyone on the card, and each thread wears the face of the bot doing it. The host can’t combine bots’ hubs yet.
- **The same, on a phone** · `phone-super` · Future · phone
  Work from every bot, pinned first and newest next, each row with its bot’s face.

## Rules

The board's own measures and rules for this screen, as the canvas wrote them.

### Sizes

- Drawer: 320 px, never more than 85% of the screen, sliding over a dimmed chat, as today. It slides in from the left in 300 ms and out in 200 ms, and its bot card starts 12 px under the status bar.
- Anchored menus (the … dropdown, the + menu and the composer's `/` and `@` menu) expand along y from the anchor edge with `clip-path`, not scale, keeping their shadow visible; a wide centred card fades. Both enter in 200 ms and leave in 150 ms on the M3 emphasized curves, and under reduced motion they fade briefly.
- Docked sidebar: 320 px. Rail: 80 px. Both are today’s sizes.
- Bot card: 56 px with a 44 px Coin. The card's and the rail's face move as the bot works but wear no ring or arc, since the header's face carries this bot's state; Roster's faces keep their rings (ADR 0305). Places: 44 px rows. Threads: 48 px rows. The foot's New is a 44 px tall pill on the sidebar and phone menu and a 44 px circle on the rail, Usage and Settings are 44 px squares, and Search and Edit places are 44 px ghost buttons.
- A tablet shows the rail and a desktop the full sidebar. Neither has a button to fold or unfold it.
- Every destination home keeps the hub header and Places dock. Nested pages retain their Back header.

### Top to bottom

- The bot card. Click or tap it for Roster, which opens straight to who needs you and recent bots.
- Two to four pinned shortcuts and More are ordered per bot; existing arrangements default to four. The phone Menu button still counts this bot’s waits and unread finished runs together.

- Pinned, then a Today heading over the groups of what you do next: Needs you, Working and Later stay open. Idle (today’s finished threads) and Done (what was resolved or archived today, the recent five with Show more) fold into one row, `4 idle · 2 done`, which wears the blue dot while one of its idle threads is unread. Open or folded is kept on the device. There is no `All threads` row: the Threads tile opens that page.
- **One signal, one home (ADR 0320).** What waits on the reader is a row in Today, so on a desktop, where Today stands under the places, a place’s line drops the waits Today lists and keeps what it can’t say: `2 working`, `4 unread`, `1 failing`, and a room or a bot’s main chat that waits. The tablet rail and the phone dock stand without Today and keep every wait.
- **Needs you** runs soonest first. A question or an approval with a limit shows what is left at its end, `4m left`, `1h left`; with no limit, or a plugin too old to say, it shows nothing.
- **A prompt that ran out stays in Needs you until its thread is opened.** An approval reads `Timed out` with **Ask again**, which sends the bot a new message, since Hermes can’t reopen the old one. A question reads `Went ahead without you` and offers nothing: the bot chose for itself and carried on.
- **Done** is a check at the end of an idle row on hover or focus, and a swipe to the right on touch, since a swipe to the left closes the phone’s menu. It resolves a session and archives a chat, and **Undo** stands for five seconds. A row that waits or works has no Done.
- The footer keeps New on the left, then Usage ([usage.md](usage.md)) and Settings on the right. Search is a ghost button beside Edit places, and beside the bot card in the phone menu. The phone drawer shows threads and account actions rather than duplicating destinations.

### What’s already in the app

- The drawer, the docked sidebar, the 80 px rail. On the rail Search is a ghost button next to Edit places, above New.
- Waiting for input across every bot, Offline on a bot, the red dot on a failing routine.
- Chat, Canvas, Research and Meetings screens, rooms, projects, code sessions and routines.
- Alt+1 to Alt+9 for bots, and Settings exactly as it is.
- Research reports its stage (scope, brief, reading), which the ring and the Reading line show.

### What changes

- The ten destinations share two to four pinned shortcuts and More.
- The bot card replaces the Gots wordmark and the Bots section; Roster takes the bot list.
- Today’s Waiting for input becomes the blue count and the Needs you group.
- Search beside Edit places is new: it opens the search page.
- Rooms get a row; today they only show in the Home tree.

### Many bots

- The sidebar never lists bots, so 3 or 30 bots keep it the same length.
- Roster opens from the card: Needs you, three recent bots with Alt keys, then All bots with search.
- The blue count on the card is the only place other bots show, so it stays calm.
- A bot switched off in Settings › Hosts is in no list, as today.
- Places Bar order and pin count synchronize per bot across devices. The old device-wide order seeds bots without a saved override.
- A canvas added from its … menu stands among the places, under its title and with its own mark, and is edited like any of them; one deleted or whose bot is gone leaves (ADR 0322, `canvas.md`).

### What this needs, honestly

- The drawer, rail, Settings and activity indicators use existing app behavior.
- Navigation uses the shipping Places components and requires no new plugin endpoints.
- The time left and the prompts that ran out come from `ends_at` and `ran_out` in the plugin’s `runs/live` (0.169). Ran-out marks are kept in the gateway’s memory for a day, so a restart forgets them.
- Future: a super agent that joins bots’ hubs. The host can’t do that yet.
- No new plugin route is needed for anything shown here.

### Places navigation

Design direction: **matching five-column dock rows on phones, inline More/Less on the rail and desktop sidebar**. On phone, the pinned shortcuts are icon-only, with their full tile highlighted and `More` acts purely as a launcher (never highlighted as a destination tab). Browsing `More` surfaces places needing attention first with status indicators on phone and rail (accessible status text) and terse live status lines on desktop (`1 failing`, `3 need you`, `4 unread`). Editing happens in the existing navigation rows, with drag and keyboard reorder, pin/unpin, Done and Reset. Phone and rail tiles wiggle gently in edit mode (unless reduced motion); desktop shows pin controls where available.

#### Behavior

- Use the existing place IDs, icons, bot color, capabilities and live status lines. Always filter before splitting. Five or fewer places fit without an overflow button.
- On a phone, two to four shortcuts plus one More control keep the tile size of a five-column dock row; a row of fewer than five is centred, and while editing the empty pinned slots stand between the shortcuts and Done so the row holds all five. All preserve a 44 px minimum target with a full pill around the active icon. Chat uses the current bot’s silhouette and eyes as a static monochrome coin (black in light mode, white in dark mode), across layouts. Pinned phone and rail shortcuts have accessible names but no visible labels; the overflow destinations retain their labels and 2 px icon-label gap on phones. More is an icon-only launcher on phones (grid when closed, downward chevron when open), not a destination tab. It highlights only while open, and the destination heading says which overflow place is open.
- On a desktop, More stays open until **Less** is pressed (ADR 0321). While it is closed, a mouse at rest on the More row for 300 ms shows the other places in a panel beside the sidebar, level with the row and 12 px off the edge, moving and covering nothing in it; they go 500 ms after the mouse leaves, on Escape, or when one is picked. A press on More opens it in the sidebar to stay. A finger never opens the panel.
- Clicking outside More dismisses it on the rail and the phone. On a phone the first outside tap only closes it; on the rail other controls remain usable. On either wide layout, the active unpinned place stays visible above More when collapsed, without adding a pin or counting that visible place in More's attention summary.
- Browsing More sorts places needing attention first (failing, then waiting/unread) and shows status indicators on phone and rail, with terse live status lines on desktop, without mutating the bot's saved order.
- Editing applies immediately via one-tap pin/unpin, drag, or arrow keys with a bot-accented Done button, a Reset action to restore the default arrangement, and no explanatory copy. The phone reveals matching five-column, 56px rows, wrapping additional items as needed and left-aligning incomplete rows, with dots instead of status text while browsing, no indicators while editing, and an explicit Edit shortcut. Entering edit does not replace the row: top More turns into a checkmark, Edit becomes Reset, and empty pinned slots accept drags. On the rail, More and Edit expand the same fixed-size, scrollable list with no visible scrollbar, pinned and unpinned items use distinct edit backgrounds, Less becomes Reset, and Reset and Done are appended to the scrollable place list. A quick vertical swipe scrolls the rail; a brief hold before dragging reorders a tile. Desktop stays in the same list without live status text or indicators during editing; each row’s left drag grip slides and fades in once when editing begins, then stays still (immediate with reduced motion), and drag/drop rings are inset so the full outline is visible. Pinned items show unpin controls; unpinned items show pin controls only when fewer than four are pinned. On phones and rails, pinned tiles use the bot tint and unpinned tiles have a neutral background while editing; desktop keeps plain rows. Live status indicators are hidden on all layouts in edit mode.
- The live hub uses the same layout on every destination home; nested screens keep their existing Back behavior and omit the phone dock and standalone canvases stay chrome-free. Places open real routes. The phone drawer shows threads and account actions, not a second destination list. Overflow preserves existing destinations even on hosts where a page explains that a capability is unavailable. The desktop and rail share a device-local More open/closed preference that survives reload. Phone More and edit mode remain temporary. The app saves and syncs order and pin-count overrides together for each bot; the former device-wide order seeds bots without an override. Reset affects only the current bot. Storybook uses sample data without writing device settings.

### Settings, notifications and shares in this build

- The gear opens Settings as a screen of its own on every width; a section's Back returns to its list, the list's Back returns to the page Settings was opened on, and the browser's back follows the same visited steps. Opening any sidebar control — a place, thread, Threads, Search, Settings or a new thread — goes on top of the page on screen, as drilling inside a page does, so Back returns to that page; a tap on the page already on screen does nothing (ADR 0325). Tabs and bot switches replace their entry rather than adding a step.
- An open sheet, drawer, menu or dialog takes a history entry and sits on the shared overlay back stack, so a scrim press, Escape, browser back or Android back closes the frontmost overlay before the page steps anywhere. At the app's first entry Android back arms the exit with a toast and the next press within two seconds minimizes the app. On Android 14+ the predictive back gesture drags the open bottom sheet or side drawer with the finger and settles it on cancel or commit.
- Settings has **This device** first (hosts with their bots, Appearance, Notifications, Dictation on Android, where the Bubble floats over apps, and Updates in the Mac and Android apps, saying New phone app or New Mac app, whose channel picker stands at its end only while Developer settings is on — a ghost-pill trigger that opens a bottom sheet on a phone and a dropdown on a wider screen to pick **Stable** or **Dev** (ADR 0311, ADR 0360, ADR 0367; the owner chose a ghost-pill trigger over the picker sheet for two choices, exception E13) — and a button beside it that checks for an update now; hosts come with the bot's profile and settings). Signed out, a **Sign in** card follows with what an account enables (**Native Push Notifications** and the **Community Leaderboard**, the second carrying a link icon that opens the board), a button per enabled provider, and a **Frequently Asked Questions** card answering three questions (why sign in, whether data is synced, what happens on sign out); there is no separate Account page signed out, and its address opens this list. Signed in, an **Account** group holds Account (profile, sign out and **Revoke hosts**, which revokes every account host and clears the linked bots' stored credentials) and Community (joining starts off here, and a link icon in its header opens the board). Five quick taps on its version reveal a Developer group at the end whose Dictation group holds the Smart Cleanup switch and, on a phone or in the Mac app while it is on, a Smart model row that opens a sheet picking Muesli Cleanup (the default), Coot Scribe, Emberon-2 or SpeakoFlow Mini behind Smart (ADR 0318), and a Dictation test row that runs the same samples through every local model on the device (ADR 0343), whose Composer group holds the Model selector switch, whose External agents group holds the OpenAI & Anthropic agents switch and whose Browser group holds the Kimi WebBridge switch, all off by default (ADR 0279, ADR 0298, ADR 0299 and ADR 0306), and whose Models group opens Speed test, which races one model on several of the host's providers and scores them round by round (ADR 0330). Its foot carries this build's version and build time, as today's app does.
- Appearance ends with **Sound**: one **Interface sounds** switch, on by default and kept on this device. What plays when is DESIGN.md's **Sound**.
- Notifications is today's page: the switch, Delivery only for a signed-in APK offering Firebase and ntfy, a Notification Categories row, a test notification for Firebase, and the bots list on ntfy. Tapping Notification Categories opens the phone's own settings on Firebase, and the app's own Notification Categories page on ntfy and the web — one card per feature group (Threads, Code, Routines, Research, and Meetings when on) with a setting toggle per category. Firebase is offered only while signed in: a signed-out Android build offers ntfy alone with no Delivery selector, and signing out resets the choice to ntfy, turns Firebase off, unregisters its keys and removes the device's push record. Each bot's ntfy target is set on its profile's ntfy page; with ntfy on, the bot list says where each one stands — one card headed by each host where more than one host serves bots, and one Bots on ntfy card where a single host does.
- A notification's tap, a tray button and today's links (`/c/…`, `/s/…`, `/routines/…`) open the matching screen of the bot's hub.
- A share from another app opens Share with: the bots, then a new thread with the shared words and files ready to send. A file the box can't take is said, not dropped.
- Settings and Share with have no Screens story in this build, on purpose: they are today's pages in the new frame, and the Settings moment above draws the list. Settings gets its own spec and stories with the bot's settings.

The Calls row in Guides replays a local practice call without choosing a bot in either layout.
