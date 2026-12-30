# Home stands behind every screen, and the press at it is the exit

**Extended by [ADR 0261](0261-a-back-control-steps-back-or-closes-the-drawer.md)** (2026-12-13): the
phone's drawer takes an entry in the browser's history, so the browser's own back closes it rather
than taking the screen behind it; and every header arrow is the step this record's press makes.

The app's back press — Android's gesture and button — walked the history the app built. A top-level
screen was the app's only entry, so the press at one left the app, and the press that armed the exit
also opened the drawer, so a reader whose press had gone as far back as the app goes was offered a
second context rather than a second press ([ADR 0144](0144-a-chat-is-the-root.md)).

Two things were wrong with that. The press at a screen named *Chat*, *Code* or *Settings* closed the
app, which no reader asks for by pressing back; and the drawer that arrived with the toast was a
screen in front where the reader had asked for the one behind. Home already stands as the root of
everything the app draws ([ADR 0236](0236-home-is-one-tree-of-rooms-agents-projects-and-chats.md)):
the sidebar's rows drop the stack and open in its place, and every screen returns to it by its own
control.

**The decision: the press that nothing in front of it took goes back to Home, and only the press
already at Home is the app's own.** The order every screen keeps is unchanged — the frontmost pop-up
first, then the screen's own guard, which steps up to whatever opened it. What changes is the last
layer: where nothing took the press, the app returns to the tree. At the tree the press arms *Press
back again to exit*, and the press it promised minimizes the app ([ADR 0147](0147-a-toast-is-the-phones-own-inside-the-app.md)).

**The menu is never opened by the press.** The phone's drawer still opens from its own control in the
bar, and a pop-up already open is closed by the press that meets it as before; the press that arms
the exit draws nothing in front of the screen the reader was on.

**The shell owns the way home, and the native layer asks it.** `lib/native.ts` answers the press and
has no router, so the shell registers one handler — `setHomeReturn` — the way a screen registers its
guard. It answers whether it took the press, so a press already at the tree falls through to the
exit. The handler reads the address at the press rather than closing over it: a press landing the
moment the tree has drawn is answered by the address on screen, not the one it left.

**Home's press is the layout's, not the address's.** Under the app's own layout Home is `/`, and the
shell returns there from any other address. **Bot Chat v1** draws no tree: its `/` is the doorway onto
a bot's Main, so returning there would land a redirect on the chat the press left and never arm. Under
that layout no way home is registered and the press keeps the app's own answer at Main, as it did
before this record — with the menu gone from it too.

**What a deeper screen keeps.** A screen something opened still steps back onto that thing: a
conversation picked from a bot's list steps onto the list, a Settings page steps onto its menu or the
chat behind it, a session under Code steps onto Code. Those steps are the screen's own guard, asked
before the app's answer, and this record does not reach them. What it reaches is the screen nothing
stands behind — a sidebar row's place, a cold link, a notification, a reload — which used to leave the
app and now returns to the tree.

**A canvas that stands on its own is still its own app.** The screen a home-screen shortcut opens
answers the press itself ([ADR 0233](0233-a-canvas-can-stand-on-its-own.md)): the first press arms
the exit, the second leaves, and there is no tree behind it to return to.

## Considered options

- **Returning Home by rebuilding the history stack — Home as entry zero and every place pushed above
  it.** Rejected: the sidebar's own presses are `root()` replacements, chosen so a place costs one
  entry and back from it was the app's. Making them pushes would cost a rung per place, change what a
  browser's back button does, and put the animation of every press in question — all to arrive at the
  same screen this record reaches with one handler.
- **Leaving the drawer with the toast and dropping only the leave-on-first-press.** Rejected: it keeps
  the screen in front the reader did not ask for, and the request names it outright.
- **Registering the way Home in `lib/native.ts` by importing the router.** Rejected: the module is the
  native seam, mounted before and outside the router, and a router import there would tie a bridge to
  a screen tree.
- **Returning to Home under Bot Chat v1 as well.** Rejected: the layout has no tree — `/` redirects to
  the bot's Main — so the press would land back on the screen it left, never arm, and the app could
  not be closed with back at all.

## Consequences

- A reader at *Chat*, *Code*, *Settings* or a conversation opened cold presses back once to reach Home
  and twice to leave, where before the first press armed the exit and opened the drawer.
- A press at Home draws no drawer; the drawer is reached from the bar's control alone.
- `setMenuOpener` is deleted: one caller registered it, for this press, and `setHomeReturn` takes its
  place. `scripts/test-back-press.tsx` holds the new order, and `scripts/e2e/canvas.mjs` reads the
  press a phone's canvas page now answers.
- [ADR 0144](0144-a-chat-is-the-root.md)'s paragraph on the menu with the toast describes what the app
  did before this record. Its rest — a chat's address as the root, a top-level screen as the app's
  first entry — stands.
