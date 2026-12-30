# The bar's picture is a door, and the title under it has room

**Amends [ADR 0196](0196-a-conversations-bar-is-one-head-and-one-line.md)** where it drew the head
only where no list stands beside the screen, and says nothing new about the line under the title,
which stays the one rule that record set.

## Context

0196 made the picture at a bar's start one 40px box, and drew it only where no list stood beside the
pane: a list already draws the bot's face, so a face beside it was said to be the same face twice.

Living with it showed the cost. The Chat list and Code's list stand beside a chat on every tablet and
laptop, so the bar a reader actually meets there draws no face at all — and the face is the only thing
in the bar that says *which bot* this thread is, now that the same list holds every bot's chats. On a
phone, where the list is the screen, the face is drawn; on the laptop it is not. A reader moved
between widths and the one identity mark in the bar appeared and disappeared.

The bar had no way into the bot either. A chat's title leads to the bot's settings, and a session's
opens its Edit sheet, so the one thing the picture is of — the bot — could not be opened from the bar
that draws it.

Separately, the block that answers the title press lit up under a thumb as a rounded rectangle whose
background sat flush against the first letter and the first pixel of the line under it: the words
touched the edge of their own highlight on the left, and no amount of empty space to the right of a
short title covered for it.

## Decision

**The head is drawn at every width on a chat's bar and on a code session's bar, and it is the press
onto the bot's profile.**

- **One door, on the bar's own box.** `ChatHeader` takes `onHeadPress` and the `headLabel` a reader
  hears. With a press the box is the bar's 44px target with the picture at 40px inside it, overhanging
  the row's gaps by the 2px the target adds on each side, so the picture stands where a bar with no
  door stands it; it is hovered and ringed the way the list's own face door is (`BotTitle`). With no
  press it is 0196's plain 40px picture, so the room bar and the bot door keep what they had. The
  picture inside a door is `aria-hidden`: the button already says *Open Nova's profile*, and a
  character's own name under it would be the same control announced twice.
- **The door leads where that screen's title leads.** `useChatBar` answers it: the profile drawer over
  the screen from 1024px where the screen draws one, else the bot's own address (ADR 0219). A bot this
  device cannot call keeps the address, and a bar with no bot id draws a picture with nowhere to go.
- **Both screens always pass it.** `routes/chat.tsx` no longer drops `head` when a list stands beside
  the pane, and `NextChat` mounts the profile drawer for any chat of a bot rather than for its Main
  alone, since the face now opens it from a chat and from a session alike.
- **The pressable title block keeps 8px of room inside its background and pulls the same 8px back off
  its left margin.** The words stand exactly where a bar with no press stands them — the row's own
  12px gap from the picture — and the highlight has air around both lines instead of ending on the
  first letter. The measure is the one `BotTitle` and the message's state row already use.

## What was rejected

- **The caller draws the door.** Each screen wrapping its own `<Bot>` in a link is simpler in the bar
  and puts the disc, its hover and its ring in two callers free to drift, which is the fault 0196 was
  written for.
- **The face only from the laptop width.** The phone already drew it; a rule that turns it off under
  1024px would take it from the screens that meet it most, where the list is not beside the pane.
- **The face leading to the bot's address at every width.** From 1024px that takes the pane and the
  thread behind it, while the same press on the name beside it opens the drawer over the chat.
- **Room on the title block only where there is no picture.** The padding belongs to the press, not to
  what stands before it: a block with no press draws no background and needs none.
- **The frosted icon plate (`HEADER_ICON_BUTTON`) behind the face.** That plate exists so a glyph alone
  in a corner has something to sit on (ADR 0189); a face brings its own colours and would wear a halo
  it does not need, and the app's one other face door — the chat list's `BotTitle` — draws none.

## Consequences

- The bot's face appears twice on a laptop — in the list's rows and in the bar — and the bar's is the
  only one that is a control.
- The door's 44px box reaches 2px past the picture on either side, into the row's 12px gaps, so the
  control before it keeps 10px of air rather than 12.
- A code session's bar is now a way into its bot's profile, which it had no route to before.
- The bar's middle loses 8px of usable width on either side of a pressable block; a long title cuts
  8px earlier on its right, where the block's own padding takes it.
