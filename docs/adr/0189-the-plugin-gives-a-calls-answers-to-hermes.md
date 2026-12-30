# The plugin gives a call's answers to Hermes

**The question:** Hermes asks a clarify call's questions one prompt at a time on a `/v1/runs` turn
(`_clarify_callback_sync` in `gateway/run_turn_runner.py`): the next prompt opens only once the one
before it is answered, and the whole-form answer (`clarify_batch`) is offered to its local viewers
alone. The app shows the call as one form, so the answers a reader gives ahead have to wait for their
prompt. ADR 0163 and 0174 held them on the device and had the mounted card send each one when the page
noticed the next prompt. That chain needed the chat open, a stream or a read to notice the prompt, and
the words to match. Reported from a phone after both: answers given ahead went in one per visit, the
reader leaving and opening the chat again for each.

**The decision: Send hands the plugin every answer from the asked question on, and the plugin answers
each prompt as it opens** (`plugin/clarify_answers.py`, `POST`/`GET runs/{id}/answers`, feature
`clarify_answers`). A watcher per run reads the run's own projection in process (`run_projection`, the
account `GET /v1/runs/{id}` serves) and answers the open prompt through Hermes's own route,
`POST /v1/runs/{id}/clarify`, on loopback with the key the app's request came with. Hermes's
`on_session_prompt` hook wakes it the moment a prompt opens; a host without that hook is read every two
seconds, so the hook is speed and never correctness. No new layer stands in front of Hermes: the plugin
is a client of Hermes's own route, the one the app used.

**The plugin never guesses.** A prompt whose question is not the next held answer's, a refusal, an answer
given somewhere else, or a run that ended stops the hold, and the question is the reader's again. A
request that never landed, a timeout or a 5xx is tried again on the next look. The card follows the
plugin's own account (`GET runs/{id}/answers`) while it waits, and a hold that stopped — or one a
restarted host no longer has — hands the card back on the asked page with the plugin's reason.

**The thread reads what the plugin gave, and claims nothing before it.** Hermes's stream completes a
clarify with no result, so the plugin's account carries the answers Hermes took (`given`), and the
page writes each onto its call as the prompt it draws moves. A call that ended with nothing on it
in the thread's unfinished last turn draws no card rather than "No answer": its answer is on its way,
and once the turn has ended the host has said how the call ended.

**The hold is held in memory, not in `gots.db`.** A hold is only ever good for its run, and a gateway
restart ends the run, so a row that outlived the process would answer nothing. The device keeps that it
handed the form over (`TakenForm.handed`), which is what makes a chat opened again ask the plugin rather
than send anything itself.

**Amended 2026-12-03: the card leaves at Send, and a hold has a name.** A card that stayed up while
the plugin gave the answers was redrawn on each prompt Hermes opened, so a reader saw it page through
answers already given, or stay until the chat was opened again. Once the form is handed, the card is
hidden and the composer takes its place; it stays mounted out of sight, because it is what hears the
plugin stop a hold, and comes back on the asked page only then. A run can ask a second call after the
first, and the plugin replaces its hold on that call's Send, so the page used to write the first call's
account onto whichever call was unanswered: the first sheet drawn again after the bot's reply, and the
second sheet's answers nowhere. Each hold now carries an id (`hold`, plugin 0.141.0), and the form keeps
that id and the clarify call it was handed for; an account under another hold, or onto another call,
is not written.

**Superseded:** the card's own drain of a form held on the device (ADR 0174's sends) where the host
advertises `clarify_answers`. A screen whose host does not keep its old path; `MIN_PLUGIN_VERSION` is
0.141.0, the first plugin that names its holds.
