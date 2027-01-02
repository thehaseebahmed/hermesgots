---
status: accepted
---

# The Community page is the leaderboard, and a day-three invitation can join it

**Amends [ADR 0295](0295-an-account-enables-firebase-push-and-the-leaderboard.md),** which kept the
board on the website and made the Community page's switch the only way to join.

Settings › Community held a switch and three totals, and sent the reader to a web page to see anyone
else. Few people who would like the board had a reason to find it.

**Settings › Community draws the live board.** It reads the public `GET community?route=board`, the same
answer the website reads, and opens on the reader. Someone signed in who hasn't joined sees everyone
else, since the board is public anyway. One row over the chart holds the reader's place, and
its sheet joins, renames or leaves. Joining publishes and leaving deletes, so each asks first rather than
sitting on a switch. Nothing changes on the server.

**A signed-in reader who isn't a member is asked once,** from the third day they send a message on this
device. The card stands in the bot's Chat after a finished reply and opens the climb
(`app/docs/specs/leaderboard-invite.md`). Joining there is the same consent as the page's own: what goes public
is said beside **Join**, and looking around joins nothing. **Not now** and **Join** each end the
invitation on that device. The days are kept on the device and sent nowhere.

Signing in still joins nothing, and signing out still leaves membership as it is.

## Considered options

- **A Leaderboard page of its own beside Community.** Rejected by the owner: one page holds both the
  board and the reader's place on it.
- **Invite people who are signed out too.** Rejected while the site's registration is invite-only: the
  climb would end in a sign-in that turns most of them away.
- **Draw every person's tower.** Rejected: the site serves 50, and a phone can show about seven that
  can be told apart and tapped. The list has the rest.
- **Carry the count of days between devices.** Rejected: it would put a record of use on the host for
  one card. A second device may ask again, unless the account has joined by then.

## Consequences

- A new member can wait up to five minutes for a tower after their host reports, because the site caches
  the board. The page says which of the two it is waiting for.
- The website stays the place for the top models and providers, and the page's header links to it.
