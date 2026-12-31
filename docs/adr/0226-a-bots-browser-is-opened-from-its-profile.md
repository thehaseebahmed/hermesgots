# A bot's browser is opened from its profile, with the bot on the address

**Amended 2026-12-31**: the tab is now the Devices tab at `profile/devices` (the old `profile/browser` address lands there); the browser card's `Browser` row opens the browser settings page. The rest of this record stands.

The browser arrived as a screen of the app's own. `/browser` read the *active* bot and drew the page
its host was on, and a row of the sidebar beside Routines opened it. Two things were wrong with that.
A browser is one bot's — a process on its host, driving its page, held by the bot or by the reader —
and the screen picked a bot nobody had chosen: a reader with several bots could not tell whose page
stood in front of them, and the app could open one bot's browser from another's table. And the bot's
profile already had a Browser tab
([ADR 0219](0219-a-bots-profile-is-its-own-screen-and-its-settings-are-advanced.md)), which drew a
window with the bot's face and a door that said *Coming soon*.

**The decision: the browser stays a page of its own, the bot rides its address, and the way in is the
Browser tab of that bot's profile.**

**The page is one bot's from the address.** `/browser?bot=<id>` draws that bot's browser and no
other's — the same page, frame, controls and holder as before — and the back control returns to that
bot's Browser tab. `/browser` naming no bot is no screen at all: it lands the active bot's tab, and
the chat list where this device holds none. A page that guessed a bot could hold the wrong bot's
browser hostage with one tap.

**The tab lists the sessions the browser was opened for.** Hermes asks the plugin for a browser once
for every turn that browses, and the browser outlives that turn by design. The plugin now records each
ask — the task, when it happened, and the page the browser was on then — in
`$HERMES_HOME/plugin-data/gots/browser-sessions.json`, capped and written best-effort, and serves the
newest twenty at `GET browser/sessions`. The tab draws that list newest first: the page each session
found, when, and a row that opens the browser page for this bot. A host too old to list them draws no
rows, only the door; a bot that has not browsed yet says so. The tab is a list rather than the browser
because a frame, the controls that drive it and the holder need the whole screen, and because a
profile is where a bot is read while a browser is a place a reader goes.

**The sidebar row retires.** No row of the app's own can open a browser any more, since none of them
names a bot. The one list the reader arranges already drops an id no row carries on its next write, so
a saved arrangement naming `browser` loses that place by itself.
