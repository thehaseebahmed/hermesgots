# A Main's turn is published onto the run the app follows

**Amends [ADR 0160](0160-a-bot-s-main-is-its-host-s-bot-chat.md)**, whose rule stands: a bot's Main
is its host's Bot Chat, and the Desktop, the TUI and Gots read one conversation as the bot's own.

A Bot Chat is a **local** session the gateway's session authority owns. From Hermes 1.0, a
`POST /v1/runs` bound to one is *delivered* to that session's FIFO rather than run on the request
(`gateway/platforms/api_server_bot_chat.py`): the run keeps its id, its stop route and its receipt,
and the API server drives it from that receipt alone
(`api_server_runs._execute_run_via_live_owner`). Nothing else reaches the run — no text deltas, no
tool frames, and no `approval.request` or `clarify.request` — because the turn is not the request's.
So an app that follows runs, which is every screen Gots has, saw a Main's reply arrive only on the
transcript catch-up, and could never see or answer what its turn was waiting on. Side chats and Code
sessions are ordinary API sessions, which is why they were unaffected.

**The decision: the plugin publishes a delivered turn onto the run, from where the turn runs.**

- **Its writing and its calls** come off the live session's event stream, which the plugin observes
  in process (`bot_chat.py`), and are published as the run events the app already reads:
  `message.delta`, `message.interim`, `tool.started`, `tool.completed`. The generation is learned
  from the session's own `message.start` at the claim, so a turn the session ran before this one
  reaches no run.
- **Its prompts** come off the session's pending controls. An approval is published as
  `approval.request` and a question as the one-question set the app draws (`clarify.request`), and
  the run's status reads `waiting_for_approval` while either waits, so a list shows the chat waiting
  without the chat open.
- **Both answers are settled in process**, because Hermes's own routes cannot serve a delivered turn:
  `POST /v1/runs/{id}/approval` and `.../clarify` answer the run's *admission*, and a delivered turn
  is the one path that binds none (`_admit_run_to_authority` is skipped when the turn was handed
  over). So the approval travels on a plugin route of its own (`runs/{run_id}/approval`), and every
  answer — the one the app posts, and the one a notification's button presses — is settled through
  the session authority: subscribe, respond in the prompt's generation, detach.
- **The actor is the session's owner.** A Bot Chat is a local session, and the authority refuses a
  write into one from any other subject (`same_owner`); the subject named is the one Hermes's own
  delivery acts as and the one this plugin mints a Main as (ADR 0252). A host that names no owner
  acts as `api` with `session:operator`, the capability an owner-less write is let through by.
- **The app's answer falls through to the plugin.** It posts to Hermes's route as it always has, and
  on the one refusal that means "nothing waits there" (`approval_not_pending`, `approval_not_active`,
  `run_not_found`) it posts the same choice to the plugin before a card settles as expired. Every
  other host and every ordinary run keeps the one request it made.
- **The clarify hold reads the same projection** (`bot_chat.projection_of`), so the answers a reader
  gave ahead still go in one at a time.

## Corrected on 24 December 2026: what the plugin must be, not only read

Main's prompts still went unanswered on a real host, and a message sent into its running reply only
ever queued. Three things were missing.

- **Which turn is running is the authority's to say.** The projection read an execution state and
  generation off the live session, which holds neither on any Hermes release, so it never published a
  prompt; the tests' stand-in had both fields, so they passed. It reads the authority's own fence
  now (`SessionAuthority.executing`), and the stand-in holds only what Hermes's class holds.
- **A running turn always has a viewer who can answer.** Hermes declines a delivered turn's question, and a
  scheduled job's card, at once when no attached viewer could answer it (`session:respond`,
  `session:approve`), and an observer is not a viewer. The projection attaches one as the session's
  owner while the turn runs, and only where no other viewer could answer. A turn's start wakes the
  sweep (`pre_llm_call`), so the viewer is there before the model can ask. Hermes also reads a viewer
  as somebody watching, which this one is not: it is marked parked (`live.parked`), so an archived
  chat's background results stay notes, and a close its attach called off (`pending_closes`,
  `orphan_closes`) is handed back when it detaches.
- **A steer is settled in process too.** `POST /v1/runs/{id}/steer` answers `409` for a delivered
  turn, so the queue took every one back. `outbox.steer` hands Main's to
  `gateway.session_busy_controls.correct`, the step the Desktop's own steer takes. Words the turn ends
  without reading are the session's next turn, which Hermes sees to.

With somebody able to answer, a prompt nobody does answer now holds the turn for Hermes's own limit
(`agent.clarify_timeout`, 90 seconds by default, and `approvals.timeout`, 300), as in every other chat.

## What this costs, said plainly

- The plugin now reads Hermes internals by name — `_run_statuses`, `_run_streams`, the session
  authority's `controls`, `event_stream.observers`, `executing`, `attach` and `respond`, the busy
  controls' `correct`, and the delivery that causes it all — and `.github/scripts/check-hermes-internals.py` pins each of them, so a host that moves one
  says so on a pull request rather than on a Main that has gone quiet.
- A delivered approval costs one refused request before the plugin's route answers it. That is the
  price of leaving every ordinary run's answer exactly as it was.
- A frame of a delivered turn reaches the app a beat after the session published it, on the loop
  rather than the agent's thread. That is the same beat any run's events take.
- A turn that a Desktop started before this run, on the same chat, is not relayed into it: the
  projection binds to the first claim the session displays after the run was delivered.

## Alternatives considered

- **Run the turn on the request** (bind the Bot Chat as an API conversation). Hermes refuses it as a
  second writer beside the FIFO's owner (`permission_denied`), and ADR 0160 put the chat in the
  authority's hands precisely so the two surfaces answer with one conversation.
- **Give Main its own API session and leave the Bot Chat to the Desktop.** Every screen would work
  at once, and the bot's Main would stop being the conversation the Desktop and the TUI show it as.
  That is ADR 0160's decision, and this change does not reopen it.
- **Publish the prompts only.** It fixes the card the reader could not answer, and leaves a Main's
  turn with no live text and no tool cards while every other chat has both.
- **Point Hermes's own approval route at the Bot Chat's queue** (`_run_approval_sessions`). It reads
  as the cheaper answer, and it is dead on every host that delivers: the route branches to the
  authority before it looks at that map, and the admission it wants does not exist.
