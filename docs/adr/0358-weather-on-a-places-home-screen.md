---
status: accepted
---

# A place's home screen has weather, now and then

`DESIGN.md` says motion means something is happening and nothing animates for show. The owner asked
for one exception: a little weather on the composer, rare enough to stay a surprise.

**The decision: the box on a place's home screen has a rising sun from 8 to 10 in the morning and a
night sky from 8 to 10 in the evening, on three days of each week.** Six more weathers are drawn and
kept in Storybook (`Redesign/Molecules/Composer weather`); no screen shows them.

- **The days are drawn from the week.** `weather-hours.ts` seeds its pick with the week's number, by
  the reader's own clock, a week starting on a Monday. Nothing is stored, and a phone and a laptop
  agree. Days picked per device would have made three on each, so more than three in all. The cost is
  that every reader has the same three days.
- **Only a home screen has it.** `PlaceHome` marks that box, set where the app already knows it is
  one: `usePlaceWriter` and the thread start. A chat, a thread, a code session and a start page have
  none.
- **It leaves when the reader goes to type.** A tap on the box or focus in its words sends it away
  for the rest of that visit; picking a chip above the box does not. On a phone the tap opens another
  page, so its box takes the weather over and sees it out as the two boxes glide into one. Nothing
  waits for it.
- **It is loaded only when it is out.** The canvas and its scenes are a chunk of their own, and they
  draw nothing out of sight. Under reduced motion the weather is a still picture that fades.
