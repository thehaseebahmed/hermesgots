# AGENTS.md

Guidance for AI coding agents (and humans) working on Gots: a playful, minimal PWA companion for [Hermes Agent](https://github.com/NousResearch/hermes-agent). The rules that hold wherever a change lands are here; the detail for one area is a file of its own under `docs/agents/`, listed under **Where the rest is**.

## Repository

- `app/` is the deprecated old app, no longer deployed or published: its web build and Android release are retired. Run the developer and share-page commands in **Commands** from `app/`; it stays for the legacy Netlify functions (`app/netlify/functions`), the share page, the one-time migration and its own dev, mock, e2e and share-page tooling. Paths in **Commands**, and in every doc under `docs/agents/`, are relative to `app/` unless they start with `app-next/`, `plugin/`, `bench/` or `website/`.
- `app-next/` is the app (web, Android and macOS; lint, typecheck, test, build, format and Storybook run from its own package scripts). Nothing in it imports from `app/`; the Netlify functions stay in `app/netlify/functions` for the deprecated `app/`, migration and deferred features. `docs/agents/ci.md` says how its candidate deploy and APK are made. Its design is `app-next/DESIGN.md` and its screens' specs are `app-next/docs/specs/`; `app-next/AGENTS.md` says to read both first (ADR 0273). `app-next/src-tauri/` is the Mac app, a Tauri shell around the same build (ADR 0308, `docs/agents/desktop.md`).
- `plugin/` is the Gots Hermes plugin (Python, no build step). See `docs/agents/plugin.md`.
- `cli/` is `@hermesgots/cli` (Node `>=22.12.0`, TypeScript, Hono), the standalone local host service serving Claude Code (Codex deferred) over the Hermes and Gots plugin API subset. See `docs/agents/cli.md` and `cli/AGENTS.md`.
- `bench/` holds what a run measures on a host rather than in a test: the dictation bench and the canvas bench, each with the command that runs it. `docs/agents/repository.md` says what an install, a record and a baseline look like.
- `website/` is the public site at hermesgots.dev and the community leaderboard at `/community`. `docs/agents/repository.md` describes the landing page, its drawn hero and its rehearsal record.
- Storybook (`app-next/.storybook`) is a slot of the app's own Netlify site, never a site of its own, deployed to the `storybook` branch alias; `docs/agents/repository.md` names its workflow and secrets.
- `netlify.toml` stays at the root and builds `app-next/` with the legacy functions in `app/netlify/functions`; it belongs to the app's site.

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
| `docs/agents/charm.md` | You are changing the Charm page, its firmware update or the protocol between them. |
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
pnpm dev         # Vite dev server
pnpm dev:netlify # deprecated app's Netlify CLI dev server (Identity + the legacy sync function; needs a linked site)
pnpm mock        # fake Hermes API on :8642 (say "clean up" to trigger an approval)
pnpm e2e <flow>  # browser flows against the mock (list, all, shot <path>, up, down)
pnpm lint        # oxlint
pnpm typecheck   # tsc -b on TypeScript 7 (`typescript-7`); `typescript` stays 6 for editors and tools
pnpm test        # unit (scripts/test-*.mjs) then component (scripts/test-*.tsx) tests
pnpm build       # typecheck + production build (also generates the service worker)
pnpm build:share  # the share page alone into dist-share/, for the share site (vite.share.config.ts)
pnpm build:android # native-mode build (no service worker) synced into android/; set VITE_SITE_URL for the legacy Netlify site
pnpm format      # prettier (with the Tailwind class sorter) over src/
```

The new app's Storybook runs from its own folder:

```bash
cd app-next
pnpm storybook       # Storybook on :6006 (stories sit beside their component as *.stories.tsx)
pnpm build-storybook # static Storybook into storybook-static/ (CI builds it on every PR that touches app-next/src)
```

Before you commit, run `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build`. All four must pass.

For a change to chats, sessions, polling or sync, also run the browser flows that change touches against the mock: `pnpm e2e <flow>`, never `pnpm e2e all` unless asked, since `.github/workflows/e2e-nightly.yml` runs the whole registry on `main` every night and skips a night `main` didn't move (`docs/adr/0029-the-e2e-registry-runs-nightly.md`); `pnpm e2e list` names them and `pnpm e2e shot <path>` screenshots a screen. The e2e-testing skill (`.agents/skills/e2e-testing/`) says how to add a flow.

**Before a pull request, look at what the change draws.** `.agents/skills/verify-gots/visual plan` names the flows the diff reaches and the states each owes, `… capture <flow>` writes them, and `… check <dir>` fails when a flow captured nothing or a capture is a crash shot. The verify-gots skill (`.agents/skills/verify-gots/`) is the loop: capture every state that matters, look at every PNG, fix and capture again, file only the finals.

When a change needs a verdict from the page that is running — the request that fired, the state that changed, the `file:line` for what broke — the Reticle skill (`.agents/skills/reticle/`) drives the app in the development image's Chromium and answers `verified: yes`, `no` or `unknown`; it is a check beside the gates and the flows, not a replacement for either.

Tests come in three tiers — **unit** (a pure rule run by `node --test`, with no DOM, database or HTTP), **component** (a screen or sheet rendered over a seeded device database with the HTTP boundary faked, in one process) and **end-to-end** (a flow in a real browser against a test host; the flows run together as the sweep). **A test belongs to the cheapest tier that would fail for the reason the change can fail**, so a new flow is an argument that the lower tiers cannot reach the behaviour, never a default, and geometry — anything a DOM without layout cannot measure — escalates to the sweep (`docs/adr/0019-a-test-belongs-to-the-cheapest-tier-that-would-fail-for-its-reason.md`). Every flow has a row and a verdict in `docs/e2e-flow-audit.md`, and `scripts/test-e2e-registry.mjs` fails the gates on a flow without one.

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
- **shadcn/ui on Base UI**, `base-maia` style (`components.json`). Components live in `src/components/ui/`.
  - Base UI uses the `render` prop, not Radix's `asChild`.
  - Use shadcn components wherever one fits before writing your own.
  - Add new ones with `pnpm dlx shadcn@latest add <name>`. Leave the generated files alone unless there's a reason to change them.
- Dexie (IndexedDB) for all app data. `vite-plugin-pwa` handles the manifest and service worker. Deployed on Netlify (`netlify.toml`).
- Capacitor 8 wraps the same build as an Android app (`capacitor.config.ts`, `android/`). `docs/agents/ci.md` says how a debug or release APK is built, distributed and versioned.

## Components

- **A surface is drawn by the component `.agents/skills/component-ux/SKILL.md` names for it.** Its table is the map — the bar, the row, the group, the card, the pop-up, the confirmation, the notice, the loader, the empty state, the search field, the pill — with when each shows and where. Drawing one by hand is the deviation that skill's audit finds; `references/deviations.md` beside it is the exceptions register and the open findings, so a review does not re-discover them.
- **One bar, and it is `ChatHeader`** in its `pinned` form for a child screen that scrolls rows under it (ADR 0140). A hand-written `<header className="sticky top-0 …">` is how three bars drifted before it.
- **One row system per context:** a list row is `ItemRow`, a settings row is the `settings-chrome` kit, a row a pop-up offers is `PickRow` in a `PickGroup`, and none is written by hand. **One search field** (`components/search-field.tsx`), **one spinner** (`ui/spinner`), **one destructive confirmation** (`components/confirm-destructive.tsx`, which owns the write so a refusal stays on screen), **one overlay** (`Popup`). ADR 0142 is the pick row's decision.
- **Cards come in three kinds and no fourth:** a feature card (`ui/card`), a thread card (`CARD_BASE`/`CARD`/`FLAT_CARD`) and a group (`Group`). `rounded-3xl border bg-card` typed into a screen is the fourth.
- **An empty state is one sentence saying what would fill it**, in the app's voice, with one action where the screen can make one.
- **A list's next-page control says *Show more*, and the one that puts it back says *Show less*** — never a count: how many a page holds is the app's business, not the reader's.
- **A component with no caller is deleted**, and a component wanted in a second place moves to `components/` with a doc comment saying when it shows. `node .agents/skills/component-ux/scripts/audit.mjs [paths]` reports the shapes that mean a primitive was skipped.

## Settings UX

- **Settings lists hosts, not bots.** A group between the account and Appearance lists every host, links another, and holds **Connect all** where two hosts have a bot on; a host's page switches its bots and opens each one's profile (ADR 0248). A bot's settings also open from the header of its Main chat, whose bar is titled with the bot's name; the Chat list's `…` links a host too, which links every profile it serves (ADR 0213, ADR 0246). A Main opens no Edit sheet, so it carries no mute of its own — a bot's **Mute notifications** on its page is the one mute.
- **A settings card never holds a text box, a picker or a stepper.** A card shows a value and the edit drills in: a text value opens a pushed edit screen below 1024px and a centred dialog card from 1024px (a labelled input over one action bar, title *Edit Name* rather than the field's own word); a list that is picked from opens a bottom sheet below 1024px and the same centred card from it (search, radio rows); a list that is only read drills in as a screen — a push below 1024px, the page pane from it. Switches, steppers, avatars and buttons act in place. The rules, their Material and Android evidence and a review checklist are `.agents/skills/settings-ux/SKILL.md` (ADR 0055).
- **A settings row is a title over the value it holds**, in the accent colour, or *Not set* in muted grey where nothing is set. A subtitle saying what the setting is for stays only where the row drills in or the purpose isn't otherwise obvious — the one exception to **No explanatory copy**. No chevrons: the value and the press state mark a row tappable.
- **A settings group that holds only toggle settings always has a parent that switches them all together** — a Notification types feature header, a Skills category header.
- **A toggle setting whose row also has a tap action is two columns:** the left column (icon, title, subtitle) is fully clickable and does the tap action; the right column (the switch) is fully clickable and toggles.
- **Cards are captioned by ownership where it disambiguates** — *Gots* and *Hermes* above a page's cards, a card that names itself like *Bot Profile* above its own; the bot's page captions its own card *Bot Profile* and *Hermes* and heads every settings page under *Settings* (ADR 0106); a page whose cards need no disambiguation carries none. Cards are separated by gaps, and a caption is short and muted rather than a heading.
- **A page whose cards are about what the settings do, not who owns them, captions by subject and tags only its own rows** — a small accent *Gots* pill beside the title of a row Gots keeps, on a card captioned like *General*, *Local*, *Cloud*. The Speech-to-text page was the first (ADR 0063) and a bot's General page is the second (ADR 0104); the rule is what makes a page eligible — its cards are about what the settings do — not a list of exempt pages.
- **Settings are grouped into Gots specific settings and Hermes settings by ownership** (the glossary's **Gots setting** and **Hermes setting**). A Hermes setting is named as the Hermes Dashboard names it. Speech-to-text groups by what a setting decides instead, and tags the two Gots rows (above).
- **Input labels on settings are styled the same everywhere**; the label on an edit screen or edit card — Name on the bot page's edit — is the baseline.
- **An edit's actions are one bar**: _Reset_ (or _Cancel_ where the form has no nothing-value), a hairline, _Save_, in a pill centred under the form, and a back that would throw away a change asks first. The field above is a filled pill with its label in the muted tone the value rows use; on a phone the form fills the screen so the bar stands at its foot, and a centred card stops under its field — a card is a pop-up, so closing it is the whole of saying no and it asks nothing (ADR 0105). A form that isn't an edit — a create sheet with one action — keeps the action it has.
- **1024px is the app's one breakpoint** for panes, pop-ups and these screens; Material's 840dp expansion point is a later, app-wide change (ADR 0055), never a per-screen one.
- **A destructive action stays where its spec puts it** — the bot's page *Delete bot* button at its foot, for one — and a page earns an overflow menu only where it needs more than one action.

## Conventions

- **The UI renders from Dexie live queries.** Streaming writes into IndexedDB (throttled), and components never hold stream state.
- **Every write re-runs every live query over its range**, and a streaming reply writes every `FLUSH_INTERVAL_MS` (`chat.ts`). So keep the work each write causes small:
  - Read only what a screen shows, through an index: a list row reads its chat's tail or opener (or a count over `[conversationId+role]`), never every message, and never `anyOf(...)` filtered in JS. Add the index (bumping the Dexie version) rather than scan.
  - Don't write what didn't change: compare before a `put` or `update`, since a fresh object wakes every query that covers it (`saveSettings` skips equal writes).
  - A live query hands back new objects on every run, so memoize rows that render them on their value (`MessageItem`), and depend on ids, not live-query objects, in effects and memos.
  - Work that grows with streamed text keeps its finished part: markdown renders as memoized blocks (`markdown-blocks.ts`), so only the open block is parsed again.
  - A chat sure to overflow the window opens on its newest rows (`FIRST_ROWS` in `chat.tsx`), set at the end of the column, and draws the rest above them in a transition a beat later (`REST_AFTER_MS`), since mounting every row's markdown is what kept a switch blank; a shorter chat is drawn whole at once.
- **Requests are bounded and independent.** Every read to a host carries a timeout (`READ_TIMEOUT_MS`), and per-bot work runs side by side, so one hung host never stalls another bot, sync or onboarding. Follow-up reads (title, context, provider limits, todos, workspace, PRs) run when the transcript moved, else at most every `FOLLOW_UP_MS` (`freshness.ts`), and never on the send path. The one read fired there is a chat's model record, as a turn is sent and never awaited (`model-changes.ts`, and ADR 0010 for why that exception is narrow). A cooldown starts only when the route is missing (`lacksRoute`), never on any failure.
- **Mac and Android dictation stay in sync.** Every dictation feature, model, default and setting lands on both in the same pull request, or the pull request says why one can't have it (`docs/agents/desktop.md`, ADR 0341).
- **Release what you take.** A guard, lock or `streaming` status set at the start of an async flow is released in `finally`, so a throw or a dropped stream can't leave a chat stuck. Deleting a record deletes its device-only rows too (drafts, saved dictations).
- **Startup stays small.** Only the chat route loads up front: every other route, heavy library (the markdown renderer, highlight.js) and anything behind a feature switch (Research) is a lazy import. A returning device renders from what it has on the device; network checks (a linked sync server, a host link) run behind it, never in front of it.
- **Measure performance changes.** Profile before and after (CDP `ScriptDuration` while a reply streams, or the build's chunk sizes) and give the numbers in the PR. `pnpm e2e stream-writes` and `pnpm e2e idle-requests` guard the write and request budgets; keep them passing, and add a flow when you fix a regression.
- **History mirrors the sidebar, and a chat is a top-level screen.** Code, Settings and a bot's chat (ADR 0144) open with `root` as the only history entry, so back leaves the app; a bot's list and a deeper screen (a project, a session, a Settings section, a routine's run) are pushed on their parent, go back with `up`, and give Android's back `useNav().back()` — a step where anything stands behind, the app's press where nothing does. From the app's first entry Android's back also opens the app's menu (the drawer; nothing where the sidebar already stands) and shows a "Press back again to exit" toast at the bottom (above anything marked `data-toast-above`, like the composer); a second press within 2s minimizes the app, even with the menu it opened still in front.
- **A list keeps its place when the reader comes back to it.** `useListScroll(name)` in `lib/list-scroll.ts` is the one rule: the scroller's scroll is filed under the list's name and the history entry it was left on, and put back when that entry mounts again, so a project opened from Home or a chat opened from Chat returns the reader to the place they left (ADR 0257). A list opened afresh — a press in the sidebar, a push — is a new entry and starts at the top. A new list screen takes the hook and a name of its own; a screen that is not a list hands none.
- **Screens and tabs animate in.** `AppShell` slides the main pane in from the right on a push, from the left on back, and fades it on a replace; a `replace` navigation that keeps the same screen passes `state: { quiet: true }`. Where a list keeps its item beside it (Code, Projects, Meetings, Research and a bot's chats beside the chat one opened), switching the item fades a still copy of the one left out over the one landing (`PaneTransition`), a plain fade rather than Material's fade through, which blinked the chrome two items share on every switch. Tab panels slide in from the side of the tab they were opened from. Everything respects `prefers-reduced-motion`.
- **If you change the schema, bump the Dexie version** in `src/lib/db.ts` and keep existing data loading.
- **Every screen must work at phone (390px) and tablet (≥768px) widths, in light and dark mode.**
- **Pop-ups are bottom sheets on phones and tablets and side drawers from 1024px.** Build them with `Popup` / `PopupContent` (`src/components/popup.tsx`), which picks with `usePopupDrawer`, rather than a bare `Sheet` or dialog. A one-tap pick opened from a button passes it as `anchor`, to be a menu beside it on large screens. A yes-or-no confirmation stays an `AlertDialog`; a recording or a photo is a `FullscreenPopup`. A form inside an `AlertDialog` is an exception only where one step's answer is what the next step shows (`docs/adr/0005-a-recovery-code-is-compulsory-a-passkey-is-optional.md`). The sidebar's drawer is not a pop-up.
  - A pop-up's width is its `size` (`lg` by default, or `md`, `xl`, `2xl`), never a max-width class: a tablet sheet narrower than 640px only for `md`, and a menu's width. A side drawer takes its own width and the full height, so a size or a max-height can't set it.
  - Every pop-up renders a `PopupHeader` with a title — it's pinned, reserves room for the close button, and keeps content from ever sitting against it. The heading is centred in every form, like a Material bottom sheet's, and cuts with an ellipsis rather than running under the close button; a heading beside a control of the header's own row passes `text-left`. A phone sheet centres its whole header, as a bottom sheet does. The close button lives in a side drawer's header; sheets have none (swipe, the scrim or the handle dismisses) and nor do menus (a press outside dismisses). `PopupContent` reports to the dev console when a pop-up renders with no `PopupHeader`.
  - Use the theme tokens. Don't hard-code colours, except for the fixed character palettes in the bots.
  - Respect safe-area insets.
  - Keep touch targets at 44px or larger. A reply's work is the one exception: its work row and the status line under it stand 29px tall, because a working-out is read far more than it is opened and it is scanned as one block rather than a stack of bands (ADR 0058).
- **Bots:** they are still by default. Only the header (and the empty-state hero) passes `animate`. Animations must respect `prefers-reduced-motion`.
- **Assets must be original or properly licensed.** Never copy third-party characters, mascots or brand assets, even as "inspiration" copies.
- **Never commit secrets.** API keys live only in the user's browser.
- **No explanatory copy.** Don't add UI text that explains how the app works or where its data comes from (footnotes, "from X" captions) unless asked — a setting's subtitle is the one exception (see **Settings UX**). If it seems needed, ask first.
- Match the surrounding code: Prettier style (no semicolons, 100 columns) and few comments. Comments explain *why*.
