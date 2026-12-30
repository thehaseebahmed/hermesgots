# A reply's thinking reads in its work row, between the calls it fell between

**Supersedes in part [ADR 0054](0054-a-reply-s-thinking-is-drawn-where-it-happened.md) and
[ADR 0070](0070-the-status-line-is-muted-and-the-count-is-the-only-blue.md)**: a reply no longer draws
a row of thinking in the thread. What 0070 decided of the cluster's order, its colours and its one
loader stands; the row that said the thinking moved inside the work row, and the place a thought is
drawn is now the list that row opens.

**The thread was saying the work twice, and the thinking was hidden behind a row that stood in the
wrong place.** A reply that thought between two calls drew one "Thought for 12s" row above the whole
group of calls, merged across every stretch — so a reader could not tell which thought led into which
call, and the group's own row sat under thinking it had already answered. The words themselves were
one tap away, in a sheet opened over a row that named nothing of what was in it.

**A thought reads where it fell.** The work row — the calls that ran back to back and the thinking
that fell among them — opens one list: thought, call, thought, call, in the order they happened, on
one rail. Each thought is led by a brain icon and reads whole, its first line standing level with
the mark beside it. Nothing of the thinking is drawn in the thread itself.

**The calls keep their grouping, and a thought splits it.** Back-to-back calls with nothing between
them are still one row, saying as many of their phrases as it holds with `(+N)` for the rest
(ADR 0096). A stretch of thinking anchored to a call ends that row there: the next call is drawn as a
row of its own, under the thought that split them, which is the only thing that lets a thought read
between calls at all.

**The row says what it holds, as one more phrase.** A row that ran something says it thought in its
own line, after the calls — `Ran a command, thought` — so the rule that capitalises a line's first
phrase and lowercases the rest is the one that sets it, the same comma joins it to the calls, and
the same fit cuts it with `(+N)` when the row is narrow. It is one word, with no count of stretches and no
time: the calls count themselves (`Ran 3 commands`) because each is a separate thing the reader
asked for, and thinking is one thing however many times a call interrupted it. A reply that only
thought has no call to follow, so its row says what the thinking came to in its place
(`Thought for 12s`), which is the sum of the stretches it holds and only where every one of them was
watched. The brain mark belongs to the thoughts inside the list, where it stands on each thought's
first line; the row itself wears none.

**A card is not a row of work, so a thought behind one stays behind it.** A stretch anchored to a
call the thread draws as a card — a question asked as a form, a delegation — is drawn as a row of
thinking under that card, where the reader already is and where the stretch fell. A row of thinking
alone never takes the next call: only a row that holds a call groups the next one into it.

**The rules live in `thinking.ts`, and they are pure.** `workTimeline` reads one row's calls and runs
into the ordered list; `thoughtSpan` answers what a row may claim of the time. `placeThinking` and
`mergeThoughtRows` are gone: there is no placing to do, and nothing merges.

**Nothing is cut.** A thought used to be clipped at two lines behind a `Read it all` control, on the
argument that a long stretch would bury the calls beside it. The control was the worst of both: a
second tap inside a list the reader had already opened, and a line of chrome in a rail of marks. The
list is where a reader goes to read, so every thought reads whole — and the row that holds it still
says its span, which is the part a reader skimming wants.

**The footer keeps its rule.** A work row that holds only thinking says the word itself, so the status
line still stands down before it (ADR 0070's one-place rule). While a row holds calls, the row speaks
for the calls and the line speaks for the turn: so a live thought inside a call group reads as the
line's rotating thinking word, which is the one thing the thread says and the row does not.

**What was rejected.** Keeping the thread's thought rows and adding a brain icon: two accounts of one
thinking, two placement rules to keep in step, and the group's row still under thinking it answered.
Opening a second sheet from a thought's row: the placement problem returns and a phone stacks three
sheets deep. Drawing every call as its own row so nothing is split: it undoes the grouping a run of
buys earns, and the split rule already gives every thought its place between calls.

**What it costs.** The thinking is one tap away instead of none. A reader who wants the working-out
opens the row it belongs to, which is where the calls it explains are — and the row's name says
whether it thought at all, and for how long.

**And a turn read back from the host draws one row.** A host keeps its reasoning as a row's single
string, so where the calls fell inside it is the live turn's to say: the split between calls is what
the stream and this device's own record draw. A turn re-read from the transcript — the moment its
turn ends, and after a reload — draws one row holding every stretch in the order they came, the calls
that ran after them in its list. The words are all there and in order; what the transcript cannot
give back is where one stretch ended and a call began.

**Amended: the sheet does not follow a live run.** The old sheet landed on a live stretch's newest
words and followed them until the reader scrolled away. That belonged to a sheet drawn over one run;
the list holds the calls too, and scrolling it out from under a reader reading a call would be worse
than the follow was worth. A live thought simply grows where it stands.

**Amended: a thought does not end a run of calls, and the row no longer says it thought.** The split
this record decided — "a stretch of thinking anchored to a call ends that row there" — is taken back
by [ADR 0205](0205-a-thought-never-ends-a-run-of-calls.md), and its phrase in the row's line —
`Ran a command, thought` — by [ADR 0206](0206-a-work-row-says-what-it-ran.md), which also puts the
thinking behind Appearance's **Show thoughts** switch. Everything else here stands.
