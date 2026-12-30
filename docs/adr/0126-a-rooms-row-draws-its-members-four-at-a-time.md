# A room's row draws its members, four at a time

A chat's row leads with the bot that answers it. A room has two to six members, and leading with the one
that happens to answer says the wrong thing: the row is a place several bots are in, and its second line
already lists their names. A list of names is slow to scan; the row's first slot is where the eye lands.

**So a room's row draws its members' own pictures**, in the order the Host seats them, each picture
inside the box a chat's disc takes rather than spread past it (ADR 0216): two pictures a line, four
cells. Where a member is left over, the count takes the last cell, so a room of five draws three
pictures and a `+2` chip in the row's muted tone. A rail draws one picture — the member the row is most
likely to answer as — because a 44px rail has a slot, not a width.

**What follows, and is accepted.** The pictures carry the roster, because the row's line carries what was
last said in the room (ADR 0136): the cluster is one named image — `role="img"` labelled with the members
it draws — so a screen reader hears who is in the room without the line giving up what was said in it,
and a cluster never becomes a list of unlabelled images. A row with no message to say yet still names its
members in its line, and there the cluster stays decoration and is hidden. A member whose bot this device does not hold has no picture:
it is counted in the `+N` rather than drawn as a gap or a placeholder face, so the count can say more
than the cluster shows for a reason other than length. And the cluster is bounded rather than scrolled —
four cells, filling the square a chat's disc takes, so a room of six and a room of four look different at
a glance and neither grows the row taller (ADR 0216).

## Considered and rejected

- **The answerer's picture, with a `+3` badge.** One face says "this is a chat with that bot", which is
  the sentence a room's row must not say.
- **A micro-grid of faces on the row's second line.** It competes with the members' names, and a 9px
  face is a coloured dot: it loses the one thing a picture is for.
- **A ring or a backing disc per face.** The bots are drawn as their art everywhere else in the app; a
  circle behind a character that is not round adds a second shape to explain, and the pictures' own
  transparency already separates them.
