---
status: accepted
---

# The new app's design lives in its DESIGN.md and docs/specs, not in Storybook

ADR 0271 moved what the design boards wrote beside each frame into Storybook: a `Spec` story per
board listing every moment with its tag and notes over the board's measures and rules, a Notes
toolbar card over each screen, and `app-next/src/components/details.ts` holding all of it as data.
That put the redesign's rules in a place agents rarely read and a reviewer has to open a browser
for. The new app also had no design system of its own: the root `DESIGN.md` describes today's app,
and the plugin's canvas copies it byte for byte, so it can't change to describe the redesign.

**The decision: the new app's design is written down as files beside its code, and Storybook only
shows it.**

- `app-next/DESIGN.md` is the new app's design system, in the same format as the root's (ADR 0122)
  and held to its linter: tokens, type, layout, motion, voice, bot coins, Workshop, floating buttons,
  the four fact tags and Haseeb's own rules for the redesign. The root `DESIGN.md` is untouched and
  still describes today's app until the new one replaces it.
- `app-next/docs/specs/` holds one markdown file per screen: every moment with its story's name, its
  `start`, its tag, its bots and its note, device by device, then the board's own measures and rules.
  The words are the boards' own, moved from `details.ts` unchanged.
- `app-next/AGENTS.md` tells an agent to read both before touching a screen.
- Storybook keeps one story per moment, named and tagged as before. The `Spec` stories, the Notes
  toolbar and `details.ts` are gone.
- `app-next/scripts/test-redesign-screens.tsx` reads the specs (`scripts/screen-specs.ts`) instead of
  `details.ts`, so a moment with no story, a story whose start no spec lists, or a story named or
  tagged unlike its moment still fails, and a spec line in the wrong shape throws.

This amends ADR 0271's clause on where the boards' notes live. Its other clauses (Storybook holds
only the redesign, a screen is one responsive story) stand.

## Considered options

- **Keep the specs in Storybook and add DESIGN.md beside them.** Rejected: two places for one
  screen's rules would drift, and Storybook is the one an agent is least likely to read.
- **Rewrite the root DESIGN.md for the redesign.** Rejected: today's app and the plugin's canvas
  still read it, and the canvas copy has to stay byte-identical.
- **Keep the specs as TypeScript data.** Rejected: a typed `start` caught a renamed moment at compile
  time, but the screens test catches the same thing, and markdown is what people and agents read.
