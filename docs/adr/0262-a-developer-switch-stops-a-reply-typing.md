# A developer switch stops a reply typing

A reply's words are paced out word by word (`useReveal`, `src/lib/reveal.ts`): a thread opened later
shows what it already holds at once, and what arrives after that is revealed a word at a time, with a
paragraph finished inside about a second and a half. Everything the reply puts after a stretch of
words — a call's row, a gallery, a thought's row, a reminder, a steer, a compaction divider — waits
for that stretch and then takes its place (ADR 0203). It reads as a model writing, which is what it
is; and it is also the one thing in the app a reader cannot get past, since every reply carries it.

**The decision: Developer Settings offers one switch, *Typing animation*, on by default, that paces a
reply's words.** Off, nothing is paced: the whole text stands on the render it arrives, and what the
reply puts around its words takes its place in that same render, because there is nothing left to
wait for. On, every reply types as it does today.

**On by default, and local.** A fresh install, a device whose settings row never wrote the field and a
settings row from before the switch all type, so the switch is a preview of the app without the pacing
rather than a change to what ships. It stays on the device, as **Bot Chat v1**, **Hide Chat, Projects
and Code** and **AFK** are, and never rides `APPEARANCE_FIELDS`: how a reply arrives is this device's
own answer, and a phone and a laptop answer it separately.

**What it does not take away.** A reply's words, and every card it puts among them: off, all of them
are still drawn, one render sooner. ADR 0203's rule stands unchanged — a card still waits for the
words before it whenever the words are being paced — because the switch decides the pace and not the
layout. It also does not touch `prefers-reduced-motion`, which already skips the pacing on a device
that asked for less motion: that answer is the system's, and the switch is the reader's.

**One rule, one read.** `src/lib/typing-animation.ts` holds `typingShown(settings)` and imports
nothing, so `scripts/test-typing-animation.mjs` reads it with no database and no DOM, as
`afk-mode.ts` is read. `src/lib/typing-animation-provider.tsx` reads the settings row once over the
app's routes and hands the answer to `useReveal` through the `TypingAnimation` context in
`reveal.ts`, as `show-thoughts-provider.tsx` does for the thoughts and for the same reason (ADR 0206):
a live query inside each of a thread's hundreds of rows would re-render every one of them the moment
the settings row answered — in the middle of the pacing it is deciding. A switch not yet read, and a
reply mounted with no provider at all (a component test mounts a reply that way), types: the pacing is
what ships, so the unread answer is the app's own.

**Why a switch rather than a withdrawal.** A reader asked to feel the app without the pacing before
anything is decided about the pacing itself, so the switch is a developer's own view of that
experience and the default is untouched. Removing the typing would spend ADR 0203's decision — the
sense of a model writing that it exists for — on a hunch.

## Considered options

- **The switch on Appearance, carried by the account.** Rejected: the ask was a developer's own
  preview, and how a reply arrives is this device's answer rather than a fact about the account.
- **Removing the pacing outright.** Rejected: the option ADR 0203 considered and declined ("draw
  everything as it arrives, with no typing at all") is a decision to take once the app has been felt
  without it, which is what the switch is for.
- **A live query inside `useReveal`, one per reply.** Rejected: a thread draws hundreds of rows and
  every one of them would re-render on the same settings read — ADR 0206's reason, unchanged.
- **Naming the row for its off state — *No typing animation*.** Rejected: every switch on that page is
  named for what turning it on draws, and a row reading backwards beside **AFK** and **Charm** is a
  switch a reader gets wrong.
