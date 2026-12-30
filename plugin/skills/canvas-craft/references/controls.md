# Standard controls

The controls a canvas page copies instead of inventing. Each is a block — markup, `<style>`,
`<script>` — that carries its own state, reads only the eighteen tokens the page is given, and looks
like the app it stands in.

| The page needs | Copy | See it |
| --- | --- | --- |
| a surface over the page, from a control | [bottom-sheet.md](bottom-sheet.md) | [controls-demo.html](controls-demo.html) |
| three to five destinations along the foot | [bottom-tab-bar.md](bottom-tab-bar.md) | same page |

`controls-demo.html` is one canvas holding both. The blocks in those two files are its own bytes, so the
page you open is the page you copy; when one changes, the other is copied from it again.

## The contract they share

- **One family of names.** A control is `gots-<control>`, and a part of it is
  `gots-<control>__<part>`, lowercase. A block names no other class and no utility class: its CSS is
  its own, so it cannot depend on a compile the page happens to have.
- **State is an attribute.** `open` on the dialog, `aria-current="page"` on a destination,
  `aria-pressed` on a choice. Never a class like `.is-open`: a state has to survive being written into
  a page, and `<style>` can select an attribute directly.
- **Colour is the tokens, and black for a scrim.** Eighteen names, listed in `canvas-craft`'s *Colour
  and classes*. Black at 32% and 18% is the one literal a block may write, because a scrim mixed from
  `--foreground` turns white in the dark.
- **Copy whole, then edit the content.** The classes, the hooks and the states in a block are its
  contract; the words, the rows and the panels are yours. A page with two of the same control gives each
  its own `id` or key.
- **44px at least for anything pressed, 16px for anything typed into**, and the foot clear of the home
  bar with `env(safe-area-inset-bottom)`.
- **The page sets the font, the blocks inherit it.** They spend `font: inherit`, so give `body` a stack
  — `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif` — or the sheet's words arrive in the
  browser's own serif.
- **Motion stops where the reader asked it to**: every block ships a `prefers-reduced-motion` rule.
