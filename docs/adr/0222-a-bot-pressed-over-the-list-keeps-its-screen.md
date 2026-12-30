# A bot pressed over the list opens its chat, and its door keeps the screen it was pressed on

[ADR 0211](0211-a-bots-door-opens-only-the-hosts-chat.md) made every tile over the Chat list a link to
`/b/<bot>`, the bot's doorway, which opens that bot's **Main**. Living with it at a width that draws the
list and its item side by side showed what that address costs the screen it stands on:

- Pressing a tile emptied the screen. A doorway is not a chat's address, so the shell claimed no list
  beside it: the Chat list left its lane, the item lane held nothing while the door read the Main and
  asked the host, and then the two panes were built again at `/c/<main>`. A row pressed in the list —
  a chat's own address — kept the lane, the chat, and the fade. Measured at 1280px, a row press kept the
  lane on every frame; a tile press lost it on 90 frames of 102.
- A bot whose host names no Main had nowhere smooth to land at all. Its door stays where the address is
  (ADR 0221), and that address had no list beside it and drew nothing until the ask answered, so the
  reader who pressed a face was handed an empty pane and lost the list behind it.

**The decision: a tile opens the chat, and only a bot with no chat to open reaches the doorway; a door
that is reached stands beside the Chat list and draws itself from the press.**

**A tile opens the Main's own address where this device holds one.** The door's own landing for a Main
the device holds is that chat's address — the address was the only thing between the press and the
chat, so the press goes there directly. The strip already reads each bot's Main (its dot is that chat's
news), so the tile and the dot cannot disagree about which chat they mean. A bot whose Main this device
holds none of is still its doorway's: the strip knows no chat to open, and the door is what asks the
host for one.

**A door stands beside the Chat list.** At a width with room, `/b/<bot>` is the Chat list's item as New
chat and New room already are: the list keeps its 412px lane, nothing of its rows is marked, and its bar
is not on screen twice. What it opens is the bot's door, and the pane's item is the bot, so the chat it
replaced fades out under it like any other item's. Under Bot Chat v1 nothing changes: the door stands
beside that bot's own **Side Chat List**, as it always has.

**The door draws itself from the press.** It waits for the bot's own row — a profile, which is one read
of this device — and no longer for its answer, so the item lane beside the list is never empty while the
Main is read and the host asked. The sentence the door says is earned by that answer: while the ask is
out it says *Asking this bot's host for a chat.*, and only a settled door that found no chat says *This
bot's host couldn't make a chat.* with *Try again*. A reader who pressed a face on their way into a
conversation is told what the app is doing rather than what it has not managed.

## What this costs, said plainly

- A bot whose Main this device holds sends its press to a chat's address, so the door's *Try again* is
  not on that path. It never was: a held Main lands the chat on the door's own first read.
- A door stands beside the Chat list whatever address brought the reader there — a typed link, Home, a
  notification, or the way back out of the bot's settings — as New chat and New room already do. It is
  the one screen under this layout a reader did not open from the list that still draws the list as its
  lane, and its bar therefore offers no way back onto it: which list stands beside a screen is the
  address's to say, not the press's (ADR 0182).
- The frame-by-frame claim is an e2e one. What a pane keeps across a press is a browser's business — a
  render has no lane width and no frame — so it is measured in `scripts/e2e/chat.mjs` and not in the unit
  or component tiers (ADR 0019).

## Alternatives considered

- **Hold the previous route's element while the doorway resolves.** Rejected: React Router hands a pane
  one element per address, and keeping the last is a second router on top of this one for a press that
  needs no routing at all.
- **Give `/b/<bot>` the Chat list's lane and leave the door drawing nothing until it settles.** Rejected:
  that fixes the lane and keeps the empty pane — the half of the fault a reader sees first.
- **Make the door mint a chat of its own when the host names none.** Rejected by ADR 0211 and ADR 0221
  still: the app cannot make the bot's Main, and a chat it made would not be the bot's conversation.
- **A skeleton in the door's place while the bot's own row is read.** Rejected: the row is one local read
  of a frame or two, and a bar that cannot name its bot yet is the same blank screen with more parts.
