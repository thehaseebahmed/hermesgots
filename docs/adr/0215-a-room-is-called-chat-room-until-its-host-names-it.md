# A room is called Chat room until its Host names it

A room's name is the Host's field, and the app writes it when the room is made, because the create call
needs one and nobody typed it (ADR 0125). What the app wrote was the seats' own names, in the order they
were picked: `Ada, Hermes`. The room's bar then drew the same roster twice — the name it was given, and
the line under it that says who is in the room — and every row that named the room, in the Chat list, in a
bot's list and in the share sheet, said the roster again.

**So a room is made under one name, `Chat room`, and a name the Host holds of its own is what every
surface draws instead.** A rename through the room's menu is still the Host's (ADR 0122), and a Host that
names a room itself already reads that name here, since the name is read from the Host's record and never
derived on the device. The roster keeps the places it can be read without being the name: the bar's line
under the title, the faces on the row, and the members line a quiet row draws in place of words. Rooms
made before this keep the name they hold — the app does not re-derive a name on a read, and telling a
roster name from a chosen one is not a thing the record can say.

**What follows, and is accepted.** Two rooms made from now on are called the same thing, so telling them
apart rests on their faces and their last words rather than their titles, and a search in the Chat list no
longer finds a room by who is in it. The alternative — keeping the roster as the Host's name and hiding it
on the bar alone — was rejected because the name is one field read by every surface: the row and the share
sheet would still repeat the roster, and one room would be called two things.

## Considered and rejected

- **The bar hides the roster's name, and the row keeps it.** One room, two names, and the duplicate the
  change exists for survives in every list.
- **A name derived from the roster on the device, stored on the row.** A second place the name lives, to
  disagree with the Host's own, and a migration for a string the Host already holds.
- **Renaming the rooms already made.** A write per room on a read's behalf, for a name the user did not
  ask to change.
