# Rooms

A room is one chat with two to six bots on one host. The Rooms place lists the rooms that seat the current bot; a room reads like a thread, with each member's reply under its own name and colour. A new room is a blank page with a seat pill: the first send creates it. Every frame says whether it works today, is new in the app, needs plugin work, or is for later.

- **Screen:** `RoomsScreen` in `src/components/rooms-screen.tsx`
- **Stories:** `Redesign/Screens/Rooms` in `src/components/redesign-screen-rooms.stories.tsx`
- **The place:** `useRoomsPlace` in `src/screens/rooms-place.tsx`, drawn from `src/components/room-parts.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's
`start`, the moment's tag, then the device it was drawn on where it matters (no device means a
phone). `scripts/test-redesign-screens.tsx` reads this list.

### The list

- **Rooms** · `list` · New in the app
  Heading Rooms with a 44 px New room button, then Pinned and the rooms by recency: the member box, the title, and who is answering, else the last message, else the members' names in roster order.
- **Rooms** · `list` · New in the app · desktop
  The same list with New room in words beside its icon.
- **Loading rooms** · `loading` · New in the app
  Skeleton rows while the device's copy of the rooms is read.
- **No rooms yet** · `empty` · New in the app
  The member box, No rooms yet, Put two to six bots in one chat, and New room.
- **A room needs you** · `needs` · New in the app
  A blue dot on the room that waits on you, and the place line says 1 need you.
- **Host without rooms** · `norooms` · Works today
  A host whose plugin offers no `rooms_write`: the empty state with no New room.
- **Hold to select** · `select` · New in the app
  Hold a room, or right-click it, to pick it; then a tap picks or drops a room. The selection bar holds the count, Archive (Unarchive when every pick is archived) and Disband, which asks once for the whole pick and is greyed where a host can't disband. Disbanded rooms leave the list at the press and any a host refused come back, said once. Lineup's list picks across bots, each room written as the bot it opens on.

### A room

- **Just created** · `created` · New in the app
  The room's default name, Chat room, an empty transcript, and who is in the room on the composer's edge.
- **Transcript** · `room` · New in the app
  Your words in the bot's soft wash on the right. Each member's reply under a 22 px coin and its name in its colour, beside a 3 px rail.
- **Transcript** · `room` · New in the app · desktop
  The list stays as a 360 px lane beside the open room.
- **A member is answering** · `working` · New in the app
  The working ring on Courier's coin in the header, Courier is answering… at the end of the transcript, and Stop in place of Send.
- **Stopped** · `stopped` · New in the app
  The host's notice that the room was stopped, as one centred muted line.
- **Files** · `files` · New in the app
  Files under the message that carried them, opened in the Previewer through signed links. Only where the host offers `room_media`.
- **Can't send** · `closed` · Works today
  The host's `canSend` is false: This room can’t be written to, in the composer's place.
- **Offline** · `offline` · New in the app
  The transcript the device kept, read only, and Can’t reach this room’s host.

### Waits

- **An approval** · `approval` · New in the app
  The member's command docks in the box with Don’t allow and Allow once, the two answers the host's approve takes.
- **A question** · `question` · Needs plugin work
  The member's question and its choices. Drawn only where the host declares `rooms_questions`.

### A new room

- **New room** · `new` · New in the app
  The blank page with no one picked: the seat pill and Say what the room is for.
- **One bot picked** · `new-one` · New in the app
  The current bot is picked; a send opens the seat sheet, since a room seats two at least.
- **Who's in the room** · `new-picks` · New in the app
  The seat sheet: the host's bots with a check in each one's colour, 2 to 6 bots on one host, and a full-width Done.
- **Host gets set up** · `new-setup` · Works today
  A bot the connection doesn't seat yet stays pickable with the amber line Host gets set up on create.
- **Create refused** · `new-refused` · New in the app
  The host's own words on the composer's edge, and your words kept in the box.

### The room's menu

- **Room options** · `menu` · Works today
  Pin, Archive, Rename and Disband. No member editing and no room picture: the host keeps neither.
- **Disband** · `disband` · Works today
  The destructive confirm: the room and its messages go for every member.

## Measures

- A list row is 64 px: a 40 px member box (2×2 coins, `+N` in the fourth cell past four members), the title, and one muted line: the room's glance (who is answering, else the last message), or the members' names where it has none.
- A member reply: 22 px coin, the name in the bot's colour, a 3 px rail in the same colour. Consecutive replies by one member share one name line.
- A notice is one centred 13 px muted line.
- At most 8 files a message.

## Rules

- A room seats 2 to 6 bots on one host, and its roster can't change after it is made.
- The `@` button inserts a member's handle. The Host answers a message that mentions members with only those members, one that mentions `@all` or `@everyone` or no one with every member (Hermes `gateway/hosted_room_discussion.py`, `resolve_mentions`, checked 2026-12-23).
- A message you send lifts out of the box into its place once the host has it, as a chat's does (DESIGN.md), and brings the room to its end. History and members' replies take their places still.
- A row's second line is the plugin's glance at the room (ADR 0307): "Ada is answering…" while a member works, else "Ada: …" or "You: …" for the last message, else the members' names. The last message is looked for in the newest 256 rows of the room's log, so a room whose last 256 rows are all steps and settles names its members. A plugin older than 0.162.0 sends no glance, so its rows name the members.
- The question card waits on the Host declaring `room_member_questions`. Hermes main doesn't declare it (checked 2026-12-23), so the card draws nowhere yet.
- The read mark is the newest host sequence this device drew, kept on the device.
- Not drawn, because the host doesn't give it: a member's steps while it works, roster editing and a room picture (future).
