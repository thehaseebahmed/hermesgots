# The leaderboard invitation, in full

On their third day with Gots, a reader who isn't on the community leaderboard is asked once to join it.

- **Screen:** `LeaderboardInviteScreen` in `src/components/leaderboard-invite-screen.tsx`, over the card and
  sheet in `src/components/leaderboard-invite.tsx`
- **Stories:** `Redesign/Screens/Leaderboard invitation` in `src/components/redesign-screen-leaderboard-invite.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen. It is a design: the app does not show the invitation yet.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the device it was drawn on (no device means a phone). The note
under it is what the moment shows. `scripts/test-redesign-screens.tsx` reads this list, so a story
named, tagged or started unlike its line here fails the tests.

- **Day three** · `invite` · New in the app · phone
  The third day they use Gots, once a reply has finished: a card on the box's edge, with the chat and the box still working. **Take a look** opens the board; **Not now** puts the card away for good.
- **The board, and a place on it** · `signin` · New in the app · phone
  The week's top three from the public board, then an open row for the reader, over GitHub and Google.
- **What goes public** · `share` · New in the app · phone
  Back from signing in. The same sharing notes as Settings › Community, then **Join**. Signing in alone publishes nothing.
- **On the board** · `joined` · New in the app · phone
  The open row now wears their name. It has no rank or count until the host's next report.
- **Not invited yet** · `refused` · New in the app · phone
  The sign-in was turned away, because sign-ups are by invitation. It says so and the card does not come back.

## Rules

### When it shows

- A day counts when the reader sends a message on it, by the device's own clock. The three days need not be in a row.
- It waits for a finished reply. It never shows while the bot works, over an approval or a question, beside another note on the box's edge, or while the host is away.
- It shows only where Settings offers a sign-in, and only to a reader who isn't on the board. One who is already signed in goes from **Take a look** straight to **What goes public**.
- **Not now**, Join and a refused sign-in each end it for good on this device. Closing the sheet decides nothing, so the card stays. Settings keeps the way in.

### What it says

- The three rows are the public board's own week (`GET community?route=board`). If it can't be read or is empty, the rows are left out and the reader's open row stands alone.
- The reader's row never shows a guessed rank or count. The host's report brings the first one.
- **Join** is the consent (ADR 0295), so it stands apart from signing in and under the notes saying what is published.

### What building it needs

- A count of days used, and whether the invitation ended, both kept on the device. No plugin route.
- A return from the provider that reopens the chat on **What goes public**, since signing in leaves the page.
- The refusal: `loadAccount` in `src/lib/account.ts` drops a failed sign-in's error today, so the app can't yet tell the reader they were turned away.
