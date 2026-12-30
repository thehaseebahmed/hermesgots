# The bar's icon controls are borderless

**Amends [ADR 0140](0140-a-child-screens-bar-is-one-component.md) where it says every icon control on a
bar wears the frosted outline circle.**

A bar's round controls took a hairline edge from the `outline` button variant they were drawn with, which
made each of them a circle standing *on* the bar rather than a glyph on the bar's own ground. **The
outline is gone and the frosted disc stays**, carried by `HEADER_BUTTON` — the one token every bar's
control already reads for its measure — so the whole app's bars change in one place instead of ten.

**The fill stays because the bar floats.** A thread's bar is a gradient over what scrolls under it, and
the 80%-opaque disc is what keeps a glyph legible there. The Code list's sort icon, which the change was
measured against, carries no fill only because it stands in an opaque list bar.

**The back control follows, in both its forms.** `BackButton` is the one control a bar draws that is not a
`HEADER_BUTTON` — its in-flow branch wants no ground, since the bar itself is opaque — so it takes the
rule itself. Without that, a screen's back would be the one control on its bar wearing an edge.

## Considered options

- **Drawing those controls with the `ghost` variant instead.** It drops the border and the fill together,
  which is a different look, and it does it in every call site rather than in one token.
- **Leaving the edge and only changing its colour.** The edge is the thing the request names.

## Consequences

- Every bar in the app changes at once — ADR 0140's seven screens. `pnpm e2e screens` and `canvas` are what
  catch a bar that moved on a screen the change did not mean to touch (`panes` is red on this base for a
  reason of its own).
- `usage-sheet.tsx`, which had reached for `border-0` by hand to get the same look on its own, drops the
  now-redundant override.
- The look is a class on a token, so it is the browser sweep and not the DOM tier that proves the edge is
  really absent (ADR 0019); the DOM tier holds that no border-width class is drawn at all.
