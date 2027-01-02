# Lineup, in full

Lineup is the app's default layout: every bot's work in the same places, with no bot switcher.
Spotlight is the one-bot layout the screen specs describe. ADR 0309 says why it is a layout.

- **Screen:** `LineupScreen` in `src/screens/lineup-hub.tsx`, with a `src/screens/lineup-*.tsx` for
  each place
- **Stories:** `Redesign/Molecules/Lineup` in `src/components/redesign-lineup.stories.tsx`

The rules every screen shares are in [DESIGN.md](../DESIGN.md). This file holds what Lineup changes.

## The layout

- Settings, Appearance, **Layout**: Spotlight or Lineup, kept on this device. Lineup is the default;
  one bot hides the row and stays in Spotlight.
- No bot card, header coin or rail face. The name Gots, as plain text, heads the sidebar and the phone's menu
  and, smaller, the rail, and a press goes to Bots. Lineup keeps its own arrangement of the places.
- The first place is **Bots**; every other place keeps its name.
- Opening anything takes its bot's colours and face. Back returns to the list it was opened from.

## The places

- **Bots:** one row a bot, its main chat's last words and time. Tap to resume it. **New
  bot** is the plus at the right of the header. There is no box here.
- **A bot's chat:** the bot's big coin stands at the top as in Spotlight, its name or what it is doing
  under it. The coin opens its profile; with no Roster here, holding it does nothing.
- **Threads:** every bot's threads. The bot's face stands where the kind's icon stood; in the
  sidebar, which mixes kinds, the face wears a small kind badge.
- **Code:** every session and project. Each Code row has one line under its title: `<project> - <status>` while it works or needs you, and `<project> - <worktree>` in every other band. A working row is Spotlight's, with the bot's coin and the
  spinner as its picture; once its to-do list is read the two trade places, the spinner growing into the step ring
  and the coin shrinking into the corner. A row that already holds its list when it draws (returning from the
  session) shows the ring at once, with no trade. The send button offers only the project's bots, and has no
  fan where there is one. The box starts a session where it stands, with no full start, so a project with
  two or more repositories has a second chip beside its own to pick them. A face whose own repositories differ from the
  chip's switches the box to that bot, and the words wait for a second tap.
- **Routines, Research, Canvas, Shelf, Rooms, Projects:** the same groups and order as one bot's
  page, over all of them. A thing two bots on one host share shows once. A shelf is a host's, so its first
  bot reads it.
- **Meetings:** recording asks for no bot. Stop pauses it and **Who writes it up?** lists the bots,
  greying one whose host can't transcribe. A pick ends it; closing the list carries on recording.

## The send button

- It wears the picked bot's face. Tap sends; hold fans the others out around it, and letting go on a
  face sends to that bot. With nothing typed, it only switches.
- Before the first pick it is a plain arrow, and a tap opens the fan.
- The fan holds fifteen. **+N** opens the rest in the same circle, and past fifteen its last seat opens a list.
- A picked model or skill the new bot lacks goes back to that bot's own, and the words go on the
  first tap.
- The mic is heard by the picked bot's host. With none picked it asks **Talk to…**; Local
  Transcription needs no bot.
- The fan is a menu to a keyboard and a screen reader.

## Away

- A bot whose host is away is grey. In the fan it sinks under the finger and can't be picked. The line
  under the title says which host is offline.
- With every host away, everything the device keeps still shows, under "All bots are offline", and no
  place says it is empty.
