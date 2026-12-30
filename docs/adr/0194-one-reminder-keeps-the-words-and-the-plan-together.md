# One reminder keeps the words and the plan together

**Amends [ADR 0068](0068-a-bots-progress-reminders-are-a-setting-not-a-prompt-line.md) where it makes
the rate a per-bot level and leaves the todo list to a clause the model may pass over, and replaces
this page's first version, which asked only for the list and counted it apart from the words.**

**The question:** two reminders stood at almost the same moment. A silence clock asked the bot to say
something, at a rate the user chose per bot (Off, Quiet, Normal, Chatty); a list clock refused the next
call until the plan was rewritten. A long run could be refused twice in a row by two notes on two
clocks, and the words could be turned down to nothing while the plan — the half the reader actually
looks at mid-run — stayed an optional clause in the words' note. The user asked for one thing.

**The decision: one count, one note, at twenty-five tool calls** (`plugin/progress.py`). A chat that
has a todo list is refused its next call once 25 calls have run since the stretch began; the note asks
for a short update and, as the part that is not optional, for the list brought up to date. The stretch
restarts when its refusals are spent, on a list write and on a turn start, and a call a policy refused
never counts as work. Words do not restart it: they are optional, so they cannot move the plan's clock.

**The plan is required, the words are not.** A stretch may spend three refusals; after that the call
runs and the stretch restarts, so a model that will not write its list loses the ask and never the run.
Nothing gates the update: the same note asks for it, and a model that answers with the list alone and
carries on has done what was asked. The list's own write is never refused, and it restarts the stretch,
which is what stops the next ask landing three calls after a write.

**A chat with no list is never refused.** Bots set a plan up on their own, and a chat without one has
nothing to keep current, so the note has one shape rather than two. The consequence is stated plainly:
the words used to be asked of every chat, and now they ride the plan's checkpoint, so a chat that never
plans is never asked for an update. That is the fold the user chose, not a gap in it.

**The interval is the host's and is no longer a setting.** Twenty-five is fixed for every bot, so the
four level names leave the app; the host keeps its `GET`/`POST reminders` route and the value it stores,
inert — a cached app's read and its write still land, and the value changes nothing. ADR 0068's reason
for a level was a bot that talks too much; the answer is now inside the note, where the update is asked
and never required, so there is no rate for a reader to tune.

**The note carries the hygiene, and so does the shared Do rule** (`plugin/prompt_builder.py`). A list
written out of order, or leaving a skipped item pending above the one in progress, is as stale as one
not written at all, so the ask says how the list should read: one item in progress (two only where they
genuinely run in parallel — a long command and a delegated search do); the list in the order the bot is
actually working, an item it starts moved above the ones it skipped, or those cancelled; an item marked
completed only once its check has passed; work picked up on the way added before it is done. The note and
the rule both say it because they answer to different clocks: the rule stands in front of every project
session's run, and the note is the only asker in a chat or a run the rule never reaches.

**What it costs.** The silence clock is gone, so a bot that narrates every few calls is still asked for
its plan every twenty-five calls of work — intended, and visible in a chatty run. Three refusals can be
spent inside one batch of parallel calls, so the cap can arrive sooner than three model turns suggest;
the run carries on either way. The note's parallel allowance — two items in progress while two pieces
really run at once — is the one place it disagrees with `todo_list`'s own description, which says one;
the tool accepts either, and the note is the later word. And the route that remains changes nothing,
which a reader may mistake for a live setting — the comment at the route is the only defence in the code.

**What holds it.** `plugin/tests/test_progress.py` pins the one note, the fixed interval, the three
refusals, the stretch a write restarts, the chat with no list never being asked, a write made through
the tool-search bridge counting as one, a store that could not be read being looked at again, the pinned
opening, the hygiene words, and the app's copy of the note held word for word. `app/scripts/test-bot-page.tsx` holds
the setting's absence.

## Considered and not taken

- **Two notes, each on its own clock** (this page's first version): the run pays two refusals at the same
  moment, and the reader is asked twice in a row for the same two things.
- **One refusal for a chat with no list**: it would cost a call to deliver a note about words nobody
  requires, and the plan is the half worth interrupting for.
- **Delivering the note through `transform_tool_result`** instead of a refusal: one call cheaper, but the
  refusal is the shape the app knows how to draw nothing for, and changing that is not this change.
