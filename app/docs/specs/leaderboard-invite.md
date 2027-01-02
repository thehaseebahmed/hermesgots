# The leaderboard invitation, in full

On their third day with Gots, a reader who isn't on the community leaderboard is asked once to join it.

- **Screen:** `LeaderboardInviteScreen` in `src/components/leaderboard-invite-screen.tsx`, over the card in
  `leaderboard-invite.tsx` and the climb in `leaderboard-climb.tsx`
- **The climb's parts:** the 3D world in `climb-stage.tsx`, the pile in `climb-pile.tsx`, their look in
  `climb.css`, and where everything stands and how it moves in `src/lib/leaderboard-climb.ts`
- **Stories:** `Redesign/Screens/Leaderboard invitation` in `src/components/redesign-screen-leaderboard-invite.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen. It is a design: the app does not show the invitation yet.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the device it was drawn on (no device means a phone). The note
under it is what the moment shows. `scripts/test-redesign-screens.tsx` reads this list, so a story
named, tagged or started unlike its line here fails the tests.

- **Day three** · `invite` · New in the app · phone
  The third day they use Gots, once a reply has finished: a card on the box's edge, with the chat and the box still working. Its staircase draws itself. **Take a look** opens the climb; **Not now** puts the card away for good.
- **Three steps up** · `arrive` · New in the app · phone
  The card grows to fill a phone, or a stage over the dimmed app from 1024 px. Day 1, Day 2 and Day 3 rise as steps, the bot drops in and hops up them, and the next step is an open outline.
- **Climb the board** · `board` · New in the app · phone
  The board rises past the open place in a wave, seen whole, then the bot leaps to its last row. Each tower is a person, as tall as their tokens and coloured by model. Drag, tap a tower, press the arrows or use the arrow keys, and the bot hops there. A period changes the order, and the bot rides its tower to its new place.
- **An open place** · `signin` · New in the app · phone
  **Take your place** sends the bot back down to the open step, over GitHub and Google. Back returns to the board.
- **What goes public** · `share` · New in the app · phone
  Back from signing in. Four floors slide into the open place: Name, Tokens, Models and Modes. What is never shared is a pile under a line: each thing can be picked up and thrown, and the line bends and sends it back. **Join** is here and nowhere earlier.
- **On the board** · `joined` · New in the app · phone
  The bot somersaults, the reader's name swings onto their tower, and the camera pulls back over the whole board and returns. It has no rank or count until the host's next report.
- **Not invited yet** · `refused` · New in the app · phone
  The sign-in was turned away, because sign-ups are by invitation. The bot rests on Day 3 beside the open step, and the card does not come back.

## Rules

### When it shows

- A day counts when the reader sends a message on it, by the device's own clock. The three days need not be in a row.
- It waits for a finished reply. It never shows while the bot works, over an approval or a question, beside another note on the box's edge, or while the host is away.
- It shows only where Settings offers a sign-in, and only to a reader who isn't on the board. One who is already signed in goes from **Take your place** straight to **What goes public**.
- **Not now**, Join and a refused sign-in each end it for good on this device. Closing the sheet decides nothing, so the card stays. Settings keeps the way in.

### What it says

- The towers are the public board's own first ten rows for today, 7 days and 30 days (`GET community?route=board`). If it can't be read or is empty, the staircase and the open place stand alone.
- A tower is in proportion to the leader's, never stretched to look closer. The one exception is a least height of 24 px beside the leader's 760, so the smallest can still be seen and tapped. Its floors are the period's five most used models, with every other model as a grey ground floor. The lines behind are round token counts.
- The reader's tower never shows a guessed rank or count: its four floors are what is shared, not a height. The host's report brings the first one.
- **Join** is the consent (ADR 0295), so it stands apart from signing in and under the notes saying what is published.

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

### What building it needs

- A count of days used, and whether the invitation ended, both kept on the device. No plugin route.
- A return from the provider that reopens the chat on **What goes public**, since signing in leaves the page.
- The refusal: `loadAccount` in `src/lib/account.ts` drops a failed sign-in's error today, so the app can't yet tell the reader they were turned away.
