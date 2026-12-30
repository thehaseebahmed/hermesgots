# `@hermesgots/cli`

Run local coding agents behind the Gots host API without installing Hermes Agent. Link your machine to Gots with a QR code, chat with streaming replies and approvals, run coding sessions in isolated git worktrees, and schedule routines that keep running while the app is closed.

Currently supports **Claude Code** via `@anthropic-ai/claude-agent-sdk` (tested pairing: `claude` `2.1.358`, the version SDK `0.3.358` declares). **Codex** (`codex app-server`) is planned next.

## Requirements

- Node.js `>= 22.12.0`
- Linux or macOS
- `git` on `PATH`
- Claude Code installed and signed in (run `claude` once)
- An HTTPS reverse proxy (such as [Tailscale Serve](https://tailscale.com/kb/1242/tailscale-serve) or [Caddy](https://caddyserver.com/)) so the Gots web app and mobile apps can reach your machine over HTTPS

## Install

One line, on Linux or macOS:

```bash
curl -fsSL https://raw.githubusercontent.com/thehaseebahmed/hermesgots/main/cli/install.sh | bash
```

The script (`cli/install.sh`) checks Node, npm, git and that npm can write its global folder, then installs gots globally: from npm once `@hermesgots/cli` is published there, until then by packing the commit GitHub's `main` names now and installing that file. It records that commit for `gots --version` and prints the next steps. `GOTS_REF=<branch, tag or commit>` installs that ref from GitHub instead. Running it again installs over the copy that is there.

Later, `gots update` installs the newest version the same way and restarts the background service if you installed one. `--from github --ref <branch>` installs a branch, and a copy run from a checkout is told to `git pull` instead. `gots --version` prints the version and its commit (`Gots CLI v0.1.0 · abc1234`), when it was built and where it was installed from.

By hand, the same as the script:

```bash
npm pack --allow-git=all github:thehaseebahmed/hermesgots   # npm 12 refuses a git source without --allow-git
npm install -g --ignore-scripts ./hermesgots-cli-*.tgz
```

`npm install -g https://github.com/thehaseebahmed/hermesgots` needs `--allow-git=all` on npm 12, which otherwise refuses a git source (`EALLOWGIT`), and on npm 10 its nested build of the git dependency failed for us, so the script packs and installs the file instead. Running it once without installing works (`npx --allow-git=root github:thehaseebahmed/hermesgots --help`), but install it before `gots service install`, so the service doesn't point inside npm's `_npx` cache.

From a local checkout:

```bash
cd cli
pnpm install && pnpm build
npm link
```

## Quick start

1. **Link your host** (replace the URL with the HTTPS address your phone or browser reaches):

   ```bash
   gots link --url https://my-machine.ts.net
   ```

   `--name "<name>"` calls the bot the link adds, and `--name <profile>=<name>` names another profile it serves (a link can add Claude and Codex both), for example `gots link --url https://my-machine.ts.net --name "Sam" --name codex="Codes"`. A name is what the app calls the bot; its address and key stay as they are, and the app's own bot page renames it later. A host linked again without a name keeps the names it has.

   `--json` prints one line with the address, key, link and profiles instead, for a program that links the host for you (the Gots Mac app does this; on a Mac with the app you can skip this whole guide and choose **Use this Mac**).

   Pass `--origin <url>` (repeatable) if you open Gots from a custom origin. Default allowed origins are `https://app.hermesgots.dev`, `https://localhost`, and `tauri://localhost`.

   > The printed `gots://link?...` URL and QR code contain your host API key. Treat them like a password.

2. **Expose loopback port `8765` over HTTPS**:

   - Tailscale Serve, on a spare port so it leaves the machine's own address alone (then link with `--url https://<machine>.<tailnet>.ts.net:8443`):

     ```bash
     tailscale serve --bg --https=8443 http://127.0.0.1:8765
     ```

   - Or Caddy:

     ```caddyfile
     my-machine.example.com {
         reverse_proxy 127.0.0.1:8765
     }
     ```

   Both assume the proxy runs on the same machine as Gots, because that is what loopback allows. When
   it does not — a service in a container whose port is published to its host, a VM reached by its own
   address — bind the service to the network and point the proxy at that:

   ```bash
   GOTS_SERVE_HOST=0.0.0.0 gots serve
   ```

   Link at the HTTPS address the proxy serves, as above: the bind widens who can knock, not what the
   app may call. Every route but `/health` and the A2A agent card still asks for a profile's key, and a
   `Host` name that is neither loopback, this machine's own address nor the linked address is still
   refused.

3. **Run Gots as a background service** (or run `gots serve` in the foreground):

   ```bash
   gots service install
   ```

   The service saves the `PATH` of the shell you install from, so it finds `claude` and `git` the way that shell does. Run `gots service install` again after changing `PATH` or moving Node; reinstalling restarts the service on the new definition.

   - **Linux**: Installs `~/.config/systemd/user/gots.service` and (re)starts it. Systemd user services stop when you log out unless lingering is enabled. Gots never enables lingering silently; to keep it running after logout, run:

     ```bash
     sudo loginctl enable-linger "$USER"
     ```

   - **macOS**: Installs `~/Library/LaunchAgents/dev.hermesgots.cli.plist` with logs under `~/.gots/logs/`. `gots service stop` unloads the job (`launchctl bootout`), so launchd does not restart it until `gots service start`.

   Manage the service with `gots service start|stop|status|uninstall`. `status` reports a stopped or missing service as such rather than failing.

4. **Scan the QR code in Gots** (or enter the host address and key manually) and send your first message.

## Projects and worktrees

Only folders registered locally with `gots project add` are reachable by the app; the app cannot send arbitrary filesystem paths.

```bash
gots project add /path/to/repo --name "My App"
gots project add /path/to/api /path/to/web --name "Full Stack"
gots project list
gots project remove <project-id>
```

- Worktrees are created under `~/.gots/worktrees/<project>/<slug>/<repo>` on branches named `gots/<slug>`, where the slug is a short random name like `lucky-puffin-3780`. Your main checkout is left untouched.
- Closing a session never passes `--force`; dirty or unpushed worktrees are kept on disk and reported in `kept`.
- `gots project remove` only removes the registration and never deletes files on disk.
- Supported worktree modes: `plan` (read-only guard denying writes and mutating shell commands), `accept_edits` (`acceptEdits`), and `auto` (Claude's guarded `auto` mode — never `bypassPermissions`).

## Diagnostics and keys

```bash
gots --version  # version and commit, build time, and where it was installed from
gots status   # host URL, service health at the bind, agents/versions, live runs, next routine (never prints keys)
gots doctor   # Node, agents, tested Claude version, Claude config, git, 0700/0600 permissions, health, HTTPS
gots logs     # the last 50 requests, then new ones as they arrive (--lines N, --no-follow)
gots key rotate
```

`gots logs` reads `~/.gots/logs/access.log`, where the service writes one line per request: the time, method, path, status and how long it took. Query strings, headers and bodies are never written, so keys stay out of it. The file rolls over to `access.log.1` at 5 MB.

Rotating keys replaces all profile API keys immediately; linked devices must link again.

## Read aloud

The app's **Read it aloud** on a reply block asks this host's `POST /api/plugins/gots/speak` (and the `/p/<profile>/speak` twin) to speak the words in this machine's voice: `say` on macOS, or `espeak-ng`/`espeak` on Linux. The answer is an MP3 where `ffmpeg` is on PATH and a WAV about seven times its size where it isn't; nothing is cached. One request speaks up to 4,000 characters, and the app asks for a longer block in pieces. A host with no engine refuses with `no_voice` and one whose engine fails with `voice_failed`, and `gots doctor` reports the voice tool it found or that PATH has none. `GOTS_TTS_VOICE` picks a voice name for the engine, and `/info` advertises the `speak` feature so the app offers the control on a Gots CLI host.

## Routines behavior

- Accepts intervals (`30m`, `2h`), relative one-shots (`in 10m`), future ISO timestamps, and 5-field cron expressions in the host's time zone.
- Each run starts on a fresh session (`gots-cron-...`). Overlapping runs are skipped.
- If the machine sleeps or is restarted: a job missed by up to **2 hours** runs once; older misses are skipped and advance to the next future slot.
- Claims are recorded before starting so a restart never re-runs the same slot.
- Unanswered approvals in a routine are auto-denied after **1 hour**, recorded in both the run history and transcript.
- A routine set to send its answer as a message (`deliver: gots`, or `gots:<chat id>` for another chat) writes the run's last message into the bot's main chat as the bot's own message, once per run. Main is the chat flagged `main`, else the newest plain chat, and a bot with no chat gets one. A chat with a turn running takes it when the turn ends (held for up to a day), and that chat's next turn tells Claude Code what the routine said. `deliver: local` keeps the answer in run history only.

## Skills

A Claude profile lists Claude Code's own skills in the app's Skills page and the composer's `/` menu, and opens each one's `SKILL.md`:

- your skills under `~/.claude/skills/<name>/SKILL.md` (or `$CLAUDE_CONFIG_DIR/skills`), and
- the skills of plugins installed at user scope and switched on in `~/.claude/settings.json` (`enabledPlugins`), named `<plugin>:<skill>`.

A project's own `.claude/skills` still load in its sessions, but aren't listed, since they belong to that project rather than to the profile. Skills are read-only here: switching one off or removing one is done in Claude Code.

## Profile files

A Claude profile's page has two file tiles, each a CLAUDE.md (the plugin's `profile-files` routes):

- **User** is Claude Code's own user memory, `~/.claude/CLAUDE.md` (or `$CLAUDE_CONFIG_DIR/CLAUDE.md`). Every Claude Code session on this computer reads it, the terminal's included, so an edit here applies there too.
- **Memory** is the bot's own, `~/.gots/profiles/<profile>/CLAUDE.md` (mode `0600`), which the service adds to the system prompt of every turn that bot runs: chats, coding sessions and routines.

Claude Code has no soul file, so there is no Soul tile. A file kept as a link is written through the link, and removing it removes the link, never what it points to.

## Notifications

The service serves the plugin's notification routes, so the app treats a CLI bot as it treats a Hermes one (`info` features `push` and `push_ntfy`, plus `registry_push` while the profile holds an account credential):

- `POST push`, `push/remove`, `push/mute`, `push/dismiss`: a browser's Web Push subscription (encrypted with `aes128gcm` and signed with the device's VAPID key, RFC 8291/8292), the bot's mute and coin face, and a dismissal told to the other devices.
- `GET`/`POST push/ntfy`, `POST push/ntfy/remove`: an ntfy topic for phones that chose it. The server, topic and token are kept in the profile's `push.json` (mode `0600`); the token is never read back.
- `GET`/`POST`/`DELETE account`: the account-minted host credential (`account.json`, mode `0600`) that relays a notification to the account's Android installs through the Gots registry.

What is sent: a reply's last paragraph, an approval's description and command, a question's words, a plan waiting for review, a failed run's error and a failed routine's name, each under the chat's title. A muted bot or muted chat sends nothing, a run you stopped is no news, and a routine's own session never notifies (its failure does). Delivery is best effort and never holds up a run.

## A2A peers

This host answers the [A2A protocol](https://a2a-protocol.org) on the same listener as the app's API, so a
Hermes instance on this machine can add it as a peer. Two routes, one per profile:

- `GET /.well-known/agent-card.json` and `GET /p/<profile>/.well-known/agent-card.json` — the agent card, with no key.
- `POST /a2a` and `POST /p/<profile>/a2a` — JSON-RPC, with a peer token as a bearer.

```bash
gots a2a token                 # mint the peer token, printed once
gots a2a use <project>         # the git project a peer's task runs in
gots a2a show                  # card and RPC addresses, project, peers; never the token
```

A task **is** a run: the caller's `contextId` names the session (`a2a-<contextId>`), its `messageId` is the run's
idempotency key, and the reply is the run's last message. The task id is the run id, so `GetTask`, `ListTasks`,
`CancelTask` and `SubscribeToTask` read the run the app's Code list already shows. `message/stream` answers
status frames, and a peer may file one push config per task, whose callback is signed with HMAC-SHA256 keyed by the
peer token.

A task runs with `auto`, the CLI's automatic approver, in a worktree of the project `gots a2a use` named — a peer
therefore edits and runs what that approver allows. `bypassPermissions` and `danger-full-access` stay unreachable.
The door listens where `gots serve` does: loopback unless `GOTS_SERVE_HOST` widens the bind, so a Hermes instance on another machine cannot reach a default install.

To let this host's own agent ask another A2A peer, name the peer and the agent is started with the `a2a_call` and
`a2a_list` tools:

```bash
gots a2a peer add <name> <url> [--token TOKEN]
```

The card is unsigned. A Hermes instance with `A2A_REQUIRE_CARD_SIGNATURE` set refuses it.

## Storage and security

- All state lives under `~/.gots` (override with `GOTS_HOME`), directory mode `0700` and secret/config files mode `0600`.
- `gots serve` binds `127.0.0.1` unless `GOTS_SERVE_HOST` names another address — an IP literal, such as `0.0.0.0` for every interface or `192.168.1.5` for one — and prints a warning when the bind is not loopback. It checks `Host` headers against loopback, the linked address and the addresses that bind answers on (never a name), and enforces CORS on every response.
- Each profile uses a separate 256-bit Bearer key compared in constant time.
- Files a message attaches are kept under `~/.gots/profiles/<profile>/attachments/<session>/`. The Previewer's `media` route serves only files in your project folders, Gots's worktrees and chat folders, and the profile's own attachments, symlinks resolved, never credential files such as `.env`, SSH keys or Claude Code's, Codex's and `gh`'s sign-ins, and nothing else under `~/.gots`. Its signed addresses last ten minutes and name one file and one profile.
- Keys, prompts, replies, and full commands are never logged by diagnostics.
- **Note on agent sign-in terms:** Gots drives your existing local agent sign-in and never stores agent credentials. Review Anthropic's and OpenAI's terms before redistributing or running this in a multi-user or hosted context.

## What isn't there yet

The CLI serves the part of the Hermes contract a local Claude Code needs (ADR 0344). Compared with a Hermes host, checked against `main`:

- Notifications carry no **Allow once** / **Deny** buttons and no inline reply: `push_keys`, `push/answer` and `push/reply` aren't served, so a notification opens the app. `account/device` (a device inheriting sign-in through the host) isn't served either.
- No `media_page`: an HTML page opens in the Previewer without the files it loads from beside it. Inline image parts on `/v1/runs` are refused; the app saves files with `P/sessions/<id>/attachments` first.
- `gots link` creates a Codex profile when `codex` is installed, but only the Claude adapter exists, so its runs fail with "Agent codex is not available". The `codex app-server` adapter is next.
- Canvas, Research, Meetings and Shelf say to update the Gots plugin, and Rooms and Marketplace stay empty: none of their features are advertised.
- `/v1/capabilities` reports `model_options: false`, so the composer has no thinking chip (the model picker works).
- No GitHub to-dos, PR status or Merge on Projects, no read aloud, calls or host dictation, and no Windows.
- The host page compares the CLI's version with the plugin's and always says an update is available.

The user guide is [docs/wiki/gots-cli.md](../docs/wiki/gots-cli.md).