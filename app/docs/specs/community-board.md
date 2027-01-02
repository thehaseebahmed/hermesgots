# Community leaderboard

Settings › Community: the live leaderboard, then the reader's own place on it. It is offered only while an account is signed in (ADR 0295).

- **Live:** `CommunitySettings` in `src/components/community-settings.tsx`, which reads the board and the reader's standing (`src/lib/community.ts`) and hands them to `CommunityPage` in the same file
- **The chart:** `LeaderboardBoard` in `src/components/leaderboard-board.tsx`, over the climb's engine in `climb-stage.tsx` and `src/lib/leaderboard-climb.ts`. It loads with the page
- **Screen:** `CommunityBoardPreview` in `src/components/community-board-preview.tsx`, the same page over sample people
- **Stories:** `Redesign/Screens/Community leaderboard` in `src/components/redesign-screen-community-board.stories.tsx`

## Moments

- **Just you** · `solo` · New in the app · phone
  The reader is the only one on the board: one tower, one token scale across all three periods and a model breakdown, without a rank or placeholder opponents.
- **Around you** · `community` · New in the app · phone
  The board opens on You. Pick a neighbor, change period, switch to the ranked list, or return to yourself.
- **Not joined yet** · `visitor` · New in the app · phone
  Signed in but not a member: everyone else's towers, then the switch that joins and what joining shares.
- **Awaiting first report** · `pending` · New in the app · phone
  Joined, but not plotted until the host reports. The other members are still explorable.
- **Fifty people** · `crowd` · New in the app · phone
  The seven people around the picked one, on a scale fitted to them. The list has everyone.
- **Can’t read the board** · `failed` · New in the app · phone
  The board couldn't be read: it says so with Retry, and the reader's place, totals and name stay usable.

## Rules

- **Live data only.** While the board is read, a skeleton stands in its place; a failed read says so with **Retry**. Sample people are for Storybook.
- **The scale fits the towers drawn:** the largest of them, rounded up to 5,000 tokens, shown above the chart. When one person is the whole board, all three periods share one scale, so their tower shows more or less use as the period changes.
- **At most seven towers** stand at once, around the picked person, because more can't be told apart or tapped on a phone. The list has everyone the site serves, which is 50. On a longer board the scale follows the towers drawn, so picking someone far away can change it; on a board of seven or fewer it never does.
- **The smallest tower is 24 px of the tallest's 760,** so it can be seen and tapped. Its numbers stay exact.
- The chart opens on the reader, or on the leader when the reader has no tower. The picked person stays picked through a change of period and between Towers and List. **Back to me** returns.
- A period with one person shows no rank.
- **A member with no tower is told why:** awaiting the first report, a report the board hasn't caught up with (the site rebuilds it every five minutes), nothing counted in this period, or below the top 50. None of them is drawn as a zero.
- **Join the leaderboard** and what it shares stand under the chart. A member has the switch, the name and, where no tower says them, their totals. Leaving is always here.
- The header's link opens the public page, which also ranks models and providers.
- The world is hidden from a screen reader; the people buttons, the list and the breakdown say the same. Reduced motion removes the spring travel and the hopping.
