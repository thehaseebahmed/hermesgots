# A screen a reader starts something on stands its title at the list's step

[ADR 0187](0187-a-feature-s-list-draws-one-bar-at-code-s-step.md) settled that the Bar owns the title's
step, and that its `heading` is the list's step: `text-xl` under `heading`, `text-base` under the
pinned bar that asks for nothing, `text-sm` in the floating form. It also said which screens stand a
step down, and there the record was one sentence too quick: "a screen that is a child one rung down —
a meeting's own page, a topic page, a canvas's page — keeps the smaller step, because its bar is not a
list's."

The three screens a reader starts something on are no child of a list's page. New chat, New room and
New session are their list's **item**: at the split width the list keeps its lane and the new screen
stands in the item lane beside it, and on a phone the list's own foot opens them. So a reader stands on
Code, presses New session, and the title under their thumb shrinks a step — the bar says the screen is
one rung down from where it is, and it is not.

**The step and the tag are two bits, and one cannot carry the other.** The first attempt made
`heading` mean the step wherever it stood, which looked like the smaller change: the class already read
`pinned && heading`. A canvas's **page** is the counter-example, and it is the one ADR 0187 named — its
head is a floating bar, its title is the screen's `<h1>`, and it is a page one rung down
(`canvas.tsx`'s `CanvasHead`). Under that rule its title would have jumped from `text-sm` to `text-xl`
with no test noticing, because the browser sweep measured the feature lists and the two start screens
and never a page one rung down.

**The decision: `listStep` is the Bar's floating form at the list's step.** A screen asks for it by
that name, and the Bar keeps deciding the size: `text-xl` under `pinned && heading` or under
`listStep`, `text-base` under `pinned` alone, `text-sm` everywhere else. New chat, New room and New
session pass `heading` and `listStep`; a canvas's page, a meeting's page and every conversation pass
neither and keep the floating step they have.

## Considered options

- **`heading` is the step wherever it stands.** Rejected on the reviewer's finding: a canvas's page
  would sit at the list's step, untested, which is the drift this record is for, in a screen the
  request never named.
- **A class each screen passes.** Rejected: the step would leave the Bar, which is what ADR 0187 closed.
- **Passing `pinned` on the three start screens.** Rejected: `pinned` is a list's sticky form in its own
  scroll flow, and a start screen has no such flow.
- **Leaving New room a step down, as the request named only two screens.** Rejected: New room is the
  third of the family, one press from New chat in the same lane, and a family drawn at two steps is the
  same drift the other way.

## Consequences

- `scripts/e2e/chat.mjs` measures `/new-chat` and `/code/new` against Code's bar in the same leg that
  holds the six feature lists to it (ADR 0019), so a start screen that slides back to the smaller step
  fails the sweep.
- `scripts/e2e/canvas.mjs` measures a canvas's page against a code session's head, so the two steps
  cannot merge again without a failure that names it.
- `scripts/test-chats-pane.tsx` holds all three start screens — New room included, which no browser leg
  addresses — to the screen's own `<h1>`.
- The Bar's story draws the floating start screen's form, and its `heading` and `listStep` doc lines say
  which bit is which.
