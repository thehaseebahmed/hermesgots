# A restore copies a version forward, and Undo is a restore

**Superseded in its UI by [ADR 0232](0232-a-canvas-shows-its-page-and-the-host-keeps-its-versions.md)**
(2026-12-09): a canvas shows its page, always the latest, and the host's versions are its own record —
so no card previews a version, nothing restores one from the app, and no version is named. The host's
rule stands: a restore copies a version forward, Undo is a restore of the one before, and the
refusals are checked in that order.

[ADR 0113](./0113-a-canvas-is-its-bots-record-edited-only-through-its-own-session.md) made Undo a
pointer: the record moved back one version and the versions above it stayed stored but unreachable,
until the next write deleted them, since there was no redo. That was enough while Undo was the only way
back. A canvas's lane now draws every published version, and a reader who can see version 3 wants to
look at it and bring it back. On a pointer that means walking off everything above it, and the first
build afterwards deletes those versions for good.

A restore copies the version it names forward as the canvas's next version, carrying its page, the
tools it declared and its checks' flag, and marking `restored_from`. Nothing is deleted except by age:
the newest twenty versions are kept, as before. A restore is also a finished build in the lane, with no
request and no run, whose summary ("Restored version 3.") the next build's seed reads among the newest
builds. That way the bot is told the page came back, rather than finding it changed under it.

Undo is a restore of the version before. "Before" means before the version a restore stands for: an
undo of "version 9, restored from 3" restores the version under 3. Without that, two undos would
toggle between the same two pages.

A restore, and so an undo, is refused while a build is working on the canvas. The build was seeded
with the page it is changing and would publish over the restore. A restore of the version already
drawn is refused too, since it would copy nothing. The refusals are checked in that order of what
can never succeed first: the version drawn now (409), then a version no longer kept (404), then a
build at work (409), so a version that is gone says so whatever else is going on.

## Consequences

- Preview reads a kept version on its own route and draws it read-only. A canvas's data belongs to
  the canvas, not to a version, so a preview's page reads the same documents but cannot write them.
- Each undo adds a version, so a run of undos pushes the oldest kept versions out sooner than writes
  alone would. Walking back from twenty kept versions reaches about ten steps rather than nineteen.
  That is the cost of never losing what was walked off.
- The host says which versions it keeps: a canvas's answer carries `kept_from`, its oldest kept
  version, so the lane marks a version no longer kept from that answer rather than counting back
  from the current one.
- A restore is a line of the lane rather than a version's card, since it ran nothing to open. The
  line carries the Current tag while its version is the one drawn, as a card does. Its row in the
  host's builds names no session, and it is let go of once the version it made is no longer kept,
  so a run of undos does not grow the lane for ever.
- Undo and a restore answer with the canvas as it now is. The app asks with `?docs=none`, since the
  page's data is already on the device and a restore does not change it.
- An app from before this keeps its Undo. The host now answers it as a restore, so that app draws a
  new version number rather than the old one.
