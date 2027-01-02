# Screen specs

One file per screen of the app. Each lists the screen's moments (the states a design shows),
then the measures and rules its design board set. The rules every screen shares are in
[DESIGN.md](../../DESIGN.md); read that first. Lineup, the layout that shows every bot in these screens,
is [lineup.md](../lineup.md).

| Screen | Spec | Storybook |
| --- | --- | --- |
| Setup | [setup.md](setup.md) | `Redesign/Screens/Setup` |
| Header and Roster | [header.md](header.md) | `Redesign/Screens/Header and Roster` |
| Chat | [chat.md](chat.md) | `Redesign/Screens/Chat` |
| Threads | [threads.md](threads.md) | `Redesign/Screens/Threads` |
| Bot profile | [profile.md](profile.md) | `Redesign/Screens/Bot profile` |
| Menu and sidebar | [menu.md](menu.md) | `Redesign/Screens/Menu and sidebar` |
| Projects | [projects.md](projects.md) | `Redesign/Screens/Projects` |
| Code | [code.md](code.md) | `Redesign/Screens/Code` |
| Routines | [routines.md](routines.md) | `Redesign/Screens/Routines` |
| Automations | [automations.md](automations.md) | `Redesign/Screens/Automations` |
| Meetings | [meetings.md](meetings.md) | `Redesign/Screens/Meetings` |
| Research | [research.md](research.md) | `Redesign/Screens/Research` |
| Canvas | [canvas.md](canvas.md) | `Redesign/Screens/Canvas` |
| Previewer | [previewer.md](previewer.md) | `Redesign/Screens/Previewer` |
| Calls | [continuous-talk.md](continuous-talk.md) | `Redesign/Screens/Calls` |
| Host STT setup | [speech-setup.md](speech-setup.md) | `Redesign/Screens/Host STT setup` |
| Host STT practice | [host-stt-practice.md](host-stt-practice.md) | `Redesign/Screens/Host STT practice` |
| Dictation | [dictation.md](dictation.md) | `Redesign/Screens/Dictation` |
| Hosts and agents | [hosts.md](hosts.md) | `Redesign/Screens/Hosts and agents` |
| AI Dictation setup | [ai-dictation-setup.md](ai-dictation-setup.md) | `Redesign/Screens/AI Dictation setup` |
| Rooms | [rooms.md](rooms.md) | `Redesign/Screens/Rooms` |
| Search | [search.md](search.md) | `Redesign/Screens/Search` |
| Marketplace | [marketplace.md](marketplace.md) | `Redesign/Screens/Marketplace` |
| Usage | [usage.md](usage.md) | `Redesign/Screens/Usage` |
| Community leaderboard | [community-board.md](community-board.md) | `Redesign/Screens/Community leaderboard` |
| Leaderboard invitation | [leaderboard-invite.md](leaderboard-invite.md) | `Redesign/Screens/Leaderboard invitation` |

## How a moment is written

Under `## Moments`, each frame is one line and its note is indented under it:

```md
- **At rest** · `rest` · New in the app · 3 bots · tablet
  Three floating buttons and no words.
```

In order: the story's name in bold, the screen's `start` in code, the fact tag (Works today, New
in the app, Needs plugin work or Future), then the bots it draws and the device it was drawn on,
when the frame sets them. No device means a phone. A moment drawn on several devices has one line
for each, with the same `start` and tag.

`scripts/test-redesign-screens.tsx` reads these lines through `scripts/screen-specs.ts`. It fails
when a moment has no story, a story starts somewhere no spec lists, or a story's name or tag differs
from its moment's line, and it throws on a line in another shape. So when you add, rename or retag
a moment, change the spec and the story together.
