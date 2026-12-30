---
status: accepted
---

# Storybook holds only the redesign, and a screen is one responsive story

**Amended 2026-12-15**: where the boards' notes live is superseded by
[ADR 0273](0273-the-new-app-s-design-lives-in-design-md-and-docs-specs.md). The `Spec` stories, the
Notes toolbar and `details.ts` are gone; each screen's moments, notes and rules are in
`app-next/docs/specs/`, and the rules every screen shares are in `app-next/DESIGN.md`. Everything else
in this record stands.

Storybook held two things side by side: the app as it is (the `ui/` primitives, the app's own
components and its screens over a seeded device, `src/stories/`) and the redesign
(`src/components/redesign/`). The redesign is where design work happens now, and the app's stories
drew screens that the redesign replaces. The redesign also drew each board's moments once per device,
as a 390 px phone, a 1024 px tablet or a 1280 px desktop inside the canvas (ADR 0270), so one moment
could be two or three stories and Storybook's own Viewport toolbar did nothing to them.

**What it supersedes.** [ADR 0154](0154-storybook-is-a-slot-of-the-app-site.md) said what Storybook covers: every `components/ui/`
component, the app's own components in their states, the app's screens over a seeded device
(`src/stories/device.ts`), and a Foundations page that drew `DESIGN.md` through
`src/lib/design-spec.ts`. This record replaces those clauses, and ADR 0154 is amended to say so. Its
other clauses (a slot of the app's Netlify site, its own Vite config, a preview alias per pull
request) stand.

**The decision: Storybook holds only the redesign, and each moment of a board is one story that lays
itself out for the width it gets.**

- Every story file is `src/components/redesign/redesign-*.stories.tsx`, titled under
  `Redesign/Foundation`, `Redesign/Atoms`, `Redesign/Molecules` or `Redesign/Screens`. The app's
  `ui/`, component and screen stories, `src/stories/` and the Foundations page that read `DESIGN.md`
  are gone; `scripts/test-storybook-taxonomy.mjs` fails on a story anywhere else.
- A Screens story fills the canvas. `responsive.tsx` measures the story's own width and hands a
  device to every screen below it: below 1024 px a phone, from 1024 px a tablet (the rail, cards in
  place of bottom sheets), from 1280 px a desktop (the docked sidebar). 1024 is the app's one
  breakpoint today (`DESIGN.md`); 1280 is where the boards first drew a docked sidebar and is the
  redesign's proposal, not an app breakpoint yet. Both numbers are read from `WIDTHS` in
  `src/lib/media.ts` (its `lg` and `xl`), so the redesign steps where the app's own width queries do.
  Every part reads its device with `useDevice()` rather than taking it as a prop, and a story that
  shows a part at a set device wraps it in `DeviceProvider`. The Viewport toolbar offers a small phone, a phone,
  an upright tablet (which gets the phone layout), a tablet, a desktop and a wide desktop.
- What the boards wrote beside a frame moved off the canvas. The moment's name is the story's name.
  How true it is today is a Storybook tag (`works-today`, `new-in-the-app`, `needs-plugin-work`,
  `future`), so the sidebar's tag filter can show one kind. The board's notes, device by device, sit
  in the Notes toolbar's card over the screen and in each board's `Spec` story, which lists every
  moment above the board's spec cards.
- `scripts/test-redesign-screens.tsx` holds the boards and the stories together: every moment has one
  story, named and tagged as its moment, every frame draws its own state on the device the board drew
  it on, and every moment draws something at the widths the board never drew.

ADR 0270's first reason for hand-drawn chrome, that a frame is not the viewport, no longer holds: a
screen now fills the viewport. Its second still does: the bar, the header and the places row are the
design under review, so the screens keep drawing their own chrome under exception E12.

## Considered options

- **Keep one story per device and add the toolbar beside it.** Rejected: the same moment would be
  two or three stories, and the toolbar would resize a frame that ignores it.
- **Keep the app's stories in a section of their own.** Rejected on Haseeb's word: Storybook keeps
  just the redesign from here on.
- **Draw the notes as a caption on the canvas, as before.** Rejected: a caption takes room from the
  screen at a phone's width and is not what the app would show.
