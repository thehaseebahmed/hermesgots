# Community leaderboard

An interactive chart in the existing Community leaderboard, not an invitation or a separate entry point. This storyboard uses example data and is not wired into the app or the public site.

- **Screen:** `CommunityBoardPreview` in `src/components/community-board-preview.tsx`
- **Stories:** `Redesign/Screens/Community leaderboard` in `src/components/redesign-screen-community-board.stories.tsx`

## Moments

- **Just you** · `solo` · New in the app · phone
  One tower, one token scale across all three periods and a model breakdown, without a rank or placeholder opponents.
- **Around you** · `community` · New in the app · phone
  The board opens on You. Pick a neighbor, change period, switch to the ranked list, or return to yourself.
- **Awaiting first report** · `pending` · New in the app · phone
  Signed in and opted in, but not plotted until the host reports. The other members are still explorable.

## Rules

- With others on the board, each period uses a shared zero-based scale for that period’s towers. Round the largest visible total up to the nearest 5,000 tokens and show that ceiling above the chart. Changing the selected person does not change the scale. On period changes, compare token totals and axis labels, not heights alone.
- If you’re ranked in the selected period, the chart opens on you. Selection follows the same person through period changes when they're present. The list and model breakdown reflect that same selection. **Back to me** remains in the same place.
- Alone, the chart shows just your usage, without a rank or invented peers. All three periods share one scale, set by the largest of them, so the tower’s height shows more or less use as the period changes. The tower can still turn.
- Awaiting a first report is not a zero or an opt-out. There’s no personal tower or rank until a report arrives. Signed in without opting in is a separate state; the existing consent path would remain separate from this chart.
- Tapping a tower or choosing a person in the controls selects it; the list is a text alternative. Reduced motion removes the spring travel and hopping.
