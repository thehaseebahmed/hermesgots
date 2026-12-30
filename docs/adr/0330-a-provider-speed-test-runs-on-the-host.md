# A provider speed test runs on the host

(2026-12-24)

Settings › Developer › **Speed test** gives the same coding job to one model on several providers
and compares how each did. It is built in the plugin (`plugin/speed_test.py`): the app starts a test,
reads it back and can stop it, and the test runs to the end with the app closed.

**The job is fixed and checked by the plugin, not by the bot.** Each session gets a fresh copy of
`plugin/speed_task/workspace` (four functions of a small ledger to write so that its unit tests pass)
in a folder of its own, posted as an ordinary `/v1/runs` run naming the contestant's `provider` and
`model`. After the run, the plugin runs `speed_task/check.py`, which the agent never sees, over the
folder: cases the visible tests don't hold. A session passes only when all of them pass, so a reply
that says it is done over a broken module fails.

**The figures come from Hermes's own per-call hook.** `post_api_request` gives each model call its
start, its first streamed chunk, its end, its tokens (cache reads and writes apart) and the
provider, model and response model that served it. Each session gives one value per figure; a
contestant shows the median of its sessions with the lowest and highest beside it:

- **Job time**: the run's own created-to-finished time, tools included, over passed sessions only.
- **First token**: a session's median time from a model request to its first streamed chunk.
- **Output speed**: output tokens over the time from first chunk to end, summed over the calls.
- **Cache reads**: cache-read tokens over prompt tokens, or no figure where the provider reports none.
- **Cost**: Hermes's own session cost, or none where Hermes has no price for the model.

**A fallback is left out, not averaged in.** A call served by another provider, model or endpoint
than the one asked for marks its session as fallen back, and that session counts in no figure.
Hermes names every `providers:` endpoint `custom` on the call, so `custom` matches any provider that
isn't a built-in by that name and the endpoint address decides. A response model unlike the one asked
for (a dated version, another build) is shown as *served as*.

**Concurrent requests are measured after the sessions, straight at the provider.**
`plugin/speed_probe.py` times a few single short requests, then sends the same request 2, 4, 8, 16
and 32 at a time. A lot is held when every request is answered and the slowest quarter takes no more
than 1.75 times what one takes alone; past that the provider is answering in turn, not together. A
lot that isn't held is sent once more, then ends the climb, and the figure is the largest lot held
("32+" at the top). It uses the client Hermes resolves for the provider, so the address, key and wire
are a bot's own, but not `/v1/runs`: Hermes caps its own runs at ten and retries a refusal, and both
would be measured in place of the provider. It runs last, one contestant at a time, so a rate limit it
hits slows no session. It can't tell a limit on connections from one on requests a minute, so what
the provider said is kept beside the figure. The reader can turn it off.

**A round is scored, and the final score is the mean of the rounds.** A round is the nth session of
every contestant. Once all of them have ended, each figure is a share of the round's best: job time
counts 40, first token, output speed and cache reads 20 each. A session that failed its check, broke
or fell back scores 0, so reliability needs no figure of its own. Concurrent requests, against the
most any provider held, are 15% of the final score where they were measured. Everyone is scored on the
same figures: one that a passing contestant has no value for (a provider that doesn't report its
cache) is left out for all. Scores are worked out on read from the kept figures, so a change to the
weights rescores old tests. Scores compare the providers of one test and mean nothing across tests. A
lone provider gets none.

**Order is the reader's choice, and one at a time is the default.** *One at a time* runs every
session in turn, round-robin over the contestants, so no two share the host or a rate limit and a
slow hour lands on everyone. *Side by side* gives each contestant a lane: its sessions in a row, the
lanes together, which is quicker and shares the host's CPU between the tools. One test runs per
profile at a time.

**A test cleans up after itself.** A session's folder is deleted once it is checked, and its Hermes
session through Hermes's own `DELETE /api/sessions/{id}`. What stays is the test's record, one JSON
file under `plugin-data/gots/speed-tests/`, the newest 20 kept. A test the host was restarted under
reads as interrupted.

## Considered and rejected

- **Timing from the app.** First token and speed measured on the phone include its network and stop
  when the app sleeps; the plugin's hook measures the provider alone and keeps going.
- **Calling providers directly from the plugin for the sessions.** It would skip Hermes's own provider resolution,
  credentials and prompt caching, which are what a bot's real sessions run through.
- **The bot judging its own work.** A model that says DONE is not evidence; the hidden check is.
- **Scoring against fixed marks** ("one second to first token is 100"). A mark that suits one model is
  wrong for another; the round's best is fair to all.
- **Cost in the score.** Hermes has no price for many providers and a subscription has none per
  session, so cost is shown beside the score instead.
- **Averages.** Five sessions are few; a median with the range shows the spread one slow session
  would hide.

## Consequences

- Every session spends real tokens on the reader's accounts: 5 sessions on 3 providers is 15 runs.
  Concurrent requests add up to 65 short ones a provider, and a lot sent again adds its own.
- The job needs the local terminal backend, since the session's folder is on the host.
- The test runs the agent's own module on the host, as the agent itself already did.
