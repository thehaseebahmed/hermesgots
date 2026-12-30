# Rehearsal: the scenes under the hero

Fourteen stageshow scenes, all but Calls in place of an app screenshot: Canvas and Meetings on the lead cards,
Code, Research, Dictation, Calls, Routines and Rooms on the grid, a phone per tab for the five bots
(`BotJob.tsx`) and the model picker. Drawn from the screenshots they replace, so from the app's own
Storybook screens; the words are examples.

What they share (`shared.tsx`, `scenes.css`):

- Each plays its story **once**, when 55% of it is in view, and holds the result. The hero is the one
  loop on the page, and a story that never rewinds needs no reset.
- Each is rendered at build time (`client:visible`), so without the script the opening frame shows.
  Under reduced motion the ending shows, still.
- Sounds are the app's (`tonette`, through `src/lib/sound.ts`), off until the nav's speaker button is
  pressed. A script calls `play('send')` where its story makes a sound, by the table in
  `app-next/DESIGN.md`'s **Sound**. With sound on, stories take turns so two cards in a row are both
  heard, a finished story plays again, and the hero is quiet while a scene under it has its turn.
- Colours are the site's tokens, so dark mode needs no script. The kit's `theme` stays `light`.
- The slot holds the scene's shape before it is drawn. The width where a scene turns to its phone
  design is in two places: `compact.below` in the scene and the container query in `site.css`.

Gold: `fade-crop` and `static-card` for the pinned, bottom-bled crop, `stacked-cards` for Code and
Routines, `ai-chat` for the threads, `overlap` for Calls,
`phone-touch` for the Engineer's tap.

| Scene | What happens |
| --- | --- |
| Canvas | A change in the owner's words tops History, is built and checked, and the page takes it |
| Meetings | A mark on the timeline finds its decision, another its to-do, which is ticked off |
| Code | A command is allowed once, the tests pass, a draft pull request comes back |
| Research | Claims are checked on their page; the one with no source is flagged |
| Dictation | What was said, then the sentence that was meant |
| Calls | Two jobs asked for in one breath become threads behind the call; one is done while the talk goes on |
| Routines | The next routine comes due, runs and says what it found |
| Rooms | Three bots take a part of one job each |
| Bots | Inbox pings, Engineer asks then fixes, Home collects quotes, Ops lifts a cap, Explainer draws |
| Picker | The composer's pill opens the picker and a model on the owner's machine is picked |

Captured on the built site in Chrome: every scene's ending at 1280 light and 390 light and dark, the
whole page at 820 dark, 390 with reduced motion and 1280 without the script. Code, Routines, Engineer
and Ops were stepped through frame by frame.

The gate (`film.mjs --gate`) does **not** pass, and its motion sampling was inconclusive on this
machine (gaps of 250 to 800ms). What it still prints:

- `kit override`, on every scene: the false positive the hero's record explains. Astro bundles the
  kit's CSS into `/_astro/*.css`, so the kit's own phone rules read as ours.
- `uneven gutters` on Code, Research and Routines: two cards stacked down a crop.
- `framing: narrower than tall` on Canvas at 390: a window cropped for a phone.
- `touching` on Research (the rolling count's hidden digits) and the picker (bars behind the open
  picker), and `loose stack` on the Engineer's terminal (a header over its output).
- `half-pixel glyph` on Code's status icons.

Calls was drawn later, from the app's redesigned call screen, and filmed at 1280 and 390 light, with its ending
at 1280 and 390 dark under reduced motion. The gate was inconclusive for it too and does not pass: beyond
`kit override` it names the coin's ring (`clipped glyph`), its change of face, the wave's bars and the arriving
threads (`appears, then moves`).

Not checked: Safari and Firefox, a real phone, a second reader.
