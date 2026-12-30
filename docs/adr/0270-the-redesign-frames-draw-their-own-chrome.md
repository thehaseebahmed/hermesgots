# The redesign's frames draw their own chrome

The Redesign section of Storybook (`app/src/components/redesign/`) builds the switcher boards as live
frames: each Screens story is a phone, tablet or desktop drawn at its real size inside the canvas,
started at one moment of a board. Those frames are a proposal to be looked at beside the app, not
screens the app ships, and two things keep them off the app's own primitives.

- **A frame is not the viewport.** `Popup` picks a bottom sheet or a side drawer from the window's
  width (`usePopupDrawer`), and it, `ConfirmDestructive`'s `AlertDialog` and the app's sheets portal
  to the document's body. In a 390 px phone frame inside a 1280 px canvas they would open as a
  desktop drawer over the whole page, outside the frame they belong to. A sheet, a confirmation or
  a scrim in a frame has to be drawn inside the frame.
- **Some of the chrome is the design under review.** The floating header with the face, the bot
  card that opens Roster and the places row are what the boards change. Drawing them with
  `ChatHeader` or the sidebar the app has today would show today's app, not the proposal.

**The decision: the redesign's frames draw their own sheet (`BottomSheet`), their own yes-or-no
question (`AskOnce`), their own bar, settings rows and cards, inside the frame. It is exception E12 in
`.agents/skills/component-ux/references/deviations.md`.** Everything the frames can take from the app
without leaving the frame, they take: `ui/spinner` for a working mark, `SearchField` for a search,
`ui/switch`, `Banner`, the app's tokens and `lib/press-hold.ts`'s `HOLD_MS`. The app's written
measures still hold inside a frame: 44 px taps, a 32% black scrim, no chevrons on settings rows, and
a settings row's title over its value.

Two rings stay animated by hand, as E5's pull-request icon does: the Coin face's working ring and the
place icon's ring in the sidebar report a bot's state, they are not loaders.

**This holds only while a frame is a proposal.** When a board ships, its screen is built in the app on
the app's primitives, and the frame's hand-drawn chrome is not carried over. A redesign component
that the app imports stops being covered by this exception.

## Considered options

- **Build the frames on `Popup`, `ConfirmDestructive` and `ChatHeader`.** Rejected: the pop-ups leave
  the frame, and the header would draw today's bar where the board proposes another.
- **Give `Popup` a container to portal into.** Rejected for now: it changes a primitive every screen
  uses to serve a design workshop. Worth doing if a second set of framed stories needs it.
- **Leave the frames unrecorded.** Rejected: an exception with no record is a fix that has not
  happened yet, and the component audit would report the frames on every run.
