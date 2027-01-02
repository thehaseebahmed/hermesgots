# The leaderboard invitation, in full

From their third day with Gots, a signed-in reader who isn't on the community leaderboard is asked once to join it.

- **Live:** `useLeaderboardInvitation` in `src/screens/use-leaderboard-invitation.tsx`, drawn by the bot's Chat (`chat-place.tsx`); the days are kept by `src/lib/leaderboard-invitation.ts`
- **Screen:** `LeaderboardInviteScreen` in `src/components/leaderboard-invite-screen.tsx`, over the card in
  `leaderboard-invite.tsx` and the climb in `leaderboard-climb.tsx`
- **The climb's parts:** the 3D world in `climb-stage.tsx`, the pile in `climb-pile.tsx`, their look in
  `climb.css`, and where everything stands and how it moves in `src/lib/leaderboard-climb.ts`
- **Stories:** `Redesign/Screens/Leaderboard invitation` in `src/components/redesign-screen-leaderboard-invite.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the device it was drawn on (no device means a phone). The note
under it is what the moment shows. `scripts/test-redesign-screens.tsx` reads this list, so a story
named, tagged or started unlike its line here fails the tests.

- **Day three** · `invite` · New in the app · phone
  The third day they use Gots, once a reply has finished: a card on the box's edge, with the chat and the box still working. Its staircase draws itself. **Take a look** opens the climb; **Not now** puts the card away for good.
- **Three steps up** · `arrive` · New in the app · phone
  The card grows to fill a phone, or a stage over the dimmed app from 1024 px. Three steps rise, marked Ready, Set and Go, the bot drops in and hops up them, and the next step is an open outline.
- **Climb the board** · `board` · New in the app · phone
  The board rises past the open place in a wave, seen whole, then the bot leaps to its last row. Each tower is a person, as tall as their tokens and coloured by model. Drag, tap a tower, press the arrows or use the arrow keys, and the bot hops there. A period changes the order, and the bot rides its tower to its new place.
- **What goes public** · `share` · New in the app · phone
  **Take your place** sends the bot back down to the open step, and four floors slide into the open place: Name, Tokens, Models and Modes. What is never shared is a pile under a line: each thing can be picked up and thrown, and the line bends and sends it back. **Join** is here and nowhere earlier; a refusal from the site stands under it and it can be pressed again. Back returns to the board.
- **On the board** · `joined` · New in the app · phone
  The bot somersaults, the reader's name swings onto their tower, and the camera pulls back over the whole board and returns. It has no rank or count until the host's next report.

## Rules

### When it shows

- A day counts when the reader sends a message on it, by the device's own clock. The three days need not be in a row, and they never leave the device.
- Only a signed-in reader the site says isn't a member is asked. Signed out, nothing is read or shown, and signing out or changing bot closes an open climb.
- It stands in the bot's Chat after a finished reply. It never shows while the bot works, over an approval or a question, during a voice take, beside a usage note, or while the host is away.
- **Not now** and **Join** each end it for good on this device, and so does being a member already. Closing the climb decides nothing, so the card stays. Settings › Community keeps the way in.

### What it says

- It never says how long the reader has used Gots. The count of days only decides when to ask, and someone asked may have been here for months.
- The towers are the public board's own first ten rows for today, 7 days and 30 days (`GET community?route=board`). If it can't be read or is empty, the first step goes straight to what is shared.
- A tower is in proportion to the leader's, never stretched to look closer. The one exception is a least height of 24 px beside the leader's 760, so the smallest can still be seen and tapped. Its floors are the period's five most used models, with every other model as a grey ground floor. The lines behind are round token counts.
- The reader's tower never shows a guessed rank or count: its four floors are what is shared, not a height. The host's report brings the first one.
- **Join** is the consent (ADR 0295), so it stands beside what is published.

### How it moves

- One world holds the whole story, so each step is a move of the camera and never a new page.
- The world answers a touch at once. Any touch ends a camera move that was playing, and a hop can change its mind in the air.
- Dragging walks the board a tower at a time; anywhere else it turns the world, which swings back. The 24 px at each side of a phone stay the system's Back gesture. Tapping the bot makes it jump, and its eyes follow a pointer.
- Everything a drag does, a button and the arrow keys do too. The world is hidden from a screen reader; the words beside it say who the bot is on, their tokens and their models.
- Springs carry the bot, the towers and the camera. Words, floors and the opening use the app's motion tokens. The loop stops when the world is still.
- Reduced motion: everything is already where it is going, nothing is thrown, and the pile is a plain list.

### Where it opens

- **Phone:** the whole screen, the world over the words.
- **Phone held sideways** (up to 560 px tall): the whole screen, the words left and the world right.
- **Tablet and desktop:** a stage 24 px inside the window over the dimmed app, words left and world right, fading out before it reaches them.
