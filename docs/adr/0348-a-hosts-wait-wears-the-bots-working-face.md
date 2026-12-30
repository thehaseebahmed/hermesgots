---
status: accepted
---

# A host's wait wears the bot's working face, and the take's meter fills the pill

## Context

ADR 0277 made local transcription look neutral, and with it a hosted take's wait lost the bot: the
coin and the thinking ring it wore went, and the disc spun the outside ring round nothing. The same
change dropped the pill's 32 dp listening coin. The pill kept its 252 dp width, so the meter's
twelve bars, which centre in whatever width they are given, came to sit in the middle of a slot
with 20.9 dp of nothing on either side. The owner reads both as faults: a wait that shows no bot
while the bot is working, and a pill with a dead band beside the cross.

## Decision

A take the host hears is the bot's work, so the wait wears the bot again:

- **The host's wait draws the coin in `thinking` inside the spinning ring.** The coin keeps the
  arc it draws round its own edge in that pose, as it did before ADR 0277. A local take stays
  neutral: no coin, the app's working orb, and the waveform mark at rest, all as ADR 0277 set.
- **The take's pill draws no bot.** ADR 0277's rule stands, in both modes. The gap the missing coin
  left closes instead: the meter's bars fill the slot edge to edge, so the first bar starts where
  the meter does and the last ends where the clock begins.
- **The bars number 18, not 12.** Twelve bars spread over the pill's 110.7 dp slot leave 6.8 dp
  gaps, where 18 leave 3.34 dp, the design's own 3 px rhythm. A reading arrives every 100 ms, so
  the meter shows 1.8 s of the room instead of 1.2 s.

The face a mark draws is one rule, `marksOf`, in `BubbleFace.kt`, and the meter's spacing is
one rule in `TakeMeter.kt`. Both are import-free, so `BubbleMarksTest` and `TakeMeterTest` read
them on the JVM and a face that names no coin, or bars that centre themselves, fails the build.

## Consequences

- The phone's drawing needs a phone to prove: the JVM reads the rules, and the view's own drawing
  is compiled by the APK job and looked at by the owner.
- A narrower pill would close the same gap, and it is not taken: the pill is a window decided from
  one constant before layout, while the clock's width follows the font scale. A slot that absorbs
  that width cannot push Done off the pill.
