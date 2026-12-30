# AGENTS.md

Guidance for AI coding agents (and humans) working on Gots: a playful, minimal PWA companion for [Hermes Agent](https://github.com/NousResearch/hermes-agent). The rules that hold wherever a change lands are here; the detail for one area is a file of its own under `docs/agents/`, listed under **Where the rest is**.

## Repository

- `app/` is the app (web, Android and macOS), with its own package scripts. Its Netlify functions are in `app/netlify/` and its share page in `app/src/share/`. Its design is `app/DESIGN.md` and its screens' specs are `app/docs/specs/`; `app/AGENTS.md` says to read both first (ADR 0273). `app/src-tauri/` is the Mac app, a Tauri shell around the same build (ADR 0308, `docs/agents/desktop.md`). `docs/agents/ci.md` says how its deploys and APK are made. A path under `docs/agents/` is from the repository root if it starts with `app/`, `plugin/`, `cli/`, `bench/`, `website/`, `docs/` or `.github/`, and relative to `app/` otherwise.
- `plugin/` is the Gots Hermes plugin (Python, no build step). See `docs/agents/plugin.md`.
- `cli/` is `@hermesgots/cli` (Node `>=22.12.0`, TypeScript, Hono), the standalone local host service serving Claude Code (Codex deferred) over the Hermes and Gots plugin API subset. See `docs/agents/cli.md` and `cli/AGENTS.md`.
- `bench/` holds what a run measures on a host rather than in a test: the dictation bench and the canvas bench, each with the command that runs it. `docs/agents/repository.md` says what an install, a record and a baseline look like.
- `website/` is the public site at hermesgots.dev and the community leaderboard at `/community`. `docs/agents/repository.md` describes the landing page, its drawn hero and its rehearsal record.
- Storybook (`app/.storybook`) is a slot of the app's own Netlify site, never a site of its own, deployed to the `storybook` branch alias; `docs/agents/repository.md` names its workflow and secrets.
- `netlify.toml` stays at the root and builds `app/` with the functions in `app/netlify/functions`; it belongs to the app's site.

## Where the rest is

The detail for one area lives in a file of its own under `docs/agents/`. Read the one a task is about
before you change that area; nothing else in this file repeats it.

| Doc | Read it when |
| --- | --- |
| `docs/agents/app-layout.md` | You need to know which file a screen, a rule or a component lives in. One row a file, or the few files that make one thing — grep it for the path. |
| `docs/agents/hermes-api.md` | You are changing how the app talks to a Hermes host: runs, events, approvals, sessions, prompts. |
| `docs/agents/plugin.md` | You are changing the plugin: its rules, its routes, or what it may reach on the host. |
| `docs/agents/cli.md` | You are changing `@hermesgots/cli` (`cli/`): local agent adapters, run supervisor, worktrees, routines, service manager or diagnostics. |
| `docs/agents/sync.md` | You are changing host sync, chat lists, live changes, pushes or the news a device gets. |
| `docs/agents/research-missions.md` | You are changing a research mission's stages, writes or revisions, or its two types. |
| `docs/agents/meetings.md` | You are changing a meeting's upload, transcript or what is written from it. |
| `docs/agents/linking-bots.md` | You are changing how a host links, or how a bot is installed, linked or brought online. |
| `docs/agents/community.md` | You are changing the leaderboard or what a device reports to it. |
| `docs/agents/sharing.md` | You are changing `/share` or how another app's share reaches Gots. |
| `docs/agents/ci.md` | You need to know which gates a diff runs, or how a merge becomes a deploy or an APK. |
| `docs/agents/repository.md` | You are working on the bench, the public site or Storybook. |
| `docs/agents/desktop.md` | You are changing the Mac app: its Tauri shell, how links leave its window, or why it reaches no host. |

## Plugin first

**Always read credentials and configuration through Hermes's `agent.credential_pool.get_env_prefer_dotenv(key)`, never `os.environ` directly.** The plugin runs inside a Hermes process that may serve several profiles, so `os.environ` holds the launch profile's values — a bare read is a silent cross-profile leak. The helper resolves the profile's `.env` and the profile-scoped secret, never the process env. The exception is code that intentionally manages or inspects the `.env` file itself (like `link.py` during linking): those operations read and write the file by design and must not go through the helper.

**A user should be able to ask the agent for something, close the app, come back later and find it done.** So work that has to keep going, or stay correct, while the app is closed belongs in the plugin (`plugin/`), which runs on the Hermes host. It doesn't belong in app-side workarounds.

- Before building a feature, check whether it needs the app to be open, following a stream, polling or answering for the agent. If it does, and the plugin (or Hermes itself) could do it, build it in the plugin.
- If a feature can't be done reliably without app-side hacks, say so **up front**, before writing code. Name what breaks: a session that is broken, blocked or stuck waiting when the user comes back. Then propose the plugin route, or not doing it. Only build the app-side version if the user explicitly insists.
- The exceptions are things that wait for the user by design: a plan in plan mode, an approval in Accept edits mode, a clarify question. Pausing for the user there is expected. Losing work or stalling because the app was closed is not.
- The app is the view and the controls. It may make things smoother while it's open (live streaming, faster updates), but nothing should depend on that.

## Commands

```bash
cd app
pnpm install
pnpm dev             # Vite dev server
pnpm dev:netlify     # Netlify CLI dev server with the functions (needs a linked site)
pnpm mock            # fake Hermes API on :8642 (say "clean up" to trigger an approval)
pnpm lint            # oxlint
pnpm typecheck       # tsc -b on TypeScript 7 (`typescript-7`); `typescript` stays 6 for editors and tools
pnpm test            # unit (scripts/test-*.mjs) then component (scripts/test-*.tsx) tests
pnpm build           # typecheck and production build (also generates the service worker)
pnpm build:share     # the share page alone into dist-share/, for the share site (vite.share.config.ts)
pnpm build:android   # native-mode build (no service worker) synced into android/
pnpm format          # prettier (with the Tailwind class sorter) over src/
pnpm storybook       # Storybook on :6006 (stories sit beside their component as *.stories.tsx)
pnpm build-storybook # static Storybook into storybook-static/
```

`app/package.json` lists the rest: the Mac app (`desktop:dev`, `desktop:build`), the generators (`build:canvas-catalogue`, `build:canvas-harness`, `build:rankings`, `build:icons`), `inventory` and the benches.

Before you commit, run `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build`. All four must pass.

For a change to what a screen draws, look at it at every width it has, in light and dark mode, before a pull request.

Tests come in two tiers: **unit** (a pure rule run by `node --test`, with no DOM, database or HTTP) and **component** (a screen or sheet rendered over a seeded device database with the HTTP boundary faked, in one process). A test belongs to the cheapest tier that would fail for the reason the change can fail (`docs/adr/0019-a-test-belongs-to-the-cheapest-tier-that-would-fail-for-its-reason.md`). A DOM without layout cannot measure geometry, so check that by eye.

Plugin tests (`plugin/tests/`, `python3 -m unittest plugin.tests.<module> -v`) carry three harness traps: `commit()` every insert a harness makes into `state.db` — an uncommitted write is invisible to the code's own connection, so every end-to-end case fails identically while direct probes pass (suspect the harness wiring first, not the code); plant the host modules a function imports lazily in `sys.modules` before calling it (`agent.credential_pool`, `agent.secret_scope` — see `plugin/tests/test_token_scope.py`); and where `plugin/__init__.py`'s import chain is the only heavy pull (cryptography via `push.py`, aiohttp via `outbox.py`), load the module by file path (`importlib.util.spec_from_file_location`) and register a stub package for its relative imports. Assert the invariant the design guarantees, not numbers guessed for one case.

**What checks a change, and how a merge becomes a live one, is `docs/agents/ci.md`**: which gates a diff runs, the deploy that publishes it, and the APK a release builds.

## Git commits

**Always use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/).** The format is:

```
<type>(<optional scope>): <imperative summary, lower case, no trailing period>

<optional body: what changed and why>
```

- Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.
- Scopes, when they help: `chat`, `settings`, `bots`, `hermes`, `db`, `pwa`, `ui`, `deps`, `canvas`, `plugin`.
- Breaking changes: put `!` after the type or scope (e.g. `feat(db)!: ...`) and add a `BREAKING CHANGE:` footer.
- Keep the summary line to 72 characters or fewer.
- Use one logical change per commit.
- Examples:
  - `feat(chat): show approvals in place of the composer`
  - `fix(hermes): handle CRLF line endings in SSE frames`
  - `docs: document the HTTPS requirement for remote Hermes servers`

PR titles follow the same format. Fill in `.github/pull_request_template.md` for every PR.

## Stack

- Vite, React 19, TypeScript and Tailwind v4.
- React Router (`src/App.tsx`).
- Base UI and the app's own components (`src/components/`, primitives in `src/components/ui/`). Base UI uses the `render` prop, not Radix's `asChild`.
- Dexie (IndexedDB) for app data. `vite-plugin-pwa` handles the manifest and service worker. Deployed on Netlify (`netlify.toml`).
- Capacitor 8 wraps the same build as an Android app (`capacitor.config.ts`, `android/`). `docs/agents/ci.md` says how a debug or release APK is built, distributed and versioned.

## Components and design

- `app/DESIGN.md` is the design: tokens, type, layout, motion, voice and components. `app/AGENTS.md` holds the rules that are easy to miss and says to read the screen's spec first.
- Use a component that exists before writing one. A component with no caller is deleted.
- **Settings show a value and the edit happens elsewhere** (`.agents/skills/settings-ux/SKILL.md`, ADR 0055).

## Conventions

- **The UI renders from Dexie live queries.** Streaming writes into IndexedDB (throttled), and components never hold stream state.
- **Every write re-runs every live query over its range**, and a streaming reply writes every `FLUSH_INTERVAL_MS`. So keep the work each write causes small: read only what a screen shows, through an index, and don't write what didn't change.
- **Requests are bounded and independent.** Every read to a host carries a timeout (`READ_TIMEOUT_MS`), and per-bot work runs side by side, so one hung host never stalls another bot.
- **Mac and Android dictation stay in sync.** Every dictation feature, model, default and setting lands on both in the same pull request, or the pull request says why one can't have it (`docs/agents/desktop.md`, ADR 0341).
- **Release what you take.** A guard, lock or `streaming` status set at the start of an async flow is released in `finally`, so a throw or a dropped stream can't leave a chat stuck.
- **Startup stays small.** Screens and heavy libraries a first paint doesn't need are lazy imports. A returning device renders from what it has; network checks run behind it.
- **Measure performance changes.** Profile before and after (CDP `ScriptDuration`, or the build's chunk sizes) and give the numbers in the PR.
- **If you change the schema, bump the Dexie version** in `src/lib/db.ts` and keep existing data loading.
- **Every screen must work on a phone (390px), a tablet and a desktop, in light and dark mode.** 1024px is the one breakpoint where the phone layout ends (`app/DESIGN.md`, **Layout**).
- **Respect safe-area insets, keep touch targets at 44px or larger, and respect `prefers-reduced-motion`.**
- **No explanatory copy.** Don't add UI text that explains how the app works or where its data comes from unless asked. If it seems needed, ask first.
- **Assets must be original or properly licensed.** Never copy third-party characters, mascots or brand assets, even as "inspiration" copies.
- **Never commit secrets.** API keys live only in the user's browser.
- Match the surrounding code: Prettier style (no semicolons, 100 columns) and few comments. Comments explain *why*.
