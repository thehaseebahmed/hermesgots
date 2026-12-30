# The header and Roster, in full

Tap the face for the bot’s profile. Hold it and Roster grows out of the face; slide onto a bot and let go to switch. Every frame below is the live prototype, started in a different moment. The blue number on the face counts the other bots that need you or hold unread finished runs, so you know when to look without leaving the bot you’re with.

- **Screen:** `HeaderRosterScreen` in `src/components/header-roster-screen.tsx`
- **Stories:** `Redesign/Screens/Header and Roster` in `src/components/redesign-screen-header.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the bots it draws and the device it was drawn on where they
matter (no device means a phone). The note under it is what the moment shows.
`scripts/test-redesign-screens.tsx` reads this list, so a story named, tagged or started
unlike its line here fails the tests.

### Hold to switch, with 3 bots

- **At rest** · `rest` · New in the app · 3 bots
  Three floating buttons and the bot’s name in a pill under the face. The face is 70 px, the side buttons 48. The 1 says Scout is waiting on you.
- **Holding** · `holding` · New in the app · 3 bots
  A ring fills round the face in 450 ms. Let go before it closes and it was a tap: the profile opens.
- **Roster opens** · `open` · New in the app · 3 bots
  A light tick, the face lifts, the name pill folds up and away, and Roster grows out of it 12 px under the face. The first row is the bot you used last, so two bots flip in one move.
- **Sliding** · `slide` · New in the app · 3 bots
  The row under the finger lights and a hint near the bottom of the screen, outside Roster, says who you’ll get. Let go to switch; let go off the rows and Roster stays for taps.

### At 20 bots

- **Grouped** · `grouped` · New in the app · 20 bots
  Search on top, then Recent, then every bot that needs you, then each host A to Z, as the app’s bot lists head them today. Offline bots stay, greyed.
- **Search** · `search` · New in the app · 20 bots
  Matches bot names and host names as you type, so “laptop” lists every bot on that host.
- **No match** · `nomatch` · New in the app · 20 bots
  Nothing is a dead end: the button offers to make a bot with that name.
- **With the super agent** · `super` · Future · 20 bots
  No super agent exists yet. If one is built, it sits on top, apart from the bots it speaks for.

## Rules

The board's own measures and rules for this screen, as the canvas wrote them.

### Sizes

- Header row sits 8 px below the safe area, 12 px from each side.
- Face button 70 px, its 70 px coin box drawing the face about 53 px across, with its state ring on the button’s outer edge; menu and search 48 px, 4 px below the face’s top edge so they keep their place as it grows. All white at 86% with a 12 px blur and a hairline.
- A 92 px white fade behind them, or 116 px where the bot’s status pill sits under the face, so content never runs under them.
- Roster: 342 px wide, 12 px under the bot’s coin with a small notch, 24 px corners, at most 650 px tall, then it scrolls. While Roster is open the status pill folds up and away under the coin, so Roster hangs 12 px under the face instead of under the pill.
- Rows 56 px with 40 px faces; captions 12 px; search 44 px; footer buttons 44 px.

### Gestures

- Tap: the bot’s profile.
- Hold 450 ms (the app’s HOLD_MS): Roster. Slide onto a row and let go: switch.
- Let go off the rows: Roster stays open for taps. Tap outside or tap the face: close.
- Manage opens the list of bots to reorder or hide.
- Roster opens straight to its list: no current-bot line and no Profile button, since the pill under the face already names the bot.
- No sideways swipe on the face, because that edge is the system back gesture on both phones.

### What the face tells you

- The face is the current bot’s sticker, moving with its mood: ripple when working, wave and a turning arc on the button’s outer ring while it works, a blue ring there when it waits on you, a red ring there when its last run failed, grey when its host is offline, still when ready. All of it comes from the host’s live runs and presence, which the app reads today.
- The blue number counts the other bots that wait on you, failed, or hold unread finished runs. It disappears at zero, and Roster and the bot card say `N unread` on a bot with news.
- The status pill under the face shows the bot’s name while it is idle and the call it is on while it works, on every phone destination home; a working pill opens the live activity. The wide header draws it over the main chat.
- A bot's presence comes from its own live runs, read for every enabled bot by the hub: a wait outranks work in flight, then busy, then ready, and an offline host stays offline.
- In Roster those bots get their own group, Needs you, right after Recent.
- Rows say the state first and the host second at 7 bots or fewer; above that the host is the group.

### Keyboard and screen readers

- The face is one button, read as “Hermes. 1 other bot needs you or has news. Tap for its profile. Hold, or press the menu key, to switch bots.”
- Enter or Space: profile. Down arrow, Shift+F10 or the menu key: Roster, with focus on the first row.
- In Roster: arrows move, Enter switches, Escape closes and puts focus back on the face. Typing goes straight to search.
- VoiceOver and TalkBack get “Switch bots” as a custom action, so nobody has to time a hold.
- Desktop keeps Alt+1 to 9 for the first nine bots and Ctrl+K to find any bot.

### Motion and touch

- Ring: 450 ms, linear. Roster expands from the face in 200 ms; its panel stays opaque and its rows follow 24 ms apart. As Roster opens the status pill folds up and fades on the same 200 ms decelerate while Roster closes the 24 px gap to sit under the face; closing brings the pill back as Roster drops away.
- The row under a sliding finger scales to 102% in 140 ms.
- A light tick when Roster opens and a firmer one on the switch. This needs @capacitor/haptics, which the app doesn’t have yet.
- After a switch the sidebar list and the screen fade through like a top-level destination: the old content fades out in 150 ms, then the new content fades in in 150 ms, with no slide or direction. Roster leaves at the tap rather than shrinking over the swap. Reduced motion fades briefly. The face in the header already shows the new bot, so no note.
- Reduced motion: a brief 100 ms fade in place of the ring sweep and expand; faces stay still. The status pill snaps away and back, and Roster’s drop snaps to its place.

### Edge cases

- One bot: the hold still opens, says it’s the only bot and offers New bot, so the gesture is learnt before it matters.
- Long names end in an ellipsis; two bots with one name are told apart by their host.
- A host goes offline: its bots stay, greyed, with when they were last seen. You can still switch and read.
- The current bot is removed on another device: Gots moves to the bot you used before and says so: “That bot was removed. You’re with Scout.”
- Tablet and desktop: the sidebar card or the rail's face opens the same Roster beside it, without its notch. Holding the Chat face opens it under that face, centered in the chat column, with its notch; the status pill folds away there too so Roster sits 12 px under the face.
