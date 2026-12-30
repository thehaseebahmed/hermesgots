# A work row says what it ran, and the thinking is a setting

**Amends [ADR 0202](0202-a-replys-thinking-reads-in-its-work-row.md)** where it made the row say it
thought as one more phrase, and **completes [ADR 0205](0205-a-thought-never-ends-a-run-of-calls.md)**:
a row holds every back-to-back call of a reply, and now it names only those calls.

## Context

0202 gave a row that held thinking one more phrase in its line — `Ran a command, thought` — and 0205
kept it while taking the split away. The line names calls: `Ran 6 commands, read 2 files`. The word
"thought" was the one thing in it that named something the line never shows, and every row that held
a stretch said it, so a reply that worked in the open announced the working-out in a line whose job
is the work. A reader asked for the row to stop saying it — the thinking is one tap away, in the
list, where it reads in order.

The same reader asked for the working-out to be something they can turn off: a switch in Appearance,
on by default, so a phone reading a long reply can keep the calls and skip the reasoning.

## Decision

**A work row names the calls it ran, and nothing else.** Its line and the name a screen reader hears
are `Ran 6 commands, read 2 files`; the sheet it opens is the only place a reply's thinking reads.

- **A row with no call still says what it holds.** A reply that only thought, or a stretch behind a
  question's card, has no call to name, so its row says `Thinking` while the words arrive and
  `Thought for 12s` once they have — the span this device measured, which now reads in exactly the
  place a row has nothing else to say (ADR 0202's own rule, kept).
- **Appearance grows Show thoughts, on by default.** It is one of the appearance fields, so the
  account carries it and every device a reader signs in on reads the same way — the same rule the
  switches beside it follow (ADR 0078's exception, Send on Enter, is about a keyboard and stays
  local).
- **Off hides the thinking, not the work.** No run is handed to the thread's rows at all, so a
  sheet lists its calls alone and a row that would hold nothing but thinking is not drawn — the
  status line says the turn is thinking, which is where a turn with no row of its own has always
  said it (ADR 0070). The calls are untouched: a reader who turned thoughts off still reads
  everything the turn ran.
- **The switch is read once for the app, not once per message.** `ShowThoughtsProvider`
  (`show-thoughts-provider.tsx`) reads the row over the app's routes and hands the answer down
  through the context in `show-thoughts.ts`. A live query in each message would subscribe hundreds of
  times and re-render every one of them when the row answered — including in the middle of a reply's
  typing, which is where a reply's reveal is paced and a stray render is visible.
- **An unanswered switch draws no thinking.** The context carries three answers: on, off, and the
  settings row not having answered yet — and the third draws nothing. The alternative, "shown until
  the row says otherwise", gives a reader who turned thoughts off one frame of the thing they hid at
  every launch. A reader who has them on loses nothing: the answer is a local read, and the sheet
  they would open is a tap away.

## What was rejected

- **A per-chat switch.** A chat's thread is drawn by one screen and one rule; a choice about what a
  reader wants to see is theirs, not the chat's, and the Appearance section is where this app keeps
  those.
- **Hiding the word but keeping the list always.** That is what this change does when the switch is
  on; the switch exists because some readers want the list gone too.
- **A separate "thoughts" row in the thread** for a reply that only thought, when the switch is on.
  The work row already holds it and its span, and one row for a turn is the point of 0202 and 0205.

## What it costs

The row no longer tells a reader that it holds anything but calls: the thinking is found by opening
it, and a reply that thought hard reads like one that ran six commands. With the switch off, nothing
in the thread says the model worked anything out, which is what the reader asked for. The measured
span survives on the one row that has no calls — a reply that only thought — since that is the only
row with nothing else to say.
