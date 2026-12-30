---
status: accepted
---

# Gots CLI serves local coding agents over the Hermes contract

**Amended Dec 29, 2026 (ADR 0350):** the bind is no longer pinned to `127.0.0.1`. `GOTS_SERVE_HOST`
names the address `gots serve` listens on, loopback when it is unset, and the `Host` guard admits the
addresses that bind answers on. Everything else this decision records stands.

**Amended Dec 26, 2026 by [#569](https://github.com/gotsfather/hermesgots/pull/569):** push notifications are no longer out of scope. The CLI serves the plugin's `push`, `push_ntfy` and `account` routes (`cli/src/push/`), sending Web Push, ntfy and the registry's Android relay; the approval buttons and inline reply (`push_keys`, `push/answer`, `push/reply`) are not served yet. The rest of the decision and its consequences stand.

A bot in Gots has historically been a Hermes Agent profile running the Gots plugin. Users who already
have Claude Code (or Codex) installed locally on Linux or macOS had no way to talk to those agents
from the Gots app, run isolated worktree sessions, or schedule unattended routines without also
running Hermes.

## Decision

Build `@hermesgots/cli` (`cli/`), a standalone Node.js (`>=22.12.0`) and TypeScript service using
Hono that presents the subset of Hermes's API and the Gots plugin's API that `app-next/` already
uses for linking, sync, chats, streaming runs, approvals, clarifying questions, queues, steering,
to-do lists, local projects, git worktree sessions, safe closing, and scheduled routines.

1. **Reuse the existing wire contract instead of inventing a second one.** Features the CLI does not
   implement are simply omitted from `/api/plugins/gots/info` `features`, and `/info` optionally
   reports `runtime: "claude" | "codex"` (absent means Hermes). `cli/test/*.mjs` imports `app-next/`
   parsers directly so contract drift fails CI; `cli/src/` never imports from `app-next/`.
2. **Drive agents through structured protocols, not terminals.** `ClaudeAgent` wraps the pinned
   `@anthropic-ai/claude-agent-sdk` (`0.3.358`) pointed at the user's installed `claude` binary. The
   Codex adapter (`codex app-server` over stdio JSON-RPC) shares the same `Agent` interface and is
   deferred to a follow-up PR pending its live-probe fixtures.
3. **Service owns the work (Plugin-first applied without a plugin).** Runs, SSE event logs
   (write-before-send with `last_seq` replay), queues, safe worktree closes, and `croner`-backed
   routines live in the service under `~/.gots/` (`0700` dir, `0600` secret files, atomic serialized
   writes) so closing the app never loses or stalls work.
4. **Loopback and guarded modes by default.** `gots serve` binds to `127.0.0.1` — where it stays
   unless `GOTS_SERVE_HOST` names another address (ADR 0350) — behind a user-provided HTTPS proxy
   (Tailscale Serve or Caddy). Worktree `auto` mode maps to Claude's
   guarded `auto` mode (never `bypassPermissions` or `danger-full-access`), `plan` mode denies
   writes and mutating shell commands immediately in `canUseTool`, session-scoped approvals rewrite
   permission suggestions to `destination: "session"`, and `git worktree remove` never uses
   `--force`.
5. **No silent host changes.** `gots service install` installs a systemd user unit (Linux) or
   launchd agent (macOS) and explains `loginctl enable-linger` on Linux without running it.

## Consequences

- `app-next/` needs only small, host-neutral updates (optional `runtime` parsing, `Claude`/`Codex`/
  `Bot` name fallbacks, generalized refusal copy, and showing both `hermes gots link` and
  `gots link`).
- `plugin/` and `app/` remain completely untouched.
- Push notifications, attachments, PR/AFK automation, GitHub cloning, canvases, research, meetings,
  rooms, dictation, and Windows remain out of scope for the initial release.
  **Amended:** attachments and the Previewer's file links were added after it (the plugin's
  `sessions/{id}/attachments`, `media/url` and `media` routes, served only from project folders,
  worktrees, chat folders and the profile's own attachments; `docs/agents/cli.md`).
- Note for public distribution: the CLI drives the user's existing local agent sign-in without
  reading or storing those credentials; verify Anthropic's and OpenAI's terms before publishing.
