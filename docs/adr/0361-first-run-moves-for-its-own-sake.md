---
status: accepted
---

# First run moves for its own sake

`DESIGN.md` says motion means something is happening and nothing animates for show, with weather as
the one exception (ADR 0358). Setup was held to that too: a flat colour with a drawing of the step on
it, the same things its words said, in a narrow column on every screen. The owner asked for a first
run that shows what the app can be, without the flat colours, without saying things twice, and
without the empty space on big displays.

**The decision: setup has one set of threads behind it, from the first screen to the first chat, and
they may move for their own sake.** They run into the app mark, gather into a cable while a host is
linked, and ring the bots that joined. Of four playable directions, the owner picked this one.

- **They carry the state, so nothing else has to.** A gap in the cable is waiting, light running down
  it is asking, red and sprung back is refused. That is what let the drawings and half the words go.
- **They fill the page at any size.** Only the lines grow with the display. The card, the coins and the
  headline stop at one size, since growing with it made first run feel too big on a large screen; the
  threads fill the space round them.
- **They hold nothing up.** The canvas is behind the page, takes no press from a control and is hidden
  from screen readers. The command, the scan and both fields work from the first frame. The one wait
  is the half second between a host joining and its bots coming out of the cable.
- **The bots are not in the drawing.** Coins are the app's own `BotCoin` elements over the canvas, so
  they look as they will in the chat, and the one in the middle can glide into its header.
- **Meeting a bot and dressing it are one step.** A bot is shown large with its name typed under it
  and the faces below, in place of a list and then a second screen that drew the bot again.
- **Reduced motion gets one still picture a step.** A phone too slow for the lines draws them softer
  rather than slower.

## Considered options

- **Keep the drawings and give them better backgrounds.** Rejected: they would still repeat the words.
- **WebGL or a motion library.** Rejected: setup is seen once. The threads are 2D canvas lines in
  one file, with no dependency, and all of setup is a chunk of 9 kB that only a new device loads.
- **The other three directions** (one face as large as the page, coins that fall and pile up, a
  sunrise). Drawn and playable, not picked. In all three the background had less to say while a host
  is being linked, which is the step that takes longest.

## Consequences

- Setup is the only screen this covers. Anything else that wants to move for show needs its own
  decision.
- The component tests hold that the threads start, keep moving and stop with setup, on a stand-in
  canvas (`scripts/test-setup-threads.tsx`). Their look needs a browser, so it is checked in Storybook
  (`Redesign/Screens/Setup`).
