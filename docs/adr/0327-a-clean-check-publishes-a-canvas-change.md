# A clean check publishes a canvas change

**Amends [ADR 0171](0171-a-canvas-is-checked-on-its-host-after-its-run.md)** (2026-12-24).

Every check posted its report to the bot as another turn, a pass included, and the build published
only when that turn ended. Drawing the page is quick: the checking step's own browser work took 0.4
to 0.75 seconds for ordinary pages on a 4-core cloud machine. The turn after it is a whole model run
with four screenshots to read, and after a pass there is usually nothing for it to do.

**A clean check of a change to a published page now publishes the draft at once.** Clean means:

- the plan filed tests, and every one passed;
- the page put nothing on its console in any of the four drawings;
- the build touches no widget;
- the canvas already has a published version.

Anything else keeps the report turn: a failing test, a console line, a plan with no tests, a widget,
and a canvas's first page, where looking at the screenshots is most of the check. The rounds and the
flags are unchanged (the rounds went from three to two in
[ADR 0328](0328-a-stuck-canvas-build-is-picked-up-again.md)), so a fix that then checks clean
publishes without a further turn too.

A check used to keep the console of its first drawing alone. It now keeps what any of the four said,
each line once, because a tablet-only or dark-only error would otherwise publish unseen.

A request sent while the check runs is still the build's next turn, so the build waits for it.

## Considered and rejected

- **Skipping the turn after every pass.** A first page and a widget are judged by how they look, and
  no test reads that.
- **Publishing, then letting the bot look.** The reader could see a page change twice for one ask,
  and Undo would step back half of it.

## Consequences

- Nobody looks at a clean change's screenshots before it is live. A layout fault that no test covers
  and that logs nothing reaches the reader; Undo takes it back.
- The bot must save the canvas memory and write its summary before its turn ends, since it may get
  no other. The guide says so.
