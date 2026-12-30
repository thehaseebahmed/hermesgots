# app-next

The new Gots app, built from scratch beside `app/` until it replaces it. The repository's own
`AGENTS.md` (one folder up) still applies: commands, commits, checks and pull requests.

## Read these before you design or build a screen

1. [`DESIGN.md`](DESIGN.md): the new app's design system. Tokens, type, layout, motion, voice, bot
   coins, Places, floating buttons, the four fact tags and the owner's rules for the redesign.
2. [`docs/specs/`](docs/specs/README.md): one file per screen, with every moment the design shows,
   its fact tag and its note, then that screen's own measures and rules.

The root `DESIGN.md` describes today's app (`app/`) and the plugin's canvas copies it. It is not this
app's design, so don't follow it here, and don't change it for this app's sake.

## Rules that are easy to miss

- Every moment is tagged Works today, New in the app, Needs plugin work or Future. Don't build or
  draw something as working when the app or the plugin can't do it yet.
- Button words stay on one line. Where they don't fit, use an icon button with an `aria-label`.
- Colours come from tokens, and a bot's colour from its hub variables. Never a literal.
- Keep copy short: say it once, no copy that explains the interface.
- Don't reuse code from `app/` because a reviewer suggests it, unless it fits the new design.
- A new or changed moment goes into its spec and its Storybook story in the same change. The screens
  test fails when they disagree.
- Storybook shows the design; it holds no notes. Put a screen's notes in its spec and rules every
  screen shares in `DESIGN.md`.
