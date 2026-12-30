---
name: verify-gots
description: "Use before opening a pull request: prove the change on screen. Reads the diff, names the flows it touches and the states each owes, captures every state with `.agents/skills/verify-gots/visual`, looks at every capture, fixes what is wrong and captures again, and files only the final shots for the user before the pull request ships."
---

# Verify Gots

Gots is a React PWA (`app/`, Vite) whose data comes from a Hermes host carrying the Gots plugin.
Its screens are proven the way a user meets them: the real app in headless Chromium against a mock
Hermes (`app/scripts/mock-hermes.mjs`) that speaks the same wire format, driven by the repo's own
flow library (`app/scripts/e2e/lib.mjs`).

This skill is the gate that runs **before a pull request exists**. A green suite says the code does
what its tests say; it says nothing about a clipped sheet, a label that overlaps its value, a
spinner where content should be, or a screen that is blank in the dark. Those are found by looking
at the change, so this skill's unit of proof is a capture somebody looked at.

The mechanical half is `.agents/skills/verify-gots/visual` (next to this file). It reads the diff,
names the flows the change reaches, says which states each flow captures and which it owes, runs the
flows, and checks that every capture arrived and none of them is a failure shot. It starts no server
of its own: the harness is `pnpm e2e`, and the CLI works from any directory in the repo.

## The loop

1. **Green first.** The change's own tests pass. A capture of a broken build proves nothing.
2. **Name the flows.** `.agents/skills/verify-gots/visual plan` — from the repo root. Its list is a
   candidate set; the final set is yours.
3. **Name the states.** For each flow, the states it already captures and the ones it owes. Decide
   per state: it can happen (capture it) or it cannot (say why).
4. **Add what the harness cannot show.** A state with no step in the flow is added to the flow — not
   captured by hand and not skipped.
5. **Capture.** `.agents/skills/verify-gots/visual capture <flow>…`.
6. **Look at every capture** with the vision tool, one at a time. A capture not looked at is not
   evidence, however green the run was.
7. **Fix and capture again.** Something wrong on screen is a bug in the change, not a bad
   screenshot. Fix the code, re-run the same command, look again. Loop until nothing is wrong.
8. **File only the final captures** with `library_add`, and say in the reply what each one shows.
9. **Ship.** `pull_request` with `action: "ship"`.

The loop is not done when the captures exist. It is done when every one of them has been looked at
and the last look found nothing to fix.

## Which flows the change touches

```bash
.agents/skills/verify-gots/visual plan                 # the merge base with origin/main
.agents/skills/verify-gots/visual plan --since <ref>   # or a commit, a tag, a branch
```

It prints the changed files, then three groups:

- **named by the diff** — the flow's own script changed, or a file the diff changes is mounted at an
  address the flow drives (`app/src/App.tsx` maps a route to the file that draws it).
- **mentioned by the diff** — a component's name appears in the flow's script. Read the flow before
  believing it: a shared component (`list-more`, `item-list`) is named by flows that have nothing to
  do with the change.
- **no flow mentions these** — a file the change draws and no flow covers. That is either a screen
  with no flow yet (add one: `.agents/skills/e2e-testing/SKILL.md`) or something no user sees.

Then it prints each flow's states, captured and owed.

Rules:

- A route-level change names every flow that drives that address, which can be twenty. Capture the
  flows whose steps touch what changed, and take the rest as one screen at rest:
  `pnpm e2e shot /code --width 390`.
- A flow the list misses but the diff clearly reaches is added by hand — the list is a reading of the
  diff, not a verdict on it.
- A change that draws nothing a user sees (a doc, a script, a migration) has no flow. Say so in one
  line and go to step 9. Do not capture a screen to have something to show.

## Which states a flow owes

`.agents/skills/verify-gots/visual states <flow>…` lists, per flow, what it captures and what it
owes. The checklist:

| State | What it is |
|---|---|
| rest | the screen with its content — every capture shows it |
| empty | nothing to show yet |
| loading | a placeholder while the answer is out |
| error | the host said no, or the request failed |
| warning | it works, but something needs the reader |
| limit | the most the screen will hold: the last item, the cap, the full list |
| long | text longer than its box: a long name, a wrapped line, a deep path |
| dark | the dark theme |
| phone | a phone's width |
| tablet | a tablet's width |

A state is captured when a `shot(...)` label names it — `shot("empty")`, `shot("code-limit")`. The
checklist is a prompt, not a quota:

- **Capture the states the change can break.** A change to a list's rows owes empty, limit and long.
  A change to a request owes loading and error. A change to a control owes phone and dark. A change
  to a colour or a font owes both themes at both widths.
- **Record the ones it cannot reach**, in one line each, in the reply: "warning — this screen has no
  warning state; the host reports it as an error". Silence is not a decision.

## Adding a state the harness cannot show

When a flow has no step for a state that matters, add the step to the flow. The flow is the claim; a
capture taken by hand is a claim nobody re-runs.

1. **Produce the state.** The mock answers behavior from words in a message (`clean up`, `ask`,
   `fail`, `long`, `plan`, `think out loud`, `ship`) and from its env vars — its header lists them,
   and `.agents/skills/mock-server-scenarios.md` has recipes. A state the mock cannot reach is a
   fixture: `seed(...)` for chats, `page.route` for a payload the app could not compute itself.
2. **Drive it as a user does** — the control the user taps, never an internal setter.
3. **Capture it** with a label the checklist reads: `await shot("limit")`.
4. **Assert it**, so the flow fails when the state stops arriving. A capture with no assertion is a
   screenshot of whatever happened.
5. **Prove the assertion bites**: reintroduce the defect in one line, run the flow, require it to
   fail at that assertion's message, then revert.
6. If the flow is new, it also takes its row and verdict in `docs/e2e-flow-audit.md` and the
   matching `STAYS` constant in `app/scripts/test-e2e-registry.mjs`; `pnpm test:unit` fails until
   both agree.

## Capture

```bash
.agents/skills/verify-gots/visual capture chat approval --shots "$GOTS_VERIFY_ARTIFACTS/$(git rev-parse --short HEAD)"
.agents/skills/verify-gots/visual capture chat --keep   # leave the app and mocks up for the next run
.agents/skills/verify-gots/visual capture chat --jobs 2 # parallel lanes, for several flows
```

Artifacts live **outside the repo**, in `GOTS_VERIFY_ARTIFACTS` (default `${TMPDIR:-/tmp}/gots-verify`).
**Never commit a screenshot**, and never add one to the pull request body.

`capture` prints the directory, and `.agents/skills/verify-gots/visual check <dir>` reads it back:

- one capture per flow, or the flow is `MISSING` — it threw before its first shot, or was never run;
- no `*-failed.png` — the shot the harness saves when a flow throws, which proves nothing;
- `index.md`, one row per capture with a `Looked` and a `Verdict` column to fill in as you go.

## Looking at a capture

Open every PNG with the vision tool. Look for the things a suite cannot see:

- **Clipped or overlapped** — a sheet cut at the fold, a label over its value, a row taller than its
  box, a control under the home indicator.
- **Truncated text** — an ellipsis where a name should be, a number cut to `1.2…`, a path that lost
  its end.
- **Empty where content should be** — a blank list, a placeholder that never resolved, a header with
  no rows under it.
- **The wrong state** — the error capture showing content, the empty capture showing rows, the limit
  capture holding three items.
- **Contrast and theme** — grey on grey, a light panel in the dark theme, a shadow with no surface
  under it, a border that vanished.
- **Width** — the phone capture laid out as a desktop, a tablet capture with a phone's padding.
- **Off-screen controls** — a Send button below the fold, a close button outside the sheet.

A capture that is merely unremarkable is a pass. A capture you did not open is not.

## Fixing

- **The screen is wrong: fix the screen.** Not the capture, not the flow, not the assertion. A
  clipped sheet is a layout bug; a `-failed.png` is a flow that threw.
- **The flow is wrong: fix the flow**, then prove it bites (see **Adding a state**).
- **Re-capture with the same command**, into the same directory, and look again. Do not hand-copy or
  rename a PNG to stand in for a re-run.
- **Stop when the last look found nothing.** Then, and only then, file.

## Filing

```js
library_add({ path: "/abs/path/to/chat-empty.png", folder: "verify-gots-chat" })
```

- **Only the final captures.** A shot from a run that found a defect is not filed, even after the
  fix — it shows a screen that no longer exists.
- **One folder per change**, kebab-case, named for the flow or the change (`verify-gots-chat`,
  `verify-gots-sessions-tab`).
- **Kebab-case file names** that say what the capture shows: `chat-empty-phone-dark.png`, not
  `chat-2.png`. A name already filed in that folder is an error, not an overwrite.
- **The library resolves paths on the host, not in this sandbox.** A capture written under the
  sandbox's `/tmp` answers `No such file`: copy it to a path the host sees (the shared mount, e.g.
  `$HERMES_SAFE_ROOT/.scratch/hermes/<session>/shots/`) and file that copy. `library_add` **moves**
  the file it is given, so file a copy either way — the capture stays in the artifacts directory for
  the re-run you may still owe.
- **Say what each one shows** in the reply, beside its `MEDIA:` line — the state, the width, the
  theme, and anything a reviewer should know.
- **A UI change owes the pull-request template's four**: light and dark at a phone's width and a
  tablet's. Fill that table in the body with the captures' verdicts, not their bytes.

## Launch, doctor, cleanup

```bash
cd app
pnpm install          # once per checkout
pnpm e2e up           # the app on :15173 and every mock, left running
pnpm e2e down         # stop everything the CLI started
```

`.agents/skills/verify-gots/visual doctor` is the read-only check, from the repo root: exit 0 when
the instance is worth driving.

| Port | Server |
|---|---|
| 15173 | The app (Vite, `--strictPort`) |
| 18642 | `live` — the plugin's change stream is open |
| 18643 | `polling` — `MOCK_NO_EVENTS=1`, an older plugin |
| 18644 | `legacy` — `MOCK_BLOCK_RUN_EVENTS=1` |
| 18645 | `no-dictation` — `MOCK_DICTATION=off` |
| 18646 | `withheld` — a prompt the host never sends |
| 18647 | `dropped` — a withheld prompt whose events drop after 1.5s |
| 18648 | `muted` — a prompt muted on the host |
| 18649 | `live-clarify` — Hermes's own route, one prompt per question |
| 18650 | `slow-clarify` — a host that pauses between two questions |

The list is the CLI's own (`MOCKS` in `app/scripts/e2e/cli.mjs`), and `visual doctor` probes every
one of them — so a harness that grows a mock does not leave this page wrong.

`.agents/skills/verify-gots/visual capture` starts what it needs and stops it again; `--keep` leaves
it up. The ports are
fixed, so **only one run may drive this checkout at a time** — never drive an instance you did not
start. `--jobs N` is the one sanctioned concurrency: N lanes, each with its own mock ports.

`doctor` answers in order: the app and each mock respond; which processes are up and which working
directory owns each pid (a stale server from another tree reads as a regression); the thread budget
this cgroup has left (a lane wants ~150 per browser); whether Playwright resolves; and the build
being driven. **Run it first whenever a flow fails with a missing control** — a stale server, not a
regression, is the common cause.

This sandbox has Playwright at `/usr/local/lib/node_modules/playwright/index.mjs` with its browsers
under `/opt/ms-playwright`. A shell that cannot run `npm` sets `PLAYWRIGHT_MODULE` and
`PLAYWRIGHT_BROWSERS_PATH` rather than installing anything.

`pnpm e2e down` stops by port. Never `pkill -f` with a pattern from your own command line — it
matches your shell; use a bracketed pattern (`pkill -f 'mock-herme[s]'`) and check with `pgrep -af`.
Cleanup removes instances and scratch state, **never the evidence**: after `down`, confirm the PNGs
and the `index.md` still sit in the captures directory.

## Driving a flow by hand

A state you are still working out runs as a throwaway script against servers left up by
`pnpm e2e up`:

```bash
cd app
PLAYWRIGHT_MODULE="$(npm root -g)/playwright/index.mjs" \
APP_URL=http://localhost:15173 MOCK_URL=http://localhost:18642 SHOTS_DIR="$GOTS_VERIFY_ARTIFACTS" \
node scripts/e2e/my-drive.mjs
```

Drive through the UI — roles and accessible names (`getByRole("button", { name: "Allow once" })`),
never coordinates or tab order. The composer is `getByRole("textbox").last()`, or
`page.getByLabel("Message")`, which also holds while the `/` menu is open.

Typed input has two traps: `fill(text)` with the text a field already holds fires no input event, so
React never sees a change; and a synthetic `fill` can be undone when the app's own state re-renders.
Edit with `press("Control+a")` then `type(text)`, and poll the field's own value before asserting
what follows.

The library's handles — `flow`, `shot`, `send`, `seed`, `until`, `settled`, `lastReply`, `held`,
`watchSkeletons`, `pass`, `LOOKS` — are listed in `app/scripts/e2e/lib.mjs`.
`.agents/skills/e2e-testing/SKILL.md` documents the harness for writing flows.

## Pitfalls

- **A stale server reads as a regression.** `.agents/skills/verify-gots/visual doctor` first, then
  `pnpm e2e down` before
  the next attempt.
- **Thread starvation.** Several browsers on one box kill Vite's module graph
  (`net::ERR_INSUFFICIENT_RESOURCES`). Prefer toggling the `dark` class and `setViewportSize` live
  over `page.reload()`, and size `--jobs` to the budget `doctor` reports.
- **A capture the host cannot see.** A PNG under the sandbox's `/tmp` is invisible to
  `library_add`; copy it under the shared mount first.
- **A flow that passes against the mutation** is testing the mock, not the app. Prove the assertion
  bites before trusting the capture beside it.
- **A lane flake** is a failure that passes when the same flow runs alone. Re-run it twice serially
  before blaming the change, and say in the reply which flow it was.
