# Cluster D — tool results

## Goal

What a tool call returned, whether it failed, and how many lines a patch moved are facts about the
transcript, so the plugin reads them out (`docs/adr/0006-calculations-belong-on-the-plugin.md`). The app
renders the verdicts it is handed and keeps only its wording.

## What the code does today

`app/src/lib/tools.ts` interprets results:

- `callOutcome` answers `ok`, `failed` (with a reason) or `refused`: a `terminal` call by its
  `exit_code`, every other tool by `success: false` or a non-empty `error`, and a `blocked` status or a
  refused approval as a call nobody ran (ADR 0098, ADR 0300). It reads an envelope even when it is cut
  short.
- `settleTool` puts the result, the outcome and a patch's size on the row. `chat-next/messages.ts` calls
  it for every call that has a result.
- `exitCode` reads the exit code alone (`chat-next/steps.ts`), and `taskCount` reads a todo call's count
  from its label.

`app/src/lib/tool-calls.ts::patchStats` counts a patch's added and removed lines from its diff and reads
`files_created`; `writeStats` sizes a `write_file` from the call's own content. `app/src/lib/session-work.ts`
uses both, with `callOutcome`, for a session's changed files. A row is a `ToolEvent`
(`app/src/lib/chat-records.ts`).

The plugin reads transcripts the same way in `plugin/todos.py` (`read`), including the pairing that
refuses a bare tool row: `_answers_todo_call` only counts a `role: tool` row when the nearest earlier
assistant message made that call id.

## The contract

- **New module `plugin/tool_results.py`.** Walks a session's transcript (and its ancestors, as
  `todos.read` does) and answers, per tool call id:
  `{ "tool": "terminal", "outcome": "ok" | "failed" | "refused", "reason": "…" | null, "exit_code": 3 | null,
  "added": 12, "removed": 4, "created": true, "task_count": 3 }`, fields absent where they don't apply.
  Port the semantics of `callOutcome`, not its truncation-tolerant read: the plugin holds the whole row.
- **Route `GET sessions/{id}/tool_results`** answering `{ object, session_id, tools: { "<tool_call_id>": {…} } }`.
  A session with nothing to say answers an empty map, never a 404 (the app reads a 404 as a missing
  plugin). Feature flag `tool_results` in `info`'s `features`.
- **Bounded.** Cap it to the newest rows, the way `todos.MAX_ITEMS` caps its list, and say the cap in the
  docstring.
- **Pairing.** Refuse a bare tool row, as `_answers_todo_call` does, and answer for a delegated child
  session's rows too, since the app renders delegated transcripts.
- **`task_count` comes from the result, not a label.**
- **Display text stays.** `ToolEvent.result` is what the row shows; this moves the verdict, not the body.

## Steps

1. `plugin/tool_results.py` and tests: the failure and refusal rules, the patch line counts and
   `files_created`, a `write_file`'s created flag, `task_count`, a bare tool row refused, another call's
   id not answering for ours, and the cap.
2. The route and the `tool_results` flag.
3. The app reads the route, gated on the flag with `hasFeature` (`app/src/lib/plugin-info.ts`), and writes
   each verdict onto its row by `toolCallId`. `callOutcome`, `exitCode`, `taskCount` and `patchStats` go.
4. An older plugin (no flag) shows tool rows with no verdict, and nothing recovers the old behaviour.
5. The pretend host (`app/scripts/mock-hermes.mjs`) computes verdicts from the rows it records and lists
   the flag.
6. Docs: `plugin/ROUTES.md`, and delete the entry in `fixes.md`.

## Pitfalls

- **The verdict appears a beat later.** It waits for the plugin's read, since the change stream carries no
  content. Do not reintroduce an app-side count to hide the gap.
- **A verdict is per call id, and ids arrive from the live stream and the transcript.** Make sure a verdict
  written by id lands on the row the app shows.
- **`clarify` is not this.** A question's result is the user's own answer.
- **Cost of the read.** A transcript walk is heavy: keep it bounded and off the send path.

## Definition of done

A failed call, a non-zero exit and a patch's line counts all come from the plugin, plugin tests cover the
rules and the pairing, and `python3 -m unittest discover -s plugin/tests -t .` passes from the repository
root, with `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` from `app/`.
