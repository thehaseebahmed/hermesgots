# An edit's actions stand on the page's floor, not a composer's

Every edit screen in the app — a bot's connection edit, a routine's form, an agent's form, a
provider's key — pins its Cancel/Save pill to the foot of the form with `FormFoot`. That foot took the
`0.75rem` floor `DESIGN.md` gives **a composer, a sheet's last row and a toast**, and cancelled the
screen column's own `2rem` so the bar sat on the floor rather than above it. On a 390px phone the pill
came to rest 12px from the screen's edge — and on a short screen, where the form ran out of room, the
foot was a flex item with no `shrink-0`: it lost its own padding and the pill ended up 4px from the
edge, which is what made the provider form's bar read as clipped.

The composer's floor is not this bar's. A composer is the edge of a conversation, a sheet's last row is
the edge of a pop-up, and a toast passes over the page; a form's actions are the **last row of a page**,
and every other page's last row stands on the page's own `2rem`.

## Decision

**An edit's action bar stands on the page's floor — `max(2rem, env(safe-area-inset-bottom))` — and
keeps its height whatever the form is short of.**

- **The foot's own padding is the page's floor**, `max(2rem, env(safe-area-inset-bottom))`, and it keeps
  cancelling the column's `-mb` of the same expression: the pill stops where the page's content stops,
  and a phone's home indicator is the floor where its inset is deeper than 2rem.
- **`shrink-0`.** A foot squeezed by a short form is a bar sitting on the screen's very edge; the pill's
  height and its floor are not a form's to spend.
- **One component, so one floor.** The change lands in `FormFoot` (`settings-chrome.tsx`), which every
  edit screen draws, rather than in the provider form alone: a bar that stands at 12px on one screen and
  32px on the next is the drift ADR 0105 and ADR 0140 exist to prevent.
- **`DESIGN.md` says so.** Its layout list now carries the form's foot beside the composer's, so the
  next screen that pins an action bar reads one rule rather than two.

## What this costs, said plainly

- **Every edit screen's bar moves up 20px.** Five callers draw it (`routine-form.tsx`,
  `bot-agents-tab.tsx`, `bot-profile/providers.tsx`, `EditForm` and `bot-llm-providers-tab.tsx`), and
  all of them move together. Nothing else about them changes: the pill, its two segments and its
  gradient are as they were.
- **A very short screen loses 20px more room.** The fields scroll a little sooner, which is the point
  of the foot being sticky rather than the content being padded.
- **The geometry is shown, not measured.** jsdom has no layout, so the component tier pins the classes
  (`test-bot-llm-providers.tsx`) and the captures at 390px and 768px show where the pill lands
  (ADR 0019).
