---
status: accepted
---

# Setup is one frame, with a consequence card per step

Setup asked for five things across six states — sign in, turn on sync, unlock sync, save a recovery
code, choose the leaderboard, link a bot — and each was a heading, a line of muted text and whatever
control it wanted, stacked down the screen. Nothing marked which step you were on beyond four unlabelled
dots under the character, and the two steps that decide something irreversible said so in one line of
small grey text each: a recovery code that is the only way back into your chats on a new device, and a
switch that publishes your token counts to a public board. A seventh state had no words of its own at
all: a vault the device could not read drew the turn-on step's heading, its explanation, and no button.

**Every step is the same frame.** A band drawn from the character's own art, one headline, one support
line, a card nested inside the frame that states what the step does to you, the step's own control, and
one full-width button. The band, headline, support, nested card and button are one presentational
component; a step brings its words and its control, and nothing else. Six steps drawn six ways is what
this replaces.

**One idea per step, said once.** A card is for a consequence a reader could not guess — what leaves
the device, what survives losing it, what a public board publishes — so four steps have one and three
do not: sign-in, unlock and link say their single fact under the headline instead. A step that states
its consequence twice, once in the support line and again in a card, is saying neither.

**The nested card is the consequence, not a preview.** Where a step has one, it is the place that says
what happens to you when you press the button — what sync seals and where the key stays, that a failed
read lost nothing, what a passkey can and cannot open, what the board publishes and what it never
shares. It wears the app's own card: `bg-muted`, a hairline ring, the left-aligned eyebrow, title and
body the reference draws. The reference's near-black panel is not copied, because Gots has one card
language and a second dark panel would invent another.

**A step that cannot read its facts says so, and offers the read again.** The sync step's guarded
failure — a vault the device cannot read — is a state of its own with its own words and a Try again,
rather than another step's heading over a red line and no way forward. A step whose consequence cannot
be told truthfully has no business borrowing one that can.

**The reference's colour is the app's colour.** The card reference's orange-to-pink gradient becomes
`--primary`, and the form reference's watercolour hero becomes a soft `--primary` tint behind the
character's art. No new colour token, no stock photograph: the band is about the character you have,
drawn from `public/bots/<id>/<mood>.png`, where the references use a stranger's face.

**The words live in one table.** Six states, five fields each, in `app/src/lib/setup-copy.ts`, so a
reviewer can read the whole flow's promises in one place and a test can prove every state has all five.
A step that borrows another's headline, or loses its card, fails that test rather than shipping quietly.

**A phone gets the frame; a desktop gets a card.** At a phone's width the frame is the screen, edge to
edge, keeping the safe-area insets it already kept. From `md` up it is a centred card with a shadow on
the app's background — the form reference's card-on-a-canvas — so a setup step stops looking like a
phone column marooned on a wide page.

**What this costs, said plainly.** The consequence cards make promises in words, so a card is now a
thing that can be wrong on its own: it must be checked against the behaviour it describes (ADR 0005 for
the recovery code, `SharingNotes` for the board, `LinkBots` for a bot arriving, `account.ts` for what
signing in does, `sync.ts` for what actually syncs) whenever that behaviour moves. The leaderboard's
headline changes from "Join the leaderboard" to "Leaderboard", because the switch it turns on
already says the first thing and the screen never said which one joins. The unlock step is the one whose
action is not the frame's own button: its code field's submit is the action, made full-width by the
control that owns it, and the frame draws no second one. And the frame wraps controls it does not own —
`UnlockSync` and `RecoveryCode` keep their internals — so a step whose control grows taller than its
card must be allowed to grow the card, never clipped by it.
