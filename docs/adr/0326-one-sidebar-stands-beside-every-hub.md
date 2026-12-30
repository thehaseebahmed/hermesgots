---
status: accepted
---

# One sidebar stands beside every hub

The owner moved from Lineup into a canvas and back, and the sidebar drew itself again each way.
Lineup's pages live at `/all/<place>` and anything opened from one keeps its bot's `/bot/<id>/…`
address (ADR 0309). The two are separate routes, and each one's screen drew the whole frame, its
sidebar or rail included, so a move between them took one sidebar down and put a new one up: its
rows read again, its scroll went back to the top and More's state started over. The same frame also
measured its own width each time it mounted, so every new hub drew a phone's layout first and
then the wide one.

That is how it grew, not a choice. The hub started as one bot's screen, and the sidebar showed that
bot's card, places and threads, so it was drawn by the screen that knew them. Lineup (ADR 0309) came
later as a second screen beside it rather than a route inside it, and it drew its own copy of the
frame. #511 cached two of the sidebar's reads to hide the cost; this removes the cause.

**The app draws the frame once.** `HubShell` (`components/hub.tsx`) stands around every hub's
route. It measures the device once and, on a tablet or desktop, draws the one rail or sidebar
beside whichever route is open. A hub no longer draws one itself there: it hands the shell what to
show (the bot, the places and their order, the threads, the callbacks) on every draw, through
`components/side-host.ts`, and the shell's sidebar draws those rows. Moving between Lineup and a
bot, or from one bot to another, changes what the sidebar shows and keeps the sidebar.

**The page still says what the sidebar shows.** The bot card, the current place and Today are
the page's to decide, so the hub keeps working them out and the shell only draws them. This change
moves where the sidebar is drawn, not what it holds.

**A screen with no hub has no sidebar.** Setup, the share screen and a canvas opened from its home
screen shortcut draw none. A hub that leaves takes the sidebar with it only if no hub has taken it
by the next frame, so one hub giving way to another leaves it standing. A loading screen that lasts
longer than a frame (a route still loading, a hub waiting on its bots) takes it down, and the next
hub puts it up again.

**What lies over the hub spans the shell.** A hub's sheets, dialogs, scrims and toasts are drawn
into a layer of the shell's own, wearing the hub's colours, so a scrim dims the sidebar too and a
centred card centres on the screen, as they did when the hub drew its own sidebar.

**A phone is unchanged.** It has no sidebar standing beside the page: its menu is a drawer, and its
dock of places belongs to the history entry it is on, as it already did.

Storybook and the component tests that mount one hub on its own get the frame as before: with no
shell around it, the hub draws its own sidebar.
