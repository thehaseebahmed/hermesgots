# cli/

Guidance for agents working on `@hermesgots/cli`, the standalone Node/TypeScript service that exposes local coding agents (currently Claude Code; Codex deferred) over the subset of the Hermes and Gots plugin APIs that `app-next/` uses.

The root `AGENTS.md` still applies (Conventional Commits, no secrets, never commit `.scratch/` or `tsconfig.tsbuildinfo`).

## Commands

Run from `cli/`:

```bash
pnpm install
pnpm lint         # oxlint
pnpm typecheck    # tsc -b (typescript-7)
pnpm test         # node --experimental-strip-types --test
pnpm build        # typecheck + tsc -p tsconfig.build.json + chmod dist/main.js
pnpm format       # prettier --write src test
pnpm format:check # prettier --check src test
```

## Boundaries

- `cli/src/` must **never** import from `app-next/`, `app/`, or `plugin/`.
- Only `cli/test/*.mjs` test files may import dependency-free `app-next/src/` parsers directly so CI catches contract drift without pulling `app-next` into `tsc -b`.
- Never modify `plugin/` or `app/` for CLI work.

## Key invariants

- **Loopback unless asked otherwise:** `gots serve` listens on `127.0.0.1` until `GOTS_SERVE_HOST`
  names another address, and that is an IP literal, never a name (`src/model/bind.ts`, ADR 0350).
  Everything that reads the bind — `status`, `doctor`, `a2a show`, the service unit — reads it through
  `resolveBindHost`, and no command-line flag may set it.
- **No silent privilege/system changes:** On Linux, `gots service install` explains `loginctl enable-linger` and never invokes `loginctl`.
- **Services see the installer's PATH:** The systemd unit and launchd plist carry the installing shell's `PATH` (escaped per format), since neither manager gives a user service the login shell's `PATH`.
- **Releases agree on one version:** A `cli-v<version>` tag, `cli/package.json` and `CLI_VERSION` (`src/model/types.ts`) are bumped together; the release workflow refuses a mismatch.
- **Safe git:** Always invoke `git` via `execFile` argument arrays, strip inherited `GIT_*` env vars (`sanitizedGitEnv`), and never pass `--force` to `git worktree remove` or reset existing branches.
- **Guarded modes only:** Never pass `bypassPermissions` or `danger-full-access`. Plan mode denies file edits and mutating shell commands immediately, in a `PreToolUse` hook (which runs even when an allow rule skips `canUseTool`) and in `canUseTool`; `ExitPlanMode` files the plan for the user and ends the turn in plan mode.
- **Private storage:** `~/.gots` (`GOTS_HOME`) uses mode `0700`; `config.json`, `keys.json` and each profile's `push.json` (an ntfy token) and `account.json` (the account's host credential) use mode `0600`. Writes are serialized per file and replaced atomically.
- **No leaked secrets:** Diagnostics (`status`, `doctor`), errors, and logs never print API keys, tokens, prompts, replies, or full commands.
- **Clean timers & shutdown:** `.unref()` background intervals/timers and drain async closes and routine runs during `server.close()`.
