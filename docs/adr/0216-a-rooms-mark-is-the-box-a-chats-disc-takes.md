# A room's mark is the box a chat's disc takes

[ADR 0126](0126-a-rooms-row-draws-its-members-four-at-a-time.md) drew a room's members overlapped by
8px, left to right, and stopped at four pictures with a `+N` chip after them. The cluster's width
therefore grew with the roster: 32px for two, 40 for three, 56 for four, plus the chip. A chat's disc
takes 40px, so in the one list that holds both, a room's title started further right than every chat's
under it, by 16px at four members — and the wider the room, the further out its words began.

The same shape reached the room's own bar, from the other end: it stood the answering bot's face in the
slot, the one thing ADR 0126 refused for the row, so a room of three bots opened with the face of the
bot that happened to answer while the line under it named the others.

**So a room's mark is a 40px square holding the members' pictures two a line**, at 20px each, four
cells: two pictures for a room of two, a 2×2 for three or four, and where members are left over the
count takes the fourth cell rather than standing outside the cluster, so a room of five draws three
pictures and a `+2`. The mark's width is the disc's width whatever the roster, so every row in a list
starts its words on one line. **And a room's bar wears the app's own room glyph**, in the 40px disc a
project's bar wears its own, rather than the cluster: a bar is one screen's, the line under its title
names the members already, and the bar's slot is where the app says what kind of screen this is.

**What follows, and is accepted.** A room of five shows one picture fewer than ADR 0126 drew, so the
count can say `+2` where it used to say `+1`; the pictures sit edge to edge rather than overlapping,
since two 20px pictures are exactly the box's width and the wrap is the whole of the composition. A room
whose members this device holds one picture each for still draws a 2×2, which is taller than the old
row of faces — it is the disc's height, and the row's mark column was always 40px tall. A room's bar and
its row therefore wear different marks, which is the one place a room is drawn two ways: the row says who
is in it, the bar says what it is, as a project's does.

## Considered and rejected

- **The old overlap, scaled down to fit 40px.** Four pictures in one line inside 40px is 12px of art
  each, or a face two thirds covered: the picture stops being a picture.
- **A cluster 40px wide and never taller.** Two faces a room of four cannot be read as four.
- **The bar keeps one face, and the row keeps the cluster.** One room, two marks, and the bar would go on
  saying "this is a chat with that bot", which is the sentence ADR 0126 exists to stop a room's row
  saying.
- **Letting the mark overflow its column, aligned left.** The words of every room row would start at a
  different place from every chat's, which is the misalignment this change removes.
