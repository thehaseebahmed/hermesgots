# A stuck canvas build is picked up again, and a check gets two rounds

**Amends [ADR 0171](0171-a-canvas-is-checked-on-its-host-after-its-run.md)** (2026-12-24).

A build moves on only when Hermes's `on_session_end` reaches the plugin. A restart, a crash or a run
the host dropped never sends it, and the canvas said "Building the page" or "Checking the rendered
page" for good, with nothing for the reader to do but wait. And a check whose report found something
cost a whole model run per round, for up to three rounds, while the lane said "Building the page"
again as if the build had started over.

**A working build with no sign of a run for ten minutes is picked up again** (`builds.sweep`, once a
minute on every served home). No sign means no live run for its session in the API server, nothing
queued for it in the outbox, no check under way in this process, and no model call, run start or step
change in the last `STUCK_MS`. One stuck checking or publishing publishes its draft, as a check that
couldn't run does. Any other is queued one turn on its own session telling the bot its run broke off
and to carry on from the draft, and says "Picking up where it stopped"; the build's `healed` count
(schema 103) makes that once. A build that sticks again fails with "Its run stopped without
finishing" and keeps its draft, so Try again carries on from it. A build with a turn already queued is
never stuck, since that turn is what moves it next. A plan waiting for the reader is never stuck.

**A check gets two rounds, not three**: a check and one look at its fixes. Drawing a page takes under
a second (ADR 0327); the rounds' cost was the runs between them.

**A build says where it is and since when.** After a check, its run says "Fixing what the check
found" and its next check "Checking the fixes"; the open build carries `since`, when it entered its
step, and the app's History row says how long it has been there.

## Considered and rejected

- **Failing every working build when the plugin starts.** Another process serving the same store
  could be running one; the run table and the quiet window tell a dead build from a live one.
- **Publishing a build whose run vanished mid-build.** Its draft may be half written; carrying on
  finishes it, and a failed build keeps it for the next request.
- **Failing a stuck build at once.** The reader then has to notice and press Try again for what one
  more turn usually finishes on its own.
- **Carrying on for as long as it sticks.** A build whose runs keep dying would loop for good.
