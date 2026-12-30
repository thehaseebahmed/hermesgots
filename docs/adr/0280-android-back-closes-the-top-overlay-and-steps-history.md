---
status: accepted
---

# Android's back closes the top overlay, then steps history, then arms exit

The new app left Android's back to Capacitor's default: with no `backButton` listener the App
plugin calls the WebView's `goBack()`, so a back press on an open Base UI sheet popped the page
under it, and a Settings section opened from the list had replaced the list's history entry, so
back from Developer landed on Chat. Android's back now follows the app's own order, and the web
shares the same overlay stack.

- **One overlay stack and one history entry per open layer.** Every overlay that opens through
  `useOverlayOpen` (sheets, the phone drawer, dialogs, menus, Roster, anchored forms and `AskOnce`)
  and the Previewer's `PanelFrame` registers in `src/lib/overlay-back.ts`. While open, the layer
  pushes a `gotsOverlay` entry in browser history. A browser pop closes the frontmost layer
  instead of leaving its page; closing a layer any other way steps off its entry once. Escape,
  Base UI's `onOpenChange`, the browser's back and Android's back all call the same dismissal.
- **Android's back order.** `handleBackButton()` answers with the frontmost overlay first through
  `closeTopOverlay()` (with an Escape fallback for any Base UI dialog outside the stack), then
  steps browser history while an entry stands behind (`history.state.idx > 0`), then arms a
  two-second "Press back again to exit" toast and minimizes the app on the second press.
- **Settings sections push over their list.** Opening a section from Settings pushes it with
  `state: { settingsStep: true }`. Its header Back and the system back both step back to the list
  when it was pushed, and replace to the list when a deep link opened the section cold.
- **Predictive back is native and progressive.** `PredictiveBackPlugin` registers an AndroidX
  `OnBackPressedCallback` on the activity's `OnBackPressedDispatcher` (which bridges to
  `OnBackInvokedDispatcher` on Android 13+, with `android:enableOnBackInvokedCallback="true"`),
  sends `start`/`progress`/`cancel`/`commit` to the page, and Capacitor App's own handler is
  disabled so one callback owns the gesture. `setBackProgress` drives the open `.m-sheet` or
  `.m-drawer` through Base UI's swipe variables while the finger moves; commit clears the gesture
  and answers the back.

## Considered options

- **Relying on Base UI Drawer's Android CloseWatcher.** Rejected: Capacitor handles the back key in
  Java first and calls `webView.goBack()` when no listener is registered, so the CloseWatcher never
  sees the gesture.
- **Keeping a per-overlay Escape listener without history entries.** Rejected: it closes sheets in
  the browser only until the browser's back runs, which would still leave the page behind them.
- **Replacing the Settings list entry with the section.** Rejected: it makes the header Back and
  the system back disagree, and skips the list on the way to Chat.
