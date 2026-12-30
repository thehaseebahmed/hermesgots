---
name: mock-server-scenarios
description: Use when testing the Gots mock Hermes server (pnpm mock).
category: devops
---

# Mock Hermes Server Scenarios

The mock server (`pnpm mock` from `app/`) is a dev-only stand-in for the Hermes Agent API server on port 8642. It speaks the same wire format as `gateway/platforms/api_server*.py` and is used by the Gots app during development.

```bash
cd app
pnpm mock            # starts on http://localhost:8642/v1
```

Point Gots Settings at `http://localhost:8642/v1` to use it.

---

## Environment Variables

| Variable | Default | Purpose |
|----------|---------|---------|
| `PORT` | `8642` | Port to listen on |
| `MOCK_NO_GITHUB` | unset | Set to `1` to simulate no GitHub account on host (signed out) |
| `MOCK_NO_PLUGIN` | unset | Set to `1` to disable Gots plugin endpoints (`/api/plugins/gots/*`) |
| `MOCK_NO_RUNS` | unset | Set to `1` to disable `/v1/runs` endpoints (like older Hermes) |
| `MOCK_RUN_BACKLOG` | `1000` | Event buffer size per run; shrink to exercise `replay.truncated` |
| `MOCK_DROP_EVENTS_MS` | `0` | Cut every event stream after N ms (simulates phone screen off) |
| `MOCK_BLOCK_RUN_EVENTS` | unset | Set to `1` to mimic Hermes v2026.9.24: no CORS on event stream, events dropped when blocked subscriber leaves |

### Common Combinations

```bash
# No plugin (tests fallback to Netlify chats)
MOCK_NO_PLUGIN=1 pnpm mock

# No GitHub (tests public repo cloning only)
MOCK_NO_GITHUB=1 pnpm mock

# Old Hermes without runs
MOCK_NO_RUNS=1 pnpm mock

# Stress test event replay truncation
MOCK_RUN_BACKLOG=10 pnpm mock

# Simulate dropped connection after 5s
MOCK_DROP_EVENTS_MS=5000 pnpm mock

# Legacy Hermes event stream behavior
MOCK_BLOCK_RUN_EVENTS=1 pnpm mock

# All limits combined
MOCK_NO_GITHUB=1 MOCK_NO_PLUGIN=1 MOCK_RUN_BACKLOG=5 MOCK_DROP_EVENTS_MS=3000 pnpm mock
```

---

## Message Triggers

Send these phrases in a chat message to trigger specific mock behaviors:

| Trigger | Behavior |
|---------|----------|
| `plan` | Enters plan mode: agent reads, asks clarify questions, writes structured plan, leaves it pending |
| `clean` / `delete` | Triggers approval request for `find /var/log -name '*.log.*' -mtime +90 -delete` |
| `long` / `slow` | 20-step slow reply (1s per step) — tests stream resume after disconnect |
| `think out loud` | Three paced stretches of reasoning before the answer, each of two or three pieces, with a look at the disk after the first two — `du -sh /var/log`, then `journalctl --disk-usage` run back to back with no reply text between them (both recorded in the transcript with their results): one `reasoning.available` event per piece on a run, one `reasoning_content` delta per piece on a completion — so the thinking before the calls is one run and the two stretches that follow them are two more, all three drawn as one row above the one tool group the calls made, a tool row never landing between two thought rows |
| `think out loud` + `stall` | The same three stretches and two calls, then a 2.5s hold after the last with nothing else on the wire, so a client's thinking rows are the only thing on it |
| `think at length` (+ `stall`) | One long working-out before the answer: eight paragraphs of markdown, far taller than the cap a thought reads to (ADR 0217), so the row it opens draws the first stretch of it closed on a shadow, and a tap reads the rest; with `stall`, a hold after the last piece |
| `think long between calls` | The long working-out of `think at length` between two calls: a short stretch, `du -sh /var/log`, the long stretch, `journalctl --disk-usage`, then a short stretch and the answer — so a row's list reads call, working-out, call at the moment the second call lands, and the working-out between them is the one the cap closes (ADR 0217) |
| `draw the interface` | A reply carrying an interface: an `openui-lang` block with `# id: sales`, the receipt under it (long enough to scroll a phone's thread), a pause, then a patch block reusing that id — it changes the card and table in place and draws nothing where it sits — then a block naming a component the library doesn't have (it draws as the code the model sent), then a closing line. One reply, so a patch never arrives as a second message |
| `fail` | Tool call fails with "Permission denied" |
| `fail the turn` | The run ends as failed before it says anything, with no answer in the transcript |
| `out of usage` | The provider refuses the turn — the account's usage is spent — so the run ends as failed with the provider's words, and the transcript's notice stands in the turn's place as it does on a real host; `GET /api/plugins/gots/sessions/{id}/failure` then answers those words, as the plugin's own table does |
| `ask` | Single clarify question: "Which logs should I count as old?" |
| `ask five` | Five clarify questions (env, services, name, data handling, reviewers) |
| `ask twice` | Two clarify calls in one run: two questions, answered, then a second call of one — the second card is its own, and nothing of the first form answers it |
| `commit` (in project session) | Prevents workspace removal on `workspace/remove` (simulates unpushed work) |
| `merge` / `close` / `draft` (in project session) | Sets PR state to merged/closed/draft |
| `break` (in project session) | Fails PR checks |
| `pending` (in project session) | Sets PR checks to pending |

### Plan Mode Details

When `plan` is in the message:
1. Agent runs read-only tools (`terminal` git log, `read_file`)
2. Asks 2 clarify questions (dry-run output format, files to keep)
3. Writes a full plan to `plans/<branch-slug>-<timestamp>.md`
4. Sets `workspace.plan_pending = 1` and `workspace.plan_file`
5. Stops — user must approve before acting

---

## Profile Multiplexing

The mock supports Hermes's `gateway.multiplex_profiles` via `/p/<profile>/` prefix:

```
http://localhost:8642/v1              # default profile
http://localhost:8642/p/alice/v1      # profile "alice"
http://localhost:8642/p/bob/v1        # profile "bob"
```

### Profile-Specific Behavior

- **`/v1/models`**: Returns profile name as model id (`mock-model-alice`, `mock-model-bob`, or `hermes-agent` for default)
- **`/api/model/options`**: Named profiles report `mock-model-<profile>` with provider `openrouter` (exercises manual model entry in app)
- **Cron jobs** (`/api/jobs`): Seeded per-profile with deterministic but different run histories
- **Plugin endpoints** (`/api/plugins/gots/*`): **Only served on default profile** (no `/p/<profile>/` prefix), matching real Hermes

### Testing Multiple Profiles

```bash
# Terminal 1: default profile
pnpm mock

# Terminal 2: not needed — same server handles all /p/<profile>/ routes
# Just configure Gots with two bots:
# Bot 1: http://localhost:8642/v1
# Bot 2: http://localhost:8642/p/alice/v1
```

---

## Endpoint Reference

### Core Hermes Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | `{ status: "ok", platform: "mock-hermes" }` |
| GET | `/v1/models` | Lists models (profile-aware) |
| GET | `/api/model/options` | Model + provider for current profile |
| GET | `/v1/capabilities` | Feature flags (runs depend on `MOCK_NO_RUNS`) |

### Chat Completions (Legacy)

| Method | Path | Description |
|--------|------|-------------|
| POST | `/v1/chat/completions` | Streaming SSE with `hermes.tool.progress`, `hermes.status`, `approval.request` events |

### Runs (Modern)

| Method | Path | Description |
|--------|------|-------------|
| POST | `/v1/runs` | Start a run (returns `run_id`, `status: "started"`) |
| GET | `/v1/runs/{id}` | Run status, output, usage, approval/clarify if waiting |
| GET | `/v1/runs/{id}/events?last_seq=N` | SSE event stream with `seq` numbers, replay support |
| POST | `/v1/runs/{id}/stop` | Stop a running run |
| POST | `/v1/runs/{id}/approval` | Answer approval: `{ choice: "once" \| "session" \| "always" \| "deny" }` |

### Cron / Routines

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/jobs?include_disabled=true` | 3 jobs per profile (Inbox triage 60m, Uptime 15m, Morning digest daily+paused) |
| POST | `/api/jobs/{id}/pause\|resume\|run` | Control a job |

### Gots Plugin Endpoints (default profile only, requires `MOCK_NO_PLUGIN` unset)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/plugins/gots/info` | Plugin manifest with features list |
| GET | `/api/plugins/gots/skills` | The profile's skills for the composer's `/` menu (3 fixtures) |
| GET | `/api/plugins/gots/openui` | The interface switch on: `{ object: "gots.openui", enabled: true }`, the shape `plugin/openui.py` serves so a reply's block draws |
| GET | `/api/plugins/gots/cron/runs?per_job=24` | Ledger-style run history per job |
| GET | `/api/plugins/gots/github` | `{ connected: true, login: "mock-user" }` or `connected: false` |
| GET | `/api/plugins/gots/github/repos` | 5 mock repos (gots, maze, dotfiles, zigbee-bridge, ha-automations) |
| POST | `/api/plugins/gots/projects` | Create project with repos (simulates clone delay) |
| POST | `/api/plugins/gots/projects/{id}` | Rename/describe project |
| POST | `/api/plugins/gots/projects/{id}/remove` | Delete project |
| GET | `/api/plugins/gots/projects` | List all projects with activity |
| GET | `/api/plugins/gots/projects/{id}/tasks` | The project's tasks as AFK reads them: a project left to work has claimed its oldest (265) so it is claimed and only 266 is ready; otherwise two ready (265, 266), one claimed (267, `mock-user`), one blocked by 267; empty groups while the project clones, 409 without a GitHub account |
| GET/POST | `/api/plugins/gots/projects/{id}/afk` | AFK's switch for the project: `{ on, reason, task, refusal }`, kept per project in the mock so a reload reads it back, with the task AFK holds while on (`task`, its oldest ready one, on the read after the switch rather than in the POST's own answer) and no refusal; that same read publishes the session the sweep starts for it — a chat record marked `afk` and its transcript's first row, `Title: …`, `Description:`, the body and `[Issue #265](<url>)` — so Code shows the AFK session and opening it shows the issue itself; `POST { on }` writes it, 409 with the reason where the project can't be worked — no repository, no GitHub account, or archived — and archiving or deleting the project turns it off |
| GET/POST | `/api/plugins/gots/chats` | Chat list sync (newer record wins) |
| POST | `/api/plugins/gots/sessions/{id}/label` | Answer a chat's own source; an older app still asks, nothing is relabelled |
| GET | `/api/plugins/gots/sessions/{id}/context` | Latest model call prompt/output tokens |
| GET | `/api/plugins/gots/sessions/{id}/todos` | Todo list from transcript |
| POST | `/api/plugins/gots/runs/{id}/clarify` | Answer clarify questions |
| GET | `/api/plugins/gots/runs/live` | Sessions with active runs |
| POST/GET | `/api/plugins/gots/sessions/{id}/workspace` | Create/read project workspace (worktrees) |
| POST | `/api/plugins/gots/sessions/{id}/mode` | Change permission mode (accept_edits/auto/plan) |
| POST | `/api/plugins/gots/sessions/{id}/workspace/remove` | Remove worktrees (keeps if "commit" said) |
| GET | `/api/plugins/gots/sessions/{id}/prs` | PRs per repo after 2 turns |

### Session Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/sessions/{id}` | Session title + source (gots/api_server) |
| GET | `/api/sessions/{id}/messages?order=latest&limit&offset` | Paged transcript (newest first, each page oldest first) |

---

## Common Test Recipes

### 1. Test Approval Flow (Auto vs Accept Edits)

```bash
# Default: auto mode — runs without asking
pnpm mock
# In chat: "clean up the logs" → runs without an approval card

# Accept edits: asks before a dangerous command
# In project session, switch mode to "accept_edits" via UI or:
# POST /api/plugins/gots/sessions/{id}/mode { "mode": "accept_edits" }
# Then "clean up" → approval card appears
```

### 2. Test Plan Mode

```bash
pnpm mock
# In chat: "plan to add a dry-run flag"
# → reads files, asks 2 questions, writes plan, stops
```

### 3. Test Stream Resume (Phone Sleep)

```bash
MOCK_DROP_EVENTS_MS=5000 pnpm mock
# Start a long turn ("tell me a long story" or "long")
# Wait 6s → stream cuts
# App should resume via GET /v1/runs/{id} polling
```

### 4. Test Replay Truncation

```bash
MOCK_RUN_BACKLOG=10 pnpm mock
# Run a turn with many events
# Reconnect with last_seq=0 → gets replay.truncated
```

### 5. Test Legacy Hermes (No Runs)

```bash
MOCK_NO_RUNS=1 pnpm mock
# Only /v1/chat/completions works
# No /v1/runs, no event streaming
```

### 6. Test No Plugin Fallback

```bash
MOCK_NO_PLUGIN=1 pnpm mock
# /api/plugins/gots/* returns 404 (no CORS)
# App should fall back to Netlify chats document
# Routines screen shows install commands
```

### 7. Test No GitHub Account

```bash
MOCK_NO_GITHUB=1 pnpm mock
# /api/plugins/gots/github → { connected: false }
# /api/plugins/gots/github/repos → 409 error
# Project creation still works for public repos
```

### 8. Test Multi-Profile Bots

```bash
pnpm mock
# Bot 1 (default): http://localhost:8642/v1
# Bot 2 (alice): http://localhost:8642/p/alice/v1
# Each has separate model id, cron history, session space
# Plugin endpoints only on default
```

### 9. Test Project Session Workflow

```bash
pnpm mock
# 1. Create project via POST /api/plugins/gots/projects
#    { "name": "Test", "repos": ["mock-user/gots"] }
# 2. Start chat with project session
# 3. POST /api/plugins/gots/sessions/{id}/workspace { "project_id": "..." }
#    → returns worktree info + instructions for agent
# 4. Send "plan" → plan mode with workspace context
# 5. After 2 turns → GET /api/plugins/gots/sessions/{id}/prs shows PRs
# 6. Say "merge" → PRs become merged
```

### 10. Test Clarify Questions

```bash
pnpm mock
# "ask" → single question, waits for POST /api/plugins/gots/runs/{id}/clarify
# "ask five" → 5 questions (multi-select on some)
# Plan mode always asks before writing plan
```

### 11. Test Todo List Persistence

```bash
pnpm mock
# "plan" → creates todo list via todo_list tool
# GET /api/plugins/gots/sessions/{id}/todos → returns list with revision
# Next turn → revision increments, list updates
```

### 12. Test Context Reporting

```bash
pnpm mock
# Run a few turns
# GET /api/plugins/gots/sessions/{id}/context
# → { prompt_tokens, output_tokens, context_length, model, provider, at }
```

### 13. Test a Reply Thinking

```bash
pnpm mock
# In chat: "think out loud, then stall"
# Watch the reply: the working line up before any reasoning, then gone while the stretches stream
# with their rows open and nothing else on the wire
# The mock runs `du -sh /var/log` and `journalctl --disk-usage` back to back after the first two
# stretches, so all three runs draw as ONE row above the one tool group the calls made, holding every
# word of all of them — a tool row never lands between two thought rows
# The first answer token takes the row's span: the sum of the three stretches it holds; reload the
# thread and it keeps that number, because the spans sit on the reply's own runs, measured on the
# device that watched
# A run nothing measured — a reply read back from a transcript, or another device's chat — reads
# "Thought it through", with no figure at all

# In chat: "think at length"
# The one long run is drawn to the cap: the opened row shows its first stretch closed on a shadow,
# with no control and no count, and a tap on the thought reads all of it; a second tap puts it back
# (ADR 0217)

# In chat: "think long between calls"
# The long stretch sits between two calls: open the row while the second call lands and the list
# reads short working-out, `Ran du -sh /var/log`, the capped long one under its shadow, then
# `Ran journalctl --disk-usage` — the state a screenshot of the cap wants
```

### 14. Test an Interface in a Thread

```bash
pnpm mock
# In chat: "draw the interface"
# The reply draws a card, a table and a callout from Gots's own components; scroll up while the
# receipt under them still streams, and the patch that lands a few seconds later changes the card
# and adds the table's fourth row without moving where you are reading
# Below it, the block naming Sparkline draws as the code the model sent, and the reply still ends
# GET /api/plugins/gots/openui answers { enabled: true } — the switch a drawing gate reads
```

---

## Debugging Tips

- **Logs**: All requests log to console with method, path, profile
- **Transcripts**: Stored in memory per session (`X-Hermes-Session-Id` or `session_id`)
- **Run events**: Inspect `runs` Map in debugger — each has `events[]` with `seq`
- **CORS**: Plugin endpoints omit CORS on 404 (mimics real Hermes) — browser blocks fetch
- **Sessions**: Keyed sessions require `Authorization` header + `X-Hermes-Session-Id`

---

## Files

- **Source**: `app/scripts/mock-hermes.mjs` — update when adding routes to real API
- **Package script**: `app/package.json` → `"mock": "node scripts/mock-hermes.mjs"`
- **Docs**: `AGENTS.md`'s **Commands**, and the rows in `docs/agents/app-layout.md` for `layout.ts`,
  `canvas-tailwind.ts`, `busy-words.ts` and `dictation-log.ts`