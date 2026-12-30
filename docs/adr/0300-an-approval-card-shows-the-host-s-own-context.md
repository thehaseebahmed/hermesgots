---
status: accepted
---

# An approval card shows the host's own context

Hermes 1.0.8 and the canary after it send an approval prompt with what the reader needs to decide:
`why` (the policy sentence that fired), `runs_on` and `boundary` (which machine runs the command and
what it can reach: files, host access, network), and `effect` (what a connector call will do:
action, recipients, account, whether it can be undone). App-next drew the command, its description
and the offered choices alone, and Bot Chat's projection of a delivered turn dropped the rest. At
the same time a refusal the gate wrapped as a tool result with `approved: false` or
`user_consent: false` read as a call that worked, and a coalesced follower of an identical approval
sent a second push notice.

**The card keeps its command in sight and puts its why one tap away.** An approval always draws
its command under the title and description, with no show/hide toggle. What a connector call will
do (`effect`) and an unreachable machine stay on the card. The host's `why`, which machine runs the
command (`runs_on`) and what it can reach (`boundary`: files, network) open in a `Why this?` sheet
(`Details` when the host sent facts with no why), with the why sentence's backticked rule names as
code and the facts as label/value rows: `Runs on`, `Files`, `Network`. Each is drawn only when the
host sent it, so a host older than Hermes 1.0.8 draws the same card with no sheet row. The choices
the prompt offers still decide the buttons.

**The parser never requires a new key and accepts `request_id` as the prompt id.** An approval
event from an older or simpler host names its request `request_id`, the same id the answer route
takes; a question still needs `prompt_id`.

**Bot Chat forwards the same context and answers only an offered choice.** `_approval_event`
copies `why`, `runs_on`, `boundary` and `effect` when present, and derives the
legacy `allow_session` and `allow_permanent` from the offered choices. `answer_approval` refuses a
choice the open prompt does not offer, so a stale or hand-made request cannot settle it with an
answer the host would reject.

**A coalesced approval hook sends no second notice.** `coalesced=True` marks a follower that joins a
waiting identical request the leader already announced.

**A gate refusal envelope is a call nobody ran.** `callOutcome` reads `approved: false` or
`user_consent: false` as `refused`, as it does `status: "blocked"` (amends ADR 0098).

**Gots adds no policy control.** A saved rule from an expired prompt exists only on the TUI
gateway's JSON-RPC `approval.save_rule`; the run routes and hooks Gots reads carry no such action.
The preapproved-only mode switch and its report are Hermes's own command, and a room's approve
takes only `once` or `deny`.

## Considered options

- **Drawing Hermes's full desktop card: a facts table with a source label per fact.** Rejected: the
  docked card is a phone composer; source labels and a table cost more room than the facts help.
- **Hiding the command behind a toggle until a tap.** Rejected in review: the exact command is the
  thing being approved, so hiding it made the card taller with copy and pushed the decision off the
  command itself. The why and reach moved to a sheet instead.
- **Stacking why, machine and reach as muted paragraphs under the command.** Rejected in review: it
  crowded the decision area and wrapped the why sentence to four lines on a phone; a sheet keeps the
  card to what is being decided and lists the facts as scannable rows.
- **Saving a rule when an expired prompt settles.** Rejected: the run routes and hooks Gots reads
  carry neither the action nor the pattern key for it; Hermes keeps its `rule_proposal` on the
  gate's own data (`approval/expired_rules.py`) for the TUI's expired-rule flow, not on a prompt
  or status.
- **Reading the refusal's `BLOCKED` text instead of the envelope fields.** Rejected by ADR 0098: the
  fields are the contract and message words can appear in ordinary output.
- **Showing the context on the work row as well as the card.** Rejected: a row is one line and the
  decision is made on the card.
- **Sending a notice for each coalesced follower.** Rejected: the requests are identical and one is
  already shown with its buttons.

## Consequences

- `app-next/src/lib/approval-context.ts` owns the parsing and wording; `scripts/test-approval-context.mjs`
  and `scripts/test-prompt-dock.tsx` pin the words, the unchanged old-host card and the offered
  buttons. `scripts/test-chat-place.tsx` drives the context from a run event to the card.
- `plugin/bot_chat.py` carries the fields to a delivered turn's stream and status; a v1.0.4 host's
  prompt reads as before. `plugin/events.py` ignores a coalesced follower's pre-approval hook.
- The chat spec's approval moment and its prototype show the context; `redesign-docked-cards.stories.tsx`
  draws the context card, an unavailable machine and a once-or-deny card.
- A gate refusal that arrives without `status: "blocked"` now reads refused, so a preapproved-only
  skip or a denied non-terminal tool is not drawn as completed.
