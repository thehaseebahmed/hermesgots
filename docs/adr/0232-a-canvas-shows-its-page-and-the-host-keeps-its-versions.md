# A canvas is its page and its chat, and its page is always the latest

**Amended on one point:** a new version loads out of sight while the version drawn before it stays on
screen, and takes its place once it has drawn, or after ten seconds however far it got (`CanvasPage`
in `app-next/src/components/canvas-frame.tsx`). For that moment the page on screen is the one before
the latest. The rest stands.

A canvas is two things a reader uses: its page and its chat. The page is the canvas, the thing made,
ticked and read; the chat is how it is changed. Everything else the host keeps about a canvas is the
host's own record of how the page got there.

[ADR 0177](0177-a-restore-copies-a-version-forward.md) made that record a reader's too. The lane drew
every published version as a card, a card offered Preview, the page drew a previewed version where
the latest would be, and Restore copied it forward. It was a version browser bolted onto a page: the
reader had to know what a version was before they could undo a change, the lane's history grew a
control per version, and a phone spent two screens on a page that had one state.

**A canvas shows its page, and the host keeps its versions.** The page is always the latest the host
holds; the app draws no other. The host's versions stay its own record — published by builds,
restored, updated from the Gallery, pruned by age — and nothing in the app names one. This supersedes
ADR 0177's UI: no card previews a version, no bar says one is being previewed, and nothing restores
one from the app. The host's routes are unchanged, so an app from before this reads and restores as
it did.

The app says what happened without numbers:

- A build's card says `Published`, its check's flag, and `Details`, which opens the build's run. A
  build that published nothing still says `Answered`.
- A restore is a line of the lane's, `Restored`; an update from the Gallery is `Updated from the
  Gallery`. Neither names the version it made, nor the store version it took.
- A canvas's tile says the bot and its age; its head says the bot and the state the canvas is in. No
  `v3`, no `Version 3`, and no `version` in user-facing copy.

`hasVersion` stays, read as the one question it answers: is there a page. A canvas with no page still
opens on its chat on a phone, and its tile still says it is being built. Internally, a page's
compiled CSS and the frame's key stay keyed by the version they were read for, since that is what
holds a redraw to the document it belongs to.

## Considered and rejected

- **Keep Preview but drop the numbers.** It is the version browser again: a card that previews, a
  bar that leads back, and a reader who has to learn that the page they are reading is not the page
  their canvas is. If a kept version is worth reading, the host's record is where to read it, not the
  canvas's screen.
- **Keep Restore, hiding Preview.** Restore is only useful on a version the reader picked; with no
  picker it restores the one before, which is Undo by another name — and Undo was already gone from
  the head (ADR 0130) for the same reason.
- **Mark each card "Version 3" but keep the lane's shape.** The number is the thing that made the
  lane a history rather than a log of work, and every card then needs a rule for what a version
  means. The lane draws builds, which are what a reader asked for.

## Consequences

- The lane is shorter: a published build's card and two kinds of line, with no Preview column, no
  Current tag and no "no longer kept" line. The host's `kept_from` still rides the record and no
  screen draws it.
- `src/lib/canvas-preview.ts` is deleted, with the preview state it held, and the store's
  `readCanvasVersion` and `restoreCanvas` wrappers in `canvases.ts` with it. The host's routes are
  left alone, so `hermes.ts` keeps the clients that reach them, and `undoCanvas` keeps its wrapper
  for the host's route and the offline queue's own test.
- A reader who wants an earlier page has the host's record — and, where builds are on, the build's
  own run, which is what its card's `Details` opens.
- `pnpm e2e canvas` asserts that the list, the head and the lane draw no version text, so a number
  creeping back into any of them fails the sweep.
