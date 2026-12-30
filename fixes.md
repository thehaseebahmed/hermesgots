# Known open problems

# AFK's project routes

## Risky

### 1. Three routes carry the same project preamble

`plugin/__init__.py`'s `project_tasks`, `project_afk` and `post_project_afk` each spell out the same
opening — `unauthorized`, `request.match_info["project_id"]`, `clones.is_pending_id`, `resolve_project` —
so there are three copies of it.

- Cost: a change to how a project route authenticates, resolves a pending clone or answers an unknown id
  lands in three places, and the next project route copies whichever it lands beside.
- Suggested fix: one helper answering the project, with the pending-clone answer passed in as the
  caller's own — `tasks.empty()` for the frontier, a 409 for the switch.
- Why it is risky: the pending-clone answer deliberately differs per route today (a project still cloning
  has tasks that are empty, but no switch to offer), so the shared shape needs a parameter for it, for a saving of
  three lines per route.

---

# Pull requests

## Risky

### 1. A batch's chains outlive the answer, and ticks stack them

`session_prs_batch` stops waiting at `PRS_BATCH_DEADLINE_S` and cancels what is still out, but a chain
already running on a worker cannot be cancelled: it runs to `github.READ_TIMEOUT_S` twice over (the slot
wait, then the socket), and the next tick starts another `MAX_OUTBOUND` of them beside it. A probe of
three ticks left 4, 7 and 10 threads over baseline, all answering `unread`.

- Cost: on a bot whose GitHub is slow, a device polling every ten seconds adds three long-lived chains a
  tick. Bounded per tick, not over time.
- Suggested fix: register the in-flight reads per (home, session) so the next tick joins one already
  running rather than starting a second — the shape `_resolving` already uses for `merges.check` — and
  give each chain a deadline the read itself honours.
- Why it is deferred: the in-flight map has to outlive a request and nothing in the plugin currently
  owns that lifetime; it wants its own change and its own test.
- Still on the shared executor: `merges.check` — the resolve pass a batch starts — runs through
  `run_in_executor(None, …)`, so its GitHub reads sit on the pool the transcript's own read draws on.
  It is off the answer path and once per batch, which is why it was left; moving it onto the chains'
  pool would make it queue against the batch's own reads.

## Careful

### 1. "Still live" is re-written at every place that looks at a pull request

`("open", "draft")` is spelled out in `plugin/ship.py`, `plugin/merges.py` and `plugin/github.py::_live`.
`_live` handles the raw API row; the other copies test a normalized dict, so they can't call it.

- Cost: what counts as a live pull request can drift between the sites.
- Suggested fix: a `github.is_live(pr)` over the normalized dict, with `_live` delegating to a shared
  `LIVE_STATES`, and every site moved onto it.

### 2. A failed batch is remembered for its own `limit` only

`_pr_failed`'s key includes the read's `limit`, so a batch failure (`limit=None`) is invisible to
`pull_request`'s capped read (`limit=1`) that `merges.check` and `alerts` make: at a dead GitHub they pay
a fresh chain each pass instead of reading the remembered failure.

- Cost: two callers pay one chain per repo every five minutes while GitHub is unreachable — small, and
  much better than the storm it replaced, but not the economy the failure cache was added for.
- Suggested fix: key the failure on `(repo_root, branch)` and keep the cap in the answer rather than the
  key, the same reshape the answer cache wants.
- Why it is deferred: it changes what a cached answer may be served for, and the tests pin the current contract.

---

# Skills and the request's profile

## Risky

### 1. The profile's skill scan has no cache of its own

`plugin/skill_catalog.py::read` runs Hermes's scan inside `_profile_scope`, which holds the
process-wide skills lock for the whole scan. Hermes caches the result, but its cache key ignores the
skills directory, so two profiles alternating force a full re-scan each time; a reviewer measured
~936 ms cold for 66 skills and ~31 ms warm on this host, against 0.2 ms for a Hermes-side cache hit.
Two `/skills` requests for different profiles can never overlap — both want the same lock.

- Cost: the first menu open per profile per warm window pays a full scan, and a multiplexed host
  serialises them. At the app's call rate (once per page per bot, only when the menu opens) that is
  not a problem today; it is the shape that gets slow when more screens want the list.
- Suggested fix: a small per-profile TTL memo in `skill_catalog` (return the last list for ~30 s),
  keeping the scan in `asyncio.to_thread` as it is.
- Why it is risky: it adds plugin-side state and a staleness window to a route that is currently
  stateless, and the cost is unmeasured under a real multiplexed host — the numbers above come from
  one profile pair on one machine. A cache wants a test that pins both hit and expiry behaviour.

## Careful

### 1. `_request_profile` swallows every failure as "the launch profile"

`plugin/__init__.py::_request_profile` wraps the import and the contextvar read in one `try` that
returns `None` on any exception, and `None` means the launch profile to its callers.

- Cost: a Hermes that renames or moves the contextvar answers with another profile's data instead of
  failing, and the log says nothing.
- Suggested fix: narrow to `except ImportError` (the only expected case) and
  `logger.debug(..., exc_info=True)` otherwise.
- Why it is careful: narrowing changes what a caller sees for an unexpected exception, and the app reads
  a 500 as "no plugin".

---

# A chat's lineage in the plugin

## Risky

### 1. The model history walks two session ids where the plugin walks lineage four times

`plugin/model_changes.py::read(path, session_id, also=None)` takes the resolved session and the id the
app asked with, and `/context` passes exactly those two. A chat compressed twice reads A, B, C: the
route resolves `asked_id` (A) to the live session (C), so the read covers C and A and never looks at B
— the middle session, whose rows are where a long chat's older dividers were recorded. The plugin
already owns the walk this needs (`delegation._lineage`, `push._lineage`, `sessions.record_for` and
`stream.chat_session` each climb `parent_session_id`), and this is a fifth, one-hop copy of it.

- Cost: a chat compressed more than once loses the dividers recorded under its middle sessions, while
  the same host answers for the sessions on either side of them; and the fifth copy is a fifth place
  a change to how Hermes names parents has to land.
- Suggested fix: one lineage helper over the store's `sessions` table, read by `model_changes.read`
  (every ancestor, not two ids), with the four callers above moved onto it where their own shape
  allows.
- Why it is risky: it rewrites `delegation.py` and `push.py`, and
  each of the four walks stops where it does for its own reason (delegation caps at the parent for the
  child list; `record_for` stops at the project session). It wants its own task, with the plugin suite run over it.

### 2. The lineage walks don't agree, and `state.db` is opened in many places

`sessions.chat_session` follows only a compression continuation. `push._lineage` (`plugin/push.py`)
and `record_for` (`plugin/sessions.py`) follow any parent and stop at `MAX_PARENT_HOPS` (5). A chat
compressed more often than that resolves to a mid-chain session for push's title and mute while
`runs/live` resolves it to the root. Several modules also open `state.db` with their own copy of the
read-only URI, timeout and error policy.

- Suggested fix: one read-only reader with one error policy, and one `lineage(home, session_id, stop=...)`
  over it, with the stop condition as its argument.
- Why it is risky: the callers feed worktree resolution (`record_for_call`) and push routing, so a wrong
  id writes a session's plan or a notification under another chat.

---

# Plugin test set-ups

## Careful

### 1. Test set-ups hand-roll the temp Hermes home

`plugin/tests/_helpers.py::temp_hermes_home` holds the throwaway home and the fake `hermes_constants`
patch, but `test_library.py`, `test_plan_mode.py` and `test_community.py` still build their own.

- Cost: a change to how the plugin resolves its home, or to the module it imports it from, lands in
  one and silently not the others.
- Suggested fix: `self.home = temp_hermes_home(self)` in each set-up.
- Why it is careful: `test_plan_mode.py` re-patches `hermes_constants` mid-test and one set-up in
  `test_library.py` wants a `files/` root rather than the home, so read each site before moving it.

---

# Drafts in the chat sync

## Risky

### 1. The feature gate strips the draft from the merge base, not only from the payload

`app/src/lib/chat-sync.ts::localChats` builds one document that is both what is POSTed to `/chats`
and what the merge compares. It drops `draftText` when `hasFeature(host, "draft_text")` is false, which
is the case both for an older plugin and when `/info` could not be read.

- Cost: after a failed probe, a newer record can go out without the draft the plugin holds, which the
  merge can read as "this draft was cleared".
- Suggested fix: keep the payload and the merge base apart, or let an unconfirmed probe mean "don't
  push this record" rather than "send it without the draft".

### 2. An oversized record fails a whole bot's chat merge on the plugin's measure, not the app's

The app sizes a record as UTF-8 bytes of `JSON.stringify` (`chat-sync.ts::DRAFT_RECORD_CAP`); the
plugin measures `json.dumps` with the default `ensure_ascii=True` (`plugin/chats.py::_validate`), where
one non-ASCII character is six bytes and an emoji twelve. A large non-ASCII draft can pass the app and
be refused by the plugin, and the refusal is for the whole `POST /chats`.

- Cost: that bot's chat list stops syncing until the text shrinks.
- Suggested fix: measure on the plugin's scale in the app, and let `_validate` drop an oversized field
  and answer 200 with what it dropped, so one record never costs the whole merge.

---

# The stored account

## Risky

### 1. The fallback account is a stub, so an unverified load loses the avatar and the name

`identity-session.ts::storedUser` builds a `User` from the stored access token's claims alone, and
`native-account.ts::identityUser` and `account.ts` hand it to the app when Identity can't be asked.
`pictureUrl` and the name are missing from it.

- Cost: a device that loads offline shows an account with no face and no name, which reads as half
  signed in.
- Suggested fix: keep the last full `User` beside the tokens and fall back to the claims stub only
  when none was ever stored.
- Why it is risky: it changes what the session store holds, so it needs the same single-flight and
  re-read care the tokens have.

---

# Calculations that belong on the plugin

## Risky

### 1. Tool results are still interpreted in the app

`app/src/lib/tools.ts` reads a call's result (`callOutcome`, `settleTool`, `exitCode`, `taskCount`)
and `app/src/lib/tool-calls.ts::patchStats` counts the lines a patch moved, so every device works out
its own verdicts from whatever text it holds (ADR 0006).

- Cost: the verdict read from a stream's short preview can differ from the one read from the whole
  transcript later, and the plugin, which sees the full result, is asked none of it.
- Suggested fix: the plugin states each call's verdict; `migrations/cluster-d.md` is the work order.
- Why it is risky: it adds a route that walks a transcript and changes when a verdict appears.

---

# Plugin features the app can't confirm

## Risky

### 1. The capability probe answers "no" when it couldn't ask

`app/src/lib/plugin-info.ts::hasFeature` answers `false` both when a plugin lacks a feature and when
its `/info` could not be read. Its callers act on the `false`: `chat-sync.ts` leaves the draft out,
`thread-marks.ts` says a room's host can't rename it.

- Cost: a passing failure reads as "this host has no such feature".
- Suggested fix: a third answer, unknown, that every caller reads as "keep what we have".
- Why it is risky: a shared contract change across several modules and their tests.

---

# Delegation and stops

## Careful

### 1. A fan-out whose `state.db` read fails is never retried for that run

`delegation.sweep_stops` marks a run as handed *before* it reads the session's children, and
`delegation.children` swallows a `sqlite3.Error` into `[]` (a 2-second timeout is the common cause). So a
stop that lands while the store is locked names no children, settles no wakes, and never looks at that run
again — so the stop needs a second press.

- Cost: a transient lock loses both halves of a stop for that run, permanently, with one debug line.
- Suggested fix: have `children` answer three ways (children, none, couldn't tell) and mark the run handed
  only when the read landed; the sweep then retries the run on its next tick. `stop_all` wants the same
  distinction — it currently answers `stopped: 0` for a read that failed, which reads exactly like a
  session with nothing to stop.
- Why it is deferred: `children` is the read the app's cards, both stop routes and the wake watcher all
  share, and widening its answer is a change across those callers rather than to the stop path alone.

---

# Error messages

## Careful

### 1. The error-message fallback is written out by hand

`error instanceof Error ? error.message : "…"` stands 28 times across 24 files in `app/src`, although
`app/src/lib/profile-words.ts::words` already does this for some screens.

- Cost: a change to how a host's refusal is shown has to be found in every copy.
- Suggested fix: one shared helper, with every site converted in one pass.
- Why it is careful: the fallback sentences are user-facing, and a bulk change can alter one silently.

---

# Running calls

## Careful

### 1. `status === "running"` is spelled by hand

The test for "this call is running" is written out in `app/src/lib/thinking.ts` (twice),
`app/src/lib/tools.ts`, `app/src/lib/spawn.ts` and `app/src/chat-next/steps.ts`.

- Cost: a renamed or added status is a find-and-replace with nothing failing if a site is missed.
- Suggested fix: `isRunning(tool)` in `app/src/lib/tools.ts`, used at every site.

---

# Queued steers

## Risky

### 1. A queued steer's marker text is re-parsed out of the queue item's own request body

`plugin/outbox.py`'s `steer_text` recovers the `<attachment>` marker lines a queued steer will carry
by re-reading the request body the app composed (`_item` → `_files` → `_body_text`), because the item
stores the send as the wire request and the attachments as metadata, not the composed text itself.

- Cost: the app's wording and the plugin's recovery of it are coupled through the request body's
  shape, so changing the marker sentence in `app/src/lib/attachment-text.ts` moves a test in `plugin/tests` that
  reads it back through JSON, and a reader of `outbox.py` cannot see where the text came from.
- Suggested fix: let the queue item carry the composed steer text directly — a field beside
  `attachments` — so `steer_text` reads what the app wrote and `_body_text` loses its re-parse.
- Why it is not applied here: the pairing is load-bearing today (Hermes hands an unread steer back
  as the text the model read), so the field is a
  contract change across the app, the plugin and the stored shape of every queued item — its own task.
- Why it is risky: an item queued by an older app must keep steering correctly against a newer
  plugin and vice versa, so the new field has to fall back to the body re-parse for as long as old
  items can exist.

---

# Push configuration

## Risky

### 1. The Firebase flag freezes at module load

`nativeConfigured` (`app/src/lib/push.ts`) reads `VITE_FIREBASE` once, when the module is first
imported.

- Cost: a test has to set the flag before it loads the app, or it silently tests the web build.
- Suggested fix: read it when called.
- Why it is risky: every native branch of push reads it.

---

# Tool calls sent through `tool_call`

## Careful

### 1. The stream never names the tool inside a `tool_call` bridge

The transcript path unwraps Hermes's `tool_call` bridge (`app/src/lib/tool-calls.ts::describeCall`),
but the live run events carry only the name `tool_call` and a preview, and `app/src/chat-next/state.ts`
draws them as they come. A wrapped `delegate_task` spawn is a plain tool row while it streams and an
agent card once the transcript is read.

- Cost: the card for work that is running is missing until catch-up.
- Suggested fix: have Hermes's run projection carry the inner tool's name. Inferring it from the preview
  is what ADR 0053 rejected.
- Why it is careful: the default for an unknown call must stay a tool row, never a card.

---

# Compaction dividers

## Careful

### 1. An in-place compaction's divider carries no size

`plugin/compactions.py` sizes only the rotation marks: `_sizes` is keyed by session id, and an
in-place mark has no session of its own to name, so the default compression mode draws a bare
`Compaction` divider forever while a rotated host still says `168k of 200k`. The figure is not
unknown to the system — `plugin/context.py` upserts it on every call — but the `context` table's
primary key is `session_id` (`plugin/store.py`), so each call overwrites the pre-compaction
number before anything can read it.

- Cost: the divider's main signal is missing on the path most hosts actually run, and differs by
  Hermes config; a reader can't tell a 15k compaction from a 190k one where it matters most.
- Suggested fix: capture the size where the compaction happens rather than deriving it later — a row
  per compaction (a `compaction_sizes` table, or `context` keyed by session and time) written by the
  `post_api_request` hook when that session's summary count moves, the previous call's
  `prompt_tokens` being the context just before.
- Why it is risky: a schema plus a hook on the host, which has to stay correct while the app is
  closed, so it is plugin work with its own migration and its own tests — a task, not a cleanup.

---

# Attachments in a thread

## Careful

### 1. A photo a message named by address is dropped, not drawn

`splitAttachments` reads `[Image attached: <url>]` as part of the host's trailer and drops it, so the
line stops reading as the user's words — but nothing draws the photo behind it: `Attachment` carries a
`path` on the host, never an address.

- Cost: a message whose photo arrived as an `image_url` rather than a file shows neither the words nor
  the image, where before it showed the host's handle as its text. The path form, which is what this
  app's sends produce, is drawn.
- Suggested fix: give `Attachment` a `url`, and let a cell
  draw from an address, so the fold keeps the reference instead of dropping it.

### 2. The sentence the host writes for a wordless photo still reads as the message

`restore_api_images` gives a message that carried a photo and no text of its own the words "What do
you see in this image?", and the row's text then opens with them. `splitAttachments` drops the hint
line and the placeholder but not that sentence, so a row written that way would draw a question the
user never asked.

- Cost: nothing today — every message this app sends carries a `<attachment>` marker text part, so the
  host never reaches that branch for a Gots send.
- Suggested fix: pin the sentence beside the hint lines and drop it where the row carries no marker,
  the same condition as the hint-drawn photo, so a user who typed it keeps their words.

### 3. A steer that carried a photo draws its words and no photo

`app/src/chat-next/fold.ts` folds a steer to its words (`steerWords`), and the steer carries no files,
so a photo steered into a running reply is not drawn.

- Cost: a steered photo is invisible. Nothing is lost on the host.
- Suggested fix: give the steer part a `files` list the way a turn has one and draw it with the thread's
  media components.

---

# A waiting prompt and a dead stream

## Risky

### 1. A status read that confirms no prompt cannot settle a wait

`readRun` (`app/src/chat-next/api.ts`) answers `undefined` both for "the host holds no prompt" and for
"the host could not be asked", and `driver.ts::readWaiting` acts only when a prompt was found. The run's
status can raise a wait and never settle one.

- Cost: a prompt answered elsewhere while this page's stream is dead stays on screen until the rejoin
  replays `clarify.settled` or the turn ends.
- Suggested fix: make the read three-state (the prompt, "none", "unknown") and settle a held wait only
  on a "none" that landed.
- Why it is risky: every wait reads through it.

---

# Dictation in the plugin

## Careful

### 1. A Retry re-uploads the whole take into a drain allowance fixed for the take it replaced

Shorter Pieces raise what a full take costs to decode: the bench's own record reads 12.1 s of decode
for 58.7 s of speech under the old rule and 21.7 s under the new one, 0.206 → 0.370 decode-seconds per
spoken second. A Confirm only ever drains the backlog, so that number is invisible on the ordinary
path — but a Retry (and a restored take) re-uploads every Piece at once, and `plugin/dictation.py`'s
drain is bounded by one `QUEUE_SECONDS = 30.0` however much is waiting. The longest take that fits
therefore drops from roughly 145 s of speech to roughly 81 s, and a Retry inside that band re-uploads
in full and then answers 504 "The take is still being heard." — a take whose audio was fine.

- Cost: a failed Retry on a long take, after the whole upload has been paid, on the network where a
  Retry is most likely to be pressed.
- Suggested fix: make the drain's allowance a function of what it owes (the Pieces held, or the
  decode rate the host has observed), or start its deadline when the last Piece lands rather than when
  the first arrived; failing that, bound how much of a take a Retry re-sends.
- Why it is deferred: the allowance is the host's, and how long a Stop may wait is a decision of its own.

### 2. A cloud upload that hangs keeps its thread, its context and the take's audio

`plugin/dictation.py`'s `run_bounded` starts a thread per bounded call and waits `CLOUD_SECONDS` (300 s)
for it. A vendor call that *refuses* returns in milliseconds and leaves nothing behind — measured: 20
`ConnectionRefusedError` uploads, 0 live threads, 0 takes. A vendor call that *hangs* cannot be
interrupted, so its thread outlives the Confirm that gave up on it, and nothing counts them.

- Measured: 5 timed-out cloud uploads left 5 live
  `gots-dictation-upload` threads (`threading.active_count()` 2 → 7), each still holding the take's
  joined audio (up to `MAX_BYTES`, 9 MB). The thread carries the request's profile
  scope, so each also holds that bot's home override and `.env` mapping for as long as
  the vendor sits on the call.
- Suggested fix: register live decoders under `_takes_lock` and refuse a cloud upload (409) once two
  are stuck, or run them on a two-wide shared executor instead of a fresh thread each. The first adds a
  refusal the app has no state for; the second changes how every bounded call is scheduled.
- Why it is deferred: the fix is a concurrency change to the Confirm path with a new refusal the app must be taught, which is a task of its own.

---

# Notification taps

## Careful

### 1. A notification for a session continued into a new chat can open the discarded row

`chatIdForSession` (`app/src/lib/push.ts`) takes the first row the `hermesSessionId` index answers,
with no preference for a live one. A session continued into a new chat leaves the old chat discarded
under the same session id.

- Cost: the notification can open a chat the reader has already left.
- Suggested fix: prefer a row with no `discardedAt`.

---

# Markdown in messages

## Careful

### 1. A message that never streams is still parsed through the streaming block splitter

`app/src/components/markdown.tsx` splits its text with `markdownBlocks` and renders each block on its
own, which builds a pipeline per block. The split keeps a streaming reply's finished blocks memoised and
buys a finished message nothing.

- Suggested fix: render a non-streaming message as one block.
- Why it is careful: the saving is small and it adds a second mode to a component every reply uses.
